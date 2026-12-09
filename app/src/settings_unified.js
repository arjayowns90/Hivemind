// Unified Hivemind v1.1 — Unified Settings Sections
// Provides Gen 2 / Gen 1 Profile Switcher, Granular UI & Visual/Arcade Toggles,
// High Council / Quick Decision / Swarm Guardrails, and hive.md Folder & Trust UI.
import { normalizeSettingsSectionOrder } from '../../lib/settings_sections.mjs';

export const GEN2_DEFAULTS = {
  schemaVersion: 2,
  layoutProfile: 'gen2',
  themeMode: 'system',
  palette: 'amber',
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
  palette: 'amber',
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
  { value: 'fable-5.2-high', label: 'Fable 5.2 High', sub: 'Claude CLI · High Council Lead', dotColor: 'var(--dot-claude)' },
  { value: 'gpt-6.2-astra-high', label: 'GPT-6.2-Astra High', sub: 'Codex CLI · Heavy Pushback', dotColor: 'var(--dot-codex)' },
  { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon High', sub: 'Gemini Swarm · Cross-Provider', dotColor: 'var(--dot-gemini)' },
  { value: 'claude-opus-5.5-high', label: 'Opus 5.5 High', sub: 'Claude CLI · Deep Review', dotColor: 'var(--dot-claude)' },
  { value: 'claude-sonnet-5.5-medium', label: 'Claude Sonnet 5.5', sub: 'Claude CLI · Fast Consensus', dotColor: 'var(--dot-claude)' },
  { value: 'gpt-6.2-sol-medium', label: 'GPT-6.2-Sol Medium', sub: 'Codex CLI · Fast Consensus', dotColor: 'var(--dot-codex)' },
  { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen', sub: 'Gemini Swarm · Fast Consensus', dotColor: 'var(--dot-gemini)' },
  { value: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon High', sub: 'Gemini Swarm · 2nd Opinion', dotColor: 'var(--dot-gemini)' },
];

export function normalizeUiPrefs(raw) {
  return {
    ...GEN2_DEFAULTS,
    ...(raw && typeof raw === 'object' ? raw : {}),
    settingsSectionOrder: normalizeSettingsSectionOrder(raw?.settingsSectionOrder),
  };
}

export function renderSettingsGrip(label) {
  return `<button type="button" class="hm-settings-grip" draggable="true"
                  aria-label="Reorder ${label}" aria-keyshortcuts="ArrowUp ArrowDown"
                  title="Drag or use the Up and Down arrow keys to reorder">⋮⋮</button>`;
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
    swarmRoles: { ...ROLES_DEFAULTS.swarmRoles, ...(src.swarmRoles || {}) },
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

export function renderLayoutProfileCard({ uiPrefs, busy, renderCustomDropdown, renderInfoTip, esc }) {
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
    <section class="hm-card hm-profile-section" data-settings-section="layout" aria-label="Layout Profiles and UI Controls">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div>
          <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:6px">
            ${renderSettingsGrip('Layout Profiles &amp; Workspace Style')}
            <span>Layout Profiles &amp; Workspace Style</span>
            ${renderInfoTip('Gen 2 vs Gen 1 Profiles', 'Switch instantly between Gen 2 (Command Center) and Gen 1 (Classic Compact), or customize any individual switch below. Both profiles retain 100% of HiveMind features including Honeycomb Graph, 3D Queen Holo-Card, Board/Members, Local Models, and WebGL2 Scrim Arcade.')}
          </h2>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px">One-click workspace presets plus granular independent layout controls</div>
        </div>
        <span class="hm-mini-chip ${prof === 'gen1' ? 'amber' : (prof === 'custom' ? '' : 'teal')}">
          ${prof === 'gen1' ? 'Gen 1 Active' : (prof === 'custom' ? 'Custom Mix' : 'Gen 2 Active')}
        </span>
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
          <div class="hm-profile-desc">Stacked 7d/5h charts, draggable priority cards, shortcut bar &amp; classic 4-mode protocol bar — retains Graph, 3D Queen Holo-Card, Board/Members, Local Models &amp; Scrim Arcade.</div>
        </button>
      </div>

      <div class="hm-ctrl-grid">
        <div class="hm-ctrl-item">
          <div class="hm-ctrl-copy">
            <div class="hm-field-label">Usage Display</div>
            <div class="hm-ctrl-sub">Right quota rail, stacked 7d/5h charts, or minimal tracks</div>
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
            <div class="hm-ctrl-sub">Show left navigation rail or use top compact utility bar</div>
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
            <div class="hm-ctrl-sub">Structured table rows or compact bee status cards</div>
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
            <div class="hm-ctrl-sub">Compact topbar controls or Classic 4-Mode bar + START WORK</div>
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
            <div class="hm-ctrl-sub">Show /hive /g /o /a /f /n /q /low /med /high /extra key strip</div>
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
            <div class="hm-ctrl-sub">Tight packing vs balanced vs airy spacing</div>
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
            <div class="hm-ctrl-sub">Clean UI sans or technical monospace accents</div>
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
            <div class="hm-ctrl-sub">Sharp technical edges, medium, or rounded cards</div>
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
      desc: 'Optional standalone draggable @pixi/3d Queen Bee orb (off by default — hover card stays active on bar)',
      checked: Boolean(floatingQueenEnabled),
      action: 'toggle-floating-queen',
      extra: '',
    },
    {
      label: 'Inspector Scrim Diorama & Arcade',
      desc: 'PixiJS WebGL2 3D wave + 8-mode Hive Arcade inside the dimmed Worker Inspector backdrop (static backdrop when off)',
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
        <div class="hm-season-toggle-item">
          <div style="min-width:0">
            <div class="hm-field-label">${it.label}</div>
            <div style="font-size:11px;color:var(--muted)">${it.desc}</div>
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
  workflow,
  providers,
  busy,
  renderCustomDropdown,
  renderInfoTip,
  modelDotColor,
  priorityDisplayLabel,
  esc,
}) {
  const rc = normalizeRolesConfig(rolesConfig);
  const qd = rc.quickDecision;
  const sr = rc.swarmRoles;
  const provList = Array.isArray(providers) ? providers : [];
  const rawCouncil = Array.isArray(workflow?.roles?.councilReviewers) && workflow.roles.councilReviewers.length > 0
    ? workflow.roles.councilReviewers
    : [workflow?.roles?.secondReviewer || 'gemini_carbon'];
  const councilSeats = rawCouncil.map((id, idx) => {
    const prov = provList.find((p) => p.id === id);
    return {
      id,
      idx,
      name: prov?.name || id,
      modelLabel: prov?.modelLabel || prov?.cliLabel || id,
      dotColor: modelDotColor(prov?.name || id, prov?.vendor || id),
      priority: prov?.priority || 'NORMAL',
      isSave: prov?.priority === 'SAVE',
    };
  });
  const prioText = (mode) => (typeof priorityDisplayLabel === 'function' ? priorityDisplayLabel(mode) : (mode === 'BURN' ? 'Priority' : (mode === 'SAVE' ? 'Save' : 'Auto')));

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
  const effort = sr.defaultWorkerEffort || 'medium';
  const lightning = sr.codexLightning || 'queen_decides';

  return {
    council: `
      <section class="hm-card" data-settings-section="council" aria-label="High Council and Quick Decision Seats">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div>
            <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:6px">
              ${renderSettingsGrip('High Council &amp; Quick Decision')}
              <span>High Council &amp; Quick Decision</span>
              ${renderInfoTip('Unified Multi-Model Council', 'High Council seats stay 100% synced with Pipeline Workflow Step 3 (Review Council) — Seat #1 leads R1 & R3 synthesis while all remaining seats critique & score in parallel during R2. Quick Decision keeps its own fast 1-round parallel consensus seats.')}
            </h2>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Unified Review Council seats &amp; 1-Round Quick Decision consensus</div>
          </div>
          <span class="hm-mini-chip teal">Synced · Step 3</span>
        </div>

        <div class="hm-council-sync-head">
          <div class="hm-council-group-title" style="margin:0">High Council (${councilSeats.length} ${councilSeats.length === 1 ? 'Model' : 'Models'} · 3-Round Debate)</div>
          <button type="button" class="hm-btn hm-council-sync-edit-btn"
                  data-action="toggle-dropdown"
                  data-dd-id="role-councilReviewers"
                  data-dd-anchor="high-council-card"
                  aria-label="Edit High Council models"
                  ${busy ? 'disabled' : ''}>
            <span>Edit Council</span>
            <span aria-hidden="true">▾</span>
          </button>
        </div>
        <div class="hm-council-list">
          ${councilSeats.map((seat) => `
            <div class="hm-council-row is-synced">
              <div class="hm-council-sync-left">
                <span class="hm-council-seat-tag ${seat.idx === 0 ? 'is-lead' : ''}">${seat.idx === 0 ? 'Lead · R1 & R3' : `Seat #${seat.idx + 1} · R2`}</span>
                <span class="hm-dot" style="width:7px;height:7px;background:${seat.dotColor}"></span>
                <div class="hm-ctrl-copy">
                  <div class="hm-field-label">${esc(seat.name)}</div>
                  <div class="hm-ctrl-sub">${esc(seat.modelLabel)}</div>
                </div>
              </div>
              <div class="hm-council-sync-right">
                <span class="hm-mini-chip ${seat.isSave ? 'red' : (seat.priority === 'BURN' ? 'amber' : 'teal')}">${esc(prioText(seat.priority))}</span>
                ${councilSeats.length > 1 ? `
                  <button type="button" class="hm-council-seat-remove"
                          data-action="remove-council-seat"
                          data-provider="${esc(seat.id)}"
                          title="Remove ${esc(seat.name)} from Review Council"
                          aria-label="Remove ${esc(seat.name)} from council">×</button>
                ` : ''}
              </div>
            </div>
          `).join('')}
        </div>
        <div style="font-size:11px;color:var(--muted);line-height:1.4">
          Single source of truth with <strong>Pipeline Workflow → Step 3 (Review Council)</strong>. Toggle 1–${Math.max(5, provList.length)}+ models anytime.
        </div>

        <div class="hm-council-group-title" style="margin-top:6px">Quick Decision (1-Round Parallel)</div>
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
      </section>`,
    guardrails: `
      <section class="hm-card" data-settings-section="guardrails" aria-label="Swarm Guardrails">
        <div>
          <h2 class="hm-card-title hm-settings-heading">${renderSettingsGrip('Swarm Guardrails &amp; Effort Policy')} Swarm Guardrails &amp; Effort Policy</h2>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Worker effort, Codex Lightning tier, quota reserves &amp; automatic reset wakeups</div>
        </div>

        <div class="hm-threshold-block">
          <div class="hm-threshold-head">
            <span class="hm-field-label">Default Worker Effort</span>
            <div class="hm-prio-seg" role="group" aria-label="Default worker effort">
              ${[
                ['low', 'Low'],
                ['medium', 'Med'],
                ['high', 'High'],
                ['xhigh', 'Extra'],
              ].map(([val, lbl]) => `
                <button type="button" class="hm-prio-btn ${effort === val ? 'active' : ''}"
                        data-action="set-roles-seg" data-roles-path="swarmRoles.defaultWorkerEffort" data-val="${val}"
                        aria-pressed="${effort === val}" ${busy ? 'disabled' : ''}>${lbl}</button>
              `).join('')}
            </div>
          </div>
          <div style="font-size:11px;color:var(--muted)">Default effort for autonomous workers (override per chat with /low, /med, /high, /extra).</div>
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
            <span class="hm-field-label">Claude 5h Queen Reserve</span>
            <span class="hm-threshold-val">${reservePct}% (reserves ${100 - reservePct}%)</span>
          </div>
          <div class="hm-range-row">
            <input class="hm-range" type="range" min="50" max="95" step="1" value="${reservePct}"
                   data-action="range-roles" data-roles-path="swarmRoles.claudeQueenReservePct"
                   aria-label="Claude 5h Queen Reserve">
          </div>
          <div style="font-size:11px;color:var(--muted)">Stops routing Claude CLI workers at ${reservePct}% so Queen Bee review headroom stays open.</div>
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

export function renderProjectFolderAndTrustBox({ activeProject, projectsState, manualPath, busy, esc }) {
  const diskProj = projectsState?.active || null;
  const folderPath = diskProj?.path || activeProject?.path || '';
  const cmds = Array.isArray(diskProj?.customCommands) ? diskProj.customCommands : [];
  const trusted = diskProj?.trustedCommands === true;

  return `
    <section class="hm-card hm-settings-trust" data-settings-section="project-trust" aria-label="Project Folder and Command Trust">
      <h2 class="hm-card-title hm-settings-heading">${renderSettingsGrip('Project Folder &amp; Command Trust')} Project Folder &amp; Command Trust</h2>
      <div class="hm-trust-box">
      <div class="hm-trust-row">
        <div style="min-width:0;flex:1">
          <div class="hm-field-label" style="font-size:11.5px">Active Project Folder (hive.md)</div>
          <div class="mono" style="font-size:11px;color:var(--muted);overflow-wrap:anywhere">
            ${folderPath ? esc(folderPath) : 'No disk folder linked yet — pick a folder to sync hive.md'}
          </div>
        </div>
        <button type="button" class="hm-btn" data-action="pick-project-folder" ${busy ? 'disabled' : ''}>📁 Pick Folder</button>
      </div>

      ${manualPath ? `
        <div class="hm-manual-path-box" style="margin-top:6px">
          <div class="hm-manual-path-msg">${esc(manualPath.message || 'Folder picker unavailable — enter path manually.')}</div>
          <div class="hm-manual-path-row">
            <input type="text" id="hm-manual-proj-path" class="hm-search-input" value="${esc(manualPath.value || '')}" placeholder="/path/to/project" aria-label="Project folder path" spellcheck="false" autocomplete="off" />
            <button type="button" class="hm-btn primary" data-action="manual-proj-open" ${busy ? 'disabled' : ''}>Open</button>
            <button type="button" class="hm-btn" data-action="manual-proj-cancel">Cancel</button>
          </div>
        </div>
      ` : ''}

      ${cmds.length > 0 ? `
        <div class="hm-trust-banner ${trusted ? 'is-trusted' : 'is-untrusted'}">
          <div class="hm-trust-row">
            <span style="font-size:11.5px">
              <strong>hive.md Custom Commands</strong> ·
              ${trusted ? '<span class="hm-mini-chip teal">Trusted ✓</span>' : '<span class="hm-mini-chip amber">Untrusted</span>'}
            </span>
            <button type="button" class="hm-btn ${trusted ? '' : 'primary'}"
                    data-action="trust-project-commands" data-path="${esc(folderPath)}" data-trusted="${trusted ? '0' : '1'}"
                    ${busy ? 'disabled' : ''}>
              ${trusted ? 'Revoke Trust' : 'Trust Custom Commands'}
            </button>
          </div>
          <ul class="hm-trust-cmds">
            ${cmds.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}
          </ul>
        </div>
      ` : ''}
      </div>
    </section>`;
}
