#!/usr/bin/env node
import { normalizeStageCommand, normalizeStageFlags, stageOutput } from './lib/stage_schema.mjs';
import {
  buildSwarmSnapshot,
  clearFailedBees,
  readSwarmState,
  recordCouncilReview,
  recordApproval,
  registerWorkspaceProject,
  removeBee,
  resolveSwarmDispatch,
  setSwarmHeader,
  setSwarmProtocol,
  updateBuilderLoopState,
  upsertAttempt,
  upsertBee,
} from './lib/swarm_core.mjs';
import { openHeadlessLogin, runHeadlessSync } from './lib/headless_reader.mjs';
import { loadActiveRolesConfig, providerWorkerFamily } from './lib/usage_core.mjs';
import { normalizeEffort } from './lib/swarm_role_prefs.mjs';
import { enqueueDispatch, markDispatch, readDispatchQueue, resolvePipeline, runPipeline, syncPipelineConfigs } from './lib/pipeline_core.mjs';
import { buildScoutDigest } from './lib/scout_core.mjs';

const args = process.argv.slice(2);
const cmd = normalizeStageCommand((args[0] || 'status').toLowerCase());

function parseFlags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq > 0) {
        out[tok.slice(2, eq)] = tok.slice(eq + 1);
      } else {
        const key = tok.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[key] = next;
          i++;
        } else {
          out[key] = true;
        }
      }
    }
  }
  return out;
}

