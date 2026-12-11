// node --test tests/pr13.test.mjs   (isolated HIVEMIND_CONFIG_DIR; never touches real user data)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { formatModelDisplayName } from '../app/src/bee_status.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-pr13-'));
process.env.HIVEMIND_CONFIG_DIR = cfg;
const env = { ...process.env, HIVEMIND_CONFIG_DIR: cfg };
const cli = (...a) => execFileSync(process.execPath, [path.join(root, 'hive_cli.mjs'), ...a], { env, cwd: root, encoding: 'utf8' });

const scout = await import('../lib/scout_core.mjs');
const core = await import('../lib/usage_core.mjs');
const pipe = await import('../lib/pipeline_core.mjs');
const settings = await import('../lib/settings_store.mjs');
const swarm = await import('../lib/swarm_core.mjs');

test('scout: prefilter cites verbatim lines and verifier catches fabrication', () => {
  const d = scout.buildScoutDigest({ files: [path.join(root, 'lib/scout_core.mjs')], query: 'verifyCitations mismatches', root });
  assert.ok(d.verification.total > 0);
  assert.equal(d.verification.accuracy, 1);
  const bad = d.digest.replace(/^([^:\n]+:\d+: )(.+)$/m, '$1$2 FAKE');
  assert.ok(scout.verifyCitations(bad, { root }).mismatches.length > 0);
});

test('scout: cache hit on identical query + files', () => {
  const cacheDir = path.join(cfg, 'sc');
  const a = scout.buildScoutDigest({ files: [path.join(root, 'README.md')], query: 'hive alias', root, cacheDir });
  const b = scout.buildScoutDigest({ files: [path.join(root, 'README.md')], query: 'hive alias', root, cacheDir });
  assert.equal(a.cached, false);
  assert.equal(b.cached, true);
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

test('dispatch queue: validates effort and persists', () => {
  const it = JSON.parse(cli('dispatch', '--prompt', 'fix bug', '--effort', 'extra', '--model', 'codex_sol'));
  assert.equal(it.effortResolved, 'xhigh');
  assert.throws(() => pipe.enqueueDispatch({ prompt: 'x', effort: 'turbo' }), /Invalid effort/);
  assert.throws(() => pipe.enqueueDispatch({ prompt: '  ' }), /needs a task prompt/);
  assert.ok(JSON.parse(cli('dispatch-list')).some((i) => i.id === it.id));
});

test('panel bundle contains Scout row + Quick Dispatch', () => {
  const html = fs.readFileSync(path.join(root, 'app/dist/panel.html'), 'utf8');
  assert.ok(html.includes('Scout / Reader Sub-Agent'));
  assert.ok(html.includes('hm-quick-dispatch'));
  assert.ok(html.includes('app_quick_dispatch'));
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
