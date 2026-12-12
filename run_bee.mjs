#!/usr/bin/env node
/**
 * HiveMind Reliable Multi-Provider Bee Runner (cross-platform, Node 22 .cmd safe).
 *
 * Built-in Quality Gate & Escalation Engine:
 *   - For fast builder coding workers (enabled by default unless --no-sol-loop or --read-only):
 *       1. Runs fast build + self-review loop up to --max-sol-tries (default: 5) targeting SELF_SCORE >= 9/10.
 *       2. Updates HiveMind live on every single attempt so the Queen Bee stays right on top of fast cycles.
 *       3. If the fast builder exhausts max tries without reaching target score, AUTOMATICALLY escalates
 *          the task to the escalation model (--astra-model gpt-6.2-astra, --astra-effort high) with the attempt log.
 *       4. Flags needsNeonReview=true on completion so an independent reviewer & Queen Bee audit and sign off.
 *
 * Supports provider effort flags from low up to max (Claude) or ultra (Codex).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import {
  atomicWriteJson,
  buildUsageSnapshot,
  detectCliBinaries,
  getClaudeLimitsPath,
  getClaudeLimitsWritePath,
  loadActiveRolesConfig,
  providerQuotaBlock,
  readUsageState,
} from './lib/usage_core.mjs';
import {
  assertExecutionAdapter, buildExecutionPolicy, isSaveLocked, modelSeat,
  privateWorkerFile, readWorkerProtocol, watchEndNow, workerCancelled,
} from './lib/execution_policy.mjs';
import { getSwarmStateWritePath } from './lib/paths.mjs';
import { terminateWorker } from './lib/process_control.mjs';
import { withStateLock } from './lib/state_lock.mjs';
import {
  heartbeatTimeoutMs, isQueenBee, projectWorkerCount, readSwarmState,
  registerWorkspaceProject, updateSolLoopState, upsertBee,
} from './lib/swarm_core.mjs';
import { spawnCli } from './lib/platform_probe.mjs';
import { CODEX_SPEED_TIERS, PROVIDER_EFFORTS, normalizeEffort } from './lib/swarm_role_prefs.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('/') && PROVIDER_EFFORTS.codex.includes(normalizeEffort(k))) {
      out.effort = normalizeEffort(k);
      continue;
    }
    if (k === '--read-only=true') { out['read-only'] = true; continue; }
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function formatModelDisplay(providerName, modelId) {
  if (providerName === 'claude') {
    const m = modelId.toLowerCase();
    if (m.includes('fable')) return 'Fable 5.2';
    if (m.includes('opus')) return 'Opus 5.5';
    if (m.includes('sonnet')) return 'Sonnet 5.5';
    return modelId;
  }
  const m = modelId.toLowerCase();
  if (m.includes('6.2-sol') || m.includes('sol')) return 'GPT-6.2-Sol';
  if (m.includes('6.2-astra') || m.includes('astra')) return 'GPT-6.2-Astra';
  return modelId;
}

function parseSelfScore(text) {
  if (!text) return null;
  const patterns = [
    /SELF_SCORE\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?/i,
    /(?:self[- ]?grade|self[- ]?score|score|rating)\s*[:=]\s*(\d+(?:\.\d+)?)\s*\/\s*10/i,
    /\b(\d+(?:\.\d+)?)\s*\/\s*10\b/i,
  ];
  for (const re of patterns) {
    const m = String(text).match(re);
    if (m) {
      const val = Number(m[1]);
      if (!Number.isNaN(val) && val >= 0 && val <= 10) return val;
    }
  }
  return null;
}

function checkGateAllowed(providerName) {
  const swarm = readSwarmState();
  if (swarm.protocol === 'wind_down' || workerCancelled(initialProtocol, swarm)) {
    return { ok: false, code: 3, reason: `BLOCKED by HiveMind protocol=${swarm.protocol}` };
  }
  const { providers, rolesConfig, queen } = buildUsageSnapshot(Date.now(), { projectId });
  const selected = providers.find((p) => p.id === providerName);
  const manual = args['force-manual'] === true && providerName === providerId;
  if (isSaveLocked(providers, provider, providerName, manual)) {
    return { ok: false, code: 2, reason: `BLOCKED by HiveMind SAVE lock on provider=${providerName}` };
  }
  if (selected) {
    const policy = rolesConfig.swarmRoles;
    const queenPool = providers.find((p) => p.id === queen.providerId)?.quotaPool;
    const sharesReserve = selected.quotaPool === 'claude' || (queenPool && queenPool !== 'switch-only' && queenPool === selected.quotaPool);
    const block = providerQuotaBlock(selected, {
      hardCapPct: policy.hardQuotaCapPct,
      reservePct: !readOnly && sharesReserve ? policy.claudeQueenReservePct : Infinity,
    });
    if (block) return { ok: false, code: 2, reason: block.reason, wakeAt: policy.autoResetWakeup ? block.wakeAt : null };
  }
  return { ok: true };
}

async function waitForGate(seat = providerId) {
  let gate = checkGateAllowed(seat);
  while (gate.wakeAt) {
    const wakeAt = gate.wakeAt;
    const summary = `${gate.reason} · waiting for quota reset at ${new Date(wakeAt).toISOString()}`;
    saveBee({ id, title, provider, role, status: 'queued', pid: null, summary });
    console.log(`[HiveMind] ${summary}`);
    while (Date.now() < wakeAt) {
      await delay(Math.min(5000, Math.max(0, wakeAt - Date.now())));
      const state = readSwarmState();
      if (state.projects?.[projectId]?.bees?.find((bee) => bee.id === id)?.status !== 'queued') {
        return { ok: false, code: 3, reason: 'Queued quota wakeup cancelled' };
      }
      if (state.protocol === 'end_now' || state.protocol === 'wind_down') return checkGateAllowed(seat);
      const currentProviders = readUsageState(projectId).providers;
      if (!currentProviders[seat] || !loadActiveRolesConfig(projectId).swarmRoles.autoResetWakeup) {
        return { ok: false, code: 2, reason: 'Quota wakeup disabled' };
      }
      if (isSaveLocked(currentProviders, provider, seat, args['force-manual'] === true && seat === providerId)) return checkGateAllowed(seat);
    }
    gate = checkGateAllowed(seat);
  }
  return gate;
}

const args = parseArgs(process.argv.slice(2));
const initialProtocol = readWorkerProtocol();
if (initialProtocol.protocol === 'end_now' || initialProtocol.protocol === 'wind_down') {
  console.error('BLOCKED by HiveMind protocol=' + initialProtocol.protocol);
  process.exit(3);
}
const provider = String(args.provider || '').toLowerCase();
const id = String(args.id || `bee-${Date.now()}`);
const title = String(args.title || id);
const role = String(args.role || 'worker');
const cwd = String(args.cwd || process.cwd());
let projectId;
try {
  projectId = registerWorkspaceProject(cwd, { activate: true })?.project?.id;
} catch { /* non-fatal */ }
projectId ??= readSwarmState().activeProjectId;
const saveBee = (patch) => upsertBee(patch, projectId);
const saveSolLoop = (patch) => updateSolLoopState(patch, projectId);
const promptFile = args['prompt-file'] ? path.resolve(String(args['prompt-file'])) : null;
const promptText = promptFile && fs.existsSync(promptFile)
  ? fs.readFileSync(promptFile, 'utf8')
  : String(args.prompt || '');
