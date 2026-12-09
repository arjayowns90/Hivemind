#!/usr/bin/env node
// Pure local store for Hivemind hidden Antigravity usage readings (hivemind_browser_usage.json).
// SECURITY: Stores ONLY plain numeric usage percentages, reset timestamps, and observation ages.
// Never stores cookies, auth headers, or credentials.
import { getBrowserUsageReadPath, getBrowserUsageWritePath, readJsonSafe, writeJsonAtomic } from "./paths.mjs";

function validPct(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 10) / 10;
}

function cleanText(v) {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return s || null;
}

export function parseResetTextToMs(text, nowMs = Date.now()) {
  if (!text || typeof text !== "string") return null;
  const m = text.match(/\bin\s+([^.\n]+)/i);
  if (!m) return null;
  const span = m[1];
  const dMatch = span.match(/(\d+)\s*(?:days?|d)\b/i);
  const hMatch = span.match(/(\d+)\s*(?:hours?|hrs?|h)\b/i);
  const mMatch = span.match(/(\d+)\s*(?:minutes?|mins?|m)\b/i);
  const d = dMatch ? Number(dMatch[1]) : 0;
  const h = hMatch ? Number(hMatch[1]) : 0;
  const min = mMatch ? Number(mMatch[1]) : 0;
  const totalMs = ((d * 24 + h) * 60 + min) * 60_000;
  return totalMs > 0 ? nowMs + totalMs : null;
}

function toTimestamp(v, fallbackText, nowMs) {
  if (v !== null && v !== undefined && v !== "") {
    const n = Number(v);
    if (Number.isFinite(n) && n > 1_000_000_000) {
      return n < 10_000_000_000 ? n * 1000 : n;
    }
  }
  return parseResetTextToMs(fallbackText, nowMs);
}

export function normalizeUsageEntry(raw, { defaultMode = "remaining", nowMs = Date.now() } = {}) {
  if (!raw || typeof raw !== "object") return null;

  const wkRemIn = validPct(raw.weekly_rem ?? raw.weekly_remaining);
  const wkUsedIn = validPct(raw.weekly_used ?? raw.weekly_used_percentage);
  const fhRemIn = validPct(raw.five_h_rem ?? raw.five_h_remaining);
  const fhUsedIn = validPct(raw.five_h_used ?? raw.five_h_used_percentage);

  let weekly_used = null;
  let weekly_remaining = null;
  if (defaultMode === "remaining") {
    if (wkRemIn != null) { weekly_remaining = wkRemIn; weekly_used = Math.round((100 - wkRemIn) * 10) / 10; }
    else if (wkUsedIn != null) { weekly_used = wkUsedIn; weekly_remaining = Math.round((100 - wkUsedIn) * 10) / 10; }
  } else {
    if (wkUsedIn != null) { weekly_used = wkUsedIn; weekly_remaining = Math.round((100 - wkUsedIn) * 10) / 10; }
    else if (wkRemIn != null) { weekly_remaining = wkRemIn; weekly_used = Math.round((100 - wkRemIn) * 10) / 10; }
  }

  let five_h_used = null;
  let five_h_remaining = null;
  if (defaultMode === "remaining") {
    if (fhRemIn != null) { five_h_remaining = fhRemIn; five_h_used = Math.round((100 - fhRemIn) * 10) / 10; }
    else if (fhUsedIn != null) { five_h_used = fhUsedIn; five_h_remaining = Math.round((100 - fhUsedIn) * 10) / 10; }
  } else {
    if (fhUsedIn != null) { five_h_used = fhUsedIn; five_h_remaining = Math.round((100 - fhUsedIn) * 10) / 10; }
    else if (fhRemIn != null) { five_h_remaining = fhRemIn; five_h_used = Math.round((100 - fhRemIn) * 10) / 10; }
  }

  if (weekly_used == null && five_h_used == null) return null;

  const weekly_reset = weekly_used != null ? cleanText(raw.weekly_reset) : null;
  const five_h_reset = five_h_used != null ? cleanText(raw.five_h_reset) : null;
  const weekly_resets_at = weekly_used != null ? toTimestamp(raw.weekly_resets_at, weekly_reset, nowMs) : null;
  const five_h_resets_at = five_h_used != null ? toTimestamp(raw.five_h_resets_at, five_h_reset, nowMs) : null;

  return {
    weekly_used,
    weekly_remaining,
    weekly_reset,
    weekly_resets_at,
    weekly_at: weekly_used != null ? nowMs : null,
    five_h_used,
    five_h_remaining,
    five_h_reset,
    five_h_resets_at,
    five_h_at: five_h_used != null ? nowMs : null,
    updated_at: nowMs,
  };
}

