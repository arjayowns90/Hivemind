// Shipping presets only. Workflow stages and routing consume the user's resolved roster.
export const BUILT_IN_PROVIDER_IDS = new Set(['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', 'gclaude', 'fable']);
export const DEFAULT_PROVIDER_ORDER = ['gemini', 'gemini_carbon', 'codex', 'codex_sol', 'claude', 'gclaude', 'fable'];
export const DEFAULT_COUNCIL_REVIEWERS = ['gemini_carbon', 'claude', 'codex'];
export function defaultWorkflowSettings() {
  return {
    maxSelfLoopTries: 5,
    maxEscalationTries: 3,
    queenFallback: 'orchestrate_only', // 'orchestrate_only' | 'take_over'
    maxQueenTries: 2,
    targetQualityScore: 9,
    secondReviewPolicy: 'mandatory', // 'mandatory' | 'optional' | 'off'
    // Step 1.1 Scout / Reader: cheap pre-digest before the Iterator. model = 'off' | provider id | any model id string.
    scout: { model: 'off', verbatimCitations: true, summaryCache: true },
    stages: {
      builder: 'codex_sol', escalator: 'codex', reviewCouncil: [...DEFAULT_COUNCIL_REVIEWERS], approver: 'gemini',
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
      councilReviewers: [...DEFAULT_COUNCIL_REVIEWERS],
      finalReviewer: 'claude',
      queen: 'gemini',
    },
  };
}