const logPath = path.resolve(String(args.log || path.join(os.tmpdir(), `${id}.jsonl`)));
const readOnly = Boolean(args['read-only']);

if (!provider || (provider !== 'claude' && provider !== 'codex')) {
  console.error('Error: --provider must be claude or codex');
  process.exit(1);
}
if (!promptText.trim()) {
  console.error('Error: --prompt or --prompt-file is required');
  process.exit(1);
}

const usageState = readUsageState(projectId);
const model = provider === 'claude'
  ? String(args.model || 'opus')
  : String(args.model || 'gpt-6.2-sol');
const seatForModel = (name) => modelSeat(provider, name);
const providerId = seatForModel(model);
const cli = detectCliBinaries();
const binPath = provider === 'claude' ? cli.claude : cli.codex;
if (!binPath || !fs.existsSync(binPath)) {
  console.error(`Error: ${provider} CLI binary not found`);
  process.exit(1);
}

assertExecutionAdapter({ provider, readOnly, binary: binPath });
const initialGate = checkGateAllowed(providerId);
if (!initialGate.ok && !initialGate.wakeAt) {
  console.error(initialGate.reason);
  process.exit(initialGate.code);
}

fs.mkdirSync(path.dirname(logPath), { recursive: true });

const usageDefaults = usageState.workflow || {};
const { swarmRoles } = loadActiveRolesConfig(projectId);
const effort = args.effort == null ? swarmRoles.providerEfforts[provider] : normalizeEffort(args.effort);
const astraModel = String(args['astra-model'] || 'gpt-6.2-astra');
const astraEffort = args['astra-effort'] == null ? swarmRoles.providerEfforts[provider] : normalizeEffort(args['astra-effort']);
const serviceTier = args['service-tier'] ?? (args.priority ? 'priority' : swarmRoles.codexSpeedTier);
if (![effort, astraEffort].every((tier) => PROVIDER_EFFORTS[provider].includes(tier)) ||
    (provider === 'codex' && !CODEX_SPEED_TIERS.includes(serviceTier))) {
  console.error(`Invalid effort or service tier for ${provider}`);
  process.exit(1);
}
const maxSolTries = Math.max(1, Number(args['max-sol-tries'] || usageDefaults.maxSelfLoopTries || 5));
const maxEscalationTries = Math.max(1, Math.min(5, Number(args['max-escalation-tries'] || usageDefaults.maxEscalationTries || 3)));
const queenFallback = ['orchestrate_only', 'take_over'].includes(usageDefaults.queenFallback) ? usageDefaults.queenFallback : 'orchestrate_only';
const maxQueenTries = Math.max(1, Math.min(3, Number(args['max-queen-tries'] || usageDefaults.maxQueenTries || 2)));
const targetScore = Math.max(1, Math.min(10, Number(args['target-score'] || usageDefaults.targetQualityScore || 9)));

