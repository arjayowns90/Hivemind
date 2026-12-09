#!/usr/bin/env node
// Clean cross-platform Node runner for headless Claude CLI workers (Opus / Sonnet / Fable / Queen).
// Passes --strict-mcp-config --no-session-persistence, streams live 1-line progress to --log for Hivemind,
// updates rate-limit files live via rl_store.mjs, enforces WIND DOWN / END NOW protocols,
// and writes the final assistant text to --out.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { writeFromUnifiedWindows, writeClaudeRateLimits } from "../hooks/rl_store.mjs";
import { getProtocolReadPath, getSwarmStateReadPath, readJsonSafe } from "./paths.mjs";
import { findClaudeBinary, spawnCli } from "./platform_probe.mjs";

const VALID_EFFORTS = new Set(["low", "medium", "high", "xhigh"]);

function readHiveProtocol() {
  const p = readJsonSafe(getProtocolReadPath(), null);
  if (typeof p?.protocol === "string") return p.protocol;
  const j = readJsonSafe(getSwarmStateReadPath(), null);
  return typeof j?.protocol === "string" ? j.protocol : "full_tilt";
}

function requireVal(argv, i, flag) {
  if (i + 1 >= argv.length || argv[i + 1] === undefined) {
    throw new Error(`Missing value for ${flag}`);
  }
  return argv[i + 1];
}

function parseArgs(argv) {
  const o = {
    model: "claude-opus-5-5",
    effort: "medium",
    promptFile: "",
    cwd: process.cwd(),
    log: "",
    out: "",
    addDirs: [],
    readOnly: false,
    chrome: false,
    forceManual: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--model") { o.model = requireVal(argv, i, a); i++; }
    else if (a === "--effort") { o.effort = requireVal(argv, i, a); i++; }
    else if (a === "--prompt-file") { o.promptFile = requireVal(argv, i, a); i++; }
    else if (a === "--cwd") { o.cwd = requireVal(argv, i, a); i++; }
    else if (a === "--log") { o.log = requireVal(argv, i, a); i++; }
    else if (a === "--out") { o.out = requireVal(argv, i, a); i++; }
    else if (a === "--add-dir") { o.addDirs.push(requireVal(argv, i, a)); i++; }
    else if (a === "--read-only") o.readOnly = true;
    else if (a === "--chrome") o.chrome = true;
    else if (a === "--force-manual") o.forceManual = true;
    else if (a.startsWith("--")) throw new Error(`Unknown flag: ${a}`);
  }
  const EFFORT_ALIASES = { l: "low", low: "low", m: "medium", med: "medium", medium: "medium", h: "high", high: "high", x: "xhigh", extra: "xhigh", xhigh: "xhigh" };
  o.effort = EFFORT_ALIASES[String(o.effort || "").toLowerCase()] || o.effort;
  if (!VALID_EFFORTS.has(o.effort)) {
    throw new Error(`Invalid --effort '${o.effort}' (expected low|med|medium|high|extra|xhigh)`);
  }
  return o;
}

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(`run_claude_worker: ${err.message}`);
  process.exit(1);
}
const initProto = readHiveProtocol();
if (!opts.forceManual && (initProto === "wind_down" || initProto === "end_now")) {
  const msg = `[blocked] Hivemind protocol is ${initProto} — refusing to launch Claude CLI worker.`;
  if (opts.log) {
    fs.mkdirSync(path.dirname(opts.log), { recursive: true });
    fs.writeFileSync(opts.log, msg + "\n", "utf8");
  }
  console.error(`CLAUDE_WORKER_BLOCKED_BY_PROTOCOL=${initProto}`);
  process.exit(2);
}

const claudeExe = findClaudeBinary();
if (!claudeExe) {
  console.error("Claude CLI binary not found on this machine.");
  process.exit(1);
}
if (!opts.promptFile || !fs.existsSync(opts.promptFile)) {
  console.error(`Prompt file not found: ${opts.promptFile || "(missing --prompt-file)"}`);
  process.exit(1);
}

const promptText = fs.readFileSync(opts.promptFile, "utf8");
if (opts.log) {
  fs.mkdirSync(path.dirname(opts.log), { recursive: true });
  fs.writeFileSync(opts.log, `[start] model=${opts.model} effort=${opts.effort} readOnly=${opts.readOnly}\n`, "utf8");
}

const mcpFlags = opts.chrome
  ? (opts.readOnly ? ["--chrome", "--strict-mcp-config"] : ["--chrome"])
  : ["--strict-mcp-config"];

const args = [
  "-p",
  "--no-session-persistence",
  ...mcpFlags,
  "--verbose",
  "--output-format", "stream-json",
  "--model", opts.model,
  "--effort", opts.effort,
];
if (opts.readOnly) {
  args.push("--tools", "Read,Grep,Glob");
} else {
  args.push("--dangerously-skip-permissions");
}
for (const d of opts.addDirs) {
  if (fs.existsSync(d)) args.push("--add-dir", d);
}

const appendLog = (line) => {
  if (!opts.log || !line) return;
  try { fs.appendFileSync(opts.log, line + "\n", "utf8"); } catch { /* ignore */ }
};

