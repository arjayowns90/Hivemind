import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { renderQuickDispatch } from '../app/src/quick_dispatch.js';
import { esc } from '../app/src/worker_runner.js';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { createMetricsSampler, METRICS_TTL_MS, parseNvidiaSmi } from '../lib/system_metrics.mjs';
import { completionReading, quotaReading, renderSystemMetrics } from '../app/src/telemetry.js';
import { detectEngineLaunch, detectProject, PROJECT_DETECTORS, requestedEngineLaunch } from '../lib/project_detectors.mjs';
import { findWindowsCodexBinary } from '../lib/platform_probe.mjs';
import { readStore, writeStore, withStateTransaction, sqliteAvailable, stateDbPath, stateRevision } from '../lib/state_db.mjs';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hm17-'));
let cfg;
const file = name => path.join(cfg, name);
const json = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const put = (name, body) => {
  const dest = file(name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, typeof body === 'string' ? body : JSON.stringify(body));
  return dest;
};
const runner = path.join(scratch, 'fixture.mjs');
const shim = process.platform === 'win32' ? path.join(scratch, 'fixture.cmd') : runner;
fs.writeFileSync(runner, [
  '#!/usr/bin/env node',
  'import fs from "node:fs";',
  'const args = process.argv.slice(2);',
  'if (args.includes("--help") || args.includes("--version")) process.exit(0);',
  'fs.appendFileSync(process.env.CAPTURE, JSON.stringify(args) + "\\n");',
  'console.log(JSON.stringify(args.includes("--mcp-config")',
  '  ? {type:"result", result:"SELF_SCORE: 9.7/10"}',
  '  : {type:"item.completed", item:{type:"agent_message", text:"SELF_SCORE: 7/10"}}));',
].join('\n'), { mode: 0o700 });
if (runner !== shim) fs.writeFileSync(shim, '@echo off\r\nnode "%~dp0\\fixture.mjs" %*\r\n');
for (const key of ['HIVEMIND_SWARM_STATE_PATH', 'CLI_SWARM_STATE', 'HIVEMIND_USAGE_STATE_PATH',
  'HIVEMIND_BROWSER_USAGE_PATH', 'HIVEMIND_CLAUDE_LIMITS_PATH', 'ANTIGRAVITY_WORKSPACE', 'HIVEMIND_WORKSPACE_DIR']) {
  delete process.env[key];
}
Object.assign(process.env, {
  HIVEMIND_TEST: '1', HIVEMIND_CONFIG_DIR: scratch, ANTIGRAVITY_BRAIN_DIR: path.join(scratch, 'brain'),
  HIVEMIND_CODEX_PATH: shim, HIVEMIND_CLAUDE_PATH: shim, HIVEMIND_CHROME_PATH: process.execPath,
  HIVEMIND_CODEX_SESSIONS_DIR: path.join(scratch, 'sessions'), CODEX_HOME: path.join(scratch, 'codex'),
  HIVEMIND_CLAUDE_JSON_PATH: path.join(scratch, 'claude.json'),
});
const usage = await import('../lib/usage_core.mjs');
const swarm = await import('../lib/swarm_core.mjs');
const pipeline = await import('../lib/pipeline_core.mjs');
const settings = await import('../lib/settings_store.mjs');
const projects = await import('../lib/project_store.mjs');
test.beforeEach(() => {
  delete process.env.HIVEMIND_STATE_BACKEND;
  cfg = fs.mkdtempSync(path.join(scratch, 'case-'));
  process.env.HIVEMIND_CONFIG_DIR = cfg;
  process.env.CAPTURE = file('calls.log');
});
test.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const sqlite = { skip: !sqliteAvailable };
function inspectDb(check) {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(stateDbPath(cfg), { readOnly: true });
  try { check(db); } finally { db.close(); }
}

