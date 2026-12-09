// Hivemind Swarm reader, protocol controller, and attempt trail store.
// Cross-platform (Windows/macOS/Linux). Never throws on a missing or locked log.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  getSwarmStateReadPath,
  getSwarmStateWritePath,
  getProtocolReadPath,
  getProtocolWritePath,
  getAttemptTrailsPath,
  getHeadlessProfileDir,
  readJsonSafe,
  writeJsonAtomic,
} from "./paths.mjs";
import { getProjectsSnapshot, readProjectPlanWave, parsePlanWave } from "./project_store.mjs";

export const SWARM_STATUSES = ["queued", "working", "done", "failed", "stopped"];
export const SWARM_PROVIDERS = ["claude", "codex", "fable", "gclaude", "gemini", "copilot", "qwen"];
export const SWARM_PROTOCOLS = ["full_tilt", "normal", "wind_down", "end_now"];
export const SWARM_PROTOCOL_LABELS = { full_tilt: "FULL TILT", normal: "NORMAL", wind_down: "WIND DOWN", end_now: "END NOW" };
export const RUN_PROTOCOLS = ["full_tilt", "normal"];
export const BRAIN_DIR = process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), ".gemini", "antigravity", "brain");

const BRAIN_CACHE_TTL_MS = 15_000;
const brainScanCache = new Map();

