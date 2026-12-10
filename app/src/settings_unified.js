import { normalizeSwarmRolePrefs, PROVIDER_EFFORTS } from '../../lib/swarm_role_prefs.mjs';
// Unified Hivemind v1.1 — Unified Settings Sections
// Provides Gen 2 / Gen 1 Profile Switcher, Granular UI & Visual/Arcade Toggles,
// High Council / Quick Decision / Swarm Guardrails, and hive.md Folder & Trust UI.
import { normalizeSettingsSectionOrder, normalizeSettingsCardWidths } from '../../lib/settings_sections.mjs';

export const GEN2_DEFAULTS = {
  schemaVersion: 2,
  layoutProfile: 'gen2',
  themeMode: 'system',
  palette: 'sandstone',
  showLeftSidebar: true,
  usageDisplay: 'rail',
  workerBoardStyle: 'table',
  protocolBarStyle: 'studio',
  showShortcutBar: false,
  density: 'balanced',
  typography: 'sans',
  radius: 'medium',
  queenHoloCard: true,
  floatingQueenOrb: false,
  scrimDiorama: true,
  scrimCritters: true,
  seasonalMode: 'auto',
  dotWaveTransitions: true,
  honeycombGraph: true,
  animatedBees: true,
  seasonFlairHeader: false,
};

export const GEN1_PRESET = {
  schemaVersion: 2,
  layoutProfile: 'gen1',
  themeMode: 'dark',
  palette: 'sandstone',
  showLeftSidebar: false,
  usageDisplay: 'stacked',
  workerBoardStyle: 'cards',
  protocolBarStyle: 'classic',
  showShortcutBar: true,
  density: 'compact',
  typography: 'mono',
  radius: 'medium',
  queenHoloCard: true,
  floatingQueenOrb: false,
  scrimDiorama: true,
  scrimCritters: true,
  seasonalMode: 'auto',
  dotWaveTransitions: true,
  honeycombGraph: true,
  animatedBees: true,
  seasonFlairHeader: false,
};

export const ROLES_DEFAULTS = {
  highCouncil: {
    lead: 'fable-5.2-high',
    pushbackA: 'gpt-6.2-astra-high',
    pushbackB: 'gemini-4-neon-high',
  },
  quickDecision: {
    claudeSeat: 'claude-sonnet-5.5-medium',
    codexSeat: 'gpt-6.2-sol-medium',
    geminiSeat: 'gemini-4-hydrogen-medium',
  },
  swarmRoles: {
    queenBee: 'fable-5.2-high',
    actingQueenFallback: 'gpt-6.2-astra-high',
    defaultWorkerEffort: 'medium',
    codexLightning: 'queen_decides',
    claudeQueenReservePct: 85,
    hardQuotaCapPct: 98,
    autoResetWakeup: true,
  },
};

