import { stateTransaction, withStateTransaction, readStore, writeStore } from './state_db.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getBrowserUsageReadPath,
  getClaudeRlReadPath,
  getClaudeRlWritePath,
  getCodexRlReadPath,
  getFableRlReadPath,
  getStateReadPath,
  getStateWritePath,
  getSwarmStateReadPath, getSwarmStateWritePath,
  readJsonSafe,
  writeJsonAtomic,
} from './paths.mjs';
import { probePlatform } from './platform_probe.mjs';
import { DEFAULT_ROLES_CONFIG, loadRolesConfig, normalizeQuickDecisionPatch, patchRolesConfig, resolveProjectRolesConfig } from './settings_store.mjs';
import { probeCliCapabilities } from './cli_capabilities.mjs';

export const GEMINI_CONFIG_DIR = path.join(os.homedir(), '.gemini', 'config');
export const DEFAULT_USAGE_STATE_PATH = path.join(GEMINI_CONFIG_DIR, 'hivemind', 'usage_state.json');
export const DEFAULT_CLAUDE_LIMITS_PATH = path.join(GEMINI_CONFIG_DIR, 'hivemind', 'claude_rate_limits.json');

export const VALID_PRIORITIES = new Set(['BURN', 'NORMAL', 'SAVE']);
import { BUILTIN_MODELS, BUILT_IN_PROVIDER_IDS, DEFAULT_PROVIDER_ORDER, DEFAULT_COUNCIL_REVIEWERS,
  defaultUsageState, defaultWorkflowSettings, findProvider, isUnentitledOrPreviewModelId } from './provider_catalog.mjs';
export { BUILT_IN_PROVIDER_IDS, DEFAULT_PROVIDER_ORDER, DEFAULT_COUNCIL_REVIEWERS, defaultUsageState, defaultWorkflowSettings };
export const RATE_LIMIT_SKIP_PCT = 98;
export const PACE_PCT_PER_HOUR = 0.5952; // 100 / 168
export const PACE_PCT_PER_DAY = 14.29;   // 100 / 7

export function providerIdToCouncilSlug(providerOrId, fallbackId = '') {
  const p = typeof providerOrId === 'string' ? BUILTIN_MODELS[providerOrId] : providerOrId;
  if (!p) return fallbackId || providerOrId || '';
  return p.councilSlug || p.modelId || p.id || fallbackId;
}

export function councilSlugToProviderId(slug, providersMap = BUILTIN_MODELS) {
  const raw = String(slug || '').trim();
  return findProvider(providersMap, raw)?.id ?? findProvider(providersMap, raw.split(':')[1])?.id ?? null;
}

