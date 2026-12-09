#!/usr/bin/env node
/**
 * HiveMind Reliable Multi-Provider Bee Runner (Windows-safe, zero PowerShell stdin hangs).
 *
 * Built-in Quality Gate & Escalation Engine:
 *   - For GPT-6.2-Sol coding workers (enabled by default unless --no-sol-loop or --read-only):
 *       1. Runs fast Sol build + self-review loop up to --max-sol-tries (default: 5) targeting SELF_SCORE >= 9/10.
 *       2. Updates HiveMind live on every single attempt so Neon XHigh stays right on top of fast Sol cycles.
 *       3. If Sol tries 5 times and STILL cannot get itself to >= 9/10, AUTOMATICALLY delegates/escalates
 *          the task to GPT-6.2-Astra (--astra-model gpt-6.2-astra, --astra-effort high) with Sol's attempt log.
 *       4. Always flags needsNeonReview=true on completion so Carbon 4 (High) can optionally 2nd-opinion score
 *          and Gemini 4 Neon (XHigh) MUST independently audit & grade >= 9/10 (never trusting Sol's self-score).
 *
 * Usage:
 *   node run_bee.mjs --provider claude --id bee-name --title "..." --prompt-file path.txt --log path.jsonl [--cwd dir] [--model opus]
 *   node run_bee.mjs --provider codex  --id bee-name --title "..." --prompt-file path.txt --log path.jsonl [--cwd dir] [--model gpt-6.2-sol] [--effort medium] [--sol-loop] [--max-sol-tries 5] [--target-score 9] [--no-sol-loop] [--read-only]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  atomicWriteJson,
  detectCliBinaries,
  getClaudeLimitsPath,
  readUsageState,
} from './lib/usage_core.mjs';
import { readSwarmState, registerWorkspaceProject, updateSolLoopState, upsertBee } from './lib/swarm_core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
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
    return modelId.toLowerCase().includes('opus') ? 'Opus 5.5' : modelId;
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
  if (swarm.protocol === 'wind_down' || swarm.protocol === 'end_now') {
    return { ok: false, code: 3, reason: `BLOCKED by HiveMind protocol=${swarm.protocol}` };
  }
  const usageState = readUsageState();
  if (usageState.providers?.[providerName]?.priority === 'SAVE') {
    return { ok: false, code: 2, reason: `BLOCKED by HiveMind SAVE lock on provider=${providerName}` };
  }
  return { ok: true };
}

const args = parseArgs(process.argv.slice(2));
const provider = String(args.provider || '').toLowerCase();
const id = String(args.id || `bee-${Date.now()}`);
const title = String(args.title || id);
const role = String(args.role || 'worker');
const cwd = String(args.cwd || process.cwd());
try {
  registerWorkspaceProject(cwd, { activate: true });
} catch { /* non-fatal */ }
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

const initialGate = checkGateAllowed(provider);
if (!initialGate.ok) {
  console.error(initialGate.reason);
  process.exit(initialGate.code);
}

const cli = detectCliBinaries();
const binPath = provider === 'claude' ? cli.claude : cli.codex;
if (!binPath || !fs.existsSync(binPath)) {
  console.error(`Error: ${provider} CLI binary not found`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(logPath), { recursive: true });

const usageDefaults = readUsageState().workflow || {};
const model = provider === 'claude'
  ? String(args.model || 'opus')
  : String(args.model || 'gpt-6.2-sol');
const effort = String(args.effort || 'medium');
const astraModel = String(args['astra-model'] || 'gpt-6.2-astra');
const astraEffort = String(args['astra-effort'] || 'high');
const maxSolTries = Math.max(1, Number(args['max-sol-tries'] || usageDefaults.maxSelfLoopTries || 5));
const maxEscalationTries = Math.max(1, Math.min(5, Number(args['max-escalation-tries'] || usageDefaults.maxEscalationTries || 3)));
const queenFallback = ['orchestrate_only', 'take_over'].includes(usageDefaults.queenFallback) ? usageDefaults.queenFallback : 'orchestrate_only';
const maxQueenTries = Math.max(1, Math.min(3, Number(args['max-queen-tries'] || usageDefaults.maxQueenTries || 2)));
const targetScore = Math.max(1, Math.min(10, Number(args['target-score'] || usageDefaults.targetQualityScore || 9)));

const isSolModel = provider === 'codex' && model.toLowerCase().includes('sol');
const useSolLoop = !readOnly && !args['no-sol-loop'] && (Boolean(args['sol-loop']) || isSolModel);

// Live Claude rate_limit_event tap
const limitsState = {
  weeklyPct: null,
  weeklyResetsAt: null,
  fiveHourPct: null,
  fiveHourResetsAt: null,
  status: null,
  source: `run_bee:${id}`,
  updatedAt: null,
};
const limitsFile = getClaudeLimitsPath();
try {
  if (fs.existsSync(limitsFile)) {
    Object.assign(limitsState, JSON.parse(fs.readFileSync(limitsFile, 'utf8')));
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
      atomicWriteJson(limitsFile, limitsState);
    }
  } catch { /* ignore */ }
}

