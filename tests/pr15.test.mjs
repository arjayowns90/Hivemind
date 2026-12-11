import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { runPipeline } from '../lib/pipeline_core.mjs';
import { loadRolesConfig, patchRolesConfig, resolveProjectRolesConfig } from '../lib/settings_store.mjs';
import { addProject, resolveSwarmDispatch, setSwarmProtocol, switchProject, upsertBee } from '../lib/swarm_core.mjs';
import { routeFromProviders } from '../lib/usage_core.mjs';
import { classifyWorkerRunner, esc, renderWorkerModelCell } from '../app/src/worker_runner.js';

const root = path.resolve(import.meta.dirname, '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-pr15-'));
const cfg = path.join(sandbox, 'config');
process.env.HIVEMIND_CONFIG_DIR = cfg;
test.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

const cli = (...args) => execFileSync(process.execPath, [path.join(root, 'hive_cli.mjs'), ...args], {
  cwd: root, env: process.env, encoding: 'utf8',
}).trim();
const readProject = (projectId) => resolveProjectRolesConfig(loadRolesConfig(), projectId);

test('MCP persists mode and Swarm settings per project and leaves planned.md alone', async (t) => {
  const folder = path.join(sandbox, 'project');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'package.json'), '{"name":"workflow-a"}');
  const planned = path.join(folder, 'planned.md');
  const plan = '# Existing plan\r\n\r\n- [ ] Keep these bytes.\r\n';
  fs.writeFileSync(planned, plan);
  const a = addProject({ name: 'Workflow A', path: folder }).project.id;
  const b = addProject({ name: 'Workflow B' }).project.id;
  switchProject(a);
  const client = new Client({ name: 'pr15-test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [path.join(root, 'server.mjs')], env: process.env,
  }));
  t.after(() => client.close());
  const save = async (patch) => {
    const result = await client.callTool({ name: 'app_set_roles_config', arguments: { projectId: a, patch } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    return result.structuredContent.rolesConfig;
  };
  assert.equal(readProject(a).orchestrationMode, 'pipeline');
  const swarm = await save({ orchestrationMode: 'swarm', swarmConfig: { coordinator: 'gemini_carbon', maxParallelWorkers: 8, autoReview: false } });
  assert.equal(swarm.orchestrationMode, 'swarm');
  assert.equal(swarm.swarmConfig.coordinator, 'gemini_carbon');
  assert.equal(swarm.swarmConfig.autoReview, false);
  assert.equal(readProject(a).swarmConfig.maxParallelWorkers, 8);
  assert.equal(readProject(b).orchestrationMode, 'pipeline');
  assert.equal(readProject(b).swarmConfig.maxParallelWorkers, 4);
  assert.equal((await save({ orchestrationMode: 'pipeline' })).orchestrationMode, 'pipeline');
  assert.equal((await save({ orchestrationMode: 'swarm' })).swarmConfig.maxParallelWorkers, 8);
  assert.equal((await save({ orchestrationMode: 'bogus' })).orchestrationMode, 'pipeline');
  assert.equal(fs.readFileSync(planned, 'utf8'), plan);
  assert.throws(() => patchRolesConfig({ swarmConfig: { maxParallelWorkers: 9 } }, { projectId: a }), /1\.\.8/);
  const file = path.join(cfg, 'roles_config.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.projectOverrides[a].orchestrationMode = { invalid: true };
  fs.writeFileSync(file, JSON.stringify(raw));
  assert.equal(readProject(a).orchestrationMode, 'pipeline');
});

test('CLI exposes the active mode and sends Swarm work to the coordinator queue', () => {
  const projectId = addProject({ name: 'CLI Swarm' }).project.id;
  const otherId = addProject({ name: 'CLI Pipeline' }).project.id;
  switchProject(projectId);
  patchRolesConfig({ orchestrationMode: 'swarm', swarmConfig: { maxParallelWorkers: 3, sharedBoard: false } }, { projectId });
  setSwarmProtocol('normal', 'test');
  assert.equal(cli('mode'), 'swarm');
  assert.equal(cli('mode', '--project', otherId), 'pipeline');
  assert.equal(cli('protocol'), 'normal');
  assert.equal(JSON.parse(cli('protocol', '--json')).orchestrationMode, 'swarm');
  assert.match(cli('status'), /Workflow mode: Swarm/);
  assert.equal(JSON.parse(cli('json')).orchestrationMode, 'swarm');
  assert.equal(JSON.parse(cli('resolve-pipeline')).orchestrationMode, 'swarm');
  const preview = JSON.parse(cli('run-pipeline', '--task', 'Coordinate specialists', '--dry-run'));
  assert.equal(preview.orchestrationMode, 'swarm');
  assert.equal(preview.swarm.maxParallelWorkers, 1);
  assert.equal(preview.swarm.sharedBoard, false);
  assert.equal(preview.dispatch, null);
  const run = JSON.parse(cli('run-pipeline', '--task', 'Coordinate specialists'));
  assert.equal(run.dispatch.projectId, projectId);
  assert.equal(run.status, 'queued');
  assert.equal(JSON.parse(cli('dispatch-list')).length, 1);
  assert.equal(fs.existsSync(path.join(cfg, 'pipeline_runs')), false);

  upsertBee({ id: 'swarm-active', title: 'Current worker', status: 'working' }, projectId);
  assert.equal(resolveSwarmDispatch(projectId).availableWorkerSlots, 0);
  setSwarmProtocol('full_tilt', 'test');
  assert.equal(resolveSwarmDispatch(projectId).availableWorkerSlots, 2);
  setSwarmProtocol('wind_down', 'test');
  assert.equal(runPipeline({ task: 'Wait until resumed', projectId }).status, 'paused');
  assert.equal(JSON.parse(cli('dispatch-list')).length, 1);
  switchProject(otherId);
  assert.equal(cli('mode'), 'pipeline');
  assert.equal(JSON.parse(cli('run-pipeline', '--task', 'Pipeline preview', '--dry-run')).orchestrationMode, 'pipeline');
});

test('Swarm worker preference respects priority, pace, quota caps, and Queen reserve', () => {
  const providers = [
    { id: 'gemini', priority: 'BURN', quotaPool: 'switch-only' },
    { id: 'codex', priority: 'NORMAL', quotaPool: 'codex', weeklyPct: 60, fiveHourPct: 86 },
    { id: 'codex_sol', priority: 'NORMAL', quotaPool: 'codex', weeklyPct: 30 },
  ];
  const options = { queenProvider: 'codex', preferredWorker: 'codex', pacePct: 50 };
  assert.equal(routeFromProviders(providers, 'worker', options).provider, 'gemini');
  providers[0].priority = 'SAVE';
  let route = routeFromProviders(providers, 'worker', options);
  assert.equal(route.provider, 'codex_sol');
  assert.match(route.skipped.find(({ id }) => id === 'codex').reason, /QUEEN_RESERVE/);
  providers[1].fiveHourPct = 20;
  assert.equal(routeFromProviders(providers, 'worker', options).provider, 'codex_sol');
  providers[1].weeklyPct = 40;
  assert.equal(routeFromProviders(providers, 'worker', options).provider, 'codex');
  providers[1].weeklyPct = 98;
  route = routeFromProviders(providers, 'worker', options);
  assert.equal(route.provider, 'codex_sol');
  assert.match(route.skipped.find(({ id }) => id === 'codex').reason, /QUOTA_CAPPED/);
});

test('the built Project Settings places the segments directly above Pipeline Workflow', () => {
  const html = fs.readFileSync(path.join(root, 'app/dist/panel.html'), 'utf8');
  assert.match(html, /class="hm-project-settings-content"[^]*?class="hm-workflow-mode-card"[^]*?Workflow Mode[^]*?data-action="set-orchestration-mode"[^]*?Pipeline Workflow[^]*?Swarm Configuration/);
  assert.match(html, /\[\["pipeline","Pipeline"\],\["swarm","Swarm"\]\]/);
});

test('arbitrary reported runner slugs classify as local even with a legacy provider default', () => {
  const providers = [{ id: 'claude', name: 'Claude Opus', modelId: 'claude-opus-4-6' }];
  for (const slug of ['local-unity-runner', 'local-unreal-builder', 'custom-docker-test', 'cargo-check-runner', 'workspace-maintenance']) {
    assert.equal(classifyWorkerRunner({ model: slug, provider: 'claude' }, providers).isLocalProcess, true, slug);
  }
  for (const provider of ['local', 'local-runner', 'process', 'script', 'tool', 'shell', 'system', 'cli-runner']) {
    assert.equal(classifyWorkerRunner({ provider, model: 'claude-opus-4-6' }, providers).isLocalProcess, true, provider);
  }
  assert.equal(classifyWorkerRunner({ runner: 'workspace-maintenance', model: 'claude-opus-4-6' }, providers).isLocalProcess, true);
});

test('known AI families and configured AI models, including local endpoints, classify as AI', () => {
  for (const model of ['gpt-6.2-sol', 'gemini-4-neon', 'claude-opus-4-6']) {
    assert.equal(classifyWorkerRunner({ model }).isLocalProcess, false, model);
  }
  const providers = [{ id: 'custom_model', name: 'My Model', modelId: 'workspace/model', vendor: 'local' }];
  for (const model of ['custom_model', 'My Model', 'workspace/model']) {
    assert.equal(classifyWorkerRunner({ model }, providers).isLocalProcess, false, model);
  }
});

test('the worker row renders a focusable runner explanation beside the avatar', () => {
  const worker = {
    id: 'verify', runner: 'custom-docker-test', role: 'Verify <artifacts>',
    status: 'done', exitCode: 0, elapsedSec: 42,
  };
  const source = fs.readFileSync(path.join(root, 'app/src/panel.js'), 'utf8');
  const renderer = source.match(/^function renderWorkerTable\([^]*?^}$/m)?.[0];
  assert.ok(renderer);
  const html = vm.runInNewContext(`${renderer}\nrenderWorkerTable([worker], new Map(), false, 'show-all')`, {
    worker,
    selectedBeeId: null,
    shimmerRowId: null,
    statusDisplay: () => ['done', 'Done'],
    getBeeScore: () => null,
    fmtCompactDuration: () => '42s',
    cleanSummaryText: (value) => value,
    renderWorkerAvatar: () => '<span class="bee-avatar"></span>',
    renderWorkerModelCell,
    esc,
  });
  assert.match(html, /role="cell"[^]*bee-avatar[^]*data-worker-runner[^]*custom-docker-test[^]*<button type="button" class="hm-info-tip"/);
  assert.match(html, /data-tip-title="Local Background Process · 0% AI Quota"/);
  assert.match(html, /Why it’s here:[^\n]*Verify &lt;artifacts&gt;/);
  assert.match(html, /done · Exit code 0 · Duration 42s/);
  assert.match(html, /data-runner-tip="verify" aria-expanded="false"/);
  assert.match(html, /live command output and logs in the Inspector/);

  const ai = renderWorkerModelCell({ id: 'review', model: 'gpt-6.2-sol', provider: 'codex_sol', effort: 'high', status: 'working' }, [], '');
  assert.match(ai, /GPT-6.2-Sol · AI Worker[^]*Provider:[^\n]*codex_sol[^]*Effort:[^\n]*High[^]*Live status:[^\n]*working/);
});

test('CLI upsert preserves a custom runner and reports exit code zero in the swarm snapshot', () => {
  const projectId = addProject({ name: 'Local processes' }).project.id;
  switchProject(projectId);
  cli('upsert', '--id', 'asset-check', '--runner', 'asset-check', '--role', 'Verify packaged assets', '--status', 'working');
  cli('upsert', '--id', 'asset-check', '--status', 'done', '--exit-code', '0');
  const snapshot = JSON.parse(cli('json'));
  const worker = snapshot.finished.find((b) => b.id === 'asset-check');
  assert.equal(worker.runner, 'asset-check');
  assert.equal(worker.role, 'Verify packaged assets');
  assert.equal(worker.exitCode, 0);
  assert.equal(classifyWorkerRunner(worker).isLocalProcess, true);
});
