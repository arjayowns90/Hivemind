// Config unification (single canonical resolver) + real run-pipeline + Quick Dispatch queue.
//
// CANONICAL SOURCE: usage_state.json `workflow` (what the Settings UI edits). roles_config.json `pipeline` is a
// MIRROR kept in lock-step by syncPipelineConfigs(); drift is detected, reported, and healed in one place.
// run-pipeline NEVER substitutes a model: every stage uses exactly what the user configured, or is skipped/flagged.
import fs from 'node:fs';
import path from 'node:path';
import { readUsageState, updateWorkflowSettings, normalizeScoutSettings } from './usage_core.mjs';
import { loadRolesConfig, patchRolesConfig } from './settings_store.mjs';
import { getWritePath, readJsonSafe, writeJsonAtomic } from './paths.mjs';
import { buildScoutDigest } from './scout_core.mjs';
import { normalizeEffort } from './swarm_role_prefs.mjs';
import { upsertAttempt, upsertBee } from './swarm_core.mjs';

/** Mirror shape of roles_config.pipeline derived from the canonical workflow. */
export function workflowToPipelineMirror(wf) {
  return {
    fastBuilder: !!wf.stages?.fastBuilder,
    autoEscalation: !!wf.stages?.escalation,
    secondOpinion: wf.secondReviewPolicy !== 'off' && !!wf.stages?.secondReviewer,
    queenSignOff: !!wf.stages?.queenSignoff,
    maxSelfLoopTries: wf.maxSelfLoopTries,
    maxEscalationTries: wf.maxEscalationTries,
    targetQualityScore: wf.targetQualityScore,
    scoutModel: wf.scout?.model ?? 'off',
    scoutCitations: wf.scout?.verbatimCitations !== false,
    scoutCache: wf.scout?.summaryCache !== false,
  };
}

export function diffPipelineMirror(a, b) {
  return Object.keys(a).filter((k) => a[k] !== b?.[k]);
}

/** Heal drift: roles_config.pipeline := mirror(usage_state.workflow). Returns {drift:[keys], synced:boolean}. */
export function syncPipelineConfigs({ projectId, write = true } = {}) {
  const state = readUsageState(projectId);
  const wf = state.workflow;
  const want = workflowToPipelineMirror(wf);
  const have = loadRolesConfig().pipeline;
  const drift = diffPipelineMirror(want, have);
  if (drift.length && write) patchRolesConfig({ pipeline: want });
  return { drift, synced: drift.length > 0 && write, pipeline: want };
}