let buf = "";
let stderrBuf = "";
let modelId = opts.model;
let lastRl = null;
let finalResult = null;

const detectCapText = (txt) => {
  if (!txt) return;
  const s = String(txt);
  const is5h = /hit your 5-hour limit|5-hour usage limit/i.test(s);
  const isWk = /hit your weekly limit|7-day (?:usage )?limit|weekly usage limit/i.test(s);
  if (!is5h && !isWk) return;
  let resetsAt = Math.floor((Date.now() + (isWk ? 24 : 1) * 3600_000) / 1000);
  const m = s.match(/resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (m) {
    let hr = Number(m[1]) % 12;
    const min = Number(m[2] || 0);
    if (/pm/i.test(m[3])) hr += 12;
    const d = new Date();
    d.setHours(hr, min, 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    resetsAt = Math.floor(d.getTime() / 1000);
  }
  if (is5h) writeClaudeRateLimits({ model: modelId || opts.model, source: "claude-5h-limit-hit", fiveHour: { used_percentage: 100, resets_at: resetsAt } });
  if (isWk) writeClaudeRateLimits({ model: modelId || opts.model, source: "claude-weekly-limit-hit", sevenDay: { used_percentage: 100, resets_at: resetsAt } });
};

const flushRl = () => {
  if (lastRl?.unifiedWindows && modelId) {
    writeFromUnifiedWindows({ model: modelId, source: "claude-stream-json", unifiedWindows: lastRl.unifiedWindows });
  }
};

function handleLine(line) {
  const s = line.trim();
  if (!s) return;
  try {
    const ev = JSON.parse(s);
    if (ev.type === "system" && ev.model) {
      modelId = ev.model;
      appendLog(`[init] model=${modelId}`);
      flushRl();
    } else if (ev.type === "rate_limit_event" && ev.rate_limit_info) {
      lastRl = ev.rate_limit_info;
      flushRl();
    } else if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
      for (const blk of ev.message.content) {
        if (blk.type === "tool_use") {
          const detail = blk.input?.command || blk.input?.file_path || blk.input?.pattern || blk.input?.description || "";
          appendLog(`[tool:${blk.name}] ${String(detail).replace(/\s+/g, " ").slice(0, 140)}`);
        } else if (blk.type === "text" && blk.text) {
          const first = String(blk.text).trim().split(/\r?\n/)[0] || "";
          if (first) appendLog(`[msg] ${first.slice(0, 140)}`);
        }
      }
    } else if (ev.type === "result") {
      finalResult = ev;
      if (ev.is_error === true && typeof ev.result === "string") detectCapText(ev.result);
      appendLog(`[done] is_error=${Boolean(ev.is_error)}`);
    }
  } catch {
    appendLog(s.slice(0, 160));
  }
}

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
  child = spawnCli(claudeExe, args, {
    cwd: opts.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  });
} catch (err) {
  const msg = `[err] Failed to spawn Claude CLI: ${err?.message || err}`;
  appendLog(msg);
  console.error(msg);
  console.log("CLAUDE_WORKER_EXIT=1");
  process.exit(1);
}

let killedByEndNow = false;
let finished = false;

const endNowWatch = setInterval(() => {
  if (readHiveProtocol() === "end_now" && !opts.forceManual && !killedByEndNow) {
    killedByEndNow = true;
    appendLog("[stopped] Hivemind END NOW triggered — killing Claude CLI worker tree.");
    killChildTree(child);
  }
}, 1500);
endNowWatch.unref();

child.on("error", (err) => {
  if (finished) return;
  finished = true;
  clearInterval(endNowWatch);
  const msg = `[err] Claude CLI spawn error: ${err?.message || err}`;
  appendLog(msg);
  console.error(msg);
  console.log("CLAUDE_WORKER_EXIT=1");
  process.exit(1);
});
child.stdin?.on("error", () => {});

child.stdout.setEncoding("utf8");
child.stderr.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
});
child.stderr.on("data", (chunk) => {
  stderrBuf = (stderrBuf + chunk).slice(-16_000);
  for (const l of chunk.split(/\r?\n/)) { if (l.trim()) appendLog(`[err] ${l.trim().slice(0, 160)}`); }
});
child.on("close", (code) => {
  if (finished) return;
  finished = true;
  clearInterval(endNowWatch);
  if (buf.trim()) handleLine(buf);
  flushRl();
  // Gate cap-text detection strictly on non-zero exit or ev.is_error === true, on error text only.
  if (!killedByEndNow && (code !== 0 || finalResult?.is_error === true)) {
    if (stderrBuf) detectCapText(stderrBuf);
    if (finalResult?.is_error === true && typeof finalResult.result === "string") detectCapText(finalResult.result);
  }
  if (opts.out && finalResult && typeof finalResult.result === "string") {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, finalResult.result + "\n", "utf8");
  }
  const ok = !killedByEndNow && code === 0 && !finalResult?.is_error;
  console.log(`CLAUDE_WORKER_EXIT=${ok ? 0 : (killedByEndNow ? 130 : (code || 1))}`);
  process.exit(ok ? 0 : (killedByEndNow ? 130 : (code || 1)));
});
try {
  child.stdin.end(promptText, "utf8");
} catch { /* handled by error/close */ }
