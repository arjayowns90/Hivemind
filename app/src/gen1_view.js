// Unified Hivemind v1.1 — Gen 1 (Classic Compact Layout) View Module
// Renders stacked 7d/5h charts, draggable priority cards, shortcut strip,
// classic 4-mode protocol bar, compact header strip, and compact bee cards —
// while retaining the v3.7 features (Graph, 3D Queen Holo-Card,
// Board/Members, Local Models, 6 color themes, and WebGL2 Scrim Arcade).

const WEEK_MS = 7 * 24 * 3.6e6;
const FIVE_H_MS = 5 * 3.6e6;
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function sign(d) {
  const n = Number(d || 0);
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function fmtIn(ms, nowMs) {
  if (!ms || ms <= nowMs) return 'reset';
  const mins = Math.round((ms - nowMs) / 60_000);
  const totalH = Math.floor(mins / 60);
  const m = mins % 60;
  if (totalH >= 24) {
    const d = Math.floor(totalH / 24);
    const h = totalH % 24;
    return h > 0 ? `${d}d ${h}h` : `${d}d`;
  }
  return totalH > 0 ? `${totalH}h ${m}m` : `${m}m`;
}

function parseResetMs(text) {
  if (!text || typeof text !== 'string') return null;
  const d = /(\d+)\s*d(?:ay)?s?/i.exec(text);
  const h = /(\d+)\s*h(?:our|r)?s?/i.exec(text);
  const m = /(\d+)\s*m(?:in(?:ute)?)?s?/i.exec(text);
  if (!d && !h && !m) return null;
  return ((Number(d?.[1] || 0) * 24 + Number(h?.[1] || 0)) * 60 + Number(m?.[1] || 0)) * 60_000;
}

function parseEpochMs(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 1e12 ? val : val * 1000;
  }
  if (typeof val === 'string' && val) {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function shortProviderName(p) {
  if (p.short) return p.short;
  const id = String(p.id || '').toLowerCase();
  if (id === 'gclaude') return 'G-Opus';
  if (id === 'claude') return 'Opus';
  if (id === 'codex') return 'Astra';
  if (id === 'codex_sol') return 'Sol';
  if (id === 'fable') return 'Fable';
  if (id === 'gemini') return 'Neon';
  if (id === 'gemini_carbon') return 'Carbon';
  return String(p.name || p.id || 'Model').slice(0, 12);
}

function providerAccentColor(p) {
  if (typeof p.color === 'string' && COLOR_RE.test(p.color)) return p.color;
  const id = String(p.id || '').toLowerCase();
  if (id === 'gclaude') return '#a855f7';
  if (id === 'claude') return '#f59e0b';
  if (id === 'fable') return '#f43f5e';
  if (id === 'codex' || id === 'codex_sol') return '#10b981';
  if (id === 'gemini' || id === 'gemini_carbon') return '#3b82f6';
  return '#9aa0a6';
}

function tipEdgeClass(pct) {
  if (pct < 16) return ' edge-l';
  if (pct > 84) return ' edge-r';
  return '';
}

export function normalizeGen1Providers(usage) {
  const nowMs = Number(usage?.nowMs) || Date.now();
  const rawPace = Number(usage?.pace?.pacePct ?? usage?.pacePct ?? 0);
  const pacePct = Number.isFinite(rawPace) ? clamp(rawPace, 0, 100) : 0;
  const elapsedHours = Number(usage?.pace?.elapsedHours ?? usage?.hoursElapsed ?? (pacePct / 100) * 168);
  const ratePerHour = Number(usage?.pace?.ratePerHour ?? 100 / 168);

  const rawProviders = Array.isArray(usage?.providers) ? usage.providers : [];
  const visible = rawProviders.filter((p) => !p.hidden);

  const list = visible.map((p, idx) => {
    const prioRaw = String(p.priority || p.prio || 'NORMAL').toLowerCase();
    const prio = prioRaw === 'burn' || prioRaw === 'save' ? prioRaw : 'normal';
    const pct = typeof p.weeklyPct === 'number' && Number.isFinite(p.weeklyPct)
      ? p.weeklyPct
      : (typeof p.pct === 'number' && Number.isFinite(p.pct) ? p.pct : null);
    const fiveH = typeof p.fiveHourPct === 'number' && Number.isFinite(p.fiveHourPct)
      ? p.fiveHourPct
      : (typeof p.fiveH === 'number' && Number.isFinite(p.fiveH) ? p.fiveH : null);

    const wkResetMs = parseEpochMs(p.weeklyResetsAt ?? p.resetsAt);
    const fhResetMs = parseEpochMs(p.fiveHourResetsAt ?? p.fiveHResetsAt);
    const wkResetText = p.weeklyResetIn || p.resetText || '';
    const fhResetText = p.fiveHourResetIn || p.fiveHResetText || '';

    let weeklyPacePct = typeof p.weeklyPacePct === 'number' ? p.weeklyPacePct : null;
    if (weeklyPacePct == null) {
      let remMs = null;
      if (wkResetMs && wkResetMs > nowMs) remMs = wkResetMs - nowMs;
      else if (wkResetText) {
        const parsed = parseResetMs(wkResetText);
        if (parsed != null && parsed <= WEEK_MS) remMs = parsed;
      }
      if (remMs != null && remMs > 0 && remMs <= WEEK_MS) {
        weeklyPacePct = +clamp((1 - remMs / WEEK_MS) * 100, 0, 100).toFixed(2);
      }
    }

    let fiveHPacePct = typeof p.fiveHPacePct === 'number' ? p.fiveHPacePct : null;
    if (fiveHPacePct == null) {
      let remMs = null;
      if (fhResetMs && fhResetMs > nowMs) remMs = fhResetMs - nowMs;
      else if (fhResetText) {
        const parsed = parseResetMs(fhResetText);
        if (parsed != null && parsed <= FIVE_H_MS) remMs = parsed;
      }
      if (remMs != null && remMs > 0 && remMs <= FIVE_H_MS) {
        fiveHPacePct = +clamp((1 - remMs / FIVE_H_MS) * 100, 0, 100).toFixed(2);
      }
    }

    const effWkPace = weeklyPacePct ?? pacePct;
    const delta = typeof p.paceDeltaPct === 'number'
      ? p.paceDeltaPct
      : (pct != null ? +(pct - effWkPace).toFixed(2) : null);
    const fiveHDelta = fiveH != null && fiveHPacePct != null ? +(fiveH - fiveHPacePct).toFixed(2) : null;

    return {
      ...p,
      orderIndex: typeof p.orderIndex === 'number' ? p.orderIndex : idx,
      short: shortProviderName(p),
      color: providerAccentColor(p),
      prio,
      pct,
      fiveH,
      wkResetMs,
      fhResetMs,
      wkResetText,
      fhResetText,
      weeklyPacePct,
      fiveHPacePct,
      delta,
      fiveHDelta,
      installed: p.installed !== false,
    };
  });

  // Respect persisted drag-and-drop order if present
  if (Array.isArray(usage?.order) && usage.order.length) {
    const rank = new Map(usage.order.map((id, i) => [id, i]));
    list.sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
  } else {
    list.sort((a, b) => (a.orderIndex ?? 999) - (b.orderIndex ?? 999));
  }

  return { nowMs, pacePct, elapsedHours, ratePerHour, providers: list };
}

function buildRouteSummary(usage, providers) {
  const routes = usage?.routes || {};
  const labelFor = (r) => {
    if (!r) return '—';
    if (typeof r === 'string') return providers.find((p) => p.id === r)?.short || r;
    if (Array.isArray(r)) return r.slice(0, 3).map((id) => providers.find((p) => p.id === id)?.short || id).join(' > ');
    if (r.ok === false) return 'Blocked';
    return r.name || providers.find((p) => p.id === r.provider)?.short || r.provider || '—';
  };
  const parts = [];
  if (routes.worker) parts.push(`Workers: ${labelFor(routes.worker)}`);
  if (routes.head) parts.push(`Head: ${labelFor(routes.head)}`);
  if (routes.review) parts.push(`Review: ${labelFor(routes.review)}`);
  return parts.join(' · ');
}

function renderPrioCycleBtn(p, busy, esc) {
  const nextMap = { burn: 'NORMAL', normal: 'SAVE', save: 'BURN' };
  const labelMap = { burn: 'BURN', normal: 'NORMAL', save: 'SAVE' };
  const tipMap = {
    burn: 'BURN: run freely up to reset (click to switch to NORMAL)',
    normal: 'NORMAL: follow weekly pace line (click to switch to SAVE)',
    save: 'SAVE: hard-locked off for autonomous work (click to switch to BURN)',
  };
  const next = nextMap[p.prio] || 'NORMAL';
  return `<button type="button" class="hm-g1-prio ${p.prio}" data-action="g1-cycle-prio" data-provider="${esc(p.id)}" data-priority="${next}" title="${esc(tipMap[p.prio])}" ${busy ? 'disabled' : ''}>${labelMap[p.prio]}</button>`;
}

export function renderShortcutStrip() {
  return `
    <div class="hm-g1-cmd-key" title="Direct chat shortcuts (override SAVE for that one task)">
      <span class="hm-g1-ck" title="Enable Hive in this chat"><i class="hm-g1-ck-dot" style="background:#fbbf24"></i><code>/hive</code> Enable</span>
      <span class="hm-g1-ck-sep">·</span>
      <span class="hm-g1-ck" title="G-Opus: built-in Google Opus worker"><i class="hm-g1-ck-dot" style="background:#a855f7"></i><code>/g</code> G-Opus</span>
      <span class="hm-g1-ck" title="Opus: Claude CLI worker"><i class="hm-g1-ck-dot" style="background:#f59e0b"></i><code>/o</code> Opus</span>
      <span class="hm-g1-ck" title="Astra: Codex CLI GPT-6.2 Astra worker"><i class="hm-g1-ck-dot" style="background:#10b981"></i><code>/a</code> Astra</span>
      <span class="hm-g1-ck" title="Fable: Claude CLI Fable 5.2 worker"><i class="hm-g1-ck-dot" style="background:#f43f5e"></i><code>/f</code> Fable</span>
      <span class="hm-g1-ck" title="Neon: Gemini 4 Neon Swarm worker"><i class="hm-g1-ck-dot" style="background:#3b82f6"></i><code>/n</code> Neon</span>
      <span class="hm-g1-ck" title="Queen Bee (strictly read-only)"><i class="hm-g1-ck-dot" style="background:#f43f5e"></i><code>/q</code> Queen (R/O)</span>
      <span class="hm-g1-ck-sep">|</span>
      <span class="hm-g1-ck" title="Add /low, /med, /high, or /extra after any shortcut to override effort"><code>/low</code> <code>/med</code> <code>/high</code> <code>/extra</code></span>
      <span class="hm-g1-ck-sep">|</span>
      <span class="hm-g1-ck" title="Coordinator gathers named chat/files/logs first and attaches them"><code>[context: …]</code></span>
    </div>`;
}

export function renderCompactTopStrip({
  swarm,
  uiPrefs,
  activeNav,
  activeProject,
  workflowModeBadge,
  projectsState,
  projMenuOpen,
  manualPath,
  hiveEnabled,
  hiveBusy,
  pingInfo,
  busy,
  themeMode,
  hasSidebar = false,
  ICONS,
  renderBrandBeeSvg,
  getBrandStatus,
  tipAttrs,
  esc,
}) {
  const brandSt = getBrandStatus(swarm);
  const gCounts = swarm?.global?.counts || swarm?.counts || {};
  const isHiveBuzzing = (gCounts.working || 0) > 0 && swarm?.protocol !== 'end_now';
  const isMinimal = uiPrefs.usageDisplay === 'minimal';
  const flairOn = Boolean(uiPrefs.seasonFlairHeader);

  const trackedProjects = Array.isArray(swarm?.projects) ? swarm.projects : [];
  const activeTracked = trackedProjects.find((p) => p.id === swarm?.activeProjectId);
  const activeName = activeTracked?.name || activeProject?.name || 'Project Folder';
  const recentList = Array.isArray(projectsState?.recent) ? projectsState.recent : [];
  const activePath = projectsState?.activePath || activeProject?.path || activeTracked?.path || '';

  const themeBtns = [
    ['system', 'System', 'System theme (follow host / OS)', ICONS.monitor],
    ['light', 'Light', 'Light theme', ICONS.sun],
    ['dark', 'Dark', 'Dark theme', ICONS.moon],
  ];

  const trackedHtml = trackedProjects.length ? `
      <div class="hm-g1-proj-sec-lbl">Tracked Workspaces</div>
      ${trackedProjects.map((p) => {
        const isOn = p.id === swarm?.activeProjectId;
        const activeCount = p.activeWorkers || 0;
        const sub = p.path || p.folder || `${p.totalWorkers ?? 0} workers`;
        return `
          <button type="button" class="hm-g1-proj-opt ${isOn ? 'active' : ''}" data-action="switch-project" data-project-id="${esc(p.id)}" title="${esc(sub)}">
            <span class="hm-g1-proj-opt-name">${isOn ? '✓ ' : ''}${esc(p.name)}${activeCount > 0 ? ` (${activeCount} active)` : ''}</span>
            <span class="hm-g1-proj-opt-path mono">${esc(sub)}</span>
          </button>`;
      }).join('')}` : '';

  const recentOnly = recentList.filter((r) => !trackedProjects.some((p) => p.path && r.path && p.path.toLowerCase() === r.path.toLowerCase()));
  const recentHtml = recentOnly.length ? `
      <div class="hm-g1-proj-sec-lbl">Recent Folders</div>
      ${recentOnly.map((r) => {
        const isOn = r.path === activePath;
        return `
          <button type="button" class="hm-g1-proj-opt ${isOn ? 'active' : ''}" data-action="select-project-path" data-path="${esc(r.path)}" title="${esc(r.path)}">
            <span class="hm-g1-proj-opt-name">${isOn ? '✓ ' : ''}${esc(r.name || r.path)}</span>
            <span class="hm-g1-proj-opt-path mono">${esc(r.path)}</span>
          </button>`;
      }).join('')}` : '';

  const projMenuHtml = projMenuOpen ? `
    <div class="hm-g1-proj-menu" role="menu">
      ${trackedHtml || recentHtml ? `${trackedHtml}${recentHtml}` : '<div class="hm-g1-proj-empty">No workspaces tracked yet</div>'}
      <button type="button" class="hm-g1-proj-opt pick" data-action="pick-project-folder" ${busy ? 'disabled' : ''}>📁 Pick Folder…</button>
    </div>` : '';

  const manualPathHtml = manualPath ? `
    <div class="hm-manual-path-box">
      <div class="hm-manual-path-msg">${esc(manualPath.message || 'Folder picker unavailable — enter a project folder path manually.')}</div>
      <div class="hm-manual-path-row">
        <input type="text" id="hm-manual-proj-path" class="hm-search-input" value="${esc(manualPath.value || '')}" placeholder="/path/to/project" aria-label="Project folder path" spellcheck="false" autocomplete="off" />
        <button type="button" class="hm-btn primary" data-action="manual-proj-open" ${busy ? 'disabled' : ''}>Open Folder</button>
        <button type="button" class="hm-btn" data-action="manual-proj-cancel">Cancel</button>
      </div>
    </div>` : '';

  return `
    <header class="hm-g1-topbar ${flairOn ? 'has-flair' : ''} ${hasSidebar ? 'with-sidebar' : ''}">
      <div class="hm-g1-topbar-left">
        ${hasSidebar ? '' : `
          <button type="button" class="hm-brand-link" data-action="nav" data-nav="project-overview" title="Return to Overview">
            ${renderBrandBeeSvg(22, isHiveBuzzing)}
            <span>HiveMind</span>
          </button>
          <button type="button" class="hm-brand-status-dot hm-status-tip-trigger"
                  data-tip-title="${esc(brandSt.tipTitle)}" data-tip-body="${esc(brandSt.tipBody)}"
                  title="${esc(`${brandSt.tipTitle} — ${brandSt.tipBody}`)}"
                  aria-label="${esc(brandSt.tipTitle)}">
            <span class="hm-live-dot ${brandSt.cls}"></span>
          </button>`}
        ${flairOn ? '<span class="hm-g1-snow-badge" aria-hidden="true" title="Season flair active">❄</span>' : ''}

        <span class="hm-g1-proj-wrap">
          <button type="button" class="hm-g1-chip proj" data-action="toggle-proj-menu" aria-expanded="${projMenuOpen}"
                  title="${esc(activePath ? `Active folder: ${activePath}` : 'Switch tracked workspace or pick a project folder (hive.md is created automatically)')}">
            📁 ${esc(activeName)} ▾
          </button>
          ${projMenuHtml}
        </span>

        ${workflowModeBadge || ''}
        <button type="button" class="hm-g1-chip hive ${hiveEnabled && !hiveBusy ? 'enabled' : ''}" data-action="enable-hive"
                title="${hiveEnabled ? 'Hive is enabled in this chat' : 'Enable Hive in this chat (/hive)'}" ${hiveBusy ? 'disabled' : ''}>
          ${hiveBusy ? '🐝 Enabling…' : (hiveEnabled ? '🐝 Hive Enabled' : '🐝 Enable Hive')}
        </button>
      </div>

      <div class="hm-g1-topbar-right">
        <button type="button" class="hm-g1-chip" data-action="open-google-login"
                title="One-time Google sign-in for live Antigravity usage bars">Google Login</button>
        <button type="button" class="hm-g1-chip" data-action="ping-clis"
                title="${esc(pingInfo.title)}" ${pingInfo.disabled ? 'disabled' : ''}>${esc(pingInfo.label)}</button>
        <button type="button" class="hm-g1-chip" data-action="refresh"
                ${tipAttrs('Refresh', 'Refresh live data (reopen pane after plugin UI updates)')}
                title="Refresh live data (reopen pane after plugin UI updates)" ${busy ? 'disabled' : ''}>↻ Refresh</button>
        <button type="button" class="hm-g1-chip ${isMinimal ? 'active' : ''}" data-action="g1-toggle-minimal"
                title="${isMinimal ? 'Expand to stacked 7d/5h charts + draggable cards' : 'Collapse usage charts to minimal single-track view'}">
          ${isMinimal ? 'Stacked ▾' : 'Minimal ▴'}
        </button>
        ${hasSidebar ? '' : `
          <button type="button" class="hm-g1-chip ${activeNav === 'project' ? 'active' : ''}" data-action="nav" data-nav="project-overview">Overview</button>
          <button type="button" class="hm-g1-chip ${activeNav === 'models' ? 'active' : ''}" data-action="nav" data-nav="models">Models</button>
          <button type="button" class="hm-g1-chip ${activeNav === 'settings' ? 'active' : ''}" data-action="nav" data-nav="settings">Settings</button>`}
        <button type="button" class="hm-g1-chip flair ${flairOn ? 'active' : ''}" data-action="toggle-ui-pref" data-pref-key="seasonFlairHeader"
                aria-pressed="${flairOn}" title="Toggle subtle header season flair">❄</button>
        <div class="hm-theme-icons" role="group" aria-label="Color theme">
          ${themeBtns.map(([mode, label, tip, icon]) => `
            <button class="hm-theme-icon-btn ${themeMode === mode ? 'active' : ''}" data-action="set-theme" data-theme-mode="${mode}" aria-pressed="${themeMode === mode}" aria-label="${label} theme" title="${tip}">
              ${icon}
            </button>
          `).join('')}
        </div>
      </div>
    </header>
    ${manualPathHtml}`;
}

export function renderGen1StackedUsage({ usage, rolesConfig, uiPrefs, busy, esc }) {
  const s = normalizeGen1Providers(usage);
  const mode = uiPrefs.usageDisplay; // 'stacked' | 'minimal'
  const liveWk = s.providers.filter((p) => p.pct != null);
  const liveFh = s.providers.filter((p) => p.fiveH != null);
  const rateTxt = `${s.ratePerHour.toFixed(3)} %/h`;
  const hasPerModelWk = s.providers.some((p) => p.weeklyPacePct != null);
  const wkSummary = liveWk.length ? liveWk.map((p) => `${p.short} ${p.pct.toFixed(0)}%`).join(' · ') : 'no live readings yet';
  const fhSummary = liveFh.length
    ? liveFh.map((p) => `${p.short} ${p.fiveH.toFixed(0)}%${p.fhResetMs ? ` (${fmtIn(p.fhResetMs, s.nowMs)})` : (p.fhResetText ? ` (${p.fhResetText})` : '')}`).join(' · ')
    : 'no live 5h readings';
  const routeSummary = buildRouteSummary(usage, s.providers);

  if (mode === 'minimal') {
    const grid7 = [1, 2, 3, 4, 5, 6].map((i) => `<div class="hm-g1-grid" style="left:${((i / 7) * 100).toFixed(4)}%"></div>`).join('');
    const grid5 = [1, 2, 3, 4].map((i) => `<div class="hm-g1-grid" style="left:${i * 20}%"></div>`).join('');
    const marker = (p, v) => `<div class="hm-g1-marker" style="left:${clamp(v, 1.5, 98.5)}%;background:${p.color};${p.prio === 'save' ? 'filter:saturate(.45)' : ''}" title="${esc(`${p.short}: ${v.toFixed(0)}%`)}"></div>`;
    const pills = s.providers.map((p, idx) => {
      const stat = !p.installed
        ? '<span class="hm-g1-ni-badge">Not installed</span>'
        : p.pct != null
          ? `<span class="mono" style="font-weight:650">${p.pct.toFixed(0)}%</span><span class="mono ${p.delta > 0 ? 'hm-g1-over' : 'hm-g1-under'}" style="font-size:10.5px">${sign(p.delta)}</span>`
          : '<span class="mono" style="font-size:10.5px;color:var(--muted)">wait</span>';
      return `
        <div class="hm-g1-pill ${!p.installed ? 'ni' : ''}" data-g1-drag-pid="${esc(p.id)}" draggable="true" title="Drag left → right for priority (#${idx + 1})">
          <span class="hm-g1-rank">${idx + 1}</span>
          <span class="hm-dot" style="background:${p.color}"></span>
          <span class="hm-g1-pill-name">${esc(p.short)}</span>
          ${stat}
          ${renderPrioCycleBtn(p, busy, esc)}
        </div>`;
    }).join('');

    return `
      <section class="hm-g1-usage is-minimal" aria-label="Live usage minimal view">
        <div class="hm-g1-bar-group">
          <div class="hm-g1-row"><span class="hm-g1-lbl">LIVE WEEKLY (VS PACE)</span><span class="mono hm-g1-muted">${esc(wkSummary)}</span></div>
          <div class="hm-g1-track" data-action="g1-toggle-minimal" title="Click to expand to stacked 7d/5h charts">
            <div class="hm-g1-zone" style="width:${s.pacePct}%"></div>${grid7}
            <div class="hm-g1-needle" style="left:${clamp(s.pacePct, 1, 99)}%"></div>
            ${liveWk.map((p) => marker(p, p.pct)).join('')}
          </div>
        </div>
        <div class="hm-g1-bar-group">
          <div class="hm-g1-row"><span class="hm-g1-lbl">LIVE 5-HOUR LIMIT</span><span class="mono hm-g1-muted">${esc(fhSummary)}</span></div>
          <div class="hm-g1-track slim" data-action="g1-toggle-minimal" title="Click to expand to stacked 7d/5h charts">
            ${grid5}
            ${liveFh.map((p) => marker(p, p.fiveH)).join('')}
          </div>
        </div>
        <div class="hm-g1-row" style="margin-top:8px">
          <span class="hm-g1-lbl">PRIORITY SWITCHES</span>
          <span class="hm-g1-muted">Drag left → right for priority</span>
        </div>
        <div class="hm-g1-pills">${pills}</div>
        ${routeSummary ? `<div class="hm-g1-route-line mono">${esc(routeSummary)}</div>` : ''}
      </section>`;
  }

  // Full Stacked 7d/5h Charts + Draggable Priority Model Cards
  const gridLines = (n) => Array.from({ length: n - 1 }, (_, i) => `<div class="hm-g1-grid" style="left:calc(8px + (100% - 16px) * ${i + 1} / ${n})"></div>`).join('');

  const stripe = (p, val, paceVal, paceTxt, tip) => {
    const tickPct = paceVal != null ? clamp(paceVal, 0.8, 99.2) : null;
    const mark = tickPct != null
      ? `<div class="hm-g1-stripe-pace" style="left:${tickPct}%;--pc:${p.color}" title="${esc(paceTxt)}"><span class="hm-g1-pace-tip mono${tipEdgeClass(tickPct)}">${esc(paceTxt)}</span></div>`
      : '';
    return `
      <div class="hm-g1-stripe" title="${esc(tip)}">
        <div class="hm-g1-sclip"><div class="hm-g1-sfill" style="width:${clamp(val, 0.8, 100)}%;background:${p.color};opacity:${p.prio === 'save' ? 0.45 : 1}"></div></div>
        ${mark}
      </div>`;
  };

  const wkStripes = liveWk.length
    ? liveWk.map((p) => {
        const eff = p.weeklyPacePct ?? s.pacePct;
        const left = p.wkResetMs ? ` · ${fmtIn(p.wkResetMs, s.nowMs)} left` : (p.wkResetText ? ` · ${p.wkResetText}` : '');
        const pTxt = `${p.short} · ${eff.toFixed(0)}%${left}`;
        const tip = `${p.name} 7d: ${p.pct.toFixed(1)}%${p.delta != null ? ` (${sign(p.delta)} vs ${eff.toFixed(0)}% pace)` : ''}${left}`;
        return stripe(p, p.pct, hasPerModelWk ? eff : null, pTxt, tip);
      }).join('')
    : '<div class="hm-g1-muted" style="padding:3px 0">No live weekly readings yet</div>';

  const fhStripes = liveFh.length
    ? liveFh.map((p) => {
        const left = p.fhResetMs ? ` · ${fmtIn(p.fhResetMs, s.nowMs)} left` : (p.fhResetText ? ` · ${p.fhResetText}` : '');
        const pTxt = p.fiveHPacePct != null ? `${p.short} · ${p.fiveHPacePct.toFixed(0)}%${left}` : '';
        const tip = `${p.name} 5h: ${p.fiveH.toFixed(0)}%${p.fiveHDelta != null ? ` (${sign(p.fiveHDelta)} vs 5h pace)` : ''}${left}`;
        return stripe(p, p.fiveH, p.fiveHPacePct, pTxt, tip);
      }).join('')
    : '<div class="hm-g1-muted" style="padding:3px 0">No live 5-hour readings yet</div>';

  const vline = hasPerModelWk
    ? ''
    : `<div class="hm-g1-vline" style="left:calc(8px + (100% - 16px) * ${s.pacePct / 100})"><span class="hm-g1-vtag mono" style="transform:${s.pacePct < 12 ? 'translateX(0)' : (s.pacePct > 88 ? 'translateX(-100%)' : 'translateX(-50%)')}">PACE ${s.pacePct.toFixed(2)}%</span></div>`;

  const reserve = Number(rolesConfig?.swarmRoles?.claudeQueenReservePct ?? 85);

  const cardsHtml = s.providers.map((p, idx) => {
    const ni = !p.installed;
    const hasWk = p.pct != null;
    const hasFh = p.fiveH != null;
    const opacity = p.prio === 'save' ? 0.48 : 1;
    const rightTxt = ni ? '' : (hasWk ? `${p.pct.toFixed(0)}%` : (p.source === 'google-headless' || p.switchOnly ? 'built-in' : 'wait'));
    const wkPacePct = p.weeklyPacePct ?? s.pacePct;
    const wkResetStr = p.wkResetMs ? ` · resets ${fmtIn(p.wkResetMs, s.nowMs)}` : (p.wkResetText ? ` · ${p.wkResetText}` : '');
    const fhResetStr = p.fhResetMs ? ` · resets ${fmtIn(p.fhResetMs, s.nowMs)}` : (p.fhResetText ? ` · ${p.fhResetText}` : '');
    const fill = (v) => `<div class="hm-g1-cbar-fill" style="width:${clamp(v, 1, 100)}%;background:${p.color};opacity:${opacity}"></div>`;
    const fhPaceTick = p.fiveHPacePct != null ? `<div class="hm-g1-cbar-tick" style="left:${clamp(p.fiveHPacePct, 1, 99)}%" title="5h pace: ${p.fiveHPacePct.toFixed(1)}%"></div>` : '';
    const fhCapTick = p.id === 'claude' ? `<div class="hm-g1-cbar-tick is-reserve" style="left:${clamp(reserve, 50, 98)}%" title="${reserve}% Queen reserve cutoff"></div>` : '';
    const meta = ni
      ? '<span class="hm-g1-muted">CLI not detected</span>'
      : hasWk
        ? `<span class="mono ${p.delta > 0 ? 'hm-g1-over' : 'hm-g1-under'}" style="font-size:10.5px">${sign(p.delta)}</span>`
        : `<span class="hm-g1-muted">${p.switchOnly ? 'Switch / Google' : 'awaiting read'}</span>`;

    return `
      <div class="hm-g1-mcard ${ni ? 'ni' : ''}" data-g1-drag-pid="${esc(p.id)}" draggable="true"
           title="${ni ? 'Not installed — ' : ''}Drag left → right to set priority order (#${idx + 1})">
        <div class="hm-g1-row nw">
          <span class="hm-g1-mcard-head">
            <span class="hm-g1-rank">#${idx + 1}</span>
            <span class="hm-dot" style="background:${p.color}"></span>
            <span class="hm-g1-mcard-name">${esc(p.name)}</span>
          </span>
          ${ni ? '<span class="hm-g1-ni-badge">Offline</span>' : `<span class="mono hm-g1-mcard-pct">${esc(rightTxt)}</span>`}
        </div>
        <div class="hm-g1-mcard-sub">${esc(p.modelLabel || p.cliLabel || '')}</div>
        <div class="hm-g1-bars">
          <div class="hm-g1-cbar" title="${esc(hasWk ? `Weekly: ${p.pct.toFixed(1)}% (${sign(p.delta)} vs ${wkPacePct.toFixed(0)}% pace)${wkResetStr}` : 'Weekly: awaiting reading')}">
            <span class="hm-g1-cbar-lbl">7d</span>
            <div class="hm-g1-cbar-track">${hasWk ? fill(p.pct) : ''}<div class="hm-g1-cbar-tick" style="left:${clamp(wkPacePct, 1, 99)}%"></div></div>
            <span class="hm-g1-cbar-val ${hasWk ? '' : 'muted'}">${hasWk ? `${p.pct.toFixed(0)}%` : '—'}</span>
          </div>
          <div class="hm-g1-cbar" title="${esc(hasFh ? `5-hour: ${p.fiveH.toFixed(0)}%${p.fiveHDelta != null ? ` (${sign(p.fiveHDelta)} vs pace)` : ''}${fhResetStr}` : '5-hour: awaiting reading')}">
            <span class="hm-g1-cbar-lbl">5h</span>
            <div class="hm-g1-cbar-track">${hasFh ? fill(p.fiveH) : ''}${fhPaceTick}${fhCapTick}</div>
            <span class="hm-g1-cbar-val ${hasFh ? '' : 'muted'}">${hasFh ? `${p.fiveH.toFixed(0)}%` : '—'}</span>
          </div>
        </div>
        <div class="hm-g1-row nw">${meta}${renderPrioCycleBtn(p, busy, esc)}</div>
      </div>`;
  }).join('');

  const elapsedLine = hasPerModelWk
    ? `Per-model 7-day pace (each bar tracks its own reset · ${rateTxt})`
    : `Week ${s.elapsedHours.toFixed(1)} h / 168 h · target ${s.pacePct.toFixed(2)}% (${rateTxt})`;

  return `
    <section class="hm-g1-usage" aria-label="Live weekly and 5-hour usage charts">
      <div class="hm-g1-row hm-g1-muted mono" style="font-size:11px"><span>${esc(elapsedLine)}</span></div>

      <div class="hm-g1-bar-group">
        <div class="hm-g1-row"><span class="hm-g1-lbl">LIVE WEEKLY (DAY 1–7)</span><span class="mono hm-g1-muted">${esc(wkSummary)}</span></div>
        <div class="hm-g1-stack ${hasPerModelWk ? 'no-top' : ''}">${gridLines(7)}${vline}${wkStripes}</div>
        <div class="hm-g1-axis days mono"><span>Day 1</span><span>Day 2</span><span>Day 3</span><span>Day 4</span><span>Day 5</span><span>Day 6</span><span>Day 7</span></div>
      </div>

      <div class="hm-g1-bar-group">
        <div class="hm-g1-row"><span class="hm-g1-lbl">LIVE 5-HOUR LIMIT (1H–5H)</span><span class="mono hm-g1-muted">${esc(fhSummary)}</span></div>
        <div class="hm-g1-stack no-top">${gridLines(5)}${fhStripes}</div>
        <div class="hm-g1-axis hours mono"><span>1h</span><span>2h</span><span>3h</span><span>4h</span><span>5h</span></div>
      </div>

      <div class="hm-g1-row" style="margin-top:10px">
        <span class="hm-g1-lbl">MODEL CONTROLS &amp; LIVE READS</span>
        <span class="hm-g1-muted">Drag left → right for priority</span>
      </div>
      <div class="hm-g1-cards">${cardsHtml}</div>
      ${routeSummary ? `<div class="hm-g1-route-line mono">${esc(routeSummary)}</div>` : ''}
    </section>`;
}

export function renderClassicProtocolBar({ swarm, meta, busy, endNowArmed, esc }) {
  const counts = swarm?.counts || {};
  const working = counts.working || 0;
  const proto = meta.proto || 'full_send';
  const isRunning = working > 0 && (proto === 'full_send' || proto === 'normal');
  const endLabel = endNowArmed ? `Confirm stop (${working})?` : '⛔ END NOW';

  const waveObj = swarm?.wave && typeof swarm.wave === 'object' ? swarm.wave : null;
  const waveTitle = (typeof swarm?.wave === 'string' && swarm.wave.trim())
    ? swarm.wave.trim()
    : (waveObj?.title || swarm?.header?.title || meta.heroTitle || 'Active Wave');
  const done = Number(waveObj?.done ?? swarm?.waveDone ?? counts.finished ?? 0);
  const total = Number(waveObj?.total ?? swarm?.waveTotal ?? counts.total ?? 0);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return `
    <section class="hm-g1-proto-wrap" aria-label="Classic 4-mode protocol bar">
      <div class="hm-g1-proto-bar">
        <button type="button" class="hm-g1-work-btn ${isRunning ? 'is-pause' : 'is-start'}"
                data-action="start-work" data-mode="${proto === 'normal' ? 'normal' : 'full_tilt'}"
                title="${isRunning ? 'Pause work cleanly (sets WIND DOWN)' : 'Start / resume autonomous work'}" ${busy ? 'disabled' : ''}>
          ${isRunning ? '⏸ PAUSE WORK' : '▶ START WORK'}
        </button>

        <div class="hm-g1-proto-modes" role="group" aria-label="Swarm execution protocols">
          <button type="button" class="hm-g1-pbtn ${proto === 'full_send' ? 'on-full' : ''}" data-action="protocol" data-proto="full_send"
                  title="Full Tilt: parallel fan-out across independent tasks within non-SAVE usage limits" ${busy ? 'disabled' : ''}>⚡ FULL TILT</button>
          <button type="button" class="hm-g1-pbtn ${proto === 'normal' ? 'on-norm' : ''}" data-action="protocol" data-proto="normal"
                  title="Normal: steady sequential pace (one task at a time), respecting weekly pace line" ${busy ? 'disabled' : ''}>🚶 NORMAL</button>
          <button type="button" class="hm-g1-pbtn ${proto === 'wind_down' ? 'on-wind' : ''}" data-action="protocol" data-proto="wind_down"
                  title="Wind Down: let active bees finish cleanly, launch nothing new" ${busy ? 'disabled' : ''}>🌙 WIND DOWN</button>
          <button type="button" class="hm-g1-pbtn ${proto === 'end_now' ? 'on-end' : ''} ${endNowArmed ? 'is-armed' : ''}" data-action="protocol" data-proto="end_now"
                  title="End Now: halt immediately and stop all active/queued tasks" ${busy ? 'disabled' : ''}>${esc(endLabel)}</button>
        </div>
      </div>

      <div class="hm-g1-wave-banner">
        <div class="hm-g1-wave-meta">
          <span class="hm-g1-wave-title">${esc(waveTitle)}</span>
          <span class="mono hm-g1-muted">${done}/${total} done (${pct}%) · ${working} working</span>
        </div>
        <div class="hm-g1-wave-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="hm-g1-wave-fill" style="width:${pct}%"></div>
        </div>
      </div>
    </section>`;
}

export function renderCompactBeeCards({
  workers,
  targetScore,
  selectedBeeId,
  wf,
  esc,
  renderLivingBeeSvg,
  beeRoleVariant,
  cleanModelName,
  modelDotColor,
  statusDisplay,
  fmtElapsed,
  fmtCompactDuration,
}) {
  if (!workers.length) {
    return '<div class="hm-helper-bar" style="justify-content:center;color:var(--muted)">No active workers right now.</div>';
  }
  const active = workers.filter((b) => b.status === 'working' || b.status === 'queued');
  const other = workers.filter((b) => b.status !== 'working' && b.status !== 'queued');

  const cardHtml = (b) => {
    const [stCls, stText] = statusDisplay(b, targetScore);
    const variant = beeRoleVariant(b);
    const modelName = cleanModelName(b.model, b.provider);
    const dotCol = modelDotColor(b.model, b.provider);
    const dur = b.status === 'working' ? fmtElapsed(b.elapsedSec) : fmtCompactDuration(b.elapsedSec);
    const tries = `${b.solAttempts || 0}/${b.maxSolAttempts || wf.maxSelfLoopTries}`;
    return `
      <button type="button" class="hm-g1-bee-card ${selectedBeeId === b.id ? 'selected' : ''} is-${stCls}"
              data-action="inspect-bee" data-bee-id="${esc(b.id)}"
              title="Click to inspect ${esc(b.title || b.id)}">
        <div class="hm-g1-bee-card-head">
          <span class="hm-g1-bee-ico">${renderLivingBeeSvg({ size: 22, variant, active: b.status === 'working' })}</span>
          <span class="hm-g1-bee-title">${esc(b.title || b.id)}</span>
          <span class="hm-row-status ${stCls}">${esc(stText)}</span>
        </div>
        <div class="hm-g1-bee-sub">${esc(b.latestActivity || b.summary || `@${b.id}`)}</div>
        <div class="hm-g1-bee-foot">
          <span class="hm-g1-bee-model"><span class="hm-dot" style="background:${dotCol}"></span>${esc(modelName)}</span>
          <span class="mono hm-g1-muted">Try ${esc(tries)} · ${esc(dur)}</span>
        </div>
      </button>`;
  };

  return `
    <div class="hm-g1-bee-board">
      ${active.length ? `
        <div class="hm-g1-bee-group-head">Buzzing (${active.length})</div>
        <div class="hm-g1-bee-cards">${active.map(cardHtml).join('')}</div>
      ` : ''}
      ${other.length ? `
        <div class="hm-g1-bee-group-head">Completed &amp; History (${other.length})</div>
        <div class="hm-g1-bee-cards">${other.slice(0, 30).map(cardHtml).join('')}</div>
      ` : ''}
    </div>`;
}
