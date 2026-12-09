import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const GEMINI_CONFIG_DIR = path.join(os.homedir(), '.gemini', 'config');
export const DEFAULT_USAGE_STATE_PATH = path.join(GEMINI_CONFIG_DIR, 'usage_state.json');
export const DEFAULT_CLAUDE_LIMITS_PATH = path.join(GEMINI_CONFIG_DIR, 'claude_rate_limits.json');

export const VALID_PRIORITIES = new Set(['BURN', 'NORMAL', 'SAVE']);
export const BUILT_IN_PROVIDER_IDS = new Set(['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', 'gclaude', 'fable']);
export const RATE_LIMIT_SKIP_PCT = 98;
export const PACE_PCT_PER_HOUR = 0.5952; // 100 / 168
export const PACE_PCT_PER_DAY = 14.29;   // 100 / 7

export function getUsageStatePath() {
  return process.env.HIVEMIND_USAGE_STATE_PATH || DEFAULT_USAGE_STATE_PATH;
}

export function getClaudeLimitsPath() {
  return process.env.HIVEMIND_CLAUDE_LIMITS_PATH || DEFAULT_CLAUDE_LIMITS_PATH;
}

export function getCodexSessionsDir() {
  return process.env.HIVEMIND_CODEX_SESSIONS_DIR || path.join(os.homedir(), '.codex', 'sessions');
}

export function atomicWriteJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(obj, null, 2);
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  fs.writeFileSync(tmp, text, 'utf8');
  let lastErr = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      fs.renameSync(tmp, filePath);
      return obj;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
        const waitUntil = Date.now() + 15 * (attempt + 1);
        while (Date.now() < waitUntil) { /* short backoff for Windows lock */ }
        continue;
      }
      break;
    }
  }
  try {
    fs.copyFileSync(tmp, filePath);
    fs.unlinkSync(tmp);
    return obj;
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw lastErr;
  }
}

export function detectCliBinaries() {
  const home = os.homedir();
  const claudeList = [
    path.join(home, '.local', 'bin', 'claude.exe'),
    path.join(home, '.claude', 'local', 'claude.exe'),
    path.join(home, 'AppData', 'Roaming', 'npm', 'claude.cmd'),
  ];
  const codexList = [
    path.join(home, '.codex', 'plugins', '.plugin-appserver', 'codex.exe'),
    path.join(home, '.codex', '.sandbox-bin', 'codex.exe'),
    path.join(home, 'AppData', 'Roaming', 'npm', 'codex.cmd'),
  ];
  return {
    claude: claudeList.find((p) => fs.existsSync(p)) || null,
    codex: codexList.find((p) => fs.existsSync(p)) || null,
  };
}

export function defaultWorkflowSettings() {
  return {
    maxSelfLoopTries: 5,
    maxEscalationTries: 3,
    queenFallback: 'orchestrate_only', // 'orchestrate_only' | 'take_over'
    maxQueenTries: 2,
    targetQualityScore: 9,
    secondReviewPolicy: 'mandatory', // 'mandatory' | 'optional' | 'off'
    stages: {
      fastBuilder: true,
      escalation: true,
      secondReviewer: true,
      finalReviewer: true,
      queenSignoff: true,
    },
    roles: {
      worker: 'codex_sol',
      escalation: 'codex',
      secondReviewer: 'gemini_carbon',
      finalReviewer: 'claude',
      queen: 'gemini',
    },
  };
}

