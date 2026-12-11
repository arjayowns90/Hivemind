// Config unification (single canonical resolver) + real run-pipeline + Quick Dispatch queue.
//
// run-pipeline NEVER substitutes a model: every stage uses exactly what the user configured, or is skipped/flagged.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { loadActiveRolesConfig, readUsageState, normalizeScoutSettings, syncPipelineConfigs } from './usage_core.mjs';
import { getWritePath, readJsonSafe, writeJsonAtomic, writeTextAtomic } from './paths.mjs';
import { buildScoutDigest } from './scout_core.mjs';
import { normalizeEffort } from './swarm_role_prefs.mjs';
import { isRunProtocol, readSwarmState, resolveSwarmDispatch, upsertAttempt, upsertBee } from './swarm_core.mjs';

export { diffPipelineMirror, syncPipelineConfigs, workflowToPipelineMirror } from './usage_core.mjs';

/** Single canonical resolver for pipeline stages + models. */
export function resolvePipeline({ projectId } = {}) {
  const activeId = projectId ?? readSwarmState({ writeDefaults: false }).activeProjectId;
  const state = readUsageState(activeId, { writeDefaults: false });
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
  const { orchestrationMode } = loadActiveRolesConfig(activeId);
  return { projectId: projectId || null, orchestrationMode, targetQualityScore: wf.targetQualityScore, stages };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'task';

function pipelineRunPath(runsDir, file) {
  const output = path.resolve(runsDir, file);
  if (!output.startsWith(path.resolve(runsDir) + path.sep)) throw new Error('Pipeline output must stay in pipeline_runs');
  return output;
}

/**
 * Resolve the configured pipeline and log every stage as an attempt on one tracked run.
 * Does not invoke LLMs itself (the coordinator dispatches workers per stage); the Scout pre-digest is mechanical.
 */
export function runPipeline({ task, files = [], projectId, cwd = process.cwd(), runId, dryRun = false } = {}) {
  if (!task || !String(task).trim()) throw new Error('run-pipeline requires --task "<prompt>"');
  const state = readSwarmState({ writeDefaults: !dryRun });
  const activeId = projectId ?? state.activeProjectId;
  const resolved = resolvePipeline({ projectId: activeId });
  if (resolved.orchestrationMode === 'swarm') {
    const swarm = resolveSwarmDispatch(activeId, { state });
    const blocked = !isRunProtocol(swarm.protocol);
    const dispatch = dryRun || blocked ? null : enqueueDispatch({ prompt: task, projectId: activeId });
    return {
      task, projectId: activeId, orchestrationMode: 'swarm', dryRun, swarm, dispatch,
      status: blocked ? 'paused' : dryRun ? 'preview' : 'queued',
    };
  }
  const sync = syncPipelineConfigs({ projectId: activeId, write: !dryRun });
  const stem = runId ? slug(runId) : `pipeline-${slug(task)}-${Date.now().toString(36)}`;
  const scope = createHash('sha256').update(String(activeId)).digest('hex').slice(0, 16);
  const id = `project-${scope}-${stem}`;
  const runsDir = getWritePath('pipeline_runs');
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
    }, activeId);
  }
  let scoutDigest = null;
  for (const st of resolved.stages) {
    if (!st.enabled) { record(st, 'skipped', 'stage disabled in settings'); continue; }
    if (st.saved) { record(st, 'blocked', `${st.model} is Save-locked; not overriding the user's lock. Unlock or pick another model.`); continue; }
    if (st.key === 'scout') {
      if (!files.length) { record(st, 'skipped', 'no --files given; Iterator reads directly'); continue; }
      const cacheDir = !dryRun && st.options.summaryCache ? getWritePath('scout_cache') : null;
      const d = buildScoutDigest({ files, query: task, root: cwd, citations: st.options.verbatimCitations, cacheDir });
      if (d.verification && d.verification.accuracy < 1) {
        record(st, 'failed', `digest rejected (${d.verification.verified}/${d.verification.total} citations verbatim)`);
        continue;
      }
      scoutDigest = d;
      const out = pipelineRunPath(runsDir, `${id}.scout.md`);
      if (!dryRun) writeTextAtomic(out, d.digest);
      const acc = d.verification ? `${d.verification.verified}/${d.verification.total} citations verbatim` : 'citations off';
      record(st, 'done', `digest ~${d.tokens} tok (${acc}${d.cached ? ', cache hit' : ''})${dryRun ? '' : ` -> ${out}`}`);
      continue;
    }
    if (st.key === 'council') {
      const locked = st.members.filter((m) => m.saved);
      if (locked.length) record(st, 'blocked', `SAVE-locked council seats: ${locked.map((m) => m.model).join(', ')}. Unlock or pick another model.`);
      else record(st, 'queued', `verdict pending from ${st.members.map((m) => m.model).join(', ')} (target >= ${resolved.targetQualityScore}/10)`);
    } else record(st, 'queued', `awaiting dispatch to ${st.model}${st.maxTries ? ` (max ${st.maxTries} tries)` : ''}`);
  }
  if (!dryRun) {
    upsertAttempt(id, { verdict: { status: 'pending', summary: `Pipeline resolved: ${resolved.stages.filter((s) => s.enabled).map((s) => `${s.step} ${s.label}=${s.model}`).join(' -> ')}` } });
  }
  const manifest = { id, task, projectId: activeId, orchestrationMode: 'pipeline', dryRun, sync: { drift: sync.drift, healed: sync.synced }, stages: resolved.stages, log, scoutTokens: scoutDigest?.tokens ?? null };
  if (!dryRun) writeJsonAtomic(pipelineRunPath(runsDir, `${id}.json`), manifest);
  return manifest;
}

