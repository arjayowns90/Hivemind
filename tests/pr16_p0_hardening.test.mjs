import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { setTimeout as delay } from 'node:timers/promises';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hm16-'));
const fixture = path.join(scratch, 'worker.mjs');
const prompt = path.join(scratch, 'input.txt');
const binary = process.platform === 'win32' ? path.join(scratch, 'worker.cmd') : fixture;
fs.writeFileSync(prompt, 'Review the test fixture');
fs.writeFileSync(fixture, `#!/usr/bin/env node
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args.includes('--help')) process.exit(0);
const file = args.includes('--mcp-config') ? args[args.indexOf('--mcp-config') + 1] : args.at(-1)?.match(/file at "([^"]+)"/)?.[1];
fs.writeFileSync(process.env.CAPTURE, JSON.stringify({
  args, file, text: file && fs.readFileSync(file, 'utf8'), pid: process.pid,
}));
if (process.env.HOLD === '1') setInterval(() => {}, 1000);
else console.log(JSON.stringify({ type: 'result', result: 'Reviewed' }));
`, { mode: 0o700 });
if (binary !== fixture) fs.writeFileSync(binary, '@echo off\r\nnode "%~dp0\\worker.mjs" %*\r\n');
for (const key of ['HIVEMIND_SWARM_STATE_PATH', 'CLI_SWARM_STATE', 'HIVEMIND_USAGE_STATE_PATH',
  'HIVEMIND_BROWSER_USAGE_PATH', 'HIVEMIND_CLAUDE_LIMITS_PATH', 'ANTIGRAVITY_WORKSPACE', 'HIVEMIND_WORKSPACE_DIR']) {
  delete process.env[key];
}
Object.assign(process.env, {
  HIVEMIND_TEST: '1', HIVEMIND_CONFIG_DIR: scratch, ANTIGRAVITY_BRAIN_DIR: path.join(scratch, 'brain'),
  HIVEMIND_CODEX_PATH: binary, HIVEMIND_CLAUDE_PATH: binary, HIVEMIND_CHROME_PATH: process.execPath,
  HIVEMIND_CODEX_SESSIONS_DIR: path.join(scratch, 'sessions'), CODEX_HOME: path.join(scratch, 'codex'),
  HIVEMIND_CLAUDE_JSON_PATH: path.join(scratch, 'claude.json'),
});
const swarm = await import('../lib/swarm_core.mjs');
const usage = await import('../lib/usage_core.mjs');
const settings = await import('../lib/settings_store.mjs');
const projects = await import('../lib/project_store.mjs');
const queue = await import('../lib/pipeline_core.mjs');
const paths = await import('../lib/paths.mjs');
const { withStateLock } = await import('../lib/state_lock.mjs');
const { isPidAlive } = await import('../lib/process_control.mjs');
const { buildExecutionPolicy } = await import('../lib/execution_policy.mjs');
const { findWindowsCodexBinary } = await import('../lib/platform_probe.mjs');

let cfg;
test.beforeEach(() => {
  cfg = fs.mkdtempSync(path.join(scratch, 'case-'));
  process.env.HIVEMIND_CONFIG_DIR = cfg;
  process.env.CAPTURE = path.join(cfg, 'captured.json');
});
test.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const find = (id, state = swarm.readSwarmState()) => state.bees.find((b) => b.id === id);
const env = (extra = {}) => ({ ...process.env, TEMP: cfg, TMP: cfg, TMPDIR: cfg, ...extra });
const workerArgs = (provider, tracked, id, flags = []) => [
  tracked ? 'run_bee.mjs' : 'run_' + provider + '_worker.mjs',
  ...(tracked ? ['--provider', provider, '--id', id, '--prompt', 'Review the test fixture', '--no-sol-loop'] : ['--prompt-file', prompt]),
  '--log', path.join(cfg, id + '.log'), '--cwd', cfg, '--read-only', '--effort', 'max', ...flags,
];
const run = (argv) => spawnSync(process.execPath, argv, {
  cwd: root, env: env(), encoding: 'utf8', timeout: 15_000, windowsHide: true,
});

