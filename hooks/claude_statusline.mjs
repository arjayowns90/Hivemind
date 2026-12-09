#!/usr/bin/env node
// Claude Code statusLine hook: saves official rate_limits (5h + 7d %) into model-specific atomic files
// (claude_rate_limits.json for Opus/Sonnet, fable_rate_limits.json for Fable), then prints a short status line.
import { writeClaudeRateLimits } from "./rl_store.mjs";

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let j = {};
  try { j = JSON.parse(raw || "{}"); } catch { /* print a plain line below */ }
  const rl = j.rate_limits;
  if (rl?.seven_day || rl?.five_hour) {
    writeClaudeRateLimits({
      model: j.model?.id || null,
      source: "claude-statusline",
      sevenDay: rl.seven_day || null,
      fiveHour: rl.five_hour || null,
    });
  }
  const pct = (o) => (o && o.used_percentage != null && Number.isFinite(Number(o.used_percentage)) ? `${Math.round(o.used_percentage)}%` : "?");
  const model = j.model?.display_name || "Claude";
  const ctx = j.context_window?.used_percentage;
  process.stdout.write(`[${model}] 7d ${pct(rl?.seven_day)} · 5h ${pct(rl?.five_hour)}${Number.isFinite(ctx) ? ` · ctx ${Math.round(ctx)}%` : ""}`);
});
