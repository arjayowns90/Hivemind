// node --test tests/pr13.test.mjs   (isolated HIVEMIND_CONFIG_DIR; never touches real user data)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-pr13-'));
process.env.HIVEMIND_CONFIG_DIR = cfg;
const env = { ...process.env, HIVEMIND_CONFIG_DIR: cfg };
const cli = (...a) => execFileSync(process.execPath, [path.join(root, 'hive_cli.mjs'), ...a], { env, cwd: root, encoding: 'utf8' });

const scout = await import('../lib/scout_core.mjs');
const core = await import('../lib/usage_core.mjs');
const pipe = await import('../lib/pipeline_core.mjs');
const settings = await import('../lib/settings_store.mjs');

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
