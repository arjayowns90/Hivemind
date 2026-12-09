#!/usr/bin/env node
// Hivemind v1.0 MCP server (stdio transport).
// Serves ui://hivemind/panel.html and exposes public + app-only tools matching the Hivemind v1.0 contract.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { snapshot, setPriority, setOrder, resetUsed, textSummary, IDS } from "./core.mjs";
import {
  safeSwarmSnapshot,
  swarmTextSummary,
  setSwarmProtocol,
  clearFailedWorkers,
  getAttemptTrail,
  queueWorkerIteration,
  SWARM_PROTOCOLS,
  RUN_PROTOCOLS,
} from "./swarm_core.mjs";
import { runHeadlessSync, openHeadlessLogin, isHeadlessProfileReady, shutdownHeadlessSync } from "./headless_reader.mjs";
import { getCliProbeStatus, runCliProbe } from "./cli_probe.mjs";
import { probePlatform } from "./platform_probe.mjs";
import { loadUiPrefs, patchUiPrefs, loadRolesConfig, patchRolesConfig } from "./settings_store.mjs";
import {
  getProjectsSnapshot,
  pickProjectFolderOS,
  selectProject,
  setProjectTrusted,
  saveBenchmarks,
} from "./project_store.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_HTML = process.env.HIVEMIND_APP_HTML || path.join(HERE, "..", "app", "dist", "panel.html");
const APP_URI = "ui://hivemind/panel.html";
const MIME = "text/html;profile=mcp-app";

const PANE = {
  ui: { resourceUri: APP_URI },
  "ui/resourceUri": APP_URI,
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Hivemind" },
      { type: "global", title: "Hivemind" },
    ],
  },
};
const APP_ONLY = { ui: { resourceUri: APP_URI, visibility: ["app"] }, "ui/resourceUri": APP_URI };

function buildPanelPayload(usageSnap = null, { forcePlatform = false } = {}) {
  const platform = probePlatform({ force: forcePlatform });
  const rolesConfig = loadRolesConfig();
  const s = usageSnap || snapshot(new Date(), { platform, rolesConfig });
  const projects = getProjectsSnapshot();
  const swarm = safeSwarmSnapshot({ projects });
  const uiPrefs = loadUiPrefs();
  const cliProbe = getCliProbeStatus(s.nowMs);
  return {
    ...s,
    swarm,
    cliProbe,
    platform,
    projects,
    uiPrefs,
    rolesConfig,
  };
}

const panelResult = (usageSnap = null, extraText = "", opts = {}) => {
  const payload = buildPanelPayload(usageSnap, opts);
  const header = extraText ? `${extraText}\n` : "";
  return {
    content: [{ type: "text", text: `${header}${textSummary(payload)}\n\n${swarmTextSummary(payload.swarm)}` }],
    structuredContent: payload,
  };
};

const statusResult = (s, extra = "") => {
  const platform = probePlatform();
  const projects = getProjectsSnapshot();
  const rolesConfig = loadRolesConfig();
  const swarm = safeSwarmSnapshot({ projects });
  return {
    content: [{ type: "text", text: (extra ? `${extra}\n` : "") + textSummary(s, { projects, rolesConfig, swarm }) }],
    structuredContent: { ...s, platform, projects, rolesConfig, swarm },
  };
};

const jsonResult = (obj, text = "") => ({
  content: [{ type: "text", text: text || JSON.stringify(obj) }],
  structuredContent: obj,
});

const fail = (e) => ({
  content: [{ type: "text", text: `Error: ${e?.message || String(e)}` }],
  isError: true,
});

const server = new McpServer({ name: "hivemind", version: "1.0.0" });

function triggerBackgroundGoogleSync() {
  if (isHeadlessProfileReady()) {
    runHeadlessSync({ timed: true }).catch(() => {});
  }
}

// ---------- Public MCP Tools ----------

server.registerTool(
  "hivemind_panel",
  {
    title: "Hivemind",
    description: "Open the Hivemind control panel: live Weekly & 5-Hour AI usage bars, BURN / NORMAL / SAVE priority switches, project switcher & hive.md benchmarks, Queen Bee & Worker swarm board, and FULL TILT / NORMAL / WIND DOWN / END NOW protocol controls.",
    inputSchema: {},
    _meta: PANE,
  },
  async () => {
    triggerBackgroundGoogleSync();
    return panelResult();
  }
);

server.registerTool(
  "hivemind_status",
  {
    title: "Hivemind usage status and routing",
    description: "Read live Codex/Claude/Google usage %, moving weekly pace, BURN / NORMAL / SAVE priorities for all 5 providers, active project info, and role routing order (head, worker, code, review, verify). Call before spawning swarm workers.",
    inputSchema: {},
  },
  async () => {
    triggerBackgroundGoogleSync();
    return statusResult(snapshot());
  }
);