// ---------------- Quick Dispatch queue ----------------
const queuePath = () => getWritePath('dispatch_queue.json');
const EFFORT_PILLS = ['low', 'med', 'high', 'extra'];

const dispatchInProject = (item, projectId) =>
  projectId === undefined || item.projectId === null || item.projectId === projectId;

export function readDispatchQueue({ projectId } = {}) {
  const q = readJsonSafe(queuePath(), null);
  return q && Array.isArray(q.items)
    ? { ...q, items: q.items.filter((item) => dispatchInProject(item, projectId)) }
    : { schemaVersion: 1, items: [] };
}

const UNOWNED_DISPATCH_LOCK_MAX_AGE_MS = 15_000;

function isPidAlive(pid) {
  try { process.kill(pid, 0); } catch (err) { return err.code !== 'ESRCH'; }
  return true;
}

function readDispatchLock(lock) {
  let fd;
  try { fd = fs.openSync(lock, 'r'); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    const raw = fs.readFileSync(fd, 'utf8');
    return { stat: fs.fstatSync(fd), raw };
  } finally {
    fs.closeSync(fd);
  }
}

function dispatchLockMatches(lock, owner) {
  const current = readDispatchLock(lock);
  return current && current.raw === owner.raw && current.stat.mtimeMs === owner.stat.mtimeMs &&
    current.stat.dev === owner.stat.dev && current.stat.ino === owner.stat.ino &&
    current.stat.birthtimeMs === owner.stat.birthtimeMs;
}

function dispatchLockRecoverable(owner) {
  let pid;
  try { pid = JSON.parse(owner.raw)?.pid; } catch { /* corrupt lock */ }
  if (Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff) return !isPidAlive(pid);
  return Date.now() - owner.stat.mtimeMs > UNOWNED_DISPATCH_LOCK_MAX_AGE_MS;
}

function recoverDispatchLock(lock, token) {
  const owner = readDispatchLock(lock);
  if (!owner || !dispatchLockRecoverable(owner)) return;
  const prefix = `${path.basename(lock)}.recover-`;
  const name = `${prefix}${process.pid}-${token}`;
  const dir = path.dirname(lock);
  const intent = path.join(dir, name);
  fs.writeFileSync(intent, '', { flag: 'wx' });
  try {
    // Publish our intent before looking for competitors so only one live
    // recoverer can pass the check and remove this generation of the lock.
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.startsWith(prefix) || entry === name) continue;
      const pid = Number(entry.slice(prefix.length).split('-')[0]);
      if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) continue;
      if (isPidAlive(pid)) return;
      fs.rmSync(path.join(dir, entry), { force: true });
    }
    if (dispatchLockMatches(lock, owner) && dispatchLockRecoverable(owner)) fs.unlinkSync(lock);
  } finally {
    fs.rmSync(intent, { force: true });
  }
}