function verifyReadOnly(provider, args) {
  for (const bad of ['--dangerously-bypass-approvals-and-sandbox', '--dangerously-skip-permissions', 'bypassPermissions']) {
    assert.ok(!args.includes(bad), JSON.stringify(args));
  }
  if (provider === 'codex') {
    assert.equal(args[args.indexOf('-s') + 1], 'read-only');
    assert.ok(args.includes('--ephemeral'));
  } else {
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'plan');
    assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob');
    assert.ok(args.includes('--strict-mcp-config'));
  }
}

test('HM-01 immutable policy refuses unsupported or conflicting read-only adapters', () => {
  for (const provider of ['codex', 'claude']) {
    const policy = buildExecutionPolicy({ provider, readOnly: true, dangerouslyBypass: true });
    verifyReadOnly(provider, policy.args);
    assert.throws(() => policy.args.push('extra'), TypeError);
    assert.throws(() => { policy.readOnly = false; }, TypeError);
    assert.throws(() => buildExecutionPolicy({ provider, readOnly: true, model: '--dangerously-skip-permissions' }));
  }
  assert.throws(() => buildExecutionPolicy({ provider: 'unknown', readOnly: true }));
  assert.notEqual(run(workerArgs('claude', false, 'unsupported', ['--chrome'])).status, 0);
  assert.equal(fs.existsSync(process.env.CAPTURE), false);
  assert.ok(buildExecutionPolicy({ provider: 'codex' }).args.includes('workspace-write'));
});

for (const provider of ['codex', 'claude']) {
  test('HM-01 ' + provider + ' tracked and standalone runners enforce read-only before spawn', () => {
    const names = new Set();
    for (const tracked of [false, true, true]) {
      const result = run(workerArgs(provider, tracked, 'review-' + names.size,
        provider === 'codex' ? ['--dangerously-bypass'] : []));
      assert.equal(result.status, 0, result.stderr || result.error?.message);
      const { args, file, text } = readJson(process.env.CAPTURE);
      verifyReadOnly(provider, args);
      if (tracked) {
        assert.match(path.basename(file), /^hivemind_[a-f0-9]{24}\.(json|txt)$/);
        assert.equal(fs.existsSync(file), false, 'temporary worker file leaked');
        if (provider === 'claude') assert.deepEqual(JSON.parse(text), { mcpServers: {} });
        else assert.equal(text, 'Review the test fixture');
        names.add(file);
      }
    }
    assert.equal(names.size, 2);
  });
}

test('HM-02 lease aging, live PID, fresh logs and project-scoped NORMAL slots', () => {
  const a = swarm.addProject({ name: 'A lease' }).project.id;
  const b = swarm.addProject({ name: 'B live' }).project.id;
  swarm.setSwarmProtocol('normal');
  const now = Date.now();
  const old = new Date(now - 600_000).toISOString();
  const fresh = path.join(cfg, 'progress.log');
  fs.writeFileSync(fresh, 'progress');
  swarm.upsertBee({ id: 'peer', status: 'working', pid: process.pid, lastHeartbeatAt: old }, b);
  swarm.switchProject(a);
  swarm.upsertBee({ id: 'lost', pid: null, status: 'working', lastHeartbeatAt: old });
  swarm.upsertBee({ id: 'log', pid: null, status: 'working', lastHeartbeatAt: old, log: fresh }, b);
  swarm.reconcileDeadBees(null, { nowMs: now, timeoutMs: 1_000_000 });
  assert.equal(find('lost').status, 'stale');
  assert.equal(swarm.resolveSwarmDispatch(a).availableWorkerSlots, 1);
  const state = swarm.readSwarmState();
  assert.equal(find('lost', state).status, 'lost');
  assert.ok(find('lost', state).endedAt);
  assert.equal(swarm.resolveSwarmDispatch(b).availableWorkerSlots, 0);
  assert.ok(state.projects[b].bees.every((bee) => bee.status === 'working'));
  swarm.upsertBee({ id: 'new', status: 'working', pid: null });
  assert.ok(Date.parse(find('new').lastHeartbeatAt));
  assert.equal(swarm.resolveSwarmDispatch(a).availableWorkerSlots, 0);
  assert.equal(swarm.buildSwarmSnapshot().global.counts.lost, 1);
});

