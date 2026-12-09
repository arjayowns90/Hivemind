// Shared atomic rate-limit writer for Claude CLI (Opus/Sonnet vs Fable) and Codex CLI.
// Writes to HIVEMIND_CONFIG_DIR or ~/.gemini/config/hivemind/.
// Routes /fable/i -> fable_rate_limits.json and /opus|sonnet/i -> claude_rate_limits.json.
// Never overwrites across buckets and never falls back to another window's resetsAt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeJsonAtomic } from "../server/paths.mjs";

export function getConfigDir() {
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return path.resolve(process.env.HIVEMIND_CONFIG_DIR.trim());
  }
  return path.join(os.homedir(), ".gemini", "config", "hivemind");
}

export function getRlPaths() {
  const dir = getConfigDir();
  return {
    configDir: dir,
    claudePath: path.join(dir, "claude_rate_limits.json"),
    fablePath: path.join(dir, "fable_rate_limits.json"),
    codexPath: path.join(dir, "codex_rate_limits.json"),
  };
}

export function bucketForModel(modelId) {
  if (typeof modelId !== "string" || !modelId.trim()) return null;
  if (/fable/i.test(modelId)) return "fable";
  if (/opus|sonnet/i.test(modelId)) return "claude";
  return null;
}

export function pathForBucket(bucket) {
  const paths = getRlPaths();
  if (bucket === "fable") return paths.fablePath;
  if (bucket === "claude") return paths.claudePath;
  return null;
}

function validPct(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

function validEpochSec(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 1_000_000_000 ? n : null;
}

function atomicWrite(outPath, payload) {
  writeJsonAtomic(outPath, payload);
}

export function writeClaudeRateLimits({ model, source = "claude-cli", sevenDay, fiveHour, at = Date.now() }) {
  const bucket = bucketForModel(model);
  const outPath = pathForBucket(bucket);
  if (!outPath) return { ok: false, reason: "unrecognized_model" };

  let prev = {};
  try {
    if (fs.existsSync(outPath)) prev = JSON.parse(fs.readFileSync(outPath, "utf8")) || {};
  } catch { /* ignore */ }

  const rate_limits = {};
  const sdPct = validPct(sevenDay?.used_percentage);
  if (sdPct != null) {
    rate_limits.seven_day = {
      used_percentage: sdPct,
      resets_at: validEpochSec(sevenDay?.resets_at) ?? prev.rate_limits?.seven_day?.resets_at ?? null,
      at,
    };
  } else if (prev.rate_limits?.seven_day) {
    rate_limits.seven_day = prev.rate_limits.seven_day;
  }

  const fhPct = validPct(fiveHour?.used_percentage);
  if (fhPct != null) {
    rate_limits.five_hour = {
      used_percentage: fhPct,
      resets_at: validEpochSec(fiveHour?.resets_at) ?? prev.rate_limits?.five_hour?.resets_at ?? null,
      at,
    };
  } else if (prev.rate_limits?.five_hour) {
    rate_limits.five_hour = prev.rate_limits.five_hour;
  }

  if (sdPct == null && fhPct == null) {
    return { ok: false, reason: "no_valid_windows" };
  }

  const payload = { at, model, bucket, source, rate_limits };
  try {
    atomicWrite(outPath, payload);
    // Claude & Fable share the 5-hour session window — sync five_hour without touching sibling seven_day.
    if (fhPct != null) {
      const sibBucket = bucket === "fable" ? "claude" : "fable";
      const sibPath = pathForBucket(sibBucket);
      if (sibPath) {
        let sibPrev = {};
        try {
          if (fs.existsSync(sibPath)) sibPrev = JSON.parse(fs.readFileSync(sibPath, "utf8")) || {};
        } catch { /* ignore */ }
        const sibNext = {
          at: Math.max(at, Number(sibPrev.at) || 0),
          model: sibPrev.model || (sibBucket === "fable" ? "claude-fable-5-2" : "claude-opus-5-5"),
          bucket: sibBucket,
          source: `${source}:shared-5h`,
          rate_limits: {
            ...(sibPrev.rate_limits?.seven_day ? { seven_day: sibPrev.rate_limits.seven_day } : {}),
            five_hour: rate_limits.five_hour,
          },
        };
        atomicWrite(sibPath, sibNext);
      }
    }
    return { ok: true, bucket, outPath };
  } catch (err) {
    return { ok: false, reason: err?.message || String(err) };
  }
}

export function writeCodexRateLimits({ source = "codex-cli", secondary, primary, at = Date.now(), outPath = getRlPaths().codexPath } = {}) {
  let prev = {};
  try {
    if (fs.existsSync(outPath)) prev = JSON.parse(fs.readFileSync(outPath, "utf8")) || {};
  } catch { /* ignore */ }

  const rate_limits = {};
  const secPct = validPct(secondary?.used_percentage);
  if (secPct != null) {
    rate_limits.secondary = {
      used_percentage: secPct,
      resets_at: validEpochSec(secondary?.resets_at) ?? null,
      at,
    };
  } else if (prev.rate_limits?.secondary) {
    rate_limits.secondary = prev.rate_limits.secondary;
  }

  const priPct = validPct(primary?.used_percentage);
  if (priPct != null) {
    rate_limits.primary = {
      used_percentage: priPct,
      resets_at: validEpochSec(primary?.resets_at) ?? null,
      at,
    };
  } else if (prev.rate_limits?.primary) {
    rate_limits.primary = prev.rate_limits.primary;
  }

  if (secPct == null && priPct == null) return { ok: false, reason: "no_valid_windows" };

  const payload = { at, source, rate_limits };
  try {
    atomicWrite(outPath, payload);
    return { ok: true, outPath };
  } catch (err) {
    return { ok: false, reason: err?.message || String(err) };
  }
}

export function writeFromUnifiedWindows({ model, source = "claude-stream-json", unifiedWindows, at = Date.now() }) {
  const uw = unifiedWindows || {};
  const seven = uw.seven_day;
  const five = uw.five_hour;
  const sevenDay = seven && seven.utilization != null && Number.isFinite(Number(seven.utilization))
    ? { used_percentage: Number(seven.utilization) * 100, resets_at: seven.resetsAt ?? null }
    : null;
  const fiveHour = five && five.utilization != null && Number.isFinite(Number(five.utilization))
    ? { used_percentage: Number(five.utilization) * 100, resets_at: five.resetsAt ?? null }
    : null;
  return writeClaudeRateLimits({ model, source, sevenDay, fiveHour, at });
}