function normalizeCouncilReviewersList(rawList, fallbackPrimaryId, providersMap) {
  const out = [];
  const seen = new Set();
  const pushValid = (id) => {
    if (typeof id === 'string' && Object.hasOwn(providersMap, id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  if (Array.isArray(rawList) && rawList.length > 0) {
    for (const id of rawList) pushValid(id);
  }
  if (out.length === 0) {
    pushValid(fallbackPrimaryId);
    for (const id of DEFAULT_COUNCIL_REVIEWERS) {
      if (out.length >= 3) break;
      pushValid(id);
    }
  }
  if (out.length === 0) {
    const firstKey = Object.keys(providersMap)[0];
    if (firstKey) out.push(firstKey);
  }
  return out;
}

export function getUsageStatePath() {
  return getStateReadPath();
}

export function getUsageStateWritePath() {
  return getStateWritePath();
}

export function getClaudeLimitsPath() {
  return getClaudeRlReadPath();
}

export function getClaudeLimitsWritePath() {
  return getClaudeRlWritePath();
}

export function getCodexSessionsDir() {
  return process.env.HIVEMIND_CODEX_SESSIONS_DIR || path.join(os.homedir(), '.codex', 'sessions');
}

function getIsolatedSiblingPath(filename, defaultGetter) {
  if (process.env.HIVEMIND_USAGE_STATE_PATH && !process.env.HIVEMIND_CONFIG_DIR) {
    return path.join(path.dirname(path.resolve(process.env.HIVEMIND_USAGE_STATE_PATH)), filename);
  }
  return defaultGetter();
}

export function atomicWriteJson(filePath, obj) {
  if (filePath === getUsageStateWritePath() || filePath === getSwarmStateWritePath()) writeStore(filePath, obj);
  else writeJsonAtomic(filePath, obj);
  return obj;
}

export function detectCliBinaries() {
  const plat = probePlatform();
  return {
    claude: plat.claude?.path || null,
    codex: plat.codex?.path || null,
    browser: plat.browser?.path || null,
  };
}

const SCOUT_MODEL_RE = /^[a-zA-Z0-9._:/ -]{2,80}$/;
export function normalizeScoutSettings(raw, base = { model: 'off', verbatimCitations: true, summaryCache: true }) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const model = typeof r.model === 'string' && (r.model.trim().toLowerCase() === 'off' || SCOUT_MODEL_RE.test(r.model.trim()))
    ? (r.model.trim().toLowerCase() === 'off' ? 'off' : r.model.trim())
    : base.model;
  return {
    model,
    verbatimCitations: typeof r.verbatimCitations === 'boolean' ? r.verbatimCitations : base.verbatimCitations,
    summaryCache: typeof r.summaryCache === 'boolean' ? r.summaryCache : base.summaryCache,
  };
}

function slugifyProviderId(input) {
  const base = String(input || 'custom-model')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return base || 'custom_model';
}

function vendorMeta(vendor = 'custom') {
  const v = String(vendor || 'custom').toLowerCase();
  if (v === 'claude' || v === 'anthropic') return { vendor: 'claude', color: '#f59e0b', label: 'Anthropic', defaultCli: 'claude', defaultPool: 'claude' };
  if (v === 'codex' || v === 'openai' || v === 'gpt') return { vendor: 'codex', color: '#3b82f6', label: 'OpenAI', defaultCli: 'codex', defaultPool: 'codex' };
  if (v === 'gemini' || v === 'google') return { vendor: 'gemini', color: '#22c55e', label: 'Google', defaultCli: 'gemini', defaultPool: 'switch-only' };
  if (v === 'local' || v === 'ollama' || v === 'lmstudio') return { vendor: 'local', color: '#14b8a6', label: 'Local', defaultCli: 'local', defaultPool: 'switch-only' };
  return { vendor: 'custom', color: '#a855f7', label: 'Custom', defaultCli: 'antigravity', defaultPool: 'switch-only' };
}

function normalizeCustomProvider(raw, existingOverride = null) {
  raw = { ...raw, ...existingOverride, id: raw.id };
  const vm = vendorMeta(raw.vendor);
  const name = String(raw.name || raw.modelId || raw.id || 'Custom Model').trim();
  const modelId = String(raw.modelId || name).trim();
  const id = String(raw.id || slugifyProviderId(modelId || name));
  // Provider-owned metadata can contain case-sensitive pool/driver IDs and
  // effort names that the bundled CLI adapters have never seen.
  const cliDriver = String(raw.cliDriver || vm.defaultCli);
  const quotaPool = String(raw.quotaPool || vm.defaultPool);
  const effort = typeof raw.effort === 'string' && raw.effort ? raw.effort : 'high';
  const effortDisp = effort === 'xhigh' ? 'XHigh' : (effort.charAt(0).toUpperCase() + effort.slice(1));
  const endpointUrl = typeof raw.endpointUrl === 'string' && raw.endpointUrl.trim() ? raw.endpointUrl.trim() : '';
  const switchOnly = quotaPool !== 'codex' && quotaPool !== 'claude';
  const prioCandidate = existingOverride?.priority ?? raw.priority;
  const priority = VALID_PRIORITIES.has(prioCandidate) ? prioCandidate : 'NORMAL';
  const resetUsed = Boolean(existingOverride?.resetUsed ?? raw.resetUsed);
  return {
    ...raw,
    id,
    name,
    modelId,
    vendor: raw.vendor || vm.vendor,
    cliDriver,
    quotaPool,
    effort,
    endpointUrl,
    modelLabel: raw.modelLabel || (endpointUrl ? `${modelId} · ${vm.label} (${endpointUrl})` : `${modelId} · ${effortDisp} · ${vm.label}`),
    cliLabel: raw.cliLabel || (cliDriver === 'codex' ? 'codex.exe' : (cliDriver === 'claude' ? 'claude.exe' : (cliDriver === 'gemini' ? 'Antigravity Swarm' : (cliDriver === 'local' ? (endpointUrl || 'Local endpoint') : cliDriver)))),
    color: raw.color || vm.color,
    roleScope: raw.roleScope || 'worker',
    switchOnly: raw.switchOnly ?? switchOnly,
    priority,
    resetUsed,
    isCustom: true,
  };
}

function normalizeOrderArray(rawOrder, mergedProviders) {
  const validIds = Object.keys(mergedProviders);
  const out = [];
  const seen = new Set();
  if (Array.isArray(rawOrder)) {
    for (const id of rawOrder) {
      if (typeof id === 'string' && Object.hasOwn(mergedProviders, id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  for (const id of DEFAULT_PROVIDER_ORDER) {
    if (mergedProviders[id] && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const id of validIds) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

// Keep project writes separate from the legacy workflow inherited by untouched workspaces.
const projectWorkflowScope = Symbol('projectWorkflowScope');

export function activeWorkflowProjectId() {
  return readStore(getSwarmStateReadPath(), null, getSwarmStateWritePath())?.activeProjectId || 'workspace';
}

const usageTransaction = stateTransaction(getUsageStateWritePath);

export function readUsageState(projectId = activeWorkflowProjectId(), { writeDefaults = true } = {}) {
  return writeDefaults
    ? withStateTransaction(getUsageStateWritePath(), () => loadUsageState(projectId, true))
    : loadUsageState(projectId, false);
}

function loadUsageState(projectId, writeDefaults) {
  const readPath = getUsageStatePath();
  const writePath = getUsageStateWritePath();
  const def = defaultUsageState();
  syncStages(def.workflow);
  {
    const parsed = readStore(readPath, null, writePath);
    if (parsed && typeof parsed === 'object') {
      const mergedProviders = {};
      for (const [id, base] of Object.entries(def.providers)) {
        const cur = parsed.providers?.[id] || {};
        const prioRaw = cur.priority ?? cur.prio;
        const prioNorm = String(prioRaw || '').toUpperCase() === 'PRIMARY' ? 'BURN' : String(prioRaw || '').toUpperCase();
        mergedProviders[id] = {
          ...base,
          ...cur,
          id,
          ...(cur.modelId && cur.modelId !== base.modelId && !cur.councilSlug ? { councilSlug: cur.modelId } : {}),
          priority: VALID_PRIORITIES.has(prioNorm) ? prioNorm : base.priority,
          resetUsed: Boolean(cur.resetUsed ?? (cur.freeReset === false)),
          isCustom: false,
        };
      }
      const customProviders = [];
      const rawCustomList = [
        ...(Array.isArray(parsed.customProviders) ? parsed.customProviders : []),
        ...Object.entries(parsed.providers || {}).filter(([id]) => !BUILT_IN_PROVIDER_IDS.has(id)).map(([id, p]) => ({ ...p, id })),
      ];
      for (const rawCp of rawCustomList) {
        if (!rawCp || typeof rawCp !== 'object') continue;
        const norm = normalizeCustomProvider(rawCp, parsed.providers?.[rawCp.id]);
        if (mergedProviders[norm.id]) continue;
        mergedProviders[norm.id] = norm;
        customProviders.push(norm);
      }
      const queenProvider = (typeof parsed.queenProvider === 'string' && Object.hasOwn(mergedProviders, parsed.queenProvider))
        ? parsed.queenProvider
        : def.queenProvider;
      const baseWf = defaultWorkflowSettings();
      const scopedWf = Object.hasOwn(parsed.projectWorkflows || {}, projectId) ? parsed.projectWorkflows[projectId] : null;
      const rawWf = normalizeStagePatch(scopedWf || parsed.workflow || {});
      const validProv = (id, fb) => (typeof id === 'string' && Object.hasOwn(mergedProviders, id) ? id : fb);
      const validSecondPolicies = new Set(['mandatory', 'optional', 'off']);
      const secondReviewPolicy = validSecondPolicies.has(rawWf.secondReviewPolicy)
        ? rawWf.secondReviewPolicy
        : (rawWf.stages?.secondReviewer === false ? 'off' : baseWf.secondReviewPolicy);
      const workflow = {
        quickDecision: normalizeQuickDecisionPatch(scopedWf?.quickDecision, { strict: false }),
        maxSelfLoopTries: Number.isFinite(Number(rawWf.maxSelfLoopTries))
          ? Math.min(50, Math.max(1, Math.round(Number(rawWf.maxSelfLoopTries))))
          : baseWf.maxSelfLoopTries,
        maxEscalationTries: Number.isFinite(Number(rawWf.maxEscalationTries))
          ? Math.min(50, Math.max(1, Math.round(Number(rawWf.maxEscalationTries))))
          : baseWf.maxEscalationTries,
        queenFallback: ['orchestrate_only', 'take_over'].includes(rawWf.queenFallback)
          ? rawWf.queenFallback
          : baseWf.queenFallback,
        maxQueenTries: Number.isFinite(Number(rawWf.maxQueenTries))
          ? Math.min(3, Math.max(1, Math.round(Number(rawWf.maxQueenTries))))
          : baseWf.maxQueenTries,
        targetQualityScore: Number.isFinite(Number(rawWf.targetQualityScore))
          ? Math.min(10, Math.max(7, Math.round(Number(rawWf.targetQualityScore) * 2) / 2))
          : baseWf.targetQualityScore,
        secondReviewPolicy,
        scout: normalizeScoutSettings(rawWf.scout, baseWf.scout),
        stages: {
          fastBuilder: rawWf.stages?.fastBuilder !== undefined ? Boolean(rawWf.stages.fastBuilder) : baseWf.stages.fastBuilder,
          escalation: rawWf.stages?.escalation !== undefined ? Boolean(rawWf.stages.escalation) : baseWf.stages.escalation,
          secondReviewer: secondReviewPolicy !== 'off' && (rawWf.stages?.secondReviewer !== undefined ? Boolean(rawWf.stages.secondReviewer) : baseWf.stages.secondReviewer),
          finalReviewer: rawWf.stages?.finalReviewer !== undefined ? Boolean(rawWf.stages.finalReviewer) : baseWf.stages.finalReviewer,
          queenSignoff: rawWf.stages?.queenSignoff !== undefined ? Boolean(rawWf.stages.queenSignoff) : baseWf.stages.queenSignoff,
        },
        roles: (() => {
          const legacySecond = validProv(rawWf.roles?.secondReviewer, baseWf.roles.secondReviewer);
          const councilReviewers = normalizeCouncilReviewersList(rawWf.roles?.councilReviewers, legacySecond, mergedProviders);
          return {
            worker: validProv(rawWf.roles?.worker, baseWf.roles.worker),
            escalation: validProv(rawWf.roles?.escalation, baseWf.roles.escalation),
            secondReviewer: councilReviewers[0] || legacySecond,
            councilReviewers,
            finalReviewer: validProv(rawWf.roles?.finalReviewer, baseWf.roles.finalReviewer),
            queen: validProv(rawWf.roles?.queen, queenProvider),
          };
        })(),
      };
      syncStages(workflow);
      const hiddenProviders = Array.isArray(parsed.hiddenProviders)
        ? [...new Set(parsed.hiddenProviders.filter((id) => typeof id === 'string' && Object.hasOwn(mergedProviders, id)))]
        : [];
      const customConfigDirs = {
        codex: typeof parsed.customConfigDirs?.codex === 'string' ? parsed.customConfigDirs.codex.trim() : '',
        claude: typeof parsed.customConfigDirs?.claude === 'string' ? parsed.customConfigDirs.claude.trim() : '',
        gemini: typeof parsed.customConfigDirs?.gemini === 'string' ? parsed.customConfigDirs.gemini.trim() : '',
      };
      const order = normalizeOrderArray(parsed.order, mergedProviders);
      return {
        ...def,
        ...parsed,
        version: def.version,
        order,
        queenProvider: workflow.roles.queen,
        queenModel: mergedProviders[workflow.roles.queen]?.name || def.queenModel,
        workflow,
        ...(scopedWf ? { [projectWorkflowScope]: {
          projectId, workflow: parsed.workflow, queenProvider: parsed.queenProvider, queenModel: parsed.queenModel,
        } } : {}),
        customProviders,
        hiddenProviders,
        customConfigDirs,
        providers: mergedProviders,
      };
    }
  }
  return writeDefaults ? atomicWriteJson(writePath, def) : def;
}

// The four stage assignments are provider IDs, never display names. Keep
// roles and enable flags in sync for callers using the earlier settings API.
export function stageAssignments(wf) {
  return { builder: wf.stages.builder, escalator: wf.stages.escalator,
    reviewCouncil: [...wf.stages.reviewCouncil], approver: wf.stages.approver };
}

function normalizeStagePatch(patch) {
  const { stages, roles } = patch;
  if (!stages) return patch;
  const mapped = { ...roles };
  const flags = { ...stages };
  for (const [slot, role, flag] of [['builder', 'worker', 'fastBuilder'], ['escalator', 'escalation', 'escalation'], ['approver', 'queen', 'queenSignoff']]) {
    const value = stages[slot];
    if (typeof value === 'string') mapped[role] = value;
    if (value?.provider !== undefined) mapped[role] = value.provider;
    if (typeof value?.enabled === 'boolean') flags[flag] = value.enabled;
  }
  if (Array.isArray(stages.reviewCouncil)) mapped.councilReviewers = stages.reviewCouncil.map(v => v?.provider ?? v);
  return { ...patch, stages: flags, roles: mapped };
}

// Legacy JavaScript clients may write either spelling. Keep a single value
// in stages, including in-place edits to the review council array.
function syncStages(workflow) {
  const { roles, stages } = workflow;
  for (const [role, stage] of Object.entries({
    worker: 'builder', escalation: 'escalator', councilReviewers: 'reviewCouncil', queen: 'approver',
  })) {
    stages[stage] = roles[role];
    Object.defineProperty(roles, role, {
      enumerable: true, configurable: true,
      get: () => workflow.stages[stage],
      set: value => { workflow.stages[stage] = value; },
    });
  }
}

export function workflowToPipelineMirror(wf) {
  return {
    stages: stageAssignments(wf),
    fastBuilder: !!wf.stages?.fastBuilder,
    autoEscalation: !!wf.stages?.escalation,
    secondOpinion: wf.secondReviewPolicy !== 'off' && !!wf.stages?.secondReviewer,
    queenSignOff: !!wf.stages?.queenSignoff,
    maxSelfLoopTries: wf.maxSelfLoopTries,
    maxEscalationTries: wf.maxEscalationTries,
    targetQualityScore: wf.targetQualityScore,
    scoutModel: wf.scout?.model ?? 'off',
    scoutCitations: wf.scout?.verbatimCitations !== false,
    scoutCache: wf.scout?.summaryCache !== false,
  };
}

export function diffPipelineMirror(a, b) {
  return Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b?.[k]));
}

// The global mirror follows the active workspace. An explicit pipeline run for
// another project still resolves that project's isolated workflow separately.
export function syncPipelineConfigs({ projectId, write = true } = {}) {
  const activeProjectId = activeWorkflowProjectId();
  const mirrorProjectId = projectId === activeProjectId ? projectId : activeProjectId;
  const want = workflowToPipelineMirror(readUsageState(mirrorProjectId, { writeDefaults: false }).workflow);
  const drift = diffPipelineMirror(want, loadRolesConfig().pipeline);
  if (drift.length && write) patchRolesConfig({ pipeline: want });
  return { drift, synced: drift.length > 0 && write, pipeline: want };
}

export const writeUsageState = usageTransaction((state) => {
  const wf = state.workflow;
  if (wf?.stages && wf.roles) {
    const { builder, escalator, reviewCouncil, approver } = wf.stages;
    if (builder != null) wf.roles.worker = builder;
    if (escalator != null) wf.roles.escalation = escalator;
    if (Array.isArray(reviewCouncil)) {
      wf.roles.councilReviewers = reviewCouncil;
      wf.roles.secondReviewer = reviewCouncil[0] ?? wf.roles.secondReviewer;
    }
    if (approver != null) wf.roles.queen = approver;
  }
  state.updatedAt = new Date().toISOString();
  if (Array.isArray(state.customProviders)) {
    state.customProviders = state.customProviders.map((cp) => (state.providers?.[cp.id] ? { ...cp, ...state.providers[cp.id], isCustom: true } : cp));
  }
  state.order = normalizeOrderArray(state.order, state.providers || {});
  const scope = state[projectWorkflowScope];
  if (!scope) return atomicWriteJson(getUsageStateWritePath(), state);
  const { projectId, ...globalWorkflow } = scope;
  state.projectWorkflows = { ...state.projectWorkflows, [projectId]: state.workflow };
  atomicWriteJson(getUsageStateWritePath(), { ...state, ...globalWorkflow });
  return state;
});

export const setProviderPriority = usageTransaction((providerId, priority) => {
  const normalized = String(priority || '').toUpperCase() === 'PRIMARY' ? 'BURN' : String(priority || '').toUpperCase();
  if (!VALID_PRIORITIES.has(normalized)) {
    throw new Error(`Invalid priority "${priority}". Expected PRIMARY (BURN), NORMAL, or SAVE.`);
  }
  const state = readUsageState();
  if (!Object.hasOwn(state.providers, providerId)) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  state.providers[providerId].priority = normalized;
  return writeUsageState(state);
});

export const setProviderOrder = usageTransaction((order) => {
  if (!Array.isArray(order) || order.length === 0) {
    throw new Error('order must be a non-empty array of provider IDs.');
  }
  const state = readUsageState();
  const validIds = new Set(Object.keys(state.providers));
  for (const id of order) {
    if (typeof id !== 'string' || !validIds.has(id)) {
      throw new Error(`Unknown provider in order: "${id}". Valid: ${[...validIds].join(', ')}`);
    }
  }
  state.order = normalizeOrderArray(order, state.providers);
  return writeUsageState(state);
});

export const setProviderResetUsed = usageTransaction((providerId, resetUsed) => {
  const state = readUsageState();
  if (!Object.hasOwn(state.providers, providerId)) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  state.providers[providerId].resetUsed = Boolean(resetUsed);
  return writeUsageState(state);
});

export const setQueenProvider = usageTransaction((providerId) => {
  const state = readUsageState();
  const prov = Object.hasOwn(state.providers, providerId) && state.providers[providerId];
  if (!prov) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  if (prov.priority === 'SAVE') {
    throw new Error(`Provider "${prov.name}" is Save-locked. Switch it to Priority or Auto before assigning as Queen Bee.`);
  }
  state.queenProvider = providerId;
  state.queenModel = prov.name;
  state.workflow = state.workflow || defaultWorkflowSettings();
  state.workflow.roles.queen = providerId;
  state.workflow.stages.approver = providerId;
  return writeUsageState(state);
});

export const updateWorkflowSettings = usageTransaction((patch = {}) => {
  patch = normalizeStagePatch(patch);
  const state = readUsageState();
  const wf = state.workflow || defaultWorkflowSettings();
  if (patch.quickDecision && !patch.projectId) {
    throw new Error('A project ID is required to update the Quick Decision pre-check.');
  }
  if (patch.projectId) {
    if (patch.projectId !== activeWorkflowProjectId()) {
      throw new Error('The active workspace changed. Reopen Project Settings to edit this project.');
    }
    state[projectWorkflowScope] ??= {
      projectId: patch.projectId,
      workflow: structuredClone(wf),
      queenProvider: state.queenProvider,
      queenModel: state.queenModel,
    };
  }

  if (patch.quickDecision) {
    wf.quickDecision = { ...wf.quickDecision, ...normalizeQuickDecisionPatch(patch.quickDecision) };
  }
  if (patch.maxSelfLoopTries !== undefined) {
    const n = Math.round(Number(patch.maxSelfLoopTries));
    if (Number.isFinite(n)) wf.maxSelfLoopTries = Math.min(50, Math.max(1, n));
  }
  if (patch.maxEscalationTries !== undefined) {
    const n = Math.round(Number(patch.maxEscalationTries));
    if (Number.isFinite(n)) wf.maxEscalationTries = Math.min(50, Math.max(1, n));
  }
  if (typeof patch.queenFallback === 'string' && ['orchestrate_only', 'take_over'].includes(patch.queenFallback)) {
    wf.queenFallback = patch.queenFallback;
  }
  if (patch.maxQueenTries !== undefined) {
    const n = Math.round(Number(patch.maxQueenTries));
    if (Number.isFinite(n)) wf.maxQueenTries = Math.min(3, Math.max(1, n));
  }
  if (patch.targetQualityScore !== undefined) {
    const s = Math.round(Number(patch.targetQualityScore) * 2) / 2;
    if (Number.isFinite(s)) wf.targetQualityScore = Math.min(10, Math.max(7, s));
  }
  if (patch.scout && typeof patch.scout === 'object') {
    wf.scout = normalizeScoutSettings({ ...wf.scout, ...patch.scout }, normalizeScoutSettings(wf.scout));
  }
  if (typeof patch.secondReviewPolicy === 'string' && ['mandatory', 'optional', 'off'].includes(patch.secondReviewPolicy)) {
    wf.secondReviewPolicy = patch.secondReviewPolicy;
    wf.stages.secondReviewer = patch.secondReviewPolicy !== 'off';
  }
  if (patch.stages && typeof patch.stages === 'object') {
    for (const key of ['fastBuilder', 'escalation', 'secondReviewer', 'finalReviewer', 'queenSignoff']) {
      if (typeof patch.stages[key] === 'boolean') {
        wf.stages[key] = patch.stages[key];
        if (key === 'secondReviewer') {
          wf.secondReviewPolicy = patch.stages[key] ? (wf.secondReviewPolicy === 'off' ? 'mandatory' : wf.secondReviewPolicy) : 'off';
        }
      }
    }
  }
  if (patch.roles && typeof patch.roles === 'object') {
    const prevCouncil = Array.isArray(wf.roles?.councilReviewers) && wf.roles.councilReviewers.length > 0
      ? wf.roles.councilReviewers
      : [wf.roles?.secondReviewer || DEFAULT_COUNCIL_REVIEWERS[0]];

    for (const key of ['worker', 'escalation', 'secondReviewer', 'finalReviewer', 'queen']) {
      if (typeof patch.roles[key] === 'string') {
        const prov = Object.hasOwn(state.providers, patch.roles[key]) && state.providers[patch.roles[key]];
        if (!prov) throw new Error(`Unknown provider "${patch.roles[key]}" for role "${key}".`);
        if (key === 'queen' && prov.priority === 'SAVE') {
          throw new Error(`Provider "${prov.name}" is Save-locked. Unlock it before assigning as Queen Bee.`);
        }
        wf.roles[key] = patch.roles[key];
      }
    }

    if (Array.isArray(patch.roles.councilReviewers)) {
      const nextCouncil = [];
      const seen = new Set();
      for (const rawId of patch.roles.councilReviewers) {
        if (typeof rawId !== 'string' || !rawId.trim()) continue;
        const id = rawId.trim();
        const prov = Object.hasOwn(state.providers, id) && state.providers[id];
        if (!prov) throw new Error(`Unknown provider "${id}" for role "councilReviewers".`);
        if (prov.priority === 'SAVE' && !prevCouncil.includes(id)) {
          throw new Error(`Provider "${prov.name}" is Save-locked. Unlock it in Models & quota before adding to Review Council.`);
        }
        if (!seen.has(id)) {
          seen.add(id);
          nextCouncil.push(id);
        }
      }
      if (nextCouncil.length === 0) {
        throw new Error('Review Council requires at least 1 model.');
      }
      wf.roles.councilReviewers = nextCouncil;
      wf.roles.secondReviewer = nextCouncil[0];
    } else if (typeof patch.roles.secondReviewer === 'string') {
      const primary = wf.roles.secondReviewer;
      wf.roles.councilReviewers = [primary, ...prevCouncil.filter((id) => id !== primary && state.providers[id])];
    } else if (!Array.isArray(wf.roles.councilReviewers) || wf.roles.councilReviewers.length === 0) {
      wf.roles.councilReviewers = normalizeCouncilReviewersList(null, wf.roles.secondReviewer, state.providers);
      wf.roles.secondReviewer = wf.roles.councilReviewers[0];
    }
  }

  state.workflow = wf;
  if (wf.roles.queen && state.providers[wf.roles.queen]) {
    state.queenProvider = wf.roles.queen;
    state.queenModel = state.providers[wf.roles.queen].name;
  }
  const saved = writeUsageState(state);
  syncPipelineConfigs();
  return saved;
});

export const setProviderHidden = usageTransaction((providerId, hidden) => {
  const id = String(providerId || '').trim();
  const state = readUsageState();
  if (!Object.hasOwn(state.providers, id)) {
    throw new Error(`Unknown provider "${id}".`);
  }
  const set = new Set(Array.isArray(state.hiddenProviders) ? state.hiddenProviders : []);
  if (hidden) set.add(id);
  else set.delete(id);
  state.hiddenProviders = [...set];
  return writeUsageState(state);
});

export const addCustomProvider = usageTransaction(({ name, modelId, vendor = 'custom', cliDriver, quotaPool, effort = 'high', endpointUrl = '', priority = 'NORMAL' }) => {
  const cleanName = String(name || '').trim();
  const cleanModelId = String(modelId || cleanName).trim();
  if (!cleanName) throw new Error('Model display name is required.');

  const state = readUsageState();
  const existingByName = Object.values(state.providers).find((p) =>
    p.name.toLowerCase() === cleanName.toLowerCase() ||
    (p.modelId && p.modelId.toLowerCase() === cleanModelId.toLowerCase()));
  if (existingByName) {
    throw new Error(`Model "${existingByName.name}" is already configured.`);
  }

  let baseId = slugifyProviderId(cleanModelId || cleanName);
  if (BUILT_IN_PROVIDER_IDS.has(baseId)) baseId = `custom_${baseId}`;
  let id = baseId;
  let suffix = 2;
  while (state.providers[id]) id = `${baseId}_${suffix++}`;

  const rawPriority = String(priority || 'NORMAL').toUpperCase();
  const normPriority = rawPriority === 'PRIMARY' ? 'BURN' : (VALID_PRIORITIES.has(rawPriority) ? rawPriority : 'NORMAL');
  const provider = normalizeCustomProvider({
    id,
    name: cleanName,
    modelId: cleanModelId,
    vendor,
    cliDriver,
    quotaPool,
    effort,
    endpointUrl,
    priority: normPriority,
  });

  state.providers[id] = provider;
  state.customProviders = [...(state.customProviders || []), provider];
  state.order = normalizeOrderArray([...(state.order || []), id], state.providers);
  writeUsageState(state);
  return { provider, state };
});

export const removeCustomProvider = usageTransaction((providerId) => {
  const id = String(providerId || '').trim();
  if (!id) throw new Error('Provider ID is required.');
  if (BUILT_IN_PROVIDER_IDS.has(id)) {
    throw new Error(`Built-in core provider "${id}" cannot be removed. Set it to Save to lock it off instead.`);
  }
  const state = readUsageState();
  if (!Object.hasOwn(state.providers, id)) {
    throw new Error(`Unknown custom provider "${id}".`);
  }
  delete state.providers[id];
  state.customProviders = (state.customProviders || []).filter((cp) => cp.id !== id);
  state.order = (state.order || []).filter((x) => x !== id);

  const defWf = defaultWorkflowSettings();
  state.workflow = state.workflow || defWf;
  for (const key of ['worker', 'escalation', 'secondReviewer', 'finalReviewer', 'queen']) {
    if (state.workflow.roles?.[key] === id) {
      state.workflow.roles[key] = defWf.roles[key];
    }
  }
  if (Array.isArray(state.workflow.roles?.councilReviewers)) {
    const filtered = state.workflow.roles.councilReviewers.filter((x) => x !== id && state.providers[x]);
    state.workflow.roles.councilReviewers = filtered.length > 0
      ? filtered
      : normalizeCouncilReviewersList(null, defWf.roles.secondReviewer, state.providers);
    state.workflow.roles.secondReviewer = state.workflow.roles.councilReviewers[0];
  }
  if (state.queenProvider === id) {
    state.queenProvider = defWf.roles.queen;
    state.queenModel = state.providers[state.queenProvider]?.name || state.queenProvider;
  }
  writeUsageState(state);
  return { removedId: id, state };
});

function isLegacyDeprecatedModelId(modelId) {
  const low = String(modelId || '').toLowerCase().trim();
  return /^(?:claude-(?:[234]|(?:opus|sonnet|haiku)-[234])(?:[-.]|$)|gpt-(?:3|4o?|5)(?:[-.]|$)|gemini-(?:1|2|3)(?:[-.]|$)|o[134](?:-|$))/.test(low);
}

function readJsonFileSafe(filePath, maxBytes = 2 * 1024 * 1024) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size > maxBytes) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function verifyModelAccess({ name = '', modelId = '', vendor = '', cliDriver = '', endpointUrl = '' } = {}) {
  const cleanName = String(name || '').trim();
  const cleanModelId = String(modelId || cleanName).trim();
  const displayName = cleanName || cleanModelId || 'this model';
  const lowVendor = String(vendor || '').toLowerCase();
  const lowCli = String(cliDriver || '').toLowerCase();

  if (lowVendor === 'local' || lowCli === 'local' || String(endpointUrl || '').trim()) {
    return { accessible: true, modelName: displayName, reason: 'Local endpoint model.' };
  }

  if (isUnentitledOrPreviewModelId(cleanModelId) || isUnentitledOrPreviewModelId(cleanName)) {
    return {
      accessible: false,
      modelName: displayName,
      reason: `Your account doesn't currently have access to ${displayName} — skipped so your roster stays clean.`,
    };
  }

  const home = os.homedir();
  const state = readUsageState();
  const customDirs = state.customConfigDirs || {};

  if (lowVendor === 'codex' || lowCli === 'codex') {
    const codexDirs = [customDirs.codex, process.env.CODEX_HOME, path.join(home, '.codex')].filter(Boolean);
    const needle = cleanModelId.toLowerCase();
    for (const dir of codexDirs) {
      const parsed = readJsonFileSafe(path.join(dir, 'models_cache.json'));
      const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.models) ? parsed.models : []);
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const slug = String(item.slug || item.id || item.model || '').toLowerCase();
        if (slug && slug === needle && (item.visibility === 'hidden' || item.supported_in_api === false)) {
          return {
            accessible: false,
            modelName: displayName,
            reason: `Your account doesn't currently have access to ${displayName} — skipped so your roster stays clean.`,
          };
        }
      }
    }
  }

  if (lowVendor === 'claude' || lowCli === 'claude') {
    const claudeJsonPath = process.env.HIVEMIND_CLAUDE_JSON_PATH || path.join(home, '.claude.json');
    const parsed = readJsonFileSafe(claudeJsonPath);
    if (parsed && parsed.hasAvailableSubscription === false && !parsed.oauthAccount) {
      return {
        accessible: false,
        modelName: displayName,
        reason: `Your account doesn't currently have access to ${displayName} — skipped so your roster stays clean.`,
      };
    }
  }

  return { accessible: true, modelName: displayName, reason: 'Verified available for routing.' };
}

function inferModelDiscovery(modelId, source, explicitDisplayName = null) {
  const low = String(modelId || '').toLowerCase().trim();
  if (!low || low.length < 3 || low.length > 64) return null;
  let vendor = 'custom';
  let cliDriver = 'antigravity';
  let quotaPool = 'switch-only';
  if (low.includes('claude')) {
    vendor = 'claude';
    cliDriver = 'claude';
    quotaPool = 'claude';
  } else if (low.includes('gpt') || low.includes('codex')) {
    vendor = 'codex';
    cliDriver = 'codex';
    quotaPool = 'codex';
  } else if (low.includes('gemini')) {
    vendor = 'gemini';
    cliDriver = 'gemini';
    quotaPool = 'switch-only';
  } else {
    return null;
  }
  const displayName = explicitDisplayName || modelId
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bGpt\b/g, 'GPT');
  return {
    name: displayName,
    modelId,
    vendor,
    cliDriver,
    quotaPool,
    effort: findProvider(BUILTIN_MODELS, modelId)?.effort ?? 'high',
    source,
  };
}

export function discoverCliModels() {
  const state = readUsageState();
  const existingNames = new Set(Object.values(state.providers).map((p) => p.name.toLowerCase()));
  const existingModelIds = new Set(Object.values(state.providers).map((p) => String(p.modelId || p.id).toLowerCase()));
  const home = os.homedir();
  const customDirs = state.customConfigDirs || {};

  const uniqDirs = (arr) => {
    const out = [];
    const seen = new Set();
    for (const d of arr) {
      if (!d || typeof d !== 'string' || !d.trim()) continue;
      const resolved = path.resolve(d.trim());
      const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(resolved);
      }
    }
    return out;
  };

  const codexDirs = uniqDirs([customDirs.codex, process.env.CODEX_HOME, path.join(home, '.codex')]);
  const claudeDirs = uniqDirs([customDirs.claude, process.env.CLAUDE_CONFIG_DIR, path.join(home, '.claude')]);
  const geminiDirs = uniqDirs([
    customDirs.gemini,
    process.env.GEMINI_CLI_HOME,
    process.env.XDG_CONFIG_HOME ? path.join(process.env.XDG_CONFIG_HOME, 'gemini') : '',
    path.join(home, '.gemini'),
    path.join(home, '.gemini', 'antigravity'),
  ]);

  const foundMap = new Map();
  const addCandidate = (token, source, { explicitUserModel = false, displayName = null } = {}) => {
    const clean = String(token || '').trim().replace(/[.,;:]+$/, '');
    const key = clean.toLowerCase();
    if (!key || foundMap.has(key)) return;
    if (isUnentitledOrPreviewModelId(key) || (displayName && isUnentitledOrPreviewModelId(displayName))) return;
    if (!explicitUserModel && isLegacyDeprecatedModelId(key)) return;
    const info = inferModelDiscovery(clean, source, displayName);
    if (!info) return;
    foundMap.set(key, {
      ...info,
      alreadyAdded: existingModelIds.has(key) || existingNames.has(info.name.toLowerCase()),
    });
  };

  const scanClaudeJsonConfig = (filePath, sourceLabel) => {
    const parsed = readJsonFileSafe(filePath, 2 * 1024 * 1024);
    if (!parsed || typeof parsed !== 'object') return;
    const directFields = [
      parsed.model,
      parsed.defaultModel,
      parsed.primaryModel,
      parsed.subagentModel,
      parsed.env?.ANTHROPIC_MODEL,
      parsed.env?.CLAUDE_CODE_SUBAGENT_MODEL,
      parsed.env?.ANTHROPIC_DEFAULT_OPUS_MODEL,
      parsed.env?.ANTHROPIC_DEFAULT_SONNET_MODEL,
    ];
    for (const val of directFields) {
      if (typeof val === 'string' && val.trim()) {
        addCandidate(val, sourceLabel, { explicitUserModel: true });
      }
    }
    if (parsed.projects && typeof parsed.projects === 'object') {
      for (const proj of Object.values(parsed.projects)) {
        if (proj && typeof proj === 'object' && typeof proj.model === 'string' && proj.model.trim()) {
          addCandidate(proj.model, sourceLabel, { explicitUserModel: true });
        }
      }
    }
  };

  const modelRe = /\b((?:claude|gpt|gemini)[-_][a-z0-9._-]{1,42})\b/gi;
  const scanTextFile = (filePath, sourceLabel, maxBytes = 512 * 1024) => {
    try {
      if (!fs.existsSync(filePath)) return;
      const st = fs.statSync(filePath);
      if (!st.isFile() || st.size > maxBytes) return;
      const raw = fs.readFileSync(filePath, 'utf8');
      const explicitRe = /(?:"model"|\bmodel\s*=)\s*[:=]?\s*["']([^"']{3,64})["']/gi;
      let em;
      while ((em = explicitRe.exec(raw)) !== null) {
        addCandidate(em[1], sourceLabel, { explicitUserModel: true });
      }
      modelRe.lastIndex = 0;
      let m;
      while ((m = modelRe.exec(raw)) !== null) {
        addCandidate(m[1], sourceLabel, { explicitUserModel: false });
      }
    } catch { /* ignore unreadable config files */ }
  };

  for (const dir of codexDirs) {
    scanTextFile(path.join(dir, 'config.toml'), `${path.basename(dir)}/config.toml`, 512 * 1024);
    const cachePath = path.join(dir, 'models_cache.json');
    try {
      const parsed = readJsonFileSafe(cachePath, 2 * 1024 * 1024);
      if (parsed) {
        const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.models) ? parsed.models : []);
        for (const item of items) {
          if (item && typeof item === 'object' && (item.visibility === 'hidden' || item.supported_in_api === false)) continue;
          const slug = typeof item === 'string' ? item : (item?.slug || item?.id || item?.model || '');
          const dName = typeof item === 'object' ? (item?.display_name || item?.displayName || null) : null;
          if (slug) addCandidate(slug, `${path.basename(dir)}/models_cache.json`, { displayName: dName });
        }
      }
    } catch { /* ignore malformed cache */ }
  }

  for (const dir of claudeDirs) {
    scanClaudeJsonConfig(path.join(dir, 'settings.json'), `${path.basename(dir)}/settings.json`);
    scanClaudeJsonConfig(path.join(dir, 'settings.local.json'), `${path.basename(dir)}/settings.local.json`);
    scanClaudeJsonConfig(path.join(dir, 'config.json'), `${path.basename(dir)}/config.json`);
  }
  const claudeHomeJson = process.env.HIVEMIND_CLAUDE_JSON_PATH || path.join(home, '.claude.json');
  scanClaudeJsonConfig(claudeHomeJson, '~/.claude.json');

  let antigravityDetected = false;
  for (const dir of geminiDirs) {
    scanTextFile(path.join(dir, 'settings.json'), `${path.basename(dir)}/settings.json`);
    scanTextFile(path.join(dir, 'config.json'), `${path.basename(dir)}/config.json`);
    if (fs.existsSync(dir) && dir.toLowerCase().endsWith('antigravity')) {
      antigravityDetected = true;
    }
  }
  if (antigravityDetected) {
    for (const p of Object.values(state.providers)) {
      if (p.cliDriver === 'gemini') addCandidate(p.modelId, 'Antigravity built-in', { displayName: p.name });
    }
    addCandidate('gemini-4-hydrogen', 'Antigravity built-in', { displayName: 'Gemini 4 Hydrogen' });
    addCandidate('claude-opus-5-5', 'Antigravity built-in', { displayName: 'Claude Opus 5.5' });
    addCandidate('claude-sonnet-5-5', 'Antigravity built-in', { displayName: 'Claude Sonnet 5.5' });
  }

  return [...foundMap.values()].slice(0, 32);
}