const isSolModel = provider === 'codex' && model.toLowerCase().includes('sol');
const useSolLoop = !readOnly && !args['no-sol-loop'] && (Boolean(args['sol-loop']) || isSolModel);

const limitsState = {
  weeklyPct: null,
  weeklyResetsAt: null,
  fiveHourPct: null,
  fiveHourResetsAt: null,
  status: null,
  source: `run_bee:${id}`,
  updatedAt: null,
};
const limitsReadFile = getClaudeLimitsPath();
const limitsWriteFile = getClaudeLimitsWritePath();
try {
  if (fs.existsSync(limitsReadFile)) {
    Object.assign(limitsState, JSON.parse(fs.readFileSync(limitsReadFile, 'utf8')));
  }
} catch { /* ignore */ }

function pctFromUtil(u) {
  if (typeof u !== 'number' || Number.isNaN(u)) return null;
  return Number(Math.max(0, Math.min(100, u <= 1.05 ? u * 100 : u)).toFixed(1));
}

function inspectClaudeLine(line) {
  if (!line || !line.includes('rate_limit_event')) return;
  try {
    const obj = JSON.parse(line);
    const info = obj?.rate_limit_info || obj?.payload?.rate_limit_info || obj;
    if (!info) return;
    let changed = false;
    const uw = info.unifiedWindows;
    if (uw?.seven_day && typeof uw.seven_day.utilization === 'number') {
      limitsState.weeklyPct = pctFromUtil(uw.seven_day.utilization);
      if (typeof uw.seven_day.resetsAt === 'number') limitsState.weeklyResetsAt = uw.seven_day.resetsAt;
      changed = true;
    }
    if (uw?.five_hour && typeof uw.five_hour.utilization === 'number') {
      limitsState.fiveHourPct = pctFromUtil(uw.five_hour.utilization);
      if (typeof uw.five_hour.resetsAt === 'number') limitsState.fiveHourResetsAt = uw.five_hour.resetsAt;
      changed = true;
    }
    if (!changed && typeof info.utilization === 'number') {
      const pct = pctFromUtil(info.utilization);
      const t = String(info.rateLimitType || '').toLowerCase();
      if (t.includes('seven') || t.includes('week')) {
        limitsState.weeklyPct = pct;
        if (typeof info.resetsAt === 'number') limitsState.weeklyResetsAt = info.resetsAt;
        changed = true;
      } else if (t.includes('five') || t.includes('5h')) {
        limitsState.fiveHourPct = pct;
        if (typeof info.resetsAt === 'number') limitsState.fiveHourResetsAt = info.resetsAt;
        changed = true;
      }
    }
    if (changed) {
      limitsState.status = info.status || limitsState.status;
      limitsState.updatedAt = new Date().toISOString();
      atomicWriteJson(limitsWriteFile, limitsState);
    }
  } catch { /* ignore */ }
}

