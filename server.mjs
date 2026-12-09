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
  discoverCliModels,
  readUsageState,
  removeCustomProvider,
  setProviderHidden,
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
  pruneStaleBees,
  readSwarmState,
  recordNeonReview,
  registerWorkspaceProject,
  requestBeeIterate,
  retryBee,
  setProjectBenchmarks,
  setSwarmProtocol,
  stopSingleBee,
  switchProject,
  tailWorkerLog,
} from './lib/swarm_core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://hivemind/panel.html';
const PANEL_HTML_PATH = process.env.HIVEMIND_PANEL_HTML || path.join(__dirname, 'app', 'dist', 'panel.html');

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'HiveMind' },
      { type: 'global', title: 'HiveMind' },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

function buildCombinedPayload(extra = null) {
  const usage = buildUsageSnapshot();
  const swarm = buildSwarmSnapshot();
  return extra ? { usage, swarm, ...extra } : { usage, swarm };
}

function summarizeCombined(payload) {
  const { usage, swarm } = payload;
  const lines = [
    `HiveMind | Protocol: ${swarm.protocol.toUpperCase()} | Pace: ${usage.pace.pacePct.toFixed(2)}% (${usage.pace.elapsedDays}d/7d, ${usage.pace.ratePctPerHour}%/h)`,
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
  return lines.join('\n');
}

const server = new McpServer({
  name: 'hivemind',
  version: '1.0.0',
});

server.registerResource(
  'hivemind-panel',
  APP_URI,
  {
    title: 'HiveMind Control Panel',
    description: 'HiveMind 3-pane dashboard: AI usage & routing, protocol controls, quality gate, and live worker board.',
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

// --- Model-visible tools ---

server.registerTool(
  'usage_panel',
  {
    title: 'HiveMind',
    description: 'Open or update the HiveMind control panel (Live AI Usage bars, provider Priority/Auto/Save locks, protocol switches, quality gate, auto-tracked workspaces, and Live Hive Bee Board).',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
    _meta: PANE_META,
  },
  async ({ workspaceDir } = {}) => {
    try {
      const targetDir = workspaceDir || process.env.ANTIGRAVITY_WORKSPACE || process.env.HIVEMIND_WORKSPACE_DIR || process.cwd();
      registerWorkspaceProject(targetDir, { activate: Boolean(workspaceDir) });
    } catch { /* non-fatal */ }
    const payload = buildCombinedPayload();
    return {
      content: [{ type: 'text', text: summarizeCombined(payload) }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'usage_status',
  {
    title: 'HiveMind Usage & Protocol Status',
    description: 'Return live Codex/Claude usage bars, linear weekly pace (0.5952%/h), BURN/NORMAL/SAVE policies, routed providers, and active Hive protocol.',
    inputSchema: {
      workspaceDir: z.string().optional(),
    },
  },
  async ({ workspaceDir } = {}) => {
    try {
      const targetDir = workspaceDir || process.env.ANTIGRAVITY_WORKSPACE || process.env.HIVEMIND_WORKSPACE_DIR || process.cwd();
      registerWorkspaceProject(targetDir, { activate: Boolean(workspaceDir) });
    } catch { /* non-fatal */ }
    const payload = buildCombinedPayload();
    return {
      content: [{ type: 'text', text: summarizeCombined(payload) }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'usage_reset_used',
  {
    title: 'Toggle Provider Free-Reset Flag',
    description: 'Update the free-reset used toggle for a provider (only when requested by the user).',
    inputSchema: {
      provider: z.enum(['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', 'fable', 'gclaude']),
      resetUsed: z.boolean(),
    },
  },
  async ({ provider, resetUsed }) => {
    setProviderResetUsed(provider, resetUsed);
    const payload = buildCombinedPayload();
    return {
      content: [{ type: 'text', text: `Set ${provider}.resetUsed=${resetUsed}.\n${summarizeCombined(payload)}` }],
      structuredContent: payload,
    };
  },
);

// --- App-only tools (invisible to model, callable only by the bundled MCP App UI) ---

server.registerTool(
  'usage_swarm_snapshot',
  {
    title: 'Poll HiveMind Live Snapshot',
    description: 'App-only 3s polling snapshot returning both live AI usage bars and Live Hive Bee Board state.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const payload = buildCombinedPayload();
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'app_set_priority',
  {
    title: 'App Set Provider Priority',
    description: 'App-only user switch between BURN, NORMAL, and SAVE.',
    inputSchema: {
      provider: z.string(),
      priority: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ provider, priority }) => {
    const raw = String(priority || '').toUpperCase();
    const up = raw === 'PRIMARY' ? 'BURN' : raw;
    if (!VALID_PRIORITIES.has(up)) {
      return { isError: true, content: [{ type: 'text', text: `Invalid priority: ${priority}` }] };
    }
    setProviderPriority(provider, up);
    const payload = buildCombinedPayload();
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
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
    description: 'App-only protocol switch (full_tilt, wind_down, end_now). END NOW immediately kills active worker PID trees and stops working/queued bees.',
    inputSchema: {
      protocol: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ protocol }) => {
    const p = String(protocol || '').toLowerCase();
    if (!VALID_PROTOCOLS.has(p)) {
      return { isError: true, content: [{ type: 'text', text: `Invalid protocol: ${protocol}` }] };
    }
    const result = setSwarmProtocol(p);
    const payload = buildCombinedPayload({
      protocolAction: {
        protocol: result.protocol,
        killedPids: result.killedPids,
        stoppedIds: result.stoppedIds,
      },
    });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
  },
);

server.registerTool(
  'app_clear_fails',
  {
    title: 'App Clear Failed Bees',
    description: 'App-only action dismissing failed bees cleanly into FINISHED.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const res = clearFailedBees();
    const payload = buildCombinedPayload({ clearedFails: res.cleared });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
  },
);

server.registerTool(
  'app_iterate_bee',
  {
    title: 'App Iterate Worker (+3 Rounds)',
    description: 'Executive override requesting an additional autonomous polish pass on a worker.',
    inputSchema: {
      beeId: z.string(),
      extraRounds: z.number().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId, extraRounds }) => {
    const res = requestBeeIterate(beeId, extraRounds || 3);
    const payload = buildCombinedPayload({ iteratedBee: res.bee.id });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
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
      const payload = buildCombinedPayload({ stoppedBee: res.bee.id, killed: res.killed });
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

server.registerTool(
  'app_neon_review',
  {
    title: 'App Record Neon Review',
    description: 'App-only action recording Neon final score and approve/rework verdict on a worker.',
    inputSchema: {
      beeId: z.string(),
      score: z.number().min(0).max(10),
      verdict: z.enum(['approve', 'rework']).optional(),
      summary: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ beeId, score, verdict, summary }) => {
    try {
      const res = recordNeonReview({ id: beeId, score, verdict, summary });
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
      switchProject(projectId);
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
      const payload = buildCombinedPayload({ activeProjectId: res.project.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to add project' }] };
    }
  },
);

server.registerTool(
  'app_update_workflow_settings',
  {
    title: 'App Update HiveMind Workflow Settings',
    description: 'App-only action updating active pipeline stages, model role assignments, max self-loop tries, and target quality score.',
    inputSchema: {
      maxSelfLoopTries: z.number().min(1).max(5).optional(),
      maxEscalationTries: z.number().min(1).max(5).optional(),
      queenFallback: z.enum(['orchestrate_only', 'take_over']).optional(),
      maxQueenTries: z.number().min(1).max(3).optional(),
      targetQualityScore: z.number().min(7).max(10).optional(),
      secondReviewPolicy: z.enum(['mandatory', 'optional', 'off']).optional(),
      stages: z.object({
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
        finalReviewer: z.string().optional(),
        queen: z.string().optional(),
      }).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (patch) => {
    try {
      updateWorkflowSettings(patch);
      const payload = buildCombinedPayload({ workflowUpdated: true });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to update workflow settings' }] };
    }
  },
);

server.registerTool(
  'app_set_project_benchmarks',
  {
    title: 'App Set Project Quality Benchmarks',
    description: 'App-only action updating custom quality benchmarks for the active project workspace.',
    inputSchema: {
      projectId: z.string().optional(),
      benchmarks: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ projectId, benchmarks }) => {
    try {
      setProjectBenchmarks(projectId, benchmarks);
      const payload = buildCombinedPayload({ benchmarksUpdated: true });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Failed to save benchmarks' }] };
    }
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

// Run reports and pass markers are separate JSONL events. The activity tail
// deliberately clips them for the board, so only scan them for the selected bee.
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
    if (!start && bee.solAttempts === 1) report.attempt = 1;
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

const transport = new StdioServerTransport();
await server.connect(transport);