export function computeWeeklyPace(weekResetDay = 1, weekResetHour = 10, nowDate = new Date()) {
  const anchor = new Date(nowDate);
  const currentDay = nowDate.getDay();
  let daysSince = (currentDay - weekResetDay + 7) % 7;
  if (daysSince === 0 && nowDate.getHours() < weekResetHour) {
    daysSince = 7;
  }
  anchor.setDate(nowDate.getDate() - daysSince);
  anchor.setHours(weekResetHour, 0, 0, 0);

  const elapsedHours = Math.max(0, Math.min(168, (nowDate.getTime() - anchor.getTime()) / 3_600_000));
  const pacePct = Number((elapsedHours * PACE_PCT_PER_HOUR).toFixed(2));
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const hh = String(weekResetHour).padStart(2, '0');
  return {
    weekLabel: `${dayNames[weekResetDay]} ${hh}:00`,
    elapsedHours: Number(elapsedHours.toFixed(1)),
    elapsedDays: Number((elapsedHours / 24).toFixed(2)),
    pacePct: Math.min(100, pacePct),
    pct: Math.min(100, pacePct),
    ratePctPerHour: PACE_PCT_PER_HOUR,
    ratePctPerDay: PACE_PCT_PER_DAY,
  };
}

export function formatResetCountdown(epochSec, nowMs = Date.now()) {
  if (!epochSec || typeof epochSec !== 'number') return null;
  const sec = epochSec > 1e12 ? Math.floor(epochSec / 1000) : Math.floor(epochSec);
  const diffSec = Math.floor(sec - nowMs / 1000);
  if (diffSec <= 0) return 'reset';
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function findNewestRollouts(rootDir, maxDepth = 4, limit = 10, out = [], depth = 0) {
  if (depth > maxDepth || !fs.existsSync(rootDir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(rootDir, e.name);
    if (e.isDirectory()) {
      findNewestRollouts(full, maxDepth, limit, out, depth + 1);
    } else if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl')) {
      try {
        const st = fs.statSync(full);
        out.push({ path: full, mtimeMs: st.mtimeMs });
      } catch { /* ignore */ }
    }
  }
  if (depth === 0) {
    out.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return out.slice(0, limit);
  }
  return out;
}

function readTailSafe(filePath, maxBytes = 524288) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const st = fs.fstatSync(fd);
    const len = Math.min(st.size, maxBytes);
    const start = Math.max(0, st.size - len);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

export function readCodexLiveLimits(nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  let bestRollout = null;

  const dir = getCodexSessionsDir();
  const files = findNewestRollouts(dir, 4, 10);
  for (const f of files) {
    const chunk = readTailSafe(f.path, 524288);
    if (!chunk) continue;
    const lines = chunk.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line || !line.includes('rate_limits')) continue;
      try {
        const obj = JSON.parse(line);
        const rl = obj?.payload?.rate_limits;
        if (!rl) continue;
        let weeklyPct = null;
        let weeklyResetsAt = null;
        let fiveHourPct = null;
        let fiveHourResetsAt = null;
        for (const w of [rl.primary, rl.secondary]) {
          if (!w || typeof w.used_percent !== 'number') continue;
          const mins = Number(w.window_minutes || 0);
          if (mins >= 1440) {
            weeklyPct = Number(w.used_percent);
            weeklyResetsAt = typeof w.resets_at === 'number' ? w.resets_at : null;
          } else {
            fiveHourPct = Number(w.used_percent);
            fiveHourResetsAt = typeof w.resets_at === 'number' ? w.resets_at : null;
          }
        }
        let fiveHourCleared = false;
        if (fiveHourPct !== null && fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
          fiveHourPct = 0;
          fiveHourCleared = true;
        }
        if (weeklyPct !== null && weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
          weeklyPct = 0;
        }
        if (fiveHourPct === null && weeklyPct === null) continue;
        const tsMs = obj.timestamp ? Date.parse(obj.timestamp) : f.mtimeMs;
        bestRollout = {
          found: true,
          planType: rl.plan_type || 'pro',
          weeklyPct,
          weeklyResetsAt,
          fiveHourPct,
          fiveHourResetsAt,
          fiveHourCleared,
          atMs: Number.isFinite(tsMs) ? tsMs : f.mtimeMs,
          updatedAt: obj.timestamp || new Date(f.mtimeMs).toISOString(),
          source: path.basename(f.path),
        };
        break;
      } catch {
        // skip truncated or non-JSON line
      }
    }
    if (bestRollout) break;
  }

  // Also check codex_rate_limits.json written by rl_store.mjs / cli_probe.mjs
  const rlPath = getIsolatedSiblingPath('codex_rate_limits.json', getCodexRlReadPath);
  const rlRaw = readJsonSafe(rlPath, null);
  if (rlRaw && rlRaw.rate_limits && typeof rlRaw.rate_limits === 'object') {
    const rlAt = Number(rlRaw.at) || 0;
    const sec = rlRaw.rate_limits.secondary;
    const pri = rlRaw.rate_limits.primary;
    let weeklyPct = typeof sec?.used_percentage === 'number' ? sec.used_percentage : null;
    const weeklyResetsAt = typeof sec?.resets_at === 'number' ? sec.resets_at : null;
    let fiveHourPct = typeof pri?.used_percentage === 'number' ? pri.used_percentage : null;
    const fiveHourResetsAt = typeof pri?.resets_at === 'number' ? pri.resets_at : null;
    let fiveHourCleared = false;
    if (fiveHourPct !== null && fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
      fiveHourPct = 0;
      fiveHourCleared = true;
    }
    if (weeklyPct !== null && weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
      weeklyPct = 0;
    }
    if (!bestRollout || rlAt > (bestRollout.atMs || 0)) {
      return {
        found: true,
        planType: 'pro',
        weeklyPct: weeklyPct ?? bestRollout?.weeklyPct ?? null,
        weeklyResetsAt: weeklyResetsAt ?? bestRollout?.weeklyResetsAt ?? null,
        fiveHourPct: fiveHourPct ?? bestRollout?.fiveHourPct ?? null,
        fiveHourResetsAt: fiveHourResetsAt ?? bestRollout?.fiveHourResetsAt ?? null,
        fiveHourCleared,
        updatedAt: rlAt ? new Date(rlAt).toISOString() : null,
        source: rlRaw.source || path.basename(rlPath),
      };
    }
  }

  if (bestRollout) return bestRollout;

  return {
    found: false,
    planType: null,
    weeklyPct: null,
    weeklyResetsAt: null,
    fiveHourPct: null,
    fiveHourResetsAt: null,
    fiveHourCleared: false,
    updatedAt: null,
    source: null,
  };
}

