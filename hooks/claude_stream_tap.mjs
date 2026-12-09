#!/usr/bin/env node
// Pipes headless Claude CLI (`claude -p --verbose --output-format stream-json`) stdout:
// 1) Saves live `rate_limit_event` (seven_day / five_hour %) atomically by model (claude vs fable)
// 2) Optionally streams live 1-line progress into --live-log <file> so Hivemind shows real-time bee activity
// 3) Prints the final assistant `result` text cleanly to stdout.
import fs from "node:fs";
import { writeFromUnifiedWindows } from "./rl_store.mjs";

const logIdx = process.argv.indexOf("--live-log");
const liveLogPath = logIdx >= 0 && process.argv[logIdx + 1] ? process.argv[logIdx + 1] : null;

let buf = "";
let finalResult = null;
let modelId = null;
let lastRl = null;

function appendLive(line) {
  if (!liveLogPath || !line) return;
  try { fs.appendFileSync(liveLogPath, line + "\n", "utf8"); } catch { /* ignore */ }
}

function flushRl() {
  if (lastRl?.unifiedWindows && modelId) {
    writeFromUnifiedWindows({
      model: modelId,
      source: "claude-stream-json",
      unifiedWindows: lastRl.unifiedWindows,
    });
  }
}

function handleLine(line) {
  const s = line.trim();
  if (!s) return;
  try {
    const ev = JSON.parse(s);
    if (ev.type === "system" && ev.model) {
      modelId = ev.model;
      appendLive(`[init] model=${modelId}`);
      flushRl();
    } else if (ev.type === "rate_limit_event" && ev.rate_limit_info) {
      lastRl = ev.rate_limit_info;
      flushRl();
    } else if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
      for (const blk of ev.message.content) {
        if (blk.type === "tool_use") {
          const detail = blk.input?.command || blk.input?.file_path || blk.input?.pattern || blk.input?.description || "";
          appendLive(`[tool:${blk.name}] ${String(detail).replace(/\s+/g, " ").slice(0, 140)}`);
        } else if (blk.type === "text" && blk.text) {
          const first = String(blk.text).trim().split(/\r?\n/)[0] || "";
          if (first) appendLive(`[msg] ${first.slice(0, 140)}`);
        }
      }
    } else if (ev.type === "result") {
      finalResult = ev;
      appendLive(`[done] is_error=${Boolean(ev.is_error)} cost=${ev.total_cost_usd ?? ""}`);
    }
  } catch {
    appendLive(s.slice(0, 160));
  }
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    handleLine(buf.slice(0, i));
    buf = buf.slice(i + 1);
  }
});
process.stdin.on("end", () => {
  if (buf.trim()) handleLine(buf);
  flushRl();
  if (finalResult && typeof finalResult.result === "string") {
    process.stdout.write(finalResult.result + "\n");
  }
});