test('HM-02 a dead PID expires on every platform, while a renewed lease survives', () => {
  const { pid } = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  assert.ok(pid > 0 && !isPidAlive(pid));
  const old = new Date(Date.now() - 600_000).toISOString();
  for (const id of ['gone', 'renewed']) swarm.upsertBee({ id, pid, lastHeartbeatAt: old });
  swarm.upsertBee({ id: 'renewed', status: 'working', pid: null });
  swarm.reconcileDeadBees();
  assert.equal(find('gone').status, 'lost');
  assert.equal(find('renewed').status, 'working');
});

test('HM-02 heartbeat-only updates renew stale leases using the configured timeout', (t) => {
  const oldTimeout = process.env.HIVEMIND_HEARTBEAT_TIMEOUT_MS;
  t.after(() => {
    if (oldTimeout == null) delete process.env.HIVEMIND_HEARTBEAT_TIMEOUT_MS;
    else process.env.HIVEMIND_HEARTBEAT_TIMEOUT_MS = oldTimeout;
  });
  process.env.HIVEMIND_HEARTBEAT_TIMEOUT_MS = '20000';
  const now = Date.now();
  swarm.upsertBee({ id: 'remote', pid: null, lastHeartbeatAt: now - 12_000 });
  swarm.reconcileDeadBees(null, { nowMs: now });
  assert.equal(find('remote').status, 'stale');
  swarm.upsertBee({ id: 'remote', lastHeartbeatAt: new Date(now).toISOString() });
  swarm.reconcileDeadBees(null, { nowMs: now + 9000 });
  assert.equal(find('remote').status, 'working');
  swarm.reconcileDeadBees(null, { nowMs: now + 20_000 });
  assert.equal(find('remote').status, 'lost');
});

test('HM-02 NORMAL admission is checked at spawn even with a manual SAVE override', () => {
  swarm.registerWorkspaceProject(cfg);
  swarm.setSwarmProtocol('normal');
  swarm.upsertBee({ id: 'occupied', status: 'working', pid: process.pid });
  const result = run(workerArgs('codex', true, 'second', ['--force-manual']));
  assert.equal(result.status, 3, result.stderr);
  assert.match(result.stderr, /slot is occupied/);
  assert.equal(fs.existsSync(process.env.CAPTURE), false);
});

async function waitUntil(check, ms = 15_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) assert.fail('Timed out waiting for child process');
    await delay(20);
  }
}

function startNode(argv, extra = {}) {
  const child = spawn(process.execPath, argv, {
    cwd: root, env: env(extra), stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
  });
  let stderr = '';
  child.stderr.on('data', (s) => { stderr += s; });
  const closed = once(child, 'close').then(([code]) => ({ code, stderr }));
  return { child, closed };
}