function runSinglePass({ runModel, runEffort, passPromptText, appendLog, attemptNum, maxAttempts, escalated, escalationAttempt = 0, maxEscAttempts = maxEscalationTries, summaryText }) {
  return new Promise((resolve) => {
    const modelDisplay = formatModelDisplay(provider, runModel) + (escalated ? ' (Escalated)' : '');
    const logStream = fs.createWriteStream(logPath, { flags: appendLog ? 'a' : 'w', encoding: 'utf8' });
    if (appendLog) {
      logStream.write(`\n{"type":"hivemind.pass","attempt":${attemptNum},"escalationAttempt":${escalationAttempt},"model":"${runModel}","escalated":${Boolean(escalated)}}\n`);
    }

    let spawnArgs;
    let tempPromptPath = null;
    if (provider === 'claude') {
      const emptyMcp = path.join(os.tmpdir(), 'hivemind_empty_mcp.json');
      fs.writeFileSync(emptyMcp, '{"mcpServers":{}}\n', 'utf8');
      const finalPrompt = (promptFile && passPromptText === promptText)
        ? `Read the complete task specification at ${promptFile} using the Read tool and execute every requirement faithfully.`
        : passPromptText;
      spawnArgs = [
        '-p', '--verbose', '--output-format', 'stream-json',
        '--permission-mode', readOnly ? 'plan' : 'bypassPermissions',
        '--model', runModel,
        '--strict-mcp-config', '--mcp-config', emptyMcp,
        '--', finalPrompt,
      ];
    } else {
      let effectivePromptFile = promptFile;
      if (passPromptText !== promptText || !effectivePromptFile) {
        tempPromptPath = path.join(os.tmpdir(), `hivemind_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}_try${attemptNum}.txt`);
        fs.writeFileSync(tempPromptPath, passPromptText, 'utf8');
        effectivePromptFile = tempPromptPath;
      }
      const finalPrompt = `Read the complete task specification file at "${effectivePromptFile}" first, then execute every requirement faithfully.`;
      spawnArgs = [
        'exec',
        '-m', runModel,
        '-c', `model_reasoning_effort=${runEffort}`,
        '-C', cwd,
        '--skip-git-repo-check',
        '--dangerously-bypass-approvals-and-sandbox',
        '--color', 'never',
        '--json',
        finalPrompt,
      ];
    }

    const child = spawn(binPath, spawnArgs, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    upsertBee({
      id,
      title,
      model: modelDisplay,
      provider,
      role,
      status: 'working',
      pid: child.pid,
      log: logPath,
      solAttempts: attemptNum,
      maxSolAttempts: maxAttempts,
      escalationAttempts: escalationAttempt,
      maxEscalationAttempts: maxEscAttempts,
      escalatedToAstra: Boolean(escalated),
      needsNeonReview: false,
      round: attemptNum,
      maxRounds: maxAttempts,
      summary: summaryText || `Running ${modelDisplay} (try ${attemptNum}/${maxAttempts})`,
    });

    console.log(`[HiveMind] Spawned ${id} (${modelDisplay}, try ${attemptNum}/${maxAttempts}, PID ${child.pid}) -> ${logPath}`);

    let lastAgentText = '';
    const rlOut = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rlOut.on('line', (line) => {
      logStream.write(`${line}\n`);
      if (provider === 'claude') inspectClaudeLine(line);
      try {
        const obj = JSON.parse(line);
        if (provider === 'claude' && obj.type === 'result' && typeof obj.result === 'string') {
          lastAgentText = obj.result;
        } else if (provider === 'codex' && obj.type === 'item.completed' && obj.item?.type === 'agent_message' && typeof obj.item.text === 'string') {
          lastAgentText = obj.item.text;
        }
      } catch { /* ignore */ }
    });

    child.stderr.on('data', (chunk) => {
      logStream.write(chunk);
    });

    child.on('close', (code) => {
      logStream.end();
      if (tempPromptPath) {
        try { fs.unlinkSync(tempPromptPath); } catch { /* ignore */ }
      }
      const exitCode = typeof code === 'number' ? code : 1;
      resolve({ exitCode, lastAgentText, modelDisplay });
    });
  });
}

async function main() {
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
    upsertBee({
      id,
      status: res.exitCode === 0 ? 'done' : 'failed',
      needsNeonReview: needsNeon,
      summary: res.exitCode === 0
        ? (needsNeon ? `[AWAITING NEON >=9/10] ${firstLine || `Completed ${title}`}` : (firstLine || `Completed ${title}`))
        : `Exited with code ${res.exitCode}${firstLine ? ': ' + firstLine : ''}`,
    });
    console.log(`[HiveMind] ${id} (${res.modelDisplay}) exited with code ${res.exitCode}${needsNeon ? ' [NEON_REVIEW_REQUIRED]' : ''}`);
    if (res.lastAgentText) {
      console.log('\n--- FINAL RESULT ---\n' + res.lastAgentText.slice(0, 4000));
    }
    process.exit(res.exitCode);
  }

  // === AUTOMATED SOL SELF-LOOP (<=5 TRIES TO >=9/10) -> AUTO-ESCALATE TO ASTRA -> MANDATORY NEON >=9/10 AUDIT ===
  let bestSolScore = null;
  let lastReport = '';
  let lastExit = 1;
  const attemptHistory = [];

  for (let attempt = 1; attempt <= maxSolTries; attempt++) {
    const gate = checkGateAllowed(provider);
    if (!gate.ok) {
      upsertBee({ id, status: 'stopped', summary: gate.reason });
      console.error(gate.reason);
      process.exit(gate.code);
    }

    const rubricFooter = [
      '',
      '=== HIVEMIND MANDATORY SOL SELF-LOOP RUBRIC ===',
      `Attempt ${attempt} of ${maxSolTries} (Target: honest >= ${targetScore}/10; if still < ${targetScore}/10 after ${maxSolTries} tries, HiveMind auto-escalates to GPT-6.2-Astra).`,
      '1. Implement or strictly refine the requested changes — zero shortcuts, zero floating/colliding geometry, zero Unity 6 hygiene violations.',
      '2. Perform a brutal, honest self-audit of every changed file, edge case, road/building clearance, visual polish, and compile hygiene.',
      '   EXTERNAL BENCHMARK RULE: Grade strictly against real shipped games (Neversoft Tony Hawk Underground / THPS for skate lines/gaps/rails; Schedule I for tactile stations/UI/ambience) — NEVER grade against our own prior drafts!',
      '3. Fix any issues you find before finishing this attempt.',
      `4. End your final message with an exact line: SELF_SCORE: <number>/10 (be brutally honest — Gemini 4 Neon XHigh & Carbon 4 High will independently audit and reject biased scores!).`,
    ].join('\n');

    const passPrompt = attempt === 1
      ? `${promptText}\n${rubricFooter}`
      : [
          promptText,
          '',
          `=== SOL SELF-LOOP REWORK PASS (Attempt ${attempt}/${maxSolTries}) ===`,
          `Your previous attempt scored ${bestSolScore !== null ? `${bestSolScore}/10` : 'unscored/failed'} (below ${targetScore}/10 target).`,
          'Previous self-review summary:',
          lastReport.slice(0, 2200),
          '',
          'Fix every remaining gap, edge case, and polish defect now, verify cleanly, and re-score honestly.',
          rubricFooter,
        ].join('\n');

    updateSolLoopState({
      round: attempt,
      maxRounds: maxSolTries,
      targetScore,
      activeRunner: model,
      escalatedToAstra: false,
      neonSignoff: 'pending',
      status: 'running',
      summary: `Sol fast self-loop attempt ${attempt}/${maxSolTries} on "${title}" (target >=${targetScore}/10)`,
    });

    const res = await runSinglePass({
      runModel: model,
      runEffort: effort,
      passPromptText: passPrompt,
      appendLog: attempt > 1,
      attemptNum: attempt,
      maxAttempts: maxSolTries,
      escalated: false,
      summaryText: `Sol self-loop try ${attempt}/${maxSolTries} (target >=${targetScore}/10)`,
    });

    lastExit = res.exitCode;
    lastReport = res.lastAgentText || '';
    const parsedScore = res.exitCode === 0 ? parseSelfScore(lastReport) : null;
    if (parsedScore !== null) bestSolScore = parsedScore;
    attemptHistory.push(`Try ${attempt}: exit=${res.exitCode}, selfScore=${parsedScore ?? 'n/a'} — ${lastReport.replace(/\s+/g, ' ').trim().slice(0, 180)}`);

    updateSolLoopState({
      round: attempt,
      solScore: parsedScore,
      status: (parsedScore !== null && parsedScore >= targetScore) ? 'awaiting_neon' : 'running',
      summary: `Sol try ${attempt}/${maxSolTries}: SELF_SCORE=${parsedScore ?? 'n/a'}/10${parsedScore !== null && parsedScore >= targetScore ? ' -> Awaiting independent Carbon/Neon >=9/10 audit!' : ''}`,
    });

    if (res.exitCode === 0 && parsedScore !== null && parsedScore >= targetScore) {
      const firstLine = lastReport.replace(/\s+/g, ' ').trim().slice(0, 200);
      upsertBee({
        id,
        status: 'done',
        solScore: parsedScore,
        solAttempts: attempt,
        maxSolAttempts: maxSolTries,
        escalatedToAstra: false,
        needsNeonReview: true,
        summary: `[AWAITING NEON >=9/10] Sol hit ${parsedScore}/10 on try ${attempt}/${maxSolTries} — ${firstLine}`,
      });
      console.log(`[HiveMind] ${id} (GPT-6.2-Sol) hit SELF_SCORE=${parsedScore}/10 on try ${attempt}/${maxSolTries} [NEON_REVIEW_REQUIRED]`);
      console.log('\n--- FINAL RESULT ---\n' + lastReport.slice(0, 4000));
      process.exit(0);
    }
  }

  // === 5-TRY THRESHOLD REACHED WITHOUT SOL >= 9/10 => AUTO-ESCALATE TO GPT-6.2-ASTRA ===
  const escGate = checkGateAllowed(provider);
  if (!escGate.ok) {
    upsertBee({ id, status: 'stopped', summary: escGate.reason });
    console.error(escGate.reason);
    process.exit(escGate.code);
  }

  console.log(`[HiveMind] Sol exhausted ${maxSolTries}/${maxSolTries} tries (best SELF_SCORE=${bestSolScore ?? 'n/a'}/10 < ${targetScore}/10) — AUTO-ESCALATING "${id}" to ${astraModel} (${astraEffort})!`);

  updateSolLoopState({
    round: maxSolTries,
    maxRounds: maxSolTries,
    activeRunner: astraModel,
    solScore: bestSolScore,
    escalatedToAstra: true,
    neonSignoff: 'pending',
    status: 'escalated_astra',
    summary: `Sol failed to reach >=${targetScore}/10 in ${maxSolTries} tries (best=${bestSolScore ?? 'n/a'}) -> Escalated to GPT-6.2-Astra (${astraEffort})!`,
  });

  const astraPrompt = [
    promptText,
    '',
    `=== HIVEMIND AUTO-ESCALATION TO GPT-6.2-ASTRA ===`,
    `GPT-6.2-Sol attempted this task ${maxSolTries} times and did NOT reach >= ${targetScore}/10 (best self-score: ${bestSolScore ?? 'n/a'}/10).`,
    'Attempt log:',
    ...attemptHistory,
    '',
    'Take full ownership now: inspect the workspace state cleanly, resolve every root cause properly (no quick hacks), verify compile/hygiene, and end with SELF_SCORE: <number>/10. Carbon 4 (High) and Gemini 4 Neon (XHigh) will independently audit your result to >= 9/10.',
  ].join('\n');

  let astraRes = null;
  let astraScore = null;
  let finalEscAttempt = 0;

  for (let escTry = 1; escTry <= maxEscalationTries; escTry++) {
    const loopGate = checkGateAllowed(provider);
    if (!loopGate.ok) {
      upsertBee({ id, status: 'stopped', escalationAttempts: finalEscAttempt, maxEscalationAttempts: maxEscalationTries, summary: loopGate.reason });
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
      summaryText: `Escalation try ${escTry}/${maxEscalationTries} (${astraModel} ${astraEffort}) after Sol ${maxSolTries}/${maxSolTries}`,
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
    : `[ESCALATED->ASTRA · AWAITING NEON >=${targetScore}/10]`;
  upsertBee({
    id,
    status: escOk ? 'done' : 'failed',
    model: 'GPT-6.2-Astra (Escalated)',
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

  updateSolLoopState({
    round: maxSolTries,
    activeRunner: astraModel,
    solScore: astraScore ?? bestSolScore,
    escalatedToAstra: true,
    neonSignoff: 'pending',
    status: astraRes.exitCode === 0 ? 'awaiting_neon' : 'failed',
    summary: astraRes.exitCode === 0
      ? `Escalated to Astra (${astraScore ?? 'n/a'}/10) -> Awaiting independent Carbon/Neon >=9/10 audit!`
      : `Astra escalation failed (exit ${astraRes.exitCode})`,
  });

  console.log(`[HiveMind] ${id} (GPT-6.2-Astra Escalated) exited with code ${astraRes.exitCode}${astraRes.exitCode === 0 ? ' [NEON_REVIEW_REQUIRED]' : ''}`);
  if (astraRes.lastAgentText) {
    console.log('\n--- FINAL RESULT ---\n' + astraRes.lastAgentText.slice(0, 4000));
  }
  process.exit(astraRes.exitCode);
}

main().catch((err) => {
  console.error(`[HiveMind] Fatal runner error: ${err.message}`);
  process.exit(1);
});
