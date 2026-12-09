#!/usr/bin/env node
// CLI for Hivemind usage routing and provider priority controls.
//   node usage_budget.mjs status [--json]
//   node usage_budget.mjs route <head|worker|code|review|verify> [--json]
//   node usage_budget.mjs pick <head|worker|code|review|verify> [--cli-only] [--exclude id1,id2] [--json]
//   node usage_budget.mjs prio <gclaude|codex|claude|fable|gemini> <burn|normal|save>
//   node usage_budget.mjs order <id1,id2,...>
//   node usage_budget.mjs reset-used <claude|codex>
import {
  snapshot,
  loadState,
  weekStart,
  WEEK_HOURS,
  PACE_PER_HOUR,
  pickAvailable,
  setPriority,
  setOrder,
  resetUsed,
  textSummary,
  ROLE_NAMES,
} from "./core.mjs";
import { probePlatform } from "./platform_probe.mjs";
import { getProjectsSnapshot } from "./project_store.mjs";
import { loadRolesConfig } from "./settings_store.mjs";

const [cmd = "status", ...args] = process.argv.slice(2);
const json = args.includes("--json");
const print = (s) => console.log(json ? JSON.stringify(s, null, 2) : textSummary(s, { projects: getProjectsSnapshot(), rolesConfig: loadRolesConfig() }));

try {
  switch (cmd) {
    case "status":
      print(snapshot());
      break;
    case "route": {
      const role = args[0] && !args[0].startsWith("--") ? args[0] : "worker";
      if (!ROLE_NAMES.includes(role)) throw new Error(`unknown role '${role}' (use ${ROLE_NAMES.join(", ")})`);
      const s = snapshot();
      console.log(json ? JSON.stringify({ role, order: s.routes[role] }) : s.routes[role].join(" > "));
      break;
    }
    case "pick": {
      const role = args[0] && !args[0].startsWith("--") ? args[0] : "worker";
      if (!ROLE_NAMES.includes(role)) throw new Error(`unknown role '${role}' (use ${ROLE_NAMES.join(", ")})`);
      const cliOnly = args.includes("--cli-only");
      const exIdx = args.indexOf("--exclude");
      const exclude = exIdx >= 0 && args[exIdx + 1] ? args[exIdx + 1].split(",").filter(Boolean) : [];
      const now = new Date();
      const state = loadState(now.getTime());
      const platform = probePlatform();
      const pacePct = Math.min(WEEK_HOURS, (now.getTime() - weekStart(now).getTime()) / 3.6e6) * PACE_PER_HOUR;
      const picked = pickAvailable(state, role, pacePct, { cliOnly, exclude, nowMs: now.getTime(), platform });
      console.log(json ? JSON.stringify({ role, picked, cliOnly, exclude }) : (picked || "none"));
      break;
    }
    case "prio":
      print(setPriority(args[0], args[1]));
      break;
    case "order":
      print(setOrder((args[0] || "").split(",").filter(Boolean)));
      break;
    case "reset-used":
      print(resetUsed(args[0]));
      break;
    default:
      throw new Error(`unknown command '${cmd}'`);
  }
} catch (e) {
  console.error(`usage_budget: ${e.message}`);
  process.exit(1);
}