function parseClaudeStyleLimitFile(filePath, nowMs = Date.now()) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return {
        found: false,
        weeklyPct: null,
        weeklyResetsAt: null,
        fiveHourPct: null,
        fiveHourResetsAt: null,
        fiveHourCleared: false,
        updatedAt: null,
        source: null,
      };
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
    const nowSec = Math.floor(nowMs / 1000);

    // Support both the flat schema and the nested rate-limit schema
    const rl = raw.rate_limits || {};
    let weeklyPct = typeof raw.weeklyPct === 'number'
      ? raw.weeklyPct
      : (typeof rl.seven_day?.used_percentage === 'number' ? rl.seven_day.used_percentage : null);
    const weeklyResetsAt = typeof raw.weeklyResetsAt === 'number'
      ? raw.weeklyResetsAt
      : (typeof rl.seven_day?.resets_at === 'number' ? rl.seven_day.resets_at : null);

    let fiveHourPct = typeof raw.fiveHourPct === 'number'
      ? raw.fiveHourPct
      : (typeof rl.five_hour?.used_percentage === 'number' ? rl.five_hour.used_percentage : null);
    const fiveHourResetsAt = typeof raw.fiveHourResetsAt === 'number'
      ? raw.fiveHourResetsAt
      : (typeof rl.five_hour?.resets_at === 'number' ? rl.five_hour.resets_at : null);

    let fiveHourCleared = false;
    if (fiveHourPct !== null && fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
      fiveHourPct = 0;
      fiveHourCleared = true;
    }
    if (weeklyPct !== null && weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
      weeklyPct = 0;
    }

    return {
      found: weeklyPct !== null || fiveHourPct !== null,
      weeklyPct,
      weeklyResetsAt,
      fiveHourPct,
      fiveHourResetsAt,
      fiveHourCleared,
      status: raw.status || null,
      updatedAt: raw.updatedAt || (raw.at ? new Date(raw.at).toISOString() : null),
      source: raw.source || path.basename(filePath),
    };
  } catch {
    return {
      found: false,
      weeklyPct: null,
      weeklyResetsAt: null,
      fiveHourPct: null,
      fiveHourResetsAt: null,
      fiveHourCleared: false,
      updatedAt: null,
      source: null,
    };
  }
}