try {
  const flags = normalizeStageFlags(parseFlags(args.slice(1)));
  const requestedProtocol = cmd === 'set-protocol'
    ? String(flags.mode || flags.protocol || (args[1]?.startsWith('--') ? '' : args[1]) || '').trim().toLowerCase()
    : null;

  // Automatically register the calling Antigravity workspace whenever hive_cli runs in a real project
  const autoTrackCmds = new Set([
    'set-protocol', 'set-header', 'upsert', 'builder-loop',
    'council-review', 'approval-review', 'remove', 'clear-fails', 'attempt',
  ]);
  const previewPipeline = cmd === 'run-pipeline' && flags['dry-run'];
  if (requestedProtocol !== 'end_now' && !previewPipeline && !flags.project && (autoTrackCmds.has(cmd) || flags.cwd)) {
    try {
      registerWorkspaceProject(flags.cwd || process.cwd(), { activate: true });
    } catch { /* non-fatal */ }
  }

  if (cmd === 'protocol' || cmd === 'mode') {
    const st = readSwarmState();
    const projectId = flags.project || st.activeProjectId;
    const { orchestrationMode } = loadActiveRolesConfig(projectId);
    console.log(flags.json
      ? JSON.stringify({ protocol: st.protocol, projectId, orchestrationMode,
          ...(orchestrationMode === 'swarm' && cmd === 'mode' ? { swarm: resolveSwarmDispatch(projectId, { state: st }) } : {}) })
      : cmd === 'mode' ? orchestrationMode : st.protocol);
    process.exit(0);
  }

  if (cmd === 'set-protocol') {
    const res = setSwarmProtocol(requestedProtocol, flags.reason || '');
    console.log(JSON.stringify({
      protocol: res.protocol,
      orchestrationMode: loadActiveRolesConfig(res.state.activeProjectId).orchestrationMode,
      lastRunProtocol: res.lastRunProtocol,
      killedPids: res.killedPids,
      stoppedIds: res.stoppedIds,
      cancellingIds: res.cancellingIds,
      killFailedIds: res.killFailedIds,
    }));
    process.exit(0);
  }

  if (cmd === 'headless-sync' || cmd === 'refresh-usage') {
    const res = await runHeadlessSync({ allowUninitialized: Boolean(flags.force), timed: false });
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === 'headless-login') {
    const res = openHeadlessLogin();
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === 'set-header') {
    const st = setSwarmHeader({
      title: flags.title,
      subtitle: flags.subtitle || flags.goal,
      badge: flags.badge || flags.wave,
    });
    console.log(JSON.stringify(st.header));
    process.exit(0);
  }

  if (cmd === 'upsert') {
    const id = flags.id || (args[1] && !args[1].startsWith('--') ? args[1] : undefined);
    const pidVal = flags.pid === 'null' ? null : flags.pid !== undefined ? Number(flags.pid) : undefined;
    const scoreVal = flags.score !== undefined ? Number(flags.score) : undefined;
    const builderScoreVal = flags['builder-score'] !== undefined
      ? Number(flags['builder-score'])
      : (flags['iterator-score'] !== undefined ? Number(flags['iterator-score']) : undefined);
    const reviewScoreVal = flags['review-score'] !== undefined ? Number(flags['review-score']) : undefined;
    const approvalScoreVal = flags['approval-score'] !== undefined ? Number(flags['approval-score']) : undefined;
    const builderAttemptsVal = flags['builder-attempts'] !== undefined ? Number(flags['builder-attempts']) : undefined;
    const maxBuilderAttemptsVal = flags['max-builder-attempts'] !== undefined ? Number(flags['max-builder-attempts']) : undefined;
    const escAttemptsVal = flags['escalation-attempts'] !== undefined ? Number(flags['escalation-attempts']) : undefined;
    const maxEscAttemptsVal = flags['max-escalation-attempts'] !== undefined ? Number(flags['max-escalation-attempts']) : undefined;
    const proofImagesVal = typeof flags['proof-images'] === 'string'
      ? flags['proof-images'].split(',').map((s) => s.trim()).filter(Boolean)
      : undefined;
    let councilReviewsVal;
    if (typeof flags['council-reviews'] === 'string' && flags['council-reviews'].trim()) {
      try {
        const parsed = JSON.parse(flags['council-reviews']);
        if (Array.isArray(parsed)) councilReviewsVal = parsed;
      } catch { /* ignore invalid JSON */ }
    }
    const result = upsertBee({
      id,
      title: flags.title ?? flags.name,
      model: flags.model,
      runner: flags.runner,
      provider: flags.provider,
      role: flags.role,
      effort: flags.effort !== undefined ? normalizeEffort(flags.effort) : (
        flags.status === 'working' && flags.provider && flags.role !== 'queen'
          ? loadActiveRolesConfig().swarmRoles.providerEfforts[providerWorkerFamily({ id: flags.provider })]
          : undefined
      ),
      status: flags.status,
      exitCode: typeof flags['exit-code'] === 'string' ? Number(flags['exit-code']) : undefined,
      pid: Number.isNaN(pidVal) ? undefined : pidVal,
      log: flags.log,
      summary: flags.summary,
      score: Number.isNaN(scoreVal) ? undefined : scoreVal,
      builderScore: Number.isNaN(builderScoreVal) ? undefined : builderScoreVal,
      reviewScore: Number.isNaN(reviewScoreVal) ? undefined : reviewScoreVal,
      approvalScore: Number.isNaN(approvalScoreVal) ? undefined : approvalScoreVal,
      approvalVerdict: flags['approval-verdict'],
      escalatorScore: flags['escalator-score'] !== undefined ? Number(flags['escalator-score']) : undefined,
      councilReviews: councilReviewsVal,
      builderAttempts: Number.isNaN(builderAttemptsVal) ? undefined : builderAttemptsVal,
      maxBuilderAttempts: Number.isNaN(maxBuilderAttemptsVal) ? undefined : maxBuilderAttemptsVal,
      escalationAttempts: Number.isNaN(escAttemptsVal) ? undefined : escAttemptsVal,
      maxEscalationAttempts: Number.isNaN(maxEscAttemptsVal) ? undefined : maxEscAttemptsVal,
      escalated: flags['escalated'] !== undefined ? String(flags['escalated']) !== 'false' : undefined,
      awaitingApproval: flags['awaiting-approval'] !== undefined ? String(flags['awaiting-approval']) !== 'false' : undefined,
      proofImages: proofImagesVal,
    }, flags.project);
    const saved = result.projects[flags.project || result.activeProjectId]?.bees.find((b) => b.id === id);
    console.log(saved ? `Upserted bee "${id}" (status=${saved.status})` : `Ignored bee "${id}" (protocol=${result.protocol})`);
    process.exit(0);
  }

  if (cmd === 'attempt') {
    const id = flags.id || (args[1] && !args[1].startsWith('--') ? args[1] : undefined);
    if (!id) throw new Error('attempt requires --id <id>');
    const data = {};
    if (flags['force-override'] === true || flags['force-override'] === 'true') data.forceOverride = true;
    if (flags['verdict-status'] || flags['verdict-score'] !== undefined || flags['verdict-summary']) {
      data.verdict = {};
      if (flags['verdict-status']) data.verdict.status = String(flags['verdict-status']);
      if (flags['verdict-score'] !== undefined) data.verdict.score = Number(flags['verdict-score']);
      if (flags['verdict-summary']) data.verdict.summary = String(flags['verdict-summary']);
    }
    if (flags['audit-model'] || flags['audit-score'] !== undefined || flags['audit-summary']) {
      data.audit = {};
      if (flags['audit-model']) data.audit.model = String(flags['audit-model']);
      if (flags['audit-score'] !== undefined) data.audit.score = Number(flags['audit-score']);
      if (flags['audit-summary']) data.audit.summary = String(flags['audit-summary']);
    }
    if (flags['council-model'] || flags['council-score'] !== undefined || flags['council-verdict'] || flags['council-summary']) {
      data.councilReview = {
        model: flags['council-model'] ? String(flags['council-model']) : (flags['council-provider'] ? String(flags['council-provider']) : undefined),
        provider: flags['council-provider'] ? String(flags['council-provider']) : undefined,
        name: flags['council-name'] ? String(flags['council-name']) : undefined,
        score: flags['council-score'] !== undefined ? Number(flags['council-score']) : undefined,
        verdict: flags['council-verdict'] ? String(flags['council-verdict']) : undefined,
        summary: flags['council-summary'] ? String(flags['council-summary']) : undefined,
        blockers: flags['council-blockers'] ? String(flags['council-blockers']) : undefined,
      };
    }
    const iterScoreRaw = flags['builder-score'] !== undefined ? flags['builder-score'] : flags['iterator-score'];
    if (iterScoreRaw !== undefined && Number.isFinite(Number(iterScoreRaw))) {
      data.builderScore = Number(iterScoreRaw);
    }
    if (flags.note || flags.status) {
      data.attempt = {
        status: flags.status || 'done',
        model: flags.model || '',
        note: flags.note || '',
      };
    }
    const trail = upsertAttempt(id, data);
    console.log(JSON.stringify(trail));
    process.exit(0);
  }

  if (cmd === 'builder-loop') {
    const patch = {};
    if (flags.round !== undefined) patch.round = Number(flags.round);
    if (flags.max !== undefined) patch.maxRounds = Number(flags.max);
    if (flags.status !== undefined) patch.status = String(flags.status);
    if (flags['active-runner'] !== undefined) patch.activeRunner = String(flags['active-runner']);
    if (flags['builder-score'] !== undefined) patch.builderScore = Number(flags['builder-score']);
    if (flags['review-score'] !== undefined) patch.reviewScore = Number(flags['review-score']);
    if (flags['approval-score'] !== undefined) patch.approvalScore = Number(flags['approval-score']);
    if (flags['approval-status'] !== undefined) patch.approvalStatus = String(flags['approval-status']);
    if (flags['escalated'] !== undefined) patch.escalated = String(flags['escalated']) !== 'false';
    if (flags.summary !== undefined) patch.summary = String(flags.summary);
    const st = updateBuilderLoopState(patch);
    console.log(JSON.stringify(stageOutput(st.builderLoop)));
    process.exit(0);
  }

  if (cmd === 'council-review') {
    const id = flags.id || args[1];
    const score = flags.score ?? args[2];
    const res = recordCouncilReview({ id, score, provider: flags.provider, summary: flags.summary });
    console.log(`Council review recorded for "${id}": ${res.bee.reviewScore}/10 (still awaiting independent sign-off)`);
    process.exit(0);
  }

  if (cmd === 'approval-review') {
    const id = flags.id || args[1];
    const score = flags.score ?? args[2];
    const res = recordApproval({ id, score, verdict: flags.verdict, summary: flags.summary, forceOverride: flags['force-override'] === true || flags['force-override'] === 'true' });
    console.log(`Final review for "${id}": ${res.bee.approvalScore}/10 => ${res.approved ? 'APPROVED' : 'REWORK REQUIRED'}`);
    process.exit(0);
  }

  if (cmd === 'remove') {
    const id = flags.id || args[1];
    if (!id) throw new Error('remove requires --id <id> or <id>');
    const res = removeBee(id);
    console.log(`Removed ${res.removed} bee(s) matching "${id}"`);
    process.exit(0);
  }

  if (cmd === 'clear-fails') {
    const res = clearFailedBees();
    console.log(`Cleared ${res.cleared} failed bee(s) into FINISHED`);
    process.exit(0);
  }

  if (cmd === 'sync-config') {
    const res = syncPipelineConfigs({ write: !flags['dry-run'] });
    console.log(JSON.stringify({ drift: res.drift, healed: res.synced, pipeline: res.pipeline }, null, 2));
    process.exit(0);
  }

  if (cmd === 'resolve-pipeline') {
    const projectId = flags.project || readSwarmState().activeProjectId;
    console.log(JSON.stringify(resolvePipeline({ projectId }), null, 2));
    process.exit(0);
  }

  if (cmd === 'run-pipeline') {
    const task = flags.task || (args[1] && !args[1].startsWith('--') ? args[1] : '');
    const files = typeof flags.files === 'string' ? flags.files.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = runPipeline({
      task, files, projectId: flags.project, cwd: flags.cwd || process.cwd(),
      runId: flags['run-id'] || flags.id, dryRun: Boolean(flags['dry-run']),
    });
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  }

  if (cmd === 'scout') {
    const files = typeof flags.files === 'string' ? flags.files.split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (!flags.query || !files.length) throw new Error('scout requires --query "..." --files a,b,c');
    const root = flags.cwd || process.cwd();
    const d = buildScoutDigest({ files, query: String(flags.query), root });
    if (d.verification.accuracy < 1) throw new Error(`Scout digest rejected: ${d.verification.verified}/${d.verification.total} citations verbatim`);
    console.log(d.digest);
    console.error(`[scout] ~${d.tokens} tok, citations ${d.verification.verified}/${d.verification.total} verbatim`);
    process.exit(0);
  }

  if (cmd === 'dispatch') {
    const prompt = flags.prompt || flags.task || (args[1] && !args[1].startsWith('--') ? args[1] : '');
    const item = enqueueDispatch({
      prompt, model: flags.model, effort: flags.effort || 'med',
      projectId: flags.project || readSwarmState().activeProjectId, mode: flags.send ? 'send' : 'queue',
    });
    console.log(JSON.stringify(item));
    process.exit(0);
  }

  if (cmd === 'dispatch-list') {
    const projectId = flags.project || readSwarmState().activeProjectId;
    console.log(JSON.stringify(readDispatchQueue({ projectId }).items, null, 2));
    process.exit(0);
  }

  if (cmd === 'dispatch-claim' || cmd === 'dispatch-done') {
    const id = flags.id || (args[1] && !args[1].startsWith('--') ? args[1] : '');
    if (typeof id !== 'string' || !id) throw new Error(`${cmd} requires --id <dispatch-id>`);
    const projectId = flags.project || readSwarmState().activeProjectId;
    const { orchestrationMode } = loadActiveRolesConfig(projectId);
    const swarm = cmd === 'dispatch-claim' && orchestrationMode === 'swarm' ? resolveSwarmDispatch(projectId) : null;
    if (swarm && (!swarm.availableWorkerSlots || !swarm.worker.ok || !swarm.coordinator.ready)) {
      throw new Error(`Swarm dispatch blocked: protocol=${swarm.protocol}, slots=${swarm.availableWorkerSlots}, worker=${swarm.worker.reason || 'ready'}, coordinator=${swarm.coordinator.reason || 'ready'}`);
    }
    const item = markDispatch(id, cmd === 'dispatch-claim' ? 'claimed' : 'done', { projectId });
    console.log(JSON.stringify({ ...item, orchestrationMode, ...(swarm ? { swarm } : {}) }));
    process.exit(0);
  }

  if (cmd === 'json') {
    const snapshot = buildSwarmSnapshot();
    const { orchestrationMode, swarmRoles, swarmConfig } = loadActiveRolesConfig(snapshot.activeProjectId);
    console.log(JSON.stringify({ ...snapshot, orchestrationMode, swarmRoles, swarmConfig }, null, 2));
    process.exit(0);
  }

  if (cmd === 'status') {
    const snap = buildSwarmSnapshot();
    const { orchestrationMode, swarmRoles: policy } = loadActiveRolesConfig(snap.activeProjectId);
    const awaiting = snap.counts.awaitingApproval || 0;
    console.log(`HiveMind [${snap.protocol.toUpperCase()}] | ${snap.header.title} (${snap.counts.finished}/${snap.counts.total} done, ${snap.counts.working} working, ${snap.counts.failed} failed, ${snap.counts.queued} queued, ${awaiting} awaiting approval)`);
    console.log(`  Workflow mode: ${orchestrationMode === 'swarm' ? 'Swarm' : 'Pipeline'}`);
    console.log(`  Worker effort: ${Object.entries(policy.providerEfforts).map(([provider, effort]) => `${provider}=${effort}`).join(', ')} | Codex speed=${policy.codexSpeedTier} | reserve=${policy.claudeQueenReservePct}% | cap=${policy.hardQuotaCapPct}% | auto-wakeup=${policy.autoResetWakeup}`);
    if (snap.wave?.ok && snap.wave.title) {
      console.log(`  Wave: ${snap.wave.title} (${snap.wave.done}/${snap.wave.total})`);
    }
    console.log(`  Queen: ${snap.queen.active ? `ACTIVE ${snap.queen.bee.id} (${snap.queen.bee.elapsedSec}s)` : `Standby — ${snap.queen.lastSummary}`}`);
    if (snap.builderLoop) {
      const sl = snap.builderLoop;
      console.log(`  Builder loop: ${sl.status} | Try ${sl.round || 0}/${sl.maxRounds || 5} (${sl.activeRunner || 'unassigned'}) | Builder=${sl.builderScore ?? '-'} Council=${sl.reviewScore ?? '-'} Approval=${sl.approvalScore ?? '-'} (${sl.approvalStatus || 'pending'})${sl.escalated ? ' [ESCALATED]' : ''}`);
    }
    for (const b of snap.working) {
      console.log(`  [WORKING] ${b.id} (${b.model}, pid=${b.pid ?? '-'}, ${b.elapsedSec}s${b.builderAttempts ? `, try ${b.builderAttempts}/${b.maxBuilderAttempts || 5}` : ''}) :: ${b.latestActivity}`);
    }
    for (const b of snap.finished.filter((x) => x.awaitingApproval)) {
      console.log(`  [APPROVAL NEEDED] ${b.id} (${b.model}, Builder=${b.builderScore ?? '-'}, Council=${b.reviewScore ?? '-'}${b.escalated ? ', ESCALATED' : ''}) :: ${b.summary}`);
    }
    for (const b of snap.failedQueued) {
      console.log(`  [${b.status.toUpperCase()}] ${b.id} (${b.model}) :: ${b.summary || b.latestActivity}`);
    }
    process.exit(0);
  }

  console.error([
    'Usage: node hive_cli.mjs <command> [flags]   (/hive is the unified chat command; /hivemind is an alias)',
    '  run-pipeline --task "..." [--files a,b] [--project <id>] [--run-id <id>] [--dry-run]   resolve configured Step 1.1 Scout -> 1 Iterator -> 2 Escalator -> 3 Council -> 4 Queen and log attempts',
    '  resolve-pipeline [--project <id>] | sync-config [--dry-run] | scout --query "..." --files a,b',
    '  dispatch --prompt "..." [--model <id>] [--effort low|med|high|extra] [--send] [--project <id>]   save to dispatch_queue.json (queue mode by default)',
    '  dispatch-list [--project <id>]   list dispatch items for the active or selected project',
    '  dispatch-claim --id <dispatch-id> [--project <id>]   claim a queued dispatch',
    '  dispatch-done --id <dispatch-id> [--project <id>]   complete a claimed dispatch',
    '  protocol [--json] | mode [--project <id>] [--json]',
    '  set-protocol [--mode] <full_tilt|full_send|normal|wind_down|end_now> [--reason "..."]',
    '  headless-sync [--force] | refresh-usage | headless-login',
    '  set-header --title "..." --subtitle "..." --badge "..."',
    '  upsert --id <id> [--title ...] [--model ...] [--runner ...] [--provider ...] [--role ...] [--status working|queued|done|failed|stopped] [--pid <n>] [--exit-code <n>] [--log <path>] [--summary "..."]',
    '  attempt --id <id> [--verdict-status ...] [--verdict-score <n>] [--force-override] [--verdict-summary "..."] [--council-model <id> --council-score <n> --council-verdict approved|rework|pass --council-summary "..."] [--builder-score <n> | --iterator-score <n>] [--note "..."]',
    '  builder-loop [--round <n>] [--max <5>] [--status ...] [--active-runner ...] [--builder-score <n>] [--review-score <n>] [--approval-score <n>] [--approval-status pending|approved|rejected] [--escalated true|false] [--summary "..."]',
    '  council-review --id <id> --score <0-10> [--summary "..."]',
    '  approval-review --id <id> --score <0-10> [--verdict approve|rework] [--force-override] [--summary "..."]',
    '  remove <id>',
    '  clear-fails',
    '  status',
    '  json',
  ].join('\n'));
  process.exit(1);
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