async function runSinglePass({ runModel, runEffort, passPromptText, appendLog, attemptNum, maxAttempts, escalated, escalationAttempt = 0, maxEscAttempts = maxEscalationTries, summaryText }) {
  const modelDisplay = formatModelDisplay(provider, runModel) + (escalated ? ' (Escalated)' : '');
  const usePromptFile = promptFile && passPromptText === promptText;
  let tempFile, child, logStream, heartbeat, finishWatch;
  try {
    if (provider === 'claude') tempFile = privateWorkerFile('mcp', '{"mcpServers":{}}\n');
    else if (!usePromptFile) tempFile = privateWorkerFile('prompt', passPromptText);
    const policy = buildExecutionPolicy({
      provider, binary: binPath, model: runModel, effort: runEffort, serviceTier, cwd,
      readOnly, dangerouslyBypass: true, json: true,
      promptFile: provider === 'codex' ? (tempFile || promptFile) : undefined,
      mcpFile: provider === 'claude' ? tempFile : undefined,
    });

    // Serialize spawn and PID registration with the board sweep. The
    // protocol file can change independently while this lock is held.
    withStateLock(getSwarmStateWritePath(), () => {
      const state = readSwarmState();
      const current = state.projects[projectId]?.bees.find((b) => b.id === id);
      if (workerCancelled(initialProtocol, state) || state.protocol === 'wind_down' ||
          ['stopped', 'cancelling', 'kill_failed'].includes(current?.status)) {
        throw Object.assign(new Error('Worker launch cancelled'), { exitCode: 130 });
      }
      if (state.protocol === 'normal' && !isQueenBee({ id, role }) && projectWorkerCount(state, projectId, id)) {
        throw Object.assign(new Error('NORMAL worker slot is occupied in this project'), { exitCode: 3 });
      }
      child = spawnCli(binPath, policy.args, {
        cwd, stdio: [provider === 'claude' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        windowsHide: true, detached: process.platform !== 'win32',
      });
      child.on('error', (err) => console.error('[HiveMind] Worker spawn error:', err.message));
      const published = saveBee({
        id, title, model: modelDisplay, provider, role, effort: runEffort,
        status: 'working', pid: child.pid ?? null, log: logPath,
        solAttempts: attemptNum, maxSolAttempts: maxAttempts, escalationAttempts: escalationAttempt,
        maxEscalationAttempts: maxEscAttempts, escalatedToAstra: Boolean(escalated),
        needsNeonReview: false, round: attemptNum, maxRounds: maxAttempts,
        summary: summaryText || `Running ${modelDisplay} (try ${attemptNum}/${maxAttempts})`,
      });
      if (workerCancelled(initialProtocol, published)) {
        throw Object.assign(new Error('Worker launch cancelled'), { exitCode: 130 });
      }
    });
    finishWatch = watchEndNow(child, initialProtocol);
    heartbeat = setInterval(() => {
      try { saveBee({ id, status: 'working' }); }
      catch (err) { console.error('[HiveMind] Heartbeat failed:', err.message); }
    }, Math.max(100, Math.min(10_000, heartbeatTimeoutMs() / 3)));
    heartbeat.unref();
    logStream = fs.createWriteStream(logPath, { flags: appendLog ? 'a' : 'w', encoding: 'utf8' });
    if (appendLog) {
      logStream.write('\n' + JSON.stringify({ type: 'hivemind.pass', attempt: attemptNum,
        escalationAttempt, model: runModel, escalated: Boolean(escalated) }) + '\n');
    }
    console.log(`[HiveMind] Spawned ${id} (${modelDisplay}, effort=${runEffort}, try ${attemptNum}/${maxAttempts}, PID ${child.pid}) -> ${logPath}`);

    let lastAgentText = '';
    const rlOut = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rlOut.on('line', (line) => {
      logStream.write(line + '\n');
      if (provider === 'claude') inspectClaudeLine(line);
      try {
        const obj = JSON.parse(line);
        if (provider === 'claude' && obj.type === 'result' && typeof obj.result === 'string') {
          lastAgentText = obj.result;
        } else if (provider === 'codex' && obj.type === 'item.completed' && obj.item?.type === 'agent_message' && typeof obj.item.text === 'string') {
          lastAgentText = obj.item.text;
        }
      } catch { /* ignore non-JSON progress */ }
    });
    child.stderr.on('data', (chunk) => logStream.write(chunk));
    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(usePromptFile
        ? `Read the complete task specification at ${promptFile} using the Read tool and execute every requirement faithfully.`
        : passPromptText);
    }
    const code = await new Promise((resolve, reject) => {
      logStream.on('error', reject);
      child.once('close', resolve);
    });
    clearInterval(heartbeat);
    const cancelled = finishWatch();
    finishWatch = null;
    await new Promise((resolve) => logStream.end(resolve));
    if (cancelled) {
      saveBee({ id, status: 'stopped', summary: 'Stopped by END NOW' });
      throw Object.assign(new Error('Stopped by END NOW'), { exitCode: 130 });
    }
    return { exitCode: typeof code === 'number' ? code : 1, lastAgentText, modelDisplay };
  } catch (err) {
    if (child?.pid && child.exitCode === null && !child.signalCode) terminateWorker(child.pid);
    throw err;
  } finally {
    clearInterval(heartbeat);
    finishWatch?.();
    if (logStream && !logStream.writableEnded) logStream.end();
    if (tempFile) fs.rmSync(tempFile, { force: true });
  }
}