export function readClaudeLiveLimits(nowMs = Date.now()) {
  return parseClaudeStyleLimitFile(getClaudeLimitsPath(), nowMs);
}

export { readIndependentWeeklyLimits as readFableLiveLimits };
function readIndependentWeeklyLimits(nowMs = Date.now()) {
  const filePath = getIsolatedSiblingPath('fable_rate_limits.json', getFableRlReadPath);
  return parseClaudeStyleLimitFile(filePath, nowMs);
}

export function readGoogleLiveLimits(nowMs = Date.now()) {
  const filePath = getIsolatedSiblingPath('hivemind_browser_usage.json', getBrowserUsageReadPath);
  const raw = readJsonSafe(filePath, null);
  if (!raw || typeof raw !== 'object') {
    return { found: false, gemini: null, gclaude: null, googleStatus: null, updatedAt: null };
  }
  const normalizeBucket = (entry) => {
    if (!entry || typeof entry !== 'object') return null;
    let weeklyPct = typeof entry.weekly_used === 'number' ? entry.weekly_used : null;
    let fiveHourPct = typeof entry.five_h_used === 'number' ? entry.five_h_used : null;
    const wkMs = typeof entry.weekly_resets_at === 'number' ? entry.weekly_resets_at : null;
    const fhMs = typeof entry.five_h_resets_at === 'number' ? entry.five_h_resets_at : null;
    const weeklyResetsAt = wkMs ? (wkMs > 1e12 ? Math.floor(wkMs / 1000) : Math.floor(wkMs)) : null;
    const fiveHourResetsAt = fhMs ? (fhMs > 1e12 ? Math.floor(fhMs / 1000) : Math.floor(fhMs)) : null;
    const nowSec = Math.floor(nowMs / 1000);
    let fiveHourCleared = false;
    if (fiveHourPct !== null && fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
      fiveHourPct = 0;
      fiveHourCleared = true;
    }
    if (weeklyPct !== null && weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
      weeklyPct = 0;
    }
    if (weeklyPct === null && fiveHourPct === null) return null;
    return {
      found: true,
      weeklyPct,
      fiveHourPct,
      weeklyResetsAt,
      fiveHourResetsAt,
      fiveHourCleared,
      weeklyResetText: entry.weekly_reset || null,
      fiveHourResetText: entry.five_h_reset || null,
      updatedAt: entry.updated_at ? new Date(entry.updated_at).toISOString() : null,
    };
  };
  const gemini = normalizeBucket(raw.google_gemini);
  const gclaude = normalizeBucket(raw.google_claude);
  return {
    found: Boolean(gemini || gclaude),
    gemini,
    gclaude,
    googleStatus: raw.google_status || null,
    updatedAt: raw.updated_at ? new Date(raw.updated_at).toISOString() : null,
  };
}

