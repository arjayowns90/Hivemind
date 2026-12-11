// node --test tests/pr13.test.mjs   (isolated HIVEMIND_CONFIG_DIR; never touches real user data)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { formatModelDisplayName } from '../app/src/bee_status.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-pr13-'));
process.env.HIVEMIND_CONFIG_DIR = cfg;
const env = { ...process.env, HIVEMIND_CONFIG_DIR: cfg };
const cli = (...a) => execFileSync(process.execPath, [path.join(root, 'hive_cli.mjs'), ...a], { env, cwd: root, encoding: 'utf8' });
test.after(() => fs.rmSync(cfg, { recursive: true, force: true }));

const scout = await import('../lib/scout_core.mjs');
const core = await import('../lib/usage_core.mjs');
const pipe = await import('../lib/pipeline_core.mjs');
const settings = await import('../lib/settings_store.mjs');
const swarm = await import('../lib/swarm_core.mjs');

test('rail bees default on, persist a disabled value, and reset with either UI profile', async () => {
  const { normalizeUiPrefs } = await import('../app/src/settings_unified.js');
  const { getUiPrefsPath } = await import('../lib/paths.mjs');
  assert.equal(settings.loadUiPrefs().railBees, true);
  assert.equal(normalizeUiPrefs({}).railBees, true);
  assert.equal(normalizeUiPrefs({ railBees: false }).railBees, false);
  assert.equal(normalizeUiPrefs({ railBees: 'false' }).railBees, true);
  fs.writeFileSync(getUiPrefsPath(), JSON.stringify({ railBees: 'false' }));
  assert.equal(settings.loadUiPrefs().railBees, true);
  assert.throws(() => settings.patchUiPrefs({ railBees: 'false' }), /Invalid uiPrefs\.railBees/);
  for (const profile of ['gen1', 'gen2']) {
    assert.equal(settings.patchUiPrefs({ railBees: false }).railBees, false);
    assert.equal(settings.loadUiPrefs().railBees, false);
    assert.equal(settings.applyUiProfile(profile).railBees, true);
    assert.equal(settings.loadUiPrefs().railBees, true);
  }
});