test('new provider IDs drive resolution, two CLI adapters, review and approval without source edits', () => {
  put('package.json', { name: 'lab-workspace' });
  swarm.registerWorkspaceProject(cfg, { activate: true });
  const add = (name, modelId, cliDriver) => usage.addCustomProvider({
    name, modelId, vendor: 'example-lab', cliDriver, quotaPool: cliDriver, priority: 'BURN',
  }).provider.id;
  const builder = add('Forge', 'lab-forge-v3', 'codex');
  const escalator = add('Lift', 'lab-lift-v8', 'claude');
  const reviewer = add('Check', 'lab-check-r1', 'codex');
  const approver = add('Sign', 'lab-sign-r1', 'claude');
  const stages = { builder, escalator, reviewCouncil: [reviewer], approver };
  usage.updateWorkflowSettings({ stages, targetQualityScore: 9, maxSelfLoopTries: 1, maxEscalationTries: 1 });
  assert.deepEqual(pipeline.resolvePipeline().assignments, stages);
  assert.deepEqual(settings.loadRolesConfig().pipeline.stages, stages);
  assert.equal(usage.readUsageState().workflow.roles.worker, builder);
  const id = 'lab-job';
  const child = spawnSync(process.execPath, ['run_bee.mjs', '--id', id, '--provider', builder,
    '--prompt', 'Use the local test fixture', '--cwd', cfg, '--log', file('log.jsonl')], {
    cwd: root, encoding: 'utf8', timeout: 25000, windowsHide: true,
  });
  assert.equal(child.status, 0, (child.error || '') + child.stderr + child.stdout);
  const calls = fs.readFileSync(process.env.CAPTURE, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('lab-forge-v3'));
  assert.ok(calls[1].includes('lab-lift-v8'));
  const worker = swarm.readSwarmState().bees.find(b => b.id === id);
  assert.deepEqual(worker.stages, stages);
  assert.equal(worker.builderAttempts, 1);
  assert.equal(worker.escalated, true);
  assert.equal(worker.builderScore, 7);
  assert.equal(worker.escalatorScore, 9.7);
  assert.equal(worker.awaitingApproval, true);
  const review = swarm.recordCouncilReview({ id, score: 9.2 }).bee;
  assert.equal(review.councilReviews[0].provider, reviewer);
  assert.equal(review.reviewScore, 9.2);
  assert.equal(review.carbonScore, 9.2);
  const { approved, bee } = swarm.recordApproval({ id, score: 9.4, verdict: 'approve' });
  assert.ok(approved);
  assert.equal(bee.awaitingApproval, false);
  assert.equal(bee.neonVerdict, 'approve');
  assert.equal(bee.approvalScore, 9.4);
  assert.equal(usage.readUsageState().providers[approver].vendor, 'example-lab');
});

test('edited provider metadata survives load, unrelated saves and stage-only writes', () => {
  const state = usage.readUsageState();
  const [first, second] = Object.keys(state.providers);
  const metadata = { name: 'My Deployment', modelId: 'acme/private', cliDriver: 'claude',
    quotaPool: 'dedicated', vendor: 'local', councilSlug: 'private', effort: 'high', extras: { version: 3 } };
  Object.assign(state.providers[first], metadata);
  state.workflow.stages.builder = second;
  usage.writeUsageState(state);
  usage.setProviderPriority(second, 'NORMAL');
  const restored = usage.readUsageState();
  for (const [key, value] of Object.entries(metadata)) assert.deepEqual(restored.providers[first][key], value);
  assert.equal(restored.workflow.stages.builder, second);
  assert.equal(restored.workflow.roles.worker, second);
  assert.throws(() => usage.updateWorkflowSettings({ stages: { builder: 'constructor' } }), /Unknown provider/);
});

