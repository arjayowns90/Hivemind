#!/usr/bin/env node
// Hivemind CLI helper: manage swarm state, protocols, workers, projects, and headless usage sync.
import {
  setSwarmHeader,
  upsertSwarmWorker,
  removeSwarmWorker,
  setSwarmProtocol,
  clearFailedWorkers,
  SWARM_PROTOCOLS,
  PIPELINE_STAGE_KEYS,
  swarmSnapshot,
  swarmTextSummary,
  getAttemptTrail,
  upsertAttempt,
} from "./swarm_core.mjs";
import { getSwarmStateWritePath } from "./paths.mjs";
import { runHeadlessSync, openHeadlessLogin, isHeadlessProfileReady } from "./headless_reader.mjs";
import { snapshot as usageSnapshot, textSummary as usageTextSummary } from "./core.mjs";
import { getProjectsSnapshot, selectProject } from "./project_store.mjs";

const BOOL_FLAGS = new Set(["json"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`Unexpected argument: ${a}`);
    const eq = a.indexOf("=");
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (BOOL_FLAGS.has(key) && (next === undefined || next.startsWith("--"))) {
      out[key] = true;
      continue;
    }
    if (next === undefined || next.startsWith("--")) throw new Error(`Missing value for ${a}`);
    out[key] = next;
    i++;
  }
  return out;
}

async function runRefreshUsage(f) {
  let h = { ok: false, reason: "profile_not_initialized" };
  if (isHeadlessProfileReady()) {
    h = await runHeadlessSync({ timed: false });
  }
  const snap = usageSnapshot();
  if (f.json) {
    console.log(JSON.stringify({ ok: h.ok, mode: "headless-google", headless: h, usage: snap }, null, 2));
    return;
  }
  console.log(`ok google=${h.ok ? "refreshed" : (h.reason || h.skipped || "pending")} (updated=${h.updatedProviders || 0})`);
  console.log(usageTextSummary(snap));
}

const USAGE = `usage: hive_cli.mjs <set-header|upsert|remove|protocol|set-protocol|clear-fails|trail|attempt|projects|select-project|refresh-usage|headless-login|headless-sync|status|json> [--flags]
state file: ${getSwarmStateWritePath()}`;