export function defaultUsageState() {
  return {
    version: 4,
    weekResetDay: 1,   // Monday
    weekResetHour: 10, // 10:00 local
    queenProvider: 'gemini',
    queenModel: 'Gemini 4 Neon',
    order: [...DEFAULT_PROVIDER_ORDER],
    workflow: defaultWorkflowSettings(),
    customProviders: [],
    hiddenProviders: [],
    customConfigDirs: { codex: '', claude: '', gemini: '' },
    providers: {
      gemini: {
        id: 'gemini', shortcut: '/n',
        cliDriver: 'gemini', modelId: 'gemini-4-neon', quotaPool: 'switch-only', telemetryBucket: 'gemini', effort: 'xhigh', councilSlug: 'gemini-4-neon-high',
        name: 'Gemini 4 Neon',
        modelLabel: 'Neon 4 · Google',
        cliLabel: 'Antigravity Swarm',
        color: '#22c55e',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'BURN',
        resetUsed: false,
      },
      gemini_carbon: {
        id: 'gemini_carbon',
        cliDriver: 'gemini', modelId: 'gemini-4-carbon', quotaPool: 'switch-only', telemetryBucket: 'gemini', effort: 'high', councilSlug: 'gemini-4-carbon-high',
        name: 'Gemini 4 Carbon',
        modelLabel: 'Carbon 4 · Google',
        cliLabel: 'Antigravity Swarm',
        color: '#14b8a6',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'NORMAL',
        resetUsed: false,
      },
      codex: {
        id: 'codex', shortcut: '/a',
        cliDriver: 'codex', modelId: 'gpt-6.2-astra', quotaPool: 'codex', effort: 'high', councilSlug: 'gpt-6.2-astra-high',
        name: 'GPT-6.2-Astra',
        modelLabel: 'Astra · ChatGPT Pro',
        cliLabel: 'codex.exe',
        color: '#3b82f6',
        roleScope: 'worker',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      codex_sol: {
        id: 'codex_sol',
        cliDriver: 'codex', modelId: 'gpt-6.2-sol', quotaPool: 'codex', effort: 'medium', councilSlug: 'gpt-6.2-sol-medium',
        name: 'GPT-6.2-Sol',
        modelLabel: 'Sol · ChatGPT Pro',
        cliLabel: 'codex.exe',
        color: '#6366f1',
        roleScope: 'worker',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      claude: {
        id: 'claude', shortcut: '/o',
        cliDriver: 'claude', modelId: 'claude-opus-5-5', quotaPool: 'claude', effort: 'high', councilSlug: 'claude-opus-5.5-high', aliases: ['opus', 'claude-opus-5.5'],
        name: 'Claude Opus 5.5',
        modelLabel: 'Opus 5.5 · Claude CLI',
        cliLabel: 'claude.exe',
        color: '#f59e0b',
        roleScope: 'review',
        switchOnly: false,
        priority: 'NORMAL',
        resetUsed: false,
      },
      gclaude: {
        id: 'gclaude', shortcut: '/g',
        cliDriver: 'antigravity', modelId: 'google-claude-opus', quotaPool: 'switch-only', telemetryBucket: 'gclaude', effort: 'medium',
        name: 'Google Claude',
        modelLabel: 'Opus · Built-in',
        cliLabel: 'Antigravity Built-in',
        color: '#a855f7',
        roleScope: 'worker',
        switchOnly: true,
        priority: 'SAVE',
        resetUsed: false,
      },
      fable: {
        id: 'fable', shortcut: '/f',
        cliDriver: 'claude', modelId: 'fable-5.2', quotaPool: 'independent-weekly', poolLabel: 'Separate weekly', effort: 'xhigh', councilSlug: 'fable-5.2-high', aliases: ['claude-fable-5-2'],
        name: 'Claude Fable',
        modelLabel: 'Fable 5.2 · Claude CLI',
        cliLabel: 'claude.exe',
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

export const BUILTIN_MODELS = defaultUsageState().providers;
export const SEAT_DEFAULTS = {
  lead: BUILTIN_MODELS.fable.councilSlug,
  pushbackA: BUILTIN_MODELS.codex.councilSlug,
  pushbackB: BUILTIN_MODELS.gemini.councilSlug,
  claudeSeat: 'claude-sonnet-5.5-medium',
  codexSeat: BUILTIN_MODELS.codex_sol.councilSlug,
  geminiSeat: 'gemini-4-hydrogen-medium',
};

export function findProvider(providers, identity, driver) {
  const key = String(identity ?? '').trim().toLowerCase();
  if (!key) return null;
  return Object.values(providers).find(p => (!driver || p.cliDriver === driver) &&
    [p.id, p.modelId, p.name, p.councilSlug, ...(Array.isArray(p.aliases) ? p.aliases : [])]
      .some(value => typeof value === 'string' && value.toLowerCase() === key)) ?? null;
}

// Optional presets and legacy discovery filters belong to the catalog, not the workflow.
export const MODEL_CATALOG = [
  {
    vendor: 'claude',
    vendorTitle: 'Anthropic / Claude',
    dot: 'var(--dot-claude)',
    models: [
      { name: 'Claude Sonnet 5.5', modelId: 'claude-sonnet-5-5', cliDriver: 'claude', quotaPool: 'claude', effort: 'high' },
    ],
  },
  {
    vendor: 'codex',
    vendorTitle: 'OpenAI / Codex',
    dot: 'var(--dot-codex)',
    models: [
      { name: 'GPT-6.1-Terra', modelId: 'gpt-6.1-terra', cliDriver: 'codex', quotaPool: 'codex', effort: 'high' },
    ],
  },
  {
    vendor: 'gemini',
    vendorTitle: 'Google / Gemini',
    dot: 'var(--dot-gemini)',
    models: [
      { name: 'Gemini 4 Hydrogen', modelId: 'gemini-4-hydrogen', cliDriver: 'gemini', quotaPool: 'switch-only', effort: 'medium' },
    ],
  },
];

export const VENDOR_BEE_HUES = {
  codex: '#5ce2a5', codex_sol: '#5ce2a5',
  claude: '#ff806f', fable: '#ffc45b', gclaude: '#ef79bd',
  gemini: '#699fff', gemini_carbon: '#39c6f5',
};

export function isUnentitledOrPreviewModelId(modelId) {
  const low = String(modelId || '').toLowerCase().trim();
  if (!low) return false;
  if (/(?:^|[-_.\s])(?:mythos|fable|tengu|internal|canary|staging|dogfood|eval-only|reserve|auto-review)(?:[-_.\s\d]|$)/.test(low)) {
    return true;
  }
  if (/^claude_/.test(low) && !/(?:opus|sonnet|haiku)/.test(low)) return true;
  return false;
}

// Older coordinator requests can mention a model by its original shorthand.
export const legacyWorkerRequest = /\b(fable|opus|astra)\b/i;