export function detectActiveChatHive(brainDir = BRAIN_DIR) {
  const now = Date.now();
  const hit = brainScanCache.get(brainDir);
  if (hit && now - hit.at < BRAIN_CACHE_TTL_MS) {
    return hit.value;
  }
  const cacheAndReturn = (value) => {
    brainScanCache.set(brainDir, { at: now, value });
    return value;
  };
  try {
    const entries = fs.readdirSync(brainDir, { withFileTypes: true });
    const candidates = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const tPath = path.join(brainDir, ent.name, ".system_generated", "logs", "transcript.jsonl");
      try {
        const st = fs.statSync(tPath);
        candidates.push({ id: ent.name, dir: path.join(brainDir, ent.name), tPath, mtimeMs: st.mtimeMs });
      } catch { /* ignore */ }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const buf = Buffer.alloc(320);
    for (const c of candidates) {
      let head = "";
      try {
        const fd = fs.openSync(c.tPath, "r");
        try {
          const n = fs.readSync(fd, buf, 0, buf.length, 0);
          head = buf.toString("utf8", 0, n);
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        continue;
      }
      if (!head.includes('"USER_EXPLICIT"')) continue;
      const swarmPath = path.join(c.dir, ".system_generated", "swarm", "swarm.json");
      return cacheAndReturn({ enabled: fs.existsSync(swarmPath), conversationId: c.id });
    }
    return cacheAndReturn({ enabled: false, conversationId: null });
  } catch {
    return cacheAndReturn({ enabled: false, conversationId: null });
  }
}

const TAIL_BYTES = 32 * 1024;
const ACTIVITY_MAX = 110;
const RECENT_MAX = 160;
const RECENT_COUNT = 6;

const emptyState = () => ({
  title: "Hivemind Swarm",
  goal: "",
  wave: "",
  updatedAt: null,
  protocol: "full_tilt",
  protocolUpdatedAt: null,
  protocolReason: "",
  lastRunProtocol: "full_tilt",
  workers: [],
});

function readProtocolOverlay() {
  const j = readJsonSafe(getProtocolReadPath(), null);
  if (!j || typeof j !== "object" || !SWARM_PROTOCOLS.includes(j.protocol)) return null;
  const protocol = j.protocol;
  const lastRunProtocol = RUN_PROTOCOLS.includes(j.lastRunProtocol)
    ? j.lastRunProtocol
    : RUN_PROTOCOLS.includes(protocol)
      ? protocol
      : "full_tilt";
  return {
    protocol,
    lastRunProtocol,
    protocolUpdatedAt: j.protocolUpdatedAt || null,
    protocolReason: typeof j.protocolReason === "string" ? j.protocolReason : "",
  };
}

function writeProtocolFile(proto) {
  const payload = {
    protocol: proto.protocol,
    lastRunProtocol: proto.lastRunProtocol,
    protocolUpdatedAt: proto.protocolUpdatedAt,
    protocolReason: proto.protocolReason || "",
  };
  writeJsonAtomic(getProtocolWritePath(), payload);
  return payload;
}

export function readSwarmState({ allowCorruptFallback = false } = {}) {
  const readPath = getSwarmStateReadPath();
  let s = null;
  try {
    const raw = fs.readFileSync(readPath, "utf8").replace(/^\uFEFF/, "");
    s = JSON.parse(raw);
  } catch (e) {
    if (e.code === "ENOENT" || allowCorruptFallback) {
      s = emptyState();
    } else {
      throw new Error(`Cannot read ${readPath}: ${e.message}`);
    }
  }
  const base = emptyState();
  const merged = { ...base, ...(s && typeof s === "object" ? s : {}) };
  const overlay = readProtocolOverlay();
  const rawProtocol = overlay ? overlay.protocol : merged.protocol;
  const protocol = SWARM_PROTOCOLS.includes(rawProtocol) ? rawProtocol : "full_tilt";
  const rawLastRun = overlay ? overlay.lastRunProtocol : merged.lastRunProtocol;
  const lastRunProtocol = RUN_PROTOCOLS.includes(rawLastRun)
    ? rawLastRun
    : RUN_PROTOCOLS.includes(protocol)
      ? protocol
      : "full_tilt";
  return {
    ...merged,
    protocol,
    lastRunProtocol,
    protocolUpdatedAt: overlay ? overlay.protocolUpdatedAt : (merged.protocolUpdatedAt || null),
    protocolReason: overlay ? overlay.protocolReason : (merged.protocolReason || ""),
    workers: Array.isArray(merged.workers) ? merged.workers : [],
  };
}

function writeSwarmState(s) {
  // Never overwrite protocol.json from worker state updates; keep worker board fields isolated.
  const out = {
    title: s.title ?? "Hivemind Swarm",
    goal: s.goal ?? "",
    wave: s.wave ?? "",
    updatedAt: new Date().toISOString(),
    workers: Array.isArray(s.workers) ? s.workers : [],
  };
  writeJsonAtomic(getSwarmStateWritePath(), out);
  return { ...s, updatedAt: out.updatedAt };
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killPidTree(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n === process.pid) return false;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(n), "/T", "/F"], { stdio: "ignore", timeout: 5000, windowsHide: true });
      return true;
    }
    let signalled = false;
    try { process.kill(-n, "SIGTERM"); signalled = true; } catch { /* not a process group leader */ }
    if (!signalled) {
      try { process.kill(n, "SIGTERM"); signalled = true; } catch { /* already dead */ }
    }
    if (!signalled) return false;
    sleepSync(150);
    if (isPidAlive(n)) {
      try { process.kill(-n, "SIGKILL"); } catch { /* ignore */ }
      try { process.kill(n, "SIGKILL"); } catch { /* ignore */ }
    }
    return true;
  } catch {
    return false;
  }
}