test('legacy JSON imports once, accepts alias edits and rejects stale mirror revisions', sqlite, () => {
  const board = put('cli_swarm_state.json', { bees: [{ id: 'w', solScore: 6, solAttempts: 2,
    escalatedToAstra: true, carbonScore: 8, needsNeonReview: true }], solLoop: { status: 'awaiting_neon' } });
  const first = readStore(board);
  assert.deepEqual(first.bees[0], { id: 'w', builderScore: 6, builderAttempts: 2,
    escalated: true, reviewScore: 8, awaitingApproval: true });
  assert.equal(first.builderLoop.status, 'awaiting_approval');
  assert.deepEqual(readStore(board), first);
  assert.equal(stateRevision(board), 1);
  assert.equal(writeStore(board, first), 2);
  const old = json('cli_swarm_state.json');
  assert.equal(old.bees[0].carbonScore, 8);
  old.bees[0].carbonScore = 9;
  put('cli_swarm_state.json', old);
  assert.equal(readStore(board).bees[0].reviewScore, 9);
  assert.equal(stateRevision(board), 3);
  old.bees[0].reviewScore = 4;
  put('cli_swarm_state.json', old);
  assert.equal(readStore(board).bees[0].reviewScore, 9);
  assert.equal(stateRevision(board), 3);
  fs.unlinkSync(board);
  assert.equal(readStore(board).bees[0].reviewScore, 9);
  inspectDb(db => assert.doesNotMatch(db.prepare('SELECT payload FROM state').get().payload, /solScore|neonScore|carbonScore|solLoop/));
});

test('the seven public stores share one WAL database and revisioned compatibility mirrors', sqlite, () => {
  put('package.json', { name: 'board-lab' });
  projects.selectProject(cfg);
  usage.updateWorkflowSettings({ maxSelfLoopTries: 2 });
  settings.patchRolesConfig({ pipeline: { maxSelfLoopTries: 2 } });
  swarm.setSwarmProtocol('normal', 'isolated', { killProcesses: false });
  swarm.upsertBee({ id: 'one', title: 'One', status: 'queued', solScore: 7 });
  swarm.upsertAttempt('one', { solScore: 7 });
  pipeline.enqueueDispatch({ prompt: 'Queue a test job', model: usage.readUsageState().workflow.stages.builder });
  inspectDb(db => {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    const rows = db.prepare('SELECT * FROM state ORDER BY store').all();
    assert.deepEqual(rows.map(r => r.store), ['attempt_trails', 'cli_swarm_state', 'dispatch_queue',
      'projects', 'protocol', 'roles_config', 'usage_state']);
    for (const row of rows) {
      assert.ok(row.revision > 0);
      assert.equal(json(row.store + '.json')._hiveRevision, row.revision);
      assert.doesNotMatch(row.payload, /"solScore"|"needsNeonReview"/);
    }
  });
});

test('WAL serializes 16 simultaneous processes with no missing writes or partial transactions', { ...sqlite, timeout: 60000 }, async () => {
  const queue = file('dispatch_queue.json');
  const trails = file('attempt_trails.json');
  put('dispatch_queue.json', { ids: ['legacy'] });
  const code = [
    "import fs from 'node:fs';",
    "import { readStore, writeStore, withStateTransaction } from './lib/state_db.mjs';",
    'const [queue, trails, gate, id] = process.argv.slice(1);',
    'fs.writeFileSync(gate + id, "ready");',
    'const stop = Date.now() + 30000;',
    'while (!fs.existsSync(gate)) { if (Date.now() > stop) throw Error("gate"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); }',
    'for (let n = 0; n < 4; n++) withStateTransaction(queue, () => {',
    '  const key = id + "-" + n;',
    '  const q = readStore(queue), t = readStore(trails, { ids: [] });',
    '  q.ids.push(key); t.ids.push(key);',
    '  writeStore(queue, q); writeStore(trails, t);',
    '});',
  ].join('\n');
  const gate = file('start');
  const jobs = Array.from({ length: 16 }, (_, i) => new Promise(resolve => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, queue, trails, gate, String(i)], {
      cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], timeout: 45000,
    });
    let err = '';
    child.stderr.on('data', buf => { err += buf; });
    child.once('error', resolve);
    child.once('close', status => resolve(status === 0 ? null : err || 'child status ' + status));
  }));
  const limit = Date.now() + 25000;
  while (jobs.some((_, i) => !fs.existsSync(gate + i)) && Date.now() < limit) await delay(25);
  fs.writeFileSync(gate, 'go');
  assert.deepEqual((await Promise.all(jobs)).filter(Boolean), []);
  assert.ok(jobs.every((_, i) => fs.existsSync(gate + i)));
  const all = readStore(queue).ids;
  assert.equal(all[0], 'legacy');
  assert.equal(all.length, 65);
  assert.equal(new Set(all).size, 65);
  assert.deepEqual(readStore(trails).ids, all.slice(1));
  assert.equal(stateRevision(queue), 65);
  assert.equal(stateRevision(trails), 64);
  assert.deepEqual(json('dispatch_queue.json').ids, all);
  inspectDb(db => assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'));
});

