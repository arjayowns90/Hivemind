#!/usr/bin/env node
import { getSystemMetrics } from './lib/system_metrics.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  VALID_PRIORITIES,
  addCustomProvider,
  buildUsageSnapshot,
  councilSlugToProviderId,
  discoverCliModels,
  providerIdToCouncilSlug,
  readUsageState,
  removeCustomProvider,
  setProviderHidden,
  setProviderOrder,
  setProviderPriority,
  setProviderResetUsed,
  setQueenProvider,
  updateWorkflowSettings,
  verifyModelAccess,
} from './lib/usage_core.mjs';
import {
  VALID_PROTOCOLS,
  addProject,
  buildSwarmSnapshot,
  clearFailedBees,
  getAttemptTrail,
  pruneStaleBees,
  queueWorkerIteration,
  readSwarmState,
  recordApproval,
  registerWorkspaceProject,
  requestBeeIterate,
  retryBee,
  setProjectBenchmarks,
  setSwarmProtocol,
  stopSingleBee,
  switchProject,
  tailWorkerLog,
} from './lib/swarm_core.mjs';
import {
  applyUiProfile,
  loadRolesConfig,
  loadUiPrefs,
  patchRolesConfig,
  patchUiPrefs,
} from './lib/settings_store.mjs';
import {
  getProjectsSnapshot,
  pickProjectFolderOS,
  saveBenchmarks,
  selectProject,
  setProjectTrusted,
} from './lib/project_store.mjs';
import {
  isHeadlessProfileReady,
  openHeadlessLogin,
  runHeadlessSync,
  shutdownHeadlessSync,
} from './lib/headless_reader.mjs';
import { getCliProbeStatus, runCliProbe } from './lib/cli_probe.mjs';
import { enqueueDispatch, readDispatchQueue, syncPipelineConfigs } from './lib/pipeline_core.mjs';
import { probeCliCapabilities } from './lib/cli_capabilities.mjs';
import { probePlatform } from './lib/platform_probe.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://hivemind/panel.html';
const PANEL_HTML_PATH = process.env.HIVEMIND_PANEL_HTML || process.env.HIVEMIND_APP_HTML || path.join(__dirname, 'app', 'dist', 'panel.html');

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'ui/resourceUri': APP_URI,
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'HiveMind' },
      { type: 'global', title: 'HiveMind' },
    ],
  },
};

const PANE_ALIAS_META = {
  ui: { resourceUri: APP_URI },
  'ui/resourceUri': APP_URI,
};

const APP_ONLY_META = {
  ui: { resourceUri: APP_URI, visibility: ['app'] },
  'ui/resourceUri': APP_URI,
};

function councilRolesFromMembers(members) {
  const [lead, pushbackA = lead, pushbackB = pushbackA] = members;
  return { members, lead, pushbackA, pushbackB };
}

let systemMetrics = null;
function buildCombinedPayload(extra = null, { forcePlatform = false } = {}) {
  const platform = probePlatform({ force: forcePlatform });
  const globalRolesConfig = loadRolesConfig();
  const uiPrefs = loadUiPrefs();
  const projects = getProjectsSnapshot();
  const swarm = buildSwarmSnapshot({ projectsStore: projects, rolesConfig: globalRolesConfig });
  const usage = buildUsageSnapshot(Date.now(), { rolesConfig: globalRolesConfig, projectId: swarm.activeProjectId });
  const rolesConfig = { ...usage.rolesConfig };
  if (usage.workflowProjectId) {
    const byId = new Map(usage.providers.map((provider) => [provider.id, provider]));
    const members = usage.workflow.stages.reviewCouncil.map((id) => providerIdToCouncilSlug(byId.get(id), id));
    rolesConfig.highCouncil = councilRolesFromMembers(members);
  }
  const cliProbe = getCliProbeStatus(usage.nowMs);
  const projectId = swarm.activeProjectId ?? null;
  const dispatchItems = readDispatchQueue({ projectId }).items;
  const dispatchQueue = {
    queuedCount: dispatchItems.filter((item) => item.status === 'queued').length,
    projectId,
    recentIds: dispatchItems.slice(-20).map((item) => item.id),
  };
  const base = { systemMetrics, usage, swarm, uiPrefs, rolesConfig, projects, platform, cliProbe, cliCapabilities: usage.cliCapabilities, dispatchQueue };
  return extra ? { ...base, ...extra } : base;
}

function summarizeCombined(payload) {
  const { usage, swarm, projects, rolesConfig } = payload;
  const activeDiskProj = projects?.active;
  const lines = [
    `HiveMind | Protocol: ${swarm.protocol.toUpperCase()} | Workflow mode: ${rolesConfig.orchestrationMode} | Pace: ${usage.pace.pacePct.toFixed(2)}% (${usage.pace.elapsedDays}d/7d, ${usage.pace.ratePctPerHour}%/h)`,
    'Providers:',
    ...usage.providers.map((p) => {
      const bars = p.switchOnly
        ? 'switch-only'
        : `wk=${typeof p.weeklyPct === 'number' ? `${p.weeklyPct.toFixed(1)}%` : 'n/a'} 5h=${typeof p.fiveHourPct === 'number' ? `${p.fiveHourPct.toFixed(1)}%` : 'n/a'}`;
      return `  - ${p.id} (${p.name} · ${p.modelLabel}): [${p.priority}] ${bars}${p.resetUsed ? ' [reset-used]' : ''}`;
    }),
    `Routes: worker=${usage.routes.worker.provider || 'BLOCKED'} | head=${usage.routes.head.provider || 'BLOCKED'} | review=${usage.routes.review.provider || 'BLOCKED'}`,
    `Bee Board: ${swarm.counts.finished}/${swarm.counts.total} done | ${swarm.counts.working} working | ${swarm.counts.failed} failed | ${swarm.counts.queued} queued | Queen: ${swarm.queen.active ? `ACTIVE (${swarm.queen.bee.id})` : 'Standby'}`,
  ];
  if (activeDiskProj) {
    lines.push(`Project: ${activeDiskProj.name} (${activeDiskProj.path}) | plan=${activeDiskProj.planFile} | trustedCommands=${Boolean(activeDiskProj.trustedCommands)}`);
  }
  const { queuedCount, projectId, recentIds } = payload.dispatchQueue;
  lines.push(`Dispatch queue: ${queuedCount} queued | project=${projectId ?? 'unassigned'} | recent=${recentIds.join(', ') || 'none'}`);
  for (const bee of swarm.global?.failedQueued || swarm.failedQueued) {
    if (bee.status !== 'queued' || !bee.iterateRequested) continue;
    const model = bee.iterationModel ? ` · ${bee.iterationModel} (${bee.iterationProvider})` : '';
    const note = bee.iterationNote ? ` · Focus note: ${JSON.stringify(bee.iterationNote)}` : '';
    lines.push(`Queued iteration for ${bee.id}${model}${note}`);
  }
  const councilIds = Array.isArray(usage.workflow?.stages?.reviewCouncil) ? usage.workflow.stages.reviewCouncil : [];
  if (councilIds.length > 0) {
    const councilNames = councilIds.map((id) => usage.providers.find((p) => p.id === id)?.name || id);
    lines.push(`Review Council (${councilNames.length}): ${councilNames.join(', ')}`);
  }
  if (rolesConfig) {
    const hcMembers = Array.isArray(rolesConfig.highCouncil?.members) && rolesConfig.highCouncil.members.length > 0
      ? rolesConfig.highCouncil.members
      : null;
    const hcPushback = hcMembers && hcMembers.length > 1
      ? hcMembers.slice(1).join(', ')
      : `${rolesConfig.highCouncil.pushbackA}, ${rolesConfig.highCouncil.pushbackB}`;
    lines.push(`High Council: lead=${rolesConfig.highCouncil.lead} | pushback=${hcPushback}`);
    lines.push(`Quick Decision: ${rolesConfig.quickDecision.claudeSeat} / ${rolesConfig.quickDecision.codexSeat} / ${rolesConfig.quickDecision.geminiSeat} | pre-check=${rolesConfig.quickDecision.enabled ? 'on' : 'off'}`);
    lines.push(`Pipeline: target>=${rolesConfig.pipeline.targetQualityScore}/10 | maxTries=${rolesConfig.pipeline.maxSelfLoopTries} | queenReserve=${rolesConfig.swarmRoles.claudeQueenReservePct}% | hardCap=${rolesConfig.swarmRoles.hardQuotaCapPct}%`);
  }
  return lines.join('\n');
}

