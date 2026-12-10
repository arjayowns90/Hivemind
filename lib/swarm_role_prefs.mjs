export const PROVIDER_EFFORTS = Object.freeze({
  codex: Object.freeze(['low', 'medium', 'high', 'xhigh']),
  claude: Object.freeze(['low', 'medium', 'high', 'max']),
  gemini: Object.freeze(['low', 'medium', 'high', 'xhigh']),
});

export function normalizeSwarmRolePrefs(prefs = {}, patch = {}) {
  const legacyEffort = patch.defaultWorkerEffort ?? prefs.defaultWorkerEffort ?? 'medium';
  const effortChanges = patch.providerEfforts || {};
  const providerEfforts = Object.fromEntries(Object.entries(PROVIDER_EFFORTS).map(([provider, tiers]) => {
    const saved = effortChanges[provider] ?? prefs.providerEfforts?.[provider];
    const legacyTier = provider === 'claude' && legacyEffort === 'xhigh' ? 'max' : legacyEffort;
    return [provider, tiers.includes(saved) ? saved : (tiers.includes(legacyTier) ? legacyTier : 'medium')];
  }));
  const changedProvider = Object.keys(PROVIDER_EFFORTS).find((provider) => Object.hasOwn(effortChanges, provider));
  const changedEffort = changedProvider ? providerEfforts[changedProvider] : legacyEffort;
  const reserve = patch.queenReservePct ?? patch.claudeQueenReservePct ?? prefs.queenReservePct ?? prefs.claudeQueenReservePct ?? 85;
  return {
    ...prefs,
    ...patch,
    providerEfforts,
    defaultWorkerEffort: changedEffort === 'max' ? 'xhigh' : changedEffort,
    claudeQueenReservePct: reserve,
    queenReservePct: reserve,
  };
}