test('multi-store rollback preserves previous data and revisions, including first writes', sqlite, () => {
  const q = file('dispatch_queue.json'), trails = file('attempt_trails.json');
  writeStore(q, { count: 5 });
  assert.throws(() => withStateTransaction(q, () => {
    writeStore(q, { count: 6 });
    writeStore(trails, { count: 6 });
    throw new Error('rollback');
  }), /rollback/);
  assert.equal(json('dispatch_queue.json').count, 5);
  assert.deepEqual(readStore(q), { count: 5 });
  assert.equal(stateRevision(q), 1);
  assert.equal(stateRevision(trails), 0);
  assert.ok(!fs.existsSync(trails));
  assert.throws(() => withStateTransaction(q, async () => {}), /synchronous/);
});

test('quarantines corrupt SQLite and JSON, keeps legacy source intact, recovers from the mirror', sqlite, () => {
  const dest = file('usage_state.json');
  const old = put('legacy/usage_state.json', { from: 'legacy' });
  assert.equal(readStore(old, null, dest).from, 'legacy');
  put('legacy/usage_state.json', { from: 'older' });
  assert.equal(readStore(old, null, dest).from, 'legacy');
  writeStore(dest, { from: 'current' });
  fs.writeFileSync(stateDbPath(cfg), 'corrupt SQLite');
  assert.equal(readStore(dest).from, 'current');
  assert.equal(stateRevision(dest), 2);
  put('usage_state.json', '{"invalid":');
  assert.equal(readStore(dest).from, 'current');
  assert.equal(json('usage_state.json').from, 'current');
  assert.equal(json('legacy/usage_state.json').from, 'older');
  for (const name of ['usage_state.json', 'hivemind_state.sqlite']) {
    assert.ok(fs.readdirSync(cfg).some(item => item.startsWith(name + '.corrupt.')), name);
  }
});

test('JSON fallback uses the legacy lock and can migrate back to SQLite', () => {
  process.env.HIVEMIND_STATE_BACKEND = 'json';
  const filePath = file('cli_swarm_state.json');
  withStateTransaction(filePath, () => writeStore(filePath, { bees: [{ id: 'old', builderScore: 8 }] }));
  assert.equal(json('cli_swarm_state.json').bees[0].solScore, 8);
  assert.equal(readStore(filePath).bees[0].builderScore, 8);
  assert.ok(!fs.existsSync(stateDbPath(cfg)));
  assert.equal(stateRevision(filePath), null);
  delete process.env.HIVEMIND_STATE_BACKEND;
  assert.equal(readStore(filePath).bees[0].builderScore, 8);
  if (sqliteAvailable) assert.equal(stateRevision(filePath), 1);
});