test('HM-03 12 simultaneous processes preserve SAVE/BURN, worker upserts, attempts, roles, projects and dispatches', { timeout: 90_000 }, async (t) => {
  const ids = Array.from({ length: 12 }, (_, i) => usage.addCustomProvider({ name: 'Fixture ' + i }).provider.id);
  const board = swarm.readSwarmState().activeProjectId;
  const code = `
    import fs from 'node:fs';
    import path from 'node:path';
    import { setProviderPriority } from './lib/usage_core.mjs';
    import { upsertBee, upsertAttempt } from './lib/swarm_core.mjs';
    import { patchRolesConfig } from './lib/settings_store.mjs';
    import { selectProject } from './lib/project_store.mjs';
    import { enqueueDispatch } from './lib/pipeline_core.mjs';
    import { setTimeout as delay } from 'node:timers/promises';
    const { HIVEMIND_CONFIG_DIR: dir, ID: id, INDEX, BOARD } = process.env;
    const folder = path.join(dir, id);
    fs.mkdirSync(folder);
    const start = Date.now();
    while (!fs.existsSync(path.join(dir, 'go'))) {
      if (Date.now() - start > 30000) throw new Error('Barrier timeout');
      await delay(5);
    }
    for (let round = 0; round < 4; round++) {
      setProviderPriority(id, Number(INDEX) % 2 ? 'SAVE' : 'BURN');
      upsertBee({ id: id + '-' + round, status: 'working', pid: null }, BOARD);
    }
    upsertAttempt('shared', { attempt: { note: id, status: 'done' } });
    patchRolesConfig({ orchestrationMode: 'swarm' }, { projectId: id });
    selectProject(folder);
    enqueueDispatch({ prompt: id });
  `;
  const workers = ids.map((id, i) => startNode(['--input-type=module', '-e', code], { ID: id, INDEX: String(i), BOARD: board }));
  t.after(() => workers.forEach(({ child }) => { if (child.exitCode == null) child.kill(); }));
  await waitUntil(() => ids.every((id) => fs.existsSync(path.join(cfg, id))), 30_000);
  fs.writeFileSync(path.join(cfg, 'go'), '');
  const results = await Promise.all(workers.map((w) => w.closed));
  assert.deepEqual(results.filter((r) => r.code !== 0), []);
  const providers = readJson(paths.getStateWritePath()).providers;
  const bees = readJson(paths.getSwarmStateWritePath()).projects[board].bees;
  const roles = settings.loadRolesConfig().projectOverrides;
  assert.equal(bees.length, 48);
  for (const [i, id] of ids.entries()) {
    assert.equal(providers[id].priority, i % 2 ? 'SAVE' : 'BURN', id);
    for (let n = 0; n < 4; n++) assert.ok(bees.some((b) => b.id === id + '-' + n));
    assert.equal(roles[id].orchestrationMode, 'swarm');
  }
  assert.equal(Object.keys(readJson(paths.getProjectsPath()).trustedProjects).length, 12);
  assert.deepEqual(new Set(swarm.getAttemptTrail('shared').attempts.map((a) => a.note)), new Set(ids));
  assert.deepEqual(new Set(queue.readDispatchQueue().items.map((item) => item.prompt)), new Set(ids));
  assert.ok(!fs.readdirSync(cfg).some((name) => /\.lock|\.tmp-/.test(name)));
});

test('HM-03 locks recover dead owners and stale incomplete records, never live owners', () => {
  const file = paths.getStateWritePath();
  const lock = file + '.lock';
  const old = new Date(Date.now() - 60_000);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  fs.utimesSync(lock, old, old);
  assert.throws(() => withStateLock(file, () => {}, { timeoutMs: 10 }), /busy/);
  const { pid } = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  fs.writeFileSync(lock, JSON.stringify({ pid }));
  withStateLock(file, () => assert.equal(readJson(lock).pid, process.pid));
  fs.writeFileSync(lock, '{');
  fs.utimesSync(lock, old, old);
  withStateLock(file, () => assert.equal(readJson(lock).pid, process.pid));
  assert.equal(fs.existsSync(lock), false);
});

test('HM-03 a Windows delete-pending lock is retried without treating access denial as a dead owner', (t) => {
  const file = paths.getStateWritePath();
  const lock = file + '.lock';
  const { pid } = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  fs.writeFileSync(lock, JSON.stringify({ pid }));
  const open = fs.openSync;
  let attempts = 0;
  t.mock.method(fs, 'openSync', (target, flags, ...args) => {
    if (target === lock && flags === 'r' && attempts++ === 0) {
      const code = process.platform === 'win32' ? 'EPERM' : 'ENOENT';
      throw Object.assign(new Error('lock disappearing'), { code, syscall: 'open' });
    }
    return open(target, flags, ...args);
  });
  usage.setProviderPriority('codex', 'SAVE');
  assert.ok(attempts > 1);
  assert.equal(usage.readUsageState().providers.codex.priority, 'SAVE');
  assert.equal(fs.existsSync(lock), false);
});