function triggerBackgroundGoogleSync() {
  if (process.env.HIVEMIND_TEST === '1') return;
  if (isHeadlessProfileReady()) {
    runHeadlessSync({ timed: true }).catch(() => {});
  }
}

const server = new McpServer({
  name: 'hivemind',
  version: '1.1.0',
});

server.registerResource(
  'hivemind-panel',
  APP_URI,
  {
    title: 'HiveMind Control Panel',
    description: 'HiveMind Command Center (Gen 2 & Gen 1 layouts): AI usage & routing, protocol controls, quality gate, and live worker board.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: { ui: { prefersBorder: false, permissions: { clipboardWrite: {} } } },
  },
  async () => {
    const html = fs.existsSync(PANEL_HTML_PATH)
      ? fs.readFileSync(PANEL_HTML_PATH, 'utf8')
      : '<!doctype html><html><body><p>Run npm run build to generate app/dist/panel.html.</p></body></html>';
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: { ui: { prefersBorder: false, permissions: { clipboardWrite: {} } } },
        },
      ],
    };
  },
);

// --- Model-visible Public Tools ---

async function handleOpenPanel({ workspaceDir } = {}) {
  triggerBackgroundGoogleSync();
  systemMetrics = await getSystemMetrics();
  try {
    const targetDir = workspaceDir || process.env.ANTIGRAVITY_WORKSPACE || process.env.HIVEMIND_WORKSPACE_DIR || process.cwd();
    registerWorkspaceProject(targetDir, { activate: Boolean(workspaceDir) });
  } catch { /* non-fatal */ }
  const payload = buildCombinedPayload();
  return {
    content: [{ type: 'text', text: summarizeCombined(payload) }],
    structuredContent: payload,
  };
}

async function handleStatus({ workspaceDir } = {}) {
  triggerBackgroundGoogleSync();
  systemMetrics = await getSystemMetrics();
  try {
    const targetDir = workspaceDir || process.env.ANTIGRAVITY_WORKSPACE || process.env.HIVEMIND_WORKSPACE_DIR || process.cwd();
    registerWorkspaceProject(targetDir, { activate: Boolean(workspaceDir) });
  } catch { /* non-fatal */ }
  const payload = buildCombinedPayload();
  return {
    content: [{ type: 'text', text: summarizeCombined(payload) }],
    structuredContent: payload,
  };
}

async function handleResetUsed({ provider, resetUsed }) {
  const val = typeof resetUsed === 'boolean' ? resetUsed : true;
  setProviderResetUsed(provider, val);
  const payload = buildCombinedPayload();
  return {
    content: [{ type: 'text', text: `Set ${provider}.resetUsed=${val}.\n${summarizeCombined(payload)}` }],
    structuredContent: payload,
  };
}

server.registerTool(
  'usage_panel',
  {
    title: 'HiveMind',
    description: 'Open or update the HiveMind control panel (Live AI Usage bars, provider Priority/Auto/Save locks, Gen 2 & Gen 1 layouts, protocol switches, quality gate, auto-tracked workspaces, and Live Hive Bee Board).',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
    _meta: PANE_META,
  },
  handleOpenPanel,
);

server.registerTool(
  'hivemind_panel',
  {
    title: 'HiveMind',
    description: 'Open the HiveMind control panel (alias for usage_panel).',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
    _meta: PANE_ALIAS_META,
  },
  handleOpenPanel,
);

server.registerTool(
  'usage_status',
  {
    title: 'HiveMind Usage & Protocol Status',
    description: 'Return live Codex/Claude/Google usage bars, linear weekly pace (0.5952%/h), BURN/NORMAL/SAVE policies, routed providers, roles config, active project, and active Hive protocol.',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
  },
  handleStatus,
);

server.registerTool(
  'hivemind_status',
  {
    title: 'HiveMind Usage & Protocol Status',
    description: 'Read live usage quotas, pace, routing order, detected platform binaries, active project info, High Council / Quick Decision / Pipeline config, and Hive protocol.',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
  },
  handleStatus,
);

server.registerTool(
  'usage_reset_used',
  {
    title: 'Toggle Provider Free-Reset Flag',
    description: 'Update the free-reset used toggle for a provider (only when requested by the user).',
    inputSchema: {
      provider: z.string().trim().min(1),
      resetUsed: z.boolean().optional(),
    },
  },
  handleResetUsed,
);

server.registerTool(
  'hivemind_reset_used',
  {
    title: 'Mark Provider Free-Reset Used',
    description: 'Update the free-reset used toggle for a provider (alias for usage_reset_used).',
    inputSchema: {
      provider: z.string().trim().min(1),
      resetUsed: z.boolean().optional(),
    },
  },
  handleResetUsed,
);