export function defaultUsageState() {
  return {
    version: 4,
    weekResetDay: 1,  // Monday
    weekResetHour: 10, // 10:00 local
    queenProvider: 'gemini',
    queenModel: 'Gemini 4 Neon',
    workflow: defaultWorkflowSettings(),
    customProviders: [],
    hiddenProviders: [],
    customConfigDirs: { codex: '', claude: '', gemini: '' },
    providers: {
      gemini: {
        id: 'gemini',
        name: 'Gemini 4 Neon',
        modelLabel: 'Neon 4 (XHigh) · Google',
        cliLabel: 'Antigravity Swarm',
        color: '#22c55e',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'BURN',
        resetUsed: false,
      },
      gemini_carbon: {
        id: 'gemini_carbon',
        name: 'Gemini 4 Carbon',
        modelLabel: 'Carbon 4 (High) · Google',
        cliLabel: 'Antigravity Swarm',
        color: '#14b8a6',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'NORMAL',
        resetUsed: false,
      },
      codex: {
        id: 'codex',
        name: 'GPT-6.2-Astra',
        modelLabel: 'Astra (High) · ChatGPT Pro',
        cliLabel: 'codex.exe',
        color: '#3b82f6',
        roleScope: 'worker',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      codex_sol: {
        id: 'codex_sol',
        name: 'GPT-6.2-Sol',
        modelLabel: 'Sol (Fast) · ChatGPT Pro',
        cliLabel: 'codex.exe',
        color: '#6366f1',
        roleScope: 'worker',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      claude: {
        id: 'claude',
        name: 'Claude Opus 5.5',
        modelLabel: 'Opus 5.5 · Final Review',
        cliLabel: 'claude.exe',
        color: '#f59e0b',
        roleScope: 'review',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      gclaude: {
        id: 'gclaude',
        name: 'Google Claude',
        modelLabel: 'Opus · Built-in',
        cliLabel: 'switch only',
        color: '#a855f7',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'SAVE',
        resetUsed: false,
      },
      fable: {
        id: 'fable',
        name: 'Claude Fable',
        modelLabel: 'Fable 5.2 (Unavailable)',
        cliLabel: 'no subscription',
        color: '#f43f5e',
        roleScope: 'queen',
        switchOnly: true,
        priority: 'SAVE',
        resetUsed: false,
      },
    },
    updatedAt: new Date().toISOString(),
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
  const vm = vendorMeta(raw.vendor);
  const name = String(raw.name || raw.modelId || raw.id || 'Custom Model').trim();
  const modelId = String(raw.modelId || name).trim();
  const id = String(raw.id || slugifyProviderId(modelId || name));
  const cliDriver = String(raw.cliDriver || vm.defaultCli).toLowerCase();
  const quotaPool = String(raw.quotaPool || vm.defaultPool).toLowerCase();
  const effort = ['xhigh', 'high', 'medium', 'low'].includes(String(raw.effort || '').toLowerCase())
    ? String(raw.effort).toLowerCase()
    : 'high';
  const effortDisp = effort === 'xhigh' ? 'XHigh' : (effort.charAt(0).toUpperCase() + effort.slice(1));
  const endpointUrl = typeof raw.endpointUrl === 'string' && raw.endpointUrl.trim() ? raw.endpointUrl.trim() : '';
  const switchOnly = quotaPool !== 'codex' && quotaPool !== 'claude';
  const prioCandidate = existingOverride?.priority ?? raw.priority;
  const priority = VALID_PRIORITIES.has(prioCandidate) ? prioCandidate : 'NORMAL';
  const resetUsed = Boolean(existingOverride?.resetUsed ?? raw.resetUsed);
  return {
    id,
    name,
    modelId,
    vendor: vm.vendor,
    cliDriver,
    quotaPool,
    effort,
    endpointUrl,
    modelLabel: raw.modelLabel || (endpointUrl ? `${modelId} · ${vm.label} (${endpointUrl})` : `${modelId} · ${effortDisp} · ${vm.label}`),
    cliLabel: raw.cliLabel || (cliDriver === 'codex' ? 'codex.exe' : (cliDriver === 'claude' ? 'claude.exe' : (cliDriver === 'gemini' ? 'Antigravity Swarm' : (cliDriver === 'local' ? (endpointUrl || 'Local endpoint') : cliDriver)))),
    color: raw.color || vm.color,
    roleScope: 'worker',
    switchOnly,
    priority,
    resetUsed,
    isCustom: true,
  };
}

export function readUsageState() {
  const filePath = getUsageStatePath();
  const def = defaultUsageState();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const mergedProviders = {};
      for (const [id, base] of Object.entries(def.providers)) {
        const cur = parsed.providers?.[id] || {};
        mergedProviders[id] = {
          ...base,
          ...cur,
          id,
          name: base.name,
          modelLabel: base.modelLabel,
          cliLabel: base.cliLabel,
          color: base.color,
          switchOnly: base.switchOnly,
          priority: VALID_PRIORITIES.has(cur.priority) ? cur.priority : base.priority,
          resetUsed: Boolean(cur.resetUsed),
          isCustom: false,
        };
      }
      const customProviders = [];
      const rawCustomList = Array.isArray(parsed.customProviders) ? parsed.customProviders : [];
      for (const rawCp of rawCustomList) {
        if (!rawCp || typeof rawCp !== 'object') continue;
        const norm = normalizeCustomProvider(rawCp, parsed.providers?.[rawCp.id]);
        if (BUILT_IN_PROVIDER_IDS.has(norm.id) || mergedProviders[norm.id]) continue;
        // Auto-prune unentitled preview ghosts (e.g. claude_mythos_*, claude_fable_5_2) from visible roster unless explicitly verified
        if (!rawCp.userVerified && (isUnentitledOrPreviewModelId(norm.modelId) || isUnentitledOrPreviewModelId(norm.name))) {
          continue;
        }
        mergedProviders[norm.id] = norm;
        customProviders.push(norm);
      }
      const queenProvider = (typeof parsed.queenProvider === 'string' && mergedProviders[parsed.queenProvider])
        ? parsed.queenProvider
        : def.queenProvider;
      const baseWf = defaultWorkflowSettings();
      const rawWf = parsed.workflow || {};
      const validProv = (id, fb) => (typeof id === 'string' && mergedProviders[id] ? id : fb);
      const validSecondPolicies = new Set(['mandatory', 'optional', 'off']);
      const secondReviewPolicy = validSecondPolicies.has(rawWf.secondReviewPolicy)
        ? rawWf.secondReviewPolicy
        : (rawWf.stages?.secondReviewer === false ? 'off' : baseWf.secondReviewPolicy);
      const workflow = {
        maxSelfLoopTries: Number.isFinite(Number(rawWf.maxSelfLoopTries))
          ? Math.min(5, Math.max(1, Math.round(Number(rawWf.maxSelfLoopTries))))
          : baseWf.maxSelfLoopTries,
        maxEscalationTries: Number.isFinite(Number(rawWf.maxEscalationTries))
          ? Math.min(5, Math.max(1, Math.round(Number(rawWf.maxEscalationTries))))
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
        stages: {
          fastBuilder: rawWf.stages?.fastBuilder !== undefined ? Boolean(rawWf.stages.fastBuilder) : baseWf.stages.fastBuilder,
          escalation: rawWf.stages?.escalation !== undefined ? Boolean(rawWf.stages.escalation) : baseWf.stages.escalation,
          secondReviewer: secondReviewPolicy !== 'off' && (rawWf.stages?.secondReviewer !== undefined ? Boolean(rawWf.stages.secondReviewer) : baseWf.stages.secondReviewer),
          finalReviewer: rawWf.stages?.finalReviewer !== undefined ? Boolean(rawWf.stages.finalReviewer) : baseWf.stages.finalReviewer,
          queenSignoff: rawWf.stages?.queenSignoff !== undefined ? Boolean(rawWf.stages.queenSignoff) : baseWf.stages.queenSignoff,
        },
        roles: {
          worker: validProv(rawWf.roles?.worker, baseWf.roles.worker),
          escalation: validProv(rawWf.roles?.escalation, baseWf.roles.escalation),
          secondReviewer: validProv(rawWf.roles?.secondReviewer, baseWf.roles.secondReviewer),
          finalReviewer: validProv(rawWf.roles?.finalReviewer, baseWf.roles.finalReviewer),
          queen: validProv(rawWf.roles?.queen, queenProvider),
        },
      };
      const hiddenProviders = Array.isArray(parsed.hiddenProviders)
        ? [...new Set(parsed.hiddenProviders.filter((id) => typeof id === 'string' && mergedProviders[id]))]
        : [];
      const customConfigDirs = {
        codex: typeof parsed.customConfigDirs?.codex === 'string' ? parsed.customConfigDirs.codex.trim() : '',
        claude: typeof parsed.customConfigDirs?.claude === 'string' ? parsed.customConfigDirs.claude.trim() : '',
        gemini: typeof parsed.customConfigDirs?.gemini === 'string' ? parsed.customConfigDirs.gemini.trim() : '',
      };
      return {
        ...def,
        ...parsed,
        version: def.version,
        queenProvider: workflow.roles.queen,
        queenModel: mergedProviders[workflow.roles.queen]?.name || def.queenModel,
        workflow,
        customProviders,
        hiddenProviders,
        customConfigDirs,
        providers: mergedProviders,
      };
    }
  } catch {
    // rewrite clean default
  }
  return atomicWriteJson(filePath, def);
}

export function writeUsageState(state) {
  state.updatedAt = new Date().toISOString();
  if (Array.isArray(state.customProviders)) {
    state.customProviders = state.customProviders.map((cp) => (state.providers?.[cp.id] ? { ...cp, ...state.providers[cp.id], isCustom: true } : cp));
  }
  return atomicWriteJson(getUsageStatePath(), state);
}

export function setProviderPriority(providerId, priority) {
  const normalized = String(priority || '').toUpperCase() === 'PRIMARY' ? 'BURN' : String(priority || '').toUpperCase();
  if (!VALID_PRIORITIES.has(normalized)) {
    throw new Error(`Invalid priority "${priority}". Expected PRIMARY (BURN), NORMAL, or SAVE.`);
  }
  const state = readUsageState();
  if (!state.providers[providerId]) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  state.providers[providerId].priority = normalized;
  return writeUsageState(state);
}

export function setProviderResetUsed(providerId, resetUsed) {
  const state = readUsageState();
  if (!state.providers[providerId]) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  state.providers[providerId].resetUsed = Boolean(resetUsed);
  return writeUsageState(state);
}

export function setQueenProvider(providerId) {
  const state = readUsageState();
  const prov = state.providers[providerId];
  if (!prov) {
    throw new Error(`Unknown provider "${providerId}". Valid: ${Object.keys(state.providers).join(', ')}`);
  }
  if (prov.priority === 'SAVE') {
    throw new Error(`Provider "${prov.name}" is Save-locked. Switch it to Priority or Auto before assigning as Queen Bee.`);
  }
  state.queenProvider = providerId;
  state.queenModel = prov.name;
  state.workflow = state.workflow || defaultWorkflowSettings();
  state.workflow.roles = { ...(state.workflow.roles || defaultWorkflowSettings().roles), queen: providerId };
  return writeUsageState(state);
}

export function updateWorkflowSettings(patch = {}) {
  const state = readUsageState();
  const wf = state.workflow || defaultWorkflowSettings();

  if (patch.maxSelfLoopTries !== undefined) {
    const n = Math.round(Number(patch.maxSelfLoopTries));
    if (Number.isFinite(n)) wf.maxSelfLoopTries = Math.min(5, Math.max(1, n));
  }
  if (patch.maxEscalationTries !== undefined) {
    const n = Math.round(Number(patch.maxEscalationTries));
    if (Number.isFinite(n)) wf.maxEscalationTries = Math.min(5, Math.max(1, n));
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
    for (const key of ['worker', 'escalation', 'secondReviewer', 'finalReviewer', 'queen']) {
      if (typeof patch.roles[key] === 'string') {
        const prov = state.providers[patch.roles[key]];
        if (!prov) throw new Error(`Unknown provider "${patch.roles[key]}" for role "${key}".`);
        if (key === 'queen' && prov.priority === 'SAVE') {
          throw new Error(`Provider "${prov.name}" is Save-locked. Unlock it before assigning as Queen Bee.`);
        }
        wf.roles[key] = patch.roles[key];
      }
    }
  }

  state.workflow = wf;
  if (wf.roles.queen && state.providers[wf.roles.queen]) {
    state.queenProvider = wf.roles.queen;
    state.queenModel = state.providers[wf.roles.queen].name;
  }
  return writeUsageState(state);
}

export function setProviderHidden(providerId, hidden) {
  const id = String(providerId || '').trim();
  const state = readUsageState();
  if (!state.providers[id]) {
    throw new Error(`Unknown provider "${id}".`);
  }
  const set = new Set(Array.isArray(state.hiddenProviders) ? state.hiddenProviders : []);
  if (hidden) set.add(id);
  else set.delete(id);
  state.hiddenProviders = [...set];
  return writeUsageState(state);
}

export function addCustomProvider({ name, modelId, vendor = 'custom', cliDriver, quotaPool, effort = 'high', endpointUrl = '', priority = 'NORMAL' }) {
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
  writeUsageState(state);
  return { provider, state };
}

export function removeCustomProvider(providerId) {
  const id = String(providerId || '').trim();
  if (!id) throw new Error('Provider ID is required.');
  if (BUILT_IN_PROVIDER_IDS.has(id)) {
    throw new Error(`Built-in core provider "${id}" cannot be removed. Set it to Save to lock it off instead.`);
  }
  const state = readUsageState();
  if (!state.providers[id]) {
    throw new Error(`Unknown custom provider "${id}".`);
  }
  delete state.providers[id];
  state.customProviders = (state.customProviders || []).filter((cp) => cp.id !== id);

  const defWf = defaultWorkflowSettings();
  state.workflow = state.workflow || defWf;
  for (const key of ['worker', 'escalation', 'secondReviewer', 'finalReviewer', 'queen']) {
    if (state.workflow.roles?.[key] === id) {
      state.workflow.roles[key] = defWf.roles[key];
    }
  }
  if (state.queenProvider === id) {
    state.queenProvider = defWf.roles.queen;
    state.queenModel = state.providers[state.queenProvider]?.name || 'Gemini 4 Neon';
  }
  writeUsageState(state);
  return { removedId: id, state };
}

function isLegacyDeprecatedModelId(modelId) {
  const low = String(modelId || '').toLowerCase().trim();
  return /^(?:claude-(?:[234]|(?:opus|sonnet|haiku)-[234])(?:[-.]|$)|gpt-(?:3|4o?|5)(?:[-.]|$)|gemini-(?:1|2|3)(?:[-.]|$)|o[134](?:-|$))/.test(low);
}

function isUnentitledOrPreviewModelId(modelId) {
  const low = String(modelId || '').toLowerCase().trim();
  if (!low) return false;
  if (/(?:^|[-_.\s])(?:mythos|fable|tengu|internal|canary|staging|dogfood|eval-only|reserve|auto-review)(?:[-_.\s\d]|$)/.test(low)) {
    return true;
  }
  // Reject random opaque hash tokens like "Claude_pzs8sxrjxfjjc" that aren't real Claude model families
  if (/^claude_/.test(low) && !/(?:opus|sonnet|haiku)/.test(low)) return true;
  return false;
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

  // Local OpenAI-compatible servers (Ollama, LM Studio, llama.cpp, vLLM) are user-hosted
  if (lowVendor === 'local' || lowCli === 'local' || String(endpointUrl || '').trim()) {
    return { accessible: true, modelName: displayName, reason: 'Local endpoint model.' };
  }

  // Block known unentitled / internal preview models (e.g., Mythos, Fable, internal feature-flag previews)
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

  // Check Codex models_cache.json if present (reject entries explicitly marked hidden / unsupported)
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

  // Check Claude entitlement hints in ~/.claude.json if explicitly marked unavailable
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
    effort: low.includes('flash') || low.includes('sol') || low.includes('hydrogen') ? 'medium' : 'high',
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

  // Structured Claude JSON reader — strictly reads user-configured model fields ONLY,
  // ignoring Statsig/GrowthBook internal feature-flag metadata (like Mythos/Fable/Tengu)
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

  // 1. Codex: config.toml + models_cache.json (up to 2 MB, JSON slug parser!)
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

  // 2. Claude: structured user-configured model fields ONLY (zero internal Statsig/feature-gate noise)
  for (const dir of claudeDirs) {
    scanClaudeJsonConfig(path.join(dir, 'settings.json'), `${path.basename(dir)}/settings.json`);
    scanClaudeJsonConfig(path.join(dir, 'settings.local.json'), `${path.basename(dir)}/settings.local.json`);
    scanClaudeJsonConfig(path.join(dir, 'config.json'), `${path.basename(dir)}/config.json`);
  }
  const claudeHomeJson = process.env.HIVEMIND_CLAUDE_JSON_PATH || path.join(home, '.claude.json');
  scanClaudeJsonConfig(claudeHomeJson, '~/.claude.json');

  // 3. Gemini / Antigravity: GEMINI_CLI_HOME / XDG_CONFIG_HOME / ~/.gemini + ~/.gemini/antigravity
  let antigravityDetected = false;
  for (const dir of geminiDirs) {
    scanTextFile(path.join(dir, 'settings.json'), `${path.basename(dir)}/settings.json`);
    scanTextFile(path.join(dir, 'config.json'), `${path.basename(dir)}/config.json`);
    if (fs.existsSync(dir) && dir.toLowerCase().endsWith('antigravity')) {
      antigravityDetected = true;
    }
  }
  if (antigravityDetected) {
    addCandidate('gemini-4-neon', 'Antigravity built-in', { displayName: 'Gemini 4 Neon' });
    addCandidate('gemini-4-carbon', 'Antigravity built-in', { displayName: 'Gemini 4 Carbon' });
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
    ratePctPerHour: PACE_PCT_PER_HOUR,
    ratePctPerDay: PACE_PCT_PER_DAY,
  };
}

export function formatResetCountdown(epochSec, nowMs = Date.now()) {
  if (!epochSec || typeof epochSec !== 'number') return null;
  const diffSec = Math.floor(epochSec - nowMs / 1000);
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
        // Auto-clear 5h / weekly after reset timestamp has passed
        const nowSec = Math.floor(nowMs / 1000);
        let fiveHourCleared = false;
        if (fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
          fiveHourPct = 0;
          fiveHourCleared = true;
        }
        if (weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
          weeklyPct = 0;
        }
        if (fiveHourPct === null) fiveHourPct = 0;
        return {
          found: true,
          planType: rl.plan_type || 'pro',
          weeklyPct,
          weeklyResetsAt,
          fiveHourPct,
          fiveHourResetsAt,
          fiveHourCleared,
          updatedAt: obj.timestamp || new Date(f.mtimeMs).toISOString(),
          source: path.basename(f.path),
        };
      } catch {
        // skip truncated or non-JSON line
      }
    }
  }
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