test('the built panel keeps Nano Banana view transitions and gives the Quota Rail its own bee layer', () => {
  const html = fs.readFileSync(path.join(root, 'app/dist/panel.html'), 'utf8');
  assert.match(html, /Quota Rail Bee Swarm/);
  assert.match(html, /data-pref-key=\\?"railBees/);
  assert.match(html, /Buzzing HiveMind bees push and pull the Quota Rail/);
  assert.match(html, /hm-rail-wave-canvas/);
  assert.doesNotMatch(html, /hm-rail-panel-wave-canvas/);
  assert.match(html, /hm-stage-wave-canvas/);
});

test('Quota Rail slides with full-opacity bees from off-screen entry to off-screen exit', () => {
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const railSource = source.slice(source.indexOf('const RAIL_BEE_COUNT'), source.indexOf('// --- v3.8.1 Inspector Scrim Mode-Switch'));
  const frames = new Map();
  const canvases = [];
  const stamps = [];
  const stateChanges = [];
  const slide = () => Number(element.style.transform?.match(/translate3d\(([^p]+)/)?.[1] || 0);
  const element = {
    style: {}, isConnected: true,
    getBoundingClientRect: () => ({ left: 800 + slide(), top: 0, width: 300, height: 500 }),
  };
  const uiPrefs = { railBees: true, dotWaveTransitions: false };
  const reducedMotionQuery = { matches: false };
  const viewport = { innerWidth: 1100, innerHeight: 500, devicePixelRatio: 2 };
  let nextFrame = 0;
  const toggle = vm.runInNewContext(`${railSource}\nrunRailBloomTransition`, {
    railCollapsed: false,
    uiPrefs,
    reducedMotionQuery,
    window: viewport,
    document: {
      querySelector: () => element,
      createElement: () => ({
        style: {}, setAttribute() {},
        getContext: () => ({ setTransform() {}, clearRect() {} }),
      }),
      body: { appendChild: (canvas) => canvases.push(canvas) },
    },
    requestAnimationFrame: (frame) => { frames.set(++nextFrame, frame); return nextFrame; },
    cancelAnimationFrame: (id) => frames.delete(id),
    saveRailCollapsed: (value) => stateChanges.push(value),
    render() {},
    waveBeesEnabled: () => uiPrefs.railBees,
    getRailBeeStampFrames: () => [['right-up', 'right-down'], ['left-up', 'left-down']],
    smoothstep: (start, end, t) => {
      const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
      return x * x * (3 - 2 * x);
    },
    drawHiveCanvasBee: (ctx, stamp, x, y) => stamps.push({ stamp, x, y, alpha: ctx.globalAlpha }),
  });
  const advance = (time, count = 12) => {
    assert.equal(frames.size, 1);
    const [[id, frame]] = frames;
    frames.delete(id);
    stamps.length = 0;
    frame(time);
    assert.equal(stamps.length, count);
    assert.ok(stamps.every(({ alpha }) => alpha === 1));
    return [...stamps];
  };

  toggle();
  assert.equal(slide(), 0);
  assert.ok(advance(0).every(({ x }) => x < -48));
  assert.equal(canvases.length, 1);
  const [canvas] = canvases;
  assert.equal(canvas.id, 'hm-rail-wave-canvas');
  assert.deepEqual(canvas.style, {
    left: '0px', top: '0px', pointerEvents: 'none', zIndex: '48',
    width: '1100px', height: '500px', display: 'block',
  });
  assert.deepEqual([canvas.width, canvas.height], [2200, 1000]);
  advance(145);
  assert.equal(slide(), 0);
  assert.ok(advance(230).every(({ x, stamp }) => Math.abs(x - (800 + slide())) < 12 && stamp.startsWith('right')));
  assert.ok(slide() > 0 && slide() < 300);
  advance(755);
  assert.equal(slide(), 300);
  assert.ok(advance(920).every(({ x }) => x > viewport.innerWidth + 48));

  toggle();
  assert.equal(slide(), 300);
  assert.ok(advance(1000).every(({ x, stamp }) => x > viewport.innerWidth + 32 && stamp.startsWith('left')));
  advance(1250);
  assert.ok(slide() > 0 && slide() < 300);
  advance(1663);
  assert.equal(slide(), 0);
  assert.ok(advance(1920).every(({ x, y }) => y < -48 || x < -48 || x > viewport.innerWidth + 48));
  assert.deepEqual(stateChanges, [true, false]);
  assert.deepEqual([canvas.style.display, canvas.width, canvas.height], ['none', 0, 0]);
  assert.equal(element.style.transform, '');
  assert.equal(frames.size, 0);

  toggle();
  advance(2000);
  const beforeReverse = advance(2310);
  const slideAtReversal = slide();
  toggle();
  assert.equal(slide(), slideAtReversal);
  assert.deepEqual(
    advance(2320).map(({ x, y }) => [x, y]),
    beforeReverse.map(({ x, y }) => [x, y]),
  );
  advance(3240);
  assert.deepEqual(stateChanges, [true, false]);

  uiPrefs.railBees = false;
  toggle();
  advance(3300, 0);
  advance(3480, 0);
  assert.ok(slide() > 0 && slide() < 300);
  advance(3660, 0);
  assert.equal(canvas.style.display, 'none');
  assert.deepEqual(stateChanges, [true, false, true]);
  reducedMotionQuery.matches = true;
  toggle();
  assert.equal(frames.size, 0);
  assert.deepEqual(stateChanges, [true, false, true, false]);
});

test('scout: prefilter cites verbatim lines and verifier catches fabrication', () => {
  const d = scout.buildScoutDigest({ files: [path.join(root, 'lib/scout_core.mjs')], query: 'verifyCitations mismatches', root });
  assert.ok(d.verification.total > 0);
  assert.equal(d.verification.accuracy, 1);
  const bad = d.digest.replace(/^([^:\n]+:\d+: )(.+)$/m, '$1$2 FAKE');
  assert.ok(scout.verifyCitations(bad, { root }).mismatches.length > 0);
});

test('scout: rejects traversal and nonempty digests without citations', () => {
  const outside = '../../../README.md';
  const firstLine = fs.readFileSync(path.join(root, 'README.md'), 'utf8').split(/\r?\n/)[0];
  const escaped = scout.verifyCitations(`${outside}:1: ${firstLine}`, { root: path.join(root, 'app/src/games') });
  assert.deepEqual(escaped, {
    total: 1, verified: 0, accuracy: 0,
    mismatches: [{ citation: `${outside}:1`, expected: '<outside-root>', got: firstLine }],
  });
  assert.deepEqual(scout.verifyCitations('Summary with no citation', { root }), {
    total: 0, verified: 0, accuracy: 0,
    mismatches: [{ citation: '<none>', expected: 'file:line: verbatim', got: 'no recognizable citations in digest' }],
  });
  assert.equal(scout.verifyCitations('', { root }).accuracy, 1);
});

test('scout: cache matches identical inputs and separates context, citations and root', () => {
  const cacheDir = path.join(cfg, 'sc');
  const options = { files: [path.join(root, 'lib/scout_core.mjs')], query: 'verifyCitations', root, cacheDir };
  const a = scout.buildScoutDigest(options);
  const b = scout.buildScoutDigest(options);
  assert.equal(a.cached, false);
  assert.equal(b.cached, true);
  const narrow = scout.buildScoutDigest({ ...options, context: 0 });
  assert.equal(narrow.cached, false);
  assert.ok(narrow.tokens < a.tokens);
  const withoutCitations = scout.buildScoutDigest({ ...options, citations: false });
  assert.equal(withoutCitations.cached, false);
  assert.equal(withoutCitations.verification, null);
  const nested = scout.buildScoutDigest({ ...options, root: path.join(root, 'lib') });
  assert.equal(nested.cached, false);
  assert.equal(nested.verification.accuracy, 1);
  assert.match(nested.digest, /^scout_core\.mjs:/);
});

test('scout skips out-of-root paths and links before reading or hashing their contents', (t) => {
  const workspace = fs.mkdtempSync(path.join(cfg, 'workspace-'));
  const sibling = `${workspace}-sibling`;
  fs.mkdirSync(sibling);
  const outside = path.join(sibling, 'outside.txt');
  fs.writeFileSync(outside, 'needle outside workspace');
  fs.writeFileSync(path.join(workspace, 'inside.txt'), 'needle inside workspace');
  fs.symlinkSync(sibling, path.join(workspace, 'linked'), 'junction');
  const escapedFiles = [outside, path.relative(workspace, outside), 'linked/outside.txt'];
  const options = { root: workspace, citations: false, cacheDir: path.join(cfg, 'containment-cache') };
  const read = fs.readFileSync;
  const reads = t.mock.method(fs, 'readFileSync', (file, ...args) => read(file, ...args));

  assert.deepEqual(scout.prefilterFiles(escapedFiles, ['needle'], options), []);
  assert.equal(scout.digestCacheKey(escapedFiles, 'needle', options), scout.digestCacheKey([], 'needle', options));
  const files = [...escapedFiles, 'inside.txt'];
  const digest = scout.buildScoutDigest({ ...options, files, query: 'needle' });
  assert.equal(digest.digest, 'inside.txt:1: needle inside workspace\n--');
  assert.deepEqual(digest.files, [path.join(workspace, 'inside.txt')]);
  const hit = scout.buildScoutDigest({ ...options, files: ['inside.txt'], query: 'needle' });
  assert.equal(hit.cached, true);
  assert.equal(hit.digest, digest.digest);
  const pathsRead = reads.mock.calls.map(({ arguments: [file] }) => file);
  assert.ok(pathsRead.includes(path.join(workspace, 'inside.txt')));
  assert.ok(pathsRead.every((file) => path.basename(file) !== 'outside.txt'));
});

test('workflow scout settings persist and normalize', () => {
  core.updateWorkflowSettings({ scout: { model: 'ollama-llama3', verbatimCitations: false } });
  const wf = core.readUsageState().workflow;
  assert.deepEqual(wf.scout, { model: 'ollama-llama3', verbatimCitations: false, summaryCache: true });
  core.updateWorkflowSettings({ scout: { model: 'bad;model!' } });
  assert.equal(core.readUsageState().workflow.scout.model, 'ollama-llama3');
  core.updateWorkflowSettings({ scout: { model: 'off' } });
  assert.equal(core.readUsageState().workflow.scout.model, 'off');
});

test('config unification: roles_config.pipeline mirrors usage_state workflow and heals drift', () => {
  settings.patchRolesConfig({ pipeline: { maxSelfLoopTries: 11, secondOpinion: false } });
  const r = pipe.syncPipelineConfigs();
  assert.ok(r.drift.includes('maxSelfLoopTries'));
  const wf = core.readUsageState().workflow;
  const mirror = settings.loadRolesConfig().pipeline;
  assert.equal(mirror.maxSelfLoopTries, wf.maxSelfLoopTries);
  assert.equal(mirror.scoutModel, wf.scout.model);
  assert.deepEqual(pipe.syncPipelineConfigs({ write: false }).drift, []);
});

test('run-pipeline resolves configured models without overriding and logs attempts', () => {
  core.updateWorkflowSettings({ scout: { model: 'gemini' } });
  const out = JSON.parse(cli('run-pipeline', '--task', 'where is verifyCitations', '--files', 'lib/scout_core.mjs'));
  const keys = out.stages.map((s) => s.key);
  assert.deepEqual(keys, ['scout', 'iterator', 'escalator', 'council', 'queen']);
  const wf = core.readUsageState().workflow;
  assert.equal(out.stages.find((s) => s.key === 'iterator').provider, wf.roles.worker);
  assert.equal(out.stages.find((s) => s.key === 'escalator').provider, wf.roles.escalation);
  assert.equal(out.log.find((l) => l.stage === 'scout').status, 'done');
  const trails = JSON.parse(fs.readFileSync(path.join(cfg, 'attempt_trails.json'), 'utf8'));
  assert.ok(JSON.stringify(trails).includes('Step 3 Review Council'));
});

test('pipeline and standalone Scout withhold excerpts when citation verification fails', () => {
  const cwd = fs.mkdtempSync(path.join(cfg, 'failed-citation-'));
  // A leading space in a filename cannot be parsed as a citation.
  const file = './ leading.mjs';
  fs.writeFileSync(path.join(cwd, file), 'needle');
  core.updateWorkflowSettings({ scout: { model: 'gemini', verbatimCitations: true } });
  const run = pipe.runPipeline({ task: 'needle', files: [file], cwd, runId: 'failed-citation' });
  assert.equal(run.log.find((entry) => entry.stage === 'scout').status, 'failed');
  assert.equal(run.scoutTokens, null);
  assert.equal(fs.existsSync(path.join(cfg, 'pipeline_runs', `${run.id}.scout.md`)), false);

  const result = spawnSync(process.execPath, [path.join(root, 'hive_cli.mjs'), 'scout', '--cwd', cwd, '--query', 'needle', '--files', file], {
    cwd: root, env, encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Scout digest rejected/);
});

test('reusing a CLI pipeline run ID in two projects keeps both manifests, digests and attempt trails', (t) => {
  const originalProject = swarm.readSwarmState().activeProjectId;
  t.after(() => swarm.switchProject(originalProject));
  const projectIds = ['Run Scope A', 'Run Scope B'].map((name) => {
    const projectId = swarm.addProject({ name }).project.id;
    core.updateWorkflowSettings({ projectId, scout: { model: 'gemini', verbatimCitations: true } });
    return projectId;
  });
  const task = 'where is verifyCitations';
  const files = ['lib/scout_core.mjs'];
  const runs = projectIds.map((projectId) => JSON.parse(cli('run-pipeline', '--run-id', 'demo', '--project', projectId, '--task', task, '--files', files[0])));
  assert.notEqual(runs[0].id, runs[1].id);
  const trails = JSON.parse(fs.readFileSync(path.join(cfg, 'attempt_trails.json'), 'utf8')).trails;
  for (const run of runs) {
    const preview = pipe.runPipeline({ task, files, cwd: root, projectId: run.projectId, runId: 'demo', dryRun: true });
    assert.equal(preview.id, run.id);
    const manifest = JSON.parse(fs.readFileSync(path.join(cfg, 'pipeline_runs', `${run.id}.json`), 'utf8'));
    assert.equal(manifest.projectId, run.projectId);
    assert.match(fs.readFileSync(path.join(cfg, 'pipeline_runs', `${run.id}.scout.md`), 'utf8'), /verifyCitations/);
    assert.ok(trails[run.id]);
  }
});

test('CLI pipeline defaults to the active project when reusing a run ID', (t) => {
  const originalProject = swarm.readSwarmState().activeProjectId;
  t.after(() => swarm.switchProject(originalProject));
  const runs = ['A', 'B'].map((name) => {
    const projectId = swarm.addProject({ name: `Default Run Scope ${name}` }).project.id;
    swarm.switchProject(projectId);
    core.updateWorkflowSettings({ projectId, scout: { model: 'gemini' } });
    const task = `verifyCitations project ${name}`;
    const args = ['run-pipeline', '--run-id', 'default-demo', '--task', task, '--files', 'lib/scout_core.mjs'];
    const run = JSON.parse(cli(...args));
    assert.equal(run.projectId, projectId);
    assert.equal(run.id, JSON.parse(cli(...args, '--project', projectId, '--dry-run')).id);
    return run;
  });
  assert.notEqual(runs[0].id, runs[1].id);
  const trails = JSON.parse(fs.readFileSync(path.join(cfg, 'attempt_trails.json'), 'utf8')).trails;
  for (const run of runs) {
    const base = path.join(cfg, 'pipeline_runs', run.id);
    assert.deepEqual(JSON.parse(fs.readFileSync(`${base}.json`, 'utf8')), run);
    assert.match(fs.readFileSync(`${base}.scout.md`, 'utf8'), /verifyCitations/);
    assert.equal(trails[run.id].attempts.length, run.log.length);
  }
});

test('run-pipeline preview creates no files and sanitizes output IDs', () => {
  const previewDir = fs.mkdtempSync(path.join(cfg, 'preview-'));
  const options = { task: 'where is verifyCitations', files: ['lib/scout_core.mjs'], runId: '../evil', cwd: root };
  const prevConfigDir = process.env.HIVEMIND_CONFIG_DIR;
  process.env.HIVEMIND_CONFIG_DIR = previewDir;
  try {
    pipe.runPipeline({ ...options, dryRun: true });
    assert.deepEqual(fs.readdirSync(previewDir), []);

    core.updateWorkflowSettings({ scout: { model: 'gemini', summaryCache: true } });
    const usageFile = path.join(previewDir, 'usage_state.json');
    const rolesFile = path.join(previewDir, 'roles_config.json');
    const usageBefore = fs.readFileSync(usageFile, 'utf8');
    const rolesBefore = fs.readFileSync(rolesFile, 'utf8');
    const preview = pipe.runPipeline({ ...options, dryRun: true });
    assert.match(preview.id, /^project-[0-9a-f]{16}-evil$/);
    assert.ok(preview.scoutTokens > 0);
    assert.match(preview.log.find((entry) => entry.stage === 'scout').note, /citations verbatim/);
    const args = ['run-pipeline', '--dry-run', '--cwd', root, '--task', options.task, '--files', options.files[0], '--id', options.runId];
    const cliPreview = JSON.parse(execFileSync(process.execPath, [path.join(root, 'hive_cli.mjs'), ...args], {
      cwd: root, env: { ...env, HIVEMIND_CONFIG_DIR: previewDir }, encoding: 'utf8',
    }));
    assert.equal(cliPreview.id, preview.id);
    assert.deepEqual(fs.readdirSync(previewDir).sort(), ['roles_config.json', 'usage_state.json']);
    assert.equal(fs.readFileSync(usageFile, 'utf8'), usageBefore);
    assert.equal(fs.readFileSync(rolesFile, 'utf8'), rolesBefore);

    const run = pipe.runPipeline(options);
    assert.equal(run.id, preview.id);
    assert.deepEqual(fs.readdirSync(path.join(previewDir, 'pipeline_runs')).sort(), [`${run.id}.json`, `${run.id}.scout.md`]);
    assert.equal(fs.existsSync(path.join(previewDir, `${run.id}.json`)), false);
  } finally {
    process.env.HIVEMIND_CONFIG_DIR = prevConfigDir;
  }
});

test('the pipeline mirror follows the active project and Council attempts honor SAVE', () => {
  const original = swarm.readSwarmState().activeProjectId;
  const first = swarm.addProject({ name: 'PR13 First' }).project.id;
  core.updateWorkflowSettings({ projectId: first, targetQualityScore: 8 });
  const second = swarm.addProject({ name: 'PR13 Second' }).project.id;
  core.updateWorkflowSettings({ projectId: second, targetQualityScore: 10 });
  assert.equal(pipe.resolvePipeline({ projectId: first }).targetQualityScore, 8);
  pipe.syncPipelineConfigs({ projectId: first });
  assert.equal(settings.loadRolesConfig().pipeline.targetQualityScore, 10);
  swarm.switchProject(first);
  assert.equal(settings.loadRolesConfig().pipeline.targetQualityScore, 8);

  const member = pipe.resolvePipeline().stages.find((stage) => stage.key === 'council').members[0];
  const prevPriority = core.readUsageState().providers[member.provider].priority;
  try {
    core.setProviderPriority(member.provider, 'SAVE');
    const review = pipe.runPipeline({ task: 'review changes', dryRun: true }).log.find((entry) => entry.stage === 'council');
    assert.equal(review.status, 'blocked');
    assert.match(review.note, /SAVE-locked council seats/);
    assert.ok(review.note.includes(member.model));
  } finally {
    core.setProviderPriority(member.provider, prevPriority);
    swarm.switchProject(original);
  }
});

test('dispatch queue: validates effort, claims and completes through the CLI', () => {
  const it = JSON.parse(cli('dispatch', '--prompt', 'fix bug', '--effort', 'extra', '--model', 'codex_sol'));
  assert.equal(it.effortResolved, 'xhigh');
  assert.throws(() => pipe.enqueueDispatch({ prompt: 'x', effort: 'turbo' }), /Invalid effort/);
  assert.throws(() => pipe.enqueueDispatch({ prompt: '  ' }), /needs a task prompt/);
  assert.ok(JSON.parse(cli('dispatch-list')).some((i) => i.id === it.id));
  assert.throws(() => pipe.markDispatch(it.id, 'done'), /expected claimed/);
  assert.equal(JSON.parse(cli('dispatch-claim', '--id', it.id)).status, 'claimed');
  assert.throws(() => pipe.markDispatch(it.id, 'claimed'), /expected queued/);
  assert.equal(JSON.parse(cli('dispatch-done', '--id', it.id)).status, 'done');
  assert.equal(pipe.readDispatchQueue().items.find((item) => item.id === it.id).status, 'done');
});

test('dispatch preserves live locks at any age and recovers dead or stale unowned locks', () => {
  const lock = path.join(cfg, 'dispatch_queue.json.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
  assert.throws(() => pipe.enqueueDispatch({ prompt: 'locked' }), /Dispatch queue is busy/);
  const stale = new Date(Date.now() - 16_000);
  fs.utimesSync(lock, stale, stale);
  assert.throws(() => pipe.enqueueDispatch({ prompt: 'still locked' }), /Dispatch queue is busy/);
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, process.pid);

  const exited = spawnSync(process.execPath, ['-e', '']);
  assert.equal(exited.status, 0);
  fs.writeFileSync(lock, JSON.stringify({ pid: exited.pid }));
  const recovered = pipe.enqueueDispatch({ prompt: 'recovered from dead owner' });
  assert.equal(fs.existsSync(lock), false);

  fs.writeFileSync(lock, '{');
  assert.throws(() => pipe.markDispatch(recovered.id, 'claimed'), /Dispatch queue is busy/);
  fs.utimesSync(lock, stale, stale);
  assert.equal(pipe.markDispatch(recovered.id, 'claimed').status, 'claimed');
  assert.equal(fs.existsSync(lock), false);
});

test('dispatch verifies its lock token after staging a queue write', (t) => {
  const file = path.join(cfg, 'dispatch_queue.json');
  const lock = `${file}.lock`;
  const newerOwner = JSON.stringify({ pid: process.pid, token: 'new-owner' });
  const newerQueue = pipe.readDispatchQueue();
  newerQueue.items.push({ id: 'new-owner-item' });
  const writeFile = fs.writeFileSync;
  const fstat = fs.fstatSync;
  let ownerStat;
  t.after(() => fs.rmSync(lock, { force: true }));
  t.mock.method(fs, 'fstatSync', (fd, ...args) => {
    const stat = fstat(fd, ...args);
    return ownerStat && stat.dev === ownerStat.dev && stat.ino === ownerStat.ino ? ownerStat : stat;
  });
  t.mock.method(fs, 'writeFileSync', (target, ...args) => {
    writeFile(target, ...args);
    if (!target.startsWith(`${file}.tmp-`)) return;
    // Keep the original file metadata visible to the writer to exercise token comparison.
    ownerStat = fs.statSync(lock);
    writeFile(lock, newerOwner);
    writeFile(file, JSON.stringify(newerQueue));
  });
  assert.throws(() => pipe.enqueueDispatch({ prompt: 'stale write' }), /Dispatch queue lock expired/);
  assert.deepEqual(pipe.readDispatchQueue(), newerQueue);
  assert.equal(fs.readFileSync(lock, 'utf8'), newerOwner);
  assert.ok(!fs.readdirSync(cfg).some((entry) => entry.startsWith('dispatch_queue.json.tmp-')));
});

test('MCP status exposes active and unassigned dispatch metadata without prompts', async (t) => {
  const projectId = swarm.readSwarmState().activeProjectId;
  const local = pipe.enqueueDispatch({ prompt: 'Private enqueue in active workspace', projectId });
  const shared = pipe.enqueueDispatch({ prompt: 'Private enqueue without a workspace' });
  const other = pipe.enqueueDispatch({ prompt: 'Private enqueue in another workspace', projectId: 'other-project' });
  const client = new Client({ name: 'pr13-dispatch-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, 'server.mjs')],
    cwd: root,
    env: { ...env, HIVEMIND_TEST: '1' },
  });
  t.after(() => client.close());
  await client.connect(transport);
  const result = await client.callTool({ name: 'usage_status', arguments: {} });
  assert.equal(result.isError, undefined);
  const queue = result.structuredContent.dispatchQueue;
  assert.equal(queue.projectId, projectId);
  assert.equal(queue.queuedCount, 2);
  assert.ok(queue.recentIds.includes(local.id));
  assert.ok(queue.recentIds.includes(shared.id));
  assert.doesNotMatch(JSON.stringify(result), /Private enqueue/);
  assert.ok(!JSON.stringify(result).includes(other.id));
});

test('panel bundle contains Scout row + Quick Dispatch', () => {
  const html = fs.readFileSync(path.join(root, 'app/dist/panel.html'), 'utf8');
  assert.ok(html.includes('Scout / Reader Sub-Agent'));
  assert.ok(html.includes('hm-quick-dispatch'));
  assert.ok(html.includes('app_quick_dispatch'));
});

test('Quick Dispatch restores focus and selection to the replacement prompt after render', () => {
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const functions = source.slice(source.indexOf('function captureRenderState'), source.indexOf('// --- Formatting & Data Helpers'));
  const prompt = { tagName: 'INPUT', id: 'qd-prompt', dataset: {}, closest: () => null };
  const active = { ...prompt, selectionStart: 3, selectionEnd: 11, selectionDirection: 'backward' };
  const { captureRenderState, restoreRenderState } = vm.runInNewContext(`${functions}\n({ captureRenderState, restoreRenderState })`, {
    SEARCH_ID: 'worker-search', document: { activeElement: active },
  });
  const rootWith = (control) => ({ querySelectorAll: (selector) => selector.includes('#qd-prompt') ? [control] : [] });
  const state = captureRenderState(rootWith(active));
  const calls = [];
  restoreRenderState(rootWith({
    ...prompt,
    focus: (options) => calls.push(['focus', options.preventScroll]),
    setSelectionRange: (...range) => calls.push(range),
  }), state);
  assert.deepEqual(calls, [['focus', true], [3, 11, 'backward']]);
});

const councilRoster = [
  { id: 'gemini', name: 'Gemini 4 Neon', modelId: 'gemini-4-neon' },
  { id: 'gclaude', name: 'Google Claude', modelId: 'gclaude' },
  { id: 'codex_sol', name: 'GPT-6.2-Sol', modelId: 'gpt-6.2-sol' },
];
const inspectorWorkflow = {
  targetQualityScore: 9,
  secondReviewPolicy: 'mandatory',
  maxSelfLoopTries: 5,
  roles: { councilReviewers: councilRoster.map((p) => p.id) },
};

function renderInspector(bee) {
  // Evaluate the production renderer with both review stages open and no MCP host.
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const functions = [
    'esc', 'fmtElapsed', 'fmtLocalTimestamp', 'buildWorkerTimeTooltip', 'fmtClock',
    'formatScoreNum', 'scoreLabel', 'scorePillClass', 'tipAttrs', 'modelDotColor',
    'cleanModelName', 'cleanSummaryText', 'neonGate', 'renderInspectorDrawer',
  ].map((name) => {
    const match = source.match(new RegExp(`^function ${name}\\([^]*?^}$`, 'm'));
    assert.ok(match, `Expected panel function ${name}`);
    return match[0];
  });
  return vm.runInNewContext(`${functions.join('\n')}\nrenderInspectorDrawer(bee, wf)`, {
    bee,
    wf: inspectorWorkflow,
    formatModelDisplayName,
    payload: { usage: { providers: councilRoster } },
    expandedInspectorStages: new Set(['03', '04']),
    selectedBeeLog: null,
    inspectorJustOpenedId: null,
    inspectorClosing: false,
    openedInspectorFromIssues: false,
    iterationFeedback: null,
    renderIterationTrigger: () => '',
    renderWorkerAvatar: () => '',
    ICONS: { close: '' },
    logStatus: '',
    logPathStatus: '',
  });
}

test('completed bee without reviews stays finished and renders unscored review stages', () => {
  const id = 'r1-unscored-review';
  swarm.upsertBee({ id, status: 'done', score: 9.8 });
  const before = swarm.buildSwarmSnapshot();
  swarm.upsertBee({ id: 'r2-awaiting-review', status: 'done', needsNeonReview: true });
  const after = swarm.buildSwarmSnapshot();

  assert.equal(after.counts.finished, before.counts.finished + 1);
  assert.equal(after.counts.awaitingNeonReview, before.counts.awaitingNeonReview + 1);
  assert.equal(after.global.counts.awaitingNeonReview, 1);
  for (const snapshot of [before, after]) {
    const bee = snapshot.finished.find((b) => b.id === id);
    assert.equal(bee.queenStatus, 'unscored');
    assert.equal(bee.needsNeonReview, false);
    assert.equal(bee.neonScore, null);
    assert.equal(bee.councilAvgScore, null);

    const html = renderInspector(bee);
    assert.match(html, /<b>Review Council \(3\)<\/b>\s*<span class="hm-gate neutral">Unscored<\/span>/);
    assert.match(html, /<b>Queen Bee Sign-Off<\/b>\s*<span class="hm-gate neutral">Unscored<\/span>/);
    assert.match(html, /<h4>Queen Bee Autonomous Verdict<\/h4>\s*<span class="hm-gate neutral">Unscored<\/span>/);
    assert.match(html, /<h4>Review Council \(3\)<\/h4>\s*<span class="hm-gate neutral">Unscored<\/span>/);
    assert.equal([...html.matchAll(/hm-gate neutral">Unscored<\/span>\s*<span class="hm-gate-score-pill is-muted">—\/10/g)].length, 3);
    assert.equal([...html.matchAll(/No council review recorded for this seat\./g)].length, 3);
    assert.match(html, /No individual council review logged\./);
    assert.doesNotMatch(html, />Pass<|Cleared|>Approved<|Shipped in earlier round|9\.8\/10/);
  }
});

test('completed bee needs a recorded Iterator score for Stage 01 and 02 approval', () => {
  const id = 'r2-iterator-score';
  swarm.upsertBee({ id, status: 'done', solAttempts: 1, summary: 'Finished. SELF_SCORE: 9.8/10' });
  const readBee = () => swarm.buildSwarmSnapshot().finished.find((bee) => bee.id === id);
  assert.equal(readBee().solScore, null);
  const unscored = renderInspector(readBee());
  assert.match(unscored, /<b>Iterator<\/b>\s*<span class="hm-gate neutral">1\/\d+ try · Unscored<\/span>/);
  assert.match(unscored, /<b>Auto-Escalator<\/b>\s*<span class="hm-gate neutral">Not triggered<\/span>/);
  assert.doesNotMatch(unscored, /First try|Skipped · Passed/);

  swarm.upsertAttempt(id, { solScore: 8.5 });
  assert.doesNotMatch(renderInspector(readBee()), /First try|Skipped · Passed/);

  swarm.upsertAttempt(id, { solScore: 9.8 });
  const scored = renderInspector(readBee());
  assert.match(scored, /<b>Iterator<\/b>\s*<span class="hm-gate approved">1\/\d+ · First try<\/span>/);
  assert.match(scored, /<b>Auto-Escalator<\/b>\s*<span class="hm-gate approved">Skipped · Passed<\/span>/);

  swarm.upsertBee({ id, solAttempts: 2 });
  assert.doesNotMatch(renderInspector(readBee()), /First try/);
});

test('completed bee with three Council scores and an approved Queen verdict renders recorded sign-off', () => {
  const id = 'r2-scored-review';
  const councilReviews = councilRoster.map((p, i) => ({
    provider: p.id,
    model: p.modelId,
    name: p.name,
    score: [9.4, 9.2, 9.1][i],
    verdict: 'approved',
  }));
  swarm.upsertBee({ id, status: 'done', councilReviews, neonVerdict: 'approved', neonScore: 9.3 });

  const bee = swarm.buildSwarmSnapshot().finished.find((b) => b.id === id);
  assert.equal(bee.councilAvgScore, 9.2);
  assert.equal(bee.queenStatus, 'approved');
  const html = renderInspector(bee);
  assert.match(html, /3\/3 seats · Avg/);
  assert.match(html, /Composite avg <strong class="hm-gate-score-pill is-pass">9\.2\/10/);
  assert.match(html, /<b>Queen Bee Sign-Off<\/b>\s*<span class="hm-gate approved">Approved<\/span>/);
  assert.match(html, /<h4>Queen Bee Autonomous Verdict<\/h4>\s*<span class="hm-gate approved">Approved<\/span>/);
  assert.match(html, /Approved autonomously at 9\.3\/10/);
  assert.deepEqual(
    [...html.matchAll(/<span class="hm-gate-score-pill is-pass">(\d\.\d\/10)<\/span>/g)].map((match) => match[1]),
    ['9.4/10', '9.2/10', '9.1/10'],
  );
});

test('mandatory Council with one passing seat stays pending', () => {
  const lead = councilRoster[0];
  const html = renderInspector({
    id: 'r3-partial-review',
    status: 'done',
    councilAvgScore: 9.4,
    councilReviews: [{ provider: lead.id, model: lead.modelId, score: 9.4, verdict: 'approved' }],
  });
  assert.match(html, /<b>Review Council \(3\)<\/b>\s*<span class="hm-gate waiting">1\/3 seats · Pending<\/span>/);
  assert.match(html, /<h4>Review Council \(3\)<\/h4>\s*<span class="hm-gate waiting">1\/3 seats · Pending<\/span>/);
  assert.doesNotMatch(html, /Required · Cleared|Review Council \(3\)<\/[^>]+>\s*<span class="hm-gate approved">/);
});

test('mandatory Council stays uncleared when any high-scoring seat gives an explicit negative verdict', () => {
  for (const verdict of ['rework', 'reject', 'rejected', 'deny', 'denied', 'fail', 'failed']) {
    const html = renderInspector({
      id: 'high-score-rework',
      status: 'done',
      councilReviews: councilRoster.map((p, index) => ({
        provider: p.id, score: 9.7, verdict: index === 2 ? verdict : 'approved',
      })),
    });
    assert.match(html, /<b>Review Council \(3\)<\/b>\s*<span class="hm-gate waiting">3\/3 seats · Avg<\/span>/, verdict);
    assert.match(html, /<span class="hm-gate rework">Rework<\/span>/, verdict);
    assert.doesNotMatch(html, /Review Council \(3\)<\/[^>]+>\s*<span class="hm-gate approved">/, verdict);
  }
});

test('archived failures render neutral unless explicitly approved', () => {
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const functions = ['neonGate', 'statusDisplay'].map((name) => source.match(new RegExp(`^function ${name}\\([^]*?^}$`, 'm'))[0]);
  const display = vm.runInNewContext(`${functions.join('\n')}\nstatusDisplay`);
  assert.deepEqual(Array.from(display({ status: 'done', archivedFailure: true })), ['neutral', 'Archived']);
  assert.deepEqual(Array.from(display({ status: 'done', archivedFailure: true, neonScore: 9.4 })), ['approved', 'Approved']);
});