test('HM-03 displaced owners cannot commit or unlock their successors', (t) => {
  const file = path.join(cfg, 'dispatch_queue.json');
  const original = fs.writeFileSync;
  const successor = { items: [{ id: 'committed' }] };
  t.mock.method(fs, 'writeFileSync', (target, ...args) => {
    original(target, ...args);
    if (String(target).startsWith(file + '.tmp-')) {
      original(file + '.lock', JSON.stringify({ pid: process.pid, token: 'new' }));
      original(file, JSON.stringify(successor));
    }
  });
  assert.throws(() => queue.enqueueDispatch({ prompt: 'late' }), /lock expired/);
  assert.deepEqual(readJson(file), successor);
  assert.equal(readJson(file + '.lock').token, 'new');
});

test('HM-09 all six stores quarantine corrupt originals without losing the bytes', (t) => {
  const messages = [];
  t.mock.method(console, 'error', (line) => messages.push(line));
  for (const [file, recover] of [
    ['usage_state.json', () => usage.setProviderPriority('codex', 'SAVE')],
    ['cli_swarm_state.json', () => swarm.upsertBee({ id: 'new' })],
    ['protocol.json', () => swarm.setSwarmProtocol('normal')],
    ['roles_config.json', () => settings.patchRolesConfig({ pipeline: { targetQualityScore: 9 } })],
    ['projects.json', () => projects.selectProject(cfg)],
    ['dispatch_queue.json', () => queue.enqueueDispatch({ prompt: 'new' })],
  ]) {
    const target = path.join(cfg, file);
    const broken = '{"recover":"private",';
    fs.writeFileSync(target, broken);
    recover();
    const quarantined = fs.readdirSync(cfg).find((name) => name.startsWith(file + '.corrupt.'));
    assert.match(quarantined, /\.corrupt\.\d+$/);
    assert.equal(fs.readFileSync(path.join(cfg, quarantined), 'utf8'), broken);
    assert.ok(messages.some((m) => m.includes(quarantined) && !m.includes('private')));
    assert.ok(readJson(target));
  }
});

test('HM-09 a failed atomic rename leaves the original data intact', (t) => {
  const file = paths.getStateWritePath();
  usage.setProviderPriority('codex', 'SAVE');
  const before = fs.readFileSync(file);
  const beforeFiles = fs.readdirSync(cfg).sort();
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disk error'), { code: 'EIO' }); });
  assert.throws(() => usage.setProviderPriority('codex', 'BURN'), /disk error/);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.deepEqual(fs.readdirSync(cfg).sort(), beforeFiles);
  assert.equal(usage.readUsageState().providers.codex.priority, 'SAVE');
});

test('HM-04 END NOW persists first, stops all projects, verifies exit and fences late updates after resume', async (t) => {
  const a = swarm.addProject({ name: 'A cancelled' }).project.id;
  const b = swarm.addProject({ name: 'B cancelled' }).project.id;
  const live = startNode(['-e', 'setInterval(() => {}, 1000)']);
  t.after(() => { if (live.child.exitCode === null) live.child.kill(); });
  const pid = live.child.pid;
  swarm.upsertBee({ id: 'running', status: 'working', pid }, a);
  swarm.upsertBee({ id: 'queued', status: 'queued' }, b);
  swarm.upsertBee({ id: 'finished', status: 'done' }, b);
  swarm.upsertBee({ id: 'remote', status: 'working', pid: null }, b);
  assert.ok(isPidAlive(pid));
  const rename = fs.renameSync;
  const snapshots = [];
  t.mock.method(fs, 'renameSync', (source, target) => {
    rename(source, target);
    if (target === paths.getSwarmStateWritePath()) {
      snapshots.push([readJson(paths.getProtocolWritePath()).protocol, readJson(target).projects[a].bees[0].status]);
    }
  });
  const result = swarm.setSwarmProtocol('end_now');
  assert.deepEqual(snapshots[0], ['end_now', 'cancelling']);
  assert.equal(isPidAlive(pid), false);
  assert.deepEqual(result.killedPids, [pid]);
  assert.deepEqual(new Set(result.stoppedIds), new Set(['running', 'queued', 'remote']));
  assert.equal(find('finished').status, 'done');
  assert.throws(() => swarm.retryBee('queued'), /cancelled/);
  swarm.upsertBee({ id: 'running', status: 'done' }, a);
  swarm.upsertBee({ id: 'remote', status: 'working' }, b);
  swarm.upsertAttempt('running', { verdict: { status: 'approved', score: 10 }, completion: { completed: true } });
  assert.equal(swarm.getAttemptTrail('running').completion.completed, false);
  swarm.setSwarmProtocol('normal');
  swarm.upsertBee({ id: 'queued', status: 'done' }, b);
  assert.equal(find('queued').status, 'stopped');
  assert.equal(find('remote').status, 'stopped');
  assert.equal(swarm.readSwarmState().projects[a].bees[0].status, 'stopped');
  assert.equal(swarm.retryBee('queued').bee.status, 'queued');
  await live.closed;
});

