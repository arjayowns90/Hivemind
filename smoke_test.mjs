import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hivemind-smoke-'));

const usageStatePath = path.join(tmpRoot, 'usage_state.json');
const claudeLimitsPath = path.join(tmpRoot, 'claude_rate_limits.json');
const swarmStatePath = path.join(tmpRoot, 'cli_swarm_state.json');
const codexSessDir = path.join(tmpRoot, 'codex_sessions');
const fakeCodexHome = path.join(tmpRoot, 'custom-codex-home');
const fakeClaudeJsonPath = path.join(tmpRoot, '.claude.json');
fs.mkdirSync(codexSessDir, { recursive: true });
fs.mkdirSync(fakeCodexHome, { recursive: true });
fs.writeFileSync(path.join(fakeCodexHome, 'models_cache.json'), JSON.stringify({
  models: [
    { slug: 'gpt-6.1-terra', display_name: 'GPT-6.1-Terra' },
    { slug: 'gpt-4o-mini', display_name: 'GPT-4o Mini' },
  ],
}), 'utf8');
fs.writeFileSync(fakeClaudeJsonPath, JSON.stringify({
  model: 'claude-sonnet-5-5',
  cachedStatsigGates: {
    tengu_claude_mythos_5_1: true,
    'claude-mythos-5-1': false,
    'claude-fable-5-2': false,
  },
  cachedDynamicConfigs: {
    preview_model: 'claude-mythos-5-1',
  },
}), 'utf8');

// 1. Seed a realistic Codex rollout JSONL (weekly 24%, expired 5h resets_at -> must auto-clear to 0%!)
const pastEpoch = Math.floor(Date.now() / 1000) - 300;
const futureWeekEpoch = Math.floor(Date.now() / 1000) + 4 * 86400;
fs.writeFileSync(
  path.join(codexSessDir, 'rollout-2026-12-02-smoke.jsonl'),
  `${JSON.stringify({
    timestamp: new Date().toISOString(),
    type: 'event_msg',
    payload: {
      type: 'token_count',
      rate_limits: {
        plan_type: 'pro',
        primary: { used_percent: 24.0, window_minutes: 10080, resets_at: futureWeekEpoch },
        secondary: { used_percent: 87.0, window_minutes: 300, resets_at: pastEpoch },
      },
    },
  })}\n`,
  'utf8',
);

const sharedEnv = {
  ...process.env,
  HIVEMIND_USAGE_STATE_PATH: usageStatePath,
  HIVEMIND_CLAUDE_LIMITS_PATH: claudeLimitsPath,
  HIVEMIND_SWARM_STATE_PATH: swarmStatePath,
  HIVEMIND_CODEX_SESSIONS_DIR: codexSessDir,
  HIVEMIND_CLAUDE_JSON_PATH: fakeClaudeJsonPath,
  CODEX_HOME: fakeCodexHome,
};

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

