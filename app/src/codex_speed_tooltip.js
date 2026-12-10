import { CODEX_SPEED_TIERS } from '../../lib/swarm_role_prefs.mjs';

export const CODEX_SPEED_LABELS = {
  default: ['Normal', '1× speed · standard quota'],
  priority: ['Fast', '2× speed · higher usage'],
  ultrafast: ['Ultrafast', 'Fastest latency · peak usage'],
};

export const CODEX_BOLT_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M9.4 1 3.2 9h4.2l-.8 6L13 6.7H8.7z"/></svg>';

export function renderCodexSpeedTooltip(activeTier) {
  return `<ul class="hm-speed-tip-list">${CODEX_SPEED_TIERS.map((tier) => {
    const [label, description] = CODEX_SPEED_LABELS[tier];
    const active = tier === activeTier;
    return `<li class="hm-speed-tip-row is-${tier}${active ? ' is-active' : ''}">
      <span class="hm-speed-tip-icon">${CODEX_BOLT_ICON}</span>
      <span><strong>${label}</strong><span class="hm-speed-tip-description">${description}</span></span>
      ${active ? '<span class="hm-speed-tip-check" role="img" aria-label="Active tier">✓</span>' : ''}
    </li>`;
  }).join('')}</ul>`;
}