test('HM-04 the stop signal reaches polling runners while a board transaction is blocked', async (t) => {
  swarm.setSwarmProtocol('normal');
  swarm.upsertBee({ id: 'waiting', status: 'working' });
  const lock = paths.getSwarmStateWritePath() + '.lock';
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }), { flag: 'wx' });
  const setter = startNode(['hive_cli.mjs', 'set-protocol', 'end_now']);
  t.after(() => { if (setter.child.exitCode === null) setter.child.kill(); });
  try {
    await waitUntil(() => readJson(paths.getProtocolWritePath()).protocol === 'end_now', 5000);
    assert.equal(readJson(paths.getSwarmStateWritePath()).bees[0].status, 'working');
  } finally {
    fs.unlinkSync(lock);
  }
  assert.equal((await setter.closed).code, 0);
  assert.equal(find('waiting').status, 'stopped');
});

test('HM-04 a live protected PID is never reported killed or stopped', () => {
  swarm.upsertBee({ id: 'protected', pid: process.pid, status: 'working' });
  const pending = swarm.setSwarmProtocol('end_now', '', { killProcesses: false });
  assert.deepEqual(pending.cancellingIds, ['protected']);
  assert.deepEqual(pending.stoppedIds, []);
  const failed = swarm.setSwarmProtocol('end_now');
  assert.deepEqual(failed.killFailedIds, ['protected']);
  assert.deepEqual(failed.killedPids, []);
  assert.deepEqual(failed.stoppedIds, []);
  assert.equal(find('protected').endedAt, null);
  swarm.upsertBee({ id: 'protected', status: 'done' });
  assert.equal(swarm.buildSwarmSnapshot().failedQueued[0].status, 'kill_failed');
});

test('HM-04 --force-manual overrides SAVE for one task only and never bypasses a paused protocol', () => {
  usage.setProviderPriority('codex', 'SAVE');
  const args = workerArgs('codex', true, 'manual');
  assert.notEqual(run(args).status, 0);
  assert.equal(run([...args, '--force-manual']).status, 0);
  assert.equal(usage.readUsageState().providers.codex.priority, 'SAVE');
  assert.notEqual(run(args).status, 0);
  fs.unlinkSync(process.env.CAPTURE);
  for (const mode of ['wind_down', 'end_now']) {
    swarm.setSwarmProtocol(mode);
    for (const [provider, tracked] of [['codex', true], ['codex', false], ['claude', false]]) {
      const result = run(workerArgs(provider, tracked, 'blocked', ['--force-manual']));
      assert.equal(result.status, tracked ? 3 : 2, result.stderr);
      assert.equal(fs.existsSync(process.env.CAPTURE), false);
    }
  }
});