function stopActiveWorkersOS(working, { includeHeadlessProfile = true } = {}) {
  const killed = new Set();
  for (const w of working) {
    if (w.pid && killPidTree(w.pid)) killed.add(Number(w.pid));
  }

  const needles = working
    .map((w) => (w.logPath ? path.basename(w.logPath) : ""))
    .filter((b) => b.length >= 12 && /\.(jsonl|log)$/i.test(b));

  // Only ever target Hivemind's own headless browser profile — NEVER unrelated Chrome/Edge instances.
  if (includeHeadlessProfile) {
    try {
      const profileDir = getHeadlessProfileDir();
      if (profileDir && profileDir.length >= 12) needles.push(profileDir);
    } catch { /* ignore */ }
  }

  const uniqueNeedles = [...new Set(needles)];
  if (!uniqueNeedles.length) return [...killed];

  if (process.platform === "win32") {
    try {
      const ps = [
        `$needles = $env:HIVEMIND_KILL_NEEDLES | ConvertFrom-Json`,
        `if (-not ($needles -is [System.Array])) { $needles = @($needles) }`,
        `$me = ${process.pid}`,
        `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $me -and $_.CommandLine } | ForEach-Object {`,
        `  $cl = $_.CommandLine`,
        `  foreach ($n in $needles) { if ($n -and $cl.IndexOf([string]$n, [StringComparison]::OrdinalIgnoreCase) -ge 0) { Write-Output $_.ProcessId; break } }`,
        `}`,
      ].join("\n");
      const out = execFileSync("powershell", ["-NoProfile", "-Command", ps], {
        encoding: "utf8",
        timeout: 8000,
        windowsHide: true,
        env: { ...process.env, HIVEMIND_KILL_NEEDLES: JSON.stringify(uniqueNeedles) },
      });
      for (const line of out.split(/\r?\n/)) {
        const pid = Number(line.trim());
        if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && killPidTree(pid)) killed.add(pid);
      }
    } catch { /* ignore */ }
  } else {
    for (const needle of uniqueNeedles) {
      try {
        const out = execFileSync("pgrep", ["-f", "--", needle], { encoding: "utf8", timeout: 4000 });
        for (const line of out.split(/\r?\n/)) {
          const pid = Number(line.trim());
          if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && killPidTree(pid)) killed.add(pid);
        }
      } catch { /* no matching processes */ }
    }
  }
  return [...killed];
}

export function setSwarmProtocol(mode, reason = "", { killProcesses = true } = {}) {
  if (!SWARM_PROTOCOLS.includes(mode)) throw new Error(`protocol must be one of ${SWARM_PROTOCOLS.join("|")}`);
  const s = readSwarmState({ allowCorruptFallback: true });
  const now = new Date().toISOString();
  const nextLastRun = RUN_PROTOCOLS.includes(mode) ? mode : s.lastRunProtocol;

  // Persist protocol.json immediately so hooks and running workers observe the transition at once.
  writeProtocolFile({
    protocol: mode,
    lastRunProtocol: nextLastRun,
    protocolUpdatedAt: now,
    protocolReason: reason || "",
  });

  let killedPids = [];
  const stoppedIds = [];
  if (mode === "end_now") {
    const working = s.workers.filter((w) => w.status === "working");
    const isTestEnv = process.env.HIVEMIND_TEST === "1";
    if (killProcesses && (working.length > 0 || !isTestEnv)) {
      killedPids = stopActiveWorkersOS(working, { includeHeadlessProfile: !isTestEnv });
    }
    for (const w of s.workers) {
      if (w.status === "working" || w.status === "queued") {
        w.status = "stopped";
        if (!w.endedAt) w.endedAt = now;
        w.summary = w.summary ? `${w.summary} [Stopped by END NOW]` : "Stopped instantly by END NOW protocol";
        stoppedIds.push(w.id);
      }
    }
    if (stoppedIds.length > 0) {
      writeSwarmState(s);
    }
  }

  const finalReason = reason || (mode === "end_now"
    ? `END NOW triggered (${stoppedIds.length} task${stoppedIds.length === 1 ? "" : "s"} stopped${killedPids.length ? `, ${killedPids.length} process tree${killedPids.length === 1 ? "" : "s"} killed` : ""})`
    : "");
  writeProtocolFile({
    protocol: mode,
    lastRunProtocol: nextLastRun,
    protocolUpdatedAt: now,
    protocolReason: finalReason,
  });

  return { ...swarmSnapshot({ allowCorruptFallback: true }), stoppedIds, killedPids };
}

const isoOrNull = (v) => {
  if (v == null || v === "" || v === "null") return null;
  if (v === "now") return new Date().toISOString();
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`Bad date: ${v}`);
  return d.toISOString();
};

export function setSwarmHeader({ title, goal, wave }) {
  const s = readSwarmState();
  if (title != null) s.title = title;
  if (goal != null) s.goal = goal;
  if (wave != null) s.wave = wave;
  return writeSwarmState(s);
}