test('project names and launch gates come from a common extensible detector list', () => {
  for (const [type, marker, content] of [
    ['unity', 'ProjectSettings/ProjectSettings.asset', '  productName: "Demo"\n'],
    ['unreal', 'Demo.uproject', '{}'], ['blender', 'Demo.blend', ''],
    ['node', 'package.json', { displayName: 'Demo' }], ['rust', 'Cargo.toml', '[package]\nname = "Demo"'],
    ['python', 'pyproject.toml', '[project]\nname = "Demo"'], ['go', 'go.mod', 'module example.org/Demo'],
  ]) {
    put(type + '/' + marker, content);
    assert.deepEqual(detectProject(file(type)), { type, name: 'Demo' });
  }
  for (const cmd of ['UnrealEditor.exe', 'Build.bat', 'RunUAT.bat']) assert.equal(detectEngineLaunch(cmd).kind, 'engine_build');
  assert.equal(detectEngineLaunch('Unity.exe -batchmode').kind, 'unity');
  assert.equal(detectEngineLaunch('blender -b').kind, 'blender');
  assert.equal(detectEngineLaunch('node build.mjs'), null);
  const list = [{ id: 'example', marker: 'demo.ini', name: /^title=(.*)/m,
    launch: /example-cli/, request: /run example/ }, ...PROJECT_DETECTORS];
  put('tool/demo.ini', 'title=Sample');
  put('tool/src/file.txt', '');
  assert.equal(swarm.inspectWorkspaceDir(file('tool/src'), { detectors: list }).name, 'Sample');
  assert.equal(detectEngineLaunch('example-cli', list).kind, 'example');
  assert.ok(requestedEngineLaunch('run example', 'example', list));
});

test('newest full Windows Codex wins across app, home, npm and every PATH candidate', () => {
  function make(name, time) {
    const target = put(name, '');
    fs.utimesSync(target, time, time);
    return target;
  }
  const sandbox = make('.codex/.sandbox-bin/codex.exe', 5000);
  const paths = [sandbox];
  const probe = () => findWindowsCodexBinary({ home: cfg, localApp: cfg, appData: cfg, override: sandbox,
    search: (_, accept) => paths.find(accept) });
  assert.equal(probe(), sandbox);
  const app = make('OpenAI/Codex/bin/0.167.0/codex.exe', 1000);
  assert.equal(probe(), app);
  const home = make('.codex/bin/codex.exe', 2000);
  assert.equal(probe(), home);
  const npm = make('npm/codex.cmd', 3000);
  assert.equal(probe(), npm);
  paths.push(make('other/codex.exe', 1100), make('latest/codex.cmd', 4000));
  assert.equal(probe(), paths.at(-1));
});

test('HM-07 unavailable CLIs lose even with BURN, an explicit order or a preferred seat', () => {
  const missing = { id: 'missing', cliDriver: 'codex', installed: false, priority: 'BURN' };
  const ready = { id: 'ready', cliDriver: 'claude', installed: true, priority: 'NORMAL' };
  for (const role of ['worker', 'review', 'queen']) {
    for (const unavailable of [{ installed: false }, { available: false }, { ready: false }]) {
      const result = usage.routeFromProviders([{ ...missing, installed: true, ...unavailable }, ready], role,
        { order: ['missing', 'ready'], preferredWorker: 'missing', queenProvider: 'missing', cliOnly: true });
      assert.equal(result.provider, 'ready');
      assert.equal(result.skipped[0].reason, 'CLI_NOT_INSTALLED');
    }
  }
  assert.equal(usage.routeFromProviders([{ ...missing, installed: true }, ready], 'worker',
    { platform: { codex: { installed: false } } }).provider, 'ready');
  assert.equal(usage.routeFromProviders([missing, { ...ready, priority: 'SAVE' }]).ok, false);
});