/** Single canonical resolver for pipeline stages + models. */
export function resolvePipeline({ projectId } = {}) {
  const state = readUsageState(projectId);
  const wf = state.workflow;
  const label = (id) => {
    const p = state.providers?.[id];
    return p ? { provider: id, model: p.name || id, saved: p.priority === 'SAVE' } : { provider: null, model: id, saved: false };
  };
  const stages = [];
  const scout = normalizeScoutSettings(wf.scout);
  stages.push({
    key: 'scout', step: '1.1', label: 'Scout / Reader', enabled: scout.model !== 'off',
    ...(scout.model !== 'off' ? label(scout.model) : { provider: null, model: 'off', saved: false }),
    options: { verbatimCitations: scout.verbatimCitations, summaryCache: scout.summaryCache },
  });
  stages.push({ key: 'iterator', step: '1', label: 'Iterator', enabled: wf.stages.fastBuilder, ...label(wf.roles.worker), maxTries: wf.maxSelfLoopTries });
  stages.push({ key: 'escalator', step: '2', label: 'Escalator', enabled: wf.stages.escalation, ...label(wf.roles.escalation), maxTries: wf.maxEscalationTries });
  const council = (wf.roles.councilReviewers || []).map(label);
  stages.push({
    key: 'council', step: '3', label: 'Review Council',
    enabled: wf.secondReviewPolicy !== 'off' && wf.stages.secondReviewer && council.length > 0,
    members: council, model: council.map((c) => c.model).join(' + ') || null, target: wf.targetQualityScore,
  });
  stages.push({ key: 'queen', step: '4', label: 'Queen Bee', enabled: wf.stages.queenSignoff, ...label(wf.roles.queen) });
  return { projectId: projectId || null, targetQualityScore: wf.targetQualityScore, stages };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'task';

/**
 * Resolve the configured pipeline and log every stage as an attempt on one tracked run.
 * Does not invoke LLMs itself (the coordinator dispatches workers per stage); the Scout pre-digest is mechanical.
 */
export function runPipeline({ task, files = [], projectId, cwd = process.cwd(), runId, dryRun = false } = {}) {
  if (!task || !String(task).trim()) throw new Error('run-pipeline requires --task "<prompt>"');
  const sync = syncPipelineConfigs({ projectId, write: !dryRun });
  const resolved = resolvePipeline({ projectId });
  const id = runId || `pipeline-${slug(task)}-${Date.now().toString(36)}`;
  const log = [];
  const record = (stage, status, note) => {
    log.push({ stage: stage.key, step: stage.step, model: stage.model, status, note });
    if (!dryRun) upsertAttempt(id, { attempt: { status, model: stage.model || '', note: `[Step ${stage.step} ${stage.label}] ${note}` } });
  };
  if (!dryRun) {
    const iter = resolved.stages.find((s) => s.key === 'iterator');
    upsertBee({
      id, title: `Pipeline: ${String(task).slice(0, 60)}`, model: iter.model, provider: iter.provider || undefined,
      role: 'worker', status: 'queued', summary: 'run-pipeline resolved stages from configured models',
    }, projectId);
  }
  let scoutDigest = null;
  for (const st of resolved.stages) {
    if (!st.enabled) { record(st, 'skipped', 'stage disabled in settings'); continue; }
    if (st.saved) { record(st, 'blocked', `${st.model} is Save-locked; not overriding the user's lock. Unlock or pick another model.`); continue; }
    if (st.key === 'scout') {
      const abs = files.map((f) => path.resolve(cwd, f));
      if (!abs.length) { record(st, 'skipped', 'no --files given; Iterator reads directly'); continue; }
      const cacheDir = st.options.summaryCache ? getWritePath('scout_cache') : null;
      const d = buildScoutDigest({ files: abs, query: task, root: cwd, citations: st.options.verbatimCitations, cacheDir });
      scoutDigest = d;
      const out = getWritePath(path.join('pipeline_runs', `${id}.scout.md`));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (!dryRun) fs.writeFileSync(out, d.digest);
      const acc = d.verification ? `${d.verification.verified}/${d.verification.total} citations verbatim` : 'citations off';
      record(st, d.verification && d.verification.accuracy < 1 ? 'failed' : 'done', `digest ~${d.tokens} tok (${acc}${d.cached ? ', cache hit' : ''}) -> ${out}`);
      continue;
    }
    if (st.key === 'council') record(st, 'queued', `verdict pending from ${st.members.map((m) => m.model).join(', ')} (target >= ${resolved.targetQualityScore}/10)`);
    else record(st, 'queued', `awaiting dispatch to ${st.model}${st.maxTries ? ` (max ${st.maxTries} tries)` : ''}`);
  }
  if (!dryRun) {
    upsertAttempt(id, { verdict: { status: 'pending', summary: `Pipeline resolved: ${resolved.stages.filter((s) => s.enabled).map((s) => `${s.step} ${s.label}=${s.model}`).join(' -> ')}` } });
  }
  const manifest = { id, task, projectId: projectId || null, dryRun, sync: { drift: sync.drift, healed: sync.synced }, stages: resolved.stages, log, scoutTokens: scoutDigest?.tokens ?? null };
  if (!dryRun) writeJsonAtomic(getWritePath(path.join('pipeline_runs', `${id}.json`)), manifest);
  return manifest;
}

// ---------------- Quick Dispatch queue ----------------
const queuePath = () => getWritePath('dispatch_queue.json');
const EFFORT_PILLS = ['low', 'med', 'high', 'extra'];

export function readDispatchQueue() {
  const q = readJsonSafe(queuePath(), null);
  return q && Array.isArray(q.items) ? q : { schemaVersion: 1, items: [] };
}

export function enqueueDispatch({ prompt, model, effort = 'med', projectId = null, mode = 'queue' } = {}) {
  const text = String(prompt || '').trim();
  if (!text) throw new Error('Dispatch needs a task prompt');
  if (text.length > 8000) throw new Error('Dispatch prompt too long (max 8000 chars)');
  const pill = EFFORT_PILLS.includes(String(effort)) ? String(effort) : (normalizeEffort(effort) === 'xhigh' ? 'extra' : normalizeEffort(effort) === 'medium' ? 'med' : normalizeEffort(effort));
  if (!EFFORT_PILLS.includes(pill)) throw new Error(`Invalid effort '${effort}' (expected low|med|high|extra)`);
  const q = readDispatchQueue();
  const item = {
    id: `dq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    prompt: text, model: model ? String(model).slice(0, 80) : 'auto', effort: pill, effortResolved: normalizeEffort(pill === 'extra' ? 'xhigh' : pill),
    projectId, mode: mode === 'send' ? 'send' : 'queue', status: 'queued',
  };
  q.items.push(item);
  q.items = q.items.slice(-200);
  writeJsonAtomic(queuePath(), q);
  return item;
}

export function markDispatch(id, status) {
  const q = readDispatchQueue();
  const it = q.items.find((x) => x.id === id);
  if (!it) throw new Error(`No dispatch item ${id}`);
  it.status = status;
  writeJsonAtomic(queuePath(), q);
  return it;
}