const BASE_COUNCIL_MODELS = [
  { value: 'fable-5.2-high', label: 'Fable 5.2 High', sub: 'Claude CLI', dotColor: 'var(--dot-claude)' },
  { value: 'gpt-6.2-astra-high', label: 'GPT-6.2-Astra High', sub: 'Codex CLI', dotColor: 'var(--dot-codex)' },
  { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon High', sub: 'Gemini Swarm', dotColor: 'var(--dot-gemini)' },
  { value: 'claude-opus-5.5-high', label: 'Opus 5.5 High', sub: 'Claude CLI', dotColor: 'var(--dot-claude)' },
  { value: 'claude-sonnet-5.5-medium', label: 'Claude Sonnet 5.5', sub: 'Claude CLI', dotColor: 'var(--dot-claude)' },
  { value: 'gpt-6.2-sol-medium', label: 'GPT-6.2-Sol Medium', sub: 'Codex CLI', dotColor: 'var(--dot-codex)' },
  { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen', sub: 'Gemini Swarm', dotColor: 'var(--dot-gemini)' },
  { value: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon High', sub: 'Gemini Swarm', dotColor: 'var(--dot-gemini)' },
];

export function normalizeUiPrefs(raw) {
  return {
    ...GEN2_DEFAULTS,
    ...(raw && typeof raw === 'object' ? raw : {}),
    settingsSectionOrder: normalizeSettingsSectionOrder(raw?.settingsSectionOrder),
    settingsCardWidths: normalizeSettingsCardWidths(raw?.settingsCardWidths),
  };
}

export function renderSettingsGrip(label) {
  return `<button type="button" class="hm-settings-grip" draggable="true"
                  aria-label="Reorder ${label}" aria-keyshortcuts="ArrowUp ArrowDown"
                  title="Drag to reorder or snap width · Arrow keys to move">⋮⋮</button>`;
}

export function renderCardWidthToggle(sectionId, currentWidth = 'half', busy = false) {
  const isFull = currentWidth === 'full';
  return `<div class="hm-snap-width-seg" role="group" aria-label="Snap width for ${sectionId}">
    <button type="button" class="hm-snap-width-btn ${!isFull ? 'active' : ''}"
            data-action="set-settings-card-width" data-section-id="${sectionId}" data-width="half"
            aria-pressed="${!isFull}" title="Half width (½)" ${busy ? 'disabled' : ''}>½</button>
    <button type="button" class="hm-snap-width-btn ${isFull ? 'active' : ''}"
            data-action="set-settings-card-width" data-section-id="${sectionId}" data-width="full"
            aria-pressed="${isFull}" title="Full width (1×)" ${busy ? 'disabled' : ''}>1×</button>
  </div>`;
}

export function normalizeRolesConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hcRaw = src.highCouncil && typeof src.highCouncil === 'object' ? src.highCouncil : {};
  return {
    ...src,
    highCouncil: {
      ...ROLES_DEFAULTS.highCouncil,
      ...hcRaw,
      ...(Array.isArray(hcRaw.members) ? { members: hcRaw.members.filter((m) => typeof m === 'string' && m.trim()) } : {}),
    },
    quickDecision: { ...ROLES_DEFAULTS.quickDecision, ...(src.quickDecision || {}) },
    swarmRoles: normalizeSwarmRolePrefs({ ...ROLES_DEFAULTS.swarmRoles, ...src.swarmRoles }),
  };
}

function buildCouncilOptions(selectedVal, providers, modelDotColor) {
  const seen = new Set();
  const list = [];
  for (const m of BASE_COUNCIL_MODELS) {
    seen.add(m.value);
    list.push({ ...m, selected: selectedVal === m.value });
  }
  for (const p of providers || []) {
    const val = `${p.vendor || p.id}:${p.modelId || p.id}:${p.effort || 'high'}`;
    if (seen.has(val)) continue;
    seen.add(val);
    list.push({
      value: val,
      label: p.name,
      sub: p.modelLabel || p.cliLabel || p.id,
      dotColor: modelDotColor(p.name, p.vendor || p.id),
      selected: selectedVal === val,
    });
  }
  if (selectedVal && !seen.has(selectedVal)) {
    list.unshift({
      value: selectedVal,
      label: selectedVal,
      sub: 'Configured seat',
      dotColor: 'var(--accent)',
      selected: true,
    });
  }
  return list;
}

function findCouncilLabel(val, options) {
  const hit = options.find((o) => o.value === val);
  return hit || { label: val || 'Select model', dotColor: 'var(--accent)' };
}

export function renderLayoutProfileCard({ uiPrefs, cardWidth = 'half', busy, renderCustomDropdown, renderInfoTip, esc }) {
  const prof = uiPrefs.layoutProfile || 'gen2';
  const usageLabels = { rail: 'Right Quota Rail', stacked: 'Stacked 7d/5h + Cards', minimal: 'Minimal' };
  const boardLabels = { table: 'Task Stream Table', cards: 'Compact Bee Cards' };
  const protoLabels = { studio: 'Studio Compact', classic: 'Classic 4-Mode Bar' };
  const densityLabels = { balanced: 'Balanced', compact: 'Compact', spacious: 'Spacious' };
  const typoLabels = { sans: 'Clean Sans', mono: 'Mono Accents' };
  const radiusLabels = { sharp: 'Sharp', medium: 'Medium', rounded: 'Rounded' };

  const mkOpts = (map, cur) => Object.entries(map).map(([value, label]) => ({
    value,
    label,
    selected: cur === value,
  }));

  return `
    <section class="hm-card hm-profile-section is-width-${cardWidth}" data-settings-section="layout" data-card-width="${cardWidth}" aria-label="Layout Profiles and UI Controls">
      <div class="hm-settings-card-head">
        <div>
          <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:6px">
            ${renderSettingsGrip('Layout Profiles &amp; Workspace Style')}
            <span>Layout Profiles &amp; Workspace Style</span>
            ${renderInfoTip('Gen 2 vs Gen 1 Profiles', 'Switch instantly between Gen 2 (Command Center) and Gen 1 (Classic Compact), or customize any individual switch below. Both profiles retain 100% of HiveMind features including Honeycomb Graph, 3D Queen Holo-Card, Board/Members, Local Models, and WebGL2 Scrim Arcade.')}
          </h2>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px">One-click workspace presets plus granular independent layout controls</div>
        </div>
        <div class="hm-settings-card-head-right">
          <span class="hm-mini-chip ${prof === 'gen1' ? 'amber' : (prof === 'custom' ? '' : 'teal')}">
            ${prof === 'gen1' ? 'Gen 1 Active' : (prof === 'custom' ? 'Custom Mix' : 'Gen 2 Active')}
          </span>
          ${renderCardWidthToggle('layout', cardWidth, busy)}
        </div>
      </div>

      <div class="hm-profile-grid" role="radiogroup" aria-label="Workspace layout profile">
        <button type="button" class="hm-profile-card ${prof === 'gen2' ? 'active' : ''}"
                role="radio" aria-checked="${prof === 'gen2'}"
                data-action="apply-ui-profile" data-profile="gen2" ${busy ? 'disabled' : ''}>
          <div class="hm-profile-head">
            <span class="hm-profile-title">Gen 2 · Command Center</span>
            <span class="hm-mini-chip teal">Default</span>
          </div>
          <div class="hm-profile-desc">3-pane workspace with left Projects sidebar, right quota rail, and Task Stream Table.</div>
        </button>

        <button type="button" class="hm-profile-card ${prof === 'gen1' ? 'active' : ''}"
                role="radio" aria-checked="${prof === 'gen1'}"
                data-action="apply-ui-profile" data-profile="gen1" ${busy ? 'disabled' : ''}>
          <div class="hm-profile-head">
            <span class="hm-profile-title">Gen 1 · Classic Compact</span>
            <span class="hm-mini-chip amber">Compact</span>
          </div>
          <div class="hm-profile-desc">Stacked 7d/5h usage, compact cards and classic protocol bar.</div>
        </button>
      </div>

      <div class="hm-ctrl-grid">
        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Usage Display</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-usageDisplay',
            className: 'is-compact-dd',
            label: usageLabels[uiPrefs.usageDisplay] || 'Right Quota Rail',
            disabled: busy,
            ariaLabel: 'Usage Display',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'usageDisplay' },
            options: mkOpts(usageLabels, uiPrefs.usageDisplay),
          })}
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Left Projects Sidebar</div>
          </div>
          <button type="button" class="hm-toggle ${uiPrefs.showLeftSidebar ? 'on' : ''}" role="switch"
                  aria-checked="${Boolean(uiPrefs.showLeftSidebar)}" aria-label="Toggle Left Projects Sidebar"
                  data-action="toggle-ui-pref" data-pref-key="showLeftSidebar" ${busy ? 'disabled' : ''}>
            <span class="hm-toggle-knob"></span>
          </button>
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Worker Board</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-workerBoardStyle',
            className: 'is-compact-dd',
            label: boardLabels[uiPrefs.workerBoardStyle] || 'Task Stream Table',
            disabled: busy,
            ariaLabel: 'Worker Board Style',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'workerBoardStyle' },
            options: mkOpts(boardLabels, uiPrefs.workerBoardStyle),
          })}
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Protocol Bar</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-protocolBarStyle',
            className: 'is-compact-dd',
            label: protoLabels[uiPrefs.protocolBarStyle] || 'Studio Compact',
            disabled: busy,
            ariaLabel: 'Protocol Bar Style',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'protocolBarStyle' },
            options: mkOpts(protoLabels, uiPrefs.protocolBarStyle),
          })}
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Slash Shortcut Bar</div>
          </div>
          <button type="button" class="hm-toggle ${uiPrefs.showShortcutBar ? 'on' : ''}" role="switch"
                  aria-checked="${Boolean(uiPrefs.showShortcutBar)}" aria-label="Toggle Slash Shortcut Bar"
                  data-action="toggle-ui-pref" data-pref-key="showShortcutBar" ${busy ? 'disabled' : ''}>
            <span class="hm-toggle-knob"></span>
          </button>
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Density</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-density',
            className: 'is-compact-dd',
            label: densityLabels[uiPrefs.density] || 'Balanced',
            disabled: busy,
            ariaLabel: 'Spacing Density',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'density' },
            options: mkOpts(densityLabels, uiPrefs.density),
          })}
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Typography</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-typography',
            className: 'is-compact-dd',
            label: typoLabels[uiPrefs.typography] || 'Clean Sans',
            disabled: busy,
            ariaLabel: 'Typography Feel',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'typography' },
            options: mkOpts(typoLabels, uiPrefs.typography),
          })}
        </div>

        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Corner Radius</div>
          </div>
          ${renderCustomDropdown({
            id: 'uipref-radius',
            className: 'is-compact-dd',
            label: radiusLabels[uiPrefs.radius] || 'Medium',
            disabled: busy,
            ariaLabel: 'Corner Radius',
            onSelectAction: 'set-ui-pref',
            extraData: { prefKey: 'radius' },
            options: mkOpts(radiusLabels, uiPrefs.radius),
          })}
        </div>
      </div>
    </section>`;
}

export function renderVisualEffectsToggles({ uiPrefs, scrimCrittersEnabled, floatingQueenEnabled }) {
  const items = [
    {
      label: '3D Queen Bee Holo-Card (Hover)',
      desc: 'PBR @pixi/3d Queen Bee holo-projector card when hovering the Queen Bee bar',
      checked: uiPrefs.queenHoloCard !== false,
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="queenHoloCard"',
    },
    {
      label: 'Floating 3D Queen Bee',
      desc: 'Drag to move · hover for status · click to pin',
      checked: Boolean(floatingQueenEnabled),
      action: 'toggle-floating-queen',
      extra: '',
    },
    {
      label: 'Inspector Scrim Diorama & Arcade',
      desc: 'PixiJS WebGL2 3D Topographic Wave, Seasonal Diorama & Hive Arcade inside the dimmed Worker Inspector backdrop (static backdrop when off)',
      checked: uiPrefs.scrimDiorama !== false,
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="scrimDiorama"',
    },
    {
      label: 'Woodland Critters',
      desc: 'Pixel-art rabbit & fox chase, owl, songbird, deer & honeybees riding the live scrim snowbank',
      checked: Boolean(scrimCrittersEnabled),
      action: 'toggle-scrim-critters',
      extra: '',
    },
    {
      label: 'Dot-Wave View Transitions',
      desc: 'Architectural dot-wave veil & cloud-bloom shimmer when switching tabs or toggling the right rail',
      checked: uiPrefs.dotWaveTransitions !== false,
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="dotWaveTransitions"',
    },
    {
      label: 'Honeycomb PixiJS Graph',
      desc: 'GPU-accelerated multi-ring Honeycomb Hive Graph with timeline replay (falls back to clean SVG Pipeline when off)',
      checked: uiPrefs.honeycombGraph !== false,
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="honeycombGraph"',
    },
    {
      label: 'Animated Honeybee Icons',
      desc: 'Subtle iridescent wing-flutter & hover-bob motion on SVG honeybee icons',
      checked: uiPrefs.animatedBees !== false,
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="animatedBees"',
    },
    {
      label: 'Header Season Flair (❄)',
      desc: 'Optional subtle snow/season accent badge in the Gen 1 compact header strip',
      checked: Boolean(uiPrefs.seasonFlairHeader),
      action: 'toggle-ui-pref',
      extra: 'data-pref-key="seasonFlairHeader"',
    },
  ];

  return `
    <div class="hm-season-toggles">
      ${items.map((it) => `
        <div class="hm-season-toggle-item" title="${it.desc}">
          <div style="min-width:0">
            <div class="hm-field-label">${it.label}</div>
          </div>
          <button type="button" class="hm-toggle ${it.checked ? 'on' : ''}" role="switch"
                  aria-checked="${it.checked}" aria-label="Toggle ${it.label}"
                  data-action="${it.action}" ${it.extra}>
            <span class="hm-toggle-knob"></span>
          </button>
        </div>
      `).join('')}
    </div>`;
}

export function renderCouncilAndGuardrailsCard({
  rolesConfig,
  providers,
  workflow,
  usage,
  projectId,
  cardWidths = { council: 'half', guardrails: 'half' },
  busy,
  renderCustomDropdown,
  renderInfoTip,
  modelDotColor,
  esc,
}) {
  const rc = normalizeRolesConfig(rolesConfig);
  const qd = rc.quickDecision;
  const sr = rc.swarmRoles;

  const ddSeat = (id, path, val, ariaLabel) => {
    const options = buildCouncilOptions(val, providers, modelDotColor);
    const cur = findCouncilLabel(val, options);
    return renderCustomDropdown({
      id,
      className: 'is-stage-model',
      label: cur.label,
      dotColor: cur.dotColor,
      disabled: busy,
      ariaLabel,
      onSelectAction: 'set-roles-config',
      extraData: { rolesPath: path },
      options,
    });
  };

  const reservePct = Math.min(95, Math.max(50, Number(sr.claudeQueenReservePct ?? 85)));
  const hardCapPct = Math.min(100, Math.max(85, Number(sr.hardQuotaCapPct ?? 98)));
  const queenId = workflow?.roles?.queen || usage?.queen?.providerId;
  const queen = providers.find((provider) => provider.id === queenId);
  const queenName = queen?.name || (usage?.queen?.providerId === queenId ? usage?.queen?.name : queenId);
  const queenProvider = queen?.cliLabel || queen?.vendor;
  const effortLabels = { low: 'Low', medium: 'Med', high: 'High', xhigh: 'Extra', max: 'Max' };
  const effortProviders = { codex: 'Codex CLI', claude: 'Claude CLI', gemini: 'Gemini Swarm' };
  const lightning = sr.codexLightning || 'queen_decides';
  const councilWidth = cardWidths?.council === 'full' ? 'full' : 'half';
  const guardWidth = cardWidths?.guardrails === 'full' ? 'full' : 'half';

  return {
    council: `
      <section class="hm-card is-width-${councilWidth}" data-settings-section="council" data-card-width="${councilWidth}" aria-label="Quick Decision (1-Round Parallel)">
        <div class="hm-settings-card-head">
          <div>
            <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:6px">
              ${renderSettingsGrip('Quick Decision (1-Round Parallel)')}
              <span>Quick Decision (1-Round Parallel)</span>
              ${renderInfoTip('Quick Decision Seats', 'Fast 1-round parallel tie-break seats across Claude, Codex, and Gemini. High Council 3-round seats stay automatically synced with Pipeline Step 3 (Review Council).')}
            </h2>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Fast 1-round parallel consensus tie-breakers</div>
          </div>
          <div class="hm-settings-card-head-right">
            ${renderCardWidthToggle('council', councilWidth, busy)}
          </div>
        </div>

        <div class="hm-council-list">
          <div class="hm-council-row">
            <div class="hm-ctrl-copy"><div class="hm-field-label">Claude Seat</div></div>
            ${ddSeat('qd-claude', 'quickDecision.claudeSeat', qd.claudeSeat, 'Quick Decision Claude Seat')}
          </div>
          <div class="hm-council-row">
            <div class="hm-ctrl-copy"><div class="hm-field-label">Codex Seat</div></div>
            ${ddSeat('qd-codex', 'quickDecision.codexSeat', qd.codexSeat, 'Quick Decision Codex Seat')}
          </div>
          <div class="hm-council-row">
            <div class="hm-ctrl-copy"><div class="hm-field-label">Gemini Seat</div></div>
            ${ddSeat('qd-gemini', 'quickDecision.geminiSeat', qd.geminiSeat, 'Quick Decision Gemini Seat')}
          </div>
        </div>

        <div class="hm-council-sync-note">
          High Council seats sync with the active project’s Review Council.
        </div>
        ${projectId ? `<button type="button" class="hm-btn hm-project-pipeline-link" data-action="open-project-settings"
          data-project-id="${esc(projectId)}" ${busy ? 'disabled' : ''}>Open Project Pipeline →</button>` : ''}
      </section>`,
    guardrails: `
      <section class="hm-card is-width-${guardWidth}" data-settings-section="guardrails" data-card-width="${guardWidth}" aria-label="Swarm Guardrails">
        <div class="hm-settings-card-head">
          <div>
            <h2 class="hm-card-title hm-settings-heading">${renderSettingsGrip('Swarm Guardrails &amp; Effort Policy')} Swarm Guardrails &amp; Effort Policy</h2>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Worker effort, Codex Lightning tier, quota reserves &amp; automatic reset wakeups</div>
          </div>
          <div class="hm-settings-card-head-right">
            ${renderCardWidthToggle('guardrails', guardWidth, busy)}
          </div>
        </div>

        <div class="hm-threshold-block hm-settings-effort">
          <span class="hm-field-label">Worker Effort by Provider</span>
          ${Object.entries(PROVIDER_EFFORTS).map(([provider, tiers]) => `
            <div class="hm-threshold-head">
              <span>${effortProviders[provider]}</span>
              <div class="hm-prio-seg" role="group" aria-label="${effortProviders[provider]} effort">
                ${tiers.map((tier) => {
                  const selected = sr.providerEfforts[provider] === tier;
                  return `<button type="button" class="hm-prio-btn ${selected ? 'active' : ''}"
                            data-action="set-roles-seg" data-roles-path="swarmRoles.providerEfforts.${provider}"
                            data-val="${tier}" aria-pressed="${selected}" ${busy ? 'disabled' : ''}>${effortLabels[tier]}</button>`;
                }).join('')}
              </div>
            </div>
          `).join('')}
        </div>

        <div class="hm-threshold-block hm-settings-reserve">
          <div class="hm-threshold-head">
            <span class="hm-field-label">Queen Bee 5h Quota Reserve</span>
            ${queenName ? `<span class="hm-mini-chip hm-settings-queen-pill" title="${esc(queenProvider || queenName)}"><i class="hm-dot" style="background:${modelDotColor(queenName, queen?.vendor || queenId)}"></i>${esc(queenName)}</span>` : ''}
            <span class="hm-threshold-val">${reservePct}% (reserves ${100 - reservePct}%)</span>
          </div>
          <div class="hm-range-row">
            <input class="hm-range" type="range" min="50" max="95" step="1" value="${reservePct}"
                   data-action="range-roles" data-roles-path="swarmRoles.queenReservePct"
                   aria-label="Queen Bee 5h Quota Reserve">
          </div>
          <div style="font-size:11px;color:var(--muted)">${queenName ? `Reserves the top ${100 - reservePct}% of ${esc(queenName)}’s 5h window for Queen Bee sign-off.` : 'Reserve sign-off headroom for the active Queen Bee.'}</div>
        </div>

        <div class="hm-threshold-block">
          <div class="hm-threshold-head">
            <span class="hm-field-label">Codex Lightning</span>
            <div class="hm-prio-seg" role="group" aria-label="Codex Lightning mode">
              ${[
                ['off', 'Off'],
                ['queen_decides', 'Queen Decides'],
                ['burn_only', 'Burn Only'],
              ].map(([val, lbl]) => `
                <button type="button" class="hm-prio-btn ${lightning === val ? 'active' : ''}"
                        data-action="set-roles-seg" data-roles-path="swarmRoles.codexLightning" data-val="${val}"
                        aria-pressed="${lightning === val}" ${busy ? 'disabled' : ''}>${lbl}</button>
              `).join('')}
            </div>
          </div>
          <div style="font-size:11px;color:var(--muted)">Controls priority service tier on Codex workers for heavy tasks or BURN headroom.</div>
        </div>

        <div class="hm-threshold-block">
          <div class="hm-threshold-head">
            <span class="hm-field-label">Hard Auto-Skip Cap</span>
            <span class="hm-threshold-val">${hardCapPct}%</span>
          </div>
          <div class="hm-range-row">
            <input class="hm-range" type="range" min="85" max="100" step="1" value="${hardCapPct}"
                   data-action="range-roles" data-roles-path="swarmRoles.hardQuotaCapPct"
                   aria-label="Hard Auto-Skip Quota Cap">
          </div>
          <div style="font-size:11px;color:var(--muted)">Automatically skips any provider whose 5h or weekly window reaches ${hardCapPct}%.</div>
        </div>

        <div class="hm-season-toggle-item">
          <div style="min-width:0">
            <div class="hm-field-label">Auto-Reset Wakeup</div>
            <div style="font-size:11px;color:var(--muted)">Automatically schedule a timer to resume queued work 2 minutes after quota reset</div>
          </div>
          <button type="button" class="hm-toggle ${sr.autoResetWakeup !== false ? 'on' : ''}" role="switch"
                  aria-checked="${sr.autoResetWakeup !== false}" aria-label="Toggle Auto-Reset Wakeup"
                  data-action="toggle-roles-bool" data-roles-path="swarmRoles.autoResetWakeup" ${busy ? 'disabled' : ''}>
            <span class="hm-toggle-knob"></span>
          </button>
        </div>
      </section>`,
  };
}

export function renderProjectFolderAndTrustBox({ activeProject, projectsState, busy, esc }) {
  const diskProj = projectsState?.active || null;
  const folderPath = diskProj?.path || activeProject?.path || '';
  const cmds = Array.isArray(diskProj?.customCommands) ? diskProj.customCommands : [];
  const trusted = diskProj?.trustedCommands === true;

  // Hide completely by default — ONLY appear contextually when active hive.md defines untrusted custom commands
  if (trusted || cmds.length === 0) return '';

  return `
    <section class="hm-card hm-command-trust-banner" aria-label="Project Command Trust" role="region">
      <div class="hm-trust-row">
        <div style="min-width:0;flex:1">
          <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:8px">
            <span>Project Command Trust</span>
            <span class="hm-mini-chip amber">Untrusted · ${cmds.length} ${cmds.length === 1 ? 'command' : 'commands'}</span>
          </h2>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px">
            <code>hive.md</code> in <strong>${esc(activeProject?.name || 'Active Workspace')}</strong> defines custom commands awaiting review before execution.
          </div>
        </div>
        <button type="button" class="hm-btn primary"
                data-action="trust-project-commands" data-path="${esc(folderPath)}" data-trusted="1"
                ${busy ? 'disabled' : ''}>
          Trust Custom Commands
        </button>
      </div>
      <ul class="hm-trust-cmds">
        ${cmds.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}
      </ul>
    </section>`;
}