test('GPU parsing handles multiple devices, commas, missing counters and impossible samples', () => {
  const rows = parseNvidiaSmi('"Example, Device", 2048, 8192, 38\r\nOther, 512, 1024, [N/A]\nInvalid, 42, 0, 3\nBad, , 8, 2\n');
  assert.deepEqual(rows, [
    { source: 'measured', name: 'Example, Device', usedGB: 2, totalGB: 8, pct: 25, utilizationPct: 38 },
    { source: 'measured', name: 'Other', usedGB: 0.5, totalGB: 1, pct: 50, utilizationPct: null },
  ]);
  assert.deepEqual(parseNvidiaSmi('No devices were found'), []);
});

test('system metrics coalesce, sample CPU deltas, expire and degrade to N/A without NVIDIA', async () => {
  let clock = 0, reads = 0, queries = 0;
  const sample = createMetricsSampler({
    system: { cpus: () => [{ times: { user: 25 * ++reads, idle: 75 * reads } }],
      totalmem: () => 8 * 1024 ** 3, freemem: () => 2 * 1024 ** 3 },
    now: () => clock, wait: async () => {},
    query: async () => {
      if (++queries > 1) throw new Error('ENOENT');
      return 'Small, 100, 1024, 10\nBusy, 7600, 8192, 87';
    },
  });
  const [one, two] = await Promise.all([sample(), sample()]);
  assert.equal(one, two);
  assert.equal(one.cpu.pct, 25);
  assert.deepEqual(one.ram, { source: 'measured', usedGB: 6, totalGB: 8, pct: 75 });
  assert.equal(one.gpu.name, 'Busy');
  clock = METRICS_TTL_MS - 1;
  assert.equal(await sample(), one);
  assert.equal(reads, 2);
  assert.equal(queries, 1);
  clock++;
  const missing = await sample();
  assert.equal(queries, 2);
  assert.equal(missing.gpu.source, 'unknown');
  assert.equal(missing.gpu.pct, null);
  assert.deepEqual(missing.gpus, []);
  const html = renderSystemMetrics(one, String);
  assert.match(html, /data-level="critical"/);
  assert.match(html, /GPU 87%/);
  assert.match(renderSystemMetrics({ gpu: { ...one.gpu, pct: 78 } }, String), /data-level="warning"/);
  assert.match(renderSystemMetrics(missing, String), /VRAM.*N\/A/);
});

test('HM-12 preserves measured zero and estimated resets, and renders no widths for unknown data', async () => {
  assert.equal(completionReading(0, 0), null);
  assert.equal(completionReading(0, 3), 0);
  assert.equal(completionReading(1, 4), 25);
  assert.equal(completionReading(4, 1), null);
  assert.deepEqual(quotaReading({ weeklyPct: 0 }), { source: 'measured', width: 0, text: '0%' });
  assert.deepEqual(quotaReading({ weeklyPct: 0, telemetry: { weekly: 'estimated' } }),
    { source: 'estimated', width: 0, text: '0% est.' });
  for (const provider of [{}, { weeklyPct: null }, { weeklyPct: NaN }, { weeklyPct: 90, telemetry: { weekly: 'unknown' } }]) {
    assert.deepEqual(quotaReading(provider), { source: 'unknown', width: null, text: 'N/A' });
  }
  const sample = await createMetricsSampler({ system: { cpus: () => [] }, wait: async () => {}, query: async () => '' })();
  const html = renderSystemMetrics(sample, String);
  assert.equal((html.match(/N\/A/g) || []).length, 3);
  assert.doesNotMatch(html, /width:|hm-metric-track/);
});

