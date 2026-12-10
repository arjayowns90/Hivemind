#!/usr/bin/env node
// Clean cross-platform Node runner for headless Codex CLI workers (GPT-6.2 Astra / Sol).
// Streams live stdout/stderr progress into --log for HiveMind, enforces WIND DOWN / END NOW protocols,
// records live usage limits via rl_store.mjs, and writes the final message to --out.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { writeCodexRateLimits } from "./hooks/rl_store.mjs";
import { getProtocolReadPath, getSwarmStateReadPath, readJsonSafe } from "./lib/paths.mjs";
import { findCodexBinary, spawnCli } from "./lib/platform_probe.mjs";
import { CODEX_SPEED_TIERS, PROVIDER_EFFORTS, codexServiceTierArgs, normalizeEffort } from "./lib/swarm_role_prefs.mjs";
import { loadActiveRolesConfig } from "./lib/usage_core.mjs";

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const VALID_EFFORTS = new Set(PROVIDER_EFFORTS.codex);

function readHiveProtocol() {
  const p = readJsonSafe(getProtocolReadPath(), null);
  if (typeof p?.protocol === "string") return p.protocol;
  const j = readJsonSafe(getSwarmStateReadPath(), null);
  return typeof j?.protocol === "string" ? j.protocol : "full_send";
}

