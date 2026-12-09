// Ultra-cheap Claude & Codex CLI usage probe with persistent 3-minute cooldown.
// Cross-platform binary discovery via platform_probe.mjs.
import fs from "node:fs";
import path from "node:path";
import { writeFromUnifiedWindows, writeClaudeRateLimits, writeCodexRateLimits } from "../hooks/rl_store.mjs";
import { getConfigDir, getCliProbeStatePath, readJsonSafe, writeJsonAtomic } from "./paths.mjs";
import { findClaudeBinary, findCodexBinary, spawnCli, clearProbeCache } from "./platform_probe.mjs";

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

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

export const CLI_PROBE_COOLDOWN_MS = 3 * 60_000;

let inFlightPromise = null;

function readProbeState(filePath = getCliProbeStatePath()) {
  const j = readJsonSafe(filePath, null);
  return { lastProbeAt: Number(j?.lastProbeAt) || 0, lastResult: j?.lastResult || null };
}

function writeProbeState(state, filePath = getCliProbeStatePath()) {
  try {
    writeJsonAtomic(filePath, state);
  } catch { /* non-fatal */ }
}

export function getCliProbeStatus(nowMs = Date.now(), { statePath = getCliProbeStatePath(), cooldownMs = CLI_PROBE_COOLDOWN_MS } = {}) {
  const st = readProbeState(statePath);
  const nextAllowedAt = st.lastProbeAt ? st.lastProbeAt + cooldownMs : 0;
  const remainingMs = Math.max(0, nextAllowedAt - nowMs);
  const running = Boolean(inFlightPromise);
  return {
    cooldownLeftSec: Math.ceil(remainingMs / 1000),
    lastRunMs: st.lastProbeAt,
    running,
    cooldownMs,
    lastProbeAt: st.lastProbeAt,
    nextAllowedAt,
    remainingMs,
    inFlight: running,
    lastResult: st.lastResult,
  };
}

function detectClaudeCap(txt, modelId) {
  if (!txt) return false;
  const s = String(txt);
  const is5h = /hit your 5-hour limit|5-hour usage limit/i.test(s);
  const isWk = /hit your weekly limit|7-day (?:usage )?limit|weekly usage limit/i.test(s);
  if (!is5h && !isWk) return false;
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
  if (is5h) writeClaudeRateLimits({ model: modelId, source: "claude-probe-5h-cap", fiveHour: { used_percentage: 100, resets_at: resetsAt } });
  if (isWk) writeClaudeRateLimits({ model: modelId, source: "claude-probe-wk-cap", sevenDay: { used_percentage: 100, resets_at: resetsAt } });
  return true;
}

function probeClaude(timeoutMs = 25_000) {
  return new Promise((resolve) => {
    const exe = findClaudeBinary();
    if (!exe) return resolve({ ok: false, reason: "claude CLI not found" });
    const tmpDir = path.join(getConfigDir(), "cli-probe-tmp");
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch { /* ignore */ }
    const model = "claude-sonnet-5-5";
    const args = [
      "-p",
      "--no-session-persistence",
      "--strict-mcp-config",
      "--tools", "",
      "--verbose",
      "--output-format", "stream-json",
      "--model", model,
      "--effort", "low",
      "--max-turns", "1",
    ];
    let buf = "";
    let stderr = "";
    let modelId = model;
    let lastRl = null;
    let updated = false;
    let done = false;
    let child;
    try {
      child = spawnCli(exe, args, { cwd: tmpDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (err) {
      return resolve({ ok: false, reason: err?.message || String(err) });
    }
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.kill(); } catch { /* ignore */ }
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: updated, reason: updated ? "ok" : "timeout" }), timeoutMs);

    const flushRl = () => {
      if (!lastRl?.unifiedWindows) return;
      const now = Date.now();
      const r1 = writeFromUnifiedWindows({ model: modelId || model, source: "claude-probe", unifiedWindows: lastRl.unifiedWindows, at: now });
      if (r1?.ok) updated = true;
    };

    const handleLine = (line) => {
      const s = line.trim();
      if (!s) return;
      try {
        const ev = JSON.parse(s);
        if (ev.type === "system" && ev.model) { modelId = ev.model; flushRl(); }
        else if (ev.type === "rate_limit_event" && ev.rate_limit_info) { lastRl = ev.rate_limit_info; flushRl(); }
        else if (ev.type === "result" && ev.is_error && ev.result) {
          if (detectClaudeCap(ev.result, modelId)) updated = true;
        }
      } catch {
        // Only treat raw lines as cap messages on non-zero close below
      }
    };

    child.on("error", (err) => finish({ ok: false, reason: err.message }));
    child.stdin?.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => {
      if (buf.trim()) handleLine(buf);
      flushRl();
      if (!updated && code !== 0 && stderr) { if (detectClaudeCap(stderr, modelId)) updated = true; }
      finish({ ok: updated, code, reason: updated ? "ok" : (stderr.trim().slice(0, 120) || `exit ${code}`) });
    });
    try {
      child.stdin.write("Reply with: ok\n");
      child.stdin.end();
    } catch { /* handled by error/close */ }
  });
}