// --- App-Only Tools (invisible to model, callable only by the bundled MCP App UI) ---

server.registerTool(
  'usage_swarm_snapshot',
  {
    title: 'Poll HiveMind Live Snapshot',
    description: 'App-only polling snapshot returning live AI usage, Live Hive Bee Board, UI prefs, roles config, projects, platform probe, and CLI probe status.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    systemMetrics = await getSystemMetrics();
    const payload = buildCombinedPayload();
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'app_refresh_usage',
  {
    title: 'App Refresh Live Usage',
    description: 'App-only refresh running optional headless Google sync and platform probe, returning full combined payload.',
    inputSchema: {
      headless: z.boolean().optional(),
      syncBrowser: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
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
    const payload = buildCombinedPayload({ refreshed: true }, { forcePlatform: forceHeadless });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
  },
);

server.registerTool(
  'app_set_priority',
  {
    title: 'App Set Provider Priority',
    description: 'App-only user switch between BURN (PRIMARY), NORMAL (AUTO), and SAVE.',
    inputSchema: {
      provider: z.string(),
      priority: z.string().optional(),
      prio: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider, priority, prio }) => {
    const raw = String(priority ?? prio ?? '').toUpperCase();
    const up = raw === 'PRIMARY' ? 'BURN' : raw;
    if (!VALID_PRIORITIES.has(up)) {
      return { isError: true, content: [{ type: 'text', text: `Invalid priority: ${priority ?? prio}` }] };
    }
    try {
      setProviderPriority(provider, up);
      const payload = buildCombinedPayload();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to set priority' }] };
    }
  },
);

server.registerTool(
  'app_set_order',
  {
    title: 'App Set Provider Drag Order',
    description: 'App-only action persisting left-to-right drag-and-drop provider priority order.',
    inputSchema: {
      order: z.array(z.string()).min(1),
    },
    _meta: APP_ONLY_META,
  },
  async ({ order }) => {
    try {
      setProviderOrder(order);
      const payload = buildCombinedPayload({ orderUpdated: true });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to update provider order' }] };
    }
  },
);

server.registerTool(
  'app_toggle_reset',
  {
    title: 'App Toggle Provider Free Reset',
    description: 'App-only toggle for provider free-reset flag.',
    inputSchema: {
      provider: z.string(),
      resetUsed: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider, resetUsed }) => {
    const cur = buildUsageSnapshot().providers.find((p) => p.id === provider);
    if (!cur) {
      return { isError: true, content: [{ type: 'text', text: `Unknown provider: ${provider}` }] };
    }
    const next = typeof resetUsed === 'boolean' ? resetUsed : !cur.resetUsed;
    setProviderResetUsed(provider, next);
    const payload = buildCombinedPayload();
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
  },
);

server.registerTool(
  'app_set_swarm_protocol',
  {
    title: 'App Set Hive Protocol',
    description: 'App-only protocol switch (full_tilt / full_send, normal, wind_down, end_now). Accepts both protocol and mode parameters.',
    inputSchema: {
      protocol: z.string().optional(),
      mode: z.string().optional(),
      reason: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ protocol, mode, reason }) => {
    const p = String(protocol ?? mode ?? '').toLowerCase().trim();
    if (!VALID_PROTOCOLS.has(p)) {
      return { isError: true, content: [{ type: 'text', text: `Invalid protocol: ${protocol ?? mode}` }] };
    }
    try {
      const result = setSwarmProtocol(p, reason || '');
      const payload = buildCombinedPayload({
        protocolAction: {
          protocol: result.protocol,
          lastRunProtocol: result.lastRunProtocol,
          killedPids: result.killedPids,
          stoppedIds: result.stoppedIds,
          cancellingIds: result.cancellingIds,
          killFailedIds: result.killFailedIds,
        },
      });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to set protocol' }] };
    }
  },
);

server.registerTool(
  'app_start_work',
  {
    title: 'App Start or Resume Work',
    description: 'App-only Start Work action activating full_tilt (full_send) or normal protocol.',
    inputSchema: {
      mode: z.enum(['full_tilt', 'full_send', 'normal']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ mode } = {}) => {
    try {
      const current = readSwarmState();
      const target = mode || current.lastRunProtocol || 'full_send';
      const label = target === 'normal' ? 'NORMAL' : 'FULL TILT';
      const result = setSwarmProtocol(target, `Start Work (${label})`);
      const payload = buildCombinedPayload({
        protocolAction: {
          protocol: result.protocol,
          lastRunProtocol: result.lastRunProtocol,
          killedPids: result.killedPids,
          stoppedIds: result.stoppedIds,
          cancellingIds: result.cancellingIds,
          killFailedIds: result.killFailedIds,
        },
      });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to start work' }] };
    }
  },
);

async function handleClearFails() {
  const res = clearFailedBees();
  const payload = buildCombinedPayload({ clearedFails: res.cleared, cleared: res.cleared });
  return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
}

server.registerTool(
  'app_clear_fails',
  {
    title: 'App Clear Failed Bees',
    description: 'App-only action archiving failed bees while preserving their failure history.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  handleClearFails,
);

server.registerTool(
  'app_clear_failed_workers',
  {
    title: 'App Clear Failed Workers',
    description: 'App-only action archiving failed workers while preserving their failure history (alias for app_clear_fails).',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  handleClearFails,
);

server.registerTool(
  'app_iterate_bee',
  {
    title: 'App Iterate Worker (+3 Rounds)',
    description: 'Executive override requesting an additional autonomous polish pass on a worker.',
    inputSchema: {
      beeId: z.string(),
      extraRounds: z.number().optional(),
      provider: z.string().trim().min(1).optional(),
      model: z.string().trim().min(1).optional(),
      note: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId, extraRounds, provider, model, note }) => {
    try {
      const res = requestBeeIterate(beeId, extraRounds || 3, { provider, model, note });
      const payload = buildCombinedPayload({ iteratedBee: res.bee.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to iterate worker' }] };
    }
  },
);

server.registerTool(
  'app_iterate_worker',
  {
    title: 'App Queue Worker Iteration Note',
    description: 'App-only action queuing a follow-up iteration note for a worker bee in attempt_trails.json.',
    inputSchema: {
      workerId: z.string().min(1),
      note: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ workerId, note }) => {
    try {
      const res = queueWorkerIteration(workerId, note || '');
      const payload = buildCombinedPayload({ ...res });
      return { content: [{ type: 'text', text: res.message }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to queue worker iteration' }] };
    }
  },
);

server.registerTool(
  'app_retry_bee',
  {
    title: 'App Retry Failed or Stopped Worker',
    description: 'Executive override re-queuing a failed or stopped worker.',
    inputSchema: {
      beeId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId }) => {
    try {
      const res = retryBee(beeId);
      const payload = buildCombinedPayload({ retriedBee: res.bee.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to retry worker' }] };
    }
  },
);

server.registerTool(
  'app_stop_bee',
  {
    title: 'App Stop Active Worker',
    description: 'Executive override terminating a single live working bee.',
    inputSchema: {
      beeId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId }) => {
    try {
      const res = stopSingleBee(beeId);
      const payload = buildCombinedPayload({ stoppedBee: res.bee.status === 'stopped' ? res.bee.id : null, stopStatus: res.bee.status, killed: res.killed });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to stop worker' }] };
    }
  },
);

server.registerTool(
  'app_prune_stale',
  {
    title: 'App Prune Stopped Bees',
    description: 'App-only action removing stopped/interrupted ghost bees from the board.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const res = pruneStaleBees();
    const payload = buildCombinedPayload({ pruned: res.pruned });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
  },
);

for (const toolName of ['app_record_approval', 'app_neon_review']) server.registerTool(
  toolName,
  {
    title: 'App Record Final Review',
    description: 'App-only action recording the final score and approve/rework verdict on a worker.',
    inputSchema: {
      beeId: z.string(),
      score: z.number().min(0).max(10),
      verdict: z.enum(['approve', 'rework']).optional(),
      forceOverride: z.boolean().optional(),
      summary: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId, score, verdict, summary, forceOverride }) => {
    try {
      const res = recordApproval({ id: beeId, score, verdict, summary, forceOverride });
      const payload = buildCombinedPayload({ reviewedBee: res.bee.id, approved: res.approved });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to record review' }] };
    }
  },
);

server.registerTool(
  'app_set_queen_model',
  {
    title: 'App Set Queen Bee Orchestrator Model',
    description: 'App-only action selecting the persistent Queen Bee orchestrator provider (honors SAVE locks).',
    inputSchema: {
      provider: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider }) => {
    try {
      const st = setQueenProvider(provider);
      const payload = buildCombinedPayload({ queenProvider: st.queenProvider, queenModel: st.queenModel });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to set Queen Bee model' }] };
    }
  },
);

server.registerTool(
  'app_switch_project',
  {
    title: 'App Switch Active Project',
    description: 'App-only action switching the active HiveMind project workspace (quotas remain global).',
    inputSchema: {
      projectId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId }) => {
    try {
      const st = switchProject(projectId);
      const projPath = st.projects?.[projectId]?.path;
      if (projPath && fs.existsSync(projPath)) {
        try { selectProject(projPath); } catch { /* non-fatal */ }
      }
      const payload = buildCombinedPayload({ activeProjectId: projectId });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to switch project' }] };
    }
  },
);

server.registerTool(
  'app_add_project',
  {
    title: 'App Add Project Workspace',
    description: 'App-only action creating and switching to a new isolated project workspace in HiveMind.',
    inputSchema: {
      name: z.string(),
      path: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ name, path: projectPath }) => {
    try {
      const res = addProject({ name, path: projectPath });
      if (projectPath && fs.existsSync(projectPath)) {
        try { selectProject(projectPath); } catch { /* non-fatal */ }
      }
      const payload = buildCombinedPayload({ activeProjectId: res.project.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to add project' }] };
    }
  },
);

server.registerTool(
  'app_pick_project_folder',
  {
    title: 'App Pick Project Folder (OS Dialog or Manual Path)',
    description: 'App-only async native OS folder picker (or manual path validation) that loads/creates hive.md and activates the project.',
    inputSchema: {
      path: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: manualPath } = {}) => {
    try {
      let chosenPath = manualPath && manualPath.trim() ? manualPath.trim() : null;
      if (!chosenPath) {
        const picked = await pickProjectFolderOS();
        if (picked.cancelled) {
          const payload = buildCombinedPayload({ ok: true, cancelled: true });
          return { content: [{ type: 'text', text: 'Folder selection cancelled.' }], structuredContent: payload };
        }
        if (!picked.ok || !picked.path) {
          const payload = buildCombinedPayload({
            ok: false,
            needsManualPath: Boolean(picked.needsManualPath),
            message: picked.message || 'Enter a folder path manually.',
          });
          return { content: [{ type: 'text', text: picked.message || 'Enter a folder path manually.' }], structuredContent: payload };
        }
        chosenPath = picked.path;
      }
      selectProject(chosenPath);
      try { registerWorkspaceProject(chosenPath, { activate: true }); } catch { /* non-fatal */ }
      const payload = buildCombinedPayload({ ok: true, cancelled: false });
      return {
        content: [{ type: 'text', text: `Selected project: ${payload.projects.active?.name || chosenPath}` }],
        structuredContent: payload,
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to pick project folder' }] };
    }
  },
);

server.registerTool(
  'app_select_project',
  {
    title: 'App Select Project Folder',
    description: 'App-only action switching the active HiveMind project folder by disk path and loading its hive.md / plan wave.',
    inputSchema: {
      path: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: folderPath }) => {
    try {
      selectProject(folderPath);
      try { registerWorkspaceProject(folderPath, { activate: true }); } catch { /* non-fatal */ }
      const payload = buildCombinedPayload({ ok: true });
      return {
        content: [{ type: 'text', text: `Switched to project: ${payload.projects.active?.name || folderPath}` }],
        structuredContent: payload,
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to select project' }] };
    }
  },
);

server.registerTool(
  'app_trust_project_commands',
  {
    title: 'App Trust Project Custom Commands',
    description: 'App-only action approving or revoking SHA-256 trust for custom commands in a project folder hive.md.',
    inputSchema: {
      path: z.string().min(1),
      trusted: z.boolean(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: folderPath, trusted }) => {
    try {
      setProjectTrusted(folderPath, trusted);
      const payload = buildCombinedPayload({ ok: true });
      return {
        content: [{ type: 'text', text: `Project custom commands ${trusted ? 'trusted' : 'untrusted'}.` }],
        structuredContent: payload,
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to update command trust' }] };
    }
  },
);

server.registerTool(
  'app_save_benchmarks',
  {
    title: 'App Save Benchmarks to hive.md',
    description: 'App-only action updating Benchmarks (and optional Plan File) inside hive.md without touching planned.md, mirroring into active swarm project.',
    inputSchema: {
      path: z.string().optional(),
      benchmarks: z.union([z.array(z.string()), z.string()]),
      planFile: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: folderPath, benchmarks, planFile }) => {
    try {
      const updatedProjects = saveBenchmarks(folderPath, benchmarks, planFile);
      const mirrorStr = Array.isArray(updatedProjects.active?.benchmarks)
        ? updatedProjects.active.benchmarks.join('\n')
        : '';
      try { setProjectBenchmarks(undefined, mirrorStr); } catch { /* non-fatal */ }
      const payload = buildCombinedPayload({ ok: true, benchmarksUpdated: true });
      return { content: [{ type: 'text', text: 'Project benchmarks saved to hive.md.' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to save benchmarks' }] };
    }
  },
);

server.registerTool(
  'app_set_project_benchmarks',
  {
    title: 'App Set Project Quality Benchmarks',
    description: 'App-only action updating custom quality benchmarks for the active project workspace (also mirrors into hive.md when a valid disk path exists).',
    inputSchema: {
      projectId: z.string().optional(),
      benchmarks: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId, benchmarks }) => {
    try {
      setProjectBenchmarks(projectId, benchmarks, { persistHive: true });
      const payload = buildCombinedPayload({ benchmarksUpdated: true });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to save benchmarks' }] };
    }
  },
);

server.registerTool(
  'app_update_workflow_settings',
  {
    title: 'App Update HiveMind Workflow Settings',
    description: 'App-only action updating active pipeline stages, model role assignments (including multi-model Review Council synced with High Council), max self-loop tries, and target quality score.',
    inputSchema: {
      projectId: z.string().min(1).optional(),
      maxSelfLoopTries: z.number().min(1).max(50).optional(),
      maxEscalationTries: z.number().min(1).max(50).optional(),
      quickDecision: z.object({
        enabled: z.boolean().optional(),
        claudeSeat: z.string().optional(),
        codexSeat: z.string().optional(),
        geminiSeat: z.string().optional(),
      }).strict().optional(),
      queenFallback: z.enum(['orchestrate_only', 'take_over']).optional(),
      maxQueenTries: z.number().min(1).max(3).optional(),
      targetQualityScore: z.number().min(7).max(10).optional(),
      secondReviewPolicy: z.enum(['mandatory', 'optional', 'off']).optional(),
      scout: z.object({
        model: z.string().min(2).max(80).optional(),
        verbatimCitations: z.boolean().optional(),
        summaryCache: z.boolean().optional(),
      }).strict().optional(),
      stages: z.object({
        builder: z.string().optional(), escalator: z.string().optional(),
        reviewCouncil: z.array(z.string()).optional(), approver: z.string().optional(),
        fastBuilder: z.boolean().optional(),
        escalation: z.boolean().optional(),
        secondReviewer: z.boolean().optional(),
        finalReviewer: z.boolean().optional(),
        queenSignoff: z.boolean().optional(),
      }).optional(),
      roles: z.object({
        worker: z.string().optional(),
        escalation: z.string().optional(),
        secondReviewer: z.string().optional(),
        councilReviewers: z.array(z.string()).optional(),
        finalReviewer: z.string().optional(),
        queen: z.string().optional(),
      }).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (patch) => {
    try {
      const nextState = updateWorkflowSettings(patch);
      if (patch.quickDecision) patchRolesConfig({ quickDecision: patch.quickDecision }, { projectId: patch.projectId });
      if (!patch.projectId && (Array.isArray(patch.stages?.reviewCouncil) || Array.isArray(patch.roles?.councilReviewers) || typeof patch.roles?.secondReviewer === 'string')) {
        const ids = nextState.workflow?.stages?.reviewCouncil || [];
        if (ids.length > 0) {
          const slugs = ids.map((id) => providerIdToCouncilSlug(nextState.providers?.[id], id));
          try {
            patchRolesConfig({ highCouncil: councilRolesFromMembers(slugs) });
          } catch { /* non-fatal mirror to roles_config.json */ }
        }
      }
      const payload = buildCombinedPayload({ workflowUpdated: true });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to update workflow settings' }] };
    }
  },
);

server.registerTool(
  'app_quick_dispatch',
  {
    title: 'App Quick Dispatch',
    description: 'App-only action saving a task to dispatch_queue.json in send or queue mode. Coordinators use hive_cli.mjs dispatch-list, dispatch-claim, and dispatch-done.',
    inputSchema: {
      prompt: z.string().min(1).max(8000),
      model: z.string().max(80).optional(),
      effort: z.enum(['low', 'med', 'high', 'extra']).optional(),
      mode: z.enum(['queue', 'send']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ prompt, model, effort, mode }) => {
    try {
      const item = enqueueDispatch({ prompt, model, effort: effort || 'med', mode, projectId: readSwarmState().activeProjectId || null });
      const payload = buildCombinedPayload({ ok: true, dispatched: { id: item.id, mode: item.mode, status: item.status } });
      return { content: [{ type: 'text', text: `Dispatch ${item.id} queued in ${item.mode} mode (${item.model}, ${item.effort}).` }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to dispatch' }] };
    }
  },
);

server.registerTool(
  'app_set_ui_prefs',
  {
    title: 'App Set UI Preferences',
    description: 'App-only action persisting UI layout, Settings section order, and visual preferences to ui_prefs.json.',
    inputSchema: {
      patch: z.record(z.string(), z.unknown()),
    },
    _meta: APP_ONLY_META,
  },
  async ({ patch }) => {
    try {
      patchUiPrefs(patch);
      const payload = buildCombinedPayload({ ok: true });
      return { content: [{ type: 'text', text: 'UI preferences saved.' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to save UI preferences' }] };
    }
  },
);

server.registerTool(
  'app_apply_ui_profile',
  {
    title: 'App Apply UI Profile (Gen 1 / Gen 2)',
    description: 'App-only action switching cleanly between Gen 2 Command Center and Gen 1 Compact layout while preserving all visual/arcade features.',
    inputSchema: {
      profile: z.enum(['gen1', 'gen2']),
    },
    _meta: APP_ONLY_META,
  },
  async ({ profile }) => {
    try {
      applyUiProfile(profile);
      const payload = buildCombinedPayload({ ok: true, appliedProfile: profile });
      return { content: [{ type: 'text', text: `Applied ${profile.toUpperCase()} layout profile.` }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to apply UI profile' }] };
    }
  },
);

server.registerTool(
  'app_set_roles_config',
  {
    title: 'App Set Roles & Council Config',
    description: 'App-only action persisting project workflow mode and Swarm configuration, role assignments, quota guardrails, and pipeline toggles to roles_config.json.',
    inputSchema: {
      patch: z.record(z.string(), z.unknown()),
      projectId: z.string().min(1).optional(),
      resetSwarmRoles: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ patch, projectId, resetSwarmRoles }) => {
    try {
      if (projectId && !Object.hasOwn(readSwarmState().projects || {}, projectId)) {
        throw new Error("Project no longer exists");
      }
      const nextRoles = patchRolesConfig(patch, {
        projectId, resetSwarmRoles, capabilities: projectId ? probeCliCapabilities() : undefined,
      });
      if (!projectId && patch?.pipeline && typeof patch.pipeline === 'object') {
        // roles_config.pipeline is a mirror: fold edits back into the canonical workflow, then re-mirror (no drift).
        const p = patch.pipeline;
        const wfPatch = {};
        if (p.maxSelfLoopTries !== undefined) wfPatch.maxSelfLoopTries = p.maxSelfLoopTries;
        if (p.maxEscalationTries !== undefined) wfPatch.maxEscalationTries = p.maxEscalationTries;
        if (p.targetQualityScore !== undefined) wfPatch.targetQualityScore = p.targetQualityScore;
        const stages = {};
        if (typeof p.fastBuilder === 'boolean') stages.fastBuilder = p.fastBuilder;
        if (typeof p.autoEscalation === 'boolean') stages.escalation = p.autoEscalation;
        if (typeof p.secondOpinion === 'boolean') stages.secondReviewer = p.secondOpinion;
        if (typeof p.queenSignOff === 'boolean') stages.queenSignoff = p.queenSignOff;
        if (Object.keys(stages).length) wfPatch.stages = stages;
        const scout = {};
        if (p.scoutModel !== undefined) scout.model = p.scoutModel;
        if (typeof p.scoutCitations === 'boolean') scout.verbatimCitations = p.scoutCitations;
        if (typeof p.scoutCache === 'boolean') scout.summaryCache = p.scoutCache;
        if (Object.keys(scout).length) wfPatch.scout = scout;
        if (Object.keys(wfPatch).length) updateWorkflowSettings(wfPatch);
        syncPipelineConfigs();
      }
      if (patch?.highCouncil && typeof patch.highCouncil === 'object') {
        try {
          const curState = readUsageState();
          const rawSlugs = Array.isArray(nextRoles.highCouncil?.members) && nextRoles.highCouncil.members.length > 0
            ? nextRoles.highCouncil.members
            : [nextRoles.highCouncil?.lead, nextRoles.highCouncil?.pushbackA, nextRoles.highCouncil?.pushbackB];
          const mapped = [];
          const seen = new Set();
          for (const s of rawSlugs) {
            const pid = councilSlugToProviderId(s, curState.providers || {});
            if (pid && !seen.has(pid) && curState.providers?.[pid]?.priority !== 'SAVE') {
              seen.add(pid);
              mapped.push(pid);
            }
          }
          if (mapped.length > 0) {
            updateWorkflowSettings({ roles: { councilReviewers: mapped } });
          }
        } catch { /* non-fatal mirror to usage_state.json */ }
      }
      const payload = buildCombinedPayload({ ok: true });
      return { content: [{ type: 'text', text: 'Roles configuration saved.' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to save roles config' }] };
    }
  },
);

server.registerTool(
  'app_ping_clis',
  {
    title: 'App Ping Claude & Codex CLIs',
    description: 'App-only minimal probe to Claude & Codex CLIs to refresh live rate limits (enforces 3-minute cooldown).',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    try {
      const probe = await runCliProbe();
      const payload = buildCombinedPayload({ cliProbeOutcome: probe }, { forcePlatform: true });
      payload.cliProbe = probe.status || getCliProbeStatus();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'CLI probe failed' }] };
    }
  },
);

server.registerTool(
  'app_open_google_login',
  {
    title: 'App Open Google Antigravity Login',
    description: 'App-only one-time browser sign-in window for HiveMind isolated headless profile (antigravity.google.com).',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const res = openHeadlessLogin();
    if (!res.ok) {
      return { isError: true, content: [{ type: 'text', text: res.error || 'Could not launch login browser' }] };
    }
    return {
      content: [{ type: 'text', text: res.message }],
      structuredContent: { ok: true, message: res.message },
    };
  },
);

server.registerTool(
  'app_verify_model_access',
  {
    title: 'App Verify Model Account Access',
    description: 'App-only pre-add entitlement check verifying whether a CLI/vendor model is accessible on the current account.',
    inputSchema: {
      name: z.string(),
      modelId: z.string().optional(),
      vendor: z.string().optional(),
      cliDriver: z.string().optional(),
      endpointUrl: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const res = verifyModelAccess(args);
    return { content: [{ type: 'text', text: res.reason }], structuredContent: res };
  },
);

server.registerTool(
  'app_add_provider',
  {
    title: 'App Add Custom or Catalog Model Provider',
    description: 'App-only action registering a new model provider cleanly in usage_state.json (customProviders).',
    inputSchema: {
      name: z.string(),
      modelId: z.string().optional(),
      vendor: z.string().optional(),
      cliDriver: z.string().optional(),
      quotaPool: z.string().optional(),
      effort: z.enum(['xhigh', 'high', 'medium', 'low']).optional(),
      endpointUrl: z.string().optional(),
      priority: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const access = verifyModelAccess(args);
      if (!access.accessible) {
        return { isError: true, content: [{ type: 'text', text: access.reason }] };
      }
      const res = addCustomProvider(args);
      const payload = buildCombinedPayload({ addedProvider: res.provider.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to add model provider' }] };
    }
  },
);

server.registerTool(
  'app_remove_provider',
  {
    title: 'App Remove Custom Model Provider',
    description: 'App-only action removing a user-added model provider (built-in core providers are protected).',
    inputSchema: {
      provider: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider }) => {
    try {
      const res = removeCustomProvider(provider);
      const ids = res.state?.workflow?.roles?.councilReviewers || [];
      if (ids.length > 0) {
        try {
          const slugs = ids.map((id) => providerIdToCouncilSlug(res.state.providers?.[id], id));
          patchRolesConfig({
            highCouncil: {
              lead: slugs[0],
              pushbackA: slugs[1] || slugs[0],
              pushbackB: slugs[2] || slugs[1] || slugs[0],
              members: slugs,
            },
          });
        } catch { /* non-fatal mirror */ }
      }
      const payload = buildCombinedPayload({ removedProvider: res.removedId });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to remove model provider' }] };
    }
  },
);

server.registerTool(
  'app_set_provider_hidden',
  {
    title: 'App Show or Hide Model in Active Roster',
    description: 'App-only toggle controlling whether a model appears in the active roster & Overview right rail.',
    inputSchema: {
      provider: z.string(),
      hidden: z.boolean(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider, hidden }) => {
    try {
      setProviderHidden(provider, hidden);
      const payload = buildCombinedPayload({ provider, hidden });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to update model visibility' }] };
    }
  },
);

const LOCAL_PRESET_NAMES = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  llamacpp: 'llama.cpp',
  vllm: 'vLLM',
};

function isAllowedLocalhostHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

function formatLocalModelDisplayName(modelId) {
  return String(modelId || '')
    .trim()
    .replace(/:latest$/i, '')
    .replace(/[-_/:]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

server.registerTool(
  'app_probe_local_endpoint',
  {
    title: 'App Scan Local Model Endpoint',
    description: 'App-only safe localhost/127.0.0.1 probe (Ollama, LM Studio, llama.cpp, vLLM) returning downloaded local models for 1-click add.',
    inputSchema: {
      endpointUrl: z.string(),
      preset: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ endpointUrl, preset = 'ollama' }) => {
    const rawUrl = String(endpointUrl || '').trim();
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { isError: true, content: [{ type: 'text', text: 'Invalid endpoint URL. Example: http://127.0.0.1:11434/v1' }] };
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !isAllowedLocalhostHost(parsed.hostname)) {
      return { isError: true, content: [{ type: 'text', text: 'Only localhost / 127.0.0.1 endpoints can be scanned for local models.' }] };
    }

    const base = rawUrl.replace(/\/+$/, '');
    const presetKey = String(preset || 'ollama').toLowerCase();
    const presetLabel = LOCAL_PRESET_NAMES[presetKey] || 'Local server';
    const portLabel = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

    const probeUrls = [`${base}/models`];
    if (presetKey === 'ollama' || parsed.port === '11434') {
      probeUrls.push(`${parsed.origin}/api/tags`);
    }

    const state = readUsageState();
    const existingIds = new Set(Object.values(state.providers).map((p) => String(p.modelId || p.id).toLowerCase()));
    const existingNames = new Set(Object.values(state.providers).map((p) => p.name.toLowerCase()));

    const found = new Map();
    let reachable = false;

    for (const url of probeUrls) {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) continue;
        reachable = true;
        const json = await res.json();
        const items = Array.isArray(json?.data)
          ? json.data
          : (Array.isArray(json?.models) ? json.models : (Array.isArray(json) ? json : []));
        for (const item of items) {
          const mid = typeof item === 'string' ? item : String(item?.id || item?.name || item?.model || '').trim();
          if (!mid) continue;
          const key = mid.toLowerCase();
          if (found.has(key)) continue;
          const display = formatLocalModelDisplayName(mid);
          const detailParts = [];
          if (item?.details?.parameter_size) detailParts.push(item.details.parameter_size);
          if (item?.details?.quantization_level) detailParts.push(item.details.quantization_level);
          found.set(key, {
            modelId: mid,
            name: display,
            detail: detailParts.join(' · '),
            alreadyAdded: existingIds.has(key) || existingNames.has(display.toLowerCase()),
          });
        }
        if (found.size > 0) break;
      } catch {
        // try next fallback URL
      }
    }

    const models = [...found.values()].slice(0, 40);
    const message = !reachable
      ? `${presetLabel} isn't running on port ${portLabel} yet — start ${presetLabel} and click Scan again.`
      : (models.length > 0
          ? `Found ${models.length} local ${models.length === 1 ? 'model' : 'models'} on ${presetLabel} (port ${portLabel}).`
          : `${presetLabel} is running on port ${portLabel}, but no downloaded models were returned yet.`);

    return {
      content: [{ type: 'text', text: message }],
      structuredContent: {
        reachable,
        endpointUrl: base,
        preset: presetKey,
        presetLabel,
        port: portLabel,
        models,
        message,
      },
    };
  },
);

server.registerTool(
  'app_discover_models',
  {
    title: 'App Discover Installed CLI Models',
    description: 'App-only read-only scan of local CLI configs (~/.codex, ~/.claude, ~/.gemini) to surface newly installed models.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    try {
      const discovered = discoverCliModels();
      const payload = buildCombinedPayload({ discoveredModels: discovered });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Model discovery failed' }] };
    }
  },
);

async function readBeeReports(bee) {
  if (!bee.log) return [];
  const reports = [];
  let report = { attempt: null, escalated: false, text: '' };
  const save = () => {
    if (report.text || report.attempt !== null) reports.push(report);
  };
  try {
    const stat = await fs.promises.stat(bee.log);
    if (!stat.isFile() || stat.size === 0) return reports;
    const start = Math.max(0, stat.size - 16 * 1024 * 1024);
    if (!start && bee.builderAttempts === 1) report.attempt = 1;
    const input = fs.createReadStream(bee.log, { start, end: stat.size - 1, encoding: 'utf8' });
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.startsWith('{')) continue;
        let entry;
        try { entry = JSON.parse(line); } catch { continue; }
        if (entry.type === 'hivemind.pass' && Number.isInteger(entry.attempt)) {
          if (!reports.length && !start && report.attempt === null) report.attempt = 1;
          save();
          report = { attempt: entry.attempt, escalated: entry.escalated === true, text: '' };
        } else if (entry.type === 'result' && typeof entry.result === 'string') {
          report.text = entry.result;
        } else if (entry.type === 'item.completed' && entry.item?.type === 'agent_message' && typeof entry.item.text === 'string') {
          report.text = entry.item.text;
        }
      }
      save();
    } finally {
      lines.close();
      input.destroy();
    }
  } catch { /* logs can rotate or disappear while being inspected */ }
  return reports;
}

const PROOF_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const PROOF_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

function mimeForImageExt(ext) {
  const e = ext.toLowerCase();
  if (e === '.png') return 'image/png';
  if (e === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function resolveExistingProofPath(rawCandidate, baseDirs) {
  let clean = String(rawCandidate || '').trim().replace(/^['"`(]+|['"`),.;:]+$/g, '');
  if (!clean) return null;
  if (/^file:\/\//i.test(clean)) {
    try {
      clean = decodeURIComponent(clean.replace(/^file:\/\/\/?/i, ''));
      if (/^[a-z]:\//i.test(clean)) clean = clean.replace(/\//g, '\\');
    } catch { /* keep as-is */ }
  }
  const ext = path.extname(clean).toLowerCase();
  if (!PROOF_IMAGE_EXTS.has(ext)) return null;

  const tryPaths = [];
  if (path.isAbsolute(clean)) {
    tryPaths.push(clean);
  } else {
    for (const dir of baseDirs) {
      if (dir) tryPaths.push(path.join(dir, clean));
    }
  }
  const baseName = path.basename(clean);
  if (baseName) {
    for (const dir of baseDirs) {
      if (!dir) continue;
      tryPaths.push(path.join(dir, 'TestArtifacts', baseName));
      tryPaths.push(path.join(dir, 'Screenshots', baseName));
      try {
        const buildsDir = path.join(dir, 'Builds');
        if (fs.existsSync(buildsDir)) {
          for (const ent of fs.readdirSync(buildsDir, { withFileTypes: true })) {
            if (ent.isDirectory() && /screenshot/i.test(ent.name)) {
              tryPaths.push(path.join(buildsDir, ent.name, baseName));
            }
          }
        }
      } catch { /* ignore */ }
    }
  }
  for (const p of tryPaths) {
    try {
      const st = fs.statSync(p);
      if (st.isFile() && st.size > 0 && st.size <= PROOF_IMAGE_MAX_BYTES) {
        return path.resolve(p);
      }
    } catch { /* try next */ }
  }
  return null;
}

function extractBeeProofImages(bee, log, reports, state) {
  const activeProj = state?.projects?.[state?.activeProjectId];
  const baseDirs = [
    activeProj?.path,
    process.env.HIVEMIND_WORKSPACE_DIR,
    process.cwd(),
    bee.log ? path.dirname(bee.log) : null,
  ].filter(Boolean);

  const found = new Map();
  const addIfValid = (candidate) => {
    if (found.size >= 12) return;
    const resolved = resolveExistingProofPath(candidate, baseDirs);
    if (!resolved) return;
    const key = resolved.toLowerCase();
    if (!found.has(key)) {
      found.set(key, { path: resolved, name: path.basename(resolved) });
    }
  };

  for (const p of (bee.proofImages || [])) addIfValid(p);

  const texts = [
    bee.summary || '',
    ...(reports || []).map((r) => r.text || ''),
    ...(log?.lines || []),
  ];
  const patterns = [
    /file:\/\/\/?[^\s"'`<>()\[\]]+?\.(?:png|jpe?g|webp)\b/gi,
    /["'`]((?:[a-zA-Z]:[\\/]|\/)[^"'`<>\r\n]+?\.(?:png|jpe?g|webp))["'`]/gi,
    /\b(?:TestArtifacts|Builds|Screenshots|Logs)[\\/][^\s"'`<>|*?()\[\]]+?\.(?:png|jpe?g|webp)\b/gi,
    /(?:[a-zA-Z]:[\\/]|\/)?[^\s"'`<>|*?()\[\]]+?\.(?:png|jpe?g|webp)\b/gi,
  ];
  for (const txt of texts) {
    if (!txt) continue;
    for (const re of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(txt)) !== null) {
        addIfValid(m[1] || m[0]);
      }
    }
  }

  return [...found.values()];
}

server.registerTool(
  'app_read_bee_log',
  {
    title: 'App Read Bee Detailed Log',
    description: 'App-only detailed 80-line tail, pass reports, and resolved verification proof screenshots for a bee.',
    inputSchema: {
      beeId: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId }) => {
    const st = readSwarmState();
    let bee = st.bees.find((b) => b.id === beeId);
    if (!bee && st.projects) {
      for (const proj of Object.values(st.projects)) {
        const hit = (proj?.bees || []).find((b) => b.id === beeId);
        if (hit) { bee = hit; break; }
      }
    }
    if (!bee) {
      return { isError: true, content: [{ type: 'text', text: `Unknown bee: ${beeId}` }] };
    }
    const log = tailWorkerLog(bee.log, 80, 32768);
    const reports = await readBeeReports(bee);
    const proofImages = extractBeeProofImages(bee, log, reports, st);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { bee, log, reports, proofImages },
    };
  },
);

server.registerTool(
  'app_read_proof_image',
  {
    title: 'App Read Verification Proof Image',
    description: 'App-only safe image loader returning a base64 data URL for a real proof screenshot (.png/.jpg/.webp <= 8 MB).',
    inputSchema: {
      path: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: rawPath }) => {
    try {
      const clean = path.resolve(String(rawPath || '').trim());
      const ext = path.extname(clean).toLowerCase();
      if (!PROOF_IMAGE_EXTS.has(ext)) {
        return { isError: true, content: [{ type: 'text', text: `Unsupported image type: ${ext || 'none'}` }] };
      }
      const stat = await fs.promises.stat(clean);
      if (!stat.isFile()) {
        return { isError: true, content: [{ type: 'text', text: 'Path is not a file.' }] };
      }
      if (stat.size > PROOF_IMAGE_MAX_BYTES) {
        return { isError: true, content: [{ type: 'text', text: 'Proof image exceeds 8 MB limit.' }] };
      }
      const buf = await fs.promises.readFile(clean);
      const mimeType = mimeForImageExt(ext);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: {
          path: clean,
          name: path.basename(clean),
          mimeType,
          sizeBytes: stat.size,
          dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
        },
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Could not read proof image.' }] };
    }
  },
);

server.registerTool(
  'app_get_attempt_trail',
  {
    title: 'App Get Worker Attempt Trail',
    description: 'App-only structured pipeline stages, verdict, audit metadata, attempts, and completion summary for a worker.',
    inputSchema: {
      workerId: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async ({ workerId }) => {
    try {
      const trail = getAttemptTrail(workerId);
      return { content: [{ type: 'text', text: `Loaded attempt trail for ${workerId}.` }], structuredContent: trail };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to read attempt trail' }] };
    }
  },
);

const headlessTimer = setInterval(() => {
  if (process.env.HIVEMIND_TEST !== '1' && isHeadlessProfileReady()) {
    runHeadlessSync({ timed: true }).catch(() => {});
  }
}, 15 * 60_000);
headlessTimer.unref();

function cleanupOnExit() {
  clearInterval(headlessTimer);
  shutdownHeadlessSync();
}

process.stdin.on('end', cleanupOnExit);
process.once('SIGTERM', () => { cleanupOnExit(); process.exit(0); });
process.once('SIGINT', () => { cleanupOnExit(); process.exit(0); });

const transport = new StdioServerTransport();
await server.connect(transport);