try {
  // 2. Test claude_stream_tap.mjs parsing stream-json rate_limit_event lines
  const tapLogPath = path.join(tmpRoot, 'worker-opus.jsonl');
  const tapInput = [
    JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'seven_day', utilization: 0.42, resetsAt: futureWeekEpoch, status: 'allowed' } }),
    JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.15, resetsAt: futureWeekEpoch, status: 'allowed' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Implemented feature slice cleanly' }] } }),
  ].join('\n') + '\n';

  execFileSync(process.execPath, [path.join(__dirname, 'claude_stream_tap.mjs'), '--tee', tapLogPath], {
    input: tapInput,
    env: sharedEnv,
    encoding: 'utf8',
  });
  const claudeFile = JSON.parse(fs.readFileSync(claudeLimitsPath, 'utf8'));
  assert.equal(claudeFile.weeklyPct, 42, 'Claude stream tap must record weeklyPct=42');
  assert.equal(claudeFile.fiveHourPct, 15, 'Claude stream tap must record fiveHourPct=15');
  console.log('[PASS] claude_stream_tap.mjs parsed stream-json rate_limit_event lines');

  // 3. Connect stdio MCP client to server.mjs
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, 'server.mjs')],
    env: sharedEnv,
  });
  const client = new Client({ name: 'hivemind-smoke-client', version: '1.0.0' }, {});
  await client.connect(transport);

  // 3a. Verify tools & resource
  const toolList = await client.listTools();
  const toolNames = toolList.tools.map((t) => t.name);
  for (const expected of [
    'usage_panel',
    'usage_status',
    'usage_reset_used',
    'usage_swarm_snapshot',
    'app_set_priority',
    'app_toggle_reset',
    'app_set_swarm_protocol',
    'app_clear_fails',
    'app_neon_review',
    'app_set_queen_model',
    'app_switch_project',
    'app_add_project',
    'app_update_workflow_settings',
    'app_set_project_benchmarks',
    'app_retry_bee',
    'app_stop_bee',
    'app_read_bee_log',
    'app_verify_model_access',
    'app_add_provider',
    'app_remove_provider',
    'app_set_provider_hidden',
    'app_discover_models',
    'app_probe_local_endpoint',
    'app_read_proof_image',
  ]) {
    assert.ok(toolNames.includes(expected), `Missing MCP tool: ${expected}`);
  }
  const usagePanelTool = toolList.tools.find((t) => t.name === 'usage_panel');
  assert.ok(usagePanelTool, 'usage_panel tool must exist');
  assert.equal(usagePanelTool.title, 'HiveMind');
  console.log(`[PASS] All ${toolNames.length} MCP tools registered (usage_panel title="${usagePanelTool.title}")`);

  const resList = await client.listResources();
  assert.ok(resList.resources.some((r) => r.uri === 'ui://hivemind/panel.html'), 'Missing ui://hivemind/panel.html');
  const htmlRes = await client.readResource({ uri: 'ui://hivemind/panel.html' });
  const htmlText = htmlRes.contents[0]?.text || '';
  assert.equal(htmlRes.contents[0]?.mimeType, 'text/html;profile=mcp-app');
  assert.ok(htmlText.length > 5000 && htmlText.includes('HiveMind'), 'Bundled HTML resource must be non-empty');
  assert.ok(htmlText.includes('[data-theme="dark"]') && htmlText.includes('[data-theme="light"]'), 'Bundled HTML must ship both Light and Dark themes');
  assert.ok(htmlText.includes('hivemind_theme_mode') && htmlText.includes('prefers-color-scheme'), 'Bundled HTML must support system-default theme persistence');
  assert.ok(htmlText.includes('Priority') && htmlText.includes('Auto') && htmlText.includes('Save'), 'Bundled HTML must use Priority / Auto / Save labels');
  assert.ok(htmlText.includes('hm-theme-icons') && htmlText.includes('hm-projects-section') && htmlText.includes('hm-proj-row') && htmlText.includes('hm-brand-status-dot') && htmlText.includes('hm-queen-popover'), 'Bundled HTML must include topbar theme icons, Antigravity-style Projects sidebar list, dynamic brand status dot, and Queen Bee popover');
  assert.ok(htmlText.includes('No active workers right now') && htmlText.includes('hm-stage-viewport'), 'Bundled HTML must use clean SaaS empty-workers copy and dedicated #hm-stage-viewport transition container');
  assert.ok(!htmlText.includes('hm-project-trigger') && !htmlText.includes('Add Project') && !htmlText.includes('hive_cli.mjs upsert'), 'Bundled HTML must NOT include removed manual workspace dropdown, Add Project UI, or dev CLI banner');
  assert.ok(!htmlText.includes('hm-kbd-btn') && !htmlText.includes('⌘K') && !htmlText.includes('Polled '), 'Bundled HTML must NOT include removed ⌘K pill or bottom debug poll footer');
  assert.ok(htmlText.includes('hm-dd-trigger') && htmlText.includes('hm-dd-menu') && htmlText.includes('hm-info-tip') && htmlText.includes('hm-add-panel') && htmlText.includes('hm-proof-grid') && htmlText.includes('hm-lightbox-backdrop'), 'Bundled HTML must include bespoke glass dropdown popovers, info tooltips, add-model panel, and proof gallery/lightbox');
  assert.ok(!htmlText.includes('<select'), 'Bundled HTML must have ZERO native <select> elements');
  assert.ok(htmlText.includes('Pipeline Workflow') && htmlText.includes('Iterator') && htmlText.includes('Auto-Escalator') && htmlText.includes('What are we scoring against?') && htmlText.includes('Max Iterator Tries') && htmlText.includes('Max Auto-Escalator Tries') && htmlText.includes('Queen Bee Fallback') && htmlText.includes('Orchestrate Only') && htmlText.includes('Max Queen Tries'), 'Bundled HTML must include standardized v3.2 Settings terminology & Queen Bee Fallback');
  assert.ok(htmlText.includes('Reset tracked') && htmlText.includes('Local tracker only') && !htmlText.includes('>Free Reset '), 'Bundled HTML must use zero-anxiety Reset tracked pill with inline confirmation');
  assert.ok(htmlText.includes('Show available models') && htmlText.includes('Available Models') && htmlText.includes('Claude Sonnet 5.5') && htmlText.includes('GPT-6.1-Terra') && htmlText.includes('Gemini 4 Hydrogen') && htmlText.includes('What are you connecting?') && htmlText.includes('Scan Local Models') && htmlText.includes('http://127.0.0.1:11434/v1'), 'Bundled HTML must include live 2026 flagship catalog, 1-click local presets, and Scan Local Models');
  assert.ok(!htmlText.includes('GPT-5.3') && !htmlText.includes('GPT-5.4') && !htmlText.includes('Sonnet 4.6') && !htmlText.includes('Haiku 4.5') && !htmlText.includes('Gemini 3') && !htmlText.includes('o3-pro'), 'Bundled HTML must NOT include obsolete/deprecated models');
  assert.ok(!htmlText.includes('Future Model') && !htmlText.includes('Quick-Add Catalog'), 'Bundled HTML must NOT include Future Model phrasing or redundant Quick-Add Catalog');
  assert.ok(!htmlText.includes('hm-mq-pace-track'), 'Bundled HTML must NOT render the removed 4th Week pace card');
  assert.ok(!htmlText.includes('Builder Tries') && !htmlText.includes('Max Escalation Tries'), 'Bundled HTML must have ZERO leftover Builder Tries / Max Escalation Tries labels');
  assert.ok(!htmlText.includes('Model Role Assignments'), 'Bundled HTML must NOT include removed duplicate Model Role Assignments card');
  assert.ok(htmlText.includes('hm-subtab-bar') && htmlText.includes('hm-goal-kpi-card') && htmlText.includes('Task Stream Table') && htmlText.includes('hm-board-feed') && htmlText.includes('hm-members-row') && htmlText.includes('hm-graph-svg') && htmlText.includes('hm-rail-toggle') && htmlText.includes('Manage models'), 'Bundled HTML must include v3.3 Project Command layout (sub-tabs, GOAL+KPI card, Task Stream Table, Board/Members/Graph, right-rail toggle)');
  assert.ok(!htmlText.includes('hm-rail-pace') && !htmlText.includes('hm-pace-bar-wrap'), 'Bundled HTML must NOT include removed Week pace clutter on the right sidebar');
  assert.ok(htmlText.includes('hm-bee-wing-l') && htmlText.includes('hm-bee-wing-r') && htmlText.includes('hmBeeFigure8') && htmlText.includes('hmBeeWingL'), 'Bundled HTML must include bespoke animated SVG honeybee icons with GPU wing-flutter & hover-bob keyframes');
  assert.ok(htmlText.includes('hm-scrim-diorama-canvas') && htmlText.includes('hm-scrim-hud') && htmlText.includes('hm-scrim-dd-trigger') && htmlText.includes('hm-scrim-dd-menu') && htmlText.includes('hm-scrim-wave-btn') && htmlText.includes('pixi-webgl2') && htmlText.includes('pixi3d-webgl2') && htmlText.includes('Topographic Swell') && htmlText.includes('hivemind_seasonal_mode') && htmlText.includes('hivemind_palette_theme') && htmlText.includes('Cyber Cyan') && htmlText.includes('Emerald Matrix') && htmlText.includes('Royal Amethyst') && htmlText.includes('Sakura Rose') && htmlText.includes('Warm Sandstone') && htmlText.includes('Seasonal Scrim') && htmlText.includes('Woodland Critters') && htmlText.includes('Floating 3D Queen Bee') && htmlText.includes('hm-queen-holo-card') && htmlText.includes('hm-qorb') && htmlText.includes('hm-qorb-2d') && htmlText.includes('hm-qorb-3d-canvas') && htmlText.includes('hm-hive-pixi-canvas') && htmlText.includes('hm-hive-speed-seg') && htmlText.includes('hm-hive-timeline-list') && htmlText.includes('hm-hive-back-btn') && htmlText.includes('hm-hive-reset-cam-btn') && htmlText.includes('All Goals') && htmlText.includes('hm-stage-wrap') && htmlText.includes('hm-stage-wave-canvas') && htmlText.includes('hm-rail-prio-badge') && htmlText.includes('hm-rail-wave-canvas') && htmlText.includes('Space Cadet Pinball') && htmlText.includes('Neon Brick Breaker') && htmlText.includes('Flappy Bee') && htmlText.includes('Neon Snake') && htmlText.includes('Galaga Swarm') && htmlText.includes('Neon Blocks') && htmlText.includes('hm-page-hidden'), 'Bundled HTML must include v3.7 100% Pure PixiJS WebGL2 Scrim, Roomy Dropdown, 7 Externally-Benchmarked Full-Area Games, 6 Color Themes, Logo-Matched @pixi/3d PBR Queen Bee, Expanding Multi-Ring PixiJS Hive Graph, Flush Architectural Dot-Wave Transitions, and Ultra-Clean Right Rail');
  assert.ok(!htmlText.includes('hm-season-layer'), 'Bundled HTML must NOT include removed top-bar snow layer');
  assert.ok(Buffer.byteLength(htmlText, 'utf8') <= 4500 * 1024, `Bundled panel.html must stay lean (<= 4.5 MiB), got ${Math.round(Buffer.byteLength(htmlText, 'utf8') / 1024)} KB`);
  assert.ok(htmlText.includes('Refresh live data (reopen pane after plugin UI updates)'), 'Bundled HTML must include clear Refresh tooltip copy');
  assert.ok(!htmlText.includes('Approve &amp; Ship') && !htmlText.includes('Bounce to Rework'), 'Bundled HTML must NOT include middleman Approve/Bounce buttons');
  assert.ok(!htmlText.includes('Demo App') && !htmlText.includes("your-user"), 'Bundled HTML must be project-agnostic with zero hardcoded workspace names');
  console.log(`[PASS] ui://hivemind/panel.html verified (${Math.round(htmlText.length / 1024)} KB, Light/Dark + System, v3.1 consolidated Settings, zero middleman/hardcoded strings)`);

  // 3b. Verify usage_panel + auto-cleared Codex 5h + live Claude weekly + switch-only providers
  const panelRes = await client.callTool({ name: 'usage_panel', arguments: {} });
  const providers = panelRes.structuredContent.usage.providers;
  assert.equal(providers.length, 7, 'Must expose all 7 provider rows');
  const codexP = providers.find((p) => p.id === 'codex');
  const codexSolP = providers.find((p) => p.id === 'codex_sol');
  const claudeP = providers.find((p) => p.id === 'claude');
  const geminiP = providers.find((p) => p.id === 'gemini');
  const carbonP = providers.find((p) => p.id === 'gemini_carbon');
  const fableP = providers.find((p) => p.id === 'fable');
  assert.equal(codexP.weeklyPct, 24);
  assert.equal(codexSolP.weeklyPct, 24);
  assert.equal(codexP.fiveHourPct, 0, 'Expired Codex 5h window must auto-clear to 0%');
  assert.equal(codexP.fiveHourCleared, true);
  assert.equal(claudeP.weeklyPct, 42);
  assert.equal(claudeP.fiveHourPct, 15);
  assert.equal(geminiP.switchOnly, true);
  assert.equal(carbonP.switchOnly, true);
  assert.equal(geminiP.priority, 'BURN');
  assert.equal(fableP.priority, 'SAVE');
  assert.equal(geminiP.weeklyPct, null, 'Switch-only provider must never invent fake bars');
  console.log('[PASS] Live Codex/Claude bars, 5h auto-clear, 7 providers, Neon Queen BURN & Fable SAVE defaults verified');

  // 3c. Verify priority toggles & SAVE lock in usage_budget.mjs router
  await client.callTool({ name: 'app_set_priority', arguments: { provider: 'claude', priority: 'SAVE' } });
  await client.callTool({ name: 'app_set_priority', arguments: { provider: 'gemini', priority: 'SAVE' } });
  await client.callTool({ name: 'app_set_priority', arguments: { provider: 'gemini_carbon', priority: 'SAVE' } });
  const routeWorkerJson = JSON.parse(
    execFileSync(process.execPath, [path.join(__dirname, 'usage_budget.mjs'), 'route', 'worker', '--json'], {
      env: sharedEnv,
      encoding: 'utf8',
    }),
  );
  assert.equal(routeWorkerJson.ok, true);
  assert.equal(routeWorkerJson.provider, 'codex', 'Must skip SAVE-locked claude and route worker to codex');
  assert.ok(routeWorkerJson.skipped.some((s) => s.id === 'claude' && s.reason === 'SAVE_LOCKED'));

  // Test >= 98% auto-skip + strict SAVE lock when all non-SAVE are capped!
  fs.writeFileSync(
    path.join(codexSessDir, 'rollout-2026-12-02-smoke.jsonl'),
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        rate_limits: {
          plan_type: 'pro',
          primary: { used_percent: 99.0, window_minutes: 10080, resets_at: futureWeekEpoch },
        },
      },
    })}\n`,
    'utf8',
  );
  let blockedExit = 0;
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'usage_budget.mjs'), 'route', 'worker'], {
      env: sharedEnv,
      encoding: 'utf8',
    });
  } catch (e) {
    blockedExit = e.status || 1;
  }
  assert.equal(blockedExit, 2, 'Router MUST refuse SAVE providers and exit 2 when all BURN/NORMAL are >= 98%');

  // Restore claude to BURN and test reset toggle + Queen Bee model switcher + Workflow Settings
  await client.callTool({ name: 'app_set_priority', arguments: { provider: 'claude', priority: 'BURN' } });
  const resetRes = await client.callTool({ name: 'usage_reset_used', arguments: { provider: 'claude', resetUsed: true } });
  assert.equal(resetRes.structuredContent.usage.providers.find((p) => p.id === 'claude').resetUsed, true);

  // Queen Bee model switcher: must refuse SAVE-locked provider, accept eligible provider, and route head/queen to it
  const badQueen = await client.callTool({ name: 'app_set_queen_model', arguments: { provider: 'fable' } });
  assert.equal(badQueen.isError, true, 'Queen Bee switcher MUST refuse SAVE-locked provider');
  const setQueenRes = await client.callTool({ name: 'app_set_queen_model', arguments: { provider: 'claude' } });
  assert.equal(setQueenRes.structuredContent.usage.queen.providerId, 'claude');
  const routeQueenJson = JSON.parse(
    execFileSync(process.execPath, [path.join(__dirname, 'usage_budget.mjs'), 'route', 'queen', '--json'], {
      env: sharedEnv,
      encoding: 'utf8',
    }),
  );
  assert.equal(routeQueenJson.ok, true);
  assert.equal(routeQueenJson.provider, 'claude', 'route queen MUST honor user-selected Queen Bee model');

  // Workflow settings persistence + live sync (v3.2: maxEscalationTries + secondReviewPolicy + queenFallback + maxQueenTries)
  const wfRes = await client.callTool({
    name: 'app_update_workflow_settings',
    arguments: {
      maxSelfLoopTries: 3,
      maxEscalationTries: 2,
      queenFallback: 'take_over',
      maxQueenTries: 3,
      targetQualityScore: 9.5,
      secondReviewPolicy: 'optional',
      roles: { worker: 'codex' },
    },
  });
  assert.equal(wfRes.structuredContent.usage.workflow.maxSelfLoopTries, 3);
  assert.equal(wfRes.structuredContent.usage.workflow.maxEscalationTries, 2);
  assert.equal(wfRes.structuredContent.usage.workflow.queenFallback, 'take_over');
  assert.equal(wfRes.structuredContent.usage.workflow.maxQueenTries, 3);
  assert.equal(wfRes.structuredContent.usage.workflow.targetQualityScore, 9.5);
  assert.equal(wfRes.structuredContent.usage.workflow.secondReviewPolicy, 'optional');
  assert.equal(wfRes.structuredContent.usage.workflow.roles.worker, 'codex');

  // Restore defaults (secondReviewPolicy=mandatory, queenFallback=orchestrate_only)
  const wfMand = await client.callTool({
    name: 'app_update_workflow_settings',
    arguments: { secondReviewPolicy: 'mandatory', queenFallback: 'orchestrate_only' },
  });
  assert.equal(wfMand.structuredContent.usage.workflow.secondReviewPolicy, 'mandatory');
  assert.equal(wfMand.structuredContent.usage.workflow.queenFallback, 'orchestrate_only');
  assert.equal(wfMand.structuredContent.usage.workflow.stages.secondReviewer, true);

  // Dynamic Custom Provider Add (2026 Flagship + Local Endpoint) / Role Assign / SAVE Lock / Discover / Remove
  const addProvRes = await client.callTool({
    name: 'app_add_provider',
    arguments: {
      name: 'Claude Sonnet 5.5',
      modelId: 'claude-sonnet-5-5',
      vendor: 'claude',
      cliDriver: 'claude',
      quotaPool: 'claude',
      effort: 'high',
    },
  });
  const addedId = addProvRes.structuredContent.addedProvider;
  assert.ok(addedId && addProvRes.structuredContent.usage.providers.some((p) => p.id === addedId && p.isCustom === true), 'Custom provider must be persisted in usage.providers');
  const addLocalRes = await client.callTool({
    name: 'app_add_provider',
    arguments: {
      name: 'Gemma 5 Local',
      modelId: 'gemma5:latest',
      vendor: 'local',
      cliDriver: 'local',
      quotaPool: 'switch-only',
      endpointUrl: 'http://localhost:11434/v1',
    },
  });
  const localId = addLocalRes.structuredContent.addedProvider;
  assert.equal(addLocalRes.structuredContent.usage.providers.find((p) => p.id === localId)?.endpointUrl, 'http://localhost:11434/v1');
  await client.callTool({ name: 'app_remove_provider', arguments: { provider: localId } });
  const assignCustom = await client.callTool({
    name: 'app_update_workflow_settings',
    arguments: { roles: { worker: addedId } },
  });
  assert.equal(assignCustom.structuredContent.usage.workflow.roles.worker, addedId);

  // Hide / Show toggle on built-in provider
  const hideRes = await client.callTool({ name: 'app_set_provider_hidden', arguments: { provider: 'fable', hidden: true } });
  assert.equal(hideRes.structuredContent.usage.providers.find((p) => p.id === 'fable').hidden, true);
  const showRes = await client.callTool({ name: 'app_set_provider_hidden', arguments: { provider: 'fable', hidden: false } });
  assert.equal(showRes.structuredContent.usage.providers.find((p) => p.id === 'fable').hidden, false);

  // Built-in removal must be refused; custom removal must succeed and reset dangling role
  const badRem = await client.callTool({ name: 'app_remove_provider', arguments: { provider: 'gemini' } });
  assert.equal(badRem.isError, true, 'Built-in core providers must be protected from removal');
  const remOk = await client.callTool({ name: 'app_remove_provider', arguments: { provider: addedId } });
  assert.ok(!remOk.structuredContent.usage.providers.some((p) => p.id === addedId), 'Custom provider must be removed cleanly');
  assert.notEqual(remOk.structuredContent.usage.workflow.roles.worker, addedId, 'Removing a custom provider must reset any role pointing to it');

  // Test custom CODEX_HOME models_cache.json + ~/.claude.json Statsig filtering + Mythos/Fable access guard
  const discRes = await client.callTool({ name: 'app_discover_models', arguments: {} });
  assert.ok(Array.isArray(discRes.structuredContent.discoveredModels), 'app_discover_models must return an array');
  assert.ok(discRes.structuredContent.discoveredModels.some((m) => m.modelId === 'gpt-6.1-terra'), 'discoverCliModels must parse CODEX_HOME/models_cache.json');
  assert.ok(discRes.structuredContent.discoveredModels.some((m) => m.modelId === 'claude-sonnet-5-5'), 'discoverCliModels must read real user model from ~/.claude.json');
  assert.ok(!discRes.structuredContent.discoveredModels.some((m) => m.modelId === 'gpt-4o-mini'), 'discoverCliModels must filter out deprecated gpt-4o-mini noise');
  assert.ok(!discRes.structuredContent.discoveredModels.some((m) => /mythos|fable/i.test(m.modelId || m.name)), 'discoverCliModels must NEVER leak Statsig/unentitled Mythos or Fable entries');

  const mythosCheck = (await client.callTool({
    name: 'app_verify_model_access',
    arguments: { name: 'Claude Mythos 5.1', modelId: 'claude-mythos-5-1', vendor: 'claude', cliDriver: 'claude' },
  })).structuredContent;
  assert.equal(mythosCheck.accessible, false, 'Mythos must be flagged inaccessible on current account');
  assert.ok(mythosCheck.reason.includes("doesn't currently have access to Claude Mythos 5.1"), 'Access guard must return friendly skip message');
  const mythosAdd = await client.callTool({
    name: 'app_add_provider',
    arguments: { name: 'Claude Mythos 5.1', modelId: 'claude-mythos-5-1', vendor: 'claude', cliDriver: 'claude', quotaPool: 'claude' },
  });
  assert.equal(mythosAdd.isError, true, 'app_add_provider must skip unentitled Mythos models so roster stays clean');
  assert.ok(mythosAdd.content[0].text.includes("doesn't currently have access to Claude Mythos 5.1"));

  // Test app_probe_local_endpoint (localhost OpenAI /v1/models mock + non-localhost SSRF rejection)
  const localMock = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'gemma5:latest' }, { id: 'qwen3-coder:32b' }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => localMock.listen(0, '127.0.0.1', resolve));
  try {
    const mockPort = localMock.address().port;
    const probeOk = (await client.callTool({
      name: 'app_probe_local_endpoint',
      arguments: { endpointUrl: `http://127.0.0.1:${mockPort}/v1`, preset: 'ollama' },
    })).structuredContent;
    assert.equal(probeOk.reachable, true);
    assert.ok(probeOk.models.some((m) => m.modelId === 'gemma5:latest'), 'app_probe_local_endpoint must detect local models on localhost');
    const probeBad = await client.callTool({
      name: 'app_probe_local_endpoint',
      arguments: { endpointUrl: 'https://example.com/v1', preset: 'ollama' },
    });
    assert.equal(probeBad.isError, true, 'app_probe_local_endpoint must strictly block non-localhost URLs');
  } finally {
    localMock.close();
  }
  console.log('[PASS] Priority toggles, free-reset, >=98% skip, strict SAVE lock, Queen Bee routing, v3.2 Workflow settings, Custom Providers, CLI Discovery & Local Endpoint Scanner verified');

  // 3d. Verify hive_cli.mjs upsert, Queen row, clear-fails, and protocol switches
  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'set-header', '--title', 'Smoke Wave', '--subtitle', 'Testing HiveMind', '--badge', 'Running',
  ], { env: sharedEnv });

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'queen-r1', '--model', 'Fable 5.2', '--provider', 'fable', '--role', 'queen',
    '--status', 'working', '--log', tapLogPath, '--summary', 'Reviewing wave deliverables',
  ], { env: sharedEnv });

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'bee-fail-1', '--model', 'Opus 5.5', '--provider', 'claude',
    '--status', 'failed', '--summary', 'Simulated compile fail',
  ], { env: sharedEnv });

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'bee-queued-1', '--model', 'GPT-6.2-Sol', '--provider', 'codex_sol',
    '--status', 'queued', '--summary', 'Waiting for worker slot',
  ], { env: sharedEnv });

  const snap1 = (await client.callTool({ name: 'usage_swarm_snapshot', arguments: {} })).structuredContent;
  assert.equal(snap1.swarm.queen.active, true, 'Pinned Queen row must be active');
  assert.equal(snap1.swarm.queen.bee.latestActivity, 'Implemented feature slice cleanly');
  assert.equal(snap1.swarm.counts.failed, 1);
  const activeProjSnap1 = snap1.swarm.projects.find((p) => p.id === snap1.swarm.activeProjectId);
  assert.equal(activeProjSnap1.issuesCount, 1, 'issuesCount must count ONLY terminal failed/stopped workers (NEVER queued/working)');

  // Test Sol-Loop 5-try Astra escalation + Escalation Attempt Tracking + Proof Screenshots + Historical Shipped Normalization
  const dummyPngPath = path.join(tmpRoot, 'proof_wide_shot.png');
  const dummyTxtPath = path.join(tmpRoot, 'not_an_image.txt');
  // Valid 1x1 transparent PNG bytes
  fs.writeFileSync(dummyPngPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  fs.writeFileSync(dummyTxtPath, 'hello', 'utf8');

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'r92-old-shipped', '--model', 'GPT-6.2-Sol', '--provider', 'codex_sol',
    '--status', 'done', '--needs-neon-review', 'true', '--summary', 'Earlier round shipped slice',
  ], { env: sharedEnv });

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'r96-bee-sol-gate', '--model', 'GPT-6.2-Astra (Escalated)', '--provider', 'codex',
    '--status', 'done', '--sol-score', '8', '--sol-attempts', '5', '--max-sol-attempts', '5',
    '--escalation-attempts', '2', '--max-escalation-attempts', '3',
    '--proof-images', dummyPngPath,
    '--escalated-astra', 'true', '--needs-neon-review', 'true', '--summary', 'Escalated after 5 Sol tries',
  ], { env: sharedEnv });
  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'carbon-review', '--id', 'r96-bee-sol-gate', '--score', '8.5', '--summary', 'Carbon spotted curb gap',
  ], { env: sharedEnv });
  const snapGatePending = (await client.callTool({ name: 'usage_swarm_snapshot', arguments: {} })).structuredContent;
  const oldShipped = snapGatePending.swarm.finished.find((b) => b.id === 'r92-old-shipped');
  const curGateBee = snapGatePending.swarm.finished.find((b) => b.id === 'r96-bee-sol-gate');
  assert.equal(oldShipped.queenStatus, 'approved', 'Earlier-round done worker without neonVerdict must normalize to approved');
  assert.equal(oldShipped.historicalShipped, true, 'Earlier-round done worker must be flagged historicalShipped');
  assert.equal(oldShipped.needsNeonReview, false, 'Earlier-round done worker must NOT linger in needsNeonReview queue');
  assert.equal(curGateBee.queenStatus, 'reviewing', 'Current-round unreviewed worker must stay reviewing');
  assert.equal(curGateBee.escalationAttempts, 2);
  assert.equal(curGateBee.maxEscalationAttempts, 3);
  assert.equal(snapGatePending.swarm.counts.awaitingNeonReview, 1, 'Carbon review alone must keep awaitingNeonReview=1 (excluding historical round)');

  // Test app_read_bee_log proof image extraction + app_read_proof_image loader & extension guard
  const beeLogRes = (await client.callTool({ name: 'app_read_bee_log', arguments: { beeId: 'r96-bee-sol-gate' } })).structuredContent;
  assert.ok(beeLogRes.proofImages.some((img) => img.name === 'proof_wide_shot.png'), 'app_read_bee_log must expose attached proof images');
  const imgRes = await client.callTool({ name: 'app_read_proof_image', arguments: { path: dummyPngPath } });
  assert.ok(imgRes.structuredContent.dataUrl.startsWith('data:image/png;base64,'), 'app_read_proof_image must return base64 PNG data URL');
  const badImgRes = await client.callTool({ name: 'app_read_proof_image', arguments: { path: dummyTxtPath } });
  assert.equal(badImgRes.isError, true, 'app_read_proof_image must reject non-image extensions');

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'neon-review', '--id', 'r96-bee-sol-gate', '--score', '7.5', '--verdict', 'rework', '--summary', 'Curb seam needs rework',
  ], { env: sharedEnv });
  const snapGateRework = (await client.callTool({ name: 'usage_swarm_snapshot', arguments: {} })).structuredContent;
  assert.ok(snapGateRework.swarm.failedQueued.some((b) => b.id === 'r96-bee-sol-gate' && b.status === 'queued' && b.queenStatus === 'denied'), 'Neon <9/10 must bounce bee to queued rework with queenStatus=denied');
  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'neon-review', '--id', 'r96-bee-sol-gate', '--score', '9.5', '--verdict', 'approve', '--summary', 'Clean wide + street-level proof',
  ], { env: sharedEnv });
  const snapGateOk = (await client.callTool({ name: 'usage_swarm_snapshot', arguments: {} })).structuredContent;
  assert.equal(snapGateOk.swarm.counts.awaitingNeonReview, 0, 'Neon >=9/10 approve must clear awaitingNeonReview');
  assert.equal(snapGateOk.swarm.solLoop.neonSignoff, 'approved');

  // Verify app_neon_review MCP tool round-trip
  const appRevRework = (await client.callTool({
    name: 'app_neon_review',
    arguments: { beeId: 'r96-bee-sol-gate', score: 8.2, verdict: 'rework', summary: 'App rework test' },
  })).structuredContent;
  assert.equal(appRevRework.approved, false);
  assert.equal(appRevRework.swarm.counts.awaitingNeonReview, 1);
  const appRevApprove = (await client.callTool({
    name: 'app_neon_review',
    arguments: { beeId: 'r96-bee-sol-gate', score: 9.6, verdict: 'approve', summary: 'App approve test' },
  })).structuredContent;
  assert.equal(appRevApprove.approved, true);
  assert.equal(appRevApprove.swarm.counts.awaitingNeonReview, 0);
  console.log('[PASS] Sol 5-try->Astra escalation (tries 2/3), Proof Images, Historical Shipped normalization, Carbon 2nd-opinion & Neon >=9/10 gate verified');

  // Test clear-fails + Multi-Project switching & per-project benchmarks + Retry override
  const cleared = (await client.callTool({ name: 'app_clear_fails', arguments: {} })).structuredContent;
  assert.equal(cleared.clearedFails, 1);
  assert.equal(cleared.swarm.counts.failed, 0);
  assert.ok(cleared.swarm.finished.some((b) => b.id === 'bee-fail-1' && b.archivedFailure === true));

  const retryRes = (await client.callTool({ name: 'app_retry_bee', arguments: { beeId: 'bee-fail-1' } })).structuredContent;
  assert.ok(retryRes.swarm.failedQueued.some((b) => b.id === 'bee-fail-1' && b.status === 'queued'), 'app_retry_bee must re-queue bee');

  const origProjectId = retryRes.swarm.activeProjectId;
  const origTotal = retryRes.swarm.counts.total;

  // Test v3.2 Auto-Tracked Antigravity Workspaces (via hive_cli --cwd & usage_panel workspaceDir, deduplicated by canonical path!)
  const projAlphaDir = path.join(tmpRoot, 'alpha-repo');
  const projAlphaSub = path.join(projAlphaDir, 'src', 'components');
  fs.mkdirSync(projAlphaSub, { recursive: true });
  fs.writeFileSync(path.join(projAlphaDir, 'package.json'), JSON.stringify({ name: 'Alpha Studio' }), 'utf8');

  const projBetaDir = path.join(tmpRoot, 'beta-game');
  fs.mkdirSync(path.join(projBetaDir, 'ProjectSettings'), { recursive: true });
  fs.writeFileSync(path.join(projBetaDir, 'ProjectSettings', 'ProjectSettings.asset'), 'PlayerSettings:\n  productName: Beta Quest\n', 'utf8');

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--cwd', projAlphaDir, '--id', 'alpha-worker-1', '--model', 'GPT-6.2-Sol', '--provider', 'codex_sol',
    '--status', 'done', '--summary', 'Built Alpha hero screen',
  ], { env: sharedEnv });

  // Calling again from a nested subfolder must deduplicate to the SAME canonical Alpha Studio project!
  const alphaAgain = (await client.callTool({ name: 'usage_panel', arguments: { workspaceDir: projAlphaSub } })).structuredContent;
  const alphaEntries = alphaAgain.swarm.projects.filter((p) => p.name === 'Alpha Studio');
  assert.equal(alphaEntries.length, 1, 'Nested subfolder calls must deduplicate by canonical project root path');
  assert.equal(alphaEntries[0].folder, 'alpha-repo');
  assert.equal(alphaAgain.swarm.activeProjectId, alphaEntries[0].id);

  // Verify Scratch / .gemini / antigravity/brain / Temp paths are NEVER registered as a workspace project!
  const fakeScratchDir = path.join(tmpRoot, '.gemini', 'antigravity', 'brain', 'abc123', 'scratch');
  fs.mkdirSync(fakeScratchDir, { recursive: true });
  const scratchRes = (await client.callTool({ name: 'usage_panel', arguments: { workspaceDir: fakeScratchDir } })).structuredContent;
  assert.ok(!scratchRes.swarm.projects.some((p) => p.id === 'scratch' || p.name.toLowerCase() === 'scratch' || (p.path || '').toLowerCase().includes('.gemini')), 'Scratch / .gemini/antigravity/brain/*/scratch MUST NEVER be registered as a project');

  // Verify poisoned 'scratch' project with 3 bees cleanly migrates ALL 3 bees into real workspace ('Demo App') and deletes 'scratch'!
  const migStatePath = path.join(tmpRoot, 'migration_test_swarm.json');
  const demoAppFakeDir = path.join(tmpRoot, 'demo-workspace');
  fs.mkdirSync(path.join(demoAppFakeDir, 'ProjectSettings'), { recursive: true });
  fs.writeFileSync(path.join(demoAppFakeDir, 'ProjectSettings', 'ProjectSettings.asset'), 'PlayerSettings:\n  productName: Demo App\n', 'utf8');
  fs.writeFileSync(migStatePath, JSON.stringify({
    version: 4,
    protocol: 'full_send',
    activeProjectId: 'demo-app',
    projects: {
      'demo-app': {
        id: 'demo-app',
        name: 'Demo App',
        folder: 'demo-workspace',
        path: demoAppFakeDir,
        bees: [],
        lastActiveAt: '2026-12-08T10:00:00.000Z',
        header: { title: 'Demo App — Active Workspace', subtitle: 'Multi-Model Parallel Swarm', badge: 'Standby' },
      },
      scratch: {
        id: 'scratch',
        name: 'scratch',
        folder: 'scratch',
        path: fakeScratchDir,
        lastActiveAt: '2026-12-09T03:00:00.000Z',
        header: { title: 'Round 98 Overhaul', subtitle: 'Migrated run', badge: 'Active' },
        bees: [
          { id: 'mig-bee-1', title: 'Migrated Worker 1', status: 'done', log: path.join(fakeScratchDir, 'b1.jsonl') },
          { id: 'mig-bee-2', title: 'Migrated Worker 2', status: 'done', log: path.join(fakeScratchDir, 'b2.jsonl') },
          { id: 'mig-bee-3', title: 'Migrated Worker 3', status: 'done', log: path.join(fakeScratchDir, 'b3.jsonl') },
        ],
      },
    },
    bees: [],
  }, null, 2), 'utf8');
  const migOut = execFileSync(process.execPath, [
    '--input-type=module', '-e',
    `import { buildSwarmSnapshot } from ${JSON.stringify(`file:///${path.join(__dirname, 'lib', 'swarm_core.mjs').replace(/\\/g, '/')}`)};
     const snap = buildSwarmSnapshot();
     console.log(JSON.stringify({ ids: snap.projects.map(p => p.id), activeId: snap.activeProjectId, count: snap.counts.total, title: snap.header.title }));`,
  ], { env: { ...sharedEnv, HIVEMIND_SWARM_STATE_PATH: migStatePath }, encoding: 'utf8' });
  const migParsed = JSON.parse(migOut.trim());
  assert.ok(!migParsed.ids.includes('scratch'), 'Poisoned scratch project must be pruned after migrating its workers');
  assert.equal(migParsed.activeId, 'demo-app', 'Migrated state must keep Demo App active');
  assert.equal(migParsed.count, 3, 'ALL 3 bees from scratch must be migrated safely into Demo App (zero dropped workers)');
  assert.equal(migParsed.title, 'Round 98 Overhaul', 'Active run header must migrate cleanly from scratch when Demo App was empty');
  const persistedMig = JSON.parse(fs.readFileSync(migStatePath, 'utf8'));
  assert.ok(!persistedMig.projects.scratch && persistedMig.projects['demo-app'].bees.length === 3, 'Migration must persist cleanly to disk');

  // Calling usage_panel from a second workspace auto-registers Beta Quest with a clean empty board & global quotas intact
  const betaSnap = (await client.callTool({ name: 'usage_panel', arguments: { workspaceDir: projBetaDir } })).structuredContent;
  assert.equal(betaSnap.swarm.activeProjectId, 'beta-quest');
  assert.equal(betaSnap.swarm.counts.total, 0, 'Newly auto-tracked project must start with a clean empty task board');
  assert.ok(betaSnap.swarm.global && betaSnap.swarm.global.counts.total >= origTotal + 1, 'Global Overview rollup must aggregate workers across ALL tracked workspaces');
  assert.equal(betaSnap.usage.providers.length, 7, 'Global AI provider quotas must remain intact across projects');
  assert.ok(betaSnap.swarm.projects.some((p) => p.id === 'beta-quest' && p.folder === 'beta-game'));

  const benchRes = (await client.callTool({ name: 'app_set_project_benchmarks', arguments: { benchmarks: 'Lighthouse >= 95, 0 console errors' } })).structuredContent;
  assert.equal(benchRes.swarm.activeProjectBenchmarks, 'Lighthouse >= 95, 0 console errors');

  const orderBeforeSwitch = benchRes.swarm.projects.map((p) => p.id);
  const switchedBack = (await client.callTool({ name: 'app_switch_project', arguments: { projectId: origProjectId } })).structuredContent;
  assert.equal(switchedBack.swarm.activeProjectId, origProjectId);
  assert.equal(switchedBack.swarm.counts.total, origTotal, 'Switching back must restore original project workers intact');
  assert.deepEqual(switchedBack.swarm.projects.map((p) => p.id), orderBeforeSwitch, 'switchProject MUST NOT reorder PROJECTS sidebar list on click');

  const switchedAlpha = (await client.callTool({ name: 'app_switch_project', arguments: { projectId: alphaEntries[0].id } })).structuredContent;
  assert.equal(switchedAlpha.swarm.activeProjectId, alphaEntries[0].id);
  assert.deepEqual(switchedAlpha.swarm.projects.map((p) => p.id), orderBeforeSwitch, 'Clicking any project in PROJECTS must preserve exact list ordering');

  const switchedBackAgain = (await client.callTool({ name: 'app_switch_project', arguments: { projectId: origProjectId } })).structuredContent;
  assert.equal(switchedBackAgain.swarm.activeProjectId, origProjectId);
  assert.deepEqual(switchedBackAgain.swarm.projects.map((p) => p.id), orderBeforeSwitch, 'Repeated project selection clicks must never jump projects to the top');
  console.log('[PASS] Pinned Queen Bee row, log tailing, clear-fails, retry, v3.4.1 stable project order, auto-tracked workspaces & benchmarks verified');

  // Test protocol round-trip full_tilt <-> wind_down + invalid rejection
  const wd = (await client.callTool({ name: 'app_set_swarm_protocol', arguments: { protocol: 'wind_down' } })).structuredContent;
  assert.equal(wd.swarm.protocol, 'wind_down');
  const ft = (await client.callTool({ name: 'app_set_swarm_protocol', arguments: { protocol: 'full_tilt' } })).structuredContent;
  assert.equal(ft.swarm.protocol, 'full_send');
  const badProto = await client.callTool({ name: 'app_set_swarm_protocol', arguments: { protocol: 'turbo_bogus' } });
  assert.equal(badProto.isError, true, 'Invalid protocol must be rejected');
  console.log('[PASS] full_tilt <-> wind_down round-trip & invalid protocol rejection verified');

  // 3e. Isolated END NOW PID-tree kill test!
  const dummy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  const dummyPid = dummy.pid;
  assert.ok(dummyPid && isPidAlive(dummyPid), 'Dummy worker process must start alive');

  execFileSync(process.execPath, [
    path.join(__dirname, 'hive_cli.mjs'),
    'upsert', '--id', 'bee-live-kill-test', '--model', 'GPT-6.2 Astra', '--provider', 'codex',
    '--status', 'working', '--pid', String(dummyPid), '--summary', 'Isolated kill target',
  ], { env: sharedEnv });

  const aliveBefore = isPidAlive(dummyPid);
  const endRes = (await client.callTool({ name: 'app_set_swarm_protocol', arguments: { protocol: 'end_now' } })).structuredContent;
  await new Promise((r) => setTimeout(r, 400));
  const aliveAfter = isPidAlive(dummyPid);

  assert.equal(aliveBefore, true);
  assert.equal(aliveAfter, false, `END NOW must terminate dummy PID ${dummyPid}`);
  assert.equal(endRes.swarm.protocol, 'end_now');
  assert.equal(endRes.swarm.counts.working, 0, 'All working bees must move to stopped');
  assert.ok(endRes.swarm.finished.some((b) => b.id === 'bee-live-kill-test' && b.status === 'stopped'));
  console.log(`[PASS] Isolated END NOW killed dummy PID ${dummyPid} (aliveBefore=${aliveBefore} -> aliveAfter=${aliveAfter}) and stopped all active bees`);

  await client.close();
  console.log('\nALL HIVEMIND SMOKE TESTS PASSED 100%!');
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