function acquireDispatchLock(lock, token) {
  const candidate = `${lock}.tmp-${token}`;
  const raw = JSON.stringify({ pid: process.pid, token });
  try {
    fs.writeFileSync(candidate, raw, { flag: 'wx' });
    const owner = { raw, stat: fs.statSync(candidate) };
    // Link the fully initialized owner record into place without replacing a lock.
    try {
      fs.linkSync(candidate, lock);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      recoverDispatchLock(lock, token);
      try { fs.linkSync(candidate, lock); } catch (retryErr) {
        if (retryErr.code === 'EEXIST') throw new Error('Dispatch queue is busy. Retry the command.');
        throw retryErr;
      }
    }
    return owner;
  } finally {
    fs.rmSync(candidate, { force: true });
  }
}

// Serialize read-modify-write so two coordinators cannot claim the same task.
function updateDispatchQueue(change) {
  const file = queuePath();
  const lock = `${file}.lock`;
  const token = randomUUID();
  const tmp = `${file}.tmp-${token}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const owner = acquireDispatchLock(lock, token);
  try {
    const queue = readDispatchQueue();
    const item = change(queue);
    fs.writeFileSync(tmp, JSON.stringify(queue, null, 2) + '\n', { flag: 'wx' });
    if (!dispatchLockMatches(lock, owner)) throw new Error('Dispatch queue lock expired. Retry the command.');
    fs.renameSync(tmp, file);
    return item;
  } finally {
    fs.rmSync(tmp, { force: true });
    if (dispatchLockMatches(lock, owner)) fs.unlinkSync(lock);
  }
}

/** Both send and queue modes persist a task for a coordinator to claim. */
export function enqueueDispatch({ prompt, model, effort = 'med', projectId = null, mode = 'queue' } = {}) {
  const text = String(prompt || '').trim();
  if (!text) throw new Error('Dispatch needs a task prompt');
  if (text.length > 8000) throw new Error('Dispatch prompt too long (max 8000 chars)');
  const pill = EFFORT_PILLS.includes(String(effort)) ? String(effort) : (normalizeEffort(effort) === 'xhigh' ? 'extra' : normalizeEffort(effort) === 'medium' ? 'med' : normalizeEffort(effort));
  if (!EFFORT_PILLS.includes(pill)) throw new Error(`Invalid effort '${effort}' (expected low|med|high|extra)`);
  const item = {
    id: `dq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    prompt: text, model: model ? String(model).slice(0, 80) : 'auto', effort: pill, effortResolved: normalizeEffort(pill === 'extra' ? 'xhigh' : pill),
    projectId, mode: mode === 'send' ? 'send' : 'queue', status: 'queued',
  };
  return updateDispatchQueue((q) => {
    q.items.push(item);
    if (q.items.length > 200) {
      const oldestDone = q.items.findIndex((entry) => entry.status === 'done');
      if (oldestDone !== -1) q.items.splice(oldestDone, 1);
    }
    return item;
  });
}

export function markDispatch(id, status, { projectId } = {}) {
  if (status !== 'claimed' && status !== 'done') throw new Error(`Invalid dispatch status '${status}'`);
  return updateDispatchQueue((q) => {
    const item = q.items.find((entry) => entry.id === id && dispatchInProject(entry, projectId));
    if (!item) throw new Error(`No dispatch item ${id}`);
    const expected = status === 'claimed' ? 'queued' : 'claimed';
    if (item.status === 'done' && status === 'done') return item;
    if (item.status !== expected) throw new Error(`Dispatch ${id} is ${item.status}; expected ${expected}`);
    item.status = status;
    return item;
  });
}