test('Gen 1 and 2 keep Quick Dispatch closed until requested and preserve the draft and focus', () => {
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8').replaceAll('\r\n', '\n');
  const fn = name => {
    const start = source.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n}', start) + 2);
  };
  const payload = { systemMetrics: { cpu: { source: 'measured', pct: 42 } }, dispatchQueue: { queuedCount: 1 } };
  let focused, html;
  const draft = { model: 'private', effort: 'high', prompt: 'Check <limits> & tests' };
  const context = vm.createContext({
    getBrandStatus: () => ({}), renderBrandBeeSvg: () => '', ICONS: {}, activeNav: 'project',
    projectSubTab: 'overview', dispatchOpen: false, openDropdownId: null, navigator: { platform: 'Win32' },
    dispatchDraft: draft, dispatchStatus: '', busy: false, rolesConfig: { orchestrationMode: 'pipeline' },
    usage: { providers: [{ id: 'private', name: 'Lab' }, { id: 'offline', installed: false }] },
    renderQuickDispatch, renderSystemMetrics, esc, modelDotColor: () => '#111',
    renderCustomDropdown: ({ options }) => {
      assert.deepEqual(options.map(o => o.value), ['auto', 'private']);
      return '<button>Lab</button>';
    },
    payload, document: { querySelector: id => ({ focus: () => { focused = id; }, scrollIntoView() {} }) },
    render: () => { html = context.renderProjectSubTabs(2, 3) + context.composer(); },
  });
  const start = source.indexOf('const quickDispatchHtml =');
  assert.ok(start >= 0);
  const composer = source.slice(start, source.indexOf('\n\n', start));
  vm.runInContext(['renderSidebar', 'renderProjectSubTabs', 'toggleDispatch'].map(fn).join('\n') +
    '\nfunction composer() { ' + composer + '\nreturn quickDispatchHtml; }', context);
  const sidebar = context.renderSidebar({});
  assert.match(sidebar, /hm-sidebar-foot">\s*<section class="hm-system-metrics"[^]*?42%[^]*?<\/section>\s*<button[^>]*data-nav="models"/);
  assert.match(source, /!showSidebar \? renderSystemMetrics\(payload\?\.systemMetrics, esc, true\)/);
  assert.match(source, /\$\{subTabsHtml\}\s*\$\{quickDispatchHtml\}/);
  context.render();
  assert.doesNotMatch(html, /id="qd-prompt"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-keyshortcuts="Control\+Shift\+K Meta\+Shift\+K"/);
  context.toggleDispatch();
  assert.equal(focused, '#qd-prompt');
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /data-action="qd-queue"/);
  context.toggleDispatch();
  assert.equal(focused, '.hm-qd-toggle');
  assert.doesNotMatch(html, /id="qd-prompt"/);
  context.toggleDispatch();
  assert.match(html, /value="Check &lt;limits&gt; &amp; tests"/);
  assert.match(html, /data-effort="high"\s*aria-pressed="true"/);
});

test('quota confidence follows real files and missing CLI capability wins over normal priority', () => {
  const now = Date.now();
  const expired = Math.floor(now / 1000) - 100;
  put('claude_rate_limits.json', { weeklyPct: 42, fiveHourPct: 98, fiveHourResetsAt: expired });
  const snapshot = usage.buildUsageSnapshot(now, {
    platform: { codex: { installed: false }, claude: { installed: true, ready: false } }, cliCapabilities: {},
  });
  const provider = snapshot.providers.find(p => p.quotaPool === 'claude');
  assert.equal(provider.telemetry.weekly, 'measured');
  assert.equal(provider.telemetry.fiveHour, 'estimated');
  assert.equal(provider.fiveHourPct, 0);
  assert.equal(provider.available, false);
  for (const route of Object.values(snapshot.routes)) {
    if (route.ok) assert.equal(snapshot.providers.find(p => p.id === route.provider).available, true);
  }
  const unknown = snapshot.providers.find(p => p.quotaPool === 'codex');
  assert.equal(unknown.telemetry.weekly, 'unknown');
  assert.equal(unknown.telemetry.fiveHour, 'unknown');
});

