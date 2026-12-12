import { BUILTIN_MODELS, findProvider } from '../../lib/provider_catalog.mjs';
import { formatModelDisplayName } from './bee_status.js';

const LOCAL_PROCESS_PROVIDERS = new Set([
  'local', 'local-runner', 'process', 'script', 'tool', 'shell', 'system', 'cli-runner',
]);
const AI_FAMILY = /^(?:gemini|claude|gpt|o[134]|codex|llama|qwen|deepseek|mistral|opus|sonnet|haiku)(?=$|[-.:0-9])/;
const EFFORT_LABELS = {
  low: 'Low', med: 'Medium', medium: 'Medium', high: 'High',
  xhigh: 'XHigh', extra: 'XHigh', max: 'Max', ultra: 'Ultra',
};
const EFFORT_SUFFIX = /[-:](low|med|medium|high|xhigh|extra|max|ultra)$/;
const modelKey = (value) => String(value ?? '').trim().toLowerCase()
  .replace(/\s*\(escalated\)$/, '').replace(/[\s_]+/g, '-');

export function classifyWorkerRunner(worker, providers = []) {
  const identifier = String(worker.runner || worker.model || '').trim();
  const key = modelKey(identifier);
  const providerKey = modelKey(worker.provider);
  const reported = providers.find((p) => providerKey && modelKey(p.id) === providerKey);
  const matched = key && providers.find((p) => [p.id, p.name, p.modelId, p.model, p.modelLabel?.split(' · ')[0]]
    .some((value) => value && [key, key.replace(EFFORT_SUFFIX, '')].includes(modelKey(value))));
  const knownFamily = AI_FAMILY.test(key.split('/').at(-1)) || findProvider(BUILTIN_MODELS, key);
  // An explicit runner or model takes precedence over provider defaults on older records.
  const isLocalProcess = LOCAL_PROCESS_PROVIDERS.has(providerKey)
    || (key ? !matched && !knownFamily : !reported && !AI_FAMILY.test(providerKey) && !findProvider(BUILTIN_MODELS, providerKey));
  return { isLocalProcess, identifier, provider: matched || reported };
}

export function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function tipAttrs(title, body) {
  return `data-tip-title="${esc(title)}" data-tip-body="${esc(body)}"`;
}

export function renderInfoTip(title, body, extraAttrs = '') {
  return `<button type="button" class="hm-info-tip" ${tipAttrs(title, body)} ${extraAttrs} aria-label="Info: ${esc(title)}"><svg class="hm-info-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.75" stroke="currentColor" stroke-width="1.25"/><circle cx="8" cy="4.95" r="0.9" fill="currentColor"/><path d="M8 7.3V11.25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>`;
}

export function renderWorkerRunnerBadge(worker, providers, { key = worker.id, canInspect = true, inInspector = false } = {}) {
  const { isLocalProcess, identifier, provider } = classifyWorkerRunner(worker, providers);
  const label = isLocalProcess
    ? identifier || worker.provider || worker.id || 'Local process'
    : formatModelDisplayName(identifier || provider?.name, worker.provider);
  const purpose = worker.role && worker.role !== 'worker' ? worker.role : worker.summary || worker.id;
  const effort = worker.effort || modelKey(identifier).match(EFFORT_SUFFIX)?.[1];
  const providerLabel = provider?.vendor || worker.provider || provider?.id || 'Not reported';
  const status = worker.status || 'Not reported';
  const seconds = worker.elapsedSec ?? (Number.isFinite(worker.durationMs) ? worker.durationMs / 1000 : null);
  const duration = Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`.replace(/^0m /, '') : '';
  const title = isLocalProcess ? 'Local Background Process · 0% AI Quota' : `${label} · AI Worker`;
  const body = isLocalProcess ? [
    `**Runner:** ${label}`,
    '**What this is:** A non-AI local command, build, bake, or verification process reported to HiveMind by the workspace (hive_cli.mjs). It uses **0% AI quota** and never consumes model budgets.',
    `**Why it’s here:** ${purpose}`,
    `**Live status:** ${status}${worker.exitCode != null ? ` · Exit code ${worker.exitCode}` : ''}${duration ? ` · Duration ${duration}` : ''}`,
    inInspector ? '**Inspect:** See command output and logs in this Inspector.'
      : canInspect && '**Inspect:** Click this worker row to view its live command output and logs in the Inspector.',
  ] : [
    `**Provider:** ${providerLabel}`,
    effort && `**Effort:** ${EFFORT_LABELS[effort.toLowerCase()] || effort}`,
    `**Task role / purpose:** ${purpose}`,
    `**Live status:** ${status}`,
  ];
  return `<span class="hm-runner-badge${isLocalProcess ? ' is-local' : ''}" data-worker-runner>
    <span class="hm-runner-label">${esc(label)}</span>
    ${renderInfoTip(title, body.filter(Boolean).join('\n'), `data-runner-tip="${esc(key)}" aria-expanded="false"`)}
  </span>`;
}

export function renderWorkerModelCell(worker, providers, avatar) {
  return `<span class="hm-row-model" role="cell">
    ${avatar}
    ${renderWorkerRunnerBadge(worker, providers)}
  </span>`;
}