export function readClaudeLiveLimits(nowMs = Date.now()) {
  const filePath = getClaudeLimitsPath();
  try {
    if (!fs.existsSync(filePath)) {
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
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const nowSec = Math.floor(nowMs / 1000);

    let weeklyPct = typeof raw.weeklyPct === 'number' ? raw.weeklyPct : null;
    const weeklyResetsAt = typeof raw.weeklyResetsAt === 'number' ? raw.weeklyResetsAt : null;
    let fiveHourPct = typeof raw.fiveHourPct === 'number' ? raw.fiveHourPct : null;
    const fiveHourResetsAt = typeof raw.fiveHourResetsAt === 'number' ? raw.fiveHourResetsAt : null;

    let fiveHourCleared = false;
    if (fiveHourResetsAt !== null && nowSec >= fiveHourResetsAt) {
      fiveHourPct = 0;
      fiveHourCleared = true;
    }
    if (weeklyResetsAt !== null && nowSec >= weeklyResetsAt) {
      weeklyPct = 0;
    }

    return {
      found: true,
      weeklyPct,
      weeklyResetsAt,
      fiveHourPct,
      fiveHourResetsAt,
      fiveHourCleared,
      status: raw.status || null,
      updatedAt: raw.updatedAt || null,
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

export function buildUsageSnapshot(nowMs = Date.now()) {
  const state = readUsageState();
  const pace = computeWeeklyPace(state.weekResetDay, state.weekResetHour, new Date(nowMs));
  const codexLive = readCodexLiveLimits(nowMs);
  const claudeLive = readClaudeLiveLimits(nowMs);
  const cli = detectCliBinaries();

  const hiddenSet = new Set(Array.isArray(state.hiddenProviders) ? state.hiddenProviders : []);
  const coreOrder = ['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', 'gclaude', 'fable'];
  const customOrder = (state.customProviders || []).map((cp) => cp.id).filter((id) => state.providers[id] && !coreOrder.includes(id));
  const order = [...coreOrder, ...customOrder];

  const providers = order.map((id) => {
    const p = state.providers[id];
    let weeklyPct = null;
    let fiveHourPct = null;
    let weeklyResetsAt = null;
    let fiveHourResetsAt = null;
    let liveFound = false;
    let fiveHourCleared = false;
    let updatedAt = null;

    const pool = p.quotaPool || (id === 'codex' || id === 'codex_sol' ? 'codex' : (id === 'claude' ? 'claude' : 'switch-only'));

    if (!p.switchOnly && pool === 'codex') {
      weeklyPct = codexLive.weeklyPct;
      fiveHourPct = codexLive.fiveHourPct;
      weeklyResetsAt = codexLive.weeklyResetsAt;
      fiveHourResetsAt = codexLive.fiveHourResetsAt;
      liveFound = codexLive.found;
      fiveHourCleared = codexLive.fiveHourCleared;
      updatedAt = codexLive.updatedAt;
    } else if (!p.switchOnly && pool === 'claude') {
      weeklyPct = claudeLive.weeklyPct;
      fiveHourPct = claudeLive.fiveHourPct;
      weeklyResetsAt = claudeLive.weeklyResetsAt;
      fiveHourResetsAt = claudeLive.fiveHourResetsAt;
      liveFound = claudeLive.found;
      fiveHourCleared = claudeLive.fiveHourCleared;
      updatedAt = claudeLive.updatedAt;
    }

    const cappedWeekly = typeof weeklyPct === 'number' && weeklyPct >= RATE_LIMIT_SKIP_PCT;
    const capped5h = typeof fiveHourPct === 'number' && fiveHourPct >= RATE_LIMIT_SKIP_PCT;
    const quotaCapped = cappedWeekly || capped5h;
    const deltaPace = typeof weeklyPct === 'number'
      ? Number((weeklyPct - pace.pacePct).toFixed(1))
      : null;

    return {
      ...p,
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
      quotaCapped,
      hidden: hiddenSet.has(p.id),
      lockedOutBySave: p.priority === 'SAVE',
      cliPath: (pool === 'codex' || p.cliDriver === 'codex') ? cli.codex : ((pool === 'claude' || id === 'fable' || p.cliDriver === 'claude') ? cli.claude : null),
    };
  });

  const queenProviderId = state.queenProvider || 'gemini';
  const routes = {
    worker: routeFromProviders(providers, 'worker', { queenProvider: queenProviderId }),
    head: routeFromProviders(providers, 'head', { queenProvider: queenProviderId }),
    review: routeFromProviders(providers, 'review', { queenProvider: queenProviderId }),
  };

  const selectedQueenProv = providers.find((p) => p.id === queenProviderId) || providers[0] || null;
  const queen = {
    providerId: selectedQueenProv?.id || 'gemini',
    name: selectedQueenProv?.name || 'Gemini 4 Neon',
    modelLabel: selectedQueenProv?.modelLabel || 'Neon 4 (XHigh)',
    priority: selectedQueenProv?.priority || 'BURN',
    lockedOrCapped: Boolean(selectedQueenProv?.lockedOutBySave || selectedQueenProv?.quotaCapped),
    effectiveProviderId: routes.head.ok ? routes.head.provider : null,
    effectiveName: routes.head.ok ? routes.head.name : null,
  };

  return {
    pace,
    providers,
    routes,
    queen,
    workflow: state.workflow || defaultWorkflowSettings(),
    cli,
    polledAt: new Date(nowMs).toISOString(),
  };
}

export function routeFromProviders(providers, role = 'worker', options = {}) {
  const rawRole = String(role || 'worker').toLowerCase();
  const normalizedRole = rawRole === 'queen' ? 'head' : rawRole;
  const preferredQueen = options?.queenProvider || null;
  const byId = Object.fromEntries(providers.map((p) => [p.id, p]));

  // Candidate pools strictly adhering to Hive Model Policy:
  // - worker: Opus 5.5 (claude) & GPT-6.2 Astra / Sol (codex) first, plus Neon 4 (gemini) whenever non-SAVE. Never route routine coding to unavailable fable.
  // - head / queen / review: user-selected Queen Bee (when eligible & non-SAVE), falling back to Neon 4 / Carbon / Opus / Astra / Sol.
  const customIds = providers.filter((p) => p.isCustom).map((p) => p.id);
  const roleOrder = (normalizedRole === 'head' || normalizedRole === 'review')
    ? ['gemini', 'gemini_carbon', 'claude', 'codex', 'codex_sol', ...customIds, 'fable', 'gclaude']
    : ['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', ...customIds, 'gclaude'];

  const skipped = [];
  const eligible = [];

  for (let idx = 0; idx < roleOrder.length; idx++) {
    const id = roleOrder[idx];
    const p = byId[id];
    if (!p) continue;
    if (p.priority === 'SAVE') {
      skipped.push({ id, reason: 'SAVE_LOCKED' });
      continue;
    }
    if (p.quotaCapped) {
      skipped.push({
        id,
        reason: `QUOTA_CAPPED (wk=${p.weeklyPct ?? 'n/a'}%, 5h=${p.fiveHourPct ?? 'n/a'}%)`,
      });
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
      reason: 'NO_ELIGIBLE_PROVIDER (all candidates are SAVE-locked or >= 98% quota)',
      skipped,
    };
  }

  eligible.sort((a, b) => {
    // Honor user's explicit Queen Bee orchestrator selection for head/queen/review whenever eligible
    if ((normalizedRole === 'head' || normalizedRole === 'review') && preferredQueen) {
      if (a.p.id === preferredQueen && b.p.id !== preferredQueen) return -1;
      if (b.p.id === preferredQueen && a.p.id !== preferredQueen) return 1;
    }
    // Otherwise keep Neon 4 Queen Bee (gemini) preferred ahead of coding workers whenever eligible
    if ((normalizedRole === 'head' || normalizedRole === 'review') && (a.p.id === 'gemini' || b.p.id === 'gemini')) {
      if (a.p.id === 'gemini' && b.p.id !== 'gemini') return -1;
      if (b.p.id === 'gemini' && a.p.id !== 'gemini') return 1;
    }
    // 1. BURN strictly before NORMAL
    const pa = a.p.priority === 'BURN' ? 0 : 1;
    const pb = b.p.priority === 'BURN' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    // 2. Providers with unused free-reset get slight preference to burn before reset
    const ra = a.p.resetUsed ? 1 : 0;
    const rb = b.p.resetUsed ? 1 : 0;
    if (ra !== rb) return ra - rb;
    // 3. Lower live weekly usage preferred (switch-only treated as neutral 50%)
    const ua = typeof a.p.weeklyPct === 'number' ? a.p.weeklyPct : 50;
    const ub = typeof b.p.weeklyPct === 'number' ? b.p.weeklyPct : 50;
    if (ua !== ub) return ua - ub;
    return a.roleRank - b.roleRank;
  });

  const chosen = eligible[0].p;
  const effort = (chosen.id === 'gemini' || chosen.id === 'fable') ? 'xhigh' : ((chosen.id === 'gemini_carbon' || chosen.id === 'codex' || chosen.id === 'claude') ? 'high' : 'medium');
  return {
    role: rawRole,
    ok: true,
    provider: chosen.id,
    name: chosen.name,
    modelLabel: chosen.modelLabel,
    effort,
    priority: chosen.priority,
    weeklyPct: chosen.weeklyPct,
    fiveHourPct: chosen.fiveHourPct,
    cliPath: chosen.cliPath,
    alternatives: eligible.slice(1).map((e) => e.p.id),
    skipped,
  };
}

export function routeRole(role = 'worker', nowMs = Date.now()) {
  const snap = buildUsageSnapshot(nowMs);
  return routeFromProviders(snap.providers, role, { queenProvider: snap.queen?.providerId });
}