test('HM-04 END NOW prevents new pipeline work and claims without deleting queued prompts', () => {
  const item = queue.enqueueDispatch({ prompt: 'process on resume' });
  swarm.setSwarmProtocol('end_now');
  assert.throws(() => queue.markDispatch(item.id, 'claimed'), /paused/);
  assert.equal(queue.runPipeline({ task: 'blocked' }).status, 'paused');
  assert.equal(fs.existsSync(path.join(cfg, 'pipeline_runs')), false);
  swarm.setSwarmProtocol('normal');
  assert.equal(queue.markDispatch(item.id, 'claimed').status, 'claimed');
});

test('HM-04 an immediate resume cannot hide END NOW from a polling worker', { timeout: 25_000 }, async (t) => {
  const { child, closed } = startNode(workerArgs('codex', false, 'brief'), { HOLD: '1' });
  let pid;
  t.after(() => {
    if (pid && isPidAlive(pid)) process.kill(pid, 'SIGKILL');
    if (child.exitCode === null) child.kill();
  });
  await waitUntil(() => fs.existsSync(process.env.CAPTURE) && fs.statSync(process.env.CAPTURE).size);
  pid = readJson(process.env.CAPTURE).pid;
  swarm.setSwarmProtocol('end_now');
  swarm.setSwarmProtocol('normal');
  assert.equal((await closed).code, 130);
  assert.equal(isPidAlive(pid), false);
});

for (const [provider, tracked] of [['codex', true], ['codex', false], ['claude', false]]) {
  const runner = tracked ? 'run_bee' : 'run_' + provider + '_worker';
  test('HM-04 ' + runner + ' sees a protocol-only END NOW mid-run even with manual override', { timeout: 25_000 }, async (t) => {
    const { child, closed } = startNode(workerArgs(provider, tracked, 'active', ['--force-manual']), { HOLD: '1' });
    let pid;
    t.after(() => {
      if (pid && isPidAlive(pid)) process.kill(pid, 'SIGKILL');
      if (child.exitCode === null) child.kill();
    });
    await waitUntil(() => fs.existsSync(process.env.CAPTURE) && fs.statSync(process.env.CAPTURE).size);
    pid = readJson(process.env.CAPTURE).pid;
    assert.ok(isPidAlive(pid));
    paths.writeJsonAtomic(paths.getProtocolWritePath(), { protocol: 'end_now' });
    const result = await closed;
    assert.equal(result.code, 130, result.stderr);
    assert.equal(isPidAlive(pid), false);
    if (tracked) {
      assert.equal(find('active').status, 'stopped');
      assert.equal(fs.existsSync(readJson(process.env.CAPTURE).file), false);
    }
  });
}

test('HM-05 project score gates exact, partial and forced decisions across projects', () => {
  const strict = swarm.addProject({ name: 'Strict target' }).project.id;
  usage.updateWorkflowSettings({ projectId: strict, targetQualityScore: 9.5 });
  swarm.upsertBee({ id: 'review', status: 'done' });
  assert.equal(swarm.recordNeonReview({ id: 'review', score: 9.49, verdict: 'approve' }).approved, false);
  assert.equal(swarm.recordNeonReview({ id: 'review', score: 9.5, verdict: 'approve' }).approved, true);
  assert.equal(swarm.recordNeonReview({ id: 'review', score: 8, verdict: 'approve', forceOverride: 'true' }).approved, false);
  assert.throws(() => swarm.upsertBee({ id: 'review', neonVerdict: 'approved', neonScore: 9 }), /targetQualityScore/);
  assert.equal(swarm.recordCarbonReview({ id: 'review', score: 9 }).bee.councilReviews[0].verdict, 'rework');
  const other = swarm.addProject({ name: 'Lower target' }).project.id;
  usage.updateWorkflowSettings({ projectId: other, targetQualityScore: 8 });
  swarm.upsertBee({ id: 'lower', status: 'done' });
  assert.equal(swarm.recordNeonReview({ id: 'lower', score: 8 }).approved, true);
  for (const score of [undefined, null, 9, 9.49, 11]) {
    assert.throws(() => swarm.upsertAttempt('review', { verdict: { status: 'approved', score } }), /targetQualityScore/);
  }
  const override = swarm.upsertAttempt('review', { verdict: { status: 'approved', score: 8, forceOverride: true } });
  assert.equal(override.verdict.forceOverride, true);
  assert.throws(() => swarm.upsertAttempt('review', { verdict: { score: 8.5 } }), /targetQualityScore/);
  assert.equal(swarm.getAttemptTrail('review').score, 8);
  swarm.switchProject(strict);
  assert.equal(swarm.buildSwarmSnapshot().failedQueued.find((b) => b.id === 'review').queenStatus, 'approved');
  assert.equal(swarm.recordNeonReview({ id: 'review', score: 7, forceOverride: true }).approved, true);
  assert.equal(find('review').forceOverride, true);
});

