export const PROVIDER_EFFORTS = Object.freeze({
  codex: Object.freeze(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']),
  claude: Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']),
  gemini: Object.freeze(['low', 'medium', 'high', 'xhigh']),
});

export const CODEX_SPEED_TIERS = Object.freeze(['default', 'priority', 'ultrafast']);

const EFFORT_ALIASES = { l: 'low', m: 'medium', med: 'medium', h: 'high', x: 'xhigh', extra: 'xhigh' };

export function normalizeEffort(value) {
  const effort = String(value ?? '').trim().toLowerCase().replace(/^\//, '');
  return Object.hasOwn(EFFORT_ALIASES, effort) ? EFFORT_ALIASES[effort] : effort;
}

export function codexServiceTierArgs(tier) {
  return tier === 'priority' || tier === 'ultrafast' ? ['-c', `service_tier="${tier}"`] : [];
}

export function normalizeSwarmRolePrefs(prefs = {}, patch = {}, capabilities = {}) {
  const legacyEffort = patch.defaultWorkerEffort ?? prefs.defaultWorkerEffort ?? 'medium';
  const effortChanges = patch.providerEfforts || {};
  const providerEfforts = Object.fromEntries(Object.entries(PROVIDER_EFFORTS).map(([provider, defaults]) => {
    const tiers = capabilities?.[provider]?.efforts?.length ? capabilities[provider].efforts : defaults;
    const legacyTier = provider === 'claude' && legacyEffort === 'xhigh' ? 'max' : legacyEffort;
    return [provider, [effortChanges[provider], prefs.providerEfforts?.[provider], legacyTier, 'medium', tiers[0]].find((tier) => tiers.includes(tier))];
  }));
  const changedProvider = Object.keys(PROVIDER_EFFORTS).find((provider) => Object.hasOwn(effortChanges, provider));
  const changedEffort = changedProvider ? providerEfforts[changedProvider] : legacyEffort;
  const reserve = patch.queenReservePct ?? patch.claudeQueenReservePct ?? prefs.queenReservePct ?? prefs.claudeQueenReservePct ?? 85;
  // Legacy conditional permission never forced fast mode on an individual run.
  const requestedSpeed = patch.codexSpeedTier ?? (patch.codexLightning != null ? 'default' : prefs.codexSpeedTier);
  const speeds = capabilities?.codex?.speedTiers ?? CODEX_SPEED_TIERS;
  const codexSpeedTier = speeds.includes(requestedSpeed) ? requestedSpeed : 'default';
  const legacySpeed = codexSpeedTier === 'default' ? 'off' : 'queen_decides';
  const codexLightning = patch.codexLightning ?? (patch.codexSpeedTier != null ? legacySpeed : prefs.codexLightning ?? legacySpeed);
  return {
    ...prefs,
    ...patch,
    providerEfforts,
    codexSpeedTier,
    codexLightning,
    defaultWorkerEffort: changedEffort === 'max' ? 'xhigh' : changedEffort,
    claudeQueenReservePct: reserve,
    queenReservePct: reserve,
  };
}