export function loadActiveRolesConfig(projectId = activeWorkflowProjectId(), explicitRolesConfig, capabilities = probeCliCapabilities()) {
  const sibling = process.env.HIVEMIND_USAGE_STATE_PATH && !process.env.HIVEMIND_CONFIG_DIR
    ? path.join(path.dirname(path.resolve(process.env.HIVEMIND_USAGE_STATE_PATH)), 'roles_config.json')
    : undefined;
  return resolveProjectRolesConfig(explicitRolesConfig ?? loadRolesConfig(sibling), projectId, capabilities);
}

export function buildUsageSnapshot(nowMs = Date.now(), options = {}) {
  const projectId = options.projectId ?? activeWorkflowProjectId();
  const state = readUsageState(projectId, { writeDefaults: options.writeDefaults });
  const pace = computeWeeklyPace(state.weekResetDay, state.weekResetHour, new Date(nowMs));
  const codexLive = readCodexLiveLimits(nowMs);
  const claudeLive = readClaudeLiveLimits(nowMs);
  const independent = readIndependentWeeklyLimits(nowMs);
  const googleLive = readGoogleLiveLimits(nowMs);
  const pools = {
    codex: { ...codexLive, source: 'codex-jsonl' },
    claude: { ...claudeLive, source: 'claude-stream' },
    'independent-weekly': {
      ...independent, source: 'claude-stream',
      fiveHourPct: independent.fiveHourPct ?? claudeLive.fiveHourPct,
      fiveHourResetsAt: independent.fiveHourResetsAt ?? claudeLive.fiveHourResetsAt,
      fiveHourCleared: independent.fiveHourPct == null ? claudeLive.fiveHourCleared : independent.fiveHourCleared,
      updatedAt: independent.updatedAt ?? claudeLive.updatedAt,
    },
  };
  const plat = options.platform || probePlatform();
  const cliCapabilities = options.cliCapabilities ?? probeCliCapabilities();
  const rolesConfig = loadActiveRolesConfig(projectId, options.rolesConfig, cliCapabilities);
  const quickDecision = { ...rolesConfig.quickDecision, ...state.workflow?.quickDecision, ...rolesConfig.projectOverrides?.[projectId]?.quickDecision };
  rolesConfig.quickDecision = quickDecision;

  const hardCapPct = Number(rolesConfig?.swarmRoles?.hardQuotaCapPct ?? RATE_LIMIT_SKIP_PCT);
  const claudeQueenReservePct = Number(rolesConfig?.swarmRoles?.claudeQueenReservePct ?? 85);

  const cli = {
    claude: plat.claude?.path || null,
    codex: plat.codex?.path || null,
    browser: plat.browser?.path || null,
  };

  const hiddenSet = new Set(Array.isArray(state.hiddenProviders) ? state.hiddenProviders : []);
  const order = normalizeOrderArray(state.order, state.providers);

  const providers = order.map((id, orderIndex) => {
    const p = state.providers[id];
    const bucket = p.telemetryBucket && googleLive[p.telemetryBucket];
    const pool = Object.hasOwn(pools, p.quotaPool) ? pools[p.quotaPool] : null;
    const live = bucket || pool || {};
    const { weeklyPct = null, fiveHourPct = null, weeklyResetsAt = null, fiveHourResetsAt = null,
      fiveHourCleared = false, updatedAt = null } = live;
    const liveFound = Number.isFinite(weeklyPct) || Number.isFinite(fiveHourPct);
    const source = bucket ? 'google-headless' : live.source || 'switch-only';
    const effectiveSwitchOnly = !!p.switchOnly && !liveFound;
    const driver = providerWorkerFamily(p);
    const capability = plat[driver];
    const { installed, available } = providerAvailability(p, plat);
    const confidence = (pct, reset) => !Number.isFinite(pct) ? 'unknown'
      : (reset && reset * 1000 <= nowMs) ? 'estimated' : 'measured';

    const cappedWeekly = typeof weeklyPct === 'number' && weeklyPct >= hardCapPct;
    const capped5h = typeof fiveHourPct === 'number' && fiveHourPct >= hardCapPct;
    const quotaCapped = cappedWeekly || capped5h;
    const deltaPace = typeof weeklyPct === 'number'
      ? Number((weeklyPct - pace.pacePct).toFixed(1))
      : null;

    return {
      ...p,
      switchOnly: effectiveSwitchOnly,
      orderIndex,
      installed,
      available,
      source,
      weeklyPct,
      fiveHourPct,
      weeklyResetsAt,
      fiveHourResetsAt,
      weeklyResetIn: formatResetCountdown(weeklyResetsAt, nowMs),
      fiveHourResetIn: formatResetCountdown(fiveHourResetsAt, nowMs),
      fiveHourCleared,
      liveFound,
      updatedAt,
      deltaPace,
      paceDeltaPct: deltaPace,
      quotaCapped,
      freeReset: !p.resetUsed,
      hidden: hiddenSet.has(p.id),
      lockedOutBySave: p.priority === 'SAVE',
      cliPath: capability?.path ?? p.cliPath ?? null,
      telemetry: { weekly: confidence(weeklyPct, weeklyResetsAt), fiveHour: confidence(fiveHourPct, fiveHourResetsAt) },
    };
  });

  const queenProviderId = state.workflow.stages.approver;
  const routeOpts = {
    queenProvider: queenProviderId,
    rolesConfig,
    hardCapPct,
    claudeQueenReservePct,
    pacePct: pace.pacePct,
    order,
    nowMs,
  };
  const swarmRouting = rolesConfig.orchestrationMode === 'swarm' ? {
    queenProvider: rolesConfig.swarmConfig.queen || state.workflow.stages.approver,
    preferredWorker: rolesConfig.swarmConfig.worker || state.workflow.stages.builder,
  } : {};
  const routes = {
    worker: routeFromProviders(providers, 'worker', { ...routeOpts, ...swarmRouting }),
    head: routeFromProviders(providers, 'head', routeOpts),
    review: routeFromProviders(providers, 'review', routeOpts),
  };

  const selectedQueenProv = providers.find((p) => p.id === queenProviderId) || providers[0] || null;
  const queen = {
    providerId: selectedQueenProv?.id ?? null,
    name: selectedQueenProv?.name || 'Unassigned',
    modelLabel: selectedQueenProv?.modelLabel || '',
    priority: selectedQueenProv?.priority || 'BURN',
    lockedOrCapped: Boolean(selectedQueenProv?.lockedOutBySave || selectedQueenProv?.quotaCapped),
    effectiveProviderId: routes.head.ok ? routes.head.provider : null,
    effectiveName: routes.head.ok ? routes.head.name : null,
  };

  return {
    nowMs,
    pace,
    order,
    providers,
    routes,
    queen,
    workflow: { ...state.workflow, quickDecision },
    workflowProjectId: state[projectWorkflowScope]?.projectId ?? null,
    rolesConfig,
    cliCapabilities,
    cli,
    googleStatus: googleLive.googleStatus,
    polledAt: new Date(nowMs).toISOString(),
  };
}