function probeCodex(timeoutMs = 25_000) {
  return new Promise((resolve) => {
    const exe = findCodexBinary();
    if (!exe) return resolve({ ok: false, reason: "codex CLI not found" });
    const tmpDir = path.join(getConfigDir(), "cli-probe-tmp");
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch { /* ignore */ }
    const args = [
      "exec",
      "--skip-git-repo-check",
      "-m", "gpt-6.2-sol",
      "-c", 'model_reasoning_effort="low"',
      "-s", "read-only",
      "-C", tmpDir,
      "-",
    ];
    let allOut = "";
    let done = false;
    let child;
    try {
      child = spawnCli(exe, args, { cwd: tmpDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (err) {
      return resolve({ ok: false, reason: err?.message || String(err) });
    }
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.kill(); } catch { /* ignore */ }
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "timeout" }), timeoutMs);
    child.on("error", (err) => finish({ ok: false, reason: err.message }));
    child.stdin?.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c) => { allOut += c; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c) => { allOut += c; });
    child.on("close", (code) => {
      const capHit = code !== 0 && /hit your usage limit|usage limit reached|rate limit exceeded/i.test(allOut);
      if (capHit) {
        const nowMs = Date.now();
        const resetsAt = parseCodexLimitResetSec(allOut, nowMs);
        const deltaH = resetsAt ? (resetsAt * 1000 - nowMs) / 3.6e6 : 24;
        if (deltaH > 6) writeCodexRateLimits({ source: "codex-probe-wk-cap", secondary: { used_percentage: 100, resets_at: resetsAt }, at: nowMs });
        else writeCodexRateLimits({ source: "codex-probe-5h-cap", primary: { used_percentage: 100, resets_at: resetsAt }, at: nowMs });
        return finish({ ok: true, code, reason: "cap_confirmed" });
      }
      finish({ ok: code === 0, code, reason: code === 0 ? "ok" : (allOut.trim().slice(-140) || `exit ${code}`) });
    });
    try {
      child.stdin.write("Reply with: ok\n");
      child.stdin.end();
    } catch { /* handled by error/close */ }
  });
}

export async function runCliProbe({ nowMs = Date.now(), statePath = getCliProbeStatePath(), cooldownMs = CLI_PROBE_COOLDOWN_MS, dryRun = false } = {}) {
  const status = getCliProbeStatus(nowMs, { statePath, cooldownMs });
  if (status.running) {
    return { ran: false, skipped: true, reason: "in_flight", status };
  }
  if (status.remainingMs > 0) {
    return { ran: false, skipped: true, reason: "cooldown", status };
  }
  clearProbeCache();
  writeProbeState({ lastProbeAt: nowMs, lastResult: status.lastResult }, statePath);
  if (dryRun) {
    const next = getCliProbeStatus(nowMs, { statePath, cooldownMs });
    return { ran: true, skipped: false, reason: "dry_run", status: next };
  }
  inFlightPromise = (async () => {
    const [claude, codex] = await Promise.all([probeClaude(), probeCodex()]);
    const result = { at: Date.now(), claude, codex };
    writeProbeState({ lastProbeAt: nowMs, lastResult: result }, statePath);
    return result;
  })();
  try {
    const result = await inFlightPromise;
    return { ran: true, skipped: false, result, status: getCliProbeStatus(Date.now(), { statePath, cooldownMs }) };
  } finally {
    inFlightPromise = null;
  }
}