export function upsertSwarmWorker(f) {
  if (!f.id) throw new Error("--id is required");
  if (f.status != null && !SWARM_STATUSES.includes(f.status)) throw new Error(`status must be one of ${SWARM_STATUSES.join("|")}`);
  if (f.provider != null && !SWARM_PROVIDERS.includes(f.provider)) throw new Error(`provider must be one of ${SWARM_PROVIDERS.join("|")}`);
  const s = readSwarmState();
  let w = s.workers.find((x) => x.id === f.id);
  if (!w) {
    w = {
      id: f.id,
      name: f.id,
      role: "",
      provider: "claude",
      model: "Opus 5.5",
      wave: s.wave || "",
      status: "queued",
      startedAt: null,
      endedAt: null,
      logPath: null,
      summary: "",
    };
    s.workers.push(w);
  }
  for (const k of ["name", "role", "provider", "model", "wave", "summary", "effort"]) {
    if (f[k] != null) w[k] = f[k];
  }
  if (f.pid !== undefined) {
    const n = Number(f.pid);
    w.pid = Number.isInteger(n) && n > 0 ? n : null;
  }
  if (f.log != null) w.logPath = f.log || null;
  if (f.started !== undefined) w.startedAt = isoOrNull(f.started);
  if (f.ended !== undefined) w.endedAt = isoOrNull(f.ended);
  if (f.status != null) {
    const prev = w.status;
    w.status = f.status;
    const now = new Date().toISOString();
    if (f.status === "working") {
      if (!w.startedAt) w.startedAt = now;
      if (prev !== "working" && f.ended === undefined) w.endedAt = null;
    }
    if ((f.status === "done" || f.status === "failed" || f.status === "stopped") && !w.endedAt) w.endedAt = now;
    if (f.status === "queued" && f.started === undefined && prev !== "queued") {
      w.startedAt = null;
      w.endedAt = null;
    }
  }
  writeSwarmState(s);
  return w;
}

export function removeSwarmWorker(id) {
  const s = readSwarmState();
  const n = s.workers.length;
  s.workers = s.workers.filter((w) => w.id !== id);
  if (s.workers.length === n) throw new Error(`No worker ${id}`);
  writeSwarmState(s);
}

export function clearFailedWorkers() {
  const s = readSwarmState();
  let cleared = 0;
  for (const w of s.workers) {
    if (w.status === "failed" && !w.dismissed) {
      w.dismissed = true;
      cleared++;
    }
  }
  if (cleared > 0) writeSwarmState(s);
  return { ...swarmSnapshot(), cleared };
}

// ---------- attempt trails store (attempt_trails.json) ----------

function readAttemptTrailsRaw() {
  const j = readJsonSafe(getAttemptTrailsPath(), null);
  if (!j || typeof j !== "object" || !j.trails || typeof j.trails !== "object") {
    return { schemaVersion: 1, trails: {} };
  }
  return { schemaVersion: 1, trails: { ...j.trails } };
}

export const PIPELINE_STAGE_KEYS = ["fastBuilder", "autoEscalation", "secondOpinion", "queenSignOff"];

function defaultTrailForWorker(worker) {
  const status = worker?.status || "pending";
  const isFinished = status === "done";
  const fastStatus = status === "working" ? "running" : status === "done" ? "done" : status === "failed" ? "failed" : "pending";
  const stages = [
    { key: "fastBuilder", id: "fastBuilder", label: "Fast Builder", status: fastStatus, model: worker?.model || null, score: null },
    { key: "autoEscalation", id: "autoEscalation", label: "Auto-Escalation", status: "pending", model: null, score: null },
    { key: "secondOpinion", id: "secondOpinion", label: "2nd-Opinion Audit", status: "pending", model: null, score: null },
    { key: "queenSignOff", id: "queenSignOff", label: "Queen Sign-Off", status: "pending", model: null, score: null },
  ];
  return {
    status: "pending",
    score: null,
    stages,
    verdict: null,
    audit: null,
    attempts: worker
      ? [
          {
            attempt: 1,
            status,
            model: worker.model || "",
            score: null,
            startedAt: worker.startedAt || null,
            endedAt: worker.endedAt || null,
            note: worker.summary || "",
          },
        ]
      : [],
    completion: {
      completed: isFinished,
      summary: worker?.summary || "",
      updatedAt: worker?.endedAt || worker?.startedAt || null,
    },
  };
}