test('a terminated writer cannot commit a partial board or create a first attempt trail', sqlite, () => {
  const queue = file('dispatch_queue.json'), trails = file('attempt_trails.json');
  writeStore(queue, { count: 1 });
  const body = [
    "import { withStateTransaction, writeStore } from './lib/state_db.mjs';",
    'const [queue, trails] = process.argv.slice(1);',
    'withStateTransaction(queue, () => {',
    '  writeStore(queue, {count: 2}); writeStore(trails, {count: 1}); process.exit(17);',
    '});',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', body, queue, trails],
    { cwd: root, encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.equal(result.status, 17, result.stderr);
  assert.equal(readStore(queue).count, 1);
  assert.equal(stateRevision(queue), 1);
  assert.equal(readStore(trails), null);
  assert.equal(stateRevision(trails), 0);
  assert.equal(json('dispatch_queue.json').count, 1);
});

test('a first mirror interrupted between rename and SQL commit cannot become committed by import', sqlite, () => {
  const filePath = put('dispatch_queue.json', { count: 5 });
  const code = [
    "import fs from 'node:fs';",
    "import { withStateTransaction, readStore, writeStore } from './lib/state_db.mjs';",
    'const target = process.argv[1], rename = fs.renameSync;',
    'fs.renameSync = (from, to) => { rename(from, to); if (to === target) process.exit(17); };',
    'withStateTransaction(target, () => writeStore(target, {count: readStore(target).count + 1}));',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code, filePath], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  assert.equal(result.status, 17, result.stderr);
  assert.equal(json('dispatch_queue.json').count, 6);
  assert.equal(stateRevision(filePath), 0);
  assert.equal(readStore(filePath).count, 5);
  assert.equal(json('dispatch_queue.json').count, 5);
  assert.equal(stateRevision(filePath), 1);
  assert.ok(!fs.existsSync(filePath + '.pending'));
});

test('END NOW remains effective without either protocol or board JSON mirror', sqlite, async () => {
  const { readProtocolState } = await import('../hooks/protocol_gate.mjs');
  const { readWorkerProtocol } = await import('../lib/execution_policy.mjs');
  swarm.setSwarmProtocol('end_now', 'test', { killProcesses: false });
  for (const name of ['cli_swarm_state.json', 'protocol.json']) fs.unlinkSync(file(name));
  assert.equal(readProtocolState().protocol, 'end_now');
  assert.equal(readWorkerProtocol().protocol, 'end_now');
  assert.equal(swarm.readSwarmState().protocol, 'end_now');
});

test('automatic routing skips an offline builder and an explicitly assigned pipeline reports the block', () => {
  const state = usage.readUsageState();
  const builder = state.workflow.stages.builder;
  state.providers[builder].priority = 'BURN';
  state.providers[builder].available = false;
  usage.writeUsageState(state);
  const route = usage.routeRole('worker', Date.now(), { cliOnly: true });
  assert.ok(route.ok);
  assert.notEqual(route.provider, builder);
  const result = pipeline.runPipeline({ task: 'Test routing', dryRun: true });
  assert.equal(result.stages.find(stage => stage.key === 'iterator').provider, builder);
  assert.equal(result.log.find(stage => stage.stage === 'iterator').status, 'blocked');
});

test('custom driver metadata and legacy role edits survive successive saves in either format', () => {
  const custom = { name: 'Partner', modelId: 'tenant/vNext', vendor: 'Studio',
    cliDriver: 'PartnerBridge', quotaPool: 'Tenant/One', effort: 'precise' };
  const { provider } = usage.addCustomProvider(custom);
  const mirror = json('usage_state.json');
  const initial = mirror.workflow.stages.builder;
  mirror.workflow.roles.worker = provider.id;
  put('usage_state.json', mirror);
  const state = usage.readUsageState();
  assert.equal(state.workflow.stages.builder, provider.id);
  for (const [key, value] of Object.entries(custom)) assert.equal(state.providers[provider.id][key], value);
  const next = json('usage_state.json');
  next.workflow.stages.builder = initial;
  put('usage_state.json', next);
  assert.equal(usage.readUsageState().workflow.roles.worker, initial);
});