server.registerTool(
  "hivemind_reset_used",
  {
    title: "Mark free weekly reset used",
    description: "Mark a free weekly reset used on Claude or Codex: clears the reset flag and ignores older cached readings until the next live read.",
    inputSchema: { provider: z.enum(["claude", "codex"]) },
  },
  async ({ provider }) => {
    try {
      return statusResult(resetUsed(provider), `Reset used: ${provider}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

// ---------- App-Only MCP Tools ----------

server.registerTool(
  "usage_swarm_snapshot",
  {
    title: "Swarm snapshot",
    description: "Panel only: read the live swarm board, protocol, wave progress, workers, and active project.",
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const projects = getProjectsSnapshot();
    const swarm = safeSwarmSnapshot({ projects });
    if (!swarm.ok) return fail(new Error(swarm.error));
    return jsonResult({ ...swarm, projects }, swarmTextSummary(swarm));
  }
);

server.registerTool(
  "app_refresh_usage",
  {
    description: "Panel only: re-read live Codex / Claude / Google usage limits, priorities, projects, and swarm state.",
    inputSchema: { headless: z.boolean().optional(), syncBrowser: z.boolean().optional() },
    _meta: APP_ONLY,
  },
  async ({ headless, syncBrowser } = {}) => {
    const forceHeadless = Boolean(headless ?? syncBrowser);
    if (isHeadlessProfileReady()) {
      if (forceHeadless) {
        await runHeadlessSync({ timed: false }).catch(() => {});
      } else {
        runHeadlessSync({ timed: true }).catch(() => {});
      }
    }
    return panelResult(null, "", { forcePlatform: forceHeadless });
  }
);

server.registerTool(
  "app_set_priority",
  {
    description: "Panel only: set one provider's BURN / NORMAL / SAVE priority.",
    inputSchema: {
      provider: z.enum(IDS),
      priority: z.enum(["BURN", "NORMAL", "SAVE", "burn", "normal", "save"]).optional(),
      prio: z.enum(["BURN", "NORMAL", "SAVE", "burn", "normal", "save"]).optional(),
    },
    _meta: APP_ONLY,
  },
  async ({ provider, priority, prio }) => {
    try {
      const target = priority ?? prio;
      if (!target) throw new Error("priority is required (BURN|NORMAL|SAVE)");
      const snap = setPriority(provider, target);
      return panelResult(snap, `${provider} -> ${String(target).toUpperCase()}`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_set_order",
  {
    description: "Panel only: persist left-to-right drag-and-drop provider priority order.",
    inputSchema: { order: z.array(z.enum(IDS)).min(1) },
    _meta: APP_ONLY,
  },
  async ({ order }) => {
    try {
      const snap = setOrder(order);
      return panelResult(snap, `order -> ${order.join(" > ")}`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_set_swarm_protocol",
  {
    description: "Panel only: set swarm protocol switch (full_tilt, normal, wind_down, or end_now).",
    inputSchema: { mode: z.enum(SWARM_PROTOCOLS), reason: z.string().optional() },
    _meta: APP_ONLY,
  },
  async ({ mode, reason }) => {
    try {
      const swarm = setSwarmProtocol(mode, reason || "");
      return jsonResult(swarm, swarmTextSummary(swarm));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_start_work",
  {
    description: "Panel only: start or resume work under full_tilt or normal protocol.",
    inputSchema: { mode: z.enum(RUN_PROTOCOLS).optional() },
    _meta: APP_ONLY,
  },
  async ({ mode } = {}) => {
    try {
      const m = RUN_PROTOCOLS.includes(mode) ? mode : "full_tilt";
      const swarm = setSwarmProtocol(m, `Start Work (${m === "normal" ? "NORMAL" : "FULL TILT"})`);
      return jsonResult(swarm, swarmTextSummary(swarm));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_clear_failed_workers",
  {
    description: "Panel only: move active failed bee cards into the collapsed Finished list.",
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    try {
      const swarm = clearFailedWorkers();
      return jsonResult(swarm, swarmTextSummary(swarm));
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_ping_clis",
  {
    description: "Panel only: send a minimal probe to Claude & Codex CLIs to refresh their live usage limits (3-minute cooldown).",
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    try {
      const probe = await runCliProbe();
      const res = panelResult(null, "", { forcePlatform: true });
      res.structuredContent.cliProbe = probe.status || getCliProbeStatus();
      res.structuredContent.cliProbeOutcome = probe;
      return res;
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_open_google_login",
  {
    description: "Panel only: open a one-time browser sign-in window for Hivemind's isolated headless profile (antigravity.google.com).",
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const res = openHeadlessLogin();
    if (!res.ok) return fail(new Error(res.error || "Could not launch login browser"));
    return jsonResult({ ok: true, message: res.message }, res.message);
  }
);

server.registerTool(
  "app_set_ui_prefs",
  {
    description: "Panel only: persist independent UI appearance and layout preferences (schemaVersion: 1).",
    inputSchema: { patch: z.record(z.string(), z.unknown()) },
    _meta: APP_ONLY,
  },
  async ({ patch }) => {
    try {
      const uiPrefs = patchUiPrefs(patch);
      return jsonResult({ ok: true, uiPrefs }, "UI preferences saved.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_set_roles_config",
  {
    description: "Panel only: persist High Council, Quick Decision, Swarm roles, reserve/cap sliders, and pipeline settings.",
    inputSchema: { patch: z.record(z.string(), z.unknown()) },
    _meta: APP_ONLY,
  },
  async ({ patch }) => {
    try {
      const rolesConfig = patchRolesConfig(patch);
      return jsonResult({ ok: true, rolesConfig }, "Roles configuration saved.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_pick_project_folder",
  {
    description: "Panel only: open the native OS folder picker (or validate a manual path), auto-create/load hive.md, and switch active project.",
    inputSchema: { path: z.string().optional() },
    _meta: APP_ONLY,
  },
  async ({ path: manualPath } = {}) => {
    try {
      let chosenPath = manualPath && manualPath.trim() ? manualPath.trim() : null;
      if (!chosenPath) {
        const picked = await pickProjectFolderOS();
        if (picked.cancelled) {
          const projects = getProjectsSnapshot();
          return jsonResult({
            ok: true,
            cancelled: true,
            projects,
            swarm: safeSwarmSnapshot({ projects }),
          }, "Folder selection cancelled.");
        }
        if (!picked.ok || !picked.path) {
          const projects = getProjectsSnapshot();
          return jsonResult({
            ok: false,
            needsManualPath: Boolean(picked.needsManualPath),
            message: picked.message || "Enter a folder path manually.",
            projects,
            swarm: safeSwarmSnapshot({ projects }),
          }, picked.message || "Enter a folder path manually.");
        }
        chosenPath = picked.path;
      }
      const projects = selectProject(chosenPath);
      const swarm = safeSwarmSnapshot({ projects });
      return jsonResult({ ok: true, cancelled: false, projects, swarm }, `Selected project: ${projects.active?.name || chosenPath}`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_select_project",
  {
    description: "Panel only: switch active Hivemind project folder and load its hive.md / plan wave.",
    inputSchema: { path: z.string().min(1) },
    _meta: APP_ONLY,
  },
  async ({ path: folderPath }) => {
    try {
      const projects = selectProject(folderPath);
      const swarm = safeSwarmSnapshot({ projects });
      return jsonResult({ ok: true, projects, swarm }, `Switched to project: ${projects.active?.name || folderPath}`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_trust_project_commands",
  {
    description: "Panel only: mark a project folder's hive.md custom build/test commands as trusted or untrusted.",
    inputSchema: { path: z.string().min(1), trusted: z.boolean() },
    _meta: APP_ONLY,
  },
  async ({ path: folderPath, trusted }) => {
    try {
      const projects = setProjectTrusted(folderPath, trusted);
      return jsonResult({ ok: true, projects }, `Project custom commands ${trusted ? "trusted" : "untrusted"}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_save_benchmarks",
  {
    description: "Panel only: update Benchmarks (and optional Plan File) inside the project's hive.md without touching planned.md.",
    inputSchema: {
      path: z.string().optional(),
      benchmarks: z.array(z.string()),
      planFile: z.string().optional(),
    },
    _meta: APP_ONLY,
  },
  async ({ path: folderPath, benchmarks, planFile }) => {
    try {
      const projects = saveBenchmarks(folderPath, benchmarks, planFile);
      const swarm = safeSwarmSnapshot({ projects });
      return jsonResult({ ok: true, projects, swarm }, "Project benchmarks saved to hive.md.");
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_get_attempt_trail",
  {
    description: "Panel only: fetch structured pipeline stages, verdict, audit metadata, attempts, and completion summary for a worker.",
    inputSchema: { workerId: z.string().min(1) },
    _meta: APP_ONLY,
  },
  async ({ workerId }) => {
    try {
      const trail = getAttemptTrail(workerId);
      return jsonResult(trail, `Loaded attempt trail for ${workerId}.`);
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  "app_iterate_worker",
  {
    description: "Panel only: queue a follow-up iteration note for a worker bee.",
    inputSchema: { workerId: z.string().min(1), note: z.string().optional() },
    _meta: APP_ONLY,
  },
  async ({ workerId, note }) => {
    try {
      const res = queueWorkerIteration(workerId, note || "");
      return jsonResult(res, res.message);
    } catch (e) {
      return fail(e);
    }
  }
);

// ---------- Panel UI Resource ----------

server.registerResource(
  "Hivemind Panel",
  APP_URI,
  { mimeType: MIME, description: "Hivemind v1.0 control panel", _meta: { ui: { prefersBorder: false } } },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: MIME,
        text: fs.existsSync(APP_HTML)
          ? fs.readFileSync(APP_HTML, "utf8")
          : "<!doctype html><html><body><p>Hivemind panel bundle not built yet. Run <code>npm run build</code> in <code>server/</code>.</p></body></html>",
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  })
);

const headlessTimer = setInterval(() => {
  if (isHeadlessProfileReady()) runHeadlessSync({ timed: true }).catch(() => {});
}, 15 * 60_000);
headlessTimer.unref();

function cleanupOnExit() {
  clearInterval(headlessTimer);
  shutdownHeadlessSync();
}

process.stdin.on("end", cleanupOnExit);
process.once("SIGTERM", () => { cleanupOnExit(); process.exit(0); });
process.once("SIGINT", () => { cleanupOnExit(); process.exit(0); });

await server.connect(new StdioServerTransport());