export function providerWorkerFamily(provider) {
  return provider.cliDriver || BUILTIN_MODELS[provider.id]?.cliDriver ||
    (['codex', 'claude'].includes(provider.quotaPool) ? provider.quotaPool : null);
}

function unavailable(p) {
  return p?.installed === false || p?.available === false || p?.ready === false;
}

export function providerAvailability(provider, platform) {
  const driver = providerWorkerFamily(provider);
  const capability = platform?.[driver];
  const installed = provider.installed !== false && (capability?.installed ??
    (['gemini', 'antigravity', 'local'].includes(driver) || !!provider.endpointUrl || !!provider.cliPath || !driver));
  return { installed, available: installed && !unavailable(provider) && !unavailable(capability) };
}

export function providerQuotaBlock(provider, { hardCapPct, reservePct, nowMs = Date.now() }) {
  const weekly = typeof provider.weeklyPct === 'number' && provider.weeklyPct >= hardCapPct;
  const fiveHour = typeof provider.fiveHourPct === 'number' && provider.fiveHourPct >= hardCapPct;
  const reserve = typeof provider.fiveHourPct === 'number' && provider.fiveHourPct >= reservePct;
  if (!weekly && !fiveHour && !reserve && !provider.quotaCapped) return null;
  const resets = [];
  if (weekly) resets.push(provider.weeklyResetsAt);
  if (fiveHour || reserve) resets.push(provider.fiveHourResetsAt);
  const times = resets.map((time) => time > 1e12 ? time : time * 1000);
  const wakeAt = times.length && times.every((time) => time > nowMs) ? Math.max(...times) : null;
  const reason = weekly || fiveHour || provider.quotaCapped
    ? `QUOTA_CAPPED (wk=${provider.weeklyPct ?? 'n/a'}%, 5h=${provider.fiveHourPct ?? 'n/a'}%)`
    : `QUEEN_RESERVE (5h=${provider.fiveHourPct}% >= ${reservePct}%)`;
  return { reason, wakeAt };
}