export function getAttemptTrail(workerId) {
  if (!workerId || typeof workerId !== "string") {
    throw new Error("workerId is required");
  }
  const store = readAttemptTrailsRaw();
  const s = readSwarmState();
  const worker = s.workers.find((w) => w.id === workerId) || null;
  const stored = store.trails[workerId] || null;
  const fallback = defaultTrailForWorker(worker);

  if (!stored) {
    return { ok: true, workerId, ...fallback };
  }

  const verdict = stored.verdict && typeof stored.verdict === "object" ? stored.verdict : null;
  const audit = stored.audit && typeof stored.audit === "object" ? stored.audit : null;
  return {
    ok: true,
    workerId,
    status: verdict?.status || fallback.status,
    score: verdict?.score ?? null,
    stages: Array.isArray(stored.stages) ? stored.stages : fallback.stages,
    verdict,
    audit,
    attempts: Array.isArray(stored.attempts) ? stored.attempts : fallback.attempts,
    completion: { ...fallback.completion, ...(stored.completion || {}) },
  };
}

export function upsertAttempt(workerId, data = {}) {
  if (!workerId || typeof workerId !== "string") {
    throw new Error("workerId is required");
  }
  const store = readAttemptTrailsRaw();
  const prev = store.trails[workerId] || {};
  const next = { ...prev };

  if (Array.isArray(data.stages)) next.stages = data.stages;
  if (data.verdict && typeof data.verdict === "object") next.verdict = { ...(prev.verdict || {}), ...data.verdict };
  if (data.audit && typeof data.audit === "object") next.audit = { ...(prev.audit || {}), ...data.audit };
  if (data.completion && typeof data.completion === "object") next.completion = { ...(prev.completion || {}), ...data.completion };

  if (Array.isArray(data.attempts)) {
    next.attempts = data.attempts;
  } else if (data.attempt && typeof data.attempt === "object") {
    const list = Array.isArray(prev.attempts) ? [...prev.attempts] : [];
    list.push({
      attempt: list.length + 1,
      at: new Date().toISOString(),
      ...data.attempt,
    });
    next.attempts = list;
  }

  next.updatedAt = new Date().toISOString();
  store.trails[workerId] = next;
  writeJsonAtomic(getAttemptTrailsPath(), store);
  return getAttemptTrail(workerId);
}

export function queueWorkerIteration(workerId, note = "") {
  if (!workerId || typeof workerId !== "string") {
    throw new Error("workerId is required");
  }
  const queuedAt = new Date().toISOString();
  const cleanNote = String(note || "").trim();
  upsertAttempt(workerId, {
    attempt: {
      status: "queued",
      note: cleanNote || "User requested another iteration",
      queuedAt,
    },
    verdict: {
      status: "rework_requested",
      summary: cleanNote || "Iteration requested from Hivemind panel",
    },
  });

  const s = readSwarmState();
  const w = s.workers.find((x) => x.id === workerId);
  if (w) {
    w.iterationNote = cleanNote || "Iteration requested";
    w.iterationRequestedAt = queuedAt;
    writeSwarmState(s);
  }

  return {
    ok: true,
    workerId,
    queuedAt,
    message: cleanNote
      ? `Queued iteration for ${workerId}: ${cleanNote}`
      : `Queued iteration for ${workerId}.`,
  };
}

// ---------- log tail ----------

const tailCache = new Map();

function decode(buf, enc) {
  return enc === "utf16le" ? buf.toString("utf16le") : buf.toString("utf8");
}

function detectEncoding(fd, size, tail) {
  const head = Buffer.alloc(Math.min(3, size));
  if (head.length) fs.readSync(fd, head, 0, head.length, 0);
  if (head[0] === 0xff && head[1] === 0xfe) return "utf16le";
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) return "utf8";
  let zeros = 0;
  let n = 0;
  for (let i = 1; i < tail.length; i += 2) {
    n++;
    if (tail[i] === 0) zeros++;
  }
  return n > 16 && zeros / n > 0.3 ? "utf16le" : "utf8";
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

