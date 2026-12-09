// Hivemind usage core: live-only progress bars + persistent BURN / NORMAL / SAVE control switches.
// Uses paths.mjs (HIVEMIND_CONFIG_DIR or ~/.gemini/config/hivemind/, with read-only legacy fallback).
// Respects dynamic rolesConfig caps (claudeQueenReservePct, hardQuotaCapPct) from settings_store.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getStateReadPath,
  getStateWritePath,
  getClaudeRlReadPath,
  getFableRlReadPath,
  getCodexRlReadPath,
  getBrowserUsageReadPath,
  readJsonSafe,
  writeJsonAtomic,
} from "./paths.mjs";
import { probePlatform } from "./platform_probe.mjs";
import { loadRolesConfig } from "./settings_store.mjs";

const CODEX_SESSIONS = path.join(os.homedir(), ".codex", "sessions");

export const WEEK_HOURS = 168;
export const PACE_PER_HOUR = 100 / WEEK_HOURS; // 0.5952 %/h = 14.2857 %/day
export const PRIOS = ["burn", "normal", "save"];
export const DEFAULT_CLAUDE_WORKER_5H_CAP = 85;
export const DEFAULT_HARD_QUOTA_CAP = 98;
export const CLI_PROVIDERS = new Set(["claude", "codex", "fable"]);

const DEFAULTS = {
  gclaude: { name: "Google Claude", short: "G-Opus", sub: "Opus 5.5 · built-in",   color: "#a855f7", prio: "normal", freeReset: false, liveCapable: true, liveSource: "browser" },
  codex:   { name: "ChatGPT Pro",   short: "Codex",  sub: "Astra 6.2 · codex CLI", color: "#10b981", prio: "burn",   freeReset: true,  liveCapable: true, liveSource: "cli"     },
  claude:  { name: "Claude Weekly", short: "Claude", sub: "Opus 5.5 · claude CLI", color: "#f59e0b", prio: "burn",   freeReset: true,  liveCapable: true, liveSource: "cli"     },
  fable:   { name: "Claude Fable",  short: "Fable",  sub: "Fable 5.2 · Queen Bee", color: "#f43f5e", prio: "burn",   freeReset: true,  liveCapable: true, liveSource: "cli"     },
  gemini:  { name: "Google Gemini", short: "Gemini", sub: "Neon 4 · Swarm",        color: "#3b82f6", prio: "save",   freeReset: false, liveCapable: true, liveSource: "browser" },
};
export const IDS = Object.keys(DEFAULTS);

const ROLES = {
  head:   ["fable", "codex", "claude", "gclaude"],
  worker: ["gclaude", "claude", "codex", "gemini"],
  code:   ["gclaude", "claude", "codex", "gemini"],
  review: ["codex", "claude", "gclaude", "gemini"],
  verify: ["codex", "claude", "gemini", "gclaude"],
};
export const ROLE_NAMES = Object.keys(ROLES);

function validNumPct(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Last Monday 10:00 local time (weekly pace baseline). */
export function weekStart(now = new Date()) {
  const d = new Date(now);
  d.setHours(10, 0, 0, 0);
  const back = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - back);
  if (d > now) d.setDate(d.getDate() - 7);
  return d;
}

export function readCodexOverride(filePath = getCodexRlReadPath()) {
  const j = readJsonSafe(filePath, null);
  const rl = j?.rate_limits;
  if (!rl?.secondary && !rl?.primary) return null;
  const fallbackAt = Number(j.at) || 0;
  const secPct = validNumPct(rl.secondary?.used_percentage);
  const priPct = validNumPct(rl.primary?.used_percentage);
  if (secPct == null && priPct == null) return null;
  return {
    pct: secPct,
    resetsAt: rl.secondary?.resets_at ? Number(rl.secondary.resets_at) * 1000 : null,
    weeklyAt: secPct != null ? (Number(rl.secondary?.at) || fallbackAt) : 0,
    fiveH: priPct,
    fiveHResetsAt: rl.primary?.resets_at ? Number(rl.primary.resets_at) * 1000 : null,
    fiveHAt: priPct != null ? (Number(rl.primary?.at) || fallbackAt) : 0,
    at: fallbackAt,
  };
}

const CODEX_TAIL_BYTES = 256 * 1024;