export function routeFromProviders(providers, role = 'worker', options = {}) {
  const rawRole = String(role || 'worker').toLowerCase();
  const normalizedRole = rawRole === 'queen' ? 'head' : (rawRole === 'code' || rawRole === 'verify' ? 'worker' : rawRole);
  const preferredQueen = options?.queenProvider || null;
  const cliOnly = Boolean(options?.cliOnly);
  const rolesConfig = options?.rolesConfig || DEFAULT_ROLES_CONFIG;
  const hardCapPct = Number(options?.hardCapPct ?? rolesConfig?.swarmRoles?.hardQuotaCapPct ?? RATE_LIMIT_SKIP_PCT);
  const claudeQueenReservePct = Number(options?.claudeQueenReservePct ?? rolesConfig?.swarmRoles?.claudeQueenReservePct ?? 85);
  const byId = Object.fromEntries(providers.map((p) => [p.id, p]));
  const queenPool = byId[options?.queenProvider]?.quotaPool;

  const isHeadOrReview = normalizedRole === 'head' || normalizedRole === 'review';
  const hasCustomOrder = Array.isArray(options.order) && options.order.length > 0 &&
    JSON.stringify(options.order.slice(0, DEFAULT_PROVIDER_ORDER.length)) !== JSON.stringify(DEFAULT_PROVIDER_ORDER);
  const roleOrder = [...new Set([...(options.order || []), ...providers.map(p => p.id)])];

  const skipped = [];
  const eligible = [];
  const knownResets = [];

  for (let idx = 0; idx < roleOrder.length; idx++) {
    const id = roleOrder[idx];
    const p = Object.hasOwn(byId, id) && byId[id];
    if (!p) continue;

    const driver = providerWorkerFamily(p);
    if (!isHeadOrReview && p.roleScope === 'queen') {
      skipped.push({ id, reason: 'QUEEN_ONLY' });
      continue;
    }
    if (cliOnly && !['codex', 'claude'].includes(driver) && !p.cliPath) {
      skipped.push({ id, reason: 'NON_CLI_PROVIDER' });
      continue;
    }
    if (p.priority === 'SAVE') {
      skipped.push({ id, reason: 'SAVE_LOCKED' });
      continue;
    }
    if (unavailable(p) || unavailable(options.platform?.[driver])) {
      skipped.push({ id, reason: 'CLI_NOT_INSTALLED' });
      continue;
    }
    // Preserve the legacy worker cap and reserve headroom in the active Queen's quota pool.
    const sharesQueenQuota = queenPool && queenPool !== 'switch-only' && p.quotaPool === queenPool;
    const usesReservedPool = !isHeadOrReview && (p.quotaPool === 'claude' || sharesQueenQuota);
    const block = providerQuotaBlock(p, { hardCapPct, reservePct: usesReservedPool ? claudeQueenReservePct : Infinity, nowMs: options.nowMs });
    if (block) {
      skipped.push({ id, reason: block.reason });
      if (block.wakeAt) knownResets.push(block.wakeAt);
      continue;
    }
    eligible.push({ p, roleRank: idx });
  }

  if (eligible.length === 0) {
    return {
      role: rawRole,
      ok: false,
      provider: null,
      modelLabel: null,
      effort: null,
      reason: `NO_ELIGIBLE_PROVIDER (all candidates are SAVE-locked, uninstalled, or >= ${hardCapPct}% quota)`,
      skipped,
      wakeAt: rolesConfig.swarmRoles?.autoResetWakeup !== false && knownResets.length ? Math.min(...knownResets) : null,
    };
  }

  eligible.sort((a, b) => {
    if (isHeadOrReview && preferredQueen) {
      if (a.p.id === preferredQueen && b.p.id !== preferredQueen) return -1;
      if (b.p.id === preferredQueen && a.p.id !== preferredQueen) return 1;
    }
    const pa = a.p.priority === 'BURN' ? 0 : 1;
    const pb = b.p.priority === 'BURN' ? 0 : 1;
    if (pa !== pb) return pa - pb;

    if (!isHeadOrReview && options.preferredWorker) {
      if (pa === 1) {
        const overPace = (p) => Number(p.weeklyPct > options.pacePct);
        const paceRank = overPace(a.p) - overPace(b.p);
        if (paceRank) return paceRank;
      }
      const preference = Number(b.p.id === options.preferredWorker) - Number(a.p.id === options.preferredWorker);
      if (preference) return preference;
    }

    if (hasCustomOrder) {
      return a.roleRank - b.roleRank;
    }

    const ra = a.p.resetUsed ? 1 : 0;
    const rb = b.p.resetUsed ? 1 : 0;
    if (ra !== rb) return ra - rb;

    if (Number.isFinite(a.p.weeklyPct) !== Number.isFinite(b.p.weeklyPct)) return Number.isFinite(a.p.weeklyPct) ? -1 : 1;
    if (Number.isFinite(a.p.weeklyPct) && a.p.weeklyPct !== b.p.weeklyPct) {
      return a.p.weeklyPct - b.p.weeklyPct;
    }
    return a.roleRank - b.roleRank;
  });

  const chosen = eligible[0].p;
  const roleEffort = chosen.effort || BUILTIN_MODELS[chosen.id]?.effort || 'medium';
  const family = providerWorkerFamily(chosen);
  const effort = (!isHeadOrReview && rolesConfig.swarmRoles?.providerEfforts?.[family]) || roleEffort;

  return {
    role: rawRole,
    ok: true,
    provider: chosen.id,
    name: chosen.name,
    modelId: chosen.modelId,
    cliDriver: family,
    modelLabel: chosen.modelLabel,
    effort,
    ...(family === 'codex' ? { serviceTier: rolesConfig.swarmRoles?.codexSpeedTier ?? 'default' } : {}),
    priority: chosen.priority,
    weeklyPct: chosen.weeklyPct,
    fiveHourPct: chosen.fiveHourPct,
    cliPath: chosen.cliPath,
    alternatives: eligible.slice(1).map((e) => e.p.id),
    skipped,
  };
}

export function routeRole(role = 'worker', nowMs = Date.now(), options = {}) {
  const snap = buildUsageSnapshot(nowMs, options);
  const swarmConfig = snap.rolesConfig.orchestrationMode === 'swarm' ? snap.rolesConfig.swarmConfig : null;
  return routeFromProviders(snap.providers, role, {
    ...options,
    rolesConfig: snap.rolesConfig,
    nowMs,
    queenProvider: swarmConfig?.queen || (swarmConfig ? snap.workflow.stages.approver : snap.queen?.providerId),
    preferredWorker: swarmConfig ? swarmConfig.worker || snap.workflow.stages.builder : null,
    pacePct: snap.pace.pacePct,
    order: snap.order,
  });
}

export function pickRole(role = 'worker', options = {}) {
  const res = routeRole(role, Date.now(), options);
  return res.ok ? res.provider : null;
}
