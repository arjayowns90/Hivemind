import { BUILTIN_MODELS, findProvider } from './provider_catalog.mjs';
import { readStore } from './state_db.mjs';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getProtocolReadPath, getProtocolWritePath, getSwarmStateReadPath,
  getSwarmStateWritePath } from './paths.mjs';
import { resolveCmdJsTarget } from './platform_probe.mjs';
import { terminateWorker } from './process_control.mjs';
import { CODEX_SPEED_TIERS, PROVIDER_EFFORTS, codexServiceTierArgs } from './swarm_role_prefs.mjs';

export function assertExecutionAdapter({ provider, readOnly, chrome, binary }) {
  if (provider !== 'codex' && provider !== 'claude') throw new Error('Unsupported execution adapter');
  if (typeof readOnly !== 'boolean' || (readOnly && chrome)) {
    throw new Error('Cannot guarantee read-only execution for this adapter');
  }
  if (readOnly && process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary) && !resolveCmdJsTarget(binary)) {
    throw new Error('Cannot guarantee read-only execution through an unknown command shim');
  }
}

// Produce the complete argument vector. Runners cannot append permission
// switches or supply arbitrary config overrides after this validation.
export function buildExecutionPolicy({
  provider, readOnly = false, dangerouslyBypass = false, chrome = false,
  model = BUILTIN_MODELS[provider]?.modelId,
  effort = 'medium', serviceTier = 'default', cwd = process.cwd(), out, addDirs = [],
  json = false, promptFile, mcpFile, binary,
} = {}) {
  assertExecutionAdapter({ provider, readOnly, chrome, binary });
  if (!PROVIDER_EFFORTS[provider].includes(effort) || !CODEX_SPEED_TIERS.includes(serviceTier)) {
    throw new Error('Invalid worker effort or service tier');
  }
  for (const value of [model, cwd, out, mcpFile, promptFile, ...addDirs]) {
    if (value != null && (typeof value !== 'string' || /^-|[\0\r\n]/.test(value))) throw new Error('Invalid worker argument');
  }
  const args = [];
  if (provider === 'codex') {
    args.push('exec', '--skip-git-repo-check', '-m', model, '-c', `model_reasoning_effort="${effort}"`,
      '-C', cwd, ...codexServiceTierArgs(serviceTier));
    if (readOnly) args.push('-s', 'read-only', '--ephemeral');
    else if (dangerouslyBypass) args.push('--dangerously-bypass-approvals-and-sandbox');
    else args.push('--sandbox', 'workspace-write');
    if (out) args.push('-o', out);
    if (json) args.push('--color', 'never', '--json');
    args.push(promptFile
      ? `Read the complete task specification file at "${promptFile}" first, then execute every requirement faithfully.`
      : '-');
  } else {
    args.push('-p', '--no-session-persistence', '--verbose', '--output-format', 'stream-json',
      '--model', model, '--effort', effort);
    if (chrome) args.push('--chrome');
    else args.push('--strict-mcp-config');
    if (mcpFile) args.push('--mcp-config', mcpFile);
    if (readOnly) args.push('--permission-mode', 'plan', '--tools', 'Read,Grep,Glob');
    else if (dangerouslyBypass) args.push('--dangerously-skip-permissions');
    for (const dir of addDirs) if (fs.existsSync(dir)) args.push('--add-dir', dir);
  }
  return Object.freeze({ provider, readOnly, args: Object.freeze(args) });
}

export function privateWorkerFile(kind, contents) {
  const file = path.join(os.tmpdir(), `hivemind_${randomBytes(12).toString('hex')}.${kind === 'mcp' ? 'json' : 'txt'}`);
  fs.writeFileSync(file, contents, { flag: 'wx', mode: 0o600 });
  return file;
}

export function modelSeat(provider, model, roster = BUILTIN_MODELS) {
  return findProvider(roster, model, provider)?.id ?? provider;
}

export function isSaveLocked(providers, provider, seat, forceManual = false) {
  if (forceManual === true) return false;
  const lookup = (id) => Array.isArray(providers) ? providers.find((p) => p.id === id) : providers[id];
  return [provider, seat].some((id) => lookup(id)?.priority === 'SAVE');
}

export function readWorkerProtocol() {
  const overlay = readStore(getProtocolReadPath(), null, getProtocolWritePath());
  const current = overlay?.protocol ? overlay : readStore(getSwarmStateReadPath(), null, getSwarmStateWritePath());
  return { protocol: String(current?.protocol || 'full_send').trim().toLowerCase(), lastEndNowId: current?.lastEndNowId ?? null };
}

export function workerCancelled(initial, current = readWorkerProtocol()) {
  return current.protocol === 'end_now' || initial.lastEndNowId !== (current.lastEndNowId ?? null);
}

export function watchEndNow(child, initial, onCancel) {
  let cancelled = false;
  const timer = setInterval(() => {
    let stop;
    try { stop = workerCancelled(initial); } catch { stop = true; }
    if (!stop && !cancelled) return;
    if (!cancelled) onCancel?.();
    cancelled = true;
    if (terminateWorker(child.pid)) clearInterval(timer);
  }, 250);
  timer.unref();
  return () => {
    clearInterval(timer);
    try { return cancelled || workerCancelled(initial); } catch { return true; }
  };
}