export function parseCodexLimitResetSec(text, nowMs = Date.now()) {
  const s = String(text || "");
  const mDate = s.match(/try again (?:at|on)\s+([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (mDate) {
    const mon = MONTHS[mDate[1].slice(0, 3).toLowerCase()];
    if (mon != null) {
      const day = Number(mDate[2]);
      const now = new Date(nowMs);
      let year = mDate[3] ? Number(mDate[3]) : now.getFullYear();
      let hr = Number(mDate[4]);
      const min = Number(mDate[5] || 0);
      const ap = mDate[6]?.toLowerCase();
      if (ap === "pm" && hr < 12) hr += 12;
      else if (ap === "am" && hr === 12) hr = 0;
      const d = new Date(year, mon, day, hr, min, 0, 0);
      if (!mDate[3] && d.getTime() <= nowMs) d.setFullYear(year + 1);
      if (Number.isFinite(d.getTime())) return Math.floor(d.getTime() / 1000);
    }
  }
  const mRel = s.match(/try again in\s+(?:(\d+)\s*d(?:ay)?s?\s*)?(?:(\d+)\s*h(?:our|r)?s?\s*)?(?:(\d+)\s*m(?:in(?:ute)?)?s?)?/i);
  if (mRel && (mRel[1] || mRel[2] || mRel[3])) {
    const ms = (Number(mRel[1] || 0) * 86400 + Number(mRel[2] || 0) * 3600 + Number(mRel[3] || 0) * 60) * 1000;
    if (ms > 0) return Math.floor((nowMs + ms) / 1000);
  }
  return null;
}

function detectCodexLimitText(text) {
  const s = String(text || "");
  if (!/hit your usage limit|usage limit reached|rate limit exceeded/i.test(s)) return;
  const nowMs = Date.now();
  const resetsAt = parseCodexLimitResetSec(s, nowMs);
  const deltaH = resetsAt ? (resetsAt * 1000 - nowMs) / 3.6e6 : 24;
  if (deltaH > 6) {
    writeCodexRateLimits({ source: "codex-weekly-limit-hit", secondary: { used_percentage: 100, resets_at: resetsAt }, at: nowMs });
  } else {
    writeCodexRateLimits({ source: "codex-5h-limit-hit", primary: { used_percentage: 100, resets_at: resetsAt }, at: nowMs });
  }
}

function requireVal(argv, i, flag) {
  if (i + 1 >= argv.length || argv[i + 1] === undefined) {
    throw new Error(`Missing value for ${flag}`);
  }
  return argv[i + 1];
}

function parseArgs(argv) {
  const o = {
    model: "gpt-6.2-astra",
    effort: undefined,
    promptFile: "",
    cwd: process.cwd(),
    log: "",
    out: "",
    readOnly: false,
    serviceTier: undefined,
    forceManual: false,
    dangerouslyBypass: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--model") { o.model = requireVal(argv, i, a); i++; }
    else if (a === "--effort") { o.effort = requireVal(argv, i, a); i++; }
    else if (a === "--prompt-file") { o.promptFile = requireVal(argv, i, a); i++; }
    else if (a === "--cwd") { o.cwd = requireVal(argv, i, a); i++; }
    else if (a === "--log") { o.log = requireVal(argv, i, a); i++; }
    else if (a === "--out") { o.out = requireVal(argv, i, a); i++; }
    else if (a === "--read-only") o.readOnly = true;
    else if (a === "--service-tier") { o.serviceTier = requireVal(argv, i, a); i++; }
    else if (a === "--priority") o.priority = true;
    else if (a === "--force-manual") o.forceManual = true;
    else if (a === "--dangerously-bypass") o.dangerouslyBypass = true;
    else if (a.startsWith("--")) throw new Error(`Unknown flag: ${a}`);
  }
  if (o.serviceTier !== undefined && !CODEX_SPEED_TIERS.includes(o.serviceTier)) {
    throw new Error(`Invalid --service-tier '${o.serviceTier}' (expected ${CODEX_SPEED_TIERS.join("|")})`);
  }
  if (o.priority) o.serviceTier ??= "priority";
  if (o.effort !== undefined) o.effort = normalizeEffort(o.effort);
  if (o.effort !== undefined && !VALID_EFFORTS.has(o.effort)) {
    throw new Error(`Invalid --effort '${o.effort}' (expected ${[...VALID_EFFORTS].join("|")})`);
  }
  return o;
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(`run_codex_worker: ${err.message}`);
  process.exit(1);
}
const initProto = readHiveProtocol();
if (!opts.forceManual && (initProto === "wind_down" || initProto === "end_now")) {
  const msg = `[blocked] HiveMind protocol is ${initProto} — refusing to launch Codex CLI worker.`;
  if (opts.log) {
    fs.mkdirSync(path.dirname(opts.log), { recursive: true });
    fs.writeFileSync(opts.log, msg + "\n", "utf8");
  }
  console.error(`CODEX_WORKER_BLOCKED_BY_PROTOCOL=${initProto}`);
  process.exit(2);
}

const codexExe = findCodexBinary();
if (!codexExe) {
  console.error("Codex CLI binary not found on this machine.");
  process.exit(1);
}
if (!opts.promptFile || !fs.existsSync(opts.promptFile)) {
  console.error(`Prompt file not found: ${opts.promptFile || "(missing --prompt-file)"}`);
  process.exit(1);
}

const promptText = fs.readFileSync(opts.promptFile, "utf8");
if (opts.effort === undefined || opts.serviceTier === undefined) {
  const { swarmRoles } = loadActiveRolesConfig();
  opts.effort ??= swarmRoles.providerEfforts.codex;
  opts.serviceTier ??= swarmRoles.codexSpeedTier;
}
if (opts.log) {
  fs.mkdirSync(path.dirname(opts.log), { recursive: true });
  fs.writeFileSync(opts.log, `[start] model=${opts.model} effort=${opts.effort} serviceTier=${opts.serviceTier} readOnly=${opts.readOnly}\n`, "utf8");
}

const args = [
  "exec",
  "--skip-git-repo-check",
  "-m", opts.model,
  "-c", `model_reasoning_effort="${opts.effort}"`,
  "-C", opts.cwd,
];
args.push(...codexServiceTierArgs(opts.serviceTier));
if (opts.readOnly) {
  args.push("-s", "read-only", "--ephemeral");
} else if (opts.dangerouslyBypass) {
  args.push("--dangerously-bypass-approvals-and-sandbox");
} else {
  args.push("--sandbox", "workspace-write");
}
if (opts.out) {
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  args.push("-o", opts.out);
}
args.push("-");

let stderrBuf = "";
let stdoutTail = "";
const writeLogLines = (txt) => {
  if (!opts.log) return;
  for (const l of String(txt).split(/\r?\n/)) {
    const t = l.trim();
    if (t) {
      try { fs.appendFileSync(opts.log, t.slice(0, 180) + "\n", "utf8"); } catch { /* ignore */ }
    }
  }
};

function killChildTree(childProc) {
  if (!childProc?.pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(childProc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 4000 });
    } else {
      try { process.kill(-childProc.pid, "SIGTERM"); } catch { childProc.kill("SIGTERM"); }
      const forceKill = setTimeout(() => {
        try { process.kill(-childProc.pid, "SIGKILL"); } catch { /* already exited */ }
        try { childProc.kill("SIGKILL"); } catch { /* already exited */ }
      }, 1500);
      forceKill.unref();
    }
  } catch { /* ignore */ }
}

let child;
try {
  child = spawnCli(codexExe, args, {
    cwd: opts.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  });
} catch (err) {
  const msg = `[err] Failed to spawn Codex CLI: ${err?.message || err}`;
  writeLogLines(msg);
  console.error(msg);
  console.log("CODEX_WORKER_EXIT=1");
  process.exit(1);
}

let killedByEndNow = false;
let finished = false;

const endNowWatch = setInterval(() => {
  if (readHiveProtocol() === "end_now" && !opts.forceManual && !killedByEndNow) {
    killedByEndNow = true;
    writeLogLines("[stopped] HiveMind END NOW triggered — killing Codex CLI worker tree.");
    killChildTree(child);
  }
}, 1500);
endNowWatch.unref();

child.on("error", (err) => {
  if (finished) return;
  finished = true;
  clearInterval(endNowWatch);
  const msg = `[err] Codex CLI spawn error: ${err?.message || err}`;
  writeLogLines(msg);
  console.error(msg);
  console.log("CODEX_WORKER_EXIT=1");
  process.exit(1);
});
child.stdin?.on("error", () => {});

child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  const txt = String(chunk);
  stdoutTail = (stdoutTail + txt).slice(-4000);
  writeLogLines(txt);
});
child.stderr.on("data", (chunk) => {
  const txt = String(chunk);
  stderrBuf = (stderrBuf + txt).slice(-16_000);
  writeLogLines(txt);
});
child.on("close", (code) => {
  if (finished) return;
  finished = true;
  clearInterval(endNowWatch);
  if (!killedByEndNow && code !== 0) {
    detectCodexLimitText(stderrBuf || stdoutTail);
  }
  writeLogLines(`[done] exit=${code}`);
  const finalCode = killedByEndNow ? 130 : (code ?? 1);
  console.log(`CODEX_WORKER_EXIT=${finalCode}`);
  process.exit(finalCode);
});
try {
  child.stdin.end(promptText, "utf8");
} catch { /* handled by error/close */ }
