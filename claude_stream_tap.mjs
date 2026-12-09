#!/usr/bin/env node
/**
 * claude_stream_tap.mjs
 *
 * Dual-mode live Claude Code rate-limit tap:
 *   1. Pipe mode (for workers):
 *      claude -p --verbose --output-format stream-json "..." | node claude_stream_tap.mjs [--tee path/to/worker.jsonl]
 *      Parses `rate_limit_event` lines in real time and atomically updates ~/.gemini/config/claude_rate_limits.json
 *      while forwarding every line to stdout (and optional --tee log file).
 *   2. Statusline hook mode (`--statusline`):
 *      Reads Claude Code interactive statusline JSON payload from stdin, extracts any rate_limits/utilization
 *      fields into ~/.gemini/config/claude_rate_limits.json, and prints a concise status line.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { atomicWriteJson, getClaudeLimitsPath } from './lib/usage_core.mjs';

const args = process.argv.slice(2);
const statuslineMode = args.includes('--statusline');
let teePath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tee' && args[i + 1]) {
    teePath = args[i + 1];
    i++;
  } else if (args[i].startsWith('--tee=')) {
    teePath = args[i].slice(6);
  }
}

function readExistingLimits() {
  const file = getClaudeLimitsPath();
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* ignore */ }
  return {
    weeklyPct: null,
    weeklyResetsAt: null,
    fiveHourPct: null,
    fiveHourResetsAt: null,
    status: null,
    updatedAt: null,
    source: 'claude_stream_tap',
  };
}

function normalizePct(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return null;
  // Claude stream-json emits 0..1 ratio or 0..100 percentage depending on build
  const pct = val <= 1.0 && val >= 0 ? val * 100 : val;
  return Number(Math.max(0, Math.min(100, pct)).toFixed(1));
}

function normalizeResetEpochSec(val) {
  if (typeof val === 'number' && val > 0) {
    return val > 1e12 ? Math.floor(val / 1000) : Math.floor(val);
  }
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

export function applyRateLimitPayload(obj, source = 'claude_stream_tap') {
  if (!obj || typeof obj !== 'object') return false;
  const info = obj.rate_limit_info || obj.rate_limits || obj.payload?.rate_limits || obj;
  if (!info || typeof info !== 'object') return false;

  const cur = readExistingLimits();
  let changed = false;

  // Format A: single rate_limit_event with rateLimitType ("five_hour" / "seven_day" / "seven_day_opus")
  const rlType = String(info.rateLimitType || info.rate_limit_type || info.window || '').toLowerCase();
  const util = info.utilization ?? info.used_percent ?? info.percent_used;
  const resets = info.resetsAt ?? info.resets_at ?? info.reset_at;

  if (typeof util === 'number') {
    const pct = normalizePct(util);
    const resetSec = normalizeResetEpochSec(resets);
    if (rlType.includes('five') || rlType.includes('5h') || rlType === 'session') {
      cur.fiveHourPct = pct;
      if (resetSec) cur.fiveHourResetsAt = resetSec;
      changed = true;
    } else if (rlType.includes('seven') || rlType.includes('week') || rlType.includes('7d')) {
      cur.weeklyPct = pct;
      if (resetSec) cur.weeklyResetsAt = resetSec;
      changed = true;
    }
  }

  // Format B: nested five_hour / seven_day blocks (statusline or combined event)
  const fiveBlock = info.five_hour || info.fiveHour || info.session;
  if (fiveBlock && typeof fiveBlock === 'object') {
    const pct = normalizePct(fiveBlock.utilization ?? fiveBlock.used_percent ?? fiveBlock.percent_used);
    if (pct !== null) {
      cur.fiveHourPct = pct;
      const rs = normalizeResetEpochSec(fiveBlock.resetsAt ?? fiveBlock.resets_at);
      if (rs) cur.fiveHourResetsAt = rs;
      changed = true;
    }
  }

  const weekBlock = info.seven_day || info.sevenDay || info.weekly || info.seven_day_opus;
  if (weekBlock && typeof weekBlock === 'object') {
    const pct = normalizePct(weekBlock.utilization ?? weekBlock.used_percent ?? weekBlock.percent_used);
    if (pct !== null) {
      cur.weeklyPct = pct;
      const rs = normalizeResetEpochSec(weekBlock.resetsAt ?? weekBlock.resets_at);
      if (rs) cur.weeklyResetsAt = rs;
      changed = true;
    }
  }

  if (info.status && typeof info.status === 'string') {
    cur.status = info.status;
    changed = true;
  }

  if (changed) {
    cur.updatedAt = new Date().toISOString();
    cur.source = source;
    atomicWriteJson(getClaudeLimitsPath(), cur);
  }
  return changed;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('claude_stream_tap.mjs')) {
  if (statuslineMode) {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { buf += c; });
    process.stdin.on('end', () => {
      try {
        const parsed = JSON.parse(buf || '{}');
        applyRateLimitPayload(parsed, 'claude_statusline_hook');
        const cur = readExistingLimits();
        const wk = typeof cur.weeklyPct === 'number' ? `wk ${cur.weeklyPct}%` : 'wk --';
        const h5 = typeof cur.fiveHourPct === 'number' ? `5h ${cur.fiveHourPct}%` : '5h --';
        process.stdout.write(`HiveMind Claude: ${wk} · ${h5}\n`);
      } catch {
        process.stdout.write('HiveMind Claude\n');
      }
    });
  } else {
    let teeStream = null;
    if (teePath) {
      fs.mkdirSync(path.dirname(teePath), { recursive: true });
      teeStream = fs.createWriteStream(teePath, { flags: 'a', encoding: 'utf8' });
    }
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', (line) => {
      process.stdout.write(`${line}\n`);
      if (teeStream) teeStream.write(`${line}\n`);
      if (line.includes('rate_limit')) {
        try {
          const obj = JSON.parse(line);
          if (obj.type === 'rate_limit_event' || obj.rate_limit_info || obj.rate_limits) {
            applyRateLimitPayload(obj, 'claude_stream_json');
          }
        } catch { /* ignore non-JSON */ }
      }
    });
    rl.on('close', () => {
      if (teeStream) teeStream.end();
    });
  }
}