function shortPath(p) {
  const s = String(p || "").replace(/\\/g, "/");
  const parts = s.split("/").filter(Boolean);
  return parts.length > 3 ? "…/" + parts.slice(-3).join("/") : s;
}

function describeTool(name, input = {}) {
  const i = input || {};
  const target =
    i.file_path || i.path || i.notebook_path ? shortPath(i.file_path || i.path || i.notebook_path)
    : i.command ? oneLine(i.command)
    : i.pattern ? `"${oneLine(i.pattern)}"`
    : i.url ? i.url
    : i.description || i.prompt ? oneLine(i.description || i.prompt)
    : i.query ? oneLine(i.query)
    : "";
  return target ? `${name}: ${target}` : name;
}

function jsonLines(ev) {
  if (!ev || typeof ev !== "object") return [];
  const out = [];
  if (ev.type === "assistant" && ev.message?.content) {
    for (const c of ev.message.content) {
      if (c.type === "text" && c.text) out.push(...c.text.split(/\r?\n/));
      else if (c.type === "tool_use") out.push(`⚙ ${describeTool(c.name, c.input)}`);
    }
    return out;
  }
  if (ev.type === "result") {
    if (ev.is_error || ev.subtype?.startsWith?.("error")) return [`✖ Finished with error${ev.subtype ? ` (${ev.subtype})` : ""}`];
    const first = String(ev.result || "").split(/\r?\n/).find((l) => l.trim());
    return [`✔ Finished${first ? `: ${first}` : ""}`];
  }
  if (ev.type === "system" && ev.subtype === "init") return [`Session started${ev.model ? ` (${ev.model})` : ""}`];
  if (ev.type === "user" || ev.type === "rate_limit_event" || ev.type === "system" || ev.type === "stream_event") return [];
  const item = ev.item || ev.msg || null;
  if (item && typeof item === "object") {
    const t = item.type || item.item_type;
    if (/agent_message|assistant_message|reasoning/.test(t || "") && (item.text || item.message))
      return String(item.text || item.message).split(/\r?\n/);
    if (/command/.test(t || "") && item.command) return [`⚙ Shell: ${oneLine(Array.isArray(item.command) ? item.command.join(" ") : item.command)}`];
    if (/file_change|patch/.test(t || "")) {
      const files = (item.changes || []).map((c) => shortPath(c.path)).filter(Boolean);
      return [`⚙ Edit: ${files.join(", ") || "files"}`];
    }
    if (/mcp_tool|tool_call|web_search/.test(t || "")) return [`⚙ ${item.tool || item.name || t}${item.query ? `: ${item.query}` : ""}`];
    if (item.message && typeof item.message === "string") return item.message.split(/\r?\n/);
  }
  if (ev.type === "turn.failed" || ev.type === "error") return [`✖ ${oneLine(ev.error?.message || ev.message || "error")}`];
  if (ev.type === "turn.completed") return [];
  if (typeof ev.text === "string") return ev.text.split(/\r?\n/);
  return [];
}