async function main() {
  const gate = await waitForGate();
  if (!gate.ok) {
    console.error(gate.reason);
    process.exit(gate.code);
  }
  if (!useSolLoop) {
    const res = await runSinglePass({
      runModel: model,
      runEffort: effort,
      passPromptText: promptText,
      appendLog: false,
      attemptNum: 1,
      maxAttempts: 1,
      escalated: false,
      summaryText: String(args.summary || `Running ${formatModelDisplay(provider, model)} (${provider})`),
    });
    const firstLine = (res.lastAgentText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    const needsNeon = !readOnly && provider === 'codex' && res.exitCode === 0;
    saveBee({
      id,
      status: res.exitCode === 0 ? 'done' : 'failed',
      needsNeonReview: needsNeon,
      summary: res.exitCode === 0
        ? (needsNeon ? `[AWAITING REVIEW >=${targetScore}/10] ${firstLine || `Completed ${title}`}` : (firstLine || `Completed ${title}`))
        : `Exited with code ${res.exitCode}${firstLine ? ': ' + firstLine : ''}`,
    });
    console.log(`[HiveMind] ${id} (${res.modelDisplay}) exited with code ${res.exitCode}${needsNeon ? ' [REVIEW_REQUIRED]' : ''}`);
    if (res.lastAgentText) {
      console.log('\n--- FINAL RESULT ---\n' + res.lastAgentText.slice(0, 4000));
    }
    process.exit(res.exitCode);
  }

  let bestSolScore = null;
  let lastReport = '';
  const attemptHistory = [];

  for (let attempt = 1; attempt <= maxSolTries; attempt++) {
    const gate = await waitForGate();
    if (!gate.ok) {
      saveBee({ id, status: 'stopped', summary: gate.reason });
      console.error(gate.reason);
      process.exit(gate.code);
    }

    const rubricFooter = [
      '',
      '=== HIVEMIND MANDATORY SELF-LOOP RUBRIC ===',
      `Attempt ${attempt} of ${maxSolTries} (Target: honest >= ${targetScore}/10; if still < ${targetScore}/10 after ${maxSolTries} tries, HiveMind auto-escalates to ${astraModel}).`,
      '1. Implement or strictly refine the requested changes — zero shortcuts, zero regressions, zero build/lint/test hygiene violations.',
      '2. Perform a thorough, honest self-audit of every changed file, edge case, error path, visual/UX polish, and test suite result.',
      '   EXTERNAL BENCHMARK RULE: Grade strictly against real production standards and active project benchmarks in hive.md — never grade against prior drafts.',
      '3. Fix any issues you find before finishing this attempt.',
      `4. End your final message with an exact line: SELF_SCORE: <number>/10 (be strictly honest — independent reviewers and the Queen Bee will verify your score).`,
    ].join('\n');

    const passPrompt = attempt === 1
      ? `${promptText}\n${rubricFooter}`
      : [
          promptText,
          '',
          `=== SELF-LOOP REWORK PASS (Attempt ${attempt}/${maxSolTries}) ===`,
          `Your previous attempt scored ${bestSolScore !== null ? `${bestSolScore}/10` : 'unscored/failed'} (below ${targetScore}/10 target).`,
          'Previous self-review summary:',
          lastReport.slice(0, 2200),
          '',
          'Fix every remaining gap, edge case, and defect now, verify cleanly, and re-score honestly.',
          rubricFooter,
        ].join('\n');

    saveSolLoop({
      round: attempt,
      maxRounds: maxSolTries,
      targetScore,
      activeRunner: model,
      escalatedToAstra: false,
      neonSignoff: 'pending',
      status: 'running',
      summary: `Fast self-loop attempt ${attempt}/${maxSolTries} on "${title}" (target >=${targetScore}/10)`,
    });

    const res = await runSinglePass({
      runModel: model,
      runEffort: effort,
      passPromptText: passPrompt,
      appendLog: attempt > 1,
      attemptNum: attempt,
      maxAttempts: maxSolTries,
      escalated: false,
      summaryText: `Self-loop try ${attempt}/${maxSolTries} (target >=${targetScore}/10)`,
    });

    lastReport = res.lastAgentText || '';
    const parsedScore = res.exitCode === 0 ? parseSelfScore(lastReport) : null;
    if (parsedScore !== null) bestSolScore = parsedScore;
    attemptHistory.push(`Try ${attempt}: exit=${res.exitCode}, selfScore=${parsedScore ?? 'n/a'} — ${lastReport.replace(/\s+/g, ' ').trim().slice(0, 180)}`);

    saveSolLoop({
      round: attempt,
      solScore: parsedScore,
      status: (parsedScore !== null && parsedScore >= targetScore) ? 'awaiting_neon' : 'running',
      summary: `Try ${attempt}/${maxSolTries}: SELF_SCORE=${parsedScore ?? 'n/a'}/10${parsedScore !== null && parsedScore >= targetScore ? ' -> Awaiting independent review!' : ''}`,
    });

    if (res.exitCode === 0 && parsedScore !== null && parsedScore >= targetScore) {
      const firstLine = lastReport.replace(/\s+/g, ' ').trim().slice(0, 200);
      saveBee({
        id,
        status: 'done',
        solScore: parsedScore,
        solAttempts: attempt,
        maxSolAttempts: maxSolTries,
        escalatedToAstra: false,
        needsNeonReview: true,
        summary: `[AWAITING REVIEW >=${targetScore}/10] Hit ${parsedScore}/10 on try ${attempt}/${maxSolTries} — ${firstLine}`,
      });
      console.log(`[HiveMind] ${id} hit SELF_SCORE=${parsedScore}/10 on try ${attempt}/${maxSolTries} [REVIEW_REQUIRED]`);
      console.log('\n--- FINAL RESULT ---\n' + lastReport.slice(0, 4000));
      process.exit(0);
    }
  }

  const escGate = await waitForGate(seatForModel(astraModel));
  if (!escGate.ok) {
    saveBee({ id, status: 'stopped', summary: escGate.reason });
    console.error(escGate.reason);
    process.exit(escGate.code);
  }

  console.log(`[HiveMind] Exhausted ${maxSolTries}/${maxSolTries} tries (best SELF_SCORE=${bestSolScore ?? 'n/a'}/10 < ${targetScore}/10) — AUTO-ESCALATING "${id}" to ${astraModel} (${astraEffort})!`);

  saveSolLoop({
    round: maxSolTries,
    maxRounds: maxSolTries,
    activeRunner: astraModel,
    solScore: bestSolScore,
    escalatedToAstra: true,
    neonSignoff: 'pending',
    status: 'escalated_astra',
    summary: `Failed to reach >=${targetScore}/10 in ${maxSolTries} tries (best=${bestSolScore ?? 'n/a'}) -> Escalated to ${astraModel} (${astraEffort})!`,
  });

  const astraPrompt = [
    promptText,
    '',
    `=== HIVEMIND AUTO-ESCALATION TO ${astraModel.toUpperCase()} ===`,
    `The fast builder attempted this task ${maxSolTries} times and did NOT reach >= ${targetScore}/10 (best self-score: ${bestSolScore ?? 'n/a'}/10).`,
    'Attempt log:',
    ...attemptHistory,
    '',
    `Take full ownership now: inspect the workspace cleanly, resolve every root cause properly (no quick hacks), verify build/lint/test hygiene, and end with SELF_SCORE: <number>/10. Independent reviewers and the Queen Bee will verify your result to >= ${targetScore}/10.`,
  ].join('\n');

  let astraRes = null;
  let astraScore = null;
  let finalEscAttempt = 0;

  for (let escTry = 1; escTry <= maxEscalationTries; escTry++) {
    const loopGate = await waitForGate(seatForModel(astraModel));
    if (!loopGate.ok) {
      saveBee({ id, status: 'stopped', escalationAttempts: finalEscAttempt, maxEscalationAttempts: maxEscalationTries, summary: loopGate.reason });
      console.error(loopGate.reason);
      process.exit(loopGate.code);
    }
    finalEscAttempt = escTry;
    const escPrompt = escTry === 1
      ? astraPrompt
      : [
          astraPrompt,
          '',
          `=== ESCALATION REWORK PASS (Escalation Try ${escTry}/${maxEscalationTries}) ===`,
          `Previous escalation attempt scored ${astraScore ?? 'unscored'}/10 (below ${targetScore}/10).`,
          'Previous report excerpt:',
          (astraRes?.lastAgentText || '').slice(0, 2000),
          '',
          `Fix every remaining issue cleanly and end with SELF_SCORE: <number>/10 (target >= ${targetScore}/10).`,
        ].join('\n');

    astraRes = await runSinglePass({
      runModel: astraModel,
      runEffort: astraEffort,
      passPromptText: escPrompt,
      appendLog: true,
      attemptNum: maxSolTries,
      maxAttempts: maxSolTries,
      escalated: true,
      escalationAttempt: escTry,
      maxEscAttempts: maxEscalationTries,
      summaryText: `Escalation try ${escTry}/${maxEscalationTries} (${astraModel} ${astraEffort}) after ${maxSolTries}/${maxSolTries}`,
    });

    astraScore = astraRes.exitCode === 0 ? parseSelfScore(astraRes.lastAgentText) : null;
    if (astraRes.exitCode === 0 && astraScore !== null && astraScore >= targetScore) break;
  }

  const firstLine = (astraRes?.lastAgentText || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const escOk = astraRes?.exitCode === 0;
  const exhaustedBoth = !escOk || astraScore === null || astraScore < targetScore;
  const fallbackTag = exhaustedBoth
    ? (queenFallback === 'take_over'
        ? `[QUEEN FALLBACK: Step In & Take Over · up to ${maxQueenTries} Queen tries]`
        : '[ORCHESTRATE ONLY: Flagged for review/user after max tries]')
    : `[ESCALATED · AWAITING REVIEW >=${targetScore}/10]`;
  saveBee({
    id,
    status: escOk ? 'done' : 'failed',
    model: `${formatModelDisplay(provider, astraModel)} (Escalated)`,
    solScore: astraScore ?? bestSolScore,
    solAttempts: maxSolTries,
    maxSolAttempts: maxSolTries,
    escalationAttempts: finalEscAttempt,
    maxEscalationAttempts: maxEscalationTries,
    escalatedToAstra: true,
    needsNeonReview: escOk || exhaustedBoth,
    summary: escOk
      ? `${fallbackTag} Auto-Escalator try ${finalEscAttempt}/${maxEscalationTries} finished (score=${astraScore ?? 'n/a'}/10) — ${firstLine}`
      : `${fallbackTag} Auto-Escalator failed code=${astraRes?.exitCode ?? 1} — ${firstLine}`,
  });

  saveSolLoop({
    round: maxSolTries,
    activeRunner: astraModel,
    solScore: astraScore ?? bestSolScore,
    escalatedToAstra: true,
    neonSignoff: 'pending',
    status: astraRes.exitCode === 0 ? 'awaiting_neon' : 'failed',
    summary: astraRes.exitCode === 0
      ? `Escalated (${astraScore ?? 'n/a'}/10) -> Awaiting independent review >=${targetScore}/10!`
      : `Escalation failed (exit ${astraRes.exitCode})`,
  });

  console.log(`[HiveMind] ${id} (Escalated) exited with code ${astraRes.exitCode}${astraRes.exitCode === 0 ? ' [REVIEW_REQUIRED]' : ''}`);
  if (astraRes.lastAgentText) {
    console.log('\n--- FINAL RESULT ---\n' + astraRes.lastAgentText.slice(0, 4000));
  }
  process.exit(astraRes.exitCode);
}

main().catch((err) => {
  console.error(`[HiveMind] Fatal runner error: ${err.message}`);
  process.exit(err.exitCode ?? 1);
});