function readTailOrFullLines(filePath, tailOnly = true) {
  const st = fs.statSync(filePath);
  if (!tailOnly || st.size <= CODEX_TAIL_BYTES) {
    return { lines: fs.readFileSync(filePath, "utf8").split("\n"), truncated: false };
  }
  const fd = fs.openSync(filePath, "r");
  try {
    const start = st.size - CODEX_TAIL_BYTES;
    const buf = Buffer.alloc(CODEX_TAIL_BYTES);
    fs.readSync(fd, buf, 0, CODEX_TAIL_BYTES, start);
    const text = buf.toString("utf8");
    const firstNl = text.indexOf("\n");
    const clean = firstNl >= 0 ? text.slice(firstNl + 1) : text;
    return { lines: clean.split("\n"), truncated: true };
  } finally {
    fs.closeSync(fd);
  }
}

function scanCodexLinesForRateLimits(lines, fallbackMtime) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || !line.includes('"rate_limits"')) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    const rl = ev?.payload?.rate_limits;
    if (!rl?.secondary && !rl?.primary) continue;
    const pct = validNumPct(rl.secondary?.used_percent);
    const fiveH = validNumPct(rl.primary?.used_percent);
    if (pct == null && fiveH == null) continue;
    const at = Date.parse(ev.timestamp) || fallbackMtime;
    return {
      pct,
      resetsAt: rl.secondary?.resets_at ? Number(rl.secondary.resets_at) * 1000 : null,
      weeklyAt: pct != null ? at : 0,
      fiveH,
      fiveHResetsAt: rl.primary?.resets_at ? Number(rl.primary.resets_at) * 1000 : null,
      fiveHAt: fiveH != null ? at : 0,
      at,
    };
  }
  return null;
}

export function readCodex(nowMs = Date.now(), { sessionsDir = CODEX_SESSIONS, overridePath = getCodexRlReadPath() } = {}) {
  let sess = null;
  // Gate test-only session skip strictly on HIVEMIND_TEST === "1" (never HIVEMIND_CONFIG_DIR).
  const allowDiskSessions = process.env.HIVEMIND_TEST !== "1" || sessionsDir !== CODEX_SESSIONS;
  if (allowDiskSessions) {
    try {
      const pickDirs = (dir) =>
        fs.readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
          .sort()
          .reverse();
      outer: for (const y of pickDirs(sessionsDir)) {
        for (const m of pickDirs(path.join(sessionsDir, y))) {
          for (const d of pickDirs(path.join(sessionsDir, y, m))) {
            const dayDir = path.join(sessionsDir, y, m, d);
            const files = fs.readdirSync(dayDir, { withFileTypes: true })
              .filter((e) => e.isFile() && e.name.endsWith(".jsonl"))
              .map((e) => {
                const full = path.join(dayDir, e.name);
                try {
                  return { full, t: fs.statSync(full).mtimeMs };
                } catch {
                  return null;
                }
              })
              .filter(Boolean)
              .sort((a, b) => b.t - a.t);
            for (const { full, t } of files) {
              try {
                const { lines, truncated } = readTailOrFullLines(full, true);
                let found = scanCodexLinesForRateLimits(lines, t);
                if (!found && truncated) {
                  const fullRead = readTailOrFullLines(full, false);
                  found = scanCodexLinesForRateLimits(fullRead.lines, t);
                }
                if (found) {
                  sess = found;
                  break outer;
                }
              } catch {
                continue;
              }
            }
          }
        }
      }
    } catch { /* no Codex sessions yet */ }
  }

  const ov = readCodexOverride(overridePath);
  if (!sess && !ov) return null;
  if (!ov) return sess;
  const ovWkActive = ov.pct != null && (!ov.resetsAt || nowMs < ov.resetsAt);
  const ovFhActive = ov.fiveH != null && (!ov.fiveHResetsAt || nowMs < ov.fiveHResetsAt);
  if (!sess) {
    if (!ovWkActive && !ovFhActive) return null;
    return {
      pct: ovWkActive ? ov.pct : null,
      resetsAt: ovWkActive ? ov.resetsAt : null,
      weeklyAt: ovWkActive ? ov.weeklyAt : 0,
      fiveH: ovFhActive ? ov.fiveH : null,
      fiveHResetsAt: ovFhActive ? ov.fiveHResetsAt : null,
      fiveHAt: ovFhActive ? ov.fiveHAt : 0,
      at: Math.max(ovWkActive ? ov.weeklyAt : 0, ovFhActive ? ov.fiveHAt : 0),
    };
  }
  const useOvWk = ovWkActive && (ov.weeklyAt || ov.at) >= (sess.weeklyAt || sess.at || 0);
  const useOvFh = ovFhActive && (ov.fiveHAt || ov.at) >= (sess.fiveHAt || sess.at || 0);
  const weeklyAt = useOvWk ? (ov.weeklyAt || ov.at) : (sess.weeklyAt || sess.at);
  const fiveHAt = useOvFh ? (ov.fiveHAt || ov.at) : (sess.fiveHAt || sess.at);
  return {
    pct: useOvWk ? ov.pct : sess.pct,
    resetsAt: useOvWk ? ov.resetsAt : sess.resetsAt,
    weeklyAt,
    fiveH: useOvFh ? ov.fiveH : sess.fiveH,
    fiveHResetsAt: useOvFh ? ov.fiveHResetsAt : sess.fiveHResetsAt,
    fiveHAt,
    at: Math.max(weeklyAt || 0, fiveHAt || 0),
  };
}