function parseOptionalNumber(raw, flag) {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Invalid numeric value for --${flag}: ${raw}`);
  return n;
}

function handleAttemptCmd(f) {
  if (!f.id) throw new Error("--id is required");
  let data = {};
  if (f["json-data"]) {
    data = JSON.parse(f["json-data"]);
  }

  if (f.stage) {
    if (!PIPELINE_STAGE_KEYS.includes(f.stage)) {
      throw new Error(`--stage must be one of ${PIPELINE_STAGE_KEYS.join("|")}`);
    }
    const existing = getAttemptTrail(f.id);
    const stages = (existing.stages || []).map((st) => ({ ...st }));
    const idx = stages.findIndex((st) => (st.key || st.id) === f.stage);
    const patch = {
      key: f.stage,
      id: f.stage,
      ...(f["stage-status"] != null ? { status: f["stage-status"] } : {}),
      ...(f["stage-model"] != null ? { model: f["stage-model"] } : {}),
      ...(f["stage-note"] != null ? { note: f["stage-note"] } : {}),
      ...(f["stage-score"] != null ? { score: parseOptionalNumber(f["stage-score"], "stage-score") } : {}),
    };
    if (idx >= 0) stages[idx] = { ...stages[idx], ...patch };
    else stages.push(patch);
    data.stages = stages;
  }

  if (f["verdict-status"] != null || f["verdict-score"] != null || f["verdict-model"] != null || f["verdict-summary"] != null) {
    data.verdict = {
      ...(data.verdict || {}),
      ...(f["verdict-status"] != null ? { status: f["verdict-status"] } : {}),
      ...(f["verdict-score"] != null ? { score: parseOptionalNumber(f["verdict-score"], "verdict-score") } : {}),
      ...(f["verdict-model"] != null ? { model: f["verdict-model"] } : {}),
      ...(f["verdict-summary"] != null ? { summary: f["verdict-summary"] } : {}),
    };
  }

  if (f["audit-status"] != null || f["audit-score"] != null || f["audit-model"] != null || f["audit-summary"] != null) {
    data.audit = {
      ...(data.audit || {}),
      ...(f["audit-status"] != null ? { status: f["audit-status"] } : {}),
      ...(f["audit-score"] != null ? { score: parseOptionalNumber(f["audit-score"], "audit-score") } : {}),
      ...(f["audit-model"] != null ? { model: f["audit-model"] } : {}),
      ...(f["audit-summary"] != null ? { summary: f["audit-summary"] } : {}),
    };
  }

  if (f["attempt-status"] != null || f["attempt-score"] != null || f["attempt-model"] != null || f["attempt-note"] != null || f["attempt-output"] != null) {
    data.attempt = {
      ...(data.attempt || {}),
      ...(f["attempt-status"] != null ? { status: f["attempt-status"] } : {}),
      ...(f["attempt-score"] != null ? { score: parseOptionalNumber(f["attempt-score"], "attempt-score") } : {}),
      ...(f["attempt-model"] != null ? { model: f["attempt-model"] } : {}),
      ...(f["attempt-note"] != null ? { note: f["attempt-note"] } : {}),
      ...(f["attempt-output"] != null ? { output: f["attempt-output"] } : {}),
    };
  }

  if (f.completion != null) {
    data.completion = {
      ...(data.completion || {}),
      completed: true,
      summary: f.completion,
      updatedAt: new Date().toISOString(),
    };
  }

  const trail = upsertAttempt(f.id, data);
  console.log(f.json ? JSON.stringify(trail, null, 2) : `ok trail updated for ${f.id} (status=${trail.status}, score=${trail.score ?? "—"})`);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  const f = parseArgs(rest);
  switch (cmd) {
    case "set-header":
      setSwarmHeader(f);
      console.log(swarmTextSummary(swarmSnapshot()).split("\n")[0]);
      break;
    case "upsert": {
      const w = upsertSwarmWorker(f);
      console.log(`ok ${w.id}: ${w.status} [${w.model}]${w.logPath ? ` log=${w.logPath}` : ""}`);
      break;
    }
    case "set-protocol": {
      if (!f.mode) throw new Error(`--mode is required (${SWARM_PROTOCOLS.join("|")})`);
      const res = setSwarmProtocol(f.mode, f.reason || "");
      console.log(`ok protocol=${res.protocol}${res.stoppedIds?.length ? ` stopped=${res.stoppedIds.join(",")}` : ""}`);
      break;
    }
    case "protocol": {
      const s = swarmSnapshot();
      if (!f.json) console.log(`${s.protocol}${s.protocolReason ? ` | ${s.protocolReason}` : ""}`);
      else console.log(JSON.stringify({ protocol: s.protocol, lastRunProtocol: s.lastRunProtocol, planned: s.planned, project: s.project }));
      break;
    }
    case "remove":
      if (!f.id) throw new Error("--id is required");
      removeSwarmWorker(f.id);
      console.log(`removed ${f.id}`);
      break;
    case "clear-fails": {
      const res = clearFailedWorkers();
      console.log(`cleared ${res.cleared} failed bee(s) into Finished`);
      break;
    }
    case "trail": {
      if (!f.id) throw new Error("--id is required");
      console.log(JSON.stringify(getAttemptTrail(f.id), null, 2));
      break;
    }
    case "attempt":
      handleAttemptCmd(f);
      break;
    case "projects":
      console.log(JSON.stringify(getProjectsSnapshot(), null, 2));
      break;
    case "select-project": {
      if (!f.path) throw new Error("--path is required");
      const snap = selectProject(f.path);
      console.log(f.json ? JSON.stringify(snap, null, 2) : `active project: ${snap.active?.name} (${snap.activePath})`);
      break;
    }
    case "refresh-usage":
      await runRefreshUsage(f);
      break;
    case "headless-login": {
      const r = openHeadlessLogin();
      if (!r.ok) throw new Error(r.error || "login launch failed");
      console.log(`ok ${r.message}`);
      break;
    }
    case "headless-sync": {
      const r = await runHeadlessSync({ allowUninitialized: true });
      const snap = usageSnapshot();
      if (f.json) console.log(JSON.stringify({ ...r, usage: snap }, null, 2));
      else {
        console.log(`headless-sync ok=${r.ok} updated=${r.updatedProviders || 0} status=${r.skipped || r.reason || (r.partial ? "partial" : "ok")}`);
        console.log(usageTextSummary(snap));
      }
      break;
    }
    case "status":
      console.log(swarmTextSummary(swarmSnapshot()));
      break;
    case "json":
      console.log(JSON.stringify(swarmSnapshot(), null, 2));
      break;
    default:
      console.log(USAGE);
      process.exit(cmd ? 2 : 0);
  }
} catch (e) {
  console.error(`hive_cli: ${e.message}`);
  process.exit(1);
}