function mergeWindowed(prevEntry, nextEntry) {
  if (!nextEntry) return prevEntry || null;
  if (!prevEntry) return nextEntry;
  const hasWk = nextEntry.weekly_used != null;
  const hasFh = nextEntry.five_h_used != null;
  return {
    weekly_used: hasWk ? nextEntry.weekly_used : (prevEntry.weekly_used ?? null),
    weekly_remaining: hasWk ? nextEntry.weekly_remaining : (prevEntry.weekly_remaining ?? null),
    weekly_reset: hasWk ? nextEntry.weekly_reset : (prevEntry.weekly_reset ?? null),
    weekly_resets_at: hasWk ? nextEntry.weekly_resets_at : (prevEntry.weekly_resets_at ?? null),
    weekly_at: hasWk ? nextEntry.weekly_at : (prevEntry.weekly_at ?? prevEntry.updated_at ?? null),
    five_h_used: hasFh ? nextEntry.five_h_used : (prevEntry.five_h_used ?? null),
    five_h_remaining: hasFh ? nextEntry.five_h_remaining : (prevEntry.five_h_remaining ?? null),
    five_h_reset: hasFh ? nextEntry.five_h_reset : (prevEntry.five_h_reset ?? null),
    five_h_resets_at: hasFh ? nextEntry.five_h_resets_at : (prevEntry.five_h_resets_at ?? null),
    five_h_at: hasFh ? nextEntry.five_h_at : (prevEntry.five_h_at ?? prevEntry.updated_at ?? null),
    updated_at: nextEntry.updated_at,
  };
}

export function recordGoogleAttempt(googleStatus = null, usagePath = null, nowMs = Date.now()) {
  const readPath = usagePath || getBrowserUsageReadPath();
  const writePath = usagePath || getBrowserUsageWritePath();
  const prev = readJsonSafe(readPath, null) || { version: 2 };
  const next = {
    version: 2,
    updated_at: prev.updated_at || nowMs,
    last_attempt_at: nowMs,
    sources: { ...(prev.sources || {}) },
    google_status: googleStatus ?? prev.google_status ?? null,
    google_gemini: prev.google_gemini || null,
    google_claude: prev.google_claude || null,
  };
  writeJsonAtomic(writePath, next);
  return { ok: true, data: next };
}

export function mergeAndSaveUsage(payload, usagePath = null) {
  const readPath = usagePath || getBrowserUsageReadPath();
  const writePath = usagePath || getBrowserUsageWritePath();
  const nowMs = Number.isFinite(Number(payload?.updated_at)) && Number(payload.updated_at) > 1_000_000_000_000
    ? Number(payload.updated_at)
    : Date.now();
  const prev = readJsonSafe(readPath, null) || { version: 2 };
  const next = {
    version: 2,
    updated_at: nowMs,
    last_attempt_at: nowMs,
    sources: { ...(prev.sources || {}) },
    google_status: payload?.google_status ?? prev.google_status ?? "ok",
    google_gemini: prev.google_gemini || null,
    google_claude: prev.google_claude || null,
  };

  let updatedCount = 0;

  if (payload?.google_gemini) {
    const e = normalizeUsageEntry(payload.google_gemini, { defaultMode: "remaining", nowMs });
    if (e) { next.google_gemini = mergeWindowed(prev.google_gemini, e); next.sources.google = nowMs; updatedCount++; }
  }
  if (payload?.google_claude) {
    const e = normalizeUsageEntry(payload.google_claude, { defaultMode: "remaining", nowMs });
    if (e) { next.google_claude = mergeWindowed(prev.google_claude, e); next.sources.google = nowMs; updatedCount++; }
  }

  if (updatedCount === 0 && !payload?.google_status) {
    return { ok: false, updatedCount: 0, error: "No valid numeric usage fields found in payload" };
  }
  if (updatedCount > 0) {
    next.google_status = payload?.partial ? "partial" : "ok";
  }

  writeJsonAtomic(writePath, next);
  return { ok: true, updatedCount, data: next };
}