test('HM-05 CLI requires an explicit override and reports an honest review verdict', () => {
  usage.updateWorkflowSettings({ targetQualityScore: 10 });
  swarm.upsertBee({ id: 'cli-review', status: 'done' });
  const args = ['hive_cli.mjs', 'attempt', '--id', 'cli-review', '--verdict-status', 'approved', '--verdict-score', '9.9'];
  assert.match(run(args).stderr, /targetQualityScore/);
  assert.equal(run([...args, '--force-override']).status, 0);
  assert.equal(swarm.getAttemptTrail('cli-review').verdict.forceOverride, true);
});

test('HM-10 clear and prune retain failure status, evidence and timestamps', () => {
  swarm.upsertBee({ id: 'failure', status: 'failed', summary: 'exit 7', exitCode: 7 });
  const endedAt = find('failure').endedAt;
  assert.equal(swarm.clearFailedBees().cleared, 1);
  assert.equal(swarm.clearFailedBees().cleared, 0);
  swarm.pruneStaleBees();
  const bee = find('failure');
  assert.equal(bee.status, 'failed');
  assert.ok(bee.archivedFailure);
  assert.equal(bee.exitCode, 7);
  assert.equal(bee.summary, 'exit 7');
  assert.equal(bee.endedAt, endedAt);
  assert.equal(swarm.buildSwarmSnapshot().counts.finished, 0);
});

test('Gen 1 and Gen 2 shared worker labels distinguish stale, lost, pending and failed stops', () => {
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'app/dist/panel.html'), 'utf8');
  const functions = ['approvalGate', 'statusDisplay', 'isIssueWorker'].map((name) =>
    source.match(new RegExp('^function ' + name + '\\([^]*?^}', 'm'))[0]);
  const { display, issue } = vm.runInNewContext(functions.join('\n') + '\n({ display: statusDisplay, issue: isIssueWorker })');
  for (const [status, label] of [['stale', 'Stale'], ['lost', 'Lost'], ['cancelling', 'Cancelling'], ['kill_failed', 'Stop failed']]) {
    assert.equal(display({ status, approvalScore: 10 })[1], label);
    assert.equal(issue({ status }), status !== 'stale');
    assert.ok(html.includes(label));
  }
  assert.equal(display({ status: 'failed', archivedFailure: true })[1], 'Archived');
  assert.equal(display({ status: 'done', approvalVerdict: 'approve', approvalScore: 9 }, 9.5)[1], 'Denied');
});

test('Windows Codex discovery checks all full installations before sandbox copies, including PATH order', () => {
  const file = (...parts) => {
    const target = path.join(cfg, ...parts);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '');
    return target;
  };
  const sandbox = file('.codex', '.sandbox-bin', 'codex.exe');
  const extra = file('other', 'codex.exe');
  const resolve = (paths = []) => findWindowsCodexBinary({
    home: cfg, localApp: cfg, appData: cfg, override: sandbox,
    search: (_, accept) => paths.find(accept),
  });
  assert.equal(resolve(), sandbox);
  assert.equal(resolve([sandbox, extra]), extra);
  const npm = file('npm', 'codex.cmd');
  assert.equal(resolve(), npm);
  const full = file('OpenAI', 'Codex', 'bin', 'codex.exe');
  assert.equal(resolve([sandbox]), full);
});