function readClaudeBucket(filePath, expectedBucket) {
  const j = readJsonSafe(filePath, null);
  const rl = j?.rate_limits;
  if (!rl?.seven_day && !rl?.five_hour) return null;
  const model = typeof j.model === "string" ? j.model : "";
  if (expectedBucket === "fable" && model && !/fable/i.test(model)) return null;
  if (expectedBucket === "claude" && model && /fable/i.test(model)) return null;
  const pct = validNumPct(rl.seven_day?.used_percentage);
  const fiveH = validNumPct(rl.five_hour?.used_percentage);
  if (pct == null && fiveH == null) return null;
  const at = Number(j.at) || 0;
  const wkAt = pct != null ? (Number(rl.seven_day?.at) || at) : 0;
  const fhAt = fiveH != null ? (Number(rl.five_hour?.at) || at) : 0;
  return {
    pct,
    resetsAt: rl.seven_day?.resets_at ? Number(rl.seven_day.resets_at) * 1000 : null,
    weeklyAt: wkAt,
    fiveH,
    fiveHResetsAt: rl.five_hour?.resets_at ? Number(rl.five_hour.resets_at) * 1000 : null,
    fiveHAt: fhAt,
    at: Math.max(wkAt, fhAt, at),
    model,
  };
}

export function readClaude() {
  return readClaudeBucket(getClaudeRlReadPath(), "claude");
}

export function readFable() {
  return readClaudeBucket(getFableRlReadPath(), "fable");
}

export function readBrowserUsage(usagePath = getBrowserUsageReadPath()) {
  const j = readJsonSafe(usagePath, null);
  if (!j || typeof j !== "object") return {};
  const mapEntry = (e) => {
    if (!e || typeof e !== "object") return null;
    const pct = validNumPct(e.weekly_used) ?? (validNumPct(e.weekly_remaining) != null ? Math.round((100 - validNumPct(e.weekly_remaining)) * 10) / 10 : null);
    const fiveH = validNumPct(e.five_h_used) ?? (validNumPct(e.five_h_remaining) != null ? Math.round((100 - validNumPct(e.five_h_remaining)) * 10) / 10 : null);
    if (pct == null && fiveH == null) return null;
    const fallbackAt = Number(e.updated_at) || Number(j.updated_at) || 0;
    return {
      pct,
      remaining: validNumPct(e.weekly_remaining) ?? (pct != null ? Math.round((100 - pct) * 10) / 10 : null),
      resetsAt: Number.isFinite(Number(e.weekly_resets_at)) && Number(e.weekly_resets_at) > 0 ? Number(e.weekly_resets_at) : null,
      resetText: typeof e.weekly_reset === "string" ? e.weekly_reset : null,
      weeklyAt: Number(e.weekly_at) || (pct != null ? fallbackAt : 0),
      fiveH,
      fiveHRemaining: validNumPct(e.five_h_remaining) ?? (fiveH != null ? Math.round((100 - fiveH) * 10) / 10 : null),
      fiveHResetsAt: Number.isFinite(Number(e.five_h_resets_at)) && Number(e.five_h_resets_at) > 0 ? Number(e.five_h_resets_at) : null,
      fiveHResetText: typeof e.five_h_reset === "string" ? e.five_h_reset : null,
      fiveHAt: Number(e.five_h_at) || (fiveH != null ? fallbackAt : 0),
      at: fallbackAt,
      source: "browser",
      googleStatus: j.google_status || "ok",
    };
  };

  const out = {
    googleStatus: typeof j.google_status === "string" ? j.google_status : null,
    lastAttemptAt: Number(j.last_attempt_at) || 0,
  };
  const gemini = mapEntry(j.google_gemini);
  const gclaude = mapEntry(j.google_claude);
  if (gemini) out.gemini = gemini;
  if (gclaude) out.gclaude = gclaude;
  return out;
}