function cleanText(line) {
  let s = oneLine(line);
  s = s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]*)`/g, "$1");
  s = s.replace(/^(?:[-*•>]\s+|#{1,6}\s+|\d+[.)]\s+)/, "");
  return s.trim();
}

const meaningful = (s) => s && /[A-Za-z0-9]/.test(s) && !/^[-=_*#~|:\s]+$/.test(s);

function extractLines(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t) continue;
    let lines = null;
    if (t.startsWith("{") && t.endsWith("}")) {
      try { lines = jsonLines(JSON.parse(t)); } catch { lines = /^\{\s*"(type|id|msg|item)"/.test(t) ? [] : null; }
    }
    if (lines === null) lines = [t];
    for (const l of lines) {
      const c = cleanText(l);
      if (meaningful(c)) out.push(c);
    }
  }
  return out;
}

export function tailLog(logPath) {
  const none = { exists: false, lastActivity: "", recentLines: [], logModifiedAt: null, logBytes: 0 };
  if (!logPath) return none;
  let fd;
  try {
    const st = fs.statSync(logPath);
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = tailCache.get(logPath);
    if (hit && hit.key === key) return hit.value;
    fd = fs.openSync(logPath, "r");
    const start = Math.max(0, st.size - TAIL_BYTES);
    const probe = Buffer.alloc(Math.min(st.size, TAIL_BYTES));
    if (probe.length) fs.readSync(fd, probe, 0, probe.length, start);
    const enc = detectEncoding(fd, st.size, probe);
    let buf = probe;
    if (enc === "utf16le" && start % 2 === 1) buf = buf.subarray(1);
    let text = decode(buf, enc).replace(/^\uFEFF/, "").replace(/\u0000/g, "");
    if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    const lines = extractLines(text);
    const value = {
      exists: true,
      lastActivity: clip(lines.at(-1) || "", ACTIVITY_MAX),
      recentLines: lines.slice(-RECENT_COUNT).map((l) => clip(l, RECENT_MAX)),
      logModifiedAt: st.mtime.toISOString(),
      logBytes: st.size,
    };
    tailCache.set(logPath, { key, value });
    return value;
  } catch {
    return none;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

// ---------- live plan wave banner ----------

export function parsePlannedWave(md) {
  return parsePlanWave(md);
}

export function readActivePlannedWave(activeProject = null) {
  if (process.env.HIVEMIND_PLANNED_PATH) {
    try {
      const p = path.resolve(process.env.HIVEMIND_PLANNED_PATH);
      const raw = fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "");
      return { ...parsePlanWave(raw), path: p };
    } catch (e) {
      return { ok: false, error: e.message, path: process.env.HIVEMIND_PLANNED_PATH, header: null, title: null, done: 0, total: 0, openTasks: 0 };
    }
  }
  if (activeProject?.path) {
    return readProjectPlanWave(activeProject.path);
  }
  return { ok: false, error: "No active project selected", path: null, header: null, title: null, done: 0, total: 0, openTasks: 0 };
}

// ---------- snapshot ----------

export function modelKind(w) {
  const m = `${w.model || ""}`.toLowerCase();
  const p = `${w.provider || ""}`.toLowerCase();
  const r = `${w.role || ""} ${w.id || ""}`.toLowerCase();
  if (m.includes("fable") || p === "fable") return "fable";
  if (p === "gclaude" || /g-?opus|gclaude|google[\s_-]*(claude|opus)/.test(m)) return "gclaude";
  if (p === "gemini" || /gemini|neon|hydrogen|flash/.test(m) || (m.includes("subagent") && !/opus|claude|sonnet/.test(m))) return "gemini";
  if (p === "codex" || /gpt|astra|\bsol\b|codex/.test(m)) return "astra";
  if (/gemini|neon/.test(r) && !/opus|claude|sonnet/.test(m)) return "gemini";
  return "opus";
}

export function modelEffort(w) {
  const raw = `${w.effort || ""} ${w.model || ""}`.toLowerCase();
  if (/\bhigh\b|\(h\)|--effort\s+high/.test(raw)) return "high";
  if (/\blow\b|\(l\)|flash_lite|--effort\s+low/.test(raw)) return "low";
  if (/\bmedium\b|\bmed\b|\(m\)|--effort\s+medium/.test(raw)) return "medium";
  if (modelKind(w) === "fable" && /queen|review|council/i.test(`${w.id || ""} ${w.role || ""}`)) return "high";
  return null;
}

export function swarmSnapshot({ projects = null, allowCorruptFallback = false } = {}) {
  const s = readSwarmState({ allowCorruptFallback });
  const projectsSnap = projects || getProjectsSnapshot();
  const activeProject = projectsSnap?.active || null;
  const now = Date.now();
  const workers = s.workers.map((w) => {
    const t = tailLog(w.logPath);
    const st = w.startedAt ? Date.parse(w.startedAt) : NaN;
    const en = w.endedAt ? Date.parse(w.endedAt) : now;
    return {
      ...w,
      kind: modelKind(w),
      effortLevel: modelEffort(w),
      elapsedSeconds: Number.isFinite(st) ? Math.max(0, Math.round((en - st) / 1000)) : null,
      logExists: t.exists,
      lastActivity: t.lastActivity,
      recentLines: t.recentLines,
      logModifiedAt: t.logModifiedAt,
      logAgeSeconds: t.logModifiedAt ? Math.max(0, Math.round((now - Date.parse(t.logModifiedAt)) / 1000)) : null,
    };
  });
  const counts = { total: workers.length, working: 0, done: 0, failed: 0, queued: 0, stopped: 0 };
  for (const w of workers) if (w.status in counts) counts[w.status]++;
  return {
    ok: true,
    title: s.title,
    goal: s.goal,
    wave: s.wave,
    updatedAt: s.updatedAt,
    protocol: s.protocol,
    protocolUpdatedAt: s.protocolUpdatedAt,
    protocolReason: s.protocolReason || "",
    lastRunProtocol: s.lastRunProtocol,
    planned: readActivePlannedWave(activeProject),
    project: activeProject,
    hive: detectActiveChatHive(),
    now: new Date(now).toISOString(),
    statePath: getSwarmStateReadPath(),
    counts,
    workers,
  };
}

export function safeSwarmSnapshot(opts = {}) {
  try {
    return swarmSnapshot(opts);
  } catch (e) {
    const overlay = readProtocolOverlay();
    return {
      ok: false,
      error: e.message,
      title: "Hivemind Swarm",
      goal: "",
      wave: "",
      updatedAt: null,
      protocol: overlay?.protocol || "full_tilt",
      protocolUpdatedAt: overlay?.protocolUpdatedAt || null,
      protocolReason: overlay?.protocolReason || "",
      lastRunProtocol: overlay?.lastRunProtocol || "full_tilt",
      planned: readActivePlannedWave(null),
      project: null,
      hive: { enabled: false, conversationId: null },
      now: new Date().toISOString(),
      statePath: getSwarmStateReadPath(),
      counts: { total: 0, working: 0, done: 0, failed: 0, queued: 0, stopped: 0 },
      workers: [],
    };
  }
}

export function fmtDur(sec) {
  if (sec == null) return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

export function swarmTextSummary(snap) {
  if (!snap.ok) return `Hivemind Swarm: unavailable (${snap.error})`;
  const c = snap.counts;
  const pLabel = SWARM_PROTOCOL_LABELS[snap.protocol] || "FULL TILT";
  const projTag = snap.project?.name ? ` [${snap.project.name}]` : "";
  const lines = [
    `Hivemind Swarm${projTag}${snap.planned?.title ? ` — ${snap.planned.title} (${snap.planned.done}/${snap.planned.total})` : snap.wave ? ` — ${snap.wave}` : ""} [Protocol: ${pLabel}]: ${c.working} working · ${c.done}/${c.total} done` +
      `${c.queued ? ` · ${c.queued} queued` : ""}${c.failed ? ` · ${c.failed} failed` : ""}${c.stopped ? ` · ${c.stopped} stopped` : ""}`,
  ];
  if (snap.project) {
    lines.push(`Active project: ${snap.project.name} (${snap.project.path}) | plan=${snap.project.planFile} | trustedCommands=${Boolean(snap.project.trustedCommands)}`);
  }
  const icon = { working: "🐝", failed: "✖", queued: "…", stopped: "■" };
  const order = { working: 0, failed: 1, queued: 2, stopped: 3 };
  const live = snap.workers.filter((w) => w.status in order).sort((a, b) => order[a.status] - order[b.status]);
  for (const w of live) {
    const ago = w.status === "working" && w.logAgeSeconds != null ? ` · log ${fmtDur(w.logAgeSeconds)} ago` : "";
    lines.push(`${icon[w.status]} ${w.id} (${w.name}) [${w.model}] ${w.status} ${fmtDur(w.elapsedSeconds)}${ago}`);
    if (w.status === "working" && w.lastActivity) lines.push(`    ↳ ${w.lastActivity}`);
  }
  const pendingNotes = snap.workers.filter((w) => w.iterationNote);
  for (const w of pendingNotes) {
    lines.push(`↻ Pending iteration note [${w.id}]: ${w.iterationNote}${w.iterationRequestedAt ? ` (${w.iterationRequestedAt})` : ""}`);
  }
  return lines.join("\n");
}