export function fmtAge(updatedAt, nowMs = Date.now()) {
  if (!updatedAt || !Number.isFinite(updatedAt)) return "";
  const diff = Math.max(0, nowMs - updatedAt);
  if (diff < 60_000) return "<1m ago";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function normalizeOrder(order) {
  const out = [];
  if (Array.isArray(order)) {
    for (const id of order) {
      if (IDS.includes(id) && !out.includes(id)) out.push(id);
    }
  }
  for (const id of IDS) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function loadState(nowMs = Date.now()) {
  const saved = readJsonSafe(getStateReadPath(), null) || {};
  const order = normalizeOrder(saved.order);
  const providers = {};
  for (const id of IDS) {
    const prev = saved.providers?.[id] || {};
    const prevPrio = typeof prev.prio === "string" ? prev.prio.toLowerCase() : "";
    providers[id] = {
      id,
      ...DEFAULTS[id],
      prio: PRIOS.includes(prevPrio) ? prevPrio : DEFAULTS[id].prio,
      freeReset: typeof prev.freeReset === "boolean" ? prev.freeReset : DEFAULTS[id].freeReset,
      resetAt: typeof prev.resetAt === "number" ? prev.resetAt : 0,
      pct: null,
      remaining: null,
      resetsAt: null,
      resetText: null,
      fiveH: null,
      fiveHRemaining: null,
      fiveHResetsAt: null,
      fiveHResetText: null,
      fiveHResetPassed: false,
      fiveHAt: 0,
      weeklyAt: 0,
      source: DEFAULTS[id].liveSource === "browser" ? "waiting_browser" : "waiting",
      updatedAt: 0,
      googleStatus: null,
    };
  }

  const cliClaude = readClaude();
  const cliFable = readFable();
  const newestFiveH = [cliClaude, cliFable]
    .filter((x) => x && Number.isFinite(x.fiveH))
    .sort((a, b) => (b.fiveHAt || b.at || 0) - (a.fiveHAt || a.at || 0))[0] || null;

  const withSharedFiveH = (entry) => {
    if (!entry && !newestFiveH) return null;
    if (!newestFiveH) return entry;
    return {
      ...(entry || { pct: null, resetsAt: null, weeklyAt: 0, at: 0 }),
      fiveH: newestFiveH.fiveH,
      fiveHResetsAt: newestFiveH.fiveHResetsAt,
      fiveHAt: newestFiveH.fiveHAt || newestFiveH.at || 0,
      at: Math.max(entry?.at || 0, newestFiveH.fiveHAt || newestFiveH.at || 0),
    };
  };

  const browserLive = readBrowserUsage();
  if (browserLive.googleStatus) {
    providers.gemini.googleStatus = browserLive.googleStatus;
    providers.gclaude.googleStatus = browserLive.googleStatus;
  }
  const live = {
    codex: readCodex(nowMs),
    claude: withSharedFiveH(cliClaude),
    fable: withSharedFiveH(cliFable),
    gemini: browserLive.gemini || null,
    gclaude: browserLive.gclaude || null,
  };

  for (const [id, v] of Object.entries(live)) {
    if (!v) continue;
    const p = providers[id];
    const srcTag = v.source === "browser" ? "browser" : "live";
    const wkAt = v.weeklyAt || v.at || 0;
    const fhAt = v.fiveHAt || v.at || 0;
    const wkAfterReset = !p.resetAt || !wkAt || wkAt >= p.resetAt;
    const fhAfterReset = !p.resetAt || !fhAt || fhAt >= p.resetAt;

    const wkExpiredByAge = !v.resetsAt && wkAt > 0 && nowMs - wkAt > 7 * 24 * 3.6e6;
    if (wkAfterReset && Number.isFinite(v.pct) && (!v.resetsAt || nowMs < v.resetsAt) && !wkExpiredByAge) {
      p.pct = v.pct;
      p.remaining = v.remaining != null ? v.remaining : Math.round((100 - v.pct) * 10) / 10;
      p.resetsAt = v.resetsAt || null;
      p.resetText = v.resetText || null;
      p.source = srcTag;
      p.weeklyAt = wkAt;
      p.updatedAt = wkAt;
    }

    if (fhAfterReset && Number.isFinite(v.fiveH)) {
      const fhExpiredByAge = !v.fiveHResetsAt && fhAt > 0 && nowMs - fhAt > 5 * 3.6e6;
      if (v.fiveHResetsAt && nowMs >= v.fiveHResetsAt) {
        p.fiveH = 0;
        p.fiveHRemaining = 100;
        p.fiveHResetsAt = null;
        p.fiveHResetText = null;
        p.fiveHResetPassed = true;
        p.fiveHAt = fhAt;
      } else if (!fhExpiredByAge) {
        p.fiveH = v.fiveH;
        p.fiveHRemaining = v.fiveHRemaining != null ? v.fiveHRemaining : Math.round((100 - v.fiveH) * 10) / 10;
        p.fiveHResetsAt = v.fiveHResetsAt || null;
        p.fiveHResetText = v.fiveHResetText || null;
        p.fiveHResetPassed = false;
        p.fiveHAt = fhAt;
      }
      if (!fhExpiredByAge) {
        if (p.source !== "live" && p.source !== "browser") p.source = srcTag;
        if (!p.updatedAt) p.updatedAt = fhAt;
      }
    }
  }
  return { version: 2, order, providers, googleStatus: browserLive.googleStatus || null };
}

export function saveState(state) {
  const out = { version: 2, savedAt: Date.now(), order: normalizeOrder(state.order), providers: {} };
  for (const id of IDS) {
    const p = state.providers[id];
    out.providers[id] = { prio: p.prio, freeReset: p.freeReset, resetAt: p.resetAt || 0 };
  }
  writeJsonAtomic(getStateWritePath(), out);
}

function getEffectiveCaps(rolesConfig) {
  const rc = rolesConfig || loadRolesConfig();
  const hardCap = Number(rc?.swarmRoles?.hardQuotaCapPct);
  const reserveCap = Number(rc?.swarmRoles?.claudeQueenReservePct);
  return {
    hardCap: Number.isFinite(hardCap) ? hardCap : DEFAULT_HARD_QUOTA_CAP,
    claudeWorker5hCap: Number.isFinite(reserveCap) ? reserveCap : DEFAULT_CLAUDE_WORKER_5H_CAP,
  };
}

function isProviderInstalled(p, platform = null) {
  if (!p) return false;
  if (p.installed === false) return false;
  if (platform) {
    if (p.id === "codex" && platform.codex?.installed === false) return false;
    if ((p.id === "claude" || p.id === "fable") && platform.claude?.installed === false) return false;
  }
  return true;
}

export function isExhausted(p, role, state, rolesConfig = null, platform = null) {
  if (!p) return true;
  if (!isProviderInstalled(p, platform)) return true;
  const { hardCap, claudeWorker5hCap } = getEffectiveCaps(rolesConfig);
  if (p.pct != null && p.pct >= hardCap) return true;
  if (p.fiveH != null) {
    const cap = p.id === "claude" && (role === "worker" || role === "code")
      ? Math.min(claudeWorker5hCap, hardCap)
      : hardCap;
    if (p.fiveH >= cap) return true;
  }
  if (p.id === "fable") {
    const c = state?.providers?.claude;
    // Shared 5-hour session window only — never mark Fable weekly-exhausted from Claude's 7d bucket.
    if (c?.fiveH != null && c.fiveH >= hardCap) return true;
  }
  return false;
}

export function groupOf(p, delta, role, state, rolesConfig = null, platform = null) {
  if (isExhausted(p, role, state, rolesConfig, platform)) return 3;
  if (p.prio === "burn") return 0;
  if (p.prio === "normal") return delta == null || delta <= 0 ? 0 : 1;
  return 2; // save
}

export function route(state, role, pacePct, nowMs = Date.now(), rolesConfig = null, platform = null) {
  const prefs = ROLES[role] || ROLES.worker;
  const order = normalizeOrder(state.order);
  const rc = rolesConfig || loadRolesConfig();
  const rankOf = (id) => {
    if (role === "head" && id === "fable") return -1;
    const i = order.indexOf(id);
    return i >= 0 ? i : 99;
  };
  return prefs
    .filter((id) => isProviderInstalled(state.providers[id], platform))
    .map((id) => {
      const p = state.providers[id];
      const pPace = providerWeeklyPacePct(p, pacePct, nowMs);
      const delta = p.pct == null ? null : p.pct - pPace;
      return { id, rank: rankOf(id), delta, group: groupOf(p, delta, role, state, rc, platform) };
    })
    .sort((a, b) => {
      if (a.group !== b.group) return a.group - b.group;
      return a.rank - b.rank;
    })
    .map((r) => r.id);
}

export function pickAvailable(state, role, pacePct, { cliOnly = false, exclude = [], nowMs = Date.now(), rolesConfig = null, platform = null } = {}) {
  const skip = new Set(exclude);
  const rc = rolesConfig || loadRolesConfig();
  const ordered = route(state, role, pacePct, nowMs, rc, platform);
  for (const id of ordered) {
    if (skip.has(id)) continue;
    if (cliOnly && !CLI_PROVIDERS.has(id)) continue;
    const p = state.providers[id];
    if (!p || p.prio === "save") continue;
    if (isExhausted(p, role, state, rc, platform)) continue;
    return id;
  }
  return null;
}

const FIVE_H_MS = 5 * 3.6e6;
const WEEK_MS = WEEK_HOURS * 3.6e6;

function parseResetTextMs(text) {
  if (!text || typeof text !== "string") return null;
  const d = /(\d+)\s*d(?:ay)?s?/i.exec(text);
  const h = /(\d+)\s*h(?:our|r)?s?/i.exec(text);
  const m = /(\d+)\s*m(?:in(?:ute)?)?s?/i.exec(text);
  if (!d && !h && !m) return null;
  return ((Number(d?.[1] || 0) * 24 + Number(h?.[1] || 0)) * 60 + Number(m?.[1] || 0)) * 60_000;
}

export function computeWeeklyPace(p, nowMs = Date.now()) {
  let remMs = null;
  if (p.resetsAt && p.resetsAt > nowMs) {
    remMs = p.resetsAt - nowMs;
  } else if (p.resetText) {
    const parsed = parseResetTextMs(p.resetText);
    if (parsed != null && parsed <= WEEK_MS) {
      const elapsedSinceCapture = p.updatedAt ? Math.max(0, nowMs - p.updatedAt) : 0;
      remMs = Math.max(0, parsed - elapsedSinceCapture);
    }
  }
  if (remMs == null || remMs <= 0 || remMs > WEEK_MS) return null;
  const pct = Math.max(0, Math.min(100, (1 - remMs / WEEK_MS) * 100));
  return { pct: +pct.toFixed(2), remMs };
}

export function providerWeeklyPacePct(p, fallbackPacePct, nowMs = Date.now()) {
  if (p?.weeklyPacePct != null && Number.isFinite(p.weeklyPacePct)) return p.weeklyPacePct;
  const live = p ? computeWeeklyPace(p, nowMs) : null;
  return live ? live.pct : fallbackPacePct;
}

export function computeFiveHPace(p, nowMs = Date.now()) {
  let remMs = null;
  if (p.fiveHResetsAt && p.fiveHResetsAt > nowMs) {
    remMs = p.fiveHResetsAt - nowMs;
  } else if (p.fiveHResetText) {
    const parsed = parseResetTextMs(p.fiveHResetText);
    if (parsed != null && parsed <= FIVE_H_MS) {
      const capturedAt = p.fiveHAt || p.updatedAt;
      const elapsedSinceCapture = capturedAt ? Math.max(0, nowMs - capturedAt) : 0;
      remMs = Math.max(0, parsed - elapsedSinceCapture);
    }
  }
  if (remMs == null || remMs <= 0 || remMs > FIVE_H_MS) return null;
  const pct = Math.max(0, Math.min(100, (1 - remMs / FIVE_H_MS) * 100));
  return { pct: +pct.toFixed(2), remMs };
}

function installMetaFor(id, platform) {
  if (id === "codex") return { installed: Boolean(platform?.codex?.installed), detectedPath: platform?.codex?.path || null };
  if (id === "claude" || id === "fable") return { installed: Boolean(platform?.claude?.installed), detectedPath: platform?.claude?.path || null };
  // Built-in Antigravity providers (gemini, gclaude) are always available inside Antigravity.
  return { installed: true, detectedPath: platform?.browser?.path || null };
}

export function snapshot(now = new Date(), { platform = null, rolesConfig = null } = {}) {
  const nowMs = now.getTime();
  const state = loadState(nowMs);
  const rc = rolesConfig || loadRolesConfig();
  const plat = platform || probePlatform();
  const start = weekStart(now);
  const hoursElapsed = Math.min(WEEK_HOURS, (nowMs - start.getTime()) / 3.6e6);
  const pacePct = hoursElapsed * PACE_PER_HOUR;
  const order = normalizeOrder(state.order);

  const providers = order.map((id) => {
    const p = state.providers[id];
    const wkPace = computeWeeklyPace(p, nowMs);
    const weeklyPacePct = wkPace ? wkPace.pct : null;
    const effWkPace = weeklyPacePct ?? pacePct;
    const fhPace = computeFiveHPace(p, nowMs);
    const fiveHPacePct = fhPace ? fhPace.pct : null;
    const inst = installMetaFor(id, plat);
    return {
      id,
      ...p,
      installed: inst.installed,
      detectedPath: inst.detectedPath,
      weeklyPacePct,
      weeklyPaceRemMs: wkPace ? wkPace.remMs : null,
      delta: p.pct == null ? null : +(p.pct - effWkPace).toFixed(2),
      fiveHPacePct,
      fiveHDelta: p.fiveH != null && fiveHPacePct != null ? +(p.fiveH - fiveHPacePct).toFixed(2) : null,
      age: p.updatedAt ? fmtAge(p.updatedAt, nowMs) : null,
    };
  });

  const activeFh = providers.filter((p) => p.fiveHPacePct != null);
  const primaryFh = activeFh.find((p) => p.prio !== "save") || activeFh[0] || null;
  const fiveHPace = primaryFh
    ? {
        pct: primaryFh.fiveHPacePct,
        providerId: primaryFh.id,
        providerShort: primaryFh.short,
        remMs: computeFiveHPace(primaryFh, nowMs)?.remMs ?? 0,
      }
    : { pct: 0, providerId: null, providerShort: null, remMs: 0 };

  const routes = {};
  for (const r of ROLE_NAMES) routes[r] = route(state, r, pacePct, nowMs, rc, plat);

  const shortOf = (id) => (id ? (state.providers[id]?.short || id) : "none");
  const eligibleFor = (r) => routes[r].filter((id) => {
    const p = state.providers[id];
    return p && p.prio !== "save" && !isExhausted(p, r, state, rc, plat);
  });
  const wList = eligibleFor("worker");
  const hList = eligibleFor("head");
  const revList = eligibleFor("review");
  const routingSummary = `Workers: ${wList.length ? wList.map(shortOf).join(" → ") : "none"} | Queen: ${shortOf(hList[0])} | Review: ${shortOf(revList[0])}`;

  return {
    now: now.toISOString(),
    nowMs,
    weekStart: start.toISOString(),
    hoursElapsed: +hoursElapsed.toFixed(2),
    pacePct: +pacePct.toFixed(2),
    pacePerHour: +PACE_PER_HOUR.toFixed(4),
    pace: {
      pct: +pacePct.toFixed(1),
      ratePerHour: +PACE_PER_HOUR.toFixed(4),
      elapsedHours: +hoursElapsed.toFixed(1),
    },
    fiveHPace,
    googleStatus: state.googleStatus || null,
    order,
    providers,
    routes,
    routing: {
      ...routes,
      summary: routingSummary,
    },
  };
}

export function setOrder(order) {
  if (!Array.isArray(order) || order.length === 0) throw new Error("order must be a non-empty array of provider ids");
  const state = loadState();
  state.order = normalizeOrder(order);
  saveState(state);
  return snapshot();
}

export function setPriority(id, prio) {
  const norm = typeof prio === "string" ? prio.trim().toLowerCase() : "";
  if (!IDS.includes(id)) throw new Error(`unknown provider '${id}' (use ${IDS.join(", ")})`);
  if (!PRIOS.includes(norm)) throw new Error(`unknown priority '${prio}' (use ${PRIOS.join(", ")})`);
  const state = loadState();
  state.providers[id].prio = norm;
  saveState(state);
  return snapshot();
}

export function resetUsed(id) {
  if (!IDS.includes(id)) throw new Error(`unknown provider '${id}'`);
  const state = loadState();
  const ids = id === "claude" ? ["claude", "fable"] : [id];
  const now = Date.now();
  for (const k of ids) {
    state.providers[k].freeReset = false;
    state.providers[k].resetAt = now;
  }
  saveState(state);
  return snapshot();
}

export function textSummary(s, { projects = null, rolesConfig = null, swarm = null } = {}) {
  const lines = [`Hivemind usage: per-model 7d pace (0.595 %/h; Mon fallback ${s.pacePct.toFixed(1)} %).`];
  for (const p of s.providers) {
    const waitingLabel = p.liveSource === "browser"
      ? (p.googleStatus && p.googleStatus !== "ok" ? `sync: ${p.googleStatus}` : "awaiting sync")
      : "awaiting live hook";
    const paceLbl = p.weeklyPacePct != null ? `${p.weeklyPacePct.toFixed(0)}% pace` : "pace";
    const wk = p.pct == null
      ? waitingLabel
      : `${p.pct.toFixed(1)} % (${p.delta > 0 ? "+" : ""}${p.delta.toFixed(1)} vs ${paceLbl})`;
    const fh = p.fiveH == null ? "" : `, 5h ${p.fiveH.toFixed(0)} %${p.fiveHResetPassed ? " (reset)" : ""}`;
    const ageStr = (p.pct != null || p.fiveH != null) && p.updatedAt ? ` (${p.age || fmtAge(p.updatedAt, s.nowMs)})` : "";
    const rs = p.freeReset ? ", free reset left" : "";
    const inst = p.installed === false ? " [not installed]" : "";
    lines.push(`- ${p.name} (${p.sub}): ${wk}${fh}${ageStr} | ${p.prio.toUpperCase()}${rs}${inst}`);
  }
  lines.push(`Route worker: ${s.routes.worker.join(" > ") || "none"}; head: ${s.routes.head[0] || "none"}; review: ${s.routes.review[0] || "none"}.`);

  const proj = projects?.active ?? s.projects?.active ?? swarm?.project ?? s.swarm?.project ?? null;
  if (proj) {
    lines.push(`Project: ${proj.name} (${proj.path}) | plan=${proj.planFile} | trustedCommands=${Boolean(proj.trustedCommands)}`);
  }

  const rc = rolesConfig || s.rolesConfig || loadRolesConfig();
  if (rc) {
    const hc = rc.highCouncil || {};
    const qd = rc.quickDecision || {};
    const sr = rc.swarmRoles || {};
    const pl = rc.pipeline || {};
    lines.push(`High Council: lead=${hc.lead}, pushbackA=${hc.pushbackA}, pushbackB=${hc.pushbackB}`);
    lines.push(`Quick Decision: claude=${qd.claudeSeat}, codex=${qd.codexSeat}, gemini=${qd.geminiSeat}`);
    lines.push(
      `Pipeline: fastBuilder=${pl.fastBuilder ? "on" : "off"}, autoEscalation=${pl.autoEscalation ? "on" : "off"}, secondOpinion=${pl.secondOpinion ? "on" : "off"}, queenSignOff=${pl.queenSignOff ? "on" : "off"}, maxTries=${pl.maxSelfLoopTries}, targetScore=${pl.targetQualityScore} | Queen=${sr.queenBee} (fallback=${sr.actingQueenFallback}, reserve=${sr.claudeQueenReservePct}%, hardCap=${sr.hardQuotaCapPct}%, lightning=${sr.codexLightning}, effort=${sr.defaultWorkerEffort}, autoWakeup=${sr.autoResetWakeup ? "on" : "off"})`,
    );
  }

  const sw = swarm || s.swarm || null;
  const pendingNotes = (sw?.workers || []).filter((w) => w.iterationNote);
  for (const w of pendingNotes) {
    lines.push(`Pending iteration note [${w.id}]: ${w.iterationNote}${w.iterationRequestedAt ? ` (${w.iterationRequestedAt})` : ""}`);
  }

  return lines.join("\n");
}
