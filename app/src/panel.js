import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { createInspectorScrimDiorama } from './scrim_diorama.js';
import { renderCodexSpeedTooltip } from './codex_speed_tooltip.js';
import { renderScoutStep } from './scout_settings.js';
import { renderQuickDispatch } from './quick_dispatch.js';
import { createFloatingQueenBee } from './floating_queen_bee.js';
import { arcadeBeeHue, arcadeBeePixels, renderArcadeBeeAvatar } from './arcade_bee_avatar.js';
import { formatModelDisplayName, getBeeScore, getProjectStatus } from './bee_status.js';
import { esc, renderInfoTip, renderWorkerModelCell, renderWorkerRunnerBadge, tipAttrs } from './worker_runner.js';
import { renderHoneycombHiveShell, createPixiHiveGraph } from './hive_graph_pixi.js';
import {
  DEFAULT_SETTINGS_SECTION_ORDER,
  DEFAULT_SETTINGS_CARD_WIDTHS,
  normalizeSettingsCardWidths,
} from '../../lib/settings_sections.mjs';
import {
  renderCompactTopStrip,
  renderShortcutStrip,
  renderGen1StackedUsage,
  renderClassicProtocolBar,
  renderCompactBeeCards,
} from './gen1_view.js';
import {
  GEN2_DEFAULTS,
  GEN1_PRESET,
  normalizeUiPrefs,
  normalizeRolesConfig,
  renderSettingsGrip,
  renderCardWidthToggle,
  renderLayoutProfileCard,
  renderVisualEffectsToggles,
  renderGuardrailsCard,
  renderQuickDecisionStep,
  renderProjectFolderAndTrustBox,
} from './settings_unified.js';

const favicon = document.createElement('link');
favicon.rel = 'icon';
favicon.href = 'data:image/svg+xml,' + encodeURIComponent(renderArcadeBeeAvatar({ variant: 'brand' }));
document.head.appendChild(favicon);

const app = new App({ name: 'HiveMind', version: '1.1.0' }, {});

const THEME_STORAGE_KEY = 'hivemind_theme_mode';
const PALETTE_STORAGE_KEY = 'hivemind_palette_theme';
const RAIL_STORAGE_KEY = 'hivemind_rail_collapsed';
const SEASONAL_STORAGE_KEY = 'hivemind_seasonal_mode';
const CRITTERS_STORAGE_KEY = 'hivemind_scrim_critters';
const FLOATING_QUEEN_KEY = 'hivemind_floating_queen';
const UI_PREFS_STORAGE_KEY = 'hivemind_ui_prefs';
const VALID_THEMES = new Set(['system', 'light', 'dark']);
const VALID_PALETTES = new Set(['amber', 'cyan', 'emerald', 'amethyst', 'sakura', 'sandstone']);
const VALID_SEASONS = new Set(['auto', 'winter', 'christmas', 'spring', 'summer', 'halloween', 'autumn', 'off']);

const PALETTE_META = {
  amber:     { label: 'Honey Amber',    dot: '#DDA236', sub: 'Classic HiveMind warm gold & obsidian/ivory' },
  cyan:      { label: 'Cyber Cyan',     dot: '#0EA5E9', sub: 'Electric arctic cyan & deep slate-blue' },
  emerald:   { label: 'Emerald Matrix', dot: '#10B981', sub: 'Crisp neon mint-emerald & carbon' },
  amethyst:  { label: 'Royal Amethyst', dot: '#A855F7', sub: 'Luminous violet & warm orchid accents' },
  sakura:    { label: 'Sakura Rose',    dot: '#F43F5E', sub: 'Refined coral-rose & soft graphite' },
  sandstone: { label: 'Warm Sandstone', dot: '#D97706', sub: 'Editorial bronze-terracotta & cream/espresso' },
};
const VALID_NAVS = new Set(['project', 'models', 'settings']);
const SEARCH_ID = 'worker-search';

const PRIORITY_META = [
  ['BURN', 'Priority', "Use this provider's quota first"],
  ['NORMAL', 'Auto', 'Use automatically in balanced rotation'],
  ['SAVE', 'Save', "Locked — never spend this provider's quota"],
];

const PIPELINE_STAGES = [
  ['build', 'Fast build & self-loop'],
  ['council', 'Review Council'],
  ['sol_loop', 'Final sign-off review'],
  ['verify', 'Build & visual verification'],
  ['ship', 'Package & next wave'],
];

const MODEL_CATALOG = [
  {
    vendor: 'claude',
    vendorTitle: 'Anthropic / Claude',
    dot: 'var(--dot-claude)',
    models: [
      { builtinId: 'claude', name: 'Claude Opus 5.5', modelId: 'claude-opus-5-5', cliDriver: 'claude', quotaPool: 'claude', effort: 'xhigh' },
      { name: 'Claude Sonnet 5.5', modelId: 'claude-sonnet-5-5', cliDriver: 'claude', quotaPool: 'claude', effort: 'high' },
    ],
  },
  {
    vendor: 'codex',
    vendorTitle: 'OpenAI / Codex',
    dot: 'var(--dot-codex)',
    models: [
      { builtinId: 'codex', name: 'GPT-6.2-Astra', modelId: 'gpt-6.2-astra', cliDriver: 'codex', quotaPool: 'codex', effort: 'high' },
      { builtinId: 'codex_sol', name: 'GPT-6.2-Sol', modelId: 'gpt-6.2-sol', cliDriver: 'codex', quotaPool: 'codex', effort: 'medium' },
      { name: 'GPT-6.1-Terra', modelId: 'gpt-6.1-terra', cliDriver: 'codex', quotaPool: 'codex', effort: 'high' },
    ],
  },
  {
    vendor: 'gemini',
    vendorTitle: 'Google / Gemini',
    dot: 'var(--dot-gemini)',
    models: [
      { builtinId: 'gemini', name: 'Gemini 4 Neon', modelId: 'gemini-4-neon', cliDriver: 'gemini', quotaPool: 'switch-only', effort: 'xhigh' },
      { builtinId: 'gemini_carbon', name: 'Gemini 4 Carbon', modelId: 'gemini-4-carbon', cliDriver: 'gemini', quotaPool: 'switch-only', effort: 'high' },
      { name: 'Gemini 4 Hydrogen', modelId: 'gemini-4-hydrogen', cliDriver: 'gemini', quotaPool: 'switch-only', effort: 'medium' },
    ],
  },
];

const LOCAL_CONNECT_PRESETS = [
  { id: 'ollama', name: 'Ollama', portHint: ':11434', endpoint: 'http://127.0.0.1:11434/v1', isLocal: true },
  { id: 'lmstudio', name: 'LM Studio', portHint: ':1234', endpoint: 'http://127.0.0.1:1234/v1', isLocal: true },
  { id: 'llamacpp', name: 'llama.cpp', portHint: ':8080', endpoint: 'http://127.0.0.1:8080/v1', isLocal: true },
  { id: 'vllm', name: 'vLLM', portHint: ':8000', endpoint: 'http://127.0.0.1:8000/v1', isLocal: true },
  { id: 'cli', name: 'CLI / Other', portHint: 'Custom ID', endpoint: '', isLocal: false },
];

// --- UI State ---
let payload = null;
let activeNav = 'project'; // 'project' (active workspace) | 'models' | 'settings'
let projectSubTab = 'overview'; // 'overview' | 'board' | 'members' | 'graph'
let workerFilter = 'all'; // 'all' | 'active' | 'escalated' | 'verified' | 'issues'
let runFilter = 'all'; // 'all' | String(roundNumber)
let workerSearch = '';
let boardFilter = 'all'; // 'all' | 'queen' | 'reviews' | 'escalations' | 'workers'
let boardSearch = '';
let membersSearch = '';
let membersFilter = 'all'; // 'all' | 'working' | 'escalated' | 'issues'
let overviewShowAll = false;
let railCollapsed = readSavedRailCollapsed();
let paletteTheme = readSavedPaletteTheme();
let seasonalMode = readSavedSeasonalMode();
let scrimCrittersEnabled = readSavedBool(CRITTERS_STORAGE_KEY, true);
let floatingQueenEnabled = readSavedBool(FLOATING_QUEEN_KEY, false); // Default OFF per user feedback; Holo Hover Card stays active!
let graphMode = 'hive'; // 'hive' (default PixiJS WebGL2 Honeycomb Hive Graph) | 'pipeline' (4-stage Quality Gate)
let graphModeChosen = false;
let graphReplayRatio = 1; // 1 = live, 0..0.99 = scrubbed replay
let graphReplayPlaying = false;
let graphReplaySpeed = 1;

// --- Unified v1.1 State (Gen 1 + Gen 2 uiPrefs, rolesConfig, Gen 1 header helpers) ---
let uiPrefs = readSavedUiPrefs();
let rolesConfig = normalizeRolesConfig(null);
let projMenuOpen = false;
let manualPath = null; // { message, value } when OS folder picker unavailable
let hiveEnabled = false;
let hiveBusy = false;
let pingBusy = false;
let cliProbeAt = 0;
let g1DragPid = null;

function readSavedUiPrefs() {
  try {
    const raw = window.localStorage?.getItem(UI_PREFS_STORAGE_KEY);
    if (raw) return normalizeUiPrefs(JSON.parse(raw));
  } catch { /* ignore */ }
  return normalizeUiPrefs({
    palette: paletteTheme,
    seasonalMode,
    scrimCritters: scrimCrittersEnabled,
    floatingQueenOrb: floatingQueenEnabled,
  });
}

function saveUiPrefsLocal(prefs) {
  try {
    window.localStorage?.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

function applyUiPrefsToDom() {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  if (uiPrefs.density && uiPrefs.density !== 'balanced') el.dataset.density = uiPrefs.density;
  else delete el.dataset.density;
  if (uiPrefs.typography && uiPrefs.typography !== 'sans') el.dataset.typo = uiPrefs.typography;
  else delete el.dataset.typo;
  if (uiPrefs.radius && uiPrefs.radius !== 'medium') el.dataset.radius = uiPrefs.radius;
  else delete el.dataset.radius;
  el.classList.toggle('hm-no-bee-anim', uiPrefs.animatedBees === false);
}

function syncFromPayload(sc) {
  if (!sc) return;
  if (sc.uiPrefs && typeof sc.uiPrefs === 'object') {
    uiPrefs = normalizeUiPrefs({ ...uiPrefs, ...sc.uiPrefs });
    if (VALID_THEMES.has(uiPrefs.themeMode) && uiPrefs.themeMode !== themeMode) {
      themeMode = uiPrefs.themeMode;
      saveThemeMode(themeMode);
      applyEffectiveTheme();
    }
    if (VALID_PALETTES.has(uiPrefs.palette) && uiPrefs.palette !== paletteTheme) {
      paletteTheme = uiPrefs.palette;
      savePaletteTheme(paletteTheme);
      applyPaletteTheme();
    }
    if (VALID_SEASONS.has(uiPrefs.seasonalMode) && uiPrefs.seasonalMode !== seasonalMode) {
      seasonalMode = uiPrefs.seasonalMode;
      saveSeasonalMode(seasonalMode);
      scrimDiorama?.refreshPrefs();
    }
    if (typeof uiPrefs.scrimCritters === 'boolean' && uiPrefs.scrimCritters !== scrimCrittersEnabled) {
      scrimCrittersEnabled = uiPrefs.scrimCritters;
      saveSavedBool(CRITTERS_STORAGE_KEY, scrimCrittersEnabled, true);
      scrimDiorama?.refreshPrefs();
    }
    if (typeof uiPrefs.floatingQueenOrb === 'boolean' && uiPrefs.floatingQueenOrb !== floatingQueenEnabled) {
      floatingQueenEnabled = uiPrefs.floatingQueenOrb;
      saveSavedBool(FLOATING_QUEEN_KEY, floatingQueenEnabled, false);
      floatingQueen?.setEnabled(floatingQueenEnabled);
    }
    saveUiPrefsLocal(uiPrefs);
    applyUiPrefsToDom();
  }
  if (sc.rolesConfig && typeof sc.rolesConfig === 'object') {
    rolesConfig = normalizeRolesConfig(sc.rolesConfig);
    if (rolesConfig.orchestrationMode === 'swarm' && !graphModeChosen && uiPrefs.honeycombGraph !== false) graphMode = 'hive';
  }
  if (sc.cliProbe) {
    cliProbeAt = Date.now();
  }
  if (typeof sc.swarm?.hive?.enabled === 'boolean') {
    hiveEnabled = sc.swarm.hive.enabled;
  }
}

function getPingInfo() {
  const cp = payload?.cliProbe || {};
  const nextAt = Number(cp.nextAllowedAt) || (cp.cooldownLeftSec ? cliProbeAt + cp.cooldownLeftSec * 1000 : 0);
  const remMs = Math.max(0, nextAt - Date.now());
  if (pingBusy || cp.inFlight || cp.running) {
    return { disabled: true, label: '⚡ Pinging…', title: 'Running minimal Claude & Codex usage check…' };
  }
  if (remMs > 0) {
    const secs = Math.ceil(remMs / 1000);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return { disabled: true, label: `⚡ Ping (${m}:${String(s).padStart(2, '0')})`, title: `CLI usage ping on cooldown (${m}m ${s}s left)` };
  }
  return { disabled: false, label: '⚡ Ping CLIs', title: 'Probe Claude & Codex CLIs to refresh live usage bars (3-minute cooldown)' };
}

function patchUiPrefs(patch) {
  if (!patch || typeof patch !== 'object') return;
  const next = normalizeUiPrefs({ ...uiPrefs, ...patch });
  if (!('layoutProfile' in patch)) {
    const matchKeys = ['showLeftSidebar', 'usageDisplay', 'workerBoardStyle', 'protocolBarStyle', 'showShortcutBar', 'density', 'typography', 'radius'];
    const isGen1 = matchKeys.every((k) => next[k] === GEN1_PRESET[k]);
    const isGen2 = matchKeys.every((k) => next[k] === GEN2_DEFAULTS[k]);
    next.layoutProfile = isGen1 ? 'gen1' : (isGen2 ? 'gen2' : 'custom');
  }
  uiPrefs = next;
  if ('themeMode' in patch && VALID_THEMES.has(patch.themeMode)) {
    themeMode = patch.themeMode;
    saveThemeMode(themeMode);
    applyEffectiveTheme();
  }
  if ('palette' in patch && VALID_PALETTES.has(patch.palette)) {
    paletteTheme = patch.palette;
    savePaletteTheme(paletteTheme);
    applyPaletteTheme();
  }
  if ('seasonalMode' in patch && VALID_SEASONS.has(patch.seasonalMode)) {
    seasonalMode = patch.seasonalMode;
    saveSeasonalMode(seasonalMode);
    scrimDiorama?.refreshPrefs();
  }
  if ('scrimCritters' in patch) {
    scrimCrittersEnabled = Boolean(patch.scrimCritters);
    saveSavedBool(CRITTERS_STORAGE_KEY, scrimCrittersEnabled, true);
    scrimDiorama?.refreshPrefs();
  }
  if ('floatingQueenOrb' in patch) {
    floatingQueenEnabled = Boolean(patch.floatingQueenOrb);
    saveSavedBool(FLOATING_QUEEN_KEY, floatingQueenEnabled, false);
    floatingQueen?.setEnabled(floatingQueenEnabled);
  }
  if (uiPrefs.queenHoloCard === false) {
    floatingQueen?.closePopover();
  }
  if (uiPrefs.scrimDiorama === false) {
    scrimDiorama?.stop();
  }
  if (uiPrefs.honeycombGraph === false) {
    pixiHiveGraph?.stop();
    graphMode = 'pipeline';
  }
  saveUiPrefsLocal(uiPrefs);
  applyUiPrefsToDom();
  render();
  void runTool('app_set_ui_prefs', { patch: { ...patch, layoutProfile: uiPrefs.layoutProfile } });
}

function applyUiProfile(profile) {
  const target = profile === 'gen1' ? GEN1_PRESET : GEN2_DEFAULTS;
  uiPrefs = normalizeUiPrefs({
    ...uiPrefs,
    ...target,
    // Keep user's current theme/palette choice unless applying fresh profile defaults cleanly
    palette: uiPrefs.palette || target.palette,
  });
  if (VALID_THEMES.has(target.themeMode)) {
    themeMode = target.themeMode;
    saveThemeMode(themeMode);
    applyEffectiveTheme();
  }
  saveUiPrefsLocal(uiPrefs);
  applyUiPrefsToDom();
  render();
  void runTool('app_apply_ui_profile', { profile: profile === 'gen1' ? 'gen1' : 'gen2' }).then((res) => {
    if (res.ok && res.structured) syncFromPayload(res.structured);
    render();
  });
}

function patchRolesConfig(dotPath, value) {
  const parts = String(dotPath || '').split('.');
  const [sec, key, provider] = parts;
  if (!sec || !key || parts.length > 3 || (provider && key !== 'providerEfforts')) return;
  const change = { [key]: provider ? { [provider]: value } : value };
  saveProjectGuardrails({ [sec]: change });
}

function saveProjectGuardrails(patch, resetSwarmRoles = false) {
  if (!projectSettingsId || busy) return;
  const projectId = projectSettingsId;
  settingsStatus = 'Saving…';
  void runTool('app_set_roles_config', { projectId, patch, resetSwarmRoles }).then((res) => {
    if (projectSettingsId !== projectId) return;
    settingsStatus = res.ok ? 'Saved' : (res.error || 'Could not update setting.');
    render();
  });
}

applyUiPrefsToDom();

function readSavedBool(key, defaultVal = true) {
  try {
    const v = window.localStorage?.getItem(key);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch { /* ignore */ }
  return defaultVal;
}

function saveSavedBool(key, val, defaultVal = true) {
  try {
    if (Boolean(val) === Boolean(defaultVal)) window.localStorage?.removeItem(key);
    else window.localStorage?.setItem(key, val ? '1' : '0');
  } catch { /* ignore */ }
}

function readSavedRailCollapsed() {
  try {
    return window.localStorage?.getItem(RAIL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveRailCollapsed(collapsed) {
  try {
    if (collapsed) window.localStorage?.setItem(RAIL_STORAGE_KEY, '1');
    else window.localStorage?.removeItem(RAIL_STORAGE_KEY);
  } catch { /* ignore storage restriction */ }
}

function readSavedPaletteTheme() {
  try {
    const saved = window.localStorage?.getItem(PALETTE_STORAGE_KEY);
    if (VALID_PALETTES.has(saved)) return saved;
  } catch { /* ignore */ }
  return 'sandstone';
}

function savePaletteTheme(p) {
  try {
    window.localStorage?.setItem(PALETTE_STORAGE_KEY, p);
  } catch { /* ignore */ }
}

function applyPaletteTheme() {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.palette = paletteTheme;
}
applyPaletteTheme();

function readSavedSeasonalMode() {
  try {
    const saved = window.localStorage?.getItem(SEASONAL_STORAGE_KEY);
    if (VALID_SEASONS.has(saved)) return saved;
  } catch { /* ignore storage restriction */ }
  return 'auto';
}

function saveSeasonalMode(mode) {
  try {
    if (mode === 'auto') window.localStorage?.removeItem(SEASONAL_STORAGE_KEY);
    else window.localStorage?.setItem(SEASONAL_STORAGE_KEY, mode);
  } catch { /* ignore storage restriction */ }
}

// System-Clock Synced Seasonal & Holiday Calendar (ZERO network calls)
const SEASON_META = {
  winter:    { label: 'Winter Snow',            dot: '#7EA8D8', sub: 'Drifting snowflakes & frost crystals' },
  christmas: { label: 'Christmas',              dot: '#F5B942', sub: 'Snowflakes + warm-gold & emerald holiday glints' },
  spring:    { label: 'Spring / Easter',        dot: '#F472B6', sub: 'Drifting sakura petals & pastel shimmer' },
  summer:    { label: 'Summer Fireflies',       dot: '#F5B942', sub: 'Rising honey-gold firefly & sun-mote sparks' },
  halloween: { label: 'Halloween',              dot: '#FB923C', sub: 'Drifting violet & ember-orange twilight wisps' },
  autumn:    { label: 'Autumn / Thanksgiving',  dot: '#EA580C', sub: 'Tumbling amber, burnt-sienna & gold micro-leaves' },
  off:       { label: 'Off',                    dot: 'var(--muted)', sub: 'Header & brand crown ambience disabled' },
};

function detectClockSeason(now = new Date()) {
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if ((m === 12 && d >= 12) || (m === 1 && d <= 3)) return 'christmas';
  if ((m === 12 && d <= 11) || (m === 1 && d >= 4) || m === 2) return 'winter';
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if ((m === 10 && d >= 15) || (m === 11 && d === 1)) return 'halloween';
  return 'autumn';
}

function resolveEffectiveSeason() {
  if (seasonalMode === 'off') return 'off';
  if (seasonalMode === 'auto') return detectClockSeason(new Date());
  return SEASON_META[seasonalMode] ? seasonalMode : detectClockSeason(new Date());
}

let scrimDiorama = null;
let floatingQueen = null;
let pixiHiveGraph = null;

// Normal working views stay 100% crisp & 0% idle CPU — seasonal physics + PixiJS 3D waves live exclusively
// inside the dimmed Worker & Review Inspector scrim diorama (active ONLY while the Inspector Drawer is open!).
if (typeof document !== 'undefined') {
  const syncDocVisibility = () => {
    const hidden = Boolean(document.hidden);
    document.documentElement.classList.toggle('hm-page-hidden', hidden);
    if (hidden) {
      scrimDiorama?.pause();
      pixiHiveGraph?.pause();
    } else {
      scrimDiorama?.resume();
      pixiHiveGraph?.resume();
    }
    floatingQueen?.onVisibilityChange();
  };
  document.addEventListener('visibilitychange', syncDocVisibility);
  syncDocVisibility();
}

// Verification proof image lazy cache & Lightbox
const proofImageCache = new Map(); // path -> { status: 'loading' | 'ok' | 'error', dataUrl?: string, name?: string }
let lightboxProof = null; // { path, name, dataUrl } | null

// Add Model & Available Models Catalog state
let showAvailableModels = true;
let addModelPanelOpen = false;
let customPreset = 'ollama'; // 'ollama' | 'lmstudio' | 'llamacpp' | 'vllm' | 'cli'
let customModelName = '';
let customModelId = '';
let customModelVendor = 'local';
let customModelCli = 'local';
let customModelPool = 'switch-only';
let customModelEffort = 'high';
let customModelEndpoint = 'http://127.0.0.1:11434/v1';
let localProbeState = null; // null | { scanning?, reachable?, message, models?, presetLabel? }
let modelsActionStatus = '';
let discoveredModels = null; // null | array from app_discover_models
let pendingResetConfirm = null; // { providerId, providerName } | null
let openDropdownId = null; // Bespoke floating popover dropdown ID
let openDropdownAnchorKey = ''; // Disambiguates multiple triggers for the same popover (e.g. Pipeline Step 3 vs High Council card)
let iterationDraft = { provider: '', note: '' };
let iterationFeedback = null;
let dropdownRegistry = new Map(); // id -> { options, onSelectAction, extraData, multi, menuTitle, menuFooter }
let queuedCouncilIds = null; // Coalesces rapid multi-select checkbox clicks while a save is in flight

// Popovers & Slide-Over Drawers
let queenMenuOpen = false;
let queenActionStatus = '';

let issuesDrawerOpen = false;
let issuesDrawerTab = 'issues'; // 'issues' | 'review'
let openedInspectorFromIssues = false;

let selectedBeeId = null;
let selectedBeeLog = null;
let expandedInspectorStages = new Set();
let logRequest = 0;
let logStatus = '';
let logPathStatus = '';
let lastInspectTrigger = null;
let inspectorClosing = false;
let inspectorCloseTimer = null;
let inspectorJustOpenedId = null;
let shimmerRowId = null;
let shimmerRowTimer = null;
let viewJustSwitched = false;

// Settings drafts (synced cleanly per project)
let projectSettingsId = null;
let projectSettingsTrigger = null;
let benchmarksStatus = '';
let benchmarksProjectId = null;
let benchmarksDraft = '';
let settingsStatus = '';
let dispatchDraft = { prompt: '', model: 'auto', effort: 'med' };
let dispatchStatus = '';
let settingsOrderStatus = '';
let settingsDrag = null;

let endNowArmed = false;
let endNowArmTimer = null;

let busy = false;
let inFlightPoll = false;
let mutationVersion = 0;

// --- System-Default Light & Dark Theme Engine ---
let themeMode = readSavedThemeMode(); // 'system' (default) | 'light' | 'dark'
let hostTheme = null;
const osDarkQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
const reducedMotionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

if (reducedMotionQuery) {
  const onMotionChange = () => {
    if (reducedMotionQuery.matches) scrimDiorama?.stop();
    floatingQueen?.onVisibilityChange();
  };
  if (typeof reducedMotionQuery.addEventListener === 'function') reducedMotionQuery.addEventListener('change', onMotionChange);
  else if (typeof reducedMotionQuery.addListener === 'function') reducedMotionQuery.addListener(onMotionChange);
}

function readSavedThemeMode() {
  try {
    const saved = window.localStorage?.getItem(THEME_STORAGE_KEY);
    if (VALID_THEMES.has(saved)) return saved;
  } catch { /* sandboxed opaque origin */ }
  return 'system';
}

function saveThemeMode(mode) {
  try {
    if (mode === 'system') window.localStorage?.removeItem(THEME_STORAGE_KEY);
    else window.localStorage?.setItem(THEME_STORAGE_KEY, mode);
  } catch { /* ignore storage restriction */ }
}

function resolveEffectiveTheme() {
  if (themeMode === 'light' || themeMode === 'dark') return themeMode;
  if (hostTheme === 'light' || hostTheme === 'dark') return hostTheme;
  return osDarkQuery?.matches ? 'dark' : 'light';
}

function applyEffectiveTheme() {
  const effective = resolveEffectiveTheme();
  try { applyDocumentTheme(effective); } catch { /* fallback */ }
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
}

if (osDarkQuery) {
  const onOsChange = () => {
    if (themeMode === 'system') applyEffectiveTheme();
  };
  if (typeof osDarkQuery.addEventListener === 'function') osDarkQuery.addEventListener('change', onOsChange);
  else if (typeof osDarkQuery.addListener === 'function') osDarkQuery.addListener(onOsChange);
}

applyEffectiveTheme();

// --- Inline Crisp Icons (15x15 outline, Linear/Vercel style) ---
const ICONS = {
  home: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.8 8 2.2l5.5 4.6v6.2a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V6.8Z"/><path d="M6.2 14V9.5h3.6V14"/></svg>',
  models: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5L8 1.8Z"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/></svg>',
  settings: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.3"/><path d="M12.9 9.7a1.1 1.1 0 0 0 .2 1.2l.1.1a1.3 1.3 0 1 1-1.9 1.9l-.1-.1a1.1 1.1 0 0 0-1.2-.2 1.1 1.1 0 0 0-.7 1v.2a1.3 1.3 0 0 1-2.6 0v-.1a1.1 1.1 0 0 0-.7-1 1.1 1.1 0 0 0-1.2.2l-.1.1a1.3 1.3 0 1 1-1.9-1.9l.1-.1a1.1 1.1 0 0 0 .2-1.2 1.1 1.1 0 0 0-1-.7H2.1a1.3 1.3 0 0 1 0-2.6h.1a1.1 1.1 0 0 0 1-.7 1.1 1.1 0 0 0-.2-1.2l-.1-.1a1.3 1.3 0 1 1 1.9-1.9l.1.1a1.1 1.1 0 0 0 1.2.2h.1a1.1 1.1 0 0 0 .6-1V2.1a1.3 1.3 0 0 1 2.6 0v.1a1.1 1.1 0 0 0 .6 1 1.1 1.1 0 0 0 1.2-.2l.1-.1a1.3 1.3 0 1 1 1.9 1.9l-.1.1a1.1 1.1 0 0 0-.2 1.2v.1a1.1 1.1 0 0 0 1 .6h.2a1.3 1.3 0 0 1 0 2.6h-.1a1.1 1.1 0 0 0-1 .7Z"/></svg>',
  folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.2A1.4 1.4 0 0 1 3.4 2.8h3l1.3 1.5h4.9A1.4 1.4 0 0 1 14 5.7v6.1a1.4 1.4 0 0 1-1.4 1.4H3.4A1.4 1.4 0 0 1 2 11.8V4.2Z"/></svg>',
  plus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>',
  monitor: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.6" width="12" height="8.4" rx="1.4"/><path d="M5.5 13.4h5M8 11v2.4"/></svg>',
  sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.4M8 12.8v1.4M3.6 3.6l1 1M11.4 11.4l1 1M1.8 8h1.4M12.8 8h1.4M3.6 12.4l1-1M11.4 4.6l1-1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 9.7A5.3 5.3 0 0 1 6.3 3a5.5 5.5 0 1 0 6.7 6.7Z"/></svg>',
  rocket: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.6 6.4 6.4 9.6"/><path d="M13.5 2.5c-2.6.2-5 1.3-6.8 3.1L4.6 7.7l3.7 3.7 2.1-2.1c1.8-1.8 2.9-4.2 3.1-6.8Z"/><path d="M5.5 8.5 3 9l-.6 2.5 2.1-1.1M7.5 10.5 7 13l-2.5.6 1.1-2.1"/></svg>',
  refresh: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.3-3.4"/><path d="M13.2 2.8v2.6h-2.6"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.5"/><path d="m10.7 10.7 2.8 2.8"/></svg>',
  close: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.3 3 3 6-6.3"/></svg>',
  shield: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 13 3.8v3.9c0 3.2-2.1 5.4-5 6.5-2.9-1.1-5-3.3-5-6.5V3.8L8 1.8Z"/></svg>',
  lock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.6" rx="1.5"/><path d="M5.4 7.2V5.1a2.6 2.6 0 1 1 5.2 0v2.1"/></svg>',
  panelRight: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1.6"/><path d="M10.4 2.6v10.8"/></svg>',
  chevronDown: '<svg class="hm-dd-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.2 6.2 3.8 3.8 3.8-3.8"/></svg>',
};

// --- Bespoke Jewel-Like Animated SVG Honeybee Icons (Iridescent Glass Wings, Smart Active Flutter & Calm Rest!) ---
let beeSvgUid = 0;

const BEE_PALETTES = {
  // Brand & Builder/Iterator (Sol): warm honey-amber & pearl-aqua iridescent glass wings
  brand: {
    wingHi: '#FFFDF7',
    wingMid: '#FDE68A',
    wingEdge: '#6EE7D8',
    wingStroke: '#E5B454',
    lowerWing: '#F5B942',
    crown: false,
  },
  builder: {
    wingHi: '#FFFBEB',
    wingMid: '#FCD34D',
    wingEdge: '#F59E0B',
    wingStroke: '#D99116',
    lowerWing: '#EAB308',
    crown: false,
  },
  // Queen Bee (Neon): luminous golden-amber wings + royal crown glint
  queen: {
    wingHi: '#FFFDF2',
    wingMid: '#FCD34D',
    wingEdge: '#F59E0B',
    wingStroke: '#C6871E',
    lowerWing: '#DDA236',
    crown: true,
  },
  // Auto-Escalator (Astra): electric violet-gold iridescent wings
  escalator: {
    wingHi: '#FAF5FF',
    wingMid: '#C084FC',
    wingEdge: '#F5B942',
    wingStroke: '#A855F7',
    lowerWing: '#A855F7',
    crown: false,
  },
  // Verifier / Reviewer (Carbon / Opus): crisp sapphire-cyan iridescent glass wings
  reviewer: {
    wingHi: '#ECFEFF',
    wingMid: '#67E8F9',
    wingEdge: '#3B82F6',
    wingStroke: '#0EA5E9',
    lowerWing: '#38BDF8',
    crown: false,
  },
};

function beeRoleVariant(bee) {
  if (!bee) return 'builder';
  if (bee.isQueen) return 'queen';
  const idLow = String(bee.id || '').toLowerCase();
  const modelLow = String(bee.model || '').toLowerCase();
  const provLow = String(bee.provider || '').toLowerCase();
  if (bee.needsNeonReview || idLow.includes('verif') || idLow.includes('review') || provLow === 'gemini_carbon' || modelLow.includes('carbon') || modelLow.includes('opus')) {
    return 'reviewer';
  }
  if (bee.escalatedToAstra || idLow.includes('astra') || modelLow.includes('astra') || provLow === 'codex') {
    return 'escalator';
  }
  return 'builder';
}

function renderLivingBeeSvg({ size = 24, variant = 'brand', active = false, className = '' } = {}) {
  const pal = BEE_PALETTES[variant] || BEE_PALETTES.brand;
  const uid = `b${++beeSvgUid}`;
  const stateCls = active ? 'is-active' : 'is-idle';
  return `
    <svg class="hm-bee hm-bee-${variant} ${stateCls} ${className}" width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}-wl" x1="4" y1="7" x2="17" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="${pal.wingHi}" stop-opacity="0.96"/>
          <stop offset="56%" stop-color="${pal.wingMid}" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="${pal.wingEdge}" stop-opacity="0.52"/>
        </linearGradient>
        <linearGradient id="${uid}-wr" x1="32" y1="7" x2="19" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="${pal.wingHi}" stop-opacity="0.96"/>
          <stop offset="56%" stop-color="${pal.wingMid}" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="${pal.wingEdge}" stop-opacity="0.52"/>
        </linearGradient>
        <linearGradient id="${uid}-body" x1="18" y1="9" x2="18" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#FAD26A"/>
          <stop offset="52%" stop-color="#DDA236"/>
          <stop offset="100%" stop-color="#B07213"/>
        </linearGradient>
        <linearGradient id="${uid}-obs" x1="12" y1="15" x2="24" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#272A34"/>
          <stop offset="100%" stop-color="#111318"/>
        </linearGradient>
      </defs>
      <g class="hm-bee-float">
        <!-- Lower translucent hind wings -->
        <g class="hm-bee-wing-lb">
          <path d="M16.2 17.6 8.3 20.1c-1.1.3-1.6 1.5-.9 2.4l1.9 2.5c.7.9 1.9 1.2 2.9.6l4.4-2.5-.4-5.5Z" fill="${pal.lowerWing}" fill-opacity="0.44" stroke="${pal.wingStroke}" stroke-opacity="0.45" stroke-width="0.6"/>
        </g>
        <g class="hm-bee-wing-rb">
          <path d="M19.8 17.6 27.7 20.1c1.1.3 1.6 1.5.9 2.4l-1.9 2.5c-.7.9-1.9 1.2-2.9.6l-4.4-2.5.4-5.5Z" fill="${pal.lowerWing}" fill-opacity="0.44" stroke="${pal.wingStroke}" stroke-opacity="0.45" stroke-width="0.6"/>
        </g>

        <!-- Primary iridescent glass forewings -->
        <g class="hm-bee-wing-l">
          <path d="M16.5 14.3 5.9 7.8c-1.3-.8-2.9.3-2.4 1.8l2.5 7c.5 1.4 2 2.1 3.4 1.7l7.1-2v-2Z" fill="url(#${uid}-wl)" stroke="${pal.wingStroke}" stroke-opacity="0.7" stroke-width="0.75"/>
          <path d="M15.1 14.8 7.5 10.6" stroke="#FFFFFF" stroke-opacity="0.68" stroke-width="0.7" stroke-linecap="round"/>
        </g>
        <g class="hm-bee-wing-r">
          <path d="M19.5 14.3 30.1 7.8c1.3-.8 2.9.3 2.4 1.8l-2.5 7c-.5 1.4-2 2.1-3.4 1.7l-7.1-2v-2Z" fill="url(#${uid}-wr)" stroke="${pal.wingStroke}" stroke-opacity="0.7" stroke-width="0.75"/>
          <path d="M20.9 14.8 28.5 10.6" stroke="#FFFFFF" stroke-opacity="0.68" stroke-width="0.7" stroke-linecap="round"/>
        </g>

        <!-- Delicate antennae + optional Queen crown -->
        ${pal.crown ? `
          <path d="M13.5 11.4 15.1 6.3 18 9 20.9 6.3 22.5 11.4Z" fill="#FAD26A" stroke="#9A610C" stroke-width="0.95" stroke-linejoin="round"/>
          <path class="hm-bee-crown-glint" d="M18 3.2l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z" fill="#FFFDF2"/>
        ` : `
          <g class="hm-bee-ant">
            <path d="M15.8 10.1c-.9-1.7-1.9-3.1-3.2-4.1" stroke="#DDA236" stroke-width="1.35" stroke-linecap="round"/>
            <path d="M20.2 10.1c.9-1.7 1.9-3.1 3.2-4.1" stroke="#DDA236" stroke-width="1.35" stroke-linecap="round"/>
            <circle cx="12.4" cy="5.8" r="1.05" fill="#FDE68A"/>
            <circle cx="23.6" cy="5.8" r="1.05" fill="#FDE68A"/>
          </g>
        `}

        <!-- Sculpted obsidian head -->
        <ellipse cx="18" cy="12.2" rx="3.8" ry="2.9" fill="url(#${uid}-obs)"/>
        <ellipse cx="17" cy="11.4" rx="1.15" ry="0.65" fill="#FFFFFF" fill-opacity="0.22"/>

        <!-- Layered amber-gold & obsidian striped abdomen -->
        <path d="M18 14.2c3.2 0 5.4 2.1 5.4 5.8 0 4.6-2.3 9.2-5.4 10.8-3.1-1.6-5.4-6.2-5.4-10.8 0-3.7 2.2-5.8 5.4-5.8Z" fill="url(#${uid}-body)"/>
        <path d="M12.7 18.8h10.6c-.08.9-.24 1.8-.48 2.65H13.18c-.24-.85-.4-1.75-.48-2.65Z" fill="url(#${uid}-obs)"/>
        <path d="M13.65 23.6h8.7c-.35.95-.78 1.82-1.3 2.55h-6.1c-.52-.73-.95-1.6-1.3-2.55Z" fill="url(#${uid}-obs)"/>
        <path d="M16.1 28.4h3.8c-.55.9-1.2 1.65-1.9 2.2-.7-.55-1.35-1.3-1.9-2.2Z" fill="url(#${uid}-obs)"/>
        <!-- Subtle curved jewel specular highlight -->
        <ellipse cx="16.1" cy="20.4" rx="1.25" ry="4.4" fill="#FFFFFF" fill-opacity="0.24"/>
      </g>
    </svg>`;
}

function renderBrandBeeSvg(size = 24, active = false) {
  return renderArcadeBeeAvatar({ variant: 'brand', size, active });
}

function renderWorkerAvatar(bee, size = 36) {
  return renderArcadeBeeAvatar({
    hueHex: arcadeBeeHue(bee.id, bee.provider),
    isQueen: bee.isQueen,
    status: bee.status,
    size,
  });
}

// --- Render State Preservation (zero focus/scroll jitter on 3s polling) ---
function captureRenderState(root) {
  const selector = '[data-action], .hm-settings-grip, .hm-info-tip, #worker-search, #board-search, #members-search, #settings-benchmarks, #cm-name, #cm-id, #cm-endpoint, #iteration-note, #qd-prompt, select, input[type="range"], summary, [tabindex]';
  const controls = [...root.querySelectorAll(selector)];
  const controlKey = (el) => JSON.stringify([
    el.tagName,
    el.id,
    el.parentElement?.dataset?.detail || '',
    el.closest('#review-inspector, #issues-drawer')?.id || '',
    el.closest('[data-settings-section]')?.dataset.settingsSection || '',
    el.dataset.runnerTip ?? { ...el.dataset },
  ]);
  const active = document.activeElement;
  const snapshot = controls.includes(active) ? controlKey(active) : null;
  const textIds = new Set([SEARCH_ID, 'board-search', 'members-search', 'settings-benchmarks', 'cm-name', 'cm-id', 'cm-endpoint', 'iteration-note', 'qd-prompt']);
  const isTextInput = active && textIds.has(active.id);
  const belongsToSelection = (el) => !el.closest('#review-inspector') || el.closest('#review-inspector').dataset.worker === selectedBeeId;
  return {
    selector,
    controlKey,
    snapshot,
    occurrence: snapshot ? controls.filter((el) => controlKey(el) === snapshot).indexOf(active) : -1,
    selection: isTextInput ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null,
    open: [...root.querySelectorAll('details[open]')].filter(belongsToSelection).map((el) => el.dataset.detail),
    scroll: new Map([...root.querySelectorAll('[data-scroll]')].filter(belongsToSelection)
      .map((el) => [el.dataset.scroll, { top: el.scrollTop, left: el.scrollLeft }])),
  };
}

function restoreRenderState(root, state) {
  for (const detail of root.querySelectorAll('details[data-detail]')) {
    if (state.open.includes(detail.dataset.detail)) detail.open = true;
  }
  for (const el of root.querySelectorAll('[data-scroll]')) {
    const position = state.scroll.get(el.dataset.scroll);
    if (position) {
      el.scrollTop = position.top;
      el.scrollLeft = position.left;
    }
  }
  if (state.snapshot) {
    const active = [...root.querySelectorAll(state.selector)]
      .filter((el) => state.controlKey(el) === state.snapshot)[state.occurrence];
    active?.focus({ preventScroll: true });
    if (state.selection && typeof active?.setSelectionRange === 'function') {
      try { active.setSelectionRange(...state.selection); } catch { /* ignore */ }
    }
  }
}

// --- Formatting & Data Helpers ---
function fmtElapsed(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(rem).padStart(2, '0')}s`;
  return `${rem}s`;
}

function fmtCompactDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function fmtLocalTimestamp(iso) {
  if (!iso) return 'Unknown';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return String(iso);
  }
}

function buildWorkerTimeTooltip(bee) {
  const tz = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time'; }
    catch { return 'Local time'; }
  })();
  const startTxt = bee.startedAt ? fmtLocalTimestamp(bee.startedAt) : 'Not recorded';
  const endTxt = bee.endedAt
    ? fmtLocalTimestamp(bee.endedAt)
    : (bee.status === 'working' ? 'Still running' : (bee.updatedAt ? fmtLocalTimestamp(bee.updatedAt) : 'Not recorded'));
  const durTxt = fmtElapsed(bee.elapsedSec);
  return {
    title: `Run Schedule (${tz})`,
    body: `Started: ${startTxt} · ${bee.status === 'working' ? 'Status' : 'Finished'}: ${endTxt} · Elapsed: ${durTxt}`,
  };
}

function fmtClock(iso) {
  if (!iso) return '--:--:--';
  try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }); }
  catch { return '--:--:--'; }
}

function fmtShortClock(iso) {
  if (!iso) return 'Idle';
  try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  catch { return 'Idle'; }
}

function formatScoreNum(score) {
  if (score === null || score === undefined || score === '') return null;
  const n = Number(score);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function scoreLabel(score, fallback = '—') {
  const fmt = formatScoreNum(score);
  return fmt !== null ? `${fmt}/10` : fallback;
}

function scorePillClass(score, targetScore = 9) {
  const n = score === null || score === undefined || score === '' ? NaN : Number(score);
  if (!Number.isFinite(n)) return 'is-muted';
  if (n >= targetScore) return 'is-pass';
  if (n >= targetScore - 1.5) return 'is-warn';
  return 'is-fail';
}

function priorityDisplayLabel(mode) {
  if (mode === 'BURN' || mode === 'PRIMARY') return 'Priority';
  if (mode === 'SAVE') return 'Save';
  return 'Auto';
}

function shortCouncilModelName(prov, id = '') {
  const key = String(prov?.id || id || '').toLowerCase();
  if (key === 'gemini_carbon') return 'Carbon';
  if (key === 'gemini') return 'Neon';
  if (key === 'claude') return 'Opus';
  if (key === 'codex') return 'Astra';
  if (key === 'codex_sol') return 'Sol';
  if (key === 'fable') return 'Fable';
  if (key === 'gclaude') return 'G-Claude';
  return String(prov?.name || id || 'Model').replace(/^Claude\s+/i, '').replace(/^Gemini\s+4\s+/i, '').trim();
}

function formatCouncilSummary(councilIds, providers, maxNames = 3) {
  const ids = Array.isArray(councilIds) ? councilIds : [];
  const names = ids.map((id) => shortCouncilModelName((providers || []).find((p) => p.id === id), id));
  if (names.length <= maxNames) return names.join(' · ');
  return `${names.slice(0, maxNames).join(' · ')} +${names.length - maxNames}`;
}

// Bespoke Floating Glass Dropdown (replaces all native browser select controls)
function renderCustomDropdown({ id, label, dotColor = '', subTag = '', className = '', disabled = false, ariaLabel = '', options = [], onSelectAction, extraData = {} }) {
  dropdownRegistry.set(id, { options, onSelectAction, extraData, multi: false });
  const isOpen = !disabled && openDropdownId === id;
  return `
    <button type="button"
            class="hm-dd-trigger ${className} ${isOpen ? 'is-open' : ''}"
            data-action="toggle-dropdown"
            data-dd-id="${esc(id)}"
            aria-haspopup="listbox"
            aria-expanded="${isOpen}"
            aria-label="${esc(ariaLabel || label)}"
            ${disabled ? 'disabled' : ''}>
      <span class="hm-dd-trigger-left">
        ${dotColor ? `<span class="hm-dot" style="width:7px;height:7px;background:${dotColor}"></span>` : ''}
        <span class="hm-dd-label">${esc(label)}</span>
        ${subTag ? `<span class="hm-dd-subtag">${esc(subTag)}</span>` : ''}
      </span>
      ${ICONS.chevronDown}
    </button>`;
}

function renderActiveDropdownPortal() {
  if (!openDropdownId) return '';
  const cfg = dropdownRegistry.get(openDropdownId);
  if (!cfg) return '';
  if (cfg.iteration) return renderIterationPicker(cfg.iteration);
  if (cfg.provider) {
    const p = cfg.provider;
    return `
      <div id="hm-floating-dropdown" class="hm-dd-menu hm-model-actions-menu" role="group" aria-label="Actions for ${esc(p.name)}">
        <button type="button" class="hm-dd-option" data-action="refresh">${ICONS.refresh} Refresh quota</button>
        ${p.isCustom ? `
          <button type="button" class="hm-dd-option hm-model-remove" data-action="remove-provider" data-provider="${esc(p.id)}">${ICONS.close} Remove model</button>
        ` : `
          <button type="button" class="hm-dd-option" data-action="toggle-catalog-model"
                  data-existing-id="${esc(p.id)}" data-is-enabled="1" data-name="${esc(p.name)}">Hide from roster</button>
        `}
      </div>`;
  }
  if (cfg.multi) {
    const selectedCount = cfg.options.filter((o) => o.selected).length;
    return `
      <div id="hm-floating-dropdown" class="hm-dd-menu is-multi-menu" role="group" aria-label="${esc(cfg.menuTitle || 'Select models')}" data-dd-id="${esc(openDropdownId)}">
        <div class="hm-dd-multi-head">
          <div class="hm-dd-multi-head-left">
            <span class="hm-dd-multi-title">${esc(cfg.menuTitle || 'Select models')}</span>
            <span class="hm-mini-chip amber">${selectedCount} ${selectedCount === 1 ? 'model' : 'models'}</span>
          </div>
          <button type="button" class="hm-dd-multi-done" data-action="close-dropdown">Done</button>
        </div>
        <div class="hm-dd-multi-list" data-scroll="council-menu">
          ${cfg.options.map((opt) => {
            const isSoleSelected = Boolean(opt.selected) && selectedCount <= 1;
            const isDisabled = Boolean(opt.disabled) || isSoleSelected;
            return `
              <button type="button"
                      class="hm-dd-option is-multi ${opt.selected ? 'selected' : ''} ${opt.locked ? 'is-save-locked' : ''}"
                      role="checkbox"
                      aria-checked="${Boolean(opt.selected)}"
                      data-action="toggle-dropdown-multi-option"
                      data-dd-id="${esc(openDropdownId)}"
                      data-value="${esc(opt.value)}"
                      ${isSoleSelected ? 'title="Review Council requires at least 1 model"' : ''}
                      ${isDisabled ? 'disabled' : ''}>
                <span class="hm-dd-opt-left">
                  <span class="hm-dd-checkbox ${opt.selected ? 'is-checked' : ''}" aria-hidden="true">${opt.selected ? ICONS.check : ''}</span>
                  ${opt.dotColor ? `<span class="hm-dot" style="width:7px;height:7px;background:${opt.dotColor}"></span>` : ''}
                  <span class="hm-dd-opt-copy">
                    <span class="hm-dd-opt-name">
                      <span>${esc(opt.label)}</span>
                      ${opt.seatTag ? `<span class="hm-council-seat-lead">${esc(opt.seatTag)}</span>` : ''}
                    </span>
                    ${opt.sub ? `<span class="hm-dd-opt-sub">${esc(opt.sub)}</span>` : ''}
                  </span>
                </span>
                <span class="hm-dd-opt-right">
                  ${opt.locked ? `<span class="hm-lock-tag">${ICONS.lock}Save</span>` : (opt.badge ? `<span class="hm-mini-chip ${opt.badgeCls || ''}">${esc(opt.badge)}</span>` : '')}
                </span>
              </button>`;
          }).join('')}
        </div>
        ${cfg.menuFooter ? `<div class="hm-dd-multi-foot">${esc(cfg.menuFooter)}</div>` : ''}
      </div>`;
  }
  return `
    <div id="hm-floating-dropdown" class="hm-dd-menu" role="listbox" data-dd-id="${esc(openDropdownId)}">
      ${cfg.options.map((opt) => `
        <button type="button"
                class="hm-dd-option ${opt.selected ? 'selected' : ''}"
                role="option"
                aria-selected="${Boolean(opt.selected)}"
                data-action="select-dropdown-option"
                data-dd-id="${esc(openDropdownId)}"
                data-value="${esc(opt.value)}"
                ${opt.disabled ? 'disabled' : ''}>
          <span class="hm-dd-opt-left">
            ${opt.dotColor ? `<span class="hm-dot" style="width:7px;height:7px;background:${opt.dotColor}"></span>` : ''}
            <span class="hm-dd-opt-copy">
              <span class="hm-dd-opt-name">${esc(opt.label)}</span>
              ${opt.sub ? `<span class="hm-dd-opt-sub">${esc(opt.sub)}</span>` : ''}
            </span>
          </span>
          <span class="hm-dd-opt-right">
            ${opt.locked ? `<span class="hm-lock-tag">${ICONS.lock}Save</span>` : (opt.badge ? `<span class="hm-mini-chip ${opt.badgeCls || ''}">${esc(opt.badge)}</span>` : '')}
            ${opt.selected ? `<span class="hm-dd-check">${ICONS.check}</span>` : '<span style="width:14px;flex-shrink:0"></span>'}
          </span>
        </button>
      `).join('')}
    </div>`;
}

function findDropdownTrigger() {
  if (!openDropdownId) return;
  const triggerSelector = `:is([data-action="toggle-dropdown"], [data-action="iterate-bee"])[data-dd-id="${CSS.escape(openDropdownId)}"]`;
  const anchoredSelector = openDropdownAnchorKey
    ? `${triggerSelector}[data-dd-anchor="${CSS.escape(openDropdownAnchorKey)}"]`
    : '';
  return (anchoredSelector ? document.querySelector(anchoredSelector) : null)
    || document.querySelector(triggerSelector);
}

function positionFloatingDropdown() {
  const menu = document.getElementById('hm-floating-dropdown');
  const trigger = findDropdownTrigger();
  if (!menu || !trigger) return;

  const isMulti = menu.classList.contains('is-multi-menu');
  const isActions = menu.classList.contains('hm-model-actions-menu');
  const tRect = trigger.getBoundingClientRect();
  const minWidth = Math.max(isMulti ? 316 : (isActions ? 164 : 210), Math.round(tRect.width));
  menu.style.minWidth = `${Math.min(minWidth, Math.max(0, window.innerWidth - 20))}px`;
  const mRect = menu.getBoundingClientRect();
  const pad = 10;
  const gap = 6;

  let left = isMulti || isActions ? (tRect.right - mRect.width) : tRect.left;
  if (left + mRect.width > window.innerWidth - pad) {
    left = tRect.right - mRect.width;
  }
  left = Math.max(pad, Math.min(window.innerWidth - mRect.width - pad, left));

  let top = tRect.bottom + gap;
  if (top + mRect.height > window.innerHeight - pad) {
    const above = tRect.top - mRect.height - gap;
    if (above >= pad) top = above;
    else top = Math.max(pad, window.innerHeight - mRect.height - pad);
  }

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    if (openDropdownId) positionFloatingDropdown();
  });
  document.addEventListener('scroll', (e) => {
    if (!openDropdownId) return;
    if (e.target && e.target.closest && e.target.closest('.hm-dd-menu')) return;
    positionFloatingDropdown();
  }, true);
}

function modelDotColor(model, provider) {
  const p = String(provider || '').toLowerCase();
  const m = String(model || '').toLowerCase();
  if (p === 'codex' || p === 'codex_sol' || m.includes('gpt') || m.includes('astra') || m.includes('sol') || m.includes('codex') || /^o[134](?:-|\s|$)/.test(m)) {
    return 'var(--dot-codex)';
  }
  if (p === 'claude' || p === 'fable' || m.includes('claude') || m.includes('opus') || m.includes('sonnet') || m.includes('haiku') || m.includes('fable')) {
    if (p === 'gclaude' || m.includes('google claude')) return 'var(--dot-gemini)';
    return 'var(--dot-claude)';
  }
  if (p === 'gemini' || p === 'gemini_carbon' || m.includes('gemini') || m.includes('neon') || m.includes('carbon')) {
    return 'var(--dot-gemini)';
  }
  return 'var(--purple-text)';
}

function cleanModelName(model, provider) {
  return formatModelDisplayName(model, provider);
}

function formatEffortLabel(eff) {
  const v = String(eff || '').toLowerCase();
  if (!v) return '';
  if (v === 'xhigh') return 'XHigh';
  return v.charAt(0).toUpperCase() + v.slice(1);
}

function providerDynamicEffort(p) {
  if (!p) return '';
  const sr = rolesConfig?.swarmRoles || {};
  const pe = sr.providerEfforts || {};
  const drv = String(p.cliDriver || '').toLowerCase();
  const id = String(p.id || '').toLowerCase();
  if (drv === 'codex' || id === 'codex' || id === 'codex_sol') return pe.codex || sr.defaultWorkerEffort || p.effort || '';
  if (drv === 'claude' || id === 'claude' || id === 'claude_sonnet_5_5' || id === 'fable') return pe.claude || sr.defaultWorkerEffort || p.effort || '';
  if (drv === 'gemini' || id === 'gemini' || id === 'gemini_carbon' || id === 'gemini_hydrogen') return pe.gemini || sr.defaultWorkerEffort || p.effort || '';
  return p.effort || '';
}

function providerDynamicSpeed(p) {
  if (!p) return '';
  const drv = String(p.cliDriver || '').toLowerCase();
  const id = String(p.id || '').toLowerCase();
  if (drv !== 'codex' && id !== 'codex' && id !== 'codex_sol') return '';
  const tier = String(rolesConfig?.swarmRoles?.codexSpeedTier || 'default').toLowerCase();
  if (tier === 'priority') return 'Fast';
  if (tier === 'ultrafast') return 'Ultrafast';
  return 'Normal';
}

function dynamicModelLabel(p) {
  if (!p) return '';
  const raw = String(p.modelLabel || p.cliLabel || '').replace(/\s*\((?:Fast|High|XHigh|Medium|Low|Normal|Ultrafast)\)/gi, '').trim();
  const eff = formatEffortLabel(providerDynamicEffort(p));
  const spd = providerDynamicSpeed(p);
  const meta = [eff, spd].filter(Boolean).join(' · ');
  if (!meta) return raw;
  return raw ? `${raw} · ${meta}` : meta;
}

function providerEffortTag(p) {
  if (!p) return '';
  if (p.installed === false) return 'Offline';
  const eff = formatEffortLabel(providerDynamicEffort(p));
  const spd = providerDynamicSpeed(p);
  if (eff && spd) return `${eff} · ${spd}`;
  if (eff) return eff;
  if (p.id === 'gclaude') return 'Built-in';
  return '';
}

function workerRound(bee) {
  return Number(bee.id?.match(/^r(\d+)(?=$|[-_a-z])/i)?.[1]) ||
    Number(bee.title?.match(/^(?:round\s+|r)(\d+)\b/i)?.[1]) || null;
}

function neonGate(bee, targetScore = 9) {
  if (bee.status === 'stale') return ['waiting', 'Stale'];
  if (bee.status === 'lost') return ['neutral', 'Lost'];
  if (bee.status === 'cancelling') return ['waiting', 'Cancelling'];
  if (bee.status === 'kill_failed') return ['neutral', 'Stop failed'];
  if (bee.status === 'stopped') return ['neutral', 'Stopped'];
  if (bee.queenStatus === 'approved') {
    return ['approved', 'Approved'];
  }
  const vRaw = String(bee.neonVerdict || bee.verdict?.status || '').trim().toLowerCase();
  const explicitlyApproved = (vRaw === 'approve' || vRaw === 'approved') &&
    (bee.forceOverride === true || bee.verdict?.forceOverride === true || bee.neonScore >= targetScore);
  const isDenied = bee.queenStatus === 'denied' ||
    ['bounce', 'reject', 'rejected', 'deny', 'denied', 'rework'].includes(vRaw) ||
    /^NEON REJECTED\b/i.test(bee.summary || '') ||
    (!explicitlyApproved && Number.isFinite(bee.neonScore) && bee.neonScore < targetScore) ||
    bee.status === 'failed';
  if (isDenied) return ['rework', 'Denied'];

  const isApproved = explicitlyApproved ||
    (Number.isFinite(bee.neonScore) && bee.neonScore >= targetScore);
  if (isApproved) return ['approved', 'Approved'];

  if (bee.queenStatus === 'reviewing' || (bee.needsNeonReview && !bee.historicalShipped)) {
    return ['waiting', 'Reviewing'];
  }
  if (bee.queenStatus === 'unscored' || (bee.status === 'done' && !bee.archivedFailure)) {
    return ['neutral', 'Unscored'];
  }
  return ['neutral', 'Pending'];
}

function statusDisplay(bee, targetScore = 9) {
  if (bee.status === 'stale') return ['working', 'Stale'];
  if (bee.status === 'lost') return ['failed', 'Lost'];
  if (bee.status === 'cancelling') return ['queued', 'Cancelling'];
  if (bee.status === 'kill_failed') return ['failed', 'Stop failed'];
  if (bee.status === 'failed' && bee.archivedFailure) return ['neutral', 'Archived'];
  if (bee.status === 'working') return ['working', 'Working'];
  if (bee.status === 'failed') return ['failed', 'Failed'];
  if (bee.status === 'queued') return ['queued', 'Queued'];
  if (bee.status === 'stopped') return ['stopped', 'Stopped'];
  const [gate, label] = neonGate(bee, targetScore);
  if (gate === 'approved') return ['approved', 'Approved'];
  if (bee.archivedFailure) return ['neutral', 'Archived'];
  if (gate === 'waiting') return ['queued', 'Reviewing'];
  if (gate === 'rework') return ['failed', 'Denied'];
  return ['done', label === 'Unscored' ? 'Done' : label];
}

function findBeeById(id) {
  if (!payload?.swarm || !id) return null;
  const s = payload.swarm;
  if (s.queen?.bee?.id === id) return s.queen.bee;
  const localHit = [...s.working, ...s.failedQueued, ...s.finished].find((b) => b.id === id);
  if (localHit) return localHit;
  const g = s.global;
  if (g) {
    return [...(g.working || []), ...(g.failedQueued || []), ...(g.finished || [])].find((b) => b.id === id) || null;
  }
  return null;
}

function getWorkflow(usage) {
  const wf = usage?.workflow || {};
  const fallbackPrimary = wf.roles?.secondReviewer || 'gemini_carbon';
  const rawCouncil = Array.isArray(wf.roles?.councilReviewers) && wf.roles.councilReviewers.length > 0
    ? wf.roles.councilReviewers
    : [fallbackPrimary, 'claude', 'codex'];
  const councilReviewers = [...new Set(rawCouncil.filter((id) => typeof id === 'string' && id.trim()))];
  if (councilReviewers.length === 0) councilReviewers.push('gemini_carbon');
  return {
    maxSelfLoopTries: wf.maxSelfLoopTries ?? 5,
    maxEscalationTries: wf.maxEscalationTries ?? 3,
    queenFallback: ['orchestrate_only', 'take_over'].includes(wf.queenFallback) ? wf.queenFallback : 'orchestrate_only',
    maxQueenTries: wf.maxQueenTries ?? 2,
    targetQualityScore: wf.targetQualityScore ?? 9,
    scout: {
      model: typeof wf.scout?.model === 'string' && wf.scout.model ? wf.scout.model : 'off',
      verbatimCitations: wf.scout?.verbatimCitations !== false,
      summaryCache: wf.scout?.summaryCache !== false,
    },
    secondReviewPolicy: 'mandatory',
    stages: {
      fastBuilder: true,
      escalation: true,
      secondReviewer: true,
      finalReviewer: true,
      queenSignoff: true,
    },
    roles: {
      worker: wf.roles?.worker || 'codex_sol',
      escalation: wf.roles?.escalation || 'codex',
      secondReviewer: councilReviewers[0] || 'gemini_carbon',
      councilReviewers,
      finalReviewer: wf.roles?.finalReviewer || 'claude',
      queen: wf.roles?.queen || usage?.queen?.providerId || 'gemini',
    },
  };
}

function getModelRoleTags(usage, providerId) {
  const roles = usage.workflow?.roles || {};
  const council = Array.isArray(roles.councilReviewers) ? roles.councilReviewers : [roles.secondReviewer];
  const councilIndex = council.indexOf(providerId);
  return [
    (roles.queen || usage.queen?.providerId) === providerId && { label: 'Queen Bee', tone: 'amber' },
    roles.worker === providerId && { label: 'Iterator', tone: '' },
    roles.escalation === providerId && { label: 'Auto-Escalator', tone: '' },
    councilIndex >= 0 && { label: councilIndex === 0 ? 'Review Council Lead' : 'Review Council', tone: 'teal' },
  ].filter(Boolean);
}

function deriveHeaderMeta(swarm, nonQueenWorkers, pipe, loop, wf) {
  const rawTitle = String(swarm.header?.title || 'Active Workspace').trim();
  const titleRoundMatch = rawTitle.match(/^(?:round\s+|r)(\d+)\s*(?:[—–:\-]\s*)?(.*)$/i);
  const badgeRoundMatch = String(swarm.header?.badge || '').match(/\b(?:round\s+|r)(\d+)\b/i);
  const workerRounds = [...new Set(nonQueenWorkers.map((b) => workerRound(b)).filter(Boolean))].sort((a, b) => b - a);
  const maxWorkerRound = workerRounds[0] || 0;
  const parsedRound = Number(titleRoundMatch?.[1]) || maxWorkerRound || Number(badgeRoundMatch?.[1]) || 0;
  const hasRealRound = parsedRound > 0;
  const currentRound = parsedRound || pipe.round || 1;
  const heroTitle = (titleRoundMatch?.[2] && titleRoundMatch[2].trim()) ? titleRoundMatch[2].trim() : rawTitle;

  const proto = swarm.protocol === 'full_tilt' ? 'full_send' : (swarm.protocol || 'full_send');
  let roundStatus = 'Active';
  let statusClass = 'is-active';
  if (proto === 'end_now') {
    roundStatus = 'Stopped';
    statusClass = 'is-end';
  } else if (proto === 'wind_down') {
    roundStatus = 'Wind down';
    statusClass = 'is-wind';
  } else if (proto === 'normal') {
    roundStatus = swarm.counts.working > 0 ? 'Normal (1-by-1)' : 'Normal';
    statusClass = swarm.counts.working > 0 ? 'is-active' : '';
  } else if (swarm.counts.working === 0 && !/active|running/i.test(swarm.header?.badge || '')) {
    roundStatus = swarm.header?.badge || 'Standby';
    statusClass = '';
  }

  let activeStep = PIPELINE_STAGES.find(([id]) => id === pipe.stage)?.[1] || pipe.stage || 'Fast build & self-loop';
  if (pipe.stage === 'build') {
    if (loop.escalatedToAstra && ['running', 'escalated_astra'].includes(loop.status)) activeStep = 'Escalation pass';
    if (['awaiting_neon', 'rework'].includes(loop.status)) activeStep = 'Final sign-off review';
  }
  const maxTries = wf.maxSelfLoopTries || loop.maxRounds || 5;
  const stageSub = hasRealRound
    ? (loop.round > 0
      ? `${activeStep} · Try ${Math.min(loop.round, maxTries)}/${maxTries} · Target ≥${wf.targetQualityScore}/10`
      : `${activeStep} · Target ≥${wf.targetQualityScore}/10`)
    : `Active workspace · ${nonQueenWorkers.length} workers · Target ≥${wf.targetQualityScore}/10`;

  return { currentRound, hasRealRound, workerRounds, heroTitle, proto, roundStatus, statusClass, activeStep, stageSub };
}

function cleanSummaryText(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/\*\*/g, '')
    .replace(/^NEON APPROVED\s*\(([^)]+)\):\s*NEON XHIGH APPROVE\s*\([^)]+\):\s*/i, 'Approved ($1): ')
    .replace(/^NEON APPROVED\s*\(([^)]+)\):\s*/i, 'Approved ($1): ')
    .replace(/^NEON REJECTED\s*\(([^)]+)\):\s*/i, 'Rejected ($1): ');
}

function isIssueWorker(bee) {
  return !bee.archivedFailure && ['failed', 'stopped', 'lost', 'kill_failed', 'cancelling'].includes(bee.status);
}

function matchesWorker(bee, activeFilter, targetScore) {
  let filterOk = true;
  if (activeFilter === 'active') {
    filterOk = ['working', 'queued', 'stale', 'cancelling'].includes(bee.status);
  } else if (activeFilter === 'escalated') {
    filterOk = Boolean(bee.escalatedToAstra);
  } else if (activeFilter === 'verified') {
    filterOk = neonGate(bee, targetScore)[0] === 'approved';
  } else if (activeFilter === 'issues') {
    filterOk = isIssueWorker(bee, targetScore);
  }
  if (!filterOk) return false;

  if (runFilter !== 'all') {
    const targetRun = Number(runFilter);
    if (Number.isFinite(targetRun) && workerRound(bee) !== targetRun) return false;
  }

  const q = workerSearch.trim().toLowerCase();
  if (!q) return true;
  const hay = [bee.id, bee.title, bee.runner, bee.model, bee.provider, bee.summary, bee.latestActivity].join(' ').toLowerCase();
  return q.split(/\s+/).every((term) => hay.includes(term));
}

function collectIssueWorkers(nonQueenWorkers, targetScore) {
  return nonQueenWorkers.filter((b) => isIssueWorker(b, targetScore));
}

function getBrandStatus(swarm) {
  const proto = swarm.protocol === 'full_tilt' ? 'full_send' : (swarm.protocol || 'full_send');
  const gCounts = swarm.global?.counts || swarm.counts || {};
  const working = gCounts.working || 0;
  const failed = gCounts.failed || 0;
  if (proto === 'end_now') {
    return {
      cls: 'is-halted',
      label: 'Halted',
      tipTitle: 'HiveMind · Halted',
      tipBody: 'End Now protocol is active — all worker processes are halted.',
    };
  }
  if (proto === 'wind_down') {
    return {
      cls: 'is-wind',
      label: 'Winding Down',
      tipTitle: 'HiveMind · Winding Down',
      tipBody: 'Wind Down active — letting current workers finish while spawning zero new work.',
    };
  }
  if (working > 0) {
    return {
      cls: 'is-active',
      label: 'Active',
      tipTitle: 'HiveMind · Active',
      tipBody: `${working} ${working === 1 ? 'worker is' : 'workers are'} actively building or verifying right now.`,
    };
  }
  if (gCounts.queued > 0) {
    return {
      cls: 'is-wind',
      label: 'Queued',
      tipTitle: 'HiveMind · Queued',
      tipBody: `${gCounts.queued} queued ${gCounts.queued === 1 ? 'worker' : 'workers'}.`,
    };
  }
  if (failed > 0) {
    return {
      cls: 'is-halted',
      label: 'Needs Attention',
      tipTitle: 'HiveMind · Needs Attention',
      tipBody: `${failed} failed ${failed === 1 ? 'worker needs' : 'workers need'} attention.`,
    };
  }
  return {
    cls: 'is-idle',
    label: 'Idle',
    tipTitle: 'HiveMind · Idle',
    tipBody: 'Standby — 0 active workers running right now.',
  };
}

// --- Sidebar (v3.5 Clean Hierarchy: Brand -> PROJECTS -> Bottom Pinned Models & quota + Settings) ---
function renderSidebar(swarm) {
  const projects = Array.isArray(swarm.projects) ? swarm.projects : [];
  const brandSt = getBrandStatus(swarm);
  const gCounts = swarm.global?.counts || swarm.counts || {};
  const isHiveBuzzing = (gCounts.working || 0) > 0 && swarm.protocol !== 'end_now';

  return `
    <aside class="hm-sidebar" aria-label="Primary navigation">
      <div class="hm-sidebar-top">
        <div class="hm-brand-bar">
          <div style="display:inline-flex;align-items:center;gap:6px;min-width:0;position:relative;z-index:1">
            <button class="hm-brand-link" data-action="nav" data-nav="project-overview" title="Return to active workspace Overview">
              ${renderBrandBeeSvg(25, isHiveBuzzing)}
              <span>HiveMind</span>
            </button>
            <button type="button" class="hm-brand-status-dot hm-status-tip-trigger"
                    data-tip-title="${esc(brandSt.tipTitle)}" data-tip-body="${esc(brandSt.tipBody)}"
                    title="${esc(`${brandSt.tipTitle} — ${brandSt.tipBody}`)}"
                    aria-label="${esc(brandSt.tipTitle)}">
              <span class="hm-live-dot ${brandSt.cls}"></span>
            </button>
          </div>
        </div>

        <!-- Auto-Tracked Antigravity Workspaces (Directly below Brand — strictly ONE active item across sidebar!) -->
        <section class="hm-projects-section" aria-label="Tracked Antigravity projects">
          <div class="hm-projects-heading">
            <span>Projects</span>
          </div>
          <div class="hm-proj-list" data-scroll="sidebar-projects" role="list">
            ${projects.length > 0 ? projects.map((p) => {
              const isSelected = activeNav === 'project' && p.id === swarm.activeProjectId;
              const isBuzzing = (p.activeWorkers || 0) > 0;
              const status = getProjectStatus(p, swarm.protocol);
              const showFolder = p.folder && p.folder.toLowerCase() !== String(p.name || '').toLowerCase() && (isSelected || projects.length === 1);
              const tip = [p.name, p.path || p.folder, `${p.totalWorkers ?? 0} workers`, p.failedWorkers > 0 ? `${p.failedWorkers} failed` : ''].filter(Boolean).join(' · ');
              return `
                <div class="hm-proj-item" role="listitem">
                <button class="hm-proj-row ${isSelected ? 'active' : ''}"
                        data-action="switch-project" data-project-id="${esc(p.id)}"
                        aria-current="${isSelected ? 'page' : 'false'}"
                        title="${esc(tip)}" ${busy ? 'disabled' : ''}>
                  <span class="hm-proj-meta">
                    <span class="hm-proj-name">${esc(p.name)}</span>
                    ${showFolder ? `<span class="hm-proj-sub">${esc(p.folder)}</span>` : ''}
                  </span>
                  ${isBuzzing ? `<span class="hm-proj-count is-active">${p.activeWorkers}</span>` : ''}
                </button>
                ${renderProjectSettingsButton(p, status)}
                </div>`;
            }).join('') : `
              <div class="hm-proj-empty">Workspaces where you call HiveMind appear here automatically.</div>
            `}
          </div>
        </section>

        <!-- Compact narrow-pane utility strip (visible only below 860px) -->
        <nav class="hm-nav hm-nav-narrow-bar" aria-label="Utility views">
          <button class="hm-nav-item ${activeNav === 'models' ? 'active' : ''}" data-action="nav" data-nav="models" aria-current="${activeNav === 'models' ? 'page' : 'false'}">
            ${ICONS.models}
            <span class="hm-nav-label">Models &amp; quota</span>
          </button>
          <button class="hm-nav-item ${activeNav === 'settings' ? 'active' : ''}" data-action="nav" data-nav="settings" aria-current="${activeNav === 'settings' ? 'page' : 'false'}">
            ${ICONS.settings}
            <span class="hm-nav-label">Settings</span>
          </button>
        </nav>
      </div>

      <!-- Pinned Bottom-Left Utility Stack: Models & quota directly above Settings -->
      <div class="hm-sidebar-foot">
        <button class="hm-nav-item ${activeNav === 'models' ? 'active' : ''}" data-action="nav" data-nav="models" aria-current="${activeNav === 'models' ? 'page' : 'false'}">
          ${ICONS.models}
          <span class="hm-nav-label">Models &amp; quota</span>
        </button>
        <button class="hm-nav-item ${activeNav === 'settings' ? 'active' : ''}" data-action="nav" data-nav="settings" aria-current="${activeNav === 'settings' ? 'page' : 'false'}">
          ${ICONS.settings}
          <span class="hm-nav-label">Settings</span>
        </button>
      </div>
    </aside>`;
}

const THEME_CYCLE = ['system', 'light', 'dark'];
let lastThemeMorph = null;
let themeMorphSeq = 0;
let themeMorphActiveUntil = 0;
let themeMorphMaskSeq = 0;

function nextThemeInCycle(cur) {
  const idx = THEME_CYCLE.indexOf(cur);
  return THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
}

function themeModeMeta(mode) {
  if (mode === 'light') return { label: 'Light', nextLabel: 'Dark' };
  if (mode === 'dark') return { label: 'Dark', nextLabel: 'System' };
  return { label: 'System', nextLabel: 'Light' };
}

function renderThemeMorphButton({ compact = false } = {}) {
  const activeMode = VALID_THEMES.has(themeMode) ? themeMode : 'system';
  const shouldReplay = Boolean(lastThemeMorph && lastThemeMorph.to === activeMode && (Date.now() - lastThemeMorph.at) < 520);
  const initialMode = shouldReplay ? lastThemeMorph.from : activeMode;
  const morphAttr = shouldReplay ? `data-morph-to="${activeMode}"` : '';
  const { label, nextLabel } = themeModeMeta(activeMode);
  const maskId = `hm-tm-mask-${++themeMorphMaskSeq}`;
  const tipTitle = `Theme: ${label}`;
  const tipBody = `Currently ${label} — click to switch to ${nextLabel}.`;
  const ariaLabel = `Theme: ${label} — click to switch to ${nextLabel}`;
  return `
    <button type="button"
            class="hm-icon-btn hm-theme-morph-btn ${compact ? 'is-compact' : ''}"
            data-action="cycle-theme"
            data-mode="${initialMode}"
            ${morphAttr}
            aria-label="${esc(ariaLabel)}"
            ${tipAttrs(tipTitle, tipBody)}>
      <svg class="hm-theme-morph-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <defs>
          <mask id="${maskId}">
            <rect x="-2" y="-2" width="28" height="28" fill="#ffffff"/>
            <circle class="hm-tm-cut" cx="12" cy="12" r="5.9" fill="#000000"/>
          </mask>
        </defs>
        <g class="hm-tm-rays" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <line x1="12" y1="2.2" x2="12" y2="4.9"/>
          <line x1="12" y1="19.1" x2="12" y2="21.8"/>
          <line x1="2.2" y1="12" x2="4.9" y2="12"/>
          <line x1="19.1" y1="12" x2="21.8" y2="12"/>
          <line x1="5.07" y1="5.07" x2="6.98" y2="6.98"/>
          <line x1="17.02" y1="17.02" x2="18.93" y2="18.93"/>
          <line x1="18.93" y1="5.07" x2="17.02" y2="6.98"/>
          <line x1="6.98" y1="17.02" x2="5.07" y2="18.93"/>
        </g>
        <g class="hm-tm-core-wrap" mask="url(#${maskId})">
          <rect class="hm-tm-core" x="3" y="4" width="18" height="12.5" rx="2.2" ry="2.2"
                stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"/>
        </g>
        <g class="hm-tm-stand" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path class="hm-tm-neck" d="M12 16.5V20"/>
          <path class="hm-tm-base" d="M8 20H16"/>
        </g>
        <path class="hm-tm-star" d="M18.4 4.2L19.05 5.95L20.8 6.6L19.05 7.25L18.4 9L17.75 7.25L16 6.6L17.75 5.95Z"
              fill="currentColor"/>
      </svg>
    </button>`;
}

function triggerThemeMorphIfNeeded() {
  if (!lastThemeMorph) return;
  const pending = lastThemeMorph;
  lastThemeMorph = null;
  const btns = document.querySelectorAll('.hm-theme-morph-btn[data-morph-to]');
  if (!btns.length) return;
  if (reducedMotionQuery?.matches) {
    btns.forEach((btn) => {
      btn.dataset.mode = pending.to;
      btn.removeAttribute('data-morph-to');
    });
    return;
  }
  btns.forEach((btn) => { void btn.getBoundingClientRect(); });
  requestAnimationFrame(() => {
    btns.forEach((btn) => {
      btn.dataset.mode = pending.to;
      btn.removeAttribute('data-morph-to');
    });
  });
}

function updateLiveThemeMorphButtons(nextMode) {
  const { label, nextLabel } = themeModeMeta(nextMode);
  const tipTitle = `Theme: ${label}`;
  const tipBody = `Currently ${label} — click to switch to ${nextLabel}.`;
  const ariaLabel = `Theme: ${label} — click to switch to ${nextLabel}`;
  const btns = document.querySelectorAll('.hm-theme-morph-btn');
  btns.forEach((btn) => {
    btn.dataset.mode = nextMode;
    btn.removeAttribute('data-morph-to');
    btn.setAttribute('aria-label', ariaLabel);
    btn.setAttribute('data-tip-title', tipTitle);
    btn.setAttribute('data-tip-body', tipBody);
  });
  if (activeTipTrigger && activeTipTrigger.classList?.contains('hm-theme-morph-btn')) {
    showFloatingTooltip(activeTipTrigger);
  }
}

// --- Unified Top Header Bar (v3.5: Static Locked Chrome + Permanent Seasonal Canvas Above) ---
function renderTopBar(swarm, meta) {
  const endLabel = endNowArmed ? `Confirm stop (${swarm.counts.working})?` : 'End now';
  const isLive = (swarm.counts?.working || 0) > 0;

  const liveBadge = meta.proto === 'end_now'
    ? '<span class="hm-live-pill is-halted"><span class="hm-live-dot"></span>Halted</span>'
    : (meta.proto === 'wind_down'
      ? '<span class="hm-live-pill is-wind"><span class="hm-live-dot"></span>Wind down</span>'
      : (isLive
        ? '<span class="hm-live-pill is-live"><span class="hm-live-dot"></span>Live</span>'
        : '<span class="hm-live-pill is-idle"><span class="hm-live-dot"></span>Standby</span>'));

  let leftHtml = '';
  if (activeNav === 'models') {
    leftHtml = `
      <div class="hm-topbar-title-row"><h1 class="hm-topbar-title">Models &amp; quota</h1></div>
      <div class="hm-stage-sub">Global multi-provider telemetry &amp; routing policy</div>`;
  } else if (activeNav === 'settings') {
    leftHtml = `
      <div class="hm-topbar-title-row"><h1 class="hm-topbar-title">Settings</h1></div>
      <div class="hm-stage-sub">Global appearance and workspace layout</div>`;
  } else {
    const activeProj = (swarm.projects || []).find((p) => p.id === swarm.activeProjectId) || (swarm.projects || [])[0];
    const projName = activeProj?.name || 'Workspace';
    const headline = meta.heroTitle || projName;
    const subline = `${projName} · ${meta.roundStatus} · ${meta.stageSub}`;
    leftHtml = `
      <div class="hm-topbar-title-row">
        <h1 class="hm-topbar-title" title="${esc(headline)}">${esc(headline)}</h1>
        ${liveBadge}
        ${activeProj ? renderWorkflowModeBadge(activeProj) : ''}
        ${activeProj ? renderProjectSettingsButton(activeProj) : ''}
      </div>
      <div class="hm-stage-sub" title="${esc(subline)}">${esc(subline)}</div>`;
  }

  return `
    <header class="hm-topbar">
      <div class="hm-round-meta">
        ${leftHtml}
      </div>

      <div class="hm-proto-bar">
        <button class="hm-proto-btn ${meta.proto === 'full_send' ? 'is-full' : ''}" data-action="protocol" data-proto="full_send"
                ${tipAttrs('Full Send', 'Runs all planned waves autonomously in parallel end-to-end.')}
                ${busy ? 'disabled' : ''}>
          ${ICONS.rocket}
          <span>Full send</span>
        </button>
        <button class="hm-proto-btn ${meta.proto === 'normal' ? 'is-normal' : ''}" data-action="protocol" data-proto="normal"
                ${tipAttrs('Normal', 'Steady sequential pace — one worker at a time, respecting the weekly pace line.')}
                ${busy ? 'disabled' : ''}>
          <span>Normal</span>
        </button>
        <button class="hm-proto-btn ${meta.proto === 'wind_down' ? 'is-wind' : ''}" data-action="protocol" data-proto="wind_down"
                ${tipAttrs('Wind Down', 'Lets active workers finish cleanly, starts zero new work.')}
                ${busy ? 'disabled' : ''}>
          <span>Wind down</span>
        </button>
        <button class="hm-proto-btn is-end-soft ${meta.proto === 'end_now' ? 'is-end' : ''} ${endNowArmed ? 'is-armed' : ''}" data-action="protocol" data-proto="end_now"
                ${tipAttrs('End Now', 'Immediately halts all running workers and stops queued tasks.')}
                ${busy ? 'disabled' : ''}>
          <span>${esc(endLabel)}</span>
        </button>
        ${renderInfoTip('Execution Protocols', '• **Full send** — Parallel fan-out across independent tasks autonomously.\n• **Normal** — Steady sequential pace (one task at a time), respecting weekly pace.\n• **Wind down** — Lets active workers finish cleanly, starts zero new work.\n• **End now** — Immediately halts all running workers and stops queued tasks.')}
        <button class="hm-icon-btn ${busy ? 'spinning' : ''}" data-action="refresh" ${busy ? 'disabled' : ''} ${tipAttrs('Refresh', 'Refresh live data (reopen pane after plugin UI updates)')} aria-label="Refresh snapshot">
          ${ICONS.refresh}
        </button>
        <span class="hm-topbar-divider" aria-hidden="true"></span>
        ${renderThemeMorphButton()}
        ${activeNav === 'project' ? `
          <button class="hm-icon-btn hm-rail-toggle ${railCollapsed ? '' : 'is-open'}" data-action="toggle-rail"
                  aria-pressed="${!railCollapsed}" aria-label="${railCollapsed ? 'Show quota rail' : 'Hide quota rail'}"
                  ${tipAttrs(railCollapsed ? 'Show Quota Rail' : 'Hide Quota Rail', 'Collapse or expand the live Model routing & quota sidebar.')}>
            ${ICONS.panelRight}
          </button>
        ` : ''}
      </div>
    </header>`;
}

// --- Swarm-Style Project View Sub-Tab Bar (Overview | Board | Members | Graph) ---
function buildSwarmBoardEntries(swarm, nonQueenWorkers, wf) {
  const entries = [];
  const queen = swarm.queen;
  const workersById = new Map(nonQueenWorkers.map((bee) => [bee.id, bee]));
  const rawBoard = Array.isArray(swarm.boardMessages) ? swarm.boardMessages : [];
  for (let i = 0; i < rawBoard.length; i++) {
    const m = rawBoard[i];
    if (!m || !m.text) continue;
    const agent = String(m.agent || 'coordinator');
    const worker = workersById.get(m.beeId) || workersById.get(agent.replace(/^@/, ''));
    const isQueen = !worker && (Boolean(m.beeId && m.beeId === queen?.bee?.id)
      || /queen|coordinator/i.test(agent));
    entries.push({
      seq: m.seq || (i + 1),
      agent: m.agent || 'coordinator',
      model: worker?.runner || m.model || worker?.model || '',
      provider: m.provider || worker?.provider || '',
      worker,
      avatar: worker || {
        id: m.beeId || m.agent,
        provider: m.provider,
        isQueen,
        status: isQueen && queen?.active ? 'working' : m.status || m.tagCls,
      },
      category: /queen|neon|coordinator/i.test(m.agent || '') ? 'queen' : 'workers',
      tag: m.tag || 'Post',
      tagCls: m.tagCls || 'neutral',
      text: cleanSummaryText(m.text),
      timeIso: m.time || m.timestamp || null,
      beeId: m.beeId || null,
    });
  }

  // Synthesize live chronological activity feed from Queen Bee + workers so Board is always rich & actionable
  const ordered = [...nonQueenWorkers].sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.endedAt || a.startedAt || 0) || 0;
    const tb = Date.parse(b.updatedAt || b.endedAt || b.startedAt || 0) || 0;
    return tb - ta;
  });

  let seqCursor = Math.max(100, entries.length + ordered.length);
  const queenSummary = (queen?.active && (queen.bee?.latestActivity || queen.bee?.summary))
    || queen?.lastSummary;
  if (queenSummary) {
    entries.push({
      seq: seqCursor + 1,
      agent: 'queen-bee',
      title: queen.bee?.title,
      model: queen.bee?.model || 'Gemini 4 Neon',
      provider: queen.bee?.provider || 'gemini',
      category: 'queen',
      avatar: { isQueen: true, status: queen.active ? 'working' : 'done' },
      tag: queen.active ? 'Active Review' : 'Queen Verdict',
      tagCls: queen.active ? 'working' : 'approved',
      text: cleanSummaryText(queenSummary),
      timeIso: (queen.active && (queen.bee?.updatedAt || queen.bee?.startedAt))
        || queen.lastReviewedAt || swarm.updatedAt,
      beeId: queen.bee?.id || null,
    });
  }

  for (const b of ordered.slice(0, 120)) {
    const [gate, verdict] = neonGate(b, wf.targetQualityScore);
    const summaryTxt = cleanSummaryText(b.summary || b.latestActivity || '');
    const text = summaryTxt || `${b.title || b.id} (${b.status})`;
    let category = 'workers';
    let tag = verdict;
    let tagCls = gate;
    if (b.status === 'working') {
      tag = 'Working';
      tagCls = 'working';
    } else if (b.status === 'failed') {
      tag = 'Failed';
      tagCls = 'rework';
    } else if (b.status === 'stopped') {
      tag = 'Stopped';
      tagCls = 'neutral';
    } else if (/^NEON\s+(APPROVED|REJECTED)/i.test(b.summary || '')) {
      category = 'queen';
      tag = gate === 'approved' ? `Approved${Number.isFinite(b.neonScore) ? ` ${b.neonScore}/10` : ''}` : 'Rework';
    } else if (/^CARBON/i.test(b.summary || '') || Number.isFinite(b.carbonScore)) {
      category = 'reviews';
      tag = Number.isFinite(b.carbonScore) ? `2nd Review ${b.carbonScore}/10` : '2nd Review';
      tagCls = 'waiting';
    } else if (b.escalatedToAstra) {
      category = 'escalations';
      tag = 'Escalated';
      tagCls = 'escalated';
    }

    entries.push({
      seq: seqCursor--,
      agent: b.id,
      avatar: b,
      worker: b,
      title: b.title || b.id,
      model: b.runner || cleanModelName(b.model, b.provider),
      provider: b.provider,
      category,
      tag,
      tagCls,
      text,
      timeIso: b.updatedAt || b.endedAt || b.startedAt || null,
      beeId: b.id,
    });
  }

  return entries.sort((a, b) => {
    const ta = a.timeIso ? Date.parse(a.timeIso) : 0;
    const tb = b.timeIso ? Date.parse(b.timeIso) : 0;
    if (tb !== ta) return tb - ta;
    return (b.seq || 0) - (a.seq || 0);
  });
}

function renderProjectSubTabs(boardCount, membersCount) {
  const tabs = [
    ['overview', 'Overview', null],
    ['board', 'Board', boardCount],
    ['members', 'Members', membersCount],
    ['graph', 'Graph', null],
  ];
  return `
    <nav class="hm-subtab-bar" role="tablist" aria-label="Workspace views">
      ${tabs.map(([id, label, count]) => `
        <button class="hm-subtab ${projectSubTab === id ? 'active' : ''}" role="tab" aria-selected="${projectSubTab === id}"
                data-action="project-subtab" data-subtab="${id}">
          <span>${esc(label)}</span>
          ${count !== null ? `<span class="hm-subtab-num">${count}</span>` : ''}
        </button>
      `).join('')}
    </nav>`;
}

// --- Overview Main Stage ---
function renderFilterBar(meta, activeFilter, counts) {
  const tabs = [
    ['all', 'All', counts.total, ''],
    ['active', 'Active', counts.active, counts.active > 0 ? 'green' : ''],
    ['escalated', 'Escalated', counts.escalated, counts.escalated > 0 ? 'purple' : ''],
    ['verified', 'Verified', counts.verified, ''],
    ['issues', 'Issues', counts.issues, counts.issues > 0 ? 'amber' : ''],
  ];

  const runs = meta.workerRounds || [];

  return `
    <div class="hm-filter-bar">
      <div class="hm-tabs" role="tablist" aria-label="Worker filters">
        ${tabs.map(([id, label, count, badgeCls]) => `
          <button class="hm-tab ${activeFilter === id ? 'active' : ''}" role="tab" aria-selected="${activeFilter === id}" data-action="filter-workers" data-filter="${id}">
            <span>${esc(label)}</span>
            <span class="hm-tab-count ${badgeCls}">${count}</span>
          </button>
        `).join('')}
      </div>
      <div class="hm-filter-controls">
        ${runs.length > 0 ? renderCustomDropdown({
          id: 'run-filter',
          className: 'is-run',
          label: runFilter === 'all' ? 'All runs' : `Run #${runFilter}${String(runFilter) === String(runs[0]) ? ' (current)' : ''}`,
          ariaLabel: 'Filter by run',
          onSelectAction: 'filter-run',
          options: [
            { value: 'all', label: 'All runs', selected: runFilter === 'all' },
            ...runs.map((r, i) => ({
              value: String(r),
              label: `Run #${r}`,
              badge: i === 0 ? 'Current' : '',
              badgeCls: i === 0 ? 'amber' : '',
              selected: String(runFilter) === String(r),
            })),
          ],
        }) : ''}
        <div class="hm-search-wrap" style="margin-bottom:0">
          ${ICONS.search}
          <input type="search" id="${SEARCH_ID}" class="hm-search-input" value="${esc(workerSearch)}" placeholder="Search workers…" autocomplete="off" aria-label="Search workers">
        </div>
      </div>
    </div>`;
}

function renderActiveAndFailed(swarm, visibleWorkers, totalWorkerCount) {
  const working = visibleWorkers.filter((b) => b.status === 'working');
  const failedQueued = visibleWorkers.filter((b) => b.status === 'failed' || b.status === 'queued');
  const chunks = [];

  if (working.length > 0) {
    chunks.push(`
      <div class="hm-active-grid">
        ${working.map((b) => `
          <button class="hm-active-card ${selectedBeeId === b.id ? 'selected' : ''} ${shimmerRowId === b.id ? 'is-shimmer-row' : ''}" data-action="inspect-bee" data-bee-id="${esc(b.id)}">
            <div class="hm-active-head">
              <span class="hm-active-id">
                <span class="hm-dot" style="background:var(--green)"></span>
                <span>${esc(b.id)}</span>
              </span>
              <span class="mono" style="font-size:11px;color:var(--green-text)">${esc(fmtElapsed(b.elapsedSec))}</span>
            </div>
            <div class="hm-active-title">${esc(b.title || b.id)}</div>
            <div class="hm-active-foot">
              <span class="hm-active-log">${esc(b.latestActivity || b.summary || 'Running…')}</span>
              <span style="flex-shrink:0">${esc(cleanModelName(b.model, b.provider))}</span>
            </div>
          </button>
        `).join('')}
      </div>`);
  } else if (workerFilter === 'active' || totalWorkerCount === 0) {
    chunks.push(`
      <div class="hm-helper-bar">
        <span class="hm-dot" style="background:var(--muted-2);width:6px;height:6px"></span>
        <span>No active workers right now — waiting for the next task</span>
      </div>`);
  }

  if (failedQueued.length > 0) {
    chunks.push(`
      <div style="display:flex;flex-direction:column;gap:8px">
        <div class="hm-section-head">
          <span>Failed / Queued (${failedQueued.length})</span>
          ${swarm.counts.failed > 0 ? `<button class="hm-btn danger" data-action="clear-fails" ${busy ? 'disabled' : ''}>Clear fails (${swarm.counts.failed})</button>` : ''}
        </div>
        <div class="hm-active-grid">
          ${failedQueued.map((b) => `
            <button class="hm-active-card ${b.status === 'failed' ? 'is-failed' : 'is-queued'} ${selectedBeeId === b.id ? 'selected' : ''} ${shimmerRowId === b.id ? 'is-shimmer-row' : ''}" data-action="inspect-bee" data-bee-id="${esc(b.id)}">
              <div class="hm-active-head">
                <span class="hm-active-id">
                  <span class="hm-dot" style="background:${b.status === 'failed' ? 'var(--red)' : 'var(--accent)'}"></span>
                  <span>${esc(b.id)}</span>
                </span>
                <span class="hm-gate ${b.status === 'failed' ? 'rework' : 'waiting'}">${esc(b.status.toUpperCase())}</span>
              </div>
              <div class="hm-active-title">${esc(b.title || b.id)}</div>
              <div class="hm-active-foot">
                <span class="hm-active-log">${esc(b.summary || b.latestActivity || 'Waiting')}</span>
                <span style="flex-shrink:0">${esc(cleanModelName(b.model, b.provider))}</span>
              </div>
            </button>
          `).join('')}
        </div>
      </div>`);
  }

  return chunks.join('');
}

function renderWorkerTable(rows, indexMap, showAllFlag, toggleAction, defaultLimit = 25, targetScore = 9, showProjectTags = false, activeFilter = 'all', providers = []) {
  if (!rows.length) {
    const emptyMsg = activeFilter === 'active'
      ? 'No active workers right now — waiting for the next task'
      : 'No matching workers for the current filter.';
    return `<div class="hm-helper-bar" style="justify-content:center;color:var(--muted)">${esc(emptyMsg)}</div>`;
  }
  const limit = showAllFlag ? rows.length : Math.min(rows.length, defaultLimit);
  const sliced = rows.slice(0, limit);
  const remaining = rows.length - sliced.length;

  return `
    <div class="hm-stream-table" role="table" aria-label="Task Stream Table">
      <div class="hm-stream-head" role="row">
        <span role="columnheader">ID</span>
        <span role="columnheader">Task Name</span>
        <span role="columnheader">Worker</span>
        <span role="columnheader">Status</span>
        <span role="columnheader" style="text-align:right">Time</span>
      </div>
      <div role="rowgroup">
        ${sliced.map((bee) => {
          const [stCls, stText] = statusDisplay(bee, targetScore);
          const rowNum = indexMap.get(bee.id) ?? '—';
          const score = bee.status === 'done' && !bee.archivedFailure && ['approved', 'done'].includes(stCls) ? getBeeScore(bee) : null;
          const stateLabel = stText === 'Pending' && bee.status === 'done' ? 'Done' : stText;
          const duration = bee.status === 'working' ? fmtElapsed(bee.elapsedSec) : fmtCompactDuration(bee.elapsedSec);
          const subLine = cleanSummaryText(bee.latestActivity || bee.summary || '');
          return `
            <div class="hm-worker-row hm-stream-row ${selectedBeeId === bee.id ? 'selected' : ''} ${shimmerRowId === bee.id ? 'is-shimmer-row' : ''}"
                    role="row" tabindex="0" data-action="inspect-bee" data-bee-id="${esc(bee.id)}">
              <span class="hm-row-num" role="cell">#${rowNum}</span>
              <span class="hm-stream-task" role="cell">
                <span class="hm-stream-task-title">${showProjectTags && bee.projectName ? `<span class="hm-row-proj-pill">${esc(bee.projectName)}</span>` : ''}${esc(bee.title || bee.id)}</span>
                ${subLine ? `<span class="hm-stream-task-sub">${esc(subLine)}</span>` : ''}
              </span>
              ${renderWorkerModelCell(bee, providers, renderWorkerAvatar(bee, 23))}
              <span class="hm-row-status ${stCls}" role="cell">
                ${esc(stateLabel)}${score === null ? '' : ` <span class="hm-row-score">${Math.round(score * 100) / 100}/10</span>`}
              </span>
              <span class="hm-row-time" role="cell">${esc(duration)}</span>
            </div>`;
        }).join('')}
      </div>
      ${remaining > 0 ? `
        <button class="hm-table-more" data-action="${toggleAction}">Show all ${rows.length} workers (+${remaining} more)</button>
      ` : (showAllFlag && rows.length > defaultLimit ? `
        <button class="hm-table-more" data-action="${toggleAction}">Show fewer</button>
      ` : '')}
    </div>`;
}

function renderRunningStrip(runningWorkers, indexMap, wf) {
  if (!runningWorkers.length) return '';
  return `
    <section class="hm-running-section" aria-label="Running workers">
      <div class="hm-section-heading">Running (${runningWorkers.length})</div>
      <div class="hm-running-list">
        ${runningWorkers.map((b) => {
          const rowNum = indexMap.get(b.id) ?? '—';
          const dotColor = modelDotColor(b.model, b.provider);
          const isReview = b.needsNeonReview;
          const isEsc = Boolean(b.escalatedToAstra);
          const pillCls = isReview ? 'is-review' : (isEsc ? 'is-escalated' : 'is-working');
          const pillLabel = isReview ? 'In review' : (isEsc ? 'Escalating' : 'Working');
          const phaseTxt = cleanSummaryText(b.latestActivity || b.summary || '') || (isReview ? 'Awaiting sign-off' : 'Running…');
          const maxTries = b.maxSolAttempts || wf.maxSelfLoopTries || 5;
          const pct = isReview ? 92 : Math.min(88, Math.max(18, Math.round(((b.solAttempts || 1) / maxTries) * 85)));
          return `
            <button class="hm-running-card ${selectedBeeId === b.id ? 'selected' : ''} ${shimmerRowId === b.id ? 'is-shimmer-row' : ''}"
                    data-action="inspect-bee" data-bee-id="${esc(b.id)}" title="Inspect ${esc(b.id)}">
              <span class="hm-running-num">#${rowNum}</span>
              <span class="hm-running-title">${esc(b.title || b.id)}</span>
              <span class="hm-running-meta">
                <span class="hm-run-status-wrap">
                  ${renderWorkerAvatar(b, 18)}
                  <span class="hm-run-pill ${pillCls}">${esc(pillLabel)}</span>
                </span>
                <span class="hm-run-handle">
                  <span class="hm-dot" style="background:${dotColor}"></span>
                  <span>${esc(b.id)}</span>
                </span>
                <span class="hm-run-prog">
                  <span class="hm-run-phase">${esc(phaseTxt)}</span>
                  <span class="hm-run-track"><span class="hm-run-fill ${pillCls}" style="width:${pct}%"></span></span>
                </span>
                <span class="hm-chevron" aria-hidden="true">›</span>
              </span>
            </button>`;
        }).join('')}
      </div>
    </section>`;
}

function renderQueenStrip(usage, swarm, wf) {
  const providers = usage.providers || [];
  const activeQueen = swarm.queen?.active ? swarm.queen.bee : null;
  const queenInspectId = activeQueen?.id || swarm.queen?.bee?.id || null;
  const isSwarm = rolesConfig.orchestrationMode === 'swarm';
  const signoffEnabled = isSwarm || wf.stages.queenSignoff;
  const selectedProvId = (isSwarm && rolesConfig.swarmConfig.queen) || wf.roles.queen || usage.queen?.providerId || 'gemini';
  const selectedProv = providers.find((p) => p.id === selectedProvId) || providers[0];
  const effortTag = providerEffortTag(selectedProv);
  const queenBadgeLabel = activeQueen
    ? `${cleanModelName(activeQueen.model, activeQueen.provider)}`
    : `${selectedProv?.name || 'Gemini 4 Neon'}${effortTag ? ` (${effortTag})` : ''}`;

  const queenTitle = !signoffEnabled
    ? 'Queen Bee · Paused'
    : (activeQueen ? 'Queen Bee · Active' : 'Queen Bee · Standby');
  const queenSummary = !signoffEnabled
    ? 'Sign-off stage disabled in Settings — click badge to change orchestrator.'
    : (activeQueen
      ? `${activeQueen.title || activeQueen.id} — ${cleanSummaryText(activeQueen.latestActivity || activeQueen.summary || 'Reviewing…')}`
      : (cleanSummaryText(swarm.queen?.lastSummary) || 'Awaiting next wave sign-off.'));
  const queenTime = activeQueen ? fmtElapsed(activeQueen.elapsedSec) : fmtShortClock(swarm.queen?.lastReviewedAt);

  return `
    <div class="hm-queen-wrap">
      <div class="hm-queen-strip ${activeQueen ? 'is-active' : ''}">
        <button class="${uiPrefs.queenHoloCard !== false ? 'hm-queen-holo-trigger' : 'hm-queen-plain-trigger'}" style="display:inline-flex;align-items:center;gap:9px;background:none;border:0;padding:0;cursor:pointer;flex-shrink:0" data-action="toggle-queen-menu"
                aria-label="Queen Bee Orchestrator — click to switch model">
          <span class="hm-queen-icon">${renderArcadeBeeAvatar({ isQueen: true, active: Boolean(activeQueen), size: 24 })}</span>
          <span class="hm-queen-name">${esc(queenTitle)}</span>
        </button>

        <button class="hm-queen-badge-btn ${activeQueen ? 'active' : (!signoffEnabled ? 'warn' : '')}"
                data-action="toggle-queen-menu" aria-expanded="${queenMenuOpen}" aria-haspopup="menu"
                ${tipAttrs('Switch Queen Bee Model', 'Choose which eligible provider leads wave orchestration and final sign-off. Respects all Save locks.')}>
          <span>${esc(queenBadgeLabel)}</span>
          <span aria-hidden="true">▾</span>
        </button>

        <span class="hm-queen-summary" title="${esc(queenSummary)}" ${queenInspectId ? `style="cursor:pointer" data-action="inspect-bee" data-bee-id="${esc(queenInspectId)}"` : ''}>${esc(queenSummary)}</span>
        <span class="hm-queen-time">${esc(queenTime)}</span>
      </div>

      ${queenMenuOpen ? `
        <div class="hm-queen-popover" role="menu" aria-label="Select Queen Bee orchestrator model">
          <div class="hm-queen-pop-head">
            <div>
              <div class="hm-queen-pop-title">${isSwarm ? 'Queen Bee Final Sign-Off' : 'Queen Bee (Orchestrator)'}</div>
              <div class="hm-queen-pop-sub">${isSwarm ? 'Final sign-off · respects Save locks' : 'Routes lead &amp; final sign-off · respects Save locks'}</div>
            </div>
            <button class="hm-icon-btn" style="width:24px;height:24px" data-action="close-queen-menu" aria-label="Close model menu">${ICONS.close}</button>
          </div>

          <div class="hm-queen-pop-list">
            ${providers.map((p) => {
              const isSelected = p.id === selectedProvId;
              const isSaveLocked = p.priority === 'SAVE';
              const isUnavailable = p.installed === false;
              const disabled = isSaveLocked || isUnavailable || busy;
              const dotColor = modelDotColor(p.name, p.vendor || p.id);
              const quotaTxt = !p.switchOnly && typeof p.weeklyPct === 'number'
                ? `${Math.round(p.weeklyPct)}% wk`
                : (isUnavailable ? 'Unavailable' : 'Built-in');
              const prioLabel = priorityDisplayLabel(p.priority);
              const prioChipCls = p.priority === 'BURN' ? 'amber' : (p.priority === 'SAVE' ? 'red' : 'teal');
              const effort = providerEffortTag(p);
              return `
                <button class="hm-queen-opt ${isSelected ? 'selected' : ''} ${disabled ? 'locked' : ''}"
                        role="menuitemradio" aria-checked="${isSelected}"
                        data-action="select-queen-model" data-provider="${esc(p.id)}"
                        ${disabled ? 'disabled' : ''}
                        title="${isSaveLocked ? `${p.name} is Save-locked — unlock in Models & quota to assign as Queen Bee` : `Assign ${p.name} as Queen Bee orchestrator`}">
                  <div class="hm-queen-opt-left">
                    <span class="hm-dot" style="background:${dotColor}"></span>
                    <div style="min-width:0">
                      <div class="hm-queen-opt-name">
                        <span>${esc(p.name)}</span>
                        ${effort ? `<span class="mono" style="font-size:10px;color:var(--muted);font-weight:500">${esc(effort)}</span>` : ''}
                      </div>
                      <div class="hm-queen-opt-sub">
                        ${isSaveLocked ? 'Save-locked — unlock to assign' : esc(p.modelLabel)}
                      </div>
                    </div>
                  </div>
                  <div class="hm-queen-opt-right">
                    <span class="mono" style="font-size:10.5px;color:var(--muted)">${esc(quotaTxt)}</span>
                    ${isSaveLocked ? `<span class="hm-lock-tag">${ICONS.lock}Save</span>` : `<span class="hm-mini-chip ${prioChipCls}">${prioLabel}</span>`}
                    ${isSelected ? `<span style="color:var(--accent-text);display:inline-flex;width:14px;height:14px">${ICONS.check}</span>` : '<span style="width:14px"></span>'}
                  </div>
                </button>`;
            }).join('')}
          </div>
          ${queenActionStatus ? `<div class="mono" style="font-size:11px;color:var(--accent-text);padding:0 4px" role="status">${esc(queenActionStatus)}</div>` : ''}
        </div>
      ` : ''}
    </div>`;
}

function renderBoardSubView(boardEntries, providers) {
  const filters = [
    ['all', 'All', boardEntries.length],
    ['queen', 'Queen Bee', boardEntries.filter((e) => e.category === 'queen').length],
    ['reviews', 'Reviews', boardEntries.filter((e) => e.category === 'reviews').length],
    ['escalations', 'Escalations', boardEntries.filter((e) => e.category === 'escalations').length],
    ['workers', 'Workers', boardEntries.filter((e) => e.category === 'workers').length],
  ];
  const q = boardSearch.trim().toLowerCase();
  const scoped = boardFilter === 'all' ? boardEntries : boardEntries.filter((e) => e.category === boardFilter);
  const visible = q ? scoped.filter((e) =>
    [e.agent, e.title, e.model, e.tag, e.text].join(' ').toLowerCase().includes(q)
  ) : scoped;

  return `
    <div class="hm-stage">
      <div class="hm-board-controls">
        <div class="hm-tabs" role="tablist" aria-label="Board filters">
          ${filters.map(([id, label, count]) => `
            <button class="hm-tab ${boardFilter === id ? 'active' : ''}" role="tab" aria-selected="${boardFilter === id}"
                    data-action="filter-board" data-filter="${id}">
              <span>${esc(label)}</span>
              <span class="hm-tab-count">${count}</span>
            </button>
          `).join('')}
        </div>
        <div class="hm-board-search" role="search" aria-label="Board posts">
          <div class="hm-board-search-field">
            ${ICONS.search}
            <input type="search" id="board-search" value="${esc(boardSearch)}" placeholder="Search board posts…" autocomplete="off" aria-label="Search board posts">
            ${boardSearch ? `<button type="button" class="hm-board-search-clear" data-action="clear-board-search" aria-label="Clear board search">${ICONS.close}</button>` : ''}
          </div>
          <span class="hm-board-match-count" role="status">${q ? `${visible.length} of ${scoped.length}` : ''}</span>
        </div>
      </div>

      <section class="hm-board-feed" aria-label="Swarm Message Board">
        ${visible.length ? visible.slice(0, 60).map((e) => `
          <article class="hm-board-card"${e.beeId ? ` data-action="inspect-bee" data-bee-id="${esc(e.beeId)}" tabindex="0"` : ''}>
            ${renderWorkerAvatar(e.avatar)}
            <div class="hm-board-card-content">
              <div class="hm-board-card-head">
                <div class="hm-board-card-left">
                  <span class="hm-id-badge">#${e.seq}</span>
                  <span class="hm-board-agent">
                    <span class="hm-dot" style="background:${modelDotColor(e.model, e.provider)}"></span>
                    <span>@${esc(e.agent)}</span>
                  </span>
                  ${e.worker || e.model ? `<span class="hm-board-model">${renderWorkerRunnerBadge(
                    e.worker || { id: e.agent, model: e.model, provider: e.provider, summary: e.text, status: e.tag },
                    providers, { key: `board-${e.seq}-${e.agent}`, canInspect: Boolean(e.beeId) },
                  )}</span>` : ''}
                  <span class="hm-gate ${esc(e.tagCls)}">${esc(e.tag)}</span>
                </div>
                <div class="hm-board-card-right">
                  <span class="mono" style="font-size:11px;color:var(--muted)">${esc(fmtShortClock(e.timeIso))}</span>
                  ${e.beeId ? `<span class="hm-board-chevron" aria-hidden="true">›</span>` : ''}
                </div>
              </div>
              ${e.title && e.title !== e.agent ? `<div class="hm-board-title">${esc(e.title)}</div>` : ''}
              <p class="hm-board-text">${esc(e.text)}</p>
            </div>
          </article>
        `).join('') : '<div class="hm-helper-bar" style="justify-content:center;color:var(--muted)">No board posts match the current filter.</div>'}
      </section>
    </div>`;
}

function renderMembersSubView(usage, swarm, nonQueenWorkers, wf) {
  const queenProv = (usage.providers || []).find((p) => p.id === (wf.roles.queen || usage.queen?.providerId)) || usage.providers?.[0];
  const queenBee = swarm.queen?.bee || null;
  const activeCount = nonQueenWorkers.filter((b) => b.status === 'working').length + (swarm.queen?.active ? 1 : 0);
  const escCount = nonQueenWorkers.filter((b) => b.escalatedToAstra).length;
  const approvedCount = nonQueenWorkers.filter((b) => neonGate(b, wf.targetQualityScore)[0] === 'approved').length;

  const q = membersSearch.trim().toLowerCase();
  const filteredWorkers = nonQueenWorkers.filter((b) => {
    if (membersFilter === 'working' && b.status !== 'working') return false;
    if (membersFilter === 'escalated' && !b.escalatedToAstra) return false;
    if (membersFilter === 'issues' && !isIssueWorker(b)) return false;
    if (!q) return true;
    return [b.id, b.title, b.runner, b.model, b.provider, b.summary].join(' ').toLowerCase().includes(q);
  });

  const filters = [
    ['all', 'All', nonQueenWorkers.length + 1],
    ['working', 'Active', activeCount],
    ['escalated', 'Escalated', escCount],
    ['issues', 'Issues', nonQueenWorkers.filter((b) => isIssueWorker(b)).length],
  ];

  return `
    <div class="hm-stage">
      <div class="hm-stream-toolbar" style="margin-top:0">
        <div class="hm-tabs" role="tablist" aria-label="Members filters">
          ${filters.map(([id, label, count]) => `
            <button class="hm-tab ${membersFilter === id ? 'active' : ''}" role="tab" aria-selected="${membersFilter === id}"
                    data-action="filter-members" data-filter="${id}">
              <span>${esc(label)}</span>
              <span class="hm-tab-count">${count}</span>
            </button>
          `).join('')}
        </div>
        <div class="hm-search-wrap" style="margin-bottom:0">
          ${ICONS.search}
          <input type="search" id="members-search" class="hm-search-input" value="${esc(membersSearch)}" placeholder="Search members…" autocomplete="off" aria-label="Search members">
        </div>
      </div>

      <section class="hm-stream-table" aria-label="Swarm Members Roster">
        <div class="hm-members-head">
          <span>Member</span>
          <span>Role</span>
          <span>Model</span>
          <span>Tries / Gate</span>
          <span>Status</span>
          <span style="text-align:right">Time</span>
        </div>
        <!-- Pinned Queen Bee Orchestrator Row -->
        <button class="hm-members-row is-queen" data-action="${queenBee?.id ? 'inspect-bee' : 'toggle-queen-menu'}" ${queenBee?.id ? `data-bee-id="${esc(queenBee.id)}"` : ''}>
          <span class="hm-member-id">
            ${renderArcadeBeeAvatar({ isQueen: true, active: Boolean(swarm.queen?.active) })}
            <span style="min-width:0">
              <div class="hm-stream-task-title">Queen Bee</div>
              <div class="hm-stream-task-sub">${esc(cleanSummaryText(swarm.queen?.lastSummary) || 'Autonomous orchestrator & final sign-off gate')}</div>
            </span>
          </span>
          <span><span class="hm-mini-chip amber">Orchestrator</span></span>
          <span class="hm-row-model">
            <span class="hm-dot" style="background:${modelDotColor(queenProv?.name, queenProv?.vendor || queenProv?.id)}"></span>
            <span style="overflow:hidden;text-overflow:ellipsis">${esc(queenProv?.name || 'Gemini 4 Neon')}</span>
          </span>
          <span class="mono" style="font-size:11px;color:var(--muted)">≥${wf.targetQualityScore}/10 gate · ${approvedCount} ok</span>
          <span class="hm-row-status ${swarm.queen?.active ? 'working' : 'approved'}">${swarm.queen?.active ? 'Working' : 'Standby'}</span>
          <span class="hm-row-time">${esc(swarm.queen?.active ? fmtElapsed(queenBee?.elapsedSec) : fmtShortClock(swarm.queen?.lastReviewedAt))}</span>
        </button>

        ${filteredWorkers.slice(0, 60).map((b) => {
          const [stCls, stText] = statusDisplay(b, wf.targetQualityScore);
          const roleChip = b.escalatedToAstra
            ? '<span class="hm-mini-chip" style="background:var(--purple-bg);color:var(--purple-text);border-color:var(--purple-border)">Escalator</span>'
            : '<span class="hm-mini-chip">Iterator</span>';
          const triesStr = `${b.solAttempts || 0}/${b.maxSolAttempts || wf.maxSelfLoopTries}${b.escalatedToAstra ? ` · Esc ${b.escalationAttempts || 1}/${b.maxEscalationAttempts || wf.maxEscalationTries}` : ''}`;
          const duration = b.status === 'working' ? fmtElapsed(b.elapsedSec) : fmtCompactDuration(b.elapsedSec);
          return `
            <div class="hm-members-row ${selectedBeeId === b.id ? 'selected' : ''}" tabindex="0" data-action="inspect-bee" data-bee-id="${esc(b.id)}">
              <span class="hm-member-id">
                ${renderWorkerAvatar(b)}
                <span style="min-width:0">
                  <div class="hm-stream-task-title">@${esc(b.id)}</div>
                  <div class="hm-stream-task-sub">${esc(b.title || cleanSummaryText(b.summary) || b.id)}</div>
                </span>
              </span>
              <span>${roleChip}</span>
              <span class="hm-row-model">
                <span class="hm-dot" style="background:${modelDotColor(b.model, b.provider)}"></span>
                ${renderWorkerRunnerBadge(b, usage.providers)}
              </span>
              <span class="mono" style="font-size:11px;color:var(--muted)">${esc(triesStr)}</span>
              <span class="hm-row-status ${stCls}">${esc(stText)}</span>
              <span class="hm-row-time">${esc(duration)}</span>
            </div>`;
        }).join('')}
      </section>
    </div>`;
}

function renderGraphSubView(usage, swarm, nonQueenWorkers, wf) {
  const allowHoneycomb = uiPrefs.honeycombGraph !== false;
  if (allowHoneycomb && graphMode !== 'pipeline') {
    return `
      <div class="hm-stage">
        ${renderHoneycombHiveShell({
          swarm,
          nonQueenWorkers,
          wf,
          graphMode,
          replayRatio: graphReplayRatio,
          replayPlaying: graphReplayPlaying,
          replaySpeed: graphReplaySpeed,
          cleanModelName,
          modelDotColor,
          statusDisplay,
          fmtCompactDuration,
        })}
      </div>`;
  }

  const providers = usage.providers || [];
  const findP = (id, fb) => providers.find((p) => p.id === id)?.name || fb;
  const pQueen = findP(wf.roles.queen, 'Gemini 4 Neon');
  const pIter = findP(wf.roles.worker, 'GPT-6.2-Sol');
  const pEsc = findP(wf.roles.escalation, 'GPT-6.2-Astra');
  const councilIds = wf.roles.councilReviewers || [wf.roles.secondReviewer || 'gemini_carbon'];
  const councilDots = councilIds.slice(0, 6).map((id) => {
    const p = providers.find((x) => x.id === id);
    return modelDotColor(p?.name || id, p?.vendor || id);
  });
  const councilRosterShort = formatCouncilSummary(councilIds, providers, councilIds.length > 3 ? 2 : 3);
  const councilRosterFull = councilIds.map((id) => shortCouncilModelName(providers.find((x) => x.id === id), id)).join(' · ');

  const workingCount = nonQueenWorkers.filter((b) => b.status === 'working').length;
  const escCount = nonQueenWorkers.filter((b) => b.escalatedToAstra).length;
  const secondReviewedCount = nonQueenWorkers.filter((b) => Number.isFinite(b.carbonScore) || neonGate(b, wf.targetQualityScore)[0] === 'approved').length;
  const approvedCount = nonQueenWorkers.filter((b) => neonGate(b, wf.targetQualityScore)[0] === 'approved').length;
  const awaitingCount = nonQueenWorkers.filter((b) => b.needsNeonReview).length;

  // Group workers by round/wave (top 4 most recent rounds)
  const byRound = new Map();
  for (const b of nonQueenWorkers) {
    const r = workerRound(b);
    const key = Number.isFinite(r) ? `Run #${r}` : 'Workspace';
    if (!byRound.has(key)) byRound.set(key, { key, round: Number.isFinite(r) ? r : -1, bees: [] });
    byRound.get(key).bees.push(b);
  }
  const waveGroups = [...byRound.values()]
    .sort((a, b) => b.round - a.round)
    .slice(0, 4);

  return `
    <div class="hm-stage">
      <!-- Interactive 4-Stage Pipeline Flow Topology SVG -->
      <section class="hm-card hm-graph-card" aria-label="Pipeline Flow Topology">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <h2 class="hm-card-title">Pipeline &amp; Quality Gate Topology</h2>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Live routing flow synced with Settings · ${councilIds.length}-Model Council (${esc(councilRosterFull)}) · Target ≥${wf.targetQualityScore}/10</div>
          </div>
          <div style="display:inline-flex;align-items:center;gap:12px;flex-wrap:wrap">
            <div class="hm-graph-legend">
              <span><i class="hm-dot" style="background:var(--green)"></i>Working (${workingCount})</span>
              <span><i class="hm-dot" style="background:var(--purple-text)"></i>Escalated (${escCount})</span>
              <span><i class="hm-dot" style="background:var(--accent)"></i>Reviewing (${awaitingCount})</span>
              <span><i class="hm-dot" style="background:var(--teal)"></i>Approved (${approvedCount})</span>
            </div>
            ${allowHoneycomb ? `
              <div class="hm-prio-seg" role="group" aria-label="Graph visualization mode">
                <button type="button" class="hm-prio-btn ${graphMode === 'hive' ? 'active' : ''}" data-action="graph-mode" data-mode="hive" aria-pressed="${graphMode === 'hive'}">Hive</button>
                <button type="button" class="hm-prio-btn ${graphMode === 'pipeline' ? 'active' : ''}" data-action="graph-mode" data-mode="pipeline" aria-pressed="${graphMode === 'pipeline'}">Pipeline</button>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="hm-graph-svg-wrap">
          <svg class="hm-graph-svg" viewBox="0 0 920 220" role="img" aria-label="Queen Bee to Iterator, Auto-Escalator, ${councilIds.length}-Model Review Council, and Sign-Off graph">
            <defs>
              <marker id="hm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
              </marker>
            </defs>

            <!-- Primary forward edges -->
            <path class="hm-g-edge is-primary" d="M 170 71 C 194 71, 198 71, 218 71" marker-end="url(#hm-arrow)"/>
            <path class="hm-g-edge is-escalate" d="M 386 71 C 410 71, 414 71, 434 71" marker-end="url(#hm-arrow)"/>
            <path class="hm-g-edge" d="M 606 71 C 630 71, 634 71, 654 71" marker-end="url(#hm-arrow)"/>
            <!-- Fast-pass bypass arc: Iterator directly to Review Council -> Ship -->
            <path class="hm-g-edge is-fast" d="M 305 112 C 305 154, 736 154, 736 114" marker-end="url(#hm-arrow)"/>
            <text class="hm-g-edge-lbl" x="520" y="162" text-anchor="middle">Fast-pass ≥${wf.targetQualityScore}/10 skips Auto-Escalator</text>

            <!-- Rework & dispatch feedback arc from Sign-Off back to Queen Bee -->
            <path class="hm-g-edge is-rework" d="M 832 112 C 832 198, 92 198, 92 114" marker-end="url(#hm-arrow)"/>
            <text class="hm-g-edge-lbl" x="462" y="210" text-anchor="middle">Queen Bee sign-off &amp; wave dispatch loop</text>

            <!-- Node 0: Queen Bee Orchestrator -->
            <g class="hm-g-node is-queen" transform="translate(14, 30)">
              <rect width="156" height="82" rx="10"/>
              <text class="hm-g-kicker" x="14" y="22">ORCHESTRATOR</text>
              <text class="hm-g-title" x="14" y="43">Queen Bee</text>
              <text class="hm-g-sub" x="14" y="63">${esc(pQueen.slice(0, 19))}</text>
            </g>

            <!-- Node 1: Iterator -->
            <g class="hm-g-node is-iter" transform="translate(224, 30)">
              <rect width="162" height="82" rx="10"/>
              <text class="hm-g-kicker" x="14" y="22">01 · MAX ${wf.maxSelfLoopTries} TRIES</text>
              <text class="hm-g-title" x="14" y="43">Iterator</text>
              <text class="hm-g-sub" x="14" y="63">${esc(pIter.slice(0, 17))} · ${nonQueenWorkers.length}</text>
            </g>

            <!-- Node 2: Auto-Escalator -->
            <g class="hm-g-node is-esc" transform="translate(440, 30)">
              <rect width="166" height="82" rx="10"/>
              <text class="hm-g-kicker" x="14" y="22">02 · MAX ${wf.maxEscalationTries} TRIES</text>
              <text class="hm-g-title" x="14" y="43">Auto-Escalator</text>
              <text class="hm-g-sub" x="14" y="63">${esc(pEsc.slice(0, 15))} · ${escCount}</text>
            </g>

            <!-- Node 3: Multi-Model Review Council -> Ship -->
            <g class="hm-g-node is-rev" transform="translate(660, 30)">
              <rect width="246" height="82" rx="10"/>
              <text class="hm-g-kicker" x="14" y="22">03 · ${councilIds.length}-MODEL COUNCIL · 04</text>
              ${councilDots.map((col, idx) => `<circle cx="${232 - (councilDots.length - 1 - idx) * 10}" cy="18" r="3.4" style="fill:${col}"/>`).join('')}
              <text class="hm-g-title" x="14" y="43">Review Council → Ship</text>
              <text class="hm-g-sub" x="14" y="63">${esc(councilRosterShort)} · ${approvedCount}/${secondReviewedCount}</text>
            </g>
          </svg>
        </div>
      </section>

      <!-- Interactive Wave Grouping Topology (click any worker node -> opens Inspector Drawer) -->
      <section class="hm-card" aria-label="Wave Worker Topology">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div>
            <h2 class="hm-card-title">Wave &amp; Worker Topology</h2>
            <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Click any worker node to open its full review trail &amp; logs</div>
          </div>
          <span class="mono" style="font-size:11px;color:var(--muted)">${waveGroups.length} recent wave groups</span>
        </div>

        <div class="hm-wave-grid">
          ${waveGroups.map((wg) => `
            <div class="hm-wave-col">
              <div class="hm-wave-col-head">
                <span>${esc(wg.key)}</span>
                <span class="mono" style="font-size:10.5px;color:var(--muted)">${wg.bees.length}</span>
              </div>
              <div class="hm-wave-nodes">
                ${wg.bees.slice(0, 10).map((b) => {
                  const [stCls] = statusDisplay(b, wf.targetQualityScore);
                  const dotCol = stCls === 'working' ? 'var(--green)'
                    : (stCls === 'rework' ? 'var(--red)'
                      : (stCls === 'waiting' ? 'var(--accent)'
                        : (b.escalatedToAstra ? 'var(--purple-text)' : 'var(--teal)')));
                  return `
                    <button class="hm-wave-node ${selectedBeeId === b.id ? 'selected' : ''}" data-action="inspect-bee" data-bee-id="${esc(b.id)}" title="${esc(b.title || b.id)}">
                      <span class="hm-dot" style="background:${dotCol}"></span>
                      <span class="hm-wave-node-copy">
                        <span class="hm-wave-node-title">${esc(b.title || b.id)}</span>
                        <span class="hm-wave-node-sub">${esc(cleanModelName(b.model, b.provider))} · ${esc(fmtCompactDuration(b.elapsedSec))}</span>
                      </span>
                    </button>`;
                }).join('')}
                ${wg.bees.length > 10 ? `<div class="mono" style="font-size:10.5px;color:var(--muted);padding:4px 6px">+${wg.bees.length - 10} more in ${esc(wg.key)}</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>`;
}

function renderOverviewStage(usage, swarm, scopeCounts, nonQueenWorkers, indexMap, meta, solLoop, wf, issueItems, boardEntries) {
  if (projectSubTab === 'board') {
    return renderBoardSubView(boardEntries, usage.providers);
  }
  if (projectSubTab === 'members') {
    return renderMembersSubView(usage, swarm, nonQueenWorkers, wf);
  }
  if (projectSubTab === 'graph') {
    return renderGraphSubView(usage, swarm, nonQueenWorkers, wf);
  }

  const pctExact = scopeCounts.total > 0 ? (scopeCounts.finished / scopeCounts.total) * 100 : 0;
  const pctStr = pctExact === 0 ? '0%' : (pctExact >= 99.95 ? '100%' : `${pctExact.toFixed(1)}%`);

  const carbonVal = Number.isFinite(solLoop.carbonScore)
    ? solLoop.carbonScore
    : nonQueenWorkers.find((b) => Number.isFinite(b.carbonScore))?.carbonScore;
  const neonVal = Number.isFinite(solLoop.neonScore)
    ? solLoop.neonScore
    : nonQueenWorkers.find((b) => Number.isFinite(b.neonScore))?.neonScore;
  const solPassedCount = nonQueenWorkers.filter((b) => !b.escalatedToAstra && b.solScore >= wf.targetQualityScore).length;
  const astraEscalatedCount = nonQueenWorkers.filter((b) => b.escalatedToAstra).length;
  const neonApprovedCount = nonQueenWorkers.filter((b) => neonGate(b, wf.targetQualityScore)[0] === 'approved').length;

  // LIVE SYNC with Settings: render ONLY enabled pipeline KPI columns!
  const kpiCells = [];
  const isSwarm = rolesConfig.orchestrationMode === 'swarm';
  if (!isSwarm && wf.stages.secondReviewer) {
    const councilCount = (wf.roles.councilReviewers || []).length;
    kpiCells.push([councilCount > 1 ? `Council (${councilCount})` : 'Review Council', Number.isFinite(carbonVal) ? `${carbonVal}<span class="hm-kpi-denom">/10</span>` : '—']);
  }
  if (!isSwarm && wf.stages.queenSignoff) {
    kpiCells.push(['Queen Sign-Off', Number.isFinite(neonVal) ? `${neonVal}<span class="hm-kpi-denom">/10</span>` : '—']);
  }
  if (!isSwarm && wf.stages.fastBuilder) {
    kpiCells.push(['Fast passed', String(solPassedCount)]);
  }
  if (!isSwarm && wf.stages.escalation) {
    kpiCells.push(['Escalated', String(astraEscalatedCount)]);
  }
  if (!isSwarm && wf.stages.queenSignoff) {
    kpiCells.push(['Approved', String(neonApprovedCount)]);
  }
  if (kpiCells.length === 0) {
    kpiCells.push(['Completed', String(scopeCounts.finished)], ['Total', String(scopeCounts.total)]);
  }

  const issueCount = issueItems.length;
  const activeWorkersCount = nonQueenWorkers.filter((b) => b.status === 'working' || b.status === 'queued').length;
  const verifiedCount = nonQueenWorkers.filter((b) => neonGate(b, wf.targetQualityScore)[0] === 'approved').length;
  const resolvedFilter = workerFilter || 'all';
  const filtered = resolvedFilter !== 'all' || runFilter !== 'all' || Boolean(workerSearch.trim());
  const visibleWorkers = nonQueenWorkers.filter((b) => matchesWorker(b, resolvedFilter, wf.targetQualityScore));
  const runningWorkers = nonQueenWorkers.filter((b) => b.status === 'working');
  const showProjectTags = false;
  const goalTitle = meta.heroTitle;
  const goalSub = cleanSummaryText(swarm.header?.subtitle) || meta.stageSub;

  return `
    <div class="hm-stage">
      <!-- Unified GOAL + KPI Summary Card (1:1 Mockup #2 Architecture) -->
      <section class="hm-goal-kpi-card" aria-label="Goal and quality summary">
        <div class="hm-goal-top">
          <div class="hm-goal-kicker">GOAL</div>
          <h2 class="hm-goal-title">${esc(goalTitle)}</h2>
          <div class="hm-goal-sub">${esc(goalSub)}</div>
        </div>
        <div class="hm-goal-metrics">
          <div class="hm-goal-prog-col">
            <div class="hm-goal-prog-head">${scopeCounts.finished} of ${scopeCounts.total} tasks done (${pctStr})</div>
            <div class="hm-goal-prog-meta">
              <span>${scopeCounts.working} running</span>
              <span>·</span>
              <button type="button" class="hm-inline-issues-btn ${issueCount > 0 ? 'has-issues' : ''}" data-action="open-issues-drawer"
                      title="${issueCount > 0 ? `Inspect ${issueCount} failed or stopped workers` : 'Zero failed/stopped workers — click to inspect review queue'}">
                ${issueCount} ${issueCount === 1 ? 'issue' : 'issues'}
              </button>
              ${scopeCounts.awaitingNeonReview > 0 ? `<span>·</span><span style="color:var(--accent-text)">${scopeCounts.awaitingNeonReview} in review</span>` : ''}
            </div>
            <div class="hm-progress-track" role="progressbar" aria-valuenow="${Math.round(pctExact)}" aria-valuemin="0" aria-valuemax="100">
              <div class="hm-progress-fill" style="width:${Math.min(100, Math.max(0, pctExact)).toFixed(1)}%"></div>
            </div>
          </div>

          <div class="hm-goal-kpis" style="--kpi-cols:${kpiCells.length}" aria-label="Quality gate summary">
            ${kpiCells.map(([label, valHtml]) => `
              <div class="hm-goal-kpi-cell">
                <span class="hm-kpi-label">${esc(label)}</span>
                <span class="hm-kpi-value">${valHtml}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </section>

      <!-- Compact Interactive Queen Bee Status Bar + Model Switcher Popover -->
      ${renderQueenStrip(usage, swarm, wf)}

      <!-- Running (N) Live Card Strip (shown whenever N > 0, hidden cleanly when 0) -->
      ${renderRunningStrip(runningWorkers, indexMap, wf)}

      <!-- Task Stream Table (Header + Inline Filter Tabs + Run Popover + Search + Structured Rows or Compact Bee Cards) -->
      <section class="hm-stream-section" aria-label="Task Stream Table">
        <div class="hm-section-heading">Task Stream Table</div>
        ${renderFilterBar(meta, resolvedFilter, { total: nonQueenWorkers.length, active: activeWorkersCount, escalated: astraEscalatedCount, verified: verifiedCount, issues: issueCount })}
        ${uiPrefs.workerBoardStyle === 'cards'
          ? renderCompactBeeCards({
              workers: visibleWorkers,
              targetScore: wf.targetQualityScore,
              selectedBeeId,
              wf,
              esc,
              renderLivingBeeSvg,
              beeRoleVariant,
              renderRunnerBadge: (bee) => renderWorkerRunnerBadge(bee, usage.providers),
              modelDotColor,
              statusDisplay,
              fmtElapsed,
              fmtCompactDuration,
            })
          : renderWorkerTable(visibleWorkers, indexMap, overviewShowAll || filtered, 'toggle-overview-all', 25, wf.targetQualityScore, showProjectTags, resolvedFilter, usage.providers)}
      </section>
    </div>`;
}

// --- Overview Right Rail (Clean 3-Provider Summary Chips + Lean Active Roster + Review Queue — ZERO Week Pace Clutter!) ---
function renderRightRail(usage, reviewQueue) {
  const allProviders = usage.providers || [];
  // Keep right rail clean: hide hidden or uninstalled providers while leaving all SAVE locks untouched & editable in Models & quota!
  const providers = allProviders.filter((p) =>
    !p.hidden &&
    p.installed !== false &&
    !/(?:^|[-_.\s])mythos(?:[-_.\s\d]|$)/i.test(String(p.modelId || p.name || '')));
  const codex = allProviders.find((p) => p.id === 'codex');
  const claude = allProviders.find((p) => p.id === 'claude');
  const codexWk = typeof codex?.weeklyPct === 'number' ? codex.weeklyPct : null;
  const codex5h = typeof codex?.fiveHourPct === 'number' ? codex.fiveHourPct : null;
  const claudeWk = typeof claude?.weeklyPct === 'number' ? claude.weeklyPct : null;
  const claude5h = typeof claude?.fiveHourPct === 'number' ? claude.fiveHourPct : null;

  return `
    <aside class="hm-rail" aria-label="Model routing and review queue">
      <section class="hm-rail-section">
        <div class="hm-rail-head">
          <h2 class="hm-rail-title">Model routing &amp; quota</h2>
        </div>

        <div class="hm-prov-summary">
          <div class="hm-prov-stat">
            <span class="hm-prov-stat-top"><span class="hm-dot" style="background:var(--dot-codex)"></span>Codex</span>
            <span class="hm-prov-stat-sub">${codexWk !== null ? `${Math.round(codexWk)}%` : 'n/a'} · 5h ${codex5h !== null ? `${Math.round(codex5h)}%` : '--'}</span>
          </div>
          <div class="hm-prov-stat">
            <span class="hm-prov-stat-top"><span class="hm-dot" style="background:var(--dot-claude)"></span>Claude</span>
            <span class="hm-prov-stat-sub">${claudeWk !== null ? `${Math.round(claudeWk)}%` : 'n/a'} · 5h ${claude5h !== null ? `${Math.round(claude5h)}%` : '--'}</span>
          </div>
          <div class="hm-prov-stat">
            <span class="hm-prov-stat-top"><span class="hm-dot" style="background:var(--dot-gemini)"></span>Gemini</span>
            <span class="hm-prov-stat-sub">Built-in</span>
          </div>
        </div>

        <div class="hm-model-list">
          ${providers.map((p) => {
            const dotColor = modelDotColor(p.name, p.vendor || p.id);
            const isPriority = p.priority === 'BURN';
            const isSave = p.priority === 'SAVE';
            const isUnavailable = p.installed === false;
            const hasLivePct = !p.switchOnly && typeof p.weeklyPct === 'number';
            const barWidth = hasLivePct
              ? Math.min(100, Math.max(0, p.weeklyPct))
              : (isUnavailable ? 0 : (isSave ? 24 : 70));
            const fillClass = p.quotaCapped
              ? 'capped'
              : (hasLivePct && p.weeklyPct >= 80 ? 'warn' : (p.switchOnly ? (isSave ? 'locked' : 'builtin') : ''));
            const badgeHtml = isPriority
              ? '<span class="hm-rail-prio-badge is-priority">Priority</span>'
              : (isSave
                ? `<span class="hm-rail-prio-badge is-save">${p.switchOnly ? 'Locked' : 'Save'}</span>`
                : '');
            const quotaText = hasLivePct
              ? `${Math.round(p.weeklyPct)}%`
              : (isUnavailable ? 'Offline' : 'Built-in');
            const roleHints = getModelRoleTags(usage, p.id).map(({ label }) => label);
            const tooltip = [
              p.modelLabel,
              roleHints.length ? `Roles: ${roleHints.join(', ')}` : '',
              !p.switchOnly ? `Weekly ${typeof p.weeklyPct === 'number' ? `${p.weeklyPct.toFixed(1)}%` : 'n/a'} · 5h ${typeof p.fiveHourPct === 'number' ? `${p.fiveHourPct.toFixed(0)}%` : '--'}` : p.cliLabel,
              'Manage priorities in Models & quota',
            ].filter(Boolean).join(' · ');

            return `
              <div class="hm-model-row ${isUnavailable && isSave ? 'is-dimmed' : ''}" title="${esc(tooltip)}">
                <div class="hm-model-top">
                  <span class="hm-model-name">
                    <span class="hm-dot" style="background:${dotColor}"></span>
                    <span style="overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</span>
                  </span>
                  <span class="hm-rail-meta-right">
                    ${badgeHtml}
                    <span class="hm-model-quota ${p.quotaCapped ? 'capped' : ''}">${esc(quotaText)}</span>
                  </span>
                </div>
                <div class="hm-model-bar-row">
                  <div class="hm-model-track">
                    <div class="hm-model-fill ${fillClass}" style="width:${barWidth}%"></div>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>

        <button type="button" class="hm-rail-manage-btn" data-action="nav" data-nav="models">
          <span>Manage models</span>
          <span aria-hidden="true">→</span>
        </button>
      </section>

      <section class="hm-rail-section">
        <div class="hm-rail-head">
          <h2 class="hm-rail-title">Queen Bee queue</h2>
          <span class="hm-nav-badge ${reviewQueue.length > 0 ? 'amber' : ''}">${reviewQueue.length}</span>
        </div>

        <div class="hm-rail-queue" data-scroll="queue">
          ${reviewQueue.length ? reviewQueue.map((bee) => `
            <button class="hm-rail-queue-item ${selectedBeeId === bee.id ? 'selected' : ''} ${shimmerRowId === bee.id ? 'is-shimmer-row' : ''}" data-action="inspect-bee" data-bee-id="${esc(bee.id)}" title="${esc(bee.title || bee.id)}">
              <span class="hm-rail-queue-title">${esc(bee.title || bee.id)}</span>
              <span class="hm-chevron" aria-hidden="true">›</span>
            </button>
          `).join('') : '<div style="font-size:12px;color:var(--muted);padding:8px 0">Orchestrator queue clear.</div>'}
        </div>
      </section>
    </aside>`;
}

// --- Models & Quota Tab ---
function renderModelsView(usage, wf) {
  const pace = usage.pace;
  const allProviders = usage.providers || [];
  const providers = allProviders.filter((p) => !p.hidden);
  const councilIds = wf?.roles?.councilReviewers || [wf?.roles?.secondReviewer || 'gemini_carbon'];
  const councilSummary = formatCouncilSummary(councilIds, allProviders, 3);
  const councilDotsHtml = councilIds.slice(0, 5).map((id) => {
    const cp = allProviders.find((x) => x.id === id);
    return `<span class="hm-dot" style="background:${modelDotColor(cp?.name || id, cp?.vendor || id)}"></span>`;
  }).join('');
  const codex = allProviders.find((p) => p.id === 'codex');
  const claude = allProviders.find((p) => p.id === 'claude');
  const gemini = allProviders.find((p) => p.id === 'gemini');
  const geminiCarbon = allProviders.find((p) => p.id === 'gemini_carbon');

  const codexWk = typeof codex?.weeklyPct === 'number' ? codex.weeklyPct : null;
  const claudeWk = typeof claude?.weeklyPct === 'number' ? claude.weeklyPct : null;
  const codex5h = typeof codex?.fiveHourPct === 'number' ? codex.fiveHourPct : null;
  const claude5h = typeof claude?.fiveHourPct === 'number' ? claude.fiveHourPct : null;
  const geminiReady = gemini?.priority !== 'SAVE' || geminiCarbon?.priority !== 'SAVE';
  const paceLeftPct = Math.min(99, Math.max(1, pace.pacePct));

  const routeChip = (roleLabel, route) => {
    if (!route?.ok) {
      return `<span class="hm-route-chip red"><span class="hm-dot" style="background:var(--red)"></span>${roleLabel} → Blocked</span>`;
    }
    const dotColor = modelDotColor(route.name, route.provider);
    const cls = (route.provider === 'codex' || route.provider === 'codex_sol') ? 'teal' : '';
    return `<span class="hm-route-chip ${cls}"><span class="hm-dot" style="background:${dotColor}"></span>${roleLabel} → ${esc(route.name)}</span>`;
  };

  const providerSubtitle = (p) => {
    if (p.id === 'gemini') return 'Built-in · Reasoning';
    if (p.id === 'gemini_carbon') return 'Built-in';
    if (p.id === 'codex' || p.id === 'codex_sol') return 'Codex / GPT Pro';
    if (p.id === 'claude') return 'Claude Code';
    if (p.id === 'gclaude') return p.priority === 'SAVE' ? 'Restricted' : 'Built-in · Switch only';
    if (p.id === 'fable') return p.installed === false ? 'CLI not detected' : 'Claude Code';
    return p.modelLabel || p.cliLabel || '';
  };

  const findExistingForCatalog = (m) => allProviders.find((p) => p.id === m.builtinId) || allProviders.find((p) =>
    p.name.toLowerCase() === m.name.toLowerCase() ||
    (p.modelId && p.modelId.toLowerCase() === m.modelId.toLowerCase()));
  const catalogIds = new Set(MODEL_CATALOG.flatMap((group) => group.models.map((m) => m.builtinId)));
  const otherBuiltIns = allProviders.filter((p) => !p.isCustom && !catalogIds.has(p.id));
  const catalog = otherBuiltIns.length ? [...MODEL_CATALOG, {
    vendorTitle: 'Other built-in models',
    dot: 'var(--accent)',
    models: otherBuiltIns.map((p) => ({ ...p, builtinId: p.id, modelId: p.modelId || p.modelLabel || p.id })),
  }] : MODEL_CATALOG;

  const codexPoolNames = providers
    .filter((p) => p.id === 'codex' || p.id === 'codex_sol' || p.quotaPool === 'codex')
    .map((p) => p.name);
  const claudePoolNames = providers
    .filter((p) => p.id === 'claude' || p.quotaPool === 'claude')
    .map((p) => p.name);
  const geminiPoolNames = providers
    .filter((p) => p.id === 'gemini' || p.id === 'gemini_carbon' || p.vendor === 'gemini')
    .map((p) => p.name);
  const resetSchedule = pace.weekLabel || 'Mon 10:00';
  const geminiRoles = [...new Set([gemini, geminiCarbon].filter(Boolean)
    .flatMap((provider) => getModelRoleTags(usage, provider.id).map(({ label }) => label)))];

  return `
    <div class="hm-stage">
      <!-- 3 Provider Quota Pool Cards ONLY (rich bottom details + embedded vertical pace marker) -->
      <section class="hm-mq-top4" aria-label="Provider quota pools">
        <div class="hm-mq-card" title="Weekly pace target: ${pace.pacePct.toFixed(1)}% (${pace.elapsedDays}d / 7d)">
          <div class="hm-mq-card-head">
            <span style="display:inline-flex;align-items:center;gap:7px"><span class="hm-dot" style="background:var(--dot-codex)"></span>Codex / GPT Pro</span>
            <span class="mono" style="font-size:10.5px;color:var(--muted);font-weight:500">Pace ${pace.pacePct.toFixed(0)}%</span>
          </div>
          <div class="hm-mq-track">
            <div class="hm-mq-track-fill" style="width:${codexWk !== null ? Math.min(100, codexWk) : 0}%;background:var(--dot-codex)"></div>
            <div class="hm-mq-track-pace" style="left:${paceLeftPct}%"></div>
          </div>
          <div class="hm-mq-sub">Weekly ${codexWk !== null ? `${Math.round(codexWk)}%` : 'n/a'} · 5h window ${codex5h !== null ? `${Math.round(codex5h)}%` : '--'} · Resets ${esc(resetSchedule)}</div>
          <div class="hm-mq-sub" style="opacity:0.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(codexPoolNames.join(', '))}">Active: ${esc(codexPoolNames.join(', ') || 'None enabled')}</div>
        </div>

        <div class="hm-mq-card" title="Weekly pace target: ${pace.pacePct.toFixed(1)}% (${pace.elapsedDays}d / 7d)">
          <div class="hm-mq-card-head">
            <span style="display:inline-flex;align-items:center;gap:7px"><span class="hm-dot" style="background:var(--dot-claude)"></span>Claude Code</span>
            <span class="mono" style="font-size:10.5px;color:var(--muted);font-weight:500">Pace ${pace.pacePct.toFixed(0)}%</span>
          </div>
          <div class="hm-mq-track">
            <div class="hm-mq-track-fill" style="width:${claudeWk !== null ? Math.min(100, claudeWk) : 0}%;background:var(--dot-claude)"></div>
            <div class="hm-mq-track-pace" style="left:${paceLeftPct}%"></div>
          </div>
          <div class="hm-mq-sub">Weekly ${claudeWk !== null ? `${Math.round(claudeWk)}%` : 'n/a'} · 5h window ${claude5h !== null ? `${Math.round(claude5h)}%` : '--'} · Resets ${esc(resetSchedule)}</div>
          <div class="hm-mq-sub" style="opacity:0.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(claudePoolNames.join(', '))}">Active: ${esc(claudePoolNames.join(', ') || 'None enabled')}</div>
        </div>

        <div class="hm-mq-card">
          <div class="hm-mq-card-head">
            <span style="display:inline-flex;align-items:center;gap:7px"><span class="hm-dot" style="background:var(--dot-gemini)"></span>Gemini</span>
            <span class="mono" style="font-size:10.5px;color:var(--muted);font-weight:500">Built-in</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px"><span class="hm-dot" style="background:${geminiReady ? 'var(--dot-gemini)' : 'var(--muted-2)'}"></span><span class="hm-mq-sub">${geminiReady ? `Built-in · Ready${geminiRoles.length ? ` · Roles: ${geminiRoles.join(', ')}` : ''}` : 'Locked (Save)'}</span></div>
          <div class="hm-mq-sub" style="opacity:0.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(geminiPoolNames.join(', '))}">Active: ${esc(geminiPoolNames.join(', ') || 'None enabled')}</div>
        </div>
      </section>

      <section class="hm-routing-bar" aria-label="Live active routing">
        <div class="hm-routing-left">
          <span class="hm-routing-label">Live active routing</span>
          ${routeChip('Worker', usage.routes?.worker)}
          ${routeChip('Queen Bee', usage.routes?.head)}
          <span class="hm-route-chip" title="Pipeline Step 3 Review Council: ${esc(councilIds.map((id) => allProviders.find((x) => x.id === id)?.name || id).join(', '))}">
            <span class="hm-council-dots-stack">${councilDotsHtml}</span>
            <span>Council (${councilIds.length}) → ${esc(councilSummary)}</span>
          </span>
        </div>
        <span class="hm-save-lock-badge" ${tipAttrs('Strict Save Lock', 'Any provider switched to Save is hard-locked across the router, Queen Bee picker, and CLI tools — HiveMind will NEVER spend its quota, even under Full Send.')}>
          ${ICONS.shield}
          <span>Strict Save Lock · Enabled</span>
        </span>
      </section>

      <!-- Active Roster Toolbar (Show available models toggle + Sync CLI Models + Custom) -->
      <section class="hm-mq-table-bar">
        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">
          <h2 class="hm-card-title" style="font-size:13.5px">Active Roster (${providers.length})</h2>
          ${modelsActionStatus ? `<span class="mono" style="font-size:11px;color:var(--accent-text)" role="status">${esc(modelsActionStatus)}</span>` : ''}
        </div>
        <div class="hm-actions-group">
          <button class="hm-avail-toggle-pill ${showAvailableModels ? 'is-on' : ''}" data-action="toggle-available-models" aria-pressed="${showAvailableModels}"
                  ${tipAttrs('Show Available Models', 'Expand or collapse the catalog of Anthropic/Claude, OpenAI/Codex, and Google/Gemini models to enable or hide them from your active roster.')}>
            <span class="hm-dot" style="width:6px;height:6px;background:${showAvailableModels ? 'var(--accent)' : 'var(--muted-2)'}"></span>
            <span>Show available models</span>
          </button>
          <button class="hm-btn" data-action="discover-models" ${busy ? 'disabled' : ''}
                  ${tipAttrs('Sync CLI Models', 'Read-only scan of your local Codex, Claude, and Gemini CLI configs (including custom env paths & models_cache.json) to detect installed models.')}>
            ${ICONS.refresh}
            <span>Sync CLI Models</span>
          </button>
          <button class="hm-btn primary" data-action="toggle-add-model" ${busy ? 'disabled' : ''}
                  ${tipAttrs('Add Custom / Local Model', 'Connect Ollama, LM Studio, llama.cpp, or vLLM in one click via localhost scan, or register any custom CLI model ID.')}>
            ${ICONS.plus}
            <span>Custom</span>
          </button>
        </div>
      </section>

      <!-- Local CLI Model Discovery Banner -->
      ${discoveredModels !== null ? `
        <section class="hm-discover-strip" aria-label="Discovered local CLI models">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <strong style="font-size:12px;color:var(--text)">Local CLI Discovery (${discoveredModels.length} found)</strong>
            <button class="hm-icon-btn" style="width:24px;height:24px" data-action="close-discover" aria-label="Dismiss discovery">${ICONS.close}</button>
          </div>
          ${discoveredModels.length ? `
            <div class="hm-discover-chips">
              ${discoveredModels.map((m) => `
                <button class="hm-discover-chip" data-action="quick-add-model"
                        data-name="${esc(m.name)}" data-model-id="${esc(m.modelId)}" data-vendor="${esc(m.vendor)}"
                        data-cli="${esc(m.cliDriver)}" data-pool="${esc(m.quotaPool)}" data-effort="${esc(m.effort)}"
                        ${m.alreadyAdded || busy ? 'disabled' : ''}>
                  <span class="hm-dot" style="background:${modelDotColor(m.name, m.vendor)}"></span>
                  <span>${esc(m.name)}</span>
                  <span class="mono" style="font-size:10px;color:var(--muted)">${esc(m.source)}</span>
                  <span style="color:var(--accent-text);font-weight:650">${m.alreadyAdded ? 'Added' : '+ Add'}</span>
                </button>
              `).join('')}
            </div>
          ` : '<span style="font-size:11.5px;color:var(--text-soft)">All models referenced in ~/.codex, ~/.claude, and ~/.gemini are already tracked.</span>'}
        </section>
      ` : ''}

      <!-- Expandable + Custom Model Form (One-Click Local Presets + Scan Local Models!) -->
      ${addModelPanelOpen ? (() => {
        const activePreset = LOCAL_CONNECT_PRESETS.find((p) => p.id === customPreset) || LOCAL_CONNECT_PRESETS[0];
        const isLocalMode = activePreset.isLocal;
        return `
        <section class="hm-add-panel" aria-label="Add custom model">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <strong style="font-size:12.5px;color:var(--text)">Add Custom Model</strong>
              <div style="font-size:11px;color:var(--muted)">Connect a local model server in one click or register a custom CLI model ID</div>
            </div>
            <button class="hm-icon-btn" style="width:26px;height:26px" data-action="toggle-add-model" aria-label="Close Add Custom Model panel">${ICONS.close}</button>
          </div>

          <div style="display:flex;flex-direction:column;gap:6px">
            <span class="hm-preset-kicker">What are you connecting?</span>
            <div class="hm-preset-row" role="radiogroup" aria-label="Connection preset">
              ${LOCAL_CONNECT_PRESETS.map((pr) => `
                <button type="button" class="hm-preset-btn ${customPreset === pr.id ? 'active' : ''}"
                        role="radio" aria-checked="${customPreset === pr.id}"
                        data-action="select-custom-preset" data-preset="${pr.id}">
                  <span class="hm-preset-name">${esc(pr.name)}</span>
                  <span class="hm-preset-port">${esc(pr.portHint)}</span>
                </button>
              `).join('')}
            </div>
          </div>

          ${isLocalMode ? `
            <div class="hm-role-field">
              <label class="hm-field-label" for="cm-endpoint">${esc(activePreset.name)} Endpoint URL</label>
              <div class="hm-endpoint-scan-row">
                <input id="cm-endpoint" class="hm-project-input" style="height:32px" type="text" value="${esc(customModelEndpoint)}" placeholder="${esc(activePreset.endpoint)}">
                <button type="button" class="hm-btn primary" style="height:32px" data-action="scan-local-models" ${busy || localProbeState?.scanning ? 'disabled' : ''}>
                  ${ICONS.refresh}
                  <span>${localProbeState?.scanning ? 'Scanning…' : 'Scan Local Models'}</span>
                </button>
              </div>
              <div style="font-size:11px;color:var(--muted)">Probes localhost directly to list your downloaded ${esc(activePreset.name)} models for 1-click add.</div>
            </div>

            ${localProbeState && !localProbeState.scanning ? `
              <div class="hm-local-probe-box ${localProbeState.reachable && (localProbeState.models?.length || 0) > 0 ? 'is-ok' : 'is-warn'}" role="status">
                <div style="font-size:11.5px;font-weight:600;color:var(--text)">${esc(localProbeState.message)}</div>
                ${(localProbeState.models || []).length > 0 ? `
                  <div class="hm-discover-chips">
                    ${localProbeState.models.map((m) => `
                      <button type="button" class="hm-discover-chip"
                              data-action="quick-add-local-model"
                              data-name="${esc(m.name)}"
                              data-model-id="${esc(m.modelId)}"
                              data-endpoint="${esc(localProbeState.endpointUrl || customModelEndpoint)}"
                              ${m.alreadyAdded || busy ? 'disabled' : ''}>
                        <span class="hm-dot" style="background:var(--teal)"></span>
                        <span>${esc(m.name)}</span>
                        ${m.detail ? `<span class="mono" style="font-size:10px;color:var(--muted)">${esc(m.detail)}</span>` : ''}
                        <span style="color:var(--accent-text);font-weight:650">${m.alreadyAdded ? 'Added ✓' : '+ Add'}</span>
                      </button>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            ` : ''}

            <div class="hm-custom-form-grid">
              <div class="hm-role-field">
                <label class="hm-field-label" for="cm-name">Model Name <span style="font-weight:400;color:var(--muted)">(manual add)</span></label>
                <input id="cm-name" class="hm-project-input" style="height:32px" type="text" value="${esc(customModelName)}" placeholder="e.g. Gemma 5 Local">
              </div>
              <div class="hm-role-field">
                <label class="hm-field-label" for="cm-id">Exact Model ID <span style="font-weight:400;color:var(--muted)">(optional)</span></label>
                <input id="cm-id" class="hm-project-input" style="height:32px" type="text" value="${esc(customModelId)}" placeholder="e.g. gemma5:latest">
              </div>
            </div>
          ` : `
            <div class="hm-custom-form-grid">
              <div class="hm-role-field">
                <label class="hm-field-label" for="cm-name">Display Name</label>
                <input id="cm-name" class="hm-project-input" style="height:32px" type="text" value="${esc(customModelName)}" placeholder="e.g. Claude Sonnet 5.5">
              </div>
              <div class="hm-role-field">
                <label class="hm-field-label" for="cm-id">Exact Model ID</label>
                <input id="cm-id" class="hm-project-input" style="height:32px" type="text" value="${esc(customModelId)}" placeholder="e.g. claude-sonnet-5-5">
              </div>
              <div class="hm-role-field">
                <label class="hm-field-label">Vendor / CLI Driver</label>
                ${renderCustomDropdown({
                  id: 'cm-vendor',
                  className: 'is-form',
                  label: ({ claude: 'Anthropic / Claude', codex: 'OpenAI / Codex', gemini: 'Google / Gemini', custom: 'Custom Provider' })[customModelVendor] || 'Custom Provider',
                  ariaLabel: 'Vendor Family',
                  onSelectAction: 'cm-field',
                  extraData: { field: 'vendor' },
                  options: [
                    { value: 'claude', label: 'Anthropic / Claude', dotColor: 'var(--dot-claude)', selected: customModelVendor === 'claude' },
                    { value: 'codex', label: 'OpenAI / Codex', dotColor: 'var(--dot-codex)', selected: customModelVendor === 'codex' },
                    { value: 'gemini', label: 'Google / Gemini', dotColor: 'var(--dot-gemini)', selected: customModelVendor === 'gemini' },
                    { value: 'custom', label: 'Custom Provider', dotColor: 'var(--purple-text)', selected: customModelVendor === 'custom' },
                  ],
                })}
              </div>
              <div class="hm-role-field">
                <label class="hm-field-label">Quota Pool</label>
                ${renderCustomDropdown({
                  id: 'cm-pool',
                  className: 'is-form',
                  label: ({ claude: 'Shares Claude Quota', codex: 'Shares Codex Quota', 'switch-only': 'Switch-Only / Built-in' })[customModelPool] || 'Switch-Only / Built-in',
                  ariaLabel: 'Quota Pool',
                  onSelectAction: 'cm-field',
                  extraData: { field: 'pool' },
                  options: [
                    { value: 'claude', label: 'Shares Claude Quota', selected: customModelPool === 'claude' },
                    { value: 'codex', label: 'Shares Codex Quota', selected: customModelPool === 'codex' },
                    { value: 'switch-only', label: 'Switch-Only / Built-in', selected: customModelPool === 'switch-only' },
                  ],
                })}
              </div>
            </div>
          `}

          <div style="display:flex;justify-content:flex-end;gap:8px">
            <button type="button" class="hm-btn" data-action="toggle-add-model">Cancel</button>
            <button type="button" class="hm-btn primary" data-action="submit-custom-model" ${busy ? 'disabled' : ''}>Save Model</button>
          </div>
        </section>`;
      })() : ''}

      <!-- Visible Available Models Catalog (Grouped by Anthropic/Claude, OpenAI/GPT, Google/Gemini with Enable / Hide switches!) -->
      ${showAvailableModels ? `
        <section class="hm-avail-section" aria-label="Available Models Catalog">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div>
              <h3 class="hm-card-title" style="font-size:13px">Available Models</h3>
              <div style="font-size:11px;color:var(--muted);margin-top:2px">Enable or hide models in your active roster &amp; Overview right rail</div>
            </div>
            <span class="mono" style="font-size:11px;color:var(--muted)">${providers.length} active</span>
          </div>
          <div class="hm-catalog-grid">
            ${catalog.map((group) => `
              <div class="hm-catalog-col">
                <div class="hm-catalog-head"><span class="hm-dot" style="background:${group.dot}"></span>${esc(group.vendorTitle)}</div>
                ${group.models.map((m) => {
                  const existing = findExistingForCatalog(m);
                  const isEnabled = Boolean(existing && !existing.hidden);
                  return `
                    <div class="hm-avail-row ${isEnabled ? '' : 'is-hidden-item'}">
                      <div style="min-width:0">
                        <div class="hm-avail-name">${esc(m.name)}</div>
                        <div class="hm-avail-sub">${esc(m.modelId)}</div>
                      </div>
                      <button class="hm-avail-switch-btn ${isEnabled ? 'is-enabled' : ''}"
                              data-action="toggle-catalog-model"
                              data-existing-id="${esc(existing?.id || '')}"
                              data-is-custom="${existing?.isCustom ? '1' : '0'}"
                              data-is-enabled="${isEnabled ? '1' : '0'}"
                              data-name="${esc(m.name)}" data-model-id="${esc(m.modelId)}" data-vendor="${esc(group.vendor)}"
                              data-cli="${esc(m.cliDriver)}" data-pool="${esc(m.quotaPool)}" data-effort="${esc(m.effort)}"
                              aria-pressed="${isEnabled}" ${busy ? 'disabled' : ''}>
                        ${isEnabled ? 'Enabled' : 'Enable'}
                      </button>
                    </div>`;
                }).join('')}
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <!-- Inline Zero-Anxiety Confirmation Banner for Local Reset Tracker -->
      ${pendingResetConfirm ? `
        <section class="hm-reset-confirm" role="alertdialog" aria-label="Confirm local reset tracking">
          <span><strong>Mark vendor reset as used for ${esc(pendingResetConfirm.providerName)} this week?</strong> <span style="color:var(--text-soft)">(Local tracker only — does not change your external account)</span></span>
          <div class="hm-actions-group">
            <button class="hm-btn" data-action="cancel-reset-confirm">Cancel</button>
            <button class="hm-btn primary" data-action="confirm-reset-used" data-provider="${esc(pendingResetConfirm.providerId)}" ${busy ? 'disabled' : ''}>Mark used</button>
          </div>
        </section>
      ` : ''}

      <section class="hm-table-wrap" aria-label="Provider routing table" data-scroll="provider-routing">
        <table class="hm-prov-table">
          <thead>
            <tr>
              <th>Model</th>
              <th>Weekly Quota</th>
              <th>5h Window</th>
              <th><span style="display:inline-flex;align-items:center;gap:5px">Routing Priority ${renderInfoTip('Routing Priority', '• **Priority** — Actively drains this provider\'s quota first.\n• **Auto** — Rotates automatically in balanced order.\n• **Save** — Hard-locked; HiveMind will never spend quota here.')}</span></th>
              <th><span style="display:inline-flex;align-items:center;gap:5px">Reset tracked ${renderInfoTip('Reset tracked (Local Tracker Only)', 'Local pace tracker only — HiveMind never triggers resets on your Claude or ChatGPT account. Use any reset directly in the vendor app, then mark it here so weekly pace tracking stays accurate.')}</span></th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${providers.map((p) => {
              const dotColor = modelDotColor(p.name, p.vendor || p.id);
              const isSave = p.priority === 'SAVE';
              const isUnavailable = p.installed === false;
              const isLockedRow = isUnavailable || (p.switchOnly && isSave);
              const hasLive = !p.switchOnly && typeof p.weeklyPct === 'number';

              const displayName = isUnavailable
                ? `${p.name} [UNAVAILABLE]`
                : (p.id === 'gclaude' && isSave ? `${p.name} [LOCKED]` : p.name);

              const barWidth = hasLive
                ? Math.min(100, Math.max(0, p.weeklyPct))
                : (isLockedRow ? 0 : 100);
              const barCls = p.quotaCapped
                ? 'capped'
                : (hasLive && p.weeklyPct >= 80 ? 'warn' : (p.switchOnly && !isLockedRow ? 'builtin-grad' : ''));
              const quotaLabel = hasLive
                ? `${Math.round(p.weeklyPct)}% quota`
                : (isUnavailable ? 'Unavailable' : (isSave ? 'Locked' : (p.isCustom ? 'Switch-only' : 'Built-in')));

              const fiveHourLabel = !p.switchOnly
                ? (typeof p.fiveHourPct === 'number' ? `${Math.round(p.fiveHourPct)}% 5h` : '-- 5h')
                : (isUnavailable ? 'Unavailable' : (isSave ? 'Locked' : '0% 5h'));

              const resetUsed = Boolean(p.resetUsed);
              const resetTip = resetUsed
                ? 'Marked as used this week (local tracker only) — click to clear'
                : 'Not marked used (local tracker only — never modifies your external account)';

              return `
                <tr class="${isLockedRow ? 'is-dimmed' : ''}">
                  <td>
                    <div class="hm-pt-model">
                      <span class="hm-dot" style="background:${dotColor}"></span>
                      <div>
                        <div class="hm-pt-model-name" style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <span>${esc(displayName)}</span>
                          ${p.isCustom ? '<span class="hm-mini-chip" style="font-size:9.5px;padding:0 5px">Custom</span>' : ''}
                          ${getModelRoleTags(usage, p.id).map(({ label, tone }) =>
                            `<span class="hm-mini-chip ${tone}" style="font-size:9.5px;padding:0 5px">${esc(label)}</span>`
                          ).join('')}
                        </div>
                        <div class="hm-pt-model-sub">${esc(providerSubtitle(p))}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div class="hm-pt-quota" title="${!p.switchOnly && p.weeklyResetIn ? `Resets in ${p.weeklyResetIn}` : esc(p.modelLabel)}">
                      <div class="hm-pt-bar"><div class="hm-pt-bar-fill ${barCls}" style="width:${barWidth}%"></div></div>
                      <span class="hm-pt-qtxt" style="${p.quotaCapped ? 'color:var(--red-text);font-weight:650' : ''}">${esc(quotaLabel)}</span>
                    </div>
                  </td>
                  <td class="num" style="font-size:12px;color:${isLockedRow ? 'var(--muted)' : 'var(--text-soft)'};white-space:nowrap">${esc(fiveHourLabel)}</td>
                  <td>
                    <div class="hm-prio-seg" role="group" aria-label="${esc(p.name)} routing priority">
                      ${PRIORITY_META.map(([mode, label, tip]) => `
                        <button class="hm-prio-btn ${p.priority === mode ? `active ${isUnavailable && mode === 'SAVE' ? 'is-save-muted' : ''}` : ''}"
                                data-action="priority" data-provider="${esc(p.id)}" data-priority="${mode}"
                                aria-pressed="${p.priority === mode}" ${tipAttrs(`${label} Priority`, tip)} ${busy ? 'disabled' : ''}>${label}</button>
                      `).join('')}
                    </div>
                  </td>
                  <td>
                    <button class="hm-reset-pill ${resetUsed ? 'is-used' : ''}" role="checkbox" aria-checked="${resetUsed}"
                            data-action="prompt-reset-track" data-provider="${esc(p.id)}" data-provider-name="${esc(p.name)}" data-reset-used="${resetUsed ? '1' : '0'}"
                            title="${resetTip}" aria-label="${esc(p.name)} used vendor reset" ${busy || isUnavailable ? 'disabled' : ''}>
                      <span class="hm-reset-box" aria-hidden="true">${resetUsed ? '✓' : ''}</span>
                      <span>${resetUsed ? 'Used' : 'Not used'}</span>
                    </button>
                  </td>
                  <td>
                    ${renderModelActions(p)}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </section>
    </div>`;
}

function renderModelActions(provider) {
  const id = `model-actions-${provider.id}`;
  const open = openDropdownId === id;
  dropdownRegistry.set(id, { provider });
  return `
    <button type="button" class="hm-icon-btn hm-model-actions-trigger" data-action="toggle-dropdown" data-dd-id="${esc(id)}"
            aria-label="Actions for ${esc(provider.name)}" title="Model actions" aria-expanded="${open}"
            ${open ? 'aria-controls="hm-floating-dropdown"' : ''} ${busy ? 'disabled' : ''}>⋯</button>`;
}

const gearOutline = Array.from({ length: 8 }, (_, tooth) =>
  [[-18, 7.35], [-12, 7.35], [-9, 10], [9, 10], [12, 7.35], [18, 7.35]].map(([offset, radius]) => {
    const angle = (tooth * 45 + offset - 90) * Math.PI / 180;
    return `${(12 + Math.cos(angle) * radius).toFixed(2)} ${(12 + Math.sin(angle) * radius).toFixed(2)}`;
  })).flat().join('L');
const projectGear = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path fill="currentColor" fill-rule="evenodd" d="M${gearOutline}Z M8.65 12a3.35 3.35 0 1 0 6.7 0 3.35 3.35 0 1 0-6.7 0Z"/>
</svg>`;

function renderProjectSettingsButton(project, status) {
  return `<button type="button" class="${status ? `hm-proj-status is-${status}` : 'hm-icon-btn hm-project-gear'}"
                  data-action="open-project-settings" data-project-id="${esc(project.id)}"
                  aria-label="Open project settings for ${esc(project.name)}"
                  aria-haspopup="dialog" ${busy ? 'disabled' : ''}>
            ${status ? `<span class="hm-proj-status-dot" aria-hidden="true"></span><span class="hm-proj-status-gear">${projectGear}</span>` : projectGear}
          </button>`;
}

function renderWorkflowModeBadge(project) {
  const label = rolesConfig.orchestrationMode === 'swarm' ? 'Swarm' : 'Pipeline';
  return `<button type="button" class="hm-workflow-mode-badge" data-action="open-project-settings"
                  data-project-id="${esc(project.id)}" aria-haspopup="dialog"
                  aria-label="${label} workflow mode. Open Project Settings" ${busy ? 'disabled' : ''}>${label}</button>`;
}

function renderRetryThreshold(field, label, body, value) {
  return `
    <div class="hm-threshold-block">
      <div class="hm-threshold-head">
        <span class="hm-field-label">${label} ${renderInfoTip(label, body)}</span>
        <label class="hm-threshold-val hm-retry-value">
          <input class="hm-retry-input" type="number" min="1" max="50" step="1" value="${value}"
                 data-action="number-workflow" data-field="${field}" aria-label="${label} (1 to 50)" ${busy ? 'disabled' : ''}>
          <span>tries</span>
        </label>
      </div>
      <div class="hm-range-row">
        <button type="button" class="hm-step-circle" data-action="step-workflow" data-field="${field}" data-delta="-1"
                ${busy || value <= 1 ? 'disabled' : ''} aria-label="Decrease ${label.toLowerCase()}">−</button>
        <input class="hm-range" type="range" min="1" max="20" step="1" value="${Math.min(20, value)}"
               data-action="range-workflow" data-field="${field}" aria-label="${label} (slider)" ${busy ? 'disabled' : ''}>
        <button type="button" class="hm-step-circle" data-action="step-workflow" data-field="${field}" data-delta="1"
                ${busy || value >= 50 ? 'disabled' : ''} aria-label="Increase ${label.toLowerCase()}">+</button>
      </div>
    </div>`;
}

function renderProjectSettings(usage, swarm, wf) {
  const activeProj = swarm.projects?.find((project) => project.id === projectSettingsId);
  if (!activeProj || activeProj.id !== swarm.activeProjectId) return '';
  const providers = usage.providers || [];
  const diskProject = activeProj.path && payload?.projects?.active?.path === activeProj.path
    ? payload.projects.active : null;
  const folder = activeProj.path?.split(/[\\/]/).filter(Boolean).pop();
  const workspaceLabel = folder ? `Workspace / … / ${folder}` : 'Workspace';

  if (benchmarksProjectId !== activeProj.id) {
    benchmarksProjectId = activeProj.id;
    benchmarksDraft = diskProject?.benchmarks?.join('\n') ?? swarm.activeProjectBenchmarks ?? activeProj.benchmarks ?? '';
    benchmarksStatus = '';
  }

  const buildModelOptions = (selectedId, blockSave) => providers.map((p) => {
    const isSave = p.priority === 'SAVE';
    const isUnavail = p.installed === false;
    const locked = blockSave && isSave;
    const dynLabel = dynamicModelLabel(p);
    const quotaSub = !p.switchOnly && typeof p.weeklyPct === 'number'
      ? `${Math.round(p.weeklyPct)}% wk · ${dynLabel}`
      : dynLabel;
    const badge = isUnavail ? 'Unavailable' : priorityDisplayLabel(p.priority);
    const badgeCls = isUnavail ? '' : (p.priority === 'BURN' ? 'amber' : (isSave ? 'red' : 'teal'));
    return {
      value: p.id,
      label: p.name,
      sub: locked ? 'Save-locked — unlock in Models & quota' : quotaSub,
      dotColor: modelDotColor(p.name, p.vendor || p.id),
      badge,
      badgeCls,
      locked: isSave,
      disabled: locked || isUnavail,
      selected: selectedId === p.id,
    };
  });

  const findProv = (id) => providers.find((p) => p.id === id) || providers[0];
  const mode = rolesConfig.orchestrationMode === 'swarm' ? 'swarm' : 'pipeline';
  const config = rolesConfig.swarmConfig;
  const modelPicker = (key, title, fallback) => {
    const selected = config[key] || 'inherit';
    const provider = providers.find((p) => p.id === (config[key] || fallback));
    return renderCustomDropdown({
      id: `swarm-${key}`, className: 'is-stage-model',
      label: provider?.name || config[key] || fallback,
      dotColor: modelDotColor(provider?.name, provider?.vendor || provider?.id),
      subTag: selected === 'inherit' ? 'Default' : priorityDisplayLabel(provider?.priority),
      disabled: busy, ariaLabel: `Model for ${title}`,
      onSelectAction: 'set-roles-config', extraData: { rolesPath: `swarmConfig.${key}` },
      options: [
        { value: 'inherit', label: 'Use project default', sub: providers.find((p) => p.id === fallback)?.name || fallback, selected: selected === 'inherit' },
        ...buildModelOptions(selected, true),
      ],
    });
  };
  const boardToggle = (key, label) => `<button type="button" class="hm-scout-toggle ${config[key] ? 'is-on' : ''}"
    role="switch" aria-checked="${config[key]}" data-action="toggle-roles-bool" data-roles-path="swarmConfig.${key}"
    ${busy ? 'disabled' : ''}><span class="hm-scout-knob" aria-hidden="true"></span>${label}</button>`;
  const protocol = swarm.protocol;
  const concurrencyNote = protocol === 'normal' ? 'NORMAL allows 1 worker at a time.'
    : ['wind_down', 'end_now'].includes(protocol) ? 'The current protocol blocks new workers.'
      : `FULL TILT allows up to ${config.maxParallelWorkers} workers.`;
  const pWorker = findProv(wf.roles.worker);
  const pEsc = findProv(wf.roles.escalation);
  const pQueen = findProv(wf.roles.queen);

  const councilIds = wf.roles.councilReviewers || [wf.roles.secondReviewer || 'gemini_carbon'];
  const councilSet = new Set(councilIds);
  const councilOptions = providers.map((p) => {
    const isSave = p.priority === 'SAVE';
    const isUnavail = p.installed === false;
    const isSelected = councilSet.has(p.id);
    const seatIndex = councilIds.indexOf(p.id);
    const lockedOut = isSave && !isSelected;
    const dynLabel = dynamicModelLabel(p);
    const quotaSub = !p.switchOnly && typeof p.weeklyPct === 'number'
      ? `${Math.round(p.weeklyPct)}% wk · ${dynLabel}`
      : dynLabel;
    const badge = isUnavail ? 'Unavailable' : priorityDisplayLabel(p.priority);
    const badgeCls = isUnavail ? '' : (p.priority === 'BURN' ? 'amber' : (isSave ? 'red' : 'teal'));
    return {
      value: p.id,
      label: p.name,
      sub: lockedOut
        ? 'Save-locked · unlock in Models & quota'
        : (isSave && isSelected ? 'Save-locked · click to remove or unlock' : quotaSub),
      dotColor: modelDotColor(p.name, p.vendor || p.id),
      badge,
      badgeCls,
      seatTag: seatIndex === 0 ? 'Lead' : '',
      locked: isSave,
      disabled: lockedOut || (isUnavail && !isSelected),
      selected: isSelected,
    };
  });
  dropdownRegistry.set('role-councilReviewers', {
    options: councilOptions,
    onSelectAction: 'toggle-council-reviewer',
    extraData: { roleKey: 'councilReviewers' },
    multi: true,
    menuTitle: 'Review Council',
    menuFooter: 'Seat #1 leads High Council · All selected models review & score in parallel',
  });
  const councilMenuOpen = openDropdownId === 'role-councilReviewers';
  const councilDotsHtml = councilIds.slice(0, 5).map((id) => {
    const cp = providers.find((p) => p.id === id);
    return `<span class="hm-dot" style="background:${modelDotColor(cp?.name || id, cp?.vendor || id)}"></span>`;
  }).join('');

  return `
    <div class="hm-project-settings-scrim" data-action="close-project-settings-backdrop">
      <section id="project-settings-modal" class="hm-project-settings-dialog" role="dialog"
               aria-modal="true" ${openDropdownId ? 'aria-owns="hm-floating-dropdown"' : ''} aria-labelledby="project-settings-title" tabindex="-1">
        <header class="hm-project-settings-head">
          <div>
            <h2 id="project-settings-title"><span class="hm-proj-dot ${activeProj.activeWorkers > 0 ? 'is-active' : 'is-selected'}" aria-hidden="true"></span>${esc(activeProj.name)} · Project Settings</h2>
            <div class="mono hm-project-settings-path">${esc(workspaceLabel)}</div>
          </div>
          <button type="button" class="hm-icon-btn" data-action="close-project-settings" aria-label="Close project settings">×</button>
        </header>
        <div class="hm-project-settings-content" data-scroll="project-settings">
          <div class="hm-workflow-mode-card">
            <div>
              <h3 class="hm-card-title" id="hm-workflow-mode-title">Workflow Mode ${renderInfoTip('Workflow Mode', 'Pipeline runs Quick Decision, Iterator, Scout, Auto-Escalator, Review Council, and Queen Bee sign-off. In Swarm, a coordinator assigns independent work to specialists who collaborate on the shared Swarm Board.')}</h3>
              <span class="hm-settings-status${settingsStatus === 'Saved' ? ' is-saved' : ''}" role="status">${esc(settingsStatus)}</span>
            </div>
            <div class="hm-workflow-mode-seg" role="group" aria-labelledby="hm-workflow-mode-title">
              ${[['pipeline', 'Pipeline'], ['swarm', 'Swarm']].map(([value, label]) => `<button type="button"
                data-action="set-orchestration-mode" data-mode="${value}" aria-pressed="${mode === value}" aria-disabled="${busy}">${label}</button>`).join('')}
            </div>
          </div>
          ${mode === 'pipeline' ? `
          <div class="hm-project-workflow-head">
            <h3 class="hm-card-title">Pipeline Workflow ${renderInfoTip('Pipeline Workflow', 'Choose who performs the optional pre-check, implementation, escalation, review, and final sign-off for this project.')}</h3>
          </div>
        <div class="hm-wf-list">
          ${renderQuickDecisionStep({ rolesConfig, providers, busy, renderCustomDropdown, renderInfoTip, modelDotColor })}

          <!-- Step 1: Iterator (Required) -->
          <div class="hm-wf-row">
            <div class="hm-wf-left">
              <span class="hm-wf-step-num">1</span>
              <div class="hm-wf-copy">
                <div class="hm-wf-title-row">
                  <span class="hm-wf-title">Iterator</span>
                  ${renderInfoTip('Step 1 · Iterator (Required)', `Your primary coding engine. Builds features quickly and runs up to ${wf.maxSelfLoopTries} iterative self-review tries fixing its own bugs before escalating to Step 2 (Auto-Escalator).`)}
                </div>
                <div class="hm-wf-desc">Primary implementation engine &amp; iterative self-review loop</div>
              </div>
            </div>
            <div class="hm-wf-controls">
              ${renderCustomDropdown({
                id: 'role-worker',
                className: 'is-stage-model',
                label: pWorker?.name || 'GPT-6.2-Sol',
                dotColor: modelDotColor(pWorker?.name, pWorker?.vendor || pWorker?.id),
                subTag: priorityDisplayLabel(pWorker?.priority),
                disabled: busy,
                ariaLabel: 'Model for Iterator',
                onSelectAction: 'change-role',
                extraData: { roleKey: 'worker' },
                options: buildModelOptions(wf.roles.worker, false),
              })}
              <div class="hm-wf-policy-slot">
                <span class="hm-req-pill">Required</span>
              </div>
            </div>
          </div>

          ${renderScoutStep({ wf, providers, buildModelOptions, renderCustomDropdown, renderInfoTip, modelDotColor, busy, esc })}

          <!-- Step 2: Auto-Escalator (Required) -->
          <div class="hm-wf-row">
            <div class="hm-wf-left">
              <span class="hm-wf-step-num">2</span>
              <div class="hm-wf-copy">
                <div class="hm-wf-title-row">
                  <span class="hm-wf-title">Auto-Escalator</span>
                  ${renderInfoTip('Step 2 · Auto-Escalator (Required)', `Heavy-hitter specialist that automatically takes over with full failure history if Step 1 (Iterator) exhausts all ${wf.maxSelfLoopTries} tries without hitting your target score — capped at ${wf.maxEscalationTries} Auto-Escalator tries.`)}
                </div>
                <div class="hm-wf-desc">Automatically takes over with failure history if Step 1 exhausts its tries</div>
              </div>
            </div>
            <div class="hm-wf-controls">
              ${renderCustomDropdown({
                id: 'role-escalation',
                className: 'is-stage-model',
                label: pEsc?.name || 'GPT-6.2-Astra',
                dotColor: modelDotColor(pEsc?.name, pEsc?.vendor || pEsc?.id),
                subTag: priorityDisplayLabel(pEsc?.priority),
                disabled: busy,
                ariaLabel: 'Model for Auto-Escalator',
                onSelectAction: 'change-role',
                extraData: { roleKey: 'escalation' },
                options: buildModelOptions(wf.roles.escalation, false),
              })}
              <div class="hm-wf-policy-slot">
                <span class="hm-req-pill">Required</span>
              </div>
            </div>
          </div>

          <!-- Step 3: Multi-Model Review Council (Required — synced with High Council) -->
          <div class="hm-wf-row is-council">
            <div class="hm-wf-row-main">
              <div class="hm-wf-left">
                <span class="hm-wf-step-num">3</span>
                <div class="hm-wf-copy">
                  <div class="hm-wf-title-row">
                    <span class="hm-wf-title">Review Council</span>
                  ${renderInfoTip('Step 3 · Review Council (Required)', 'Multi-model read-only audit & parallel scoring council before Queen Bee sign-off. Select 1, 2, 3, 4, 5+ models — Seat #1 leads High Council while every selected model independently reviews and scores deliverables.')}
                    <span class="hm-mini-chip amber">${councilIds.length} ${councilIds.length === 1 ? 'model' : 'models'}</span>
                  </div>
                  <div class="hm-wf-desc">Multi-model read-only audit &amp; parallel scoring before sign-off · synced with High Council</div>
                </div>
              </div>
              <div class="hm-wf-controls">
                <button type="button"
                        class="hm-dd-trigger is-stage-model is-council-trigger ${councilMenuOpen ? 'is-open' : ''}"
                        data-action="toggle-dropdown"
                        data-dd-id="role-councilReviewers"
                        data-dd-anchor="pipeline-step-3"
                        aria-expanded="${councilMenuOpen}"
                        aria-label="Edit Review Council models (${councilIds.length} selected)">
                  <span class="hm-dd-trigger-left">
                    <span class="hm-council-dots-stack">${councilDotsHtml}</span>
                    <span class="hm-dd-label">Edit Council</span>
                    <span class="hm-dd-subtag">${councilIds.length} active</span>
                  </span>
                  ${ICONS.chevronDown}
                </button>
                <div class="hm-wf-policy-slot">
                  <span class="hm-req-pill">Required</span>
                </div>
              </div>
            </div>

            <div class="hm-wf-council-tray" aria-label="Selected Review Council models">
              ${councilIds.map((id, idx) => {
                const cp = providers.find((p) => p.id === id);
                const name = cp?.name || id;
                const dotCol = modelDotColor(name, cp?.vendor || id);
                const isSave = cp?.priority === 'SAVE';
                return `
                  <span class="hm-council-seat-chip ${idx === 0 ? 'is-lead' : ''} ${isSave ? 'is-save-warn' : ''}"
                        title="${esc(idx === 0 ? `${name} · Seat #1 (Review Council Lead & High Council R1/R3)` : `${name} · Seat #${idx + 1} (Parallel Auditor & High Council R2)`)}${isSave ? ' · Save-locked in Models & quota' : ''}">
                    <span class="hm-dot" style="width:7px;height:7px;background:${dotCol}"></span>
                    <span class="hm-council-chip-name">${esc(name)}</span>
                    ${idx === 0 ? '<span class="hm-council-seat-lead">Lead</span>' : ''}
                    ${isSave ? `<span class="hm-council-chip-lock" aria-label="Save-locked">${ICONS.lock}</span>` : ''}
                    ${councilIds.length > 1 ? `
                      <button type="button" class="hm-council-seat-remove"
                              data-action="remove-council-seat"
                              data-provider="${esc(id)}"
                              title="Remove ${esc(name)} from Review Council"
                              aria-label="Remove ${esc(name)}">×</button>
                    ` : ''}
                  </span>`;
              }).join('')}
              <button type="button"
                      class="hm-council-add-chip ${councilMenuOpen && openDropdownAnchorKey === 'pipeline-add-chip' ? 'is-open' : ''}"
                      data-action="toggle-dropdown"
                      data-dd-id="role-councilReviewers"
                      data-dd-anchor="pipeline-add-chip"
                      aria-expanded="${councilMenuOpen && openDropdownAnchorKey === 'pipeline-add-chip'}"
                      aria-label="Add or edit Review Council models">
                <span aria-hidden="true">+</span>
                <span>Add model</span>
              </button>
            </div>
          </div>

          <!-- Step 4: Queen Bee Sign-Off (Required) -->
          <div class="hm-wf-row">
            <div class="hm-wf-left">
              <span class="hm-wf-step-num">4</span>
              <div class="hm-wf-copy">
                <div class="hm-wf-title-row">
                  <span class="hm-wf-title">Queen Bee Sign-Off</span>
                  ${renderInfoTip('Step 4 · Queen Bee Sign-Off (Required)', `The autonomous orchestrator and final shipping gate (live-synced with Overview's Queen Bee picker). Independently inspects diffs and proof screenshots, approves clean work scoring ≥ ${Number(wf.targetQualityScore).toFixed(1)}/10, or bounces anything lower back into rework.`)}
                </div>
                <div class="hm-wf-desc">Final orchestrator gate &amp; wave approval · live-synced with Overview</div>
              </div>
            </div>
            <div class="hm-wf-controls">
              ${renderCustomDropdown({
                id: 'role-queen',
                className: 'is-stage-model',
                label: pQueen?.name || 'Gemini 4 Neon',
                dotColor: modelDotColor(pQueen?.name, pQueen?.vendor || pQueen?.id),
                subTag: priorityDisplayLabel(pQueen?.priority),
                disabled: busy,
                ariaLabel: 'Model for Queen Bee Sign-Off',
                onSelectAction: 'change-role',
                extraData: { roleKey: 'queen' },
                options: buildModelOptions(wf.roles.queen, true),
              })}
              <div class="hm-wf-policy-slot">
                <span class="hm-req-pill">Required</span>
              </div>
            </div>
          </div>
        </div>

          ` : `
          <section aria-labelledby="hm-swarm-config-title">
            <div class="hm-project-workflow-head"><h3 class="hm-card-title" id="hm-swarm-config-title">Swarm Configuration</h3></div>
            <div class="hm-wf-list hm-swarm-config">
              <div class="hm-wf-row">
                <div class="hm-wf-copy">
                  <h4 class="hm-wf-title">Swarm Coordinator / Lead</h4>
                  <div class="hm-wf-desc">Assigns specialist tasks and coordinates handoffs.</div>
                </div>
                ${modelPicker('coordinator', 'Swarm Coordinator / Lead', config.queen || wf.roles.queen)}
              </div>
              <div class="hm-wf-row">
                <div class="hm-wf-copy">
                  <h4 class="hm-wf-title">Worker Pool &amp; Concurrency</h4>
                  <div class="hm-wf-desc">Default worker model and FULL TILT worker limit</div>
                </div>
                <div class="hm-swarm-worker-controls">
                  ${modelPicker('worker', 'Default Worker', wf.roles.worker)}
                  <div class="hm-swarm-stepper" role="group" aria-label="Max parallel workers">
                    <button type="button" class="hm-step-circle" data-action="step-swarm-workers" data-delta="-1"
                      aria-label="Decrease max parallel workers" ${busy || config.maxParallelWorkers <= 1 ? 'disabled' : ''}>−</button>
                    <output aria-label="Configured worker limit">${config.maxParallelWorkers}</output>
                    <button type="button" class="hm-step-circle" data-action="step-swarm-workers" data-delta="1"
                      aria-label="Increase max parallel workers" ${busy || config.maxParallelWorkers >= 8 ? 'disabled' : ''}>+</button>
                  </div>
                </div>
              </div>
              <div class="hm-wf-row">
                <div class="hm-wf-copy">
                  <h4 class="hm-wf-title">Board Coordination</h4>
                  <div class="hm-wf-desc">Share handoffs and verify work before sign-off.</div>
                </div>
                <div class="hm-swarm-board-toggles">
                  ${boardToggle('sharedBoard', 'Shared Message Board')}
                  ${boardToggle('autoReview', 'Auto-Review / Verifier')}
                </div>
              </div>
              <div class="hm-wf-row">
                <div class="hm-wf-copy">
                  <h4 class="hm-wf-title">Queen Bee Final Sign-Off</h4>
                  <div class="hm-wf-desc">Reviews the final deliverables and signs off.</div>
                </div>
                ${modelPicker('queen', 'Queen Bee Final Sign-Off', wf.roles.queen)}
              </div>
            </div>
            <p class="hm-swarm-note">${concurrencyNote} BURN / NORMAL / SAVE priorities, quota caps, Queen reserve, effort overrides, and Protocol Switches apply in both modes.</p>
          </section>`}

        <div class="hm-pipeline-subgrid ${mode === 'swarm' ? 'is-swarm' : ''}">
          <div class="hm-pipeline-subpane hm-bench-pane" aria-label="Project Quality Benchmarks">
            <div class="hm-subpane-head">
              <div>
                <h3 class="hm-subpane-title">
                  <span>Project Quality Benchmarks</span>
                  ${renderInfoTip('Project Quality Benchmarks', 'Anchors every reviewer\'s 0–10 score against real external reference products, specs, or benchmarks you want to match — stored separately per project.')}
                </h3>
                <div class="hm-subpane-sub">External reference bar reviewers grade 0–10 against</div>
              </div>
              <span class="hm-mini-chip amber" role="status">${esc(activeProj.name)} · ${esc(benchmarksStatus || 'hive.md')}</span>
            </div>

            <textarea id="settings-benchmarks" aria-label="Project Quality Benchmarks" class="hm-bench-textarea" placeholder="Name the real external reference products, design systems, performance targets, or acceptance criteria your reviewers should grade 0–10 against…">${esc(benchmarksDraft)}</textarea>

            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:auto">
              <button class="hm-btn primary" data-action="save-benchmarks" ${busy ? 'disabled' : ''}>Save Benchmarks</button>
              ${renderInfoTip('Save Benchmarks', 'Save these reference criteria to this project’s hive.md for future reviews.')}
            </div>
          </div>

          ${mode === 'pipeline' ? `<div class="hm-pipeline-subpane hm-gates-pane" aria-label="Quality Gate Thresholds">
            <div class="hm-subpane-head">
              <div>
                <h3 class="hm-subpane-title">Quality Gate Thresholds ${renderInfoTip('Quality Gate Thresholds', 'Set the retry budgets and minimum score for this project’s quality gates.')}</h3>
                <div class="hm-subpane-sub">Retry ceilings and minimum shipping bar</div>
              </div>
            </div>

            ${renderRetryThreshold('maxSelfLoopTries', 'Max Iterator Tries', 'How many passes Step 1 can make before escalating to Step 2. Drag up to 20 or type up to 50.', wf.maxSelfLoopTries)}
            ${renderRetryThreshold('maxEscalationTries', 'Max Auto-Escalator Tries', 'How many passes Step 2 can make before handing off to the Queen Bee. Drag up to 20 or type up to 50.', wf.maxEscalationTries)}

            <div class="hm-threshold-block">
              <div class="hm-threshold-head">
                <span class="hm-field-label">Queen Bee Fallback ${renderInfoTip('Queen Bee Fallback', 'Controls what happens if BOTH Step 1 (Iterator) and Step 2 (Auto-Escalator) exhaust their max tries without hitting Target Quality Score.')}</span>
                <div class="hm-prio-seg" role="group" aria-label="Queen Bee fallback mode">
                  <button class="hm-prio-btn ${wf.queenFallback === 'orchestrate_only' ? 'active' : ''}"
                          data-action="set-queen-fallback" data-fallback="orchestrate_only"
                          ${tipAttrs('Orchestrate Only (Default)', 'If both Iterator and Auto-Escalator exhaust their max tries, flag cleanly for review/user rather than having the Queen code directly.')}
                          aria-pressed="${wf.queenFallback === 'orchestrate_only'}" ${busy ? 'disabled' : ''}>Orchestrate Only</button>
                  <button class="hm-prio-btn ${wf.queenFallback === 'take_over' ? 'active' : ''}"
                          data-action="set-queen-fallback" data-fallback="take_over"
                          ${tipAttrs('Step In & Take Over', 'If both Iterator and Auto-Escalator exhaust their tries without hitting target quality, Queen Bee steps in directly to finish it.')}
                          aria-pressed="${wf.queenFallback === 'take_over'}" ${busy ? 'disabled' : ''}>Step In &amp; Take Over</button>
                </div>
              </div>
            </div>

            ${wf.queenFallback === 'take_over' ? `
              <div class="hm-threshold-block">
                <div class="hm-threshold-head">
                  <span class="hm-field-label">Max Queen Tries ${renderInfoTip('Max Queen Tries', 'Maximum direct implementation passes the Queen Bee may run when Step In & Take Over is enabled (1–3 tries) before stopping cleanly.')}</span>
                  <span class="hm-threshold-val">${wf.maxQueenTries} ${wf.maxQueenTries === 1 ? 'try' : 'tries'}</span>
                </div>
                <div class="hm-range-row">
                  <button class="hm-step-circle" style="width:26px;height:26px;font-size:14px" data-action="step-workflow" data-field="maxQueenTries" data-delta="-1" ${busy || wf.maxQueenTries <= 1 ? 'disabled' : ''} aria-label="Decrease max queen tries">−</button>
                  <input class="hm-range" type="range" min="1" max="3" step="1" value="${wf.maxQueenTries}" data-action="range-workflow" data-field="maxQueenTries" aria-label="Max queen tries">
                  <button class="hm-step-circle" style="width:26px;height:26px;font-size:14px" data-action="step-workflow" data-field="maxQueenTries" data-delta="1" ${busy || wf.maxQueenTries >= 3 ? 'disabled' : ''} aria-label="Increase max queen tries">+</button>
                </div>
              </div>
            ` : ''}

            <div class="hm-threshold-block">
              <div class="hm-threshold-head">
                <span class="hm-field-label">Target Quality Score ${renderInfoTip('Target Quality Score', 'Minimum score against your Project Quality Benchmarks required to pass sign-off. Anything lower bounces automatically back into rework.')}</span>
                <span class="hm-threshold-val">≥ ${Number(wf.targetQualityScore).toFixed(1)} / 10</span>
              </div>
              <div class="hm-range-row">
                <button class="hm-step-circle" style="width:26px;height:26px;font-size:14px" data-action="step-workflow" data-field="targetQualityScore" data-delta="-0.5" ${busy || wf.targetQualityScore <= 7 ? 'disabled' : ''} aria-label="Decrease target score">−</button>
                <input class="hm-range" type="range" min="7" max="10" step="0.5" value="${wf.targetQualityScore}" data-action="range-workflow" data-field="targetQualityScore" aria-label="Target quality score">
                <button class="hm-step-circle" style="width:26px;height:26px;font-size:14px" data-action="step-workflow" data-field="targetQualityScore" data-delta="0.5" ${busy || wf.targetQualityScore >= 10 ? 'disabled' : ''} aria-label="Increase target score">+</button>
              </div>
            </div>
          </div>` : ''}
        </div>
          ${renderGuardrailsCard({
            rolesConfig, providers, workflow: wf, usage, cliCapabilities: payload?.cliCapabilities || usage.cliCapabilities,
            customized: Boolean(rolesConfig.projectOverrides?.[activeProj.id]?.swarmRoles),
            busy, renderInfoTip, tipAttrs, modelDotColor, esc,
          })}
          ${renderProjectFolderAndTrustBox({ activeProject: activeProj, projectsState: { active: diskProject }, busy, renderInfoTip, esc })}
        </div>
      </section>
    </div>`;
}

// --- Settings Tab ---
function renderSettingsView() {
  const cardWidths = normalizeSettingsCardWidths(uiPrefs.settingsCardWidths);
  const appWidth = cardWidths.appearance;
  const sections = {
    layout: renderLayoutProfileCard({ uiPrefs, cardWidth: cardWidths.layout, busy, renderCustomDropdown, renderInfoTip, esc }),
    appearance: (() => {
        const autoSeasonKey = detectClockSeason(new Date());
        const autoSeasonMeta = SEASON_META[autoSeasonKey] || SEASON_META.winter;
        const effectiveKey = resolveEffectiveSeason();
        const effectiveMeta = SEASON_META[effectiveKey] || autoSeasonMeta;
        const ddLabel = seasonalMode === 'auto'
          ? `Auto (${autoSeasonMeta.label})`
          : effectiveMeta.label;
        const seasonOptions = [
          {
            value: 'auto',
            label: 'Auto (System Clock)',
            sub: `Currently ${autoSeasonMeta.label} · zero network calls`,
            dotColor: autoSeasonMeta.dot,
            badge: autoSeasonMeta.label,
            badgeCls: 'teal',
            selected: seasonalMode === 'auto',
          },
          ...['winter', 'christmas', 'spring', 'summer', 'halloween', 'autumn', 'off'].map((k) => ({
            value: k,
            label: SEASON_META[k].label,
            sub: SEASON_META[k].sub,
            dotColor: SEASON_META[k].dot,
            selected: seasonalMode === k,
          })),
        ];
        const curPal = PALETTE_META[paletteTheme] || PALETTE_META.sandstone;
        const paletteOptions = ['amber', 'cyan', 'emerald', 'amethyst', 'sakura', 'sandstone'].map((k) => ({
          value: k,
          label: k === 'sandstone' ? `${PALETTE_META[k].label} (Default)` : PALETTE_META[k].label,
          sub: PALETTE_META[k].sub,
          dotColor: PALETTE_META[k].dot,
          selected: paletteTheme === k,
        }));
        return `
          <section class="hm-card hm-season-settings-card is-width-${appWidth}" data-settings-section="appearance" data-card-width="${appWidth}" aria-label="Appearance, Color Theme, Seasonal Scrim and Companions">
            <div class="hm-settings-card-head">
              <div style="min-width:0">
                <h2 class="hm-card-title" style="display:inline-flex;align-items:center;gap:7px">
                  ${renderSettingsGrip('Appearance &amp; Visual Effects')}
                  <span>Appearance &amp; Visual Effects</span>
                  ${renderInfoTip('Appearance & Visual Effects', 'Set workspace colors, seasonal backgrounds, and optional graphics and motion.')}
                  <span class="hm-mini-chip teal">${esc(curPal.label)}</span>
                </h2>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Color palette, seasonal scrim ambience &amp; GPU visual effects</div>
              </div>
              <div class="hm-settings-card-head-right">
                ${renderCardWidthToggle('appearance', appWidth, busy, renderInfoTip)}
              </div>
            </div>

            <div class="hm-season-settings-row">
              <div class="hm-field-label">Color Mode ${renderInfoTip("Color Mode", "Switch between light, dark, and your system setting.")}</div>
              ${renderThemeMorphButton({ compact: true })}
            </div>
            <div class="hm-season-settings-row">
              <div style="min-width:0">
                <div class="hm-field-label">Color Theme ${renderInfoTip("Color Theme", "Choose the palette for accents, surfaces, and highlights.")}</div>
              </div>
              ${renderCustomDropdown({
                id: 'palette-theme',
                className: 'is-stage-model',
                label: curPal.label,
                dotColor: curPal.dot,
                ariaLabel: 'Color Theme',
                onSelectAction: 'set-palette-theme',
                options: paletteOptions,
              })}
            </div>

            <div class="hm-season-settings-row">
              <div class="hm-field-label">Seasonal Scrim ${renderInfoTip("Seasonal Scrim", "Choose the season used for background effects or follow your system clock.")}</div>
              ${renderCustomDropdown({
                id: 'seasonal-mode',
                className: 'is-stage-model',
                label: ddLabel,
                dotColor: effectiveMeta.dot,
                ariaLabel: 'Seasonal Scrim',
                onSelectAction: 'set-seasonal-mode',
                options: seasonOptions,
              })}
            </div>

            ${renderVisualEffectsToggles({ uiPrefs, scrimCrittersEnabled, floatingQueenEnabled, renderInfoTip })}
          </section>`;
    })(),
  };
  const order = uiPrefs.settingsSectionOrder;
  const orderCustomized = order.some((id, index) => id !== DEFAULT_SETTINGS_SECTION_ORDER[index]);
  const widthCustomized = DEFAULT_SETTINGS_SECTION_ORDER.some((id) => cardWidths[id] !== DEFAULT_SETTINGS_CARD_WIDTHS[id]);
  const customized = orderCustomized || widthCustomized;
  return `
    <div class="hm-stage hm-settings-stage" aria-busy="${busy}">
      <div class="hm-settings-toolbar">
        <div class="hm-settings-status" role="status">${esc(settingsOrderStatus || settingsStatus)}</div>
        ${customized ? `<button type="button" class="hm-btn hm-settings-reset" data-action="reset-settings-order" ${busy ? 'disabled' : ''}>Reset layout</button> ${renderInfoTip('Reset layout', 'Restore the default order and widths for the global settings cards.')}` : ''}
      </div>
      <div class="hm-snap-zone-bar" aria-label="Windows Snap layout drop zones">
        <div class="hm-snap-pill" data-snap-zone="full">
          <span class="hm-snap-icon is-full" aria-hidden="true"><span></span></span>
          <span>Snap Full Width (1×)</span>
        </div>
        <div class="hm-snap-pill" data-snap-zone="left">
          <span class="hm-snap-icon is-left" aria-hidden="true"><span></span><span></span></span>
          <span>Snap Left Half (½)</span>
        </div>
        <div class="hm-snap-pill" data-snap-zone="right">
          <span class="hm-snap-icon is-right" aria-hidden="true"><span></span><span></span></span>
          <span>Snap Right Half (½)</span>
        </div>
      </div>
      <div class="hm-settings-grid">
        ${order.map((id) => sections[id] || '').join('')}
      </div>
    </div>`;
}

// --- Right-Side Slide-Over Issues Drawer ---
function renderIssuesDrawer(swarm, issueItems, reviewQueue, indexMap, meta, wf) {
  const list = issuesDrawerTab === 'review' ? reviewQueue : issueItems;

  return `
    <div class="hm-drawer-backdrop" data-action="close-issues-backdrop">
      <section class="hm-drawer" id="issues-drawer" role="dialog" aria-modal="true" aria-labelledby="issues-drawer-title" tabindex="-1">
        <header class="hm-drawer-head">
          <div class="hm-drawer-top">
            <span class="hm-drawer-kicker">${meta.hasRealRound ? `Needs Attention · Run #${meta.currentRound}` : 'Needs Attention'}</span>
            <div class="hm-actions-group">
              ${swarm.counts.failed > 0 ? `<button class="hm-btn danger" data-action="clear-fails" ${busy ? 'disabled' : ''}>Clear fails (${swarm.counts.failed})</button>` : ''}
              ${swarm.counts.stopped > 0 ? `<button class="hm-btn" data-action="prune-stale" ${busy ? 'disabled' : ''}>Prune stopped (${swarm.counts.stopped})</button>` : ''}
              <button class="hm-icon-btn" data-action="close-issues-drawer" aria-label="Close issues drawer" title="Close (Esc)">${ICONS.close}</button>
            </div>
          </div>

          <h3 id="issues-drawer-title" style="margin:0;font-size:15.5px;font-weight:650;color:var(--text)">
            ${issueItems.length > 0 ? `${issueItems.length} Incomplete &amp; Flagged Workers` : 'All Workers Completed Cleanly'}
          </h3>

          <div class="hm-drawer-tabs" role="tablist" aria-label="Issues drawer view">
            <button class="hm-drawer-tab ${issuesDrawerTab === 'issues' ? 'active' : ''}" role="tab" aria-selected="${issuesDrawerTab === 'issues'}" data-action="issues-tab" data-tab="issues">
              <span>Issues</span>
              <span class="hm-nav-badge ${issueItems.length > 0 ? 'amber' : ''}">${issueItems.length}</span>
            </button>
            <button class="hm-drawer-tab ${issuesDrawerTab === 'review' ? 'active' : ''}" role="tab" aria-selected="${issuesDrawerTab === 'review'}" data-action="issues-tab" data-tab="review">
              <span>Queen Bee Queue</span>
              <span class="hm-nav-badge">${reviewQueue.length}</span>
            </button>
          </div>
        </header>

        <div class="hm-drawer-body" data-scroll="issues-drawer">
          ${list.length ? list.map((bee) => {
            const rowNum = indexMap.get(bee.id) ?? '—';
            const [gate, autoLabel] = neonGate(bee, wf.targetQualityScore);
            const cardCls = bee.status === 'failed' ? 'is-failed' : (gate === 'rework' ? 'is-rework' : (bee.status === 'queued' ? 'is-queued' : 'is-stopped'));
            const badgeCls = bee.status === 'failed' || gate === 'rework' ? 'rework' : 'waiting';
            const badgeText = bee.status === 'failed'
              ? 'Failed'
              : (gate === 'rework' ? 'Auto-Reworking' : (bee.status === 'stopped' ? 'Stopped' : (bee.status === 'queued' ? 'Queued' : autoLabel)));
            const scoreParts = [];
            if (Number.isFinite(bee.solScore)) scoreParts.push(`Sol ${bee.solScore}/10`);
            if (Number.isFinite(bee.carbonScore)) scoreParts.push(`2nd ${bee.carbonScore}/10`);
            if (Number.isFinite(bee.neonScore)) scoreParts.push(`Verified ${bee.neonScore}/10`);
            const reason = cleanSummaryText(bee.summary || bee.latestActivity) || 'Stopped before completion.';

            return `
              <article class="hm-issue-card ${cardCls}">
                <div class="hm-issue-top">
                  <div style="display:flex;align-items:flex-start;gap:8px;min-width:0">
                    <span class="hm-id-badge">#${rowNum}</span>
                    <span class="hm-issue-title">${esc(bee.title || bee.id)}</span>
                  </div>
                  <span class="hm-gate ${badgeCls}">${esc(badgeText)}</span>
                </div>

                <div class="hm-issue-meta">
                  <span style="display:inline-flex;align-items:center;gap:5px;color:var(--text-soft)">
                    <span class="hm-dot" style="background:${modelDotColor(bee.model, bee.provider)}"></span>
                    ${esc(cleanModelName(bee.model, bee.provider))}
                  </span>
                  <span class="mono">${esc(bee.id)}</span>
                  ${scoreParts.length ? `<span class="mono" style="color:var(--accent-text)">${esc(scoreParts.join(' · '))}</span>` : ''}
                  <span class="mono">${esc(fmtCompactDuration(bee.elapsedSec))}</span>
                </div>

                <div class="hm-issue-reason">${esc(reason)}</div>

                <div class="hm-issue-actions">
                  <button class="hm-btn" data-action="inspect-from-issues" data-bee-id="${esc(bee.id)}">Inspect</button>
                  ${bee.status === 'working' ? `<button class="hm-btn danger" data-action="stop-bee" data-bee-id="${esc(bee.id)}" ${busy ? 'disabled' : ''}>Stop</button>` : ''}
                  ${['failed', 'stopped'].includes(bee.status) ? `<button class="hm-btn primary" data-action="retry-bee" data-bee-id="${esc(bee.id)}" ${busy ? 'disabled' : ''}>Retry</button>` : ''}
                  ${bee.status === 'done' ? renderIterationTrigger(bee, wf, true) : ''}
                </div>
              </article>`;
          }).join('') : `
            <div class="hm-helper-bar" style="justify-content:center;color:var(--muted)">
              ${issuesDrawerTab === 'review' ? 'Queen Bee review pipeline is clear.' : 'Zero incomplete or failed workers — all clear.'}
            </div>`}
        </div>
      </section>`;
}

function renderIterationTrigger(bee, wf, fromIssues = false) {
  const id = `iterate-${bee.id}`;
  const open = openDropdownId === id;
  if (open) {
    const providers = (payload?.usage?.providers || []).filter((p) => !p.hidden);
    const eligible = providers.filter((p) => p.installed !== false && p.priority !== 'SAVE');
    const workerModel = bee.model && cleanModelName(bee.model, bee.provider).toLowerCase();
    const matchesWorkerModel = (p) => workerModel && [p.name, p.modelId, p.modelLabel]
      .some((name) => name?.toLowerCase() === workerModel);
    const selected = eligible.find((p) => p.id === iterationDraft.provider)
      || eligible.find((p) => p.id === bee.provider && (!workerModel || matchesWorkerModel(p)))
      || eligible.find(matchesWorkerModel)
      || eligible.find((p) => p.id === wf.roles.worker)
      || eligible[0];
    dropdownRegistry.set(id, { iteration: { beeId: bee.id, providers, selected, fromIssues } });
  }
  return `
    <button type="button" class="hm-btn primary" data-action="iterate-bee" data-dd-id="${esc(id)}" data-bee-id="${esc(bee.id)}"
            aria-haspopup="dialog" aria-expanded="${open}" ${open ? 'aria-controls="hm-floating-dropdown"' : ''}
            ${busy ? 'disabled' : ''}>Iterate <span aria-hidden="true">▾</span></button>`;
}

function renderIterationPicker({ beeId, providers, selected }) {
  return `
    <form id="hm-floating-dropdown" class="hm-dd-menu is-multi-menu hm-iteration-picker" role="dialog" aria-labelledby="iteration-title">
      <div class="hm-dd-multi-head">
        <div class="hm-dd-multi-head-left">
          <span class="hm-dd-multi-title" id="iteration-title">Iterate Worker</span>
          <span class="hm-mini-chip amber hm-iteration-id" title="${esc(beeId)}">${esc(beeId)}</span>
        </div>
      </div>
      <div class="hm-dd-multi-list" data-scroll="iteration-models" role="radiogroup" aria-label="Iteration model">
        ${providers.map((p, index) => {
          const locked = p.priority === 'SAVE';
          const unavailable = p.installed === false;
          const checked = p.id === selected?.id;
          return `
            <label class="hm-dd-option is-multi hm-iteration-option ${checked ? 'selected' : ''} ${locked ? 'is-save-locked' : ''}">
              <span class="hm-dd-opt-left">
                <input type="radio" id="iteration-model-${index}" name="iteration-model" data-action="iteration-model" value="${esc(p.id)}"
                       ${checked ? 'checked' : ''} ${locked || unavailable ? 'disabled' : ''}>
                <span class="hm-dot" style="width:7px;height:7px;background:${modelDotColor(p.name, p.vendor || p.id)}"></span>
                <span class="hm-dd-opt-copy">
                  <span class="hm-dd-opt-name">${esc(p.name)}</span>
                  <span class="hm-dd-opt-sub">${esc(locked ? 'Save-locked · unlock in Models & quota' : p.modelLabel)}</span>
                </span>
              </span>
              <span class="hm-dd-opt-right">
                ${locked ? `<span class="hm-lock-tag">${ICONS.lock}Save</span>` : `<span class="hm-mini-chip ${unavailable ? '' : p.priority === 'BURN' ? 'amber' : 'teal'}">${unavailable ? 'Unavailable' : priorityDisplayLabel(p.priority)}</span>`}
              </span>
            </label>`;
        }).join('')}
        ${selected ? '' : '<div class="hm-dd-multi-foot">No eligible models. Check Models &amp; quota.</div>'}
      </div>
      <div class="hm-dd-multi-foot hm-iteration-footer">
        <label for="iteration-note">Focus note <span>· optional</span></label>
        <input type="text" id="iteration-note" value="${esc(iterationDraft.note)}"
               placeholder="Optional note (e.g. polish hover states or fix edge case)…">
        <div class="hm-iteration-actions">
          <button type="button" class="hm-btn" data-action="close-dropdown">Cancel</button>
          <button type="submit" class="hm-btn primary hm-iteration-run" aria-label="Run Iteration${selected ? ` with ${esc(selected.name)}` : ''}"
                  ${selected && !busy ? '' : 'disabled'}>${selected ? `Iterate with ${esc(selected.name)}` : 'Run Iteration'}</button>
        </div>
      </div>
    </form>`;
}

// --- Slide-Over Worker & Review Inspector Drawer ---
function renderInspectorDrawer(bee, wf) {
  const providers = payload?.usage?.providers || [];
  const [gate, verdict] = neonGate(bee, wf.targetQualityScore);
  const reports = selectedBeeLog?.reports || [];
  const lastReport = reports.filter((r) => r.text).at(-1);
  const solReport = reports.filter((r) => !r.escalated && r.text).at(-1);
  const astraReport = reports.filter((r) => r.escalated && r.text).at(-1);
  const parseSelfScore = (text) => {
    if (!text || typeof text !== 'string') return null;
    const m = text.match(/\bSELF_SCORE\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?\b/i);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 10) / 10 : null;
  };
  const reportScore = (r) => r?.text?.match(/\bSELF_SCORE\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:\/\s*10)?\b/im)?.[1];
  const solScore = Number.isFinite(bee.solScore) ? bee.solScore : null;
  const astraScore = parseSelfScore(astraReport?.text);
  const queenScore = Number.isFinite(bee.neonScore) ? bee.neonScore : null;

  const summary = bee.summary || '';
  const carbonNote = /^CARBON 2ND-OPINION\b/i.test(summary) ? summary : '';
  const neonNote = /^NEON (APPROVED|REJECTED)\b/i.test(summary) ? summary : (bee.verdict?.summary || '');
  const isTerminal = ['done', 'stopped', 'failed'].includes(bee.status);
  const completion = isTerminal || ['waiting', 'rework'].includes(gate) ? lastReport?.text : '';

  const snapshotLines = bee.recentLines || [];
  const detailedLines = selectedBeeLog?.lines || [];
  const activity = detailedLines.length && (!snapshotLines.length || snapshotLines.at(-1) === detailedLines.at(-1))
    ? detailedLines
    : snapshotLines;

  const escReports = reports.filter((r) => r.escalated);
  const escCount = bee.escalationAttempts > 0
    ? bee.escalationAttempts
    : (escReports.length > 0 ? escReports.length : (bee.escalatedToAstra ? 1 : 0));
  const escMax = bee.maxEscalationAttempts || wf.maxEscalationTries || 3;
  const builderMax = bee.maxSolAttempts ?? wf.maxSelfLoopTries;
  const solPassedTarget = Number.isFinite(solScore) && solScore >= wf.targetQualityScore;
  const firstTry = bee.status === 'done' && bee.solAttempts === 1 && solPassedTarget;
  const initialIteratorStates = {
    done: 'Completed · Unscored',
    working: `Try 1/${builderMax} · Running`,
    failed: `1/${builderMax} · Failed`,
    stopped: `1/${builderMax} · Stopped`,
    queued: `Queued · 0/${builderMax}`,
  };
  const iteratorState = bee.solAttempts > 0
    ? `${bee.solAttempts}/${builderMax}${firstTry ? ' · First try' : (bee.solAttempts === 1 ? ' try' : ' tries')}${bee.status === 'done' && solScore === null ? ' · Unscored' : ''}`
    : initialIteratorStates[bee.status];
  const escalatorState = bee.escalatedToAstra
    ? `Auto-Escalator tries ${escCount}/${escMax}`
    : (solPassedTarget
      ? 'Skipped · Passed'
      : (bee.status === 'done' ? 'Not triggered' : 'Standby'));

  // Normalize per-seat Review Council reviews + composite average
  const recordedCouncil = Array.isArray(bee.councilReviews) ? bee.councilReviews.filter((r) => r && typeof r === 'object') : [];
  const councilIds = wf.roles?.councilReviewers || [wf.roles?.secondReviewer || 'gemini_carbon'];
  const matchedRecorded = new Set();
  const findRecordedForSeat = (provId, prov) => {
    const pLow = String(provId || '').toLowerCase();
    const mLow = String(prov?.modelId || '').toLowerCase();
    const nLow = String(prov?.name || '').toLowerCase();
    for (let i = 0; i < recordedCouncil.length; i++) {
      if (matchedRecorded.has(i)) continue;
      const r = recordedCouncil[i];
      const rp = String(r.provider || '').toLowerCase();
      const rm = String(r.model || '').toLowerCase();
      const rn = String(r.name || '').toLowerCase();
      if ((rp && rp === pLow) || (rm && (rm === pLow || (mLow && rm === mLow))) || (rn && nLow && rn === nLow)) {
        matchedRecorded.add(i);
        return r;
      }
    }
    return null;
  };
  const councilSeatRows = [];
  councilIds.forEach((pid, idx) => {
    const prov = providers.find((p) => p.id === pid);
    const rec = findRecordedForSeat(pid, prov);
    const name = rec?.name || prov?.name || cleanModelName(pid, pid);
    const modelSub = rec?.model || prov?.modelId || pid;
    const score = rec && rec.score != null && rec.score !== '' && Number.isFinite(Number(rec.score))
      ? Math.round(Number(rec.score) * 10) / 10
      : null;
    councilSeatRows.push({
      seatTag: idx === 0 ? 'Lead' : `Seat #${idx + 1}`,
      isLead: idx === 0,
      provider: rec?.provider || pid,
      model: modelSub,
      name,
      dotColor: modelDotColor(name, rec?.provider || prov?.vendor || pid),
      score,
      verdict: rec?.verdict || (Number.isFinite(score) ? (score >= wf.targetQualityScore ? 'approved' : 'rework') : 'unscored'),
      summary: rec?.summary || '',
      blockers: Array.isArray(rec?.blockers) ? rec.blockers : [],
      hasRecord: Boolean(rec),
    });
  });
  recordedCouncil.forEach((r, idx) => {
    if (matchedRecorded.has(idx)) return;
    const score = r.score != null && r.score !== '' && Number.isFinite(Number(r.score))
      ? Math.round(Number(r.score) * 10) / 10
      : null;
    const name = r.name || cleanModelName(r.model, r.provider);
    councilSeatRows.push({
      seatTag: councilSeatRows.length === 0 ? 'Lead' : `Seat #${councilSeatRows.length + 1}`,
      isLead: councilSeatRows.length === 0,
      provider: r.provider || '',
      model: r.model || '',
      name,
      dotColor: modelDotColor(name, r.provider || r.model),
      score,
      verdict: r.verdict || (Number.isFinite(score) ? (score >= wf.targetQualityScore ? 'approved' : 'rework') : 'pending'),
      summary: r.summary || '',
      blockers: Array.isArray(r.blockers) ? r.blockers : [],
      hasRecord: true,
    });
  });

  const scoredSeats = councilSeatRows.filter((s) => Number.isFinite(s.score));
  const computedAvg = scoredSeats.length > 0
    ? Math.round((scoredSeats.reduce((acc, s) => acc + s.score, 0) / scoredSeats.length) * 10) / 10
    : null;
  const councilAvgScore = Number.isFinite(bee.councilAvgScore)
    ? bee.councilAvgScore
    : (computedAvg ?? (Number.isFinite(bee.carbonScore) ? bee.carbonScore : null));

  // Stage 03 status follows the Review Council policy & live per-seat scores.
  const secondPolicy = wf.secondReviewPolicy || 'mandatory';
  const reworkVerdicts = ['rework', 'reject', 'rejected', 'deny', 'denied', 'fail', 'failed'];
  const allConfiguredSeatsPassed = councilSeatRows.length > 0 && councilSeatRows.every((s) => {
    const verdict = String(s.verdict || '').trim().toLowerCase();
    return s.hasRecord && !reworkVerdicts.includes(verdict) &&
      (['approved', 'approve', 'pass'].includes(verdict) || (Number.isFinite(s.score) && s.score >= wf.targetQualityScore));
  });
  let secondStageState = 'Required · Pending';
  let secondStageCls = 'waiting';
  if (secondPolicy === 'off') {
    secondStageState = 'Off (Disabled in Settings)';
    secondStageCls = 'neutral';
  } else if (secondPolicy === 'mandatory' && scoredSeats.length > 0 && scoredSeats.length < councilSeatRows.length) {
    secondStageState = `${scoredSeats.length}/${councilSeatRows.length} seats · Pending`;
  } else if (Number.isFinite(councilAvgScore)) {
    const loggedN = scoredSeats.length;
    secondStageState = loggedN > 1
      ? `${loggedN}/${councilSeatRows.length} seats · Avg`
      : (secondPolicy === 'mandatory' ? 'Required · Scored' : 'Optional · Scored');
    secondStageCls = allConfiguredSeatsPassed && councilAvgScore >= wf.targetQualityScore ? 'approved' : 'waiting';
  } else if (allConfiguredSeatsPassed) {
    secondStageState = secondPolicy === 'mandatory' ? 'Required · Cleared' : 'Optional · Cleared';
    secondStageCls = 'approved';
  } else if (secondPolicy === 'optional') {
    secondStageState = 'Optional · Standby';
    secondStageCls = 'neutral';
  } else if (bee.status === 'done' && recordedCouncil.length === 0) {
    secondStageState = 'Unscored';
    secondStageCls = bee.needsNeonReview ? 'waiting' : 'neutral';
  }

  const councilSeatCount = Math.max(councilIds.length, councilSeatRows.length);
  const councilStageLabel = councilSeatCount > 1 ? `Review Council (${councilSeatCount})` : 'Review Council';
  const verdictMeta = (v) => {
    const low = String(v || '').trim().toLowerCase();
    if (low === 'approved' || low === 'approve') return ['approved', 'Approved'];
    if (low === 'pass' || low === 'passed' || low === 'cleared') return ['approved', 'Pass'];
    if (reworkVerdicts.includes(low)) return ['rework', 'Rework'];
    if (low === 'unscored' || low === 'not_reviewed') return ['neutral', 'Unscored'];
    return ['neutral', 'Pending'];
  };
  const seatReviewPending = bee.needsNeonReview || ['working', 'queued', 'reviewing'].includes(bee.status);
  const queenSummary = cleanSummaryText(neonNote) || {
    Unscored: 'No Queen Bee review recorded.',
    Reviewing: 'Queued for autonomous Queen Bee verification — no manual approval required.',
    Approved: bee.historicalShipped
      ? 'Shipped in earlier round.'
      : (Number.isFinite(queenScore) ? `Approved autonomously at ${scoreLabel(queenScore)}.` : 'Approved autonomously and shipped.'),
    Denied: 'Denied by quality gate — queued for rework.',
  }[verdict] || 'Managed autonomously by the Queen Bee orchestrator.';

  const renderStageDetail = (idx) => {
    if (idx === '01') {
      const iterModel = cleanModelName(bee.model, bee.provider);
      const iterNote = cleanSummaryText(solReport?.text || (!bee.escalatedToAstra ? (completion || (!carbonNote && !neonNote ? summary : '')) : ''))
        || (bee.historicalShipped ? 'Shipped in earlier round.' : 'Completed fast implementation pass.');
      return `
        <div class="hm-stage-detail-panel">
          <div class="hm-stage-detail-meta">
            <span class="hm-stage-detail-model">
              <span class="hm-dot" style="background:${modelDotColor(bee.model, bee.provider)}"></span>
              <span>${esc(iterModel)}</span>
            </span>
            <span class="mono" style="font-size:10.5px;color:var(--muted)">${esc(iteratorState)}</span>
          </div>
          <p class="hm-stage-detail-text">${esc(iterNote.slice(0, 420))}${iterNote.length > 420 ? '…' : ''}</p>
        </div>`;
    }
    if (idx === '02') {
      const escModel = providers.find((p) => p.id === wf.roles.escalation)?.name || 'Auto-Escalator';
      const escNote = bee.escalatedToAstra
        ? (cleanSummaryText(astraReport?.text || summary) || `Escalated for ${escCount}/${escMax} specialist pass${escCount === 1 ? '' : 'es'}.`)
        : (solPassedTarget ? 'Iterator met the quality target.' : 'No escalation was recorded.');
      return `
        <div class="hm-stage-detail-panel">
          <div class="hm-stage-detail-meta">
            <span class="hm-stage-detail-model">
              <span class="hm-dot" style="background:${modelDotColor(escModel, wf.roles.escalation)}"></span>
              <span>${esc(escModel)}</span>
            </span>
            <span class="mono" style="font-size:10.5px;color:var(--muted)">${esc(escalatorState)}</span>
          </div>
          <p class="hm-stage-detail-text">${esc(escNote.slice(0, 420))}${escNote.length > 420 ? '…' : ''}</p>
        </div>`;
    }
    if (idx === '03') {
      return `
        <div class="hm-council-scorecard" aria-label="Per-seat Review Council scorecard">
          <div class="hm-council-sc-head">
            <span class="hm-council-sc-title">${councilSeatRows.length} Council ${councilSeatRows.length === 1 ? 'Seat' : 'Seats'}</span>
            ${Number.isFinite(councilAvgScore)
              ? `<span class="hm-council-sc-avg">Composite avg <strong class="hm-gate-score-pill ${scorePillClass(councilAvgScore, wf.targetQualityScore)}">${esc(scoreLabel(councilAvgScore))}</strong></span>`
              : '<span class="mono" style="font-size:10.5px;color:var(--muted)">No individual score logged</span>'}
          </div>
          <div class="hm-council-sc-list">
            ${councilSeatRows.map((seat) => {
              const [vCls, vLbl] = verdictMeta(seat.verdict);
              const seatScoreCls = scorePillClass(seat.score, wf.targetQualityScore);
              const fallbackNote = seat.hasRecord
                ? 'Audit recorded with no additional written notes.'
                : (seatReviewPending ? 'Awaiting seat review.' : 'No council review recorded for this seat.');
              return `
                <div class="hm-council-sc-row ${seat.hasRecord ? 'is-logged' : ''}">
                  <div class="hm-council-sc-top">
                    <div class="hm-council-sc-seat">
                      <span class="hm-council-seat-tag ${seat.isLead ? 'is-lead' : ''}">${esc(seat.seatTag)}</span>
                      <span class="hm-dot" style="width:7px;height:7px;background:${seat.dotColor}"></span>
                      <span class="hm-council-sc-name">${esc(seat.name)}</span>
                    </div>
                    <div class="hm-council-sc-badges">
                      <span class="hm-gate ${vCls}">${esc(vLbl)}</span>
                      <span class="hm-gate-score-pill ${seatScoreCls}">${seat.score === null ? '—/10' : `${seat.score.toFixed(1)}/10`}</span>
                    </div>
                  </div>
                  <p class="hm-council-sc-note">${esc(cleanSummaryText(seat.summary) || fallbackNote)}</p>
                  ${seat.blockers.length > 0 ? `
                    <ul class="hm-council-sc-blockers">
                      ${seat.blockers.map((blk) => `<li>${esc(blk)}</li>`).join('')}
                    </ul>` : ''}
                </div>`;
            }).join('')}
          </div>
        </div>`;
    }
    const qProv = providers.find((p) => p.id === (wf.roles.queen || payload?.usage?.queen?.providerId));
    const qName = qProv?.name || 'Queen Bee';
    return `
      <div class="hm-stage-detail-panel">
        <div class="hm-stage-detail-meta">
          <span class="hm-stage-detail-model">
            <span class="hm-dot" style="background:${modelDotColor(qName, qProv?.vendor || wf.roles.queen)}"></span>
            <span>${esc(qName)}</span>
          </span>
          <span class="hm-gate ${gate}">${esc(verdict)}</span>
        </div>
        <p class="hm-stage-detail-text">${esc(queenSummary)}</p>
      </div>`;
  };

  const stages = [
    ['01', 'Iterator', iteratorState, solScore, solPassedTarget ? 'approved' : 'neutral'],
    ['02', 'Auto-Escalator', escalatorState, astraScore, bee.escalatedToAstra ? 'escalated' : (solPassedTarget ? 'approved' : 'neutral')],
    ['03', councilStageLabel, secondStageState, councilAvgScore, secondStageCls],
    ['04', 'Queen Bee Sign-Off', verdict, queenScore, gate],
  ];

  // Proof images discovered from bee.proofImages + log/report extraction
  const proofItems = selectedBeeLog?.proofImages || (bee.proofImages || []).map((p) => ({ path: p, name: p.split(/[\\/]/).pop() || p }));

  let escIdx = 0;

  const openCls = inspectorJustOpenedId === bee.id ? 'is-opening' : '';
  const closeCls = inspectorClosing ? 'is-closing' : '';

  const councilCardBody = (() => {
    if (recordedCouncil.length > 0) {
      const lines = recordedCouncil.map((r) => {
        const nm = r.name || cleanModelName(r.model, r.provider);
        const sc = r.score != null && r.score !== '' && Number.isFinite(Number(r.score)) ? ` (${scoreLabel(r.score)})` : '';
        return `${nm}${sc}${r.summary ? `: ${cleanSummaryText(r.summary)}` : ''}`;
      });
      return lines.join(' · ');
    }
    if (Number.isFinite(councilAvgScore)) {
      return cleanSummaryText(carbonNote) || `Composite score recorded (${scoreLabel(councilAvgScore)}). Click Stage 03 above to inspect per-seat scores.`;
    }
    return 'No individual council review logged.';
  })();

  return `
    <div class="hm-drawer-scrim ${openCls} ${closeCls}" data-action="close-inspect-backdrop"></div>
    <section class="hm-drawer is-fixed ${openCls} ${closeCls}" id="review-inspector" data-worker="${esc(bee.id)}" role="dialog" aria-modal="true" aria-labelledby="inspector-title" tabindex="-1">
        <header class="hm-drawer-head">
          <div class="hm-drawer-top">
            <div style="display:inline-flex;align-items:center;gap:8px">
              ${openedInspectorFromIssues ? `<button class="hm-btn" style="height:24px;padding:0 8px;font-size:11px" data-action="back-to-issues">← Issues</button>` : ''}
              <span class="hm-drawer-kicker">Worker &amp; Review Inspector</span>
            </div>
            <div class="hm-actions-group">
              ${bee.status === 'working' ? `<button class="hm-btn danger" data-action="stop-bee" data-bee-id="${esc(bee.id)}" ${busy ? 'disabled' : ''}>Stop</button>` : ''}
              ${['failed', 'stopped'].includes(bee.status) ? `<button class="hm-btn primary" data-action="retry-bee" data-bee-id="${esc(bee.id)}" ${busy ? 'disabled' : ''}>Retry</button>` : ''}
              ${bee.status === 'done' ? renderIterationTrigger(bee, wf) : ''}
              <button class="hm-icon-btn" data-action="close-inspect" aria-label="Close inspector" title="Close (Esc)">${ICONS.close}</button>
            </div>
          </div>

          <div class="hm-drawer-worker">
            ${renderWorkerAvatar(bee, 28)}
            <div style="min-width:0">
              <h3 id="inspector-title">${esc(bee.title || bee.id)}</h3>
              <code>${esc(bee.id)}</code>
            </div>
          </div>

          <div class="hm-drawer-meta">
            <span style="display:inline-flex;align-items:center;gap:5px;color:var(--text-soft);font-weight:550">
              <span class="hm-dot" style="background:${modelDotColor(bee.model, bee.provider)}"></span>
              ${renderWorkerRunnerBadge(bee, providers, { key: `inspector-${bee.id}`, inInspector: true })}
            </span>
            <span>·</span>
            ${(() => {
              const tt = buildWorkerTimeTooltip(bee);
              const attrs = tipAttrs(tt.title, tt.body);
              return `<span class="mono"><span class="hm-meta-tip" tabindex="0" ${attrs}>${esc(bee.status)}</span> · <span class="hm-meta-tip" tabindex="0" ${attrs}>${esc(fmtElapsed(bee.elapsedSec))}</span> · PID ${esc(bee.pid ?? '—')}</span>`;
            })()}
          </div>
          ${iterationFeedback?.beeId === bee.id ? `
            <div class="hm-iteration-status ${iterationFeedback.tone}" role="${iterationFeedback.tone === 'error' ? 'alert' : 'status'}">
              ${iterationFeedback.tone === 'success' ? ICONS.check : ''}
              <span>${esc(iterationFeedback.message)}</span>
            </div>` : ''}
        </header>

        <div class="hm-drawer-body" data-scroll="inspector">
          <ol class="hm-gate-steps" aria-label="Four-stage quality gate">
            ${stages.map(([idx, name, state, rawScore, badgeCls]) => {
              const isOpen = expandedInspectorStages.has(idx);
              const scoreTxt = scoreLabel(rawScore);
              const pillCls = scorePillClass(rawScore, wf.targetQualityScore);
              return `
                <li class="hm-gate-step-item ${isOpen ? 'is-expanded' : ''}" data-stage-item="${idx}">
                  <button type="button" class="hm-gate-stage-btn"
                          data-action="toggle-inspector-stage" data-stage-idx="${idx}"
                          aria-expanded="${isOpen}">
                    <span class="hm-gate-idx">${idx}</span>
                    <div class="hm-gate-info">
                      <b>${esc(name)}</b>
                      <span class="hm-gate ${badgeCls}">${esc(state)}</span>
                    </div>
                    <span class="hm-gate-right">
                      <strong class="hm-gate-score hm-gate-score-pill ${pillCls}">${esc(scoreTxt)}</strong>
                      <span class="hm-gate-chev" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>
                    </span>
                  </button>
                  ${isOpen ? renderStageDetail(idx) : ''}
                </li>`;
            }).join('')}
          </ol>

          <!-- Verification Proofs Thumbnail Gallery -->
          ${proofItems.length > 0 ? `
            <article class="hm-note-card">
              <div class="hm-note-head">
                <h4>Verification Proofs</h4>
                <span class="mono" style="font-size:11px;color:var(--muted)">${proofItems.length} ${proofItems.length === 1 ? 'screenshot' : 'screenshots'} · click to expand</span>
              </div>
              <div class="hm-proof-grid">
                ${proofItems.map((item) => {
                  const cached = proofImageCache.get(item.path);
                  return `
                    <button class="hm-proof-card" data-action="open-proof-lightbox" data-proof-path="${esc(item.path)}" data-proof-name="${esc(item.name)}" title="${esc(item.path)}">
                      <div class="hm-proof-thumb-wrap">
                        ${cached?.status === 'ok' && cached.dataUrl
                          ? `<img class="hm-proof-thumb" src="${cached.dataUrl}" alt="${esc(item.name)}">`
                          : `<span class="mono" style="font-size:10px;color:var(--muted)">${cached?.status === 'error' ? 'Unavailable' : 'Loading…'}</span>`}
                      </div>
                      <span class="hm-proof-caption">${esc(item.name)}</span>
                    </button>`;
                }).join('')}
              </div>
            </article>
          ` : ''}

          <article class="hm-note-card neon">
            <div class="hm-note-head">
              <h4>Queen Bee Autonomous Verdict</h4>
              <span class="hm-gate ${gate}">${esc(verdict)}</span>
            </div>
            <p class="hm-note-text">${esc(queenSummary)}</p>
          </article>

          <article class="hm-note-card carbon">
            <div class="hm-note-head">
              <h4>${esc(councilStageLabel)}</h4>
              <span class="hm-gate ${secondStageCls}">${esc(secondStageState)}</span>
            </div>
            <p class="hm-note-text">${esc(councilCardBody)}</p>
          </article>

          <article class="hm-note-card">
            <div class="hm-note-head">
              <h4>Attempt trail</h4>
              ${bee.solAttempts > 0 || bee.escalatedToAstra ? `
                <span class="mono" style="font-size:11px;color:var(--muted)">${[
                  bee.solAttempts > 0 ? `Iterator tries ${bee.solAttempts}/${builderMax}` : '',
                  bee.escalatedToAstra ? `Auto-Escalator tries ${escCount}/${escMax}` : '',
                ].filter(Boolean).join(' · ')}</span>` : ''}
            </div>
            ${reports.filter((r) => r.attempt !== null).map((r, i) => {
              const passLabel = r.escalated
                ? `Auto-Escalator Try ${++escIdx}/${escMax}`
                : `Iterator Try ${esc(r.attempt)}/${esc(builderMax)}`;
              return `
                <details data-detail="attempt-${i}">
                  <summary>${passLabel}${reportScore(r) ? ` · ${esc(reportScore(r))}/10` : ''}</summary>
                  <p class="hm-note-text" style="margin-top:6px">${esc(r.text || 'No report for this pass yet.')}</p>
                </details>`;
            }).join('') || '<p class="mono" style="margin:0;font-size:11px;color:var(--muted)">No individual pass reports in this log.</p>'}
          </article>

          <article class="hm-note-card">
            <div class="hm-note-head"><h4>${isTerminal || bee.needsNeonReview ? 'Worker completion' : 'Worker update'}</h4></div>
            <p class="hm-note-text">${esc(cleanSummaryText(completion || (!carbonNote && !neonNote && summary)) || (logStatus === 'Loading log…' ? logStatus : 'No worker report recorded.'))}</p>
            ${completion && summary && !carbonNote && !neonNote && summary !== completion ? `<p class="hm-note-text" style="color:var(--muted);border-top:1px solid var(--border-subtle);padding-top:6px">${esc(cleanSummaryText(summary))}</p>` : ''}
          </article>

          <article class="hm-note-card">
            <div class="hm-note-head">
              <h4>Worker log</h4>
              <span class="mono" style="font-size:10.5px;color:var(--muted)">Start ${esc(fmtClock(bee.startedAt))} · End ${esc(fmtClock(bee.endedAt))}</span>
            </div>
            ${bee.log ? `
              <button class="hm-log-path" data-action="open-log">${esc(bee.log)}</button>
              <div class="hm-actions-group">
                <button class="hm-btn" data-action="copy-log">Copy path</button>
                <button class="hm-btn" data-action="refresh-log">Reload log</button>
              </div>
            ` : ''}
            ${(logPathStatus || logStatus) ? `<span class="mono" style="font-size:11px;color:var(--muted)" role="status">${esc(logPathStatus || logStatus)}</span>` : ''}
            <details data-detail="log" open>
              <summary>Recent activity (${activity.length} lines)</summary>
              <pre class="hm-log-pre" data-scroll="log" tabindex="0">${esc(activity.join('\n') || 'No activity lines available.')}</pre>
            </details>
          </article>
        </div>
      </section>`;
}

// --- Master Render ---
function render() {
  const root = document.getElementById('app');
  if (!payload) {
    root.innerHTML = '<div class="loading-state">Connecting to HiveMind…</div>';
    return;
  }

  if (!VALID_NAVS.has(activeNav)) activeNav = 'project';

  const { usage, swarm } = payload;
  if (projectSettingsId && projectSettingsId !== swarm.activeProjectId) projectSettingsId = null;
  const wf = getWorkflow(usage);
  const pipe = swarm.pipeline || { stage: 'build', activeSkill: 'full-send', round: 1 };
  const solLoop = swarm.solLoop || { round: 0, maxRounds: wf.maxSelfLoopTries, status: 'standby', openFindings: 0, summary: '' };

  const scope = swarm;
  const scopeCounts = scope.counts || swarm.counts;

  const allWorkers = [...(scope.working || []), ...(scope.failedQueued || []), ...(scope.finished || [])];
  const nonQueenWorkers = allWorkers.filter((b) => !b.isQueen);
  const reviewQueue = nonQueenWorkers.filter((b) => b.needsNeonReview);
  const issueItems = collectIssueWorkers(nonQueenWorkers, wf.targetQualityScore);
  const meta = deriveHeaderMeta(swarm, nonQueenWorkers, pipe, solLoop, wf);

  const indexMap = new Map();
  nonQueenWorkers.forEach((b, i) => {
    indexMap.set(b.id, nonQueenWorkers.length - i);
  });

  const selectedBee = findBeeById(selectedBeeId);
  const showSidebar = uiPrefs.showLeftSidebar !== false;
  const showStackedUsage = activeNav === 'project' && (uiPrefs.usageDisplay === 'stacked' || uiPrefs.usageDisplay === 'minimal');
  const showClassicProto = activeNav === 'project' && uiPrefs.protocolBarStyle === 'classic';
  const showRail = activeNav === 'project' && uiPrefs.usageDisplay === 'rail' && !railCollapsed;
  const activeProjObj = payload?.projects?.active || (swarm.projects || []).find((p) => p.id === swarm.activeProjectId) || (swarm.projects || [])[0] || null;
  const activeTrackedProject = swarm.projects?.find((project) => project.id === swarm.activeProjectId);
  const renderState = captureRenderState(root);
  dropdownRegistry = new Map();

  let subTabsHtml = '';
  let mainStageBodyHtml = '';
  if (activeNav === 'models') {
    mainStageBodyHtml = renderModelsView(usage, wf);
  } else if (activeNav === 'settings') {
    mainStageBodyHtml = renderSettingsView();
  } else {
    const boardEntries = buildSwarmBoardEntries(swarm, nonQueenWorkers, wf);
    subTabsHtml = renderProjectSubTabs(boardEntries.length, nonQueenWorkers.length + 1);
    mainStageBodyHtml = renderOverviewStage(usage, swarm, scopeCounts, nonQueenWorkers, indexMap, meta, solLoop, wf, issueItems, boardEntries);
  }
  let drawerHtml = '';
  if (selectedBee) {
    drawerHtml = renderInspectorDrawer(selectedBee, wf);
  } else if (issuesDrawerOpen) {
    drawerHtml = renderIssuesDrawer(swarm, issueItems, reviewQueue, indexMap, meta, wf);
  }
  const projectSettingsHtml = renderProjectSettings(usage, swarm, wf);
  if (openDropdownId && !dropdownRegistry.has(openDropdownId)) {
    openDropdownId = null;
    openDropdownAnchorKey = '';
  }

  const lightboxHtml = lightboxProof ? `
    <div class="hm-lightbox-backdrop" data-action="close-lightbox-backdrop">
      <div class="hm-lightbox-dialog" role="dialog" aria-modal="true" aria-label="${esc(lightboxProof.name)}">
        <div class="hm-lightbox-head">
          <div style="min-width:0">
            <div style="font-size:13px;font-weight:650;color:var(--text)">${esc(lightboxProof.name)}</div>
            <div class="mono" style="font-size:10.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(lightboxProof.path)}</div>
          </div>
          <button class="hm-icon-btn" data-action="close-lightbox" aria-label="Close lightbox">${ICONS.close}</button>
        </div>
        <div class="hm-lightbox-img-wrap">
          <img class="hm-lightbox-img" src="${lightboxProof.dataUrl}" alt="${esc(lightboxProof.name)}">
        </div>
      </div>
    </div>` : '';

  const dropdownPortalHtml = renderActiveDropdownPortal();

  const useCompactHeader =
    !showSidebar ||
    uiPrefs.protocolBarStyle === 'classic' ||
    uiPrefs.usageDisplay === 'stacked' ||
    uiPrefs.usageDisplay === 'minimal';

  const headerHtml = useCompactHeader
    ? renderCompactTopStrip({
        swarm,
        uiPrefs,
        activeNav,
        activeProject: activeProjObj,
        workflowModeBadge: activeNav === 'project' && activeTrackedProject ? renderWorkflowModeBadge(activeTrackedProject) : '',
        projectsState: payload?.projects,
        projMenuOpen,
        manualPath,
        hiveEnabled,
        hiveBusy,
        pingInfo: getPingInfo(),
        busy,
        themeMode,
        hasSidebar: showSidebar,
        ICONS,
        renderBrandBeeSvg,
        getBrandStatus,
        tipAttrs,
        esc,
      })
    : renderTopBar(swarm, meta);

  const shortcutHtml = uiPrefs.showShortcutBar ? renderShortcutStrip() : '';
  const stackedUsageHtml = showStackedUsage ? renderGen1StackedUsage({ usage, rolesConfig, uiPrefs, busy, esc }) : '';
  const classicProtoHtml = showClassicProto ? renderClassicProtocolBar({ swarm, meta, busy, endNowArmed, esc }) : '';
  const quickDispatchHtml = renderQuickDispatch({
    providers: usage?.providers || [], draft: dispatchDraft, status: dispatchStatus,
    queuedCount: payload?.dispatchQueue?.queuedCount ?? 0, busy, orchestrationMode: rolesConfig.orchestrationMode,
    esc, renderCustomDropdown, modelDotColor,
  });

  domRenderCount += 1;
  const runnerTooltip = activeTipTrigger?.matches('[data-runner-tip]') ? {
    key: activeTipTrigger.dataset.runnerTip,
    open: describedTipTrigger === activeTipTrigger,
    pinned: Boolean(pinnedRunnerTip),
  } : null;
  root.innerHTML = `
    <div ${projectSettingsHtml ? 'inert' : ''} class="hm-layout ${showSidebar ? '' : 'no-sidebar'} ${showRail ? '' : 'no-rail'}">
      ${showSidebar ? renderSidebar(swarm) : ''}
      <main class="hm-main">
        ${headerHtml}
        ${shortcutHtml}
        ${stackedUsageHtml}
        ${classicProtoHtml}
        ${quickDispatchHtml}
        ${subTabsHtml}
        <div class="hm-stage-wrap" id="hm-stage-wrap">
          <div class="hm-stage-viewport" id="hm-stage-viewport">
            ${mainStageBodyHtml}
          </div>
        </div>
      </main>
      ${showRail ? renderRightRail(usage, reviewQueue) : ''}
    </div>
    ${drawerHtml}
    ${lightboxHtml}
    ${projectSettingsHtml}
    ${dropdownPortalHtml}
  `;

  if (railTransition) {
    const rail = root.querySelector('.hm-rail');
    if (rail) {
      railTransition.element = rail;
      applyRailSlide(railTransition);
    }
  }

  // Upgrade Gen 1 Classic's topbar theme slot into the unified 3-way SVG morph button without modifying gen1_view.js
  const g1ThemeSlot = root.querySelector('.hm-g1-topbar .hm-theme-icons');
  if (g1ThemeSlot) {
    g1ThemeSlot.outerHTML = renderThemeMorphButton({ compact: true });
  }
  triggerThemeMorphIfNeeded();
  restoreRenderState(root, renderState);
  restoreRunnerTooltip(root, runnerTooltip);
  positionFloatingDropdown();
  document.documentElement.classList.toggle('hm-project-settings-open', Boolean(projectSettingsHtml));
  if (projectSettingsHtml && !document.activeElement.closest('#project-settings-modal, #hm-floating-dropdown')) {
    document.getElementById('project-settings-modal')?.focus({ preventScroll: true });
  }

  // Mount or pause the PixiJS WebGL2 Honeycomb Hive Graph cleanly (0% GPU/CPU when off Graph->Hive or disabled!)
  if (pixiHiveGraph) {
    if (uiPrefs.honeycombGraph !== false && activeNav === 'project' && projectSubTab === 'graph' && graphMode !== 'pipeline') {
      const hiveHost = document.getElementById('hm-hive-canvas-host');
      if (hiveHost) {
        pixiHiveGraph.mount(hiveHost, { swarm, nonQueenWorkers, wf, selectedBeeId, animatedBees: uiPrefs.animatedBees });
      }
    } else {
      pixiHiveGraph.stop();
    }
  }

  // Sync live data to the Draggable Floating 3D Queen Bee companion node (without disturbing drag/3D state!)
  if (floatingQueen) {
    const brandSt = getBrandStatus(swarm);
    const queenBee = swarm.queen;
    const queenProv = (usage.providers || []).find((p) => p.id === (usage.routes?.head?.provider || wf.roles?.queen));
    const qModelName = cleanModelName(queenBee?.model || queenProv?.name || 'Gemini 4 Neon', queenBee?.provider || queenProv?.id);
    const qDot = modelDotColor(qModelName, queenBee?.provider || queenProv?.id);
    const qSummary = cleanSummaryText(queenBee?.summary || swarm.solLoop?.summary || swarm.header?.subtitle) || brandSt.tipBody;
    floatingQueen.updateData({
      modelName: qModelName,
      dotColor: qDot,
      statusLabel: brandSt.label,
      statusCls: brandSt.cls,
      summary: qSummary,
      activeWorkers: scopeCounts.working || 0,
      totalWorkers: scopeCounts.total || 0,
      proto: meta.proto,
      busy,
    });
  }
}

// --- Server RPC & Polling (Zero Mid-Game DOM Rebuilds + Content-Hash Skip!) ---
let deferredPollPayload = null;
let lastPollContentSig = '';
let domRenderCount = 0;

function flushDeferredPoll() {
  if (!deferredPollPayload || busy || inspectorClosing || stageTransitionActive || scrimDiorama?.isArcadePlaying?.()) return;
  const next = deferredPollPayload;
  deferredPollPayload = null;
  const sig = JSON.stringify(next);
  payload = next;
  syncFromPayload(next);
  if (sig !== lastPollContentSig) {
    lastPollContentSig = sig;
    render();
  }
}

async function closeProjectSettings() {
  const dialog = document.getElementById('project-settings-modal');
  if (!dialog || dialog.dataset.closing) return;
  dialog.dataset.closing = '1';
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await dialog.parentElement.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 120,
      easing: 'ease-in',
      fill: 'forwards',
    }).finished.catch(() => {});
  }
  projectSettingsId = null;
  settingsStatus = '';
  openDropdownId = null;
  openDropdownAnchorKey = '';
  render();
  document.querySelector(projectSettingsTrigger)?.focus({ preventScroll: true });
}

async function openProjectSettings(trigger) {
  if (busy) return;
  const projectId = trigger.dataset.projectId;
  if (!projectId) return;
  const origin = trigger.classList.contains('hm-workflow-mode-badge') ? '.hm-workflow-mode-badge'
    : trigger.classList.contains('hm-proj-status') ? '.hm-proj-status' : '.hm-topbar .hm-project-gear';
  if (projectId !== payload?.swarm?.activeProjectId) {
    const result = await runTool('app_switch_project', { projectId });
    if (!result.ok || result.structured?.swarm?.activeProjectId !== projectId) return;
  }
  projectSettingsTrigger = `${origin}[data-project-id="${CSS.escape(projectId)}"]`;
  selectedBeeId = null;
  selectedBeeLog = null;
  issuesDrawerOpen = false;
  lightboxProof = null;
  openDropdownId = null;
  openDropdownAnchorKey = '';
  projMenuOpen = false;
  queenMenuOpen = false;
  floatingQueen?.closePopover();
  scrimDiorama.stop();
  stopScrimPearlWave();
  cancelStageWaveTransition();
  projectSettingsId = projectId;
  benchmarksProjectId = null;
  settingsStatus = '';
  render();
  const dialog = document.getElementById('project-settings-modal');
  if (dialog && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dialog.animate([
      { opacity: 0, transform: 'translateY(6px) scale(0.99)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 180, easing: 'ease-out' });
  }
  dialog?.querySelector('[data-action="close-project-settings"]')?.focus();
}

async function runTool(name, args = {}) {
  if (busy) return { ok: false, error: 'Busy' };
  if (name === 'app_update_workflow_settings' && projectSettingsId) {
    args = { ...args, projectId: projectSettingsId };
  }
  busy = true;
  mutationVersion += 1;
  render();
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.isError) {
      return { ok: false, error: res.content?.[0]?.text || 'Action rejected by server.' };
    }
    if (res?.structuredContent?.usage && res?.structuredContent?.swarm) {
      payload = res.structuredContent;
      deferredPollPayload = null;
      lastPollContentSig = JSON.stringify(payload);
      syncFromPayload(res.structuredContent);
      return { ok: true, structured: res.structuredContent };
    }
    if (res?.structuredContent) {
      syncFromPayload(res.structuredContent);
    }
    return { ok: true, structured: res?.structuredContent || null };
  } catch (err) {
    console.error(err);
    return { ok: false, error: err?.message || 'Server tool call failed.' };
  } finally {
    busy = false;
    render();
  }
}

async function submitIteration({ beeId, selected, fromIssues }, note) {
  if (busy || !selected) return;
  openDropdownId = null;
  openDropdownAnchorKey = '';
  iterationFeedback = { beeId, message: `Queuing iteration with ${selected.name}…`, tone: 'pending' };
  if (fromIssues) inspectBeeById(beeId, true);
  const result = await runTool('app_iterate_bee', {
    beeId, extraRounds: 3, provider: selected.id, model: selected.name, note,
  });
  iterationFeedback = result.ok
    ? { beeId, message: `Queued iteration with ${selected.name} · ready for Coordinator`, tone: 'success' }
    : { beeId, message: `Could not queue iteration. ${result.error}`, tone: 'error' };
  render();
  if (result.ok && app.getHostCapabilities()?.message) {
    const feedback = iterationFeedback;
    const focus = note ? `\nFocus note: ${JSON.stringify(note)}` : '';
    try {
      await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: `Run the queued iteration for worker "${beeId}" with ${selected.name} (${selected.id}).${focus}` }],
      });
    } catch {
      if (iterationFeedback === feedback) {
        iterationFeedback = { ...feedback, message: `${feedback.message}. The host chat message could not be sent.` };
        render();
      }
    }
  }
}

function editingRetryCap() {
  const input = document.activeElement;
  return input?.matches('.hm-retry-input, #project-settings-modal input[type=range]') &&
    (input.value !== input.defaultValue || input.validity.badInput || input.matches('input[type=range]:active'));
}

async function pollSnapshot() {
  if (editingRetryCap()) return;
  if (inFlightPoll || busy || openDropdownId || settingsDrag || inspectorClosing || stageTransitionActive || Date.now() < themeMorphActiveUntil || scrimDiorama?.isArcadePlaying?.()) return;
  inFlightPoll = true;
  const version = mutationVersion;
  try {
    const res = await app.callServerTool({ name: 'usage_swarm_snapshot', arguments: {} });
    if (mutationVersion === version && !editingRetryCap() && !settingsDrag && !inspectorClosing && !stageTransitionActive && res?.structuredContent?.usage && res?.structuredContent?.swarm) {
      const nextPayload = res.structuredContent;
      // NEVER rebuild 200+ DOM rows via root.innerHTML while playing any arcade game (zero Flappy Bee pipe stutter!)
      if (scrimDiorama?.isArcadePlaying?.()) {
        deferredPollPayload = nextPayload;
        payload = nextPayload;
        return;
      }
      const nextSig = JSON.stringify(nextPayload);
      if (nextSig === lastPollContentSig) {
        payload = nextPayload;
        return;
      }
      const previous = findBeeById(selectedBeeId);
      payload = nextPayload;
      lastPollContentSig = nextSig;
      syncFromPayload(nextPayload);
      const current = findBeeById(selectedBeeId);
      if (previous && current && ['status', 'solAttempts', 'escalatedToAstra', 'log'].some((f) => previous[f] !== current[f])) {
        if (previous.log !== current.log) selectedBeeLog = null;
        void loadBeeLog(current.id);
      } else {
        render();
      }
    }
  } catch { /* ignore transient poll errors */ }
  finally {
    inFlightPoll = false;
  }
}

async function loadProofThumbnails(items) {
  for (const item of (items || [])) {
    if (!item?.path || proofImageCache.has(item.path)) continue;
    proofImageCache.set(item.path, { status: 'loading', name: item.name });
    try {
      const res = await app.callServerTool({ name: 'app_read_proof_image', arguments: { path: item.path } });
      const sc = res?.structuredContent;
      if (!res?.isError && sc?.dataUrl) {
        proofImageCache.set(item.path, { status: 'ok', dataUrl: sc.dataUrl, name: sc.name || item.name });
      } else {
        proofImageCache.set(item.path, { status: 'error', name: item.name });
      }
    } catch {
      proofImageCache.set(item.path, { status: 'error', name: item.name });
    }
    if (!scrimDiorama?.isArcadePlaying?.()) render();
  }
}

async function loadBeeLog(beeId) {
  const reqId = ++logRequest;
  logStatus = 'Loading log…';
  logPathStatus = '';
  if (!scrimDiorama?.isArcadePlaying?.()) render();
  try {
    const res = await app.callServerTool({ name: 'app_read_bee_log', arguments: { beeId } });
    if (reqId !== logRequest) return;
    const detail = res?.structuredContent;
    if (!detail?.log) throw new Error('Log unavailable');
    selectedBeeLog = { ...detail.log, reports: detail.reports, proofImages: detail.proofImages || [] };
    logStatus = detail.log.exists ? '' : 'Log file unavailable.';
    if (selectedBeeLog.proofImages.length > 0) {
      void loadProofThumbnails(selectedBeeLog.proofImages);
    }
  } catch {
    if (reqId !== logRequest) return;
    logStatus = 'Could not load the detailed log.';
  }
  if (!scrimDiorama?.isArcadePlaying?.()) render();
}

// --- HiveMind v3.8.1 — Frosted-Pearl Halftone Micro-Dot Silk S-Ribbon Transition Engine (0% idle CPU at rest) ---
const DOT_WAVE_BANDS = 3; // 0 = leading edge, 1 = luminous core, 2 = accent-warmed trailing edge (all theme-derived)
const DOT_WAVE_LEVELS = 8;
const DOT_WAVE_BUCKETS = DOT_WAVE_BANDS * DOT_WAVE_LEVELS;
const TWO_PI = Math.PI * 2;
let pearlWaveVariantIdx = 0;
const microBeeStampAtlases = new WeakMap();
let railBeeStampFrames;

function waveBeesEnabled() {
  return uiPrefs.railBees !== false && uiPrefs.animatedBees !== false && !reducedMotionQuery?.matches;
}

function bakeHiveBeeStamp(wingUp, facingLeft, wingTint, scale) {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 16 * scale;
  const ctx = stamp.getContext('2d');
  if (!ctx) return stamp;
  // Use the same worker silhouette, stripes, and antenna as the badges and Pixi graph.
  ctx.setTransform(facingLeft ? -scale : scale, 0, 0, scale, facingLeft ? stamp.width : 0, 0);
  const { wings, body } = arcadeBeePixels({ active: true, wingUp });
  ctx.globalAlpha = wingUp ? 0.86 : 0.65;
  for (const [x, y, w, h, color] of wings) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = wingTint;
    ctx.fillRect(x, y, w, h);
  }
  ctx.globalAlpha = 1;
  for (const [x, y, w, h, color] of body) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  return stamp;
}

function getMicroBeeStampAtlas(palette) {
  let atlas = microBeeStampAtlases.get(palette);
  if (!atlas) {
    atlas = palette.bands.map(([, color]) => [
      bakeHiveBeeStamp(true, false, rgbaStr(color, 0.34), 2),
      bakeHiveBeeStamp(false, false, rgbaStr(color, 0.34), 2),
    ]);
    microBeeStampAtlases.set(palette, atlas);
  }
  return atlas;
}

function getRailBeeStampFrames() {
  railBeeStampFrames ??= [false, true].map((facingLeft) => [
    bakeHiveBeeStamp(true, facingLeft, 'rgba(255, 219, 136, 0.34)', 3),
    bakeHiveBeeStamp(false, facingLeft, 'rgba(255, 219, 136, 0.14)', 3),
  ]);
  return railBeeStampFrames;
}

function drawHiveCanvasBee(ctx, stamp, x, y, size) {
  const half = size * 0.5;
  ctx.drawImage(stamp, x - half, y - half, size, size);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function nextPearlWaveSeed() {
  pearlWaveVariantIdx = (pearlWaveVariantIdx + 1) % 6;
  const presets = [
    { angle: 0.74,  sPhase: 0.35, sAmp: 0.135, dir: 1  },
    { angle: 0.62,  sPhase: 1.85, sAmp: 0.145, dir: 1  },
    { angle: 0.84,  sPhase: 3.10, sAmp: 0.125, dir: -1 },
    { angle: 0.70,  sPhase: 4.55, sAmp: 0.150, dir: 1  },
    { angle: 0.56,  sPhase: 2.40, sAmp: 0.130, dir: -1 },
    { angle: 0.80,  sPhase: 0.95, sAmp: 0.140, dir: 1  },
  ];
  return presets[pearlWaveVariantIdx];
}

function createDotGrid(w, h, targetStep = 5.5, pad = 28) {
  const adaptiveStep = Math.max(targetStep, Math.sqrt(((w + pad * 2) * (h + pad * 2)) / 24000));
  const step = Number(adaptiveStep.toFixed(2));
  const cols = Math.ceil((w + pad * 2) / step) + 1;
  const rows = Math.ceil((h + pad * 2) / step) + 1;
  const count = cols * rows;
  const baseX = new Float32Array(count);
  const baseY = new Float32Array(count);
  const normX = new Float32Array(count);
  const normY = new Float32Array(count);
  const invW = 1 / Math.max(1, w);
  const invH = 1 / Math.max(1, h);

  let idx = 0;
  for (let r = 0; r < rows; r++) {
    const gy = -pad + r * step;
    const ny = gy * invH;
    const rowShift = (r & 1) ? step * 0.5 : 0;
    for (let c = 0; c < cols; c++) {
      const gx = -pad + c * step + rowShift;
      baseX[idx] = gx;
      baseY[idx] = gy;
      normX[idx] = gx * invW;
      normY[idx] = ny;
      idx++;
    }
  }
  return { count, baseX, baseY, normX, normY, step };
}

// Theme-adaptive silk-wave palette: veil, vignette, ribbon sheen and halftone dots are all derived
// from the live theme tokens (--bg / --surface / --accent / --text) so the transition blends into
// every palette (amber, cyan, emerald, amethyst, sakura, sandstone) in both light and dark mode.
const WAVE_FALLBACK = {
  dark: { bg: [12, 13, 16], surface: [20, 22, 27], accent: [221, 162, 54], text: [243, 244, 246] },
  light: { bg: [248, 249, 251], surface: [255, 255, 255], accent: [221, 162, 54], text: [17, 24, 39] },
};
let wavePaletteCache = null;
let wavePaletteKey = '';

function parseCssColor(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return null;
  if (v[0] === '#') {
    let hex = v.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.slice(0, 3).split('').map((c) => c + c).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    const n = parseInt(hex.slice(0, 6), 16);
    return Number.isNaN(n) ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (!m) return null;
  const rgb = [m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))));
  return rgb.some((x) => Number.isNaN(x)) ? null : rgb;
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgbaStr(c, a) {
  return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, a).toFixed(3) + ')';
}

function readThemeWavePalette() {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const isDark = root?.dataset?.theme !== 'light';
  const key = (isDark ? 'd' : 'l') + '|' + (root?.dataset?.palette || '') + '|' + (root?.getAttribute('style') || '');
  if (wavePaletteCache && key === wavePaletteKey) return wavePaletteCache;

  const fb = isDark ? WAVE_FALLBACK.dark : WAVE_FALLBACK.light;
  let cs = null;
  try { cs = root ? getComputedStyle(root) : null; } catch { cs = null; }
  const tok = (name) => (cs ? parseCssColor(cs.getPropertyValue(name)) : null);
  const bg = tok('--bg') || fb.bg;
  const surface = tok('--surface') || tok('--panel') || fb.surface;
  const accent = tok('--accent') || fb.accent;
  const text = tok('--text') || fb.text;

  let pal;
  if (isDark) {
    // Deep veil from the theme's own surfaces + ~6% accent warmth (zero cold slate cast).
    const veil = mixRgb(mixRgb(bg, surface, 0.35), accent, 0.06);
    const pearl = mixRgb(text, [255, 255, 255], 0.35);
    const lead = mixRgb(pearl, accent, 0.06);
    const core = mixRgb(pearl, accent, 0.10);
    const trail = mixRgb(pearl, accent, 0.24);
    pal = {
      isDark,
      veil,
      vignetteIn: mixRgb(veil, mixRgb(text, accent, 0.5), 0.07),
      vignetteOut: mixRgb(veil, [0, 0, 0], 0.45),
      sheen: [mixRgb(pearl, accent, 0.12), mixRgb(pearl, accent, 0.20), mixRgb(pearl, accent, 0.26)],
      bands: [
        [mixRgb(veil, lead, 0.72), lead],
        [mixRgb(veil, core, 0.80), core],
        [mixRgb(veil, trail, 0.76), trail],
      ],
      coreHighlight: null,
    };
  } else {
    // Soft frosted veil from --bg/--surface + ~3.5% accent (ivory on amber/sandstone, mint on emerald...).
    const veil = mixRgb(mixRgb(bg, surface, 0.5), accent, 0.035);
    const ink = (t, acc) => mixRgb(mixRgb(text, veil, t), accent, acc);
    pal = {
      isDark,
      veil,
      vignetteIn: mixRgb(surface, [255, 255, 255], 0.6),
      vignetteOut: mixRgb(mixRgb(veil, text, 0.05), accent, 0.04),
      sheen: [mixRgb(surface, accent, 0.03), mixRgb(surface, accent, 0.05), mixRgb(surface, accent, 0.09)],
      bands: [
        [ink(0.66, 0.06), ink(0.84, 0.08)],
        [ink(0.68, 0.08), ink(0.86, 0.10)],
        [ink(0.68, 0.20), ink(0.84, 0.26)],
      ],
      coreHighlight: mixRgb(surface, accent, 0.04),
    };
  }

  const buckets = new Array(DOT_WAVE_BUCKETS);
  for (let b = 0; b < DOT_WAVE_BUCKETS; b++) {
    const band = Math.floor(b / DOT_WAVE_LEVELS);
    const k = (b % DOT_WAVE_LEVELS) / (DOT_WAVE_LEVELS - 1);
    const [lo, hi] = pal.bands[band];
    buckets[b] = mixRgb(lo, hi, k);
  }
  pal.buckets = buckets;

  wavePaletteCache = pal;
  wavePaletteKey = key;
  return pal;
}

function pearlDotBucketOpacity(b, env, pal) {
  const k = (b % DOT_WAVE_LEVELS) / (DOT_WAVE_LEVELS - 1);
  if (pal.isDark) {
    return Math.min(0.76, (0.06 + Math.pow(k, 1.35) * 0.68) * env);
  }
  const band = Math.floor(b / DOT_WAVE_LEVELS);
  if (band === 1 && k > 0.74 && pal.coreHighlight) {
    return Math.min(0.96, (0.60 + (k - 0.74) * 1.4) * env);
  }
  return Math.min(0.68, (0.12 + Math.pow(k, 1.15) * 0.54) * env);
}

function paintPearlSilkRibbon(ctx, w, h, grid, bucketPts, {
  phase,
  veilAlpha,
  ribbonEnv,
  ribbonPos,
  seed,
  palette = null,
}) {
  const pal = palette || readThemeWavePalette();
  const isDark = pal.isDark;
  if (veilAlpha > 0.004) {
    ctx.fillStyle = rgbaStr(pal.veil, Math.min(0.94, veilAlpha));
    ctx.fillRect(0, 0, w, h);

    const edgeGrad = ctx.createRadialGradient(
      w * 0.5, h * 0.48, Math.min(w, h) * 0.15,
      w * 0.5, h * 0.48, Math.max(w, h) * 0.78,
    );
    edgeGrad.addColorStop(0, rgbaStr(pal.vignetteIn, (isDark ? 0.12 : 0.18) * veilAlpha));
    edgeGrad.addColorStop(1, rgbaStr(pal.vignetteOut, (isDark ? 0.22 : 0.24) * veilAlpha));
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, w, h);
  }

  if (ribbonEnv <= 0.004) return;

  const angle = seed?.angle ?? 0.74;
  const sPhase = seed?.sPhase ?? 0.35;
  const sAmp = seed?.sAmp ?? 0.135;
  const dir = seed?.dir ?? 1;
  const ux = Math.cos(angle) * dir;
  const uy = Math.sin(angle);
  const tx = -uy;
  const ty = ux;

  // Bandless, infinitely feathered Gaussian Silk S-Ribbon Glow (ZERO stepped concentric stripes!)
  ctx.save();
  const diagSpan = Math.hypot(w, h) * 0.72;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const puffCount = 18;
  const puffR = Math.max(120, Math.min(w, h) * 0.28);
  for (let i = 0; i <= puffCount; i++) {
    const across = -0.86 + (i / puffCount) * 1.72;
    const curve = sAmp * Math.sin(across * 3.7 + sPhase + phase * 1.15)
                + (sAmp * 0.38) * Math.cos(across * 6.2 - phase * 0.85);
    const along = ribbonPos + curve;
    const sx = cx + (along * ux + across * tx) * diagSpan;
    const sy = cy + (along * uy + across * ty) * diagSpan;
    if (sx < -puffR || sx > w + puffR || sy < -puffR || sy > h + puffR) continue;
    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, puffR);
    const [s0, s1, s2] = pal.sheen;
    if (isDark) {
      rg.addColorStop(0.00, rgbaStr(s0, 0.072 * ribbonEnv));
      rg.addColorStop(0.38, rgbaStr(s1, 0.036 * ribbonEnv));
      rg.addColorStop(0.74, rgbaStr(s2, 0.012 * ribbonEnv));
      rg.addColorStop(1.00, rgbaStr(s2, 0));
    } else {
      rg.addColorStop(0.00, rgbaStr(s0, 0.44 * ribbonEnv));
      rg.addColorStop(0.36, rgbaStr(s1, 0.22 * ribbonEnv));
      rg.addColorStop(0.72, rgbaStr(s2, 0.07 * ribbonEnv));
      rg.addColorStop(1.00, rgbaStr(s0, 0));
    }
    ctx.fillStyle = rg;
    ctx.fillRect(sx - puffR, sy - puffR, puffR * 2, puffR * 2);
  }
  ctx.restore();

  // Halftone stamps are drawn only along the moving S-ribbon crest.
  const beeAtlas = waveBeesEnabled() ? getMicroBeeStampAtlas(pal) : null;
  const wingTick = (phase * 10) | 0;
  for (let b = 0; b < DOT_WAVE_BUCKETS; b++) bucketPts[b].length = 0;

  const { count, baseX, baseY, normX, normY } = grid;
  const invDiag = 1 / Math.max(1, diagSpan);

  for (let i = 0; i < count; i++) {
    const dx = baseX[i] - cx;
    const dy = baseY[i] - cy;
    const along = (dx * ux + dy * uy) * invDiag;
    if (Math.abs(along - ribbonPos) > 0.44) continue;

    const across = (dx * tx + dy * ty) * invDiag;
    const curve = sAmp * Math.sin(across * 3.7 + sPhase + phase * 1.15)
                + (sAmp * 0.38) * Math.cos(across * 6.2 - phase * 0.85);
    const d = along - (ribbonPos + curve);
    if (Math.abs(d) > 0.27) continue;

    const crest = Math.exp(-(d * d) / (0.125 * 0.125));
    const shimmer = 0.84 + 0.16 * Math.sin(normX[i] * 14 + normY[i] * 11 - phase * 2.2);
    const elev = Math.max(0, Math.min(1, crest * shimmer));
    if (elev < 0.055) continue;

    const lift = crest * 3.4;
    const px = baseX[i] + ux * lift;
    const py = baseY[i] + uy * lift;
    if (px < -3 || px > w + 3 || py < -3 || py > h + 3) continue;

    const radius = 0.68 + Math.pow(elev, 1.15) * 0.84;
    let band = 1;
    if (d < -0.048) band = 0;
    else if (d > 0.048) band = 2;

    const lvl = Math.min(DOT_WAVE_LEVELS - 1, Math.max(0, (elev * DOT_WAVE_LEVELS) | 0));
    bucketPts[band * DOT_WAVE_LEVELS + lvl].push(px, py, radius, i);
  }

  for (let b = 0; b < DOT_WAVE_BUCKETS; b++) {
    const pts = bucketPts[b];
    if (!pts.length) continue;
    const opacity = pearlDotBucketOpacity(b, ribbonEnv, pal);
    const band = Math.floor(b / DOT_WAVE_LEVELS);
    if (beeAtlas) {
      const frames = beeAtlas[band];
      ctx.globalAlpha = opacity;
      for (let j = 0; j < pts.length; j += 4) {
        const frame = (wingTick + pts[j + 3]) & 1;
        const jitter = frame ? 0.38 : -0.38;
        const size = Math.min(11, Math.max(5, 5 + (pts[j + 2] - 0.68) * 6.5));
        drawHiveCanvasBee(ctx, frames[frame], pts[j] + jitter, pts[j + 1] - jitter * 0.55, size);
      }
      continue;
    }
    const highlight = !isDark && band === 1 && b % DOT_WAVE_LEVELS >= 6;
    ctx.fillStyle = rgbaStr((highlight && pal.coreHighlight) || pal.buckets[b], opacity);
    ctx.beginPath();
    for (let j = 0; j < pts.length; j += 4) {
      const x = pts[j];
      const y = pts[j + 1];
      const r = pts[j + 2];
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TWO_PI);
    }
    ctx.fill();
  }
  if (beeAtlas) ctx.globalAlpha = 1;
}

// Organic multi-lobe feathered center cloud-bloom CSS mask (channels Gemini Nano Banana 3 00:13–00:15!)
function buildCloudBloomMask(progress) {
  if (progress >= 0.96) return 'none';
  const rMain = progress * 116;
  const rFeather = rMain + 26;
  const rLobeA = progress * 102;
  const rLobeB = progress * 108;
  const rLobeC = progress * 96;
  return [
    `radial-gradient(ellipse at 50% 48%, #000 ${Math.max(0, rMain - 14).toFixed(1)}%, rgba(0,0,0,0.62) ${rMain.toFixed(1)}%, transparent ${rFeather.toFixed(1)}%)`,
    `radial-gradient(circle at 41% 44%, #000 ${Math.max(0, rLobeA - 18).toFixed(1)}%, rgba(0,0,0,0.48) ${rLobeA.toFixed(1)}%, transparent ${(rLobeA + 28).toFixed(1)}%)`,
    `radial-gradient(circle at 59% 53%, #000 ${Math.max(0, rLobeB - 18).toFixed(1)}%, rgba(0,0,0,0.48) ${rLobeB.toFixed(1)}%, transparent ${(rLobeB + 28).toFixed(1)}%)`,
    `radial-gradient(circle at 48% 60%, #000 ${Math.max(0, rLobeC - 16).toFixed(1)}%, rgba(0,0,0,0.42) ${rLobeC.toFixed(1)}%, transparent ${(rLobeC + 26).toFixed(1)}%)`,
  ].join(', ');
}

// Strictly Transition-Only 3D Topographic Micro-Dot Wave Controller (0% idle CPU once settled!)
let waveCanvasEl = null;
let waveRafId = null;

function ensureWaveCanvas() {
  if (!waveCanvasEl) {
    waveCanvasEl = document.createElement('canvas');
    waveCanvasEl.id = 'hm-wave-canvas';
    waveCanvasEl.className = 'hm-wave-canvas';
    waveCanvasEl.setAttribute('aria-hidden', 'true');
    waveCanvasEl.style.display = 'none';
    document.body.appendChild(waveCanvasEl);
  }
  return waveCanvasEl;
}

function stopTopoDotWave() {
  if (waveRafId !== null) {
    cancelAnimationFrame(waveRafId);
    waveRafId = null;
  }
  if (waveCanvasEl) {
    const ctx = waveCanvasEl.getContext('2d');
    if (ctx && waveCanvasEl.width > 0 && waveCanvasEl.height > 0) {
      ctx.clearRect(0, 0, waveCanvasEl.width, waveCanvasEl.height);
    }
    waveCanvasEl.style.display = 'none';
    waveCanvasEl.width = 0;
    waveCanvasEl.height = 0;
  }
}

function playTopoDotWave({
  targetSelector = null,
  duration = 520,
  zIndex = 50,
  step = 9.5,
  reverse = false,
  fullViewport = false,
  scrimAccent = false,
} = {}) {
  stopTopoDotWave();
  if (uiPrefs.dotWaveTransitions === false || reducedMotionQuery?.matches) return;

  const readRect = () => {
    if (fullViewport || !targetSelector) {
      const scrim = document.querySelector('.hm-drawer-scrim');
      const sRect = scrim ? scrim.getBoundingClientRect() : null;
      return {
        left: 0,
        top: 0,
        width: Math.max(window.innerWidth, document.documentElement.clientWidth, sRect?.width || 0),
        height: Math.max(window.innerHeight, document.documentElement.clientHeight, sRect?.height || 0),
      };
    }
    const tEl = document.querySelector(targetSelector);
    if (!tEl) return null;
    const raw = tEl.getBoundingClientRect();
    const vw = Math.max(window.innerWidth, document.documentElement.clientWidth);
    const vh = Math.max(window.innerHeight, document.documentElement.clientHeight);
    const left = Math.max(0, raw.left);
    const top = Math.max(0, raw.top);
    const right = Math.min(vw, raw.right);
    const bottom = Math.min(vh, raw.bottom);
    return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  };

  let rect = readRect();
  if (!rect || rect.width < 24 || rect.height < 24) return;

  const canvas = ensureWaveCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = Math.round(rect.width);
  let h = Math.round(rect.height);
  const borderRadius = (!fullViewport && targetSelector)
    ? (getComputedStyle(document.querySelector(targetSelector)).borderRadius || '0px')
    : '0px';

  let grid = createDotGrid(w, h, step, 64);
  const syncCanvasRect = (r) => {
    const nw = Math.max(1, Math.round(r.width));
    const nh = Math.max(1, Math.round(r.height));
    canvas.style.left = `${Math.round(r.left)}px`;
    canvas.style.top = `${Math.round(r.top)}px`;
    if (nw !== w || nh !== h || canvas.width !== Math.round(nw * dpr) || canvas.height !== Math.round(nh * dpr)) {
      w = nw;
      h = nh;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      grid = createDotGrid(w, h, step, 64);
    }
  };

  canvas.style.zIndex = String(zIndex);
  canvas.style.borderRadius = borderRadius;
  syncCanvasRect(rect);
  canvas.style.display = 'block';

  const bucketPts = Array.from({ length: DOT_WAVE_BUCKETS }, () => []);
  const phase0 = (Date.now() % 6283) / 1000;
  const seed = nextPearlWaveSeed();
  let startTime = null;

  const drawAt = (t) => {
    const env = smoothstep(0.0, 0.14, t) * (1 - smoothstep(0.62, 1.0, t));
    const ease = reverse ? (1 - Math.pow(1 - t, 2.0)) : (1 - Math.pow(1 - t, 2.1));
    const phase = phase0 + (reverse ? -ease * 1.4 : ease * 1.6);
    const ribbonPos = reverse ? (0.76 - 1.56 * ease) : (-0.76 + 1.56 * ease);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (env > 0.002) {
      paintPearlSilkRibbon(ctx, w, h, grid, bucketPts, {
        phase,
        veilAlpha: (scrimAccent ? 0.55 : 0.88) * env,
        ribbonEnv: env,
        ribbonPos,
        seed,
      });
    }
  };

  // Paint frame 0 immediately (zero 16ms blank flash on trigger)
  drawAt(0.08);

  const frame = (now) => {
    if (startTime === null) startTime = now;
    const t = Math.max(0.08, Math.min(1, 0.08 + ((now - startTime) / duration) * 0.92));
    if (t >= 1) {
      stopTopoDotWave();
      return;
    }

    const liveRect = readRect();
    if (!liveRect) {
      stopTopoDotWave();
      return;
    }
    syncCanvasRect(liveRect);

    drawAt(t);
    waveRafId = requestAnimationFrame(frame);
  };

  waveRafId = requestAnimationFrame(frame);
}

// --- v3.6 Content-Only 520ms Flush Stage Veil + Organic Center Cloud-Bloom Transition ---
// Static chrome (.hm-sidebar, .hm-topbar, .hm-subtab-bar, .hm-rail) NEVER dissolves or moves!
// Stage veil canvas is pinned flush (inset: 0 inside #hm-stage-wrap directly below .hm-subtab-bar) -> ZERO top gap!
let stageTransitionActive = false;
let stageTransitionToken = 0;
let stageTransitionRaf = null;
let stageWaveCanvasEl = null;

function ensureStageWaveCanvas(wrap) {
  if (!stageWaveCanvasEl) {
    stageWaveCanvasEl = document.createElement('canvas');
    stageWaveCanvasEl.id = 'hm-stage-wave-canvas';
    stageWaveCanvasEl.className = 'hm-stage-wave-canvas';
    stageWaveCanvasEl.setAttribute('aria-hidden', 'true');
    stageWaveCanvasEl.style.display = 'none';
  }
  if (wrap && stageWaveCanvasEl.parentElement !== wrap) {
    wrap.appendChild(stageWaveCanvasEl);
  }
  return stageWaveCanvasEl;
}

function stopStageWaveCanvas() {
  if (!stageWaveCanvasEl) return;
  const ctx = stageWaveCanvasEl.getContext('2d');
  if (ctx && stageWaveCanvasEl.width > 0 && stageWaveCanvasEl.height > 0) {
    ctx.clearRect(0, 0, stageWaveCanvasEl.width, stageWaveCanvasEl.height);
  }
  stageWaveCanvasEl.style.display = 'none';
  stageWaveCanvasEl.width = 0;
  stageWaveCanvasEl.height = 0;
}

function clearStageViewportFx() {
  const vp = document.getElementById('hm-stage-viewport');
  if (!vp) return;
  vp.style.opacity = '';
  vp.style.filter = '';
  vp.style.transform = '';
  vp.style.maskImage = '';
  vp.style.webkitMaskImage = '';
  vp.style.willChange = '';
}

function cancelStageWaveTransition() {
  stageTransitionToken += 1;
  if (stageTransitionRaf !== null) {
    cancelAnimationFrame(stageTransitionRaf);
    stageTransitionRaf = null;
  }
  stageTransitionActive = false;
  clearStageViewportFx();
  stopStageWaveCanvas();
}

function readStageWrapMetrics() {
  const wrap = document.getElementById('hm-stage-wrap');
  if (!wrap) return null;
  const rect = wrap.getBoundingClientRect();
  const vh = Math.max(window.innerHeight, document.documentElement.clientHeight);
  const topOffset = Math.max(0, Math.round(-rect.top));
  const fullW = Math.max(0, Math.round(wrap.clientWidth));
  const availH = Math.max(0, Math.round(wrap.clientHeight) - topOffset);
  const visH = Math.max(Math.min(availH, vh), Math.min(wrap.clientHeight, 360));
  return { wrap, topOffset, width: fullW, height: visH };
}

function runStageWaveTransition({ commitState, preSwapAsync = null, instantHighlight = null } = {}) {
  cancelStageWaveTransition();

  if (uiPrefs.dotWaveTransitions === false || reducedMotionQuery?.matches || typeof window === 'undefined') {
    if (preSwapAsync) {
      void Promise.resolve(preSwapAsync()).then((res) => {
        commitState?.(res);
        render();
      });
    } else {
      commitState?.();
      render();
    }
    return;
  }

  const token = ++stageTransitionToken;
  instantHighlight?.();

  // SINGLE SEAMLESS 520ms FLUSH REVEAL — NEVER blanks the screen to opacity: 0 and NEVER double-flashes!
  const startReveal = () => {
    if (token !== stageTransitionToken) return;
    const m0 = readStageWrapMetrics();
    if (!m0 || m0.width < 32 || m0.height < 32) {
      clearStageViewportFx();
      stageTransitionActive = false;
      return;
    }

    const canvas = ensureStageWaveCanvas(m0.wrap);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      clearStageViewportFx();
      stageTransitionActive = false;
      return;
    }

    stageTransitionActive = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0;
    let h = 0;
    let grid = null;
    const step = 5.5;
    const syncRect = (m) => {
      if (canvas.parentElement !== m.wrap) m.wrap.appendChild(canvas);
      const nw = Math.max(1, Math.round(m.width));
      const nh = Math.max(1, Math.round(m.height));
      canvas.style.top = `${m.topOffset}px`;
      canvas.style.left = '0px';
      canvas.style.width = '100%';
      canvas.style.height = `${nh}px`;
      if (nw !== w || nh !== h || canvas.width !== Math.round(nw * dpr) || canvas.height !== Math.round(nh * dpr)) {
        w = nw;
        h = nh;
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        grid = createDotGrid(w, h, step, 24);
      }
    };

    syncRect(m0);
    canvas.style.display = 'block';

    const bucketPts = Array.from({ length: DOT_WAVE_BUCKETS }, () => []);
    const phase0 = (Date.now() % 6283) / 1000;
    const seed = nextPearlWaveSeed();
    const REVEAL_MS = 720;
    let startTime = null;

    const paintWave = (phase, veilAlpha, ribbonEnv, ribbonPos) => {
      if (!grid) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (veilAlpha > 0.004 || ribbonEnv > 0.004) {
        paintPearlSilkRibbon(ctx, w, h, grid, bucketPts, {
          phase,
          veilAlpha,
          ribbonEnv,
          ribbonPos,
          seed,
        });
      }
    };

    const applyStageReveal = (p) => {
      const vp = document.getElementById('hm-stage-viewport');
      if (!vp) return;
      const revealP = smoothstep(0.56, 0.96, p);
      vp.style.willChange = 'opacity, transform';
      vp.style.opacity = (0.86 + 0.14 * revealP).toFixed(3);
      vp.style.filter = 'none';
      vp.style.transform = p >= 0.96 ? 'none' : `scale(${(0.996 + 0.004 * revealP).toFixed(4)})`;
      vp.style.webkitMaskImage = 'none';
      vp.style.maskImage = 'none';
    };

    applyStageReveal(0.0);
    paintWave(phase0, 0.46, 0.72, -0.58);

    const frame = (now) => {
      if (token !== stageTransitionToken) return;
      if (startTime === null) startTime = now;
      const elapsed = Math.max(0, now - startTime);
      const p = Math.min(1, elapsed / REVEAL_MS);

      const liveM = readStageWrapMetrics();
      if (liveM && liveM.width >= 24 && liveM.height >= 24) {
        syncRect(liveM);
      }

      applyStageReveal(p);

      const rise = 0.46 + 0.46 * smoothstep(0.0, 0.13, p);
      const dissolve = 1 - smoothstep(0.64, 1.0, p);
      const veilAlpha = rise * dissolve;
      const ribbonEnv = smoothstep(0.0, 0.12, p) * (1 - smoothstep(0.68, 1.0, p));
      const glideEase = 1 - Math.pow(1 - Math.min(1, p / 0.88), 1.65);
      const ribbonPos = -0.62 + 1.38 * glideEase;
      const phase = phase0 + p * 1.85;
      paintWave(phase, veilAlpha, ribbonEnv, ribbonPos);

      if (p >= 1) {
        clearStageViewportFx();
        stopStageWaveCanvas();
        stageTransitionRaf = null;
        stageTransitionActive = false;
        return;
      }
      stageTransitionRaf = requestAnimationFrame(frame);
    };

    stageTransitionRaf = requestAnimationFrame(frame);
  };

  if (preSwapAsync) {
    // Keep current stage softly shimmering while async project switch resolves, then mount ONCE & bloom!
    stageTransitionActive = true;
    void Promise.resolve(preSwapAsync()).then((res) => {
      if (token !== stageTransitionToken) return;
      commitState?.(res);
      render();
      startReveal();
    }).catch(() => {
      if (token !== stageTransitionToken) return;
      commitState?.({ ok: false });
      render();
      startReveal();
    });
  } else {
    // Immediate single mount -> zero blank white delay, instant response!
    commitState?.();
    render();
    startReveal();
  }
}

// --- Quota Rail slide and bee swarm ---
const RAIL_BEE_GUTTER = 44;
const RAIL_VANGUARD_COUNT = 12;
let railWaveCanvasEl = null;
let railPanelWaveCanvasEl = null;
let railTransitionRaf = null;
let railTransition = null;

function stopRailWaveOverlay() {
  if (railTransitionRaf !== null) {
    cancelAnimationFrame(railTransitionRaf);
    railTransitionRaf = null;
  }
  for (const canvas of [railWaveCanvasEl, railPanelWaveCanvasEl]) {
    if (!canvas) continue;
    canvas.style.display = 'none';
    canvas.width = canvas.height = 0;
  }
  if (railTransition?.element) {
    const { style } = railTransition.element;
    style.transform = '';
    style.opacity = '';
    style.willChange = '';
  }
  railTransition = null;
}

function ensureRailWaveCanvas(id, canvas) {
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.id = id;
  canvas.className = 'hm-wave-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  return canvas;
}

function positionRailWaveCanvas(canvas, left, top, w, h, dpr) {
  canvas.style.left = `${left}px`;
  canvas.style.top = `${top}px`;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.style.zIndex = '46';
  canvas.style.borderRadius = '0px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.display = 'block';
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function paintRailVanguard(ctx, frames, seamX, height, t, phase, isOpening) {
  const scatter = smoothstep(0.82, 1, t);
  const pad = Math.min(16, height * 0.1);
  const right = isOpening ? 1 : -1;
  ctx.fillStyle = '#f5b942';
  for (let i = 0; i < RAIL_VANGUARD_COUNT; i++) {
    const arrival = smoothstep(i % 4 * 0.015, 0.18, t);
    const size = 14 + i % 4 * 2;
    const row = (i + 0.5) / RAIL_VANGUARD_COUNT;
    const spread = row - 0.5;
    const buzz = phase + i * 2.4;
    const x = seamX - size * 0.35 + right * (1 - arrival) * (32 + i % 3 * 4)
      + right * scatter * (31 + i % 3 * 8) + Math.sin(buzz) * 1.4;
    const y = pad + row * (height - 2 * pad) + spread * (1 - arrival) * 20
      + spread * scatter * 94 + Math.cos(buzz * 0.8) * 2.1;
    const alpha = (0.5 + arrival * 0.5) * (1 - scatter);
    ctx.globalAlpha = alpha;
    drawHiveCanvasBee(ctx, frames[((phase * 0.76 | 0) + i) & 1], x, y, size);
    ctx.globalAlpha = alpha * (0.24 + scatter * 0.58);
    ctx.fillRect(x + right * (7 + scatter * 12), y + 4 + (i % 3), 1.5, 1.5);
    ctx.fillRect(x + right * (12 + scatter * 25), y - 3 - (i % 4), 1, 1);
  }
  ctx.globalAlpha = 1;
}

function applyRailSlide({ element, slideX, opacity }) {
  const { style } = element;
  style.willChange = 'transform, opacity';
  style.transform = `translate3d(${slideX.toFixed(2)}px, 0, 0)`;
  style.opacity = opacity.toFixed(3);
}

function runRailBloomTransition() {
  const isOpening = railTransition ? !railTransition.isOpening : railCollapsed;
  const interruptedSlide = railTransition?.slideX;
  const interruptedOpacity = railTransition?.opacity;
  stopRailWaveOverlay();

  const commit = () => {
    railCollapsed = !isOpening;
    saveRailCollapsed(railCollapsed);
    render();
  };
  if (uiPrefs.dotWaveTransitions === false || reducedMotionQuery?.matches) {
    commit();
    return;
  }

  if (isOpening && railCollapsed) commit();
  const element = document.querySelector('.hm-rail');
  const rect = element?.getBoundingClientRect();
  if (!rect || rect.width < 24 || rect.height < 24) {
    if (!isOpening) commit();
    return;
  }

  const showBees = waveBeesEnabled();
  const durationMs = showBees ? 580 : 360;
  const gutter = showBees ? RAIL_BEE_GUTTER : 0;
  const w = Math.round(rect.width);
  const h = Math.min(Math.round(rect.height), window.innerHeight);
  const motion = {
    isOpening,
    element,
    slideX: interruptedSlide ?? (isOpening ? w : 0),
    opacity: interruptedOpacity ?? 1,
  };
  railTransition = motion;
  const startX = motion.slideX;
  const startOpacity = motion.opacity;
  const endX = isOpening ? 0 : w;
  applyRailSlide(motion);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const waveW = window.innerWidth;
  const waveH = window.innerHeight;
  let swarmCtx = null;
  if (showBees) {
    railWaveCanvasEl = ensureRailWaveCanvas('hm-rail-wave-canvas', railWaveCanvasEl);
    swarmCtx = positionRailWaveCanvas(railWaveCanvasEl, Math.round(rect.left) - gutter,
      Math.round(rect.top), w + gutter, h, dpr);
    railWaveCanvasEl.style.zIndex = '47';
  }
  // The panel-wide wave and the seam have different clipping bounds.
  railPanelWaveCanvasEl = ensureRailWaveCanvas('hm-rail-panel-wave-canvas', railPanelWaveCanvasEl);
  const waveCtx = positionRailWaveCanvas(railPanelWaveCanvasEl, 0, 0, waveW, waveH, dpr);
  const grid = createDotGrid(waveW, waveH, 6.5, 20);
  const bucketPts = Array.from({ length: DOT_WAVE_BUCKETS }, () => []);
  const seed = { ...nextPearlWaveSeed(), angle: 0.12, dir: isOpening ? -1 : 1 };
  const palette = readThemeWavePalette();
  const frames = showBees ? getRailBeeStampFrames()[Number(isOpening)] : null;
  if (frames) getMicroBeeStampAtlas(palette);
  let startT = null;

  const stepFrame = (now) => {
    if (railTransition !== motion) return;
    startT ??= now;
    const t = Math.min(1, (now - startT) / durationMs);
    if (t >= 1 || uiPrefs.dotWaveTransitions === false || reducedMotionQuery?.matches) {
      stopRailWaveOverlay();
      if (!isOpening) commit();
      return;
    }
    const currentRail = motion.element.isConnected ? motion.element : document.querySelector('.hm-rail');
    if (!currentRail) {
      stopRailWaveOverlay();
      if (!isOpening) commit();
      return;
    }
    motion.element = currentRail;

    const pull = 1 - (1 - t) ** 3;
    const push = smoothstep(frames ? 0.12 : 0, 0.93, t);
    motion.slideX = startX + (endX - startX) * (isOpening ? pull : push);
    motion.opacity = isOpening
      ? startOpacity + (1 - startOpacity) * smoothstep(0, 0.35, t)
      : startOpacity * (1 - 0.9 * smoothstep(0.68, 1, t));
    applyRailSlide(motion);

    const ribbonEnv = smoothstep(0, 0.14, t) * (1 - smoothstep(0.67, 1, t));
    if (waveCtx) {
      waveCtx.clearRect(0, 0, waveW, waveH);
      paintPearlSilkRibbon(waveCtx, waveW, waveH, grid, bucketPts, {
        phase: t * 2.4,
        veilAlpha: 0.13 * ribbonEnv,
        ribbonEnv,
        ribbonPos: (t - 0.5) * 1.85,
        seed,
        palette,
      });
    }
    if (swarmCtx) {
      swarmCtx.clearRect(0, 0, w + gutter, h);
      if (frames && waveBeesEnabled()) {
        const seamX = gutter + motion.slideX;
        paintRailVanguard(swarmCtx, frames, seamX, h, t, t * 36, isOpening);
      }
    }
    railTransitionRaf = requestAnimationFrame(stepFrame);
  };

  railTransitionRaf = requestAnimationFrame(stepFrame);
}

// --- v3.8.1 Inspector Scrim Mode-Switch Frosted-Pearl Silk S-Ribbon Transition (0% idle CPU at rest) ---
let scrimWaveCanvasEl = null;
let scrimWaveRaf = null;
let scrimWaveToken = 0;

function stopScrimPearlWave() {
  scrimWaveToken += 1;
  if (scrimWaveRaf !== null) {
    cancelAnimationFrame(scrimWaveRaf);
    scrimWaveRaf = null;
  }
  if (scrimWaveCanvasEl) {
    const ctx = scrimWaveCanvasEl.getContext('2d');
    if (ctx && scrimWaveCanvasEl.width > 0 && scrimWaveCanvasEl.height > 0) {
      ctx.clearRect(0, 0, scrimWaveCanvasEl.width, scrimWaveCanvasEl.height);
    }
    scrimWaveCanvasEl.style.display = 'none';
    scrimWaveCanvasEl.width = 0;
    scrimWaveCanvasEl.height = 0;
  }
}

function ensureScrimWaveCanvas() {
  if (!scrimWaveCanvasEl) {
    scrimWaveCanvasEl = document.createElement('canvas');
    scrimWaveCanvasEl.id = 'hm-scrim-wave-canvas';
    scrimWaveCanvasEl.className = 'hm-scrim-wave-canvas';
    scrimWaveCanvasEl.setAttribute('aria-hidden', 'true');
    scrimWaveCanvasEl.style.display = 'none';
    document.body.appendChild(scrimWaveCanvasEl);
  }
  return scrimWaveCanvasEl;
}

function playScrimPearlWave({ w, h, onPeak, durationMs = 600 } = {}) {
  stopScrimPearlWave();
  if (uiPrefs.dotWaveTransitions === false || reducedMotionQuery?.matches || typeof window === 'undefined' || !w || !h || w < 32 || h < 32) {
    onPeak?.();
    return;
  }

  const canvas = ensureScrimWaveCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    onPeak?.();
    return;
  }

  const token = scrimWaveToken;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  canvas.style.left = '0px';
  canvas.style.top = '0px';
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.display = 'block';

  const grid = createDotGrid(cw, ch, 5.5, 24);
  const bucketPts = Array.from({ length: DOT_WAVE_BUCKETS }, () => []);
  const phase0 = (Date.now() % 6283) / 1000;
  const seed = nextPearlWaveSeed();
  let startTime = null;
  let swapped = false;

  const paintAt = (p) => {
    const rise = 0.24 + 0.70 * smoothstep(0.0, 0.24, p);
    const dissolve = 1 - smoothstep(0.56, 1.0, p);
    const veilAlpha = rise * dissolve;
    const ribbonEnv = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.64, 1.0, p));
    const glideEase = 1 - Math.pow(1 - Math.min(1, p / 0.90), 1.65);
    const ribbonPos = -0.66 + 1.44 * glideEase;
    const phase = phase0 + p * 1.9;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (veilAlpha > 0.004 || ribbonEnv > 0.004) {
      paintPearlSilkRibbon(ctx, cw, ch, grid, bucketPts, {
        phase,
        veilAlpha,
        ribbonEnv,
        ribbonPos,
        seed,
      });
    }
  };

  paintAt(0.04);

  const frame = (now) => {
    if (token !== scrimWaveToken) return;
    if (startTime === null) startTime = now;
    const elapsed = Math.max(0, now - startTime);
    const p = Math.min(1, elapsed / durationMs);

    if (!swapped && p >= 0.26) {
      swapped = true;
      onPeak?.();
    }

    paintAt(p);

    if (p >= 1) {
      if (!swapped) {
        swapped = true;
        onPeak?.();
      }
      stopScrimPearlWave();
      return;
    }
    scrimWaveRaf = requestAnimationFrame(frame);
  };

  scrimWaveRaf = requestAnimationFrame(frame);
}

// --- v3.5 Elevated Inspector Scrim Diorama (PixiJS WebGL2 3D Waves + Seasonal Snowpack + Woodland Critters + Runner) ---
scrimDiorama = createInspectorScrimDiorama({
  getSeason: () => resolveEffectiveSeason(),
  getCrittersEnabled: () => scrimCrittersEnabled,
  isReducedMotion: () => Boolean(reducedMotionQuery?.matches),
  isInspectorOpen: () => Boolean(selectedBeeId),
  playScrimPearlWave,
  stopScrimPearlWave,
  onArcadeStateChange: (playing) => {
    if (!playing) {
      flushDeferredPoll();
      void pollSnapshot();
    }
  },
});

if (typeof window !== 'undefined') {
  window.__hivemindPanelDiag = () => ({
    domRenderCount,
    deferredPollPending: Boolean(deferredPollPayload),
    isArcadePlaying: Boolean(scrimDiorama?.isArcadePlaying?.()),
  });
  window.__hivemindTriggerPoll = () => pollSnapshot();
}

// --- v3.5 Draggable Floating 3D Queen Bee Companion Node ---
floatingQueen = createFloatingQueenBee({
  isEnabled: () => floatingQueenEnabled,
  isReducedMotion: () => Boolean(reducedMotionQuery?.matches),
  onSetProtocol: (proto) => {
    if (!proto) return;
    disarmEndNow();
    void runTool('app_set_swarm_protocol', { protocol: proto });
  },
  onHide: () => {
    patchUiPrefs({ floatingQueenOrb: false });
  },
});

// --- v3.5.1 Full CSP-Safe PixiJS WebGL2 GPU Honeycomb Hive Graph (Flying-In Bees + Live Timeline Replay) ---
pixiHiveGraph = createPixiHiveGraph({
  isReducedMotion: () => Boolean(reducedMotionQuery?.matches),
  cleanModelName,
  neonGate,
  fmtCompactDuration,
  onInspectBee: (beeId) => inspectBeeById(beeId, false),
  onShowTooltip: (x, y, title, body) => showFloatingTooltipAt(x, y, title, body),
  onHideTooltip: () => {
    if (!activeTipTrigger?.matches('[data-runner-tip]')) hideFloatingTooltip();
  },
  onReplayStateChange: (st) => {
    graphReplayRatio = st.replayRatio;
    graphReplayPlaying = st.replayPlaying;
    graphReplaySpeed = st.replaySpeed;
  },
});

function stopGraphReplay() {
  graphReplayPlaying = false;
  pixiHiveGraph?.stop();
}

function inspectBeeById(beeId, fromIssues = false) {
  const bee = findBeeById(beeId);
  if (!bee) return;
  if (inspectorCloseTimer) {
    clearTimeout(inspectorCloseTimer);
    inspectorCloseTimer = null;
  }
  inspectorClosing = false;
  hideFloatingTooltip();
  openedInspectorFromIssues = fromIssues;
  if (fromIssues) issuesDrawerOpen = false;
  queenMenuOpen = false;
  floatingQueen?.closePopover();

  shimmerRowId = beeId;
  if (shimmerRowTimer) clearTimeout(shimmerRowTimer);
  shimmerRowTimer = setTimeout(() => {
    shimmerRowId = null;
    shimmerRowTimer = null;
  }, 440);

  const isFreshOpen = selectedBeeId !== beeId;
  if (isFreshOpen) {
    inspectorJustOpenedId = beeId;
    lastInspectTrigger = { id: beeId };
    selectedBeeId = beeId;
    selectedBeeLog = null;
    expandedInspectorStages = new Set();
    void loadBeeLog(beeId);
  } else {
    render();
  }
  inspectorJustOpenedId = null;
  const inspector = document.getElementById('review-inspector');
  inspector?.focus({ preventScroll: true });
  if (uiPrefs.scrimDiorama !== false && (isFreshOpen || !scrimDiorama.isActive())) {
    scrimDiorama.start();
  }
}

function closeInspector() {
  if (!selectedBeeId || inspectorClosing) return;
  hideFloatingTooltip();
  const finalizeClose = () => {
    inspectorCloseTimer = null;
    inspectorClosing = false;
    logRequest += 1;
    selectedBeeId = null;
    selectedBeeLog = null;
    expandedInspectorStages = new Set();
    logStatus = '';
    logPathStatus = '';
    openedInspectorFromIssues = false;
    scrimDiorama.stop();
    render();
    if (lastInspectTrigger?.id) {
      const btn = document.querySelector(`[data-action="inspect-bee"][data-bee-id="${CSS.escape(lastInspectTrigger.id)}"]`);
      btn?.focus({ preventScroll: true });
    }
  };

  const scrim = document.querySelector('.hm-drawer-scrim');
  const drawer = document.getElementById('review-inspector');
  if (!drawer || reducedMotionQuery?.matches) {
    finalizeClose();
    return;
  }

  inspectorClosing = true;
  scrim?.classList.remove('is-opening');
  drawer.classList.remove('is-opening');
  scrim?.classList.add('is-closing');
  drawer.classList.add('is-closing');
  scrimDiorama.dismiss(360);
  inspectorCloseTimer = setTimeout(finalizeClose, 360);
}

function disarmEndNow() {
  endNowArmed = false;
  if (endNowArmTimer) {
    clearTimeout(endNowArmTimer);
    endNowArmTimer = null;
  }
}

async function handleLogPath(action) {
  const bee = findBeeById(selectedBeeId);
  if (!bee?.log) return;
  let message;
  try {
    if (action === 'open-log') {
      const normalized = bee.log.replace(/\\/g, '/');
      if (!/^(?:[a-z]:\/|\/(?!\/))/i.test(normalized)) throw new Error('Local path unavailable');
      const encoded = normalized.split('/').map((part, i) => (i === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part))).join('/');
      const url = `file://${encoded.startsWith('/') ? '' : '/'}${encoded}`;
      if (!app.getHostCapabilities()?.openLinks || (await app.openLink({ url })).isError) throw new Error('Host could not open log');
      message = 'Log opened.';
    } else {
      await navigator.clipboard.writeText(bee.log);
      message = 'Path copied.';
    }
  } catch {
    if (action === 'copy-log' && selectedBeeId === bee.id) {
      const pathEl = document.querySelector('.hm-log-path');
      const sel = window.getSelection();
      if (pathEl && sel) {
        const range = document.createRange();
        range.selectNodeContents(pathEl);
        sel.removeAllRanges();
        sel.addRange(range);
        try { if (document.execCommand('copy')) message = 'Path copied.'; } catch { /* blocked */ }
      }
    }
    message ||= action === 'open-log'
      ? 'Local file unavailable through host. Use Copy path.'
      : 'Clipboard unavailable. Select path to copy manually.';
  }
  if (selectedBeeId === bee.id) {
    logPathStatus = message;
    render();
  }
}

function focusWorkerSearch() {
  if (activeNav !== 'project' || projectSubTab !== 'overview') {
    activeNav = 'project';
    projectSubTab = 'overview';
    render();
  }
  const input = document.getElementById(SEARCH_ID);
  if (input) {
    input.focus();
    input.select();
  }
}

// --- Viewport-Aware Floating (i) Info Tooltip Controller ---
let floatingTipEl = null;

function ensureFloatingTooltip() {
  if (!floatingTipEl) {
    floatingTipEl = document.createElement('div');
    floatingTipEl.id = 'hm-floating-tooltip';
    floatingTipEl.className = 'hm-tooltip-pop';
    floatingTipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(floatingTipEl);
  }
  return floatingTipEl;
}

function formatTooltipBodyHtml(body) {
  const raw = String(body || '');
  if (!raw.includes('\n')) {
    return `<div class="hm-tooltip-body">${esc(raw).replace(/\*\*([^*]+)\*\*/g, '<strong class="hm-tooltip-lead">$1</strong>')}</div>`;
  }
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  return `<div class="hm-tooltip-list">${lines.map((line) => {
    const hasBullet = /^[•\-*]\s+/.test(line);
    const clean = line.replace(/^[•\-*]\s+/, '');
    const formatted = esc(clean).replace(/\*\*([^*]+)\*\*/g, '<strong class="hm-tooltip-lead">$1</strong>');
    return hasBullet
      ? `<div class="hm-tooltip-row"><span class="hm-tooltip-bullet" aria-hidden="true"></span><span>${formatted}</span></div>`
      : `<div class="hm-tooltip-line">${formatted}</div>`;
  }).join('')}</div>`;
}

let describedTipTrigger = null;

function describeTipTrigger(trigger) {
  describedTipTrigger?.removeAttribute('aria-describedby');
  if (describedTipTrigger?.matches('[data-runner-tip]')) describedTipTrigger.setAttribute('aria-expanded', 'false');
  trigger?.setAttribute('aria-describedby', 'hm-floating-tooltip');
  if (trigger?.matches('[data-runner-tip]')) trigger.setAttribute('aria-expanded', 'true');
  describedTipTrigger = trigger;
}

function showFloatingTooltip(trigger) {
  const title = trigger.dataset.tipTitle || '';
  const body = trigger.dataset.tipBody || '';
  if (!title && !body) return;
  const pop = ensureFloatingTooltip();
  const speed = trigger.dataset.tipCodexSpeed;
  const compact = Boolean(speed) || trigger.classList.contains('hm-effort-source');
  const runner = trigger.matches('[data-runner-tip]');
  pop.classList.toggle('hm-tooltip-compact', compact);
  pop.classList.toggle('hm-tooltip-runner', runner);
  pop.innerHTML = `${title ? `<div class="hm-tooltip-title">${esc(title)}</div>` : ''}
    ${speed ? renderCodexSpeedTooltip(speed) : formatTooltipBodyHtml(body)}`;
  describeTipTrigger(compact || runner ? trigger : null);
  positionFloatingTooltip(pop, (runner ? trigger.closest('[data-worker-runner]') : trigger).getBoundingClientRect());
}

function positionFloatingTooltip(pop, tRect) {
  pop.classList.remove('visible');
  pop.style.left = '0px';
  pop.style.top = '0px';

  const pRect = pop.getBoundingClientRect();
  const pad = 10;
  const gap = 8;

  let left = tRect.left + tRect.width / 2 - pRect.width / 2;
  left = Math.max(pad, Math.min(window.innerWidth - pRect.width - pad, left));

  let top = tRect.top - pRect.height - gap;
  const below = tRect.bottom + gap;
  if (pop.classList.contains('hm-tooltip-runner') && below + pRect.height <= window.innerHeight - pad) top = below;
  if (top < pad) {
    top = below;
    if (top + pRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - pRect.height - pad);
    }
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.classList.add('visible');
}

function showFloatingTooltipAt(clientX, clientY, title, body) {
  if (!title && !body) return;
  const pop = ensureFloatingTooltip();
  describeTipTrigger(null);
  pop.classList.remove('hm-tooltip-compact', 'hm-tooltip-runner');
  pop.innerHTML = `${title ? `<div class="hm-tooltip-title">${esc(title)}</div>` : ''}${formatTooltipBodyHtml(body)}`;
  pop.classList.remove('visible');
  pop.style.left = '0px';
  pop.style.top = '0px';

  const pRect = pop.getBoundingClientRect();
  const pad = 10;
  const gap = 14;
  let left = clientX - pRect.width / 2;
  left = Math.max(pad, Math.min(window.innerWidth - pRect.width - pad, left));
  let top = clientY - pRect.height - gap;
  if (top < pad) {
    top = clientY + gap;
    if (top + pRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - pRect.height - pad);
    }
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.classList.add('visible');
}

function hideFloatingTooltip() {
  clearTimeout(runnerTipTimer);
  pinnedRunnerTip = null;
  describeTipTrigger(null);
  if (floatingTipEl) floatingTipEl.classList.remove('visible');
}

let activeTipTrigger = null;
let runnerTipTimer;
let pinnedRunnerTip = null;

function hoverTipTrigger(target) {
  return target?.closest?.('[data-worker-runner]')?.querySelector('[data-runner-tip]')
    || target?.closest?.('[data-tip-title], [data-tip-body]');
}

function openHoverTip(tip) {
  clearTimeout(runnerTipTimer);
  activeTipTrigger = tip;
  if (tip.matches('[data-runner-tip]')) {
    runnerTipTimer = setTimeout(() => {
      if (tip.isConnected) showFloatingTooltip(tip);
    }, 140);
  } else {
    showFloatingTooltip(tip);
  }
}

function restoreRunnerTooltip(root, state) {
  if (!state) return;
  const tip = root.querySelector(`[data-runner-tip="${CSS.escape(state.key)}"]`);
  clearTimeout(runnerTipTimer);
  activeTipTrigger = tip;
  if (tip && state.open && !tip.closest('[inert]')) {
    pinnedRunnerTip = state.pinned ? state.key : null;
    showFloatingTooltip(tip);
  } else if (tip?.closest('[data-worker-runner]:hover')) {
    openHoverTip(tip);
  } else {
    hideFloatingTooltip();
  }
}

document.addEventListener('mouseover', (e) => {
  if (pinnedRunnerTip) return;
  if (e.target.closest?.('.hm-tooltip-runner')) {
    clearTimeout(runnerTipTimer);
    return;
  }
  const tip = hoverTipTrigger(e.target);
  if (tip && tip !== activeTipTrigger) openHoverTip(tip);
});

document.addEventListener('mouseout', (e) => {
  if (pinnedRunnerTip) return;
  const tip = hoverTipTrigger(e.target);
  const fromRunnerPop = e.target.closest?.('.hm-tooltip-runner');
  const nextTip = hoverTipTrigger(e.relatedTarget);
  if (tip === nextTip && !fromRunnerPop) return;
  if (e.relatedTarget?.closest?.('.hm-tooltip-runner')) return;
  if (nextTip) {
    if (nextTip !== activeTipTrigger) openHoverTip(nextTip);
  } else if (tip?.matches('[data-runner-tip]') || (fromRunnerPop && !fromRunnerPop.contains(e.relatedTarget))) {
    clearTimeout(runnerTipTimer);
    runnerTipTimer = setTimeout(() => {
      if (describedTipTrigger && describedTipTrigger === document.activeElement) return;
      activeTipTrigger = null;
      hideFloatingTooltip();
    }, 180);
  } else if (tip) {
    activeTipTrigger = null;
    hideFloatingTooltip();
  }
});

document.addEventListener('focusin', (e) => {
  const tip = e.target.closest?.('[data-tip-title], [data-tip-body]');
  if (tip) {
    if (pinnedRunnerTip && tip.dataset.runnerTip !== pinnedRunnerTip) hideFloatingTooltip();
    clearTimeout(runnerTipTimer);
    activeTipTrigger = tip;
    showFloatingTooltip(tip);
  }
});

document.addEventListener('focusout', (e) => {
  const tip = e.target.closest?.('[data-tip-title], [data-tip-body]');
  if (tip) {
    if (tip.dataset.runnerTip && tip.closest('[data-worker-runner]:hover') && !pinnedRunnerTip) return;
    activeTipTrigger = null;
    hideFloatingTooltip();
  }
});

function updateFloatingTooltipPosition(e) {
  if (floatingTipEl?.contains(e.target instanceof Node ? e.target : null)) return;
  const runnerBadge = describedTipTrigger?.closest('[data-worker-runner]');
  if (describedTipTrigger?.isConnected && (runnerBadge || describedTipTrigger === document.activeElement)) {
    const rect = (runnerBadge || describedTipTrigger).getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth) {
      positionFloatingTooltip(floatingTipEl, rect);
      return;
    }
  }
  activeTipTrigger = null;
  hideFloatingTooltip();
}

window.addEventListener('scroll', updateFloatingTooltipPosition, true);
window.addEventListener('resize', updateFloatingTooltipPosition);

// --- Event Wiring ---
document.addEventListener('input', (e) => {
  if (e.target.matches('.hm-range')) {
    const numberInput = e.target.closest('.hm-threshold-block')?.querySelector('.hm-retry-input');
    if (numberInput) numberInput.value = e.target.value;
  } else if (e.target.id === SEARCH_ID && !e.isComposing) {
    workerSearch = e.target.value;
    render();
  } else if (e.target.id === 'board-search' && !e.isComposing) {
    boardSearch = e.target.value;
    render();
  } else if (e.target.id === 'members-search' && !e.isComposing) {
    membersSearch = e.target.value;
    render();
  } else if (e.target.id === 'settings-benchmarks') {
    benchmarksDraft = e.target.value;
  } else if (e.target.id === 'iteration-note') {
    iterationDraft.note = e.target.value;
  } else if (e.target.id === 'qd-prompt') {
    dispatchDraft.prompt = e.target.value;
    const dis = !e.target.value.trim();
    document.querySelectorAll('[data-action="qd-queue"],[data-action="qd-send"]').forEach((b) => { b.disabled = dis || busy; });
  } else if (e.target.id === 'cm-name') {
    customModelName = e.target.value;
  } else if (e.target.id === 'cm-id') {
    customModelId = e.target.value;
  } else if (e.target.id === 'cm-endpoint') {
    customModelEndpoint = e.target.value;
  } else if (e.target.id === 'hive-timeline-slider') {
    const v = Number(e.target.value);
    if (Number.isFinite(v)) {
      graphReplayRatio = Math.max(0, Math.min(1, v / 100));
      graphReplayPlaying = false;
      pixiHiveGraph?.seek(graphReplayRatio);
    }
  }
});

function saveWorkflowThreshold(field, value) {
  settingsStatus = 'Saving…';
  void runTool('app_update_workflow_settings', { [field]: value }).then((res) => {
    settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update threshold.');
    render();
  });
}

function saveQuickDecision(quickDecision) {
  settingsStatus = 'Saving…';
  void runTool('app_update_workflow_settings', { quickDecision }).then((res) => {
    settingsStatus = res.ok ? 'Saved · project workflow updated' : (res.error || 'Could not update Quick Decision.');
    render();
    if (res.ok && quickDecision.enabled && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const tray = document.querySelector('.hm-quick-seats');
      tray?.animate([{ clipPath: 'inset(0 0 100% 0)', opacity: 0 }, { clipPath: 'inset(0)', opacity: 1 }], {
        duration: 200,
        easing: 'ease-out',
      });
    }
  });
}

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  if (el.dataset.action === 'iteration-model') {
    iterationDraft.provider = el.value;
    render();
    return;
  }
  const action = el.dataset.action;
  activeTipTrigger = null;
  hideFloatingTooltip();
  if (action === 'filter-run') {
    runFilter = el.value || 'all';
    render();
  } else if (action === 'cm-field') {
    const field = el.dataset.field;
    if (field === 'vendor') {
      customModelVendor = el.value;
      if (el.value === 'claude') { customModelCli = 'claude'; customModelPool = 'claude'; }
      else if (el.value === 'codex') { customModelCli = 'codex'; customModelPool = 'codex'; }
      else if (el.value === 'gemini') { customModelCli = 'gemini'; customModelPool = 'switch-only'; }
      else if (el.value === 'local') { customModelCli = 'local'; customModelPool = 'switch-only'; }
      else { customModelCli = 'antigravity'; customModelPool = 'switch-only'; }
      render();
    } else if (field === 'cli') {
      customModelCli = el.value;
    } else if (field === 'pool') {
      customModelPool = el.value;
    } else if (field === 'effort') {
      customModelEffort = el.value;
    }
  } else if (action === 'change-role') {
    const roleKey = el.dataset.roleKey;
    const providerId = el.value;
    settingsStatus = 'Saving role…';
    render();
    const rolePatch = roleKey === 'scout' ? { scout: { model: providerId } } : { roles: { [roleKey]: providerId } };
    void runTool('app_update_workflow_settings', rolePatch).then((res) => {
      settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update role.');
      render();
    });
  } else if (action === 'range-workflow' || action === 'number-workflow') {
    const field = el.dataset.field;
    const value = el.valueAsNumber;
    if (!Number.isFinite(value)) {
      el.value = el.defaultValue;
      return;
    }
    if (action === 'number-workflow') {
      const next = Math.min(50, Math.max(1, Math.round(value)));
      el.value = next;
      if (next !== getWorkflow(payload?.usage)[field]) saveWorkflowThreshold(field, next);
    } else {
      saveWorkflowThreshold(field, value);
    }
  } else if (action === 'range-roles') {
    const rPath = el.dataset.rolesPath;
    const val = Number(el.value);
    if (rPath && Number.isFinite(val)) {
      patchRolesConfig(rPath, val);
    }
  }
});

document.addEventListener('compositionend', (e) => {
  if (e.target.id === SEARCH_ID) {
    workerSearch = e.target.value;
    render();
  }
});

function saveCouncilReviewers(nextIds) {
  const clean = [...new Set((Array.isArray(nextIds) ? nextIds : []).filter((id) => typeof id === 'string' && id.trim()))];
  if (clean.length === 0) {
    settingsStatus = 'Keep at least 1 model in Review Council.';
    render();
    return;
  }
  // Optimistic update so multi-select toggles respond in 0ms
  if (payload?.usage) {
    payload.usage.workflow = payload.usage.workflow || {};
    payload.usage.workflow.roles = {
      ...(payload.usage.workflow.roles || {}),
      councilReviewers: clean,
      secondReviewer: clean[0],
    };
  }
  settingsStatus = `Saving Council (${clean.length})…`;
  render();
  if (busy) {
    queuedCouncilIds = clean;
    return;
  }
  const flushSave = (idsToSave) => {
    void runTool('app_update_workflow_settings', { roles: { councilReviewers: idsToSave } }).then((res) => {
      if (queuedCouncilIds) {
        const pending = queuedCouncilIds;
        queuedCouncilIds = null;
        flushSave(pending);
        return;
      }
      settingsStatus = res.ok
        ? `Council saved (${idsToSave.length} ${idsToSave.length === 1 ? 'model' : 'models'}) · synced`
        : (res.error || 'Could not update Review Council.');
      render();
    });
  };
  flushSave(clean);
}

async function saveSettingsLayout({ order = null, widths = null, focusId = null, resetWidths = false } = {}) {
  if (busy) return;
  const prevOrder = uiPrefs.settingsSectionOrder;
  const prevWidths = normalizeSettingsCardWidths(uiPrefs.settingsCardWidths);
  const nextOrder = order || prevOrder;
  const nextWidths = resetWidths
    ? { ...DEFAULT_SETTINGS_CARD_WIDTHS }
    : (widths ? normalizeSettingsCardWidths({ ...prevWidths, ...widths }) : prevWidths);

  const orderSame = nextOrder.every((id, index) => id === prevOrder[index]);
  const widthsSame = DEFAULT_SETTINGS_SECTION_ORDER.every((id) => nextWidths[id] === prevWidths[id]);
  if (orderSame && widthsSame) return;

  const patch = {};
  if (!orderSame) patch.settingsSectionOrder = nextOrder;
  if (!widthsSame) patch.settingsCardWidths = resetWidths ? {} : nextWidths;

  uiPrefs = normalizeUiPrefs({ ...uiPrefs, settingsSectionOrder: nextOrder, settingsCardWidths: nextWidths });
  settingsOrderStatus = '';
  saveUiPrefsLocal(uiPrefs);
  const result = await runTool('app_set_ui_prefs', { patch });
  if (!result.ok) {
    uiPrefs = normalizeUiPrefs({ ...uiPrefs, settingsSectionOrder: prevOrder, settingsCardWidths: prevWidths });
    settingsOrderStatus = result.error || 'Could not save Settings layout.';
    saveUiPrefsLocal(uiPrefs);
    render();
  }
  if (focusId) {
    const focusGrip = document.querySelector(`[data-settings-section="${CSS.escape(focusId)}"] .hm-settings-grip`);
    focusGrip?.focus({ preventScroll: true });
    focusGrip?.scrollIntoView({ block: 'nearest' });
  }
}

async function saveSettingsSectionOrder(order, focusId) {
  return saveSettingsLayout({ order, focusId });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && floatingTipEl?.matches(':is(.hm-tooltip-compact, .hm-tooltip-runner).visible')) {
    activeTipTrigger = null;
    hideFloatingTooltip();
    return;
  }
  if (e.target.matches?.('.hm-retry-input') && e.key === 'Enter') {
    e.preventDefault();
    e.target.blur();
    return;
  }
  if (e.target.closest('.hm-settings-grip') && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    const id = e.target.closest('[data-settings-section]').dataset.settingsSection;
    const order = [...uiPrefs.settingsSectionOrder];
    const from = order.indexOf(id);
    const to = from + (e.key === 'ArrowUp' ? -1 : 1);
    if (to >= 0 && to < order.length) {
      [order[from], order[to]] = [order[to], order[from]];
      void saveSettingsSectionOrder(order, id);
    }
    return;
  }
  const actionsMenu = e.target.closest('.hm-model-actions-menu');
  if (actionsMenu && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const buttons = [...actionsMenu.querySelectorAll('button')];
    const current = buttons.indexOf(e.target);
    const offset = e.key === 'ArrowUp' ? -1 : 1;
    const next = e.key === 'Home' ? 0 : (e.key === 'End' ? buttons.length - 1 : (current + offset + buttons.length) % buttons.length);
    buttons[next].focus();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    focusWorkerSearch();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.hm-hive-bee-node, [data-action="inspect-bee"][tabindex="0"]')) {
    e.preventDefault();
    const bid = e.target.dataset.beeId;
    if (bid && !e.repeat) inspectBeeById(bid, false);
    return;
  }
  if (projectSettingsId) {
    if (e.key === 'Escape' && !openDropdownId) {
      e.preventDefault();
      closeProjectSettings();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = [...document.querySelectorAll(
        '#project-settings-modal button:not(:disabled), #project-settings-modal input:not(:disabled), #project-settings-modal textarea, #hm-floating-dropdown button:not(:disabled)',
      )].filter((element) => element.getClientRects().length);
      const next = e.shiftKey ? focusable.at(-1) : focusable[0];
      const edge = e.shiftKey ? focusable[0] : focusable.at(-1);
      if (document.activeElement === edge || !focusable.includes(document.activeElement)) {
        e.preventDefault();
        next?.focus();
      }
      return;
    }
  }
  if (e.key === 'Escape') {
    if (openDropdownId) {
      const dropdown = dropdownRegistry.get(openDropdownId);
      if (dropdown?.provider || dropdown?.iteration) findDropdownTrigger()?.focus({ preventScroll: true });
      openDropdownId = null;
      openDropdownAnchorKey = '';
      render();
      return;
    }
    if (lightboxProof) { lightboxProof = null; render(); return; }
    if (selectedBeeId) { closeInspector(); return; }
    if (issuesDrawerOpen) { issuesDrawerOpen = false; render(); return; }
    if (queenMenuOpen) { queenMenuOpen = false; render(); return; }
    if (activeNav === 'project' && projectSubTab === 'graph' && graphMode !== 'pipeline' && pixiHiveGraph?.isZoomedIn?.()) {
      pixiHiveGraph.zoomOutToAllGoals();
      return;
    }
  }
});

document.addEventListener('submit', (e) => {
  if (!e.target.matches('.hm-iteration-picker')) return;
  e.preventDefault();
  const picker = dropdownRegistry.get(openDropdownId)?.iteration;
  if (picker) void submitIteration(picker, iterationDraft.note.trim());
});

document.addEventListener('click', (e) => {
  const runnerTip = e.target.closest('[data-runner-tip]');
  if (runnerTip) {
    e.stopPropagation();
    if (pinnedRunnerTip === runnerTip.dataset.runnerTip) {
      activeTipTrigger = null;
      hideFloatingTooltip();
    } else {
      clearTimeout(runnerTipTimer);
      pinnedRunnerTip = runnerTip.dataset.runnerTip;
      activeTipTrigger = runnerTip;
      showFloatingTooltip(runnerTip);
    }
    return;
  }
  if (e.target.closest('.hm-tooltip-runner')) return;
  if (activeTipTrigger?.matches('[data-runner-tip]')) {
    activeTipTrigger = null;
    hideFloatingTooltip();
  }
  // Click-outside closes open popovers cleanly
  if (openDropdownId && !e.target.closest('[data-action="toggle-dropdown"], [data-action="iterate-bee"], .hm-dd-trigger, .hm-dd-menu')) {
    openDropdownId = null;
    openDropdownAnchorKey = '';
    render();
  }
  if (queenMenuOpen && !e.target.closest('.hm-queen-wrap')) {
    queenMenuOpen = false;
    render();
  }
  if (projMenuOpen && !e.target.closest('.hm-g1-proj-wrap')) {
    projMenuOpen = false;
    render();
  }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  activeTipTrigger = null;
  hideFloatingTooltip();

  if (el.closest('.hm-model-actions-menu')) {
    findDropdownTrigger()?.focus({ preventScroll: true });
    openDropdownId = null;
    openDropdownAnchorKey = '';
  }
  if (action === 'qd-effort') {
    dispatchDraft.effort = el.dataset.effort || 'med';
    render();
    return;
  }
  if (action === 'qd-queue' || action === 'qd-send') {
    const prompt = String(dispatchDraft.prompt || '').trim();
    if (!prompt) return;
    dispatchStatus = 'Dispatching…';
    void runTool('app_quick_dispatch', { prompt, model: dispatchDraft.model, effort: dispatchDraft.effort, mode: action === 'qd-send' ? 'send' : 'queue' }).then((res) => {
      if (res.ok) {
        dispatchDraft.prompt = '';
        dispatchStatus = action === 'qd-send' ? 'Queued in send mode' : 'Queued for pickup';
      } else {
        dispatchStatus = res.error || 'Could not dispatch.';
      }
      render();
    });
    return;
  }
  if (action === 'toggle-scout') {
    const field = el.dataset.field;
    const cur = getWorkflow(payload?.usage).scout || {};
    settingsStatus = 'Saving…';
    void runTool('app_update_workflow_settings', { scout: { [field]: cur[field] === false } }).then((res) => {
      settingsStatus = res.ok ? 'Saved · Scout updated' : (res.error || 'Could not update Scout.');
      render();
    });
    return;
  }
  if (action === 'open-project-settings') {
    e.stopPropagation();
    void openProjectSettings(el);
    return;
  }
  if (action === 'set-orchestration-mode') {
    const mode = el.dataset.mode;
    if (el.getAttribute('aria-pressed') !== 'true') saveProjectGuardrails({ orchestrationMode: mode });
    return;
  }
  if (action === 'step-swarm-workers') {
    const limit = rolesConfig.swarmConfig.maxParallelWorkers + Number(el.dataset.delta);
    if (limit >= 1 && limit <= 8) saveProjectGuardrails({ swarmConfig: { maxParallelWorkers: limit } });
    return;
  }
  if (action === 'close-project-settings' || action === 'close-project-settings-backdrop') {
    if (action === 'close-project-settings' || e.target === el) closeProjectSettings();
    return;
  }
  if (action === 'reset-settings-order') {
    void saveSettingsLayout({
      order: [...DEFAULT_SETTINGS_SECTION_ORDER],
      resetWidths: true,
      focusId: DEFAULT_SETTINGS_SECTION_ORDER[0],
    });
    return;
  }
  if (action === 'set-settings-card-width') {
    const sectionId = el.dataset.sectionId;
    const widthVal = el.dataset.width === 'full' ? 'full' : 'half';
    if (sectionId && DEFAULT_SETTINGS_SECTION_ORDER.includes(sectionId)) {
      void saveSettingsLayout({ widths: { [sectionId]: widthVal } });
    }
    return;
  }
  if (action === 'toggle-dropdown' || action === 'iterate-bee') {
    const id = el.dataset.ddId;
    const anchorKey = el.dataset.ddAnchor || '';
    const isActions = Boolean(dropdownRegistry.get(id)?.provider);
    if (openDropdownId === id && openDropdownAnchorKey === anchorKey) {
      openDropdownId = null;
      openDropdownAnchorKey = '';
    } else {
      openDropdownId = id;
      openDropdownAnchorKey = anchorKey;
      if (action === 'iterate-bee') iterationDraft = { provider: '', note: '' };
    }
    queenMenuOpen = false;
    hideFloatingTooltip();
    render();
    if (isActions && openDropdownId === id) {
      document.querySelector('.hm-model-actions-menu button')?.focus({ preventScroll: true });
    } else if (openDropdownId === id && action === 'iterate-bee') {
      document.querySelector('.hm-iteration-picker input:checked, .hm-iteration-picker button[data-action="close-dropdown"]')
        ?.focus({ preventScroll: true });
    }
    return;
  }
  if (action === 'close-dropdown') {
    if (dropdownRegistry.get(openDropdownId)?.iteration) findDropdownTrigger()?.focus({ preventScroll: true });
    openDropdownId = null;
    openDropdownAnchorKey = '';
    render();
    return;
  }
  if (action === 'toggle-dropdown-multi-option') {
    const id = el.dataset.ddId;
    const val = el.dataset.value;
    const cfg = dropdownRegistry.get(id);
    if (!cfg || !val) { render(); return; }
    if (cfg.onSelectAction === 'toggle-council-reviewer') {
      const wf = getWorkflow(payload?.usage);
      const cur = [...(wf.roles.councilReviewers || [])];
      const idx = cur.indexOf(val);
      let next;
      if (idx >= 0) {
        if (cur.length <= 1) {
          settingsStatus = 'Review Council requires at least 1 model.';
          render();
          return;
        }
        next = cur.filter((x) => x !== val);
      } else {
        next = [...cur, val];
      }
      saveCouncilReviewers(next);
    }
    return;
  }
  if (action === 'remove-council-seat') {
    const pid = el.dataset.provider;
    if (!pid) return;
    const wf = getWorkflow(payload?.usage);
    const cur = [...(wf.roles.councilReviewers || [])];
    if (cur.length <= 1) {
      settingsStatus = 'Review Council requires at least 1 model.';
      render();
      return;
    }
    const next = cur.filter((x) => x !== pid);
    if (next.length > 0 && next.length !== cur.length) {
      saveCouncilReviewers(next);
    }
    return;
  }
  if (action === 'select-dropdown-option') {
    const id = el.dataset.ddId;
    const val = el.dataset.value;
    const cfg = dropdownRegistry.get(id);
    openDropdownId = null;
    openDropdownAnchorKey = '';
    if (!cfg) { render(); return; }
    if (cfg.onSelectAction === 'filter-run') {
      runFilter = val || 'all';
      render();
    } else if (cfg.onSelectAction === 'cm-field') {
      const field = cfg.extraData?.field;
      if (field === 'vendor') {
        customModelVendor = val;
        if (val === 'claude') { customModelCli = 'claude'; customModelPool = 'claude'; }
        else if (val === 'codex') { customModelCli = 'codex'; customModelPool = 'codex'; }
        else if (val === 'gemini') { customModelCli = 'gemini'; customModelPool = 'switch-only'; }
        else if (val === 'local') { customModelCli = 'local'; customModelPool = 'switch-only'; }
        else { customModelCli = 'antigravity'; customModelPool = 'switch-only'; }
      } else if (field === 'cli') {
        customModelCli = val;
      } else if (field === 'pool') {
        customModelPool = val;
      } else if (field === 'effort') {
        customModelEffort = val;
      }
      render();
    } else if (cfg.onSelectAction === 'change-role') {
      const roleKey = cfg.extraData?.roleKey;
      if (roleKey === 'qd-model') {
        dispatchDraft.model = val || 'auto';
        render();
        return;
      }
      settingsStatus = 'Saving role…';
      render();
      const rolePatch = roleKey === 'scout' ? { scout: { model: val } } : { roles: { [roleKey]: val } };
      void runTool('app_update_workflow_settings', rolePatch).then((res) => {
        settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update role.');
        render();
      });
    } else if (cfg.onSelectAction === 'set-palette-theme') {
      if (VALID_PALETTES.has(val)) {
        patchUiPrefs({ palette: val });
      } else {
        render();
      }
    } else if (cfg.onSelectAction === 'set-seasonal-mode') {
      if (VALID_SEASONS.has(val)) {
        patchUiPrefs({ seasonalMode: val });
      } else {
        render();
      }
    } else if (cfg.onSelectAction === 'set-ui-pref') {
      const prefKey = cfg.extraData?.prefKey;
      if (prefKey) {
        patchUiPrefs({ [prefKey]: val });
      } else {
        render();
      }
    } else if (cfg.onSelectAction === 'set-quick-decision-seat') {
      saveQuickDecision({ [cfg.extraData.key]: val });
    } else if (cfg.onSelectAction === 'set-roles-config') {
      const rolesPath = cfg.extraData?.rolesPath;
      if (rolesPath) {
        patchRolesConfig(rolesPath, rolesPath.startsWith('swarmConfig.') && val === 'inherit' ? null : val);
      } else {
        render();
      }
    } else {
      render();
    }
    return;
  }
  if (action === 'close-lightbox-backdrop') {
    if (e.target === el) { lightboxProof = null; render(); }
    return;
  }
  if (action === 'close-lightbox') {
    lightboxProof = null;
    render();
    return;
  }
  if (action === 'open-proof-lightbox') {
    const p = el.dataset.proofPath;
    const name = el.dataset.proofName || p;
    const cached = proofImageCache.get(p);
    if (cached?.status === 'ok' && cached.dataUrl) {
      lightboxProof = { path: p, name, dataUrl: cached.dataUrl };
      render();
      playTopoDotWave({ targetSelector: '.hm-lightbox-img-wrap', duration: 400, zIndex: 95, step: 9.0 });
    } else if (p) {
      void loadProofThumbnails([{ path: p, name }]).then(() => {
        const after = proofImageCache.get(p);
        if (after?.status === 'ok' && after.dataUrl) {
          lightboxProof = { path: p, name, dataUrl: after.dataUrl };
          render();
          playTopoDotWave({ targetSelector: '.hm-lightbox-img-wrap', duration: 400, zIndex: 95, step: 9.0 });
        }
      });
    }
    return;
  }
  if (action === 'close-inspect-backdrop') {
    if (e.target === el && !scrimDiorama?.isArcadeCapturingPointer?.()) closeInspector();
    return;
  }
  if (action === 'close-issues-backdrop') {
    if (e.target === el) {
      issuesDrawerOpen = false;
      render();
    }
    return;
  }

  if (action === 'toggle-scrim-critters') {
    patchUiPrefs({ scrimCritters: !scrimCrittersEnabled });
    return;
  }
  if (action === 'toggle-floating-queen') {
    patchUiPrefs({ floatingQueenOrb: !floatingQueenEnabled });
    return;
  }
  if (action === 'apply-ui-profile') {
    const prof = el.dataset.profile === 'gen1' ? 'gen1' : 'gen2';
    applyUiProfile(prof);
    return;
  }
  if (action === 'toggle-ui-pref') {
    const key = el.dataset.prefKey;
    if (key) {
      patchUiPrefs({ [key]: !uiPrefs[key] });
    }
    return;
  }
  if (action === 'g1-toggle-minimal') {
    const nextDisp = uiPrefs.usageDisplay === 'minimal' ? 'stacked' : 'minimal';
    patchUiPrefs({ usageDisplay: nextDisp });
    return;
  }
  if (action === 'g1-cycle-prio') {
    const pid = el.dataset.provider;
    const prio = el.dataset.priority || 'NORMAL';
    if (pid) void runTool('app_set_priority', { provider: pid, priority: prio });
    return;
  }
  if (action === 'set-roles-seg') {
    const rPath = el.dataset.rolesPath;
    const val = el.dataset.val;
    if (rPath && val != null) patchRolesConfig(rPath, val);
    return;
  }
  if (action === 'reset-project-guardrails') {
    saveProjectGuardrails({}, true);
    return;
  }
  if (action === 'toggle-quick-decision') {
    saveQuickDecision({ enabled: !rolesConfig.quickDecision.enabled });
    return;
  }
  if (action === 'toggle-roles-bool') {
    const rPath = el.dataset.rolesPath;
    if (rPath) {
      const [sec, key] = rPath.split('.');
      const cur = rolesConfig?.[sec]?.[key] !== false;
      patchRolesConfig(rPath, !cur);
    }
    return;
  }
  if (action === 'start-work') {
    const working = payload?.swarm?.counts?.working || 0;
    const proto = payload?.swarm?.protocol === 'full_tilt' ? 'full_send' : (payload?.swarm?.protocol || 'full_send');
    disarmEndNow();
    if (working > 0 && (proto === 'full_send' || proto === 'normal')) {
      void runTool('app_set_swarm_protocol', { protocol: 'wind_down' });
    } else {
      const mode = el.dataset.mode === 'normal' ? 'normal' : 'full_tilt';
      void runTool('app_start_work', { mode }).then(async (res) => {
        if (res.ok && app.getHostCapabilities()?.message) {
          let text = mode === 'normal' ? 'Start work under NORMAL sequential pace.' : 'Start work under FULL TILT.';
          const quickDecision = res.structured?.rolesConfig?.quickDecision;
          if (res.structured?.rolesConfig?.orchestrationMode === 'swarm') {
            text += ' This project uses Swarm. Read the current policy with hive_cli.mjs mode --json and coordinate specialists using the configured worker limit, verifier, and Queen Bee sign-off.';
          } else if (quickDecision?.enabled) {
            const { claudeSeat, codexSeat, geminiSeat } = quickDecision;
            text += ` Run Step 0 Quick Decision first with ${claudeSeat}, ${codexSeat}, and ${geminiSeat} in one parallel read-only round for design tie-breaks, then continue through Steps 1–4.`;
          }
          await app.sendMessage({
            role: 'user',
            content: [{ type: 'text', text }],
          });
        }
      }).catch(console.error);
    }
    return;
  }
  if (action === 'toggle-proj-menu') {
    projMenuOpen = !projMenuOpen;
    render();
    return;
  }
  if (action === 'select-project-path') {
    const targetPath = el.dataset.path;
    projMenuOpen = false;
    manualPath = null;
    if (targetPath) {
      void runTool('app_select_project', { path: targetPath });
    }
    return;
  }
  if (action === 'pick-project-folder') {
    projMenuOpen = false;
    void runTool('app_pick_project_folder', {}).then((res) => {
      const sc = res.structured;
      if (sc?.needsManualPath || sc?.manualFallback || sc?.ok === false || (!res.ok && /unavailable|picker/i.test(res.error || ''))) {
        manualPath = {
          message: sc?.message || res.error || 'OS folder picker unavailable — enter a project folder path manually.',
          value: payload?.projects?.active?.path || '',
        };
        render();
      } else if (sc && !sc.cancelled) {
        manualPath = null;
        benchmarksProjectId = null;
        render();
      }
    });
    return;
  }
  if (action === 'manual-proj-open') {
    const input = document.getElementById('hm-manual-proj-path');
    const val = (input?.value || '').trim();
    if (!val) return;
    manualPath = null;
    void runTool('app_pick_project_folder', { path: val }).then((res) => {
      if (!res.ok) {
        manualPath = { message: res.error || 'Could not open that folder path.', value: val };
      } else {
        benchmarksProjectId = null;
      }
      render();
    });
    return;
  }
  if (action === 'manual-proj-cancel') {
    manualPath = null;
    render();
    return;
  }
  if (action === 'trust-project-commands') {
    const targetPath = el.dataset.path;
    const trusted = el.dataset.trusted === '1';
    if (targetPath) {
      settingsStatus = trusted ? 'Trusting hive.md commands…' : 'Revoking trust…';
      render();
      void runTool('app_trust_project_commands', { path: targetPath, trusted }).then((res) => {
        settingsStatus = res.ok ? (trusted ? 'Custom commands trusted' : 'Custom command trust revoked') : (res.error || 'Could not update trust.');
        render();
      });
    }
    return;
  }
  if (action === 'open-google-login') {
    void runTool('app_open_google_login', {});
    return;
  }
  if (action === 'ping-clis') {
    if (pingBusy) return;
    pingBusy = true;
    render();
    void runTool('app_ping_clis', {}).finally(() => {
      pingBusy = false;
      cliProbeAt = Date.now();
      render();
    });
    return;
  }
  if (action === 'enable-hive') {
    if (hiveBusy) return;
    hiveBusy = true;
    render();
    const done = () => { hiveBusy = false; hiveEnabled = true; render(); };
    if (app.getHostCapabilities()?.message) {
      void app.sendMessage({ role: 'user', content: [{ type: 'text', text: '/hive' }] }).then(done).catch(done);
    } else {
      done();
    }
    return;
  }
  if (action === 'graph-mode') {
    const next = el.dataset.mode === 'pipeline' ? 'pipeline' : 'hive';
    graphModeChosen = true;
    if (next !== graphMode) {
      if (next === 'pipeline') pixiHiveGraph?.stop();
      graphMode = next;
      render();
    }
    return;
  }
  if (action === 'graph-scrub-live') {
    pixiHiveGraph?.jumpLive();
    return;
  }
  if (action === 'graph-scrub-step') {
    const step = el.dataset.step;
    const nextRatio = step === 'start'
      ? 0.02
      : Math.max(0.02, Math.min(1, graphReplayRatio + Number(step || 0) / 100));
    pixiHiveGraph?.seek(nextRatio);
    return;
  }
  if (action === 'graph-replay-toggle') {
    pixiHiveGraph?.togglePlay();
    return;
  }
  if (action === 'graph-replay-speed') {
    pixiHiveGraph?.toggleSpeed();
    return;
  }
  if (action === 'graph-set-speed') {
    const sp = Number(el.dataset.speed);
    if (Number.isFinite(sp)) pixiHiveGraph?.setSpeed(sp);
    return;
  }
  if (action === 'graph-timeline-jump') {
    const r = Number(el.dataset.ratio);
    if (Number.isFinite(r)) pixiHiveGraph?.seek(Math.max(0.02, Math.min(1, r)));
    return;
  }
  if (action === 'graph-zoom-out') {
    pixiHiveGraph?.zoomOutToAllGoals();
    return;
  }
  if (action === 'graph-reset-camera') {
    pixiHiveGraph?.resetCamera();
    return;
  }
  if (action === 'toggle-rail') {
    runRailBloomTransition();
    return;
  }
  if (action === 'project-subtab') {
    const next = el.dataset.subtab || 'overview';
    if (!['overview', 'board', 'members', 'graph'].includes(next)) return;
    if (next === projectSubTab) return;
    openDropdownId = null;
    openDropdownAnchorKey = '';
    queenMenuOpen = false;
    runStageWaveTransition({
      instantHighlight: () => {
        document.querySelectorAll('.hm-subtab').forEach((btn) => {
          const isAct = btn.dataset.subtab === next;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
      },
      commitState: () => {
        projectSubTab = next;
      },
    });
    return;
  }
  if (action === 'clear-board-search') {
    boardSearch = '';
    render();
    document.getElementById('board-search')?.focus({ preventScroll: true });
    return;
  }
  if (action === 'filter-board') {
    boardFilter = el.dataset.filter || 'all';
    render();
    return;
  }
  if (action === 'filter-members') {
    membersFilter = el.dataset.filter || 'all';
    render();
    return;
  }
  if (action === 'nav') {
    const rawTarget = el.dataset.nav || 'project';
    const goProjectOverview = rawTarget === 'project-overview' || rawTarget === 'overview';
    const nextNav = goProjectOverview ? 'project' : (VALID_NAVS.has(rawTarget) ? rawTarget : 'project');
    const nextSub = goProjectOverview ? 'overview' : projectSubTab;
    const changed = nextNav !== activeNav || (nextNav === 'project' && nextSub !== projectSubTab);
    queenMenuOpen = false;
    openDropdownId = null;
    openDropdownAnchorKey = '';
    settingsStatus = '';
    hideFloatingTooltip();
    if (!changed) {
      render();
      return;
    }
    runStageWaveTransition({
      instantHighlight: () => {
        document.querySelectorAll('.hm-sidebar .hm-nav-item').forEach((btn) => {
          const isAct = btn.dataset.nav === nextNav;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-current', isAct ? 'page' : 'false');
        });
        document.querySelectorAll('.hm-sidebar .hm-proj-row').forEach((btn) => {
          const isAct = nextNav === 'project' && btn.dataset.projectId === payload?.swarm?.activeProjectId;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-current', isAct ? 'page' : 'false');
        });
      },
      commitState: () => {
        activeNav = nextNav;
        if (goProjectOverview) projectSubTab = 'overview';
      },
    });
  } else if (action === 'focus-search') {
    focusWorkerSearch();
  } else if (action === 'cycle-theme') {
    const prev = VALID_THEMES.has(themeMode) ? themeMode : 'system';
    const next = nextThemeInCycle(prev);
    const seq = ++themeMorphSeq;
    lastThemeMorph = { from: prev, to: next, at: Date.now(), seq };
    themeMorphActiveUntil = Date.now() + 460;
    themeMode = next;
    saveThemeMode(next);
    applyEffectiveTheme();
    uiPrefs = normalizeUiPrefs({ ...uiPrefs, themeMode: next });
    saveUiPrefsLocal(uiPrefs);
    applyUiPrefsToDom();
    // Morph live SVG button in-place so the 420ms stroke/geometry animation runs completely uninterrupted!
    updateLiveThemeMorphButtons(next);
    lastThemeMorph = null;
    mutationVersion += 1;
    void app.callServerTool({
      name: 'app_set_ui_prefs',
      arguments: { patch: { themeMode: next, layoutProfile: uiPrefs.layoutProfile } },
    }).then((res) => {
      if (res?.structuredContent?.usage && res?.structuredContent?.swarm) {
        payload = res.structuredContent;
        lastPollContentSig = JSON.stringify(payload);
      }
    }).catch(() => {});
  } else if (action === 'set-theme') {
    const next = el.dataset.themeMode;
    if (VALID_THEMES.has(next)) {
      const prev = VALID_THEMES.has(themeMode) ? themeMode : 'system';
      if (prev !== next) {
        lastThemeMorph = { from: prev, to: next, at: Date.now(), seq: ++themeMorphSeq };
        themeMorphActiveUntil = Date.now() + 460;
      }
      patchUiPrefs({ themeMode: next });
    }
  } else if (action === 'switch-project') {
    const pid = el.dataset.projectId;
    if (!pid) return;
    projMenuOpen = false;
    queenMenuOpen = false;
    openDropdownId = null;
    openDropdownAnchorKey = '';
    hideFloatingTooltip();
    if (pid === payload?.swarm?.activeProjectId) {
      if (activeNav === 'project') return;
      runStageWaveTransition({
        instantHighlight: () => {
          document.querySelectorAll('.hm-sidebar .hm-nav-item').forEach((btn) => {
            btn.classList.remove('active');
            btn.setAttribute('aria-current', 'false');
          });
          document.querySelectorAll('.hm-sidebar .hm-proj-row').forEach((btn) => {
            const isAct = btn.dataset.projectId === pid;
            btn.classList.toggle('active', isAct);
            btn.setAttribute('aria-current', isAct ? 'page' : 'false');
          });
        },
        commitState: () => {
          activeNav = 'project';
        },
      });
      return;
    }
    scrimDiorama.stop();
    runStageWaveTransition({
      instantHighlight: () => {
        document.querySelectorAll('.hm-sidebar .hm-nav-item').forEach((btn) => {
          btn.classList.remove('active');
          btn.setAttribute('aria-current', 'false');
        });
        document.querySelectorAll('.hm-sidebar .hm-proj-row').forEach((btn) => {
          const isAct = btn.dataset.projectId === pid;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-current', isAct ? 'page' : 'false');
        });
      },
      preSwapAsync: async () => {
        mutationVersion += 1;
        try {
          const res = await app.callServerTool({ name: 'app_switch_project', arguments: { projectId: pid } });
          if (!res?.isError && res?.structuredContent?.usage && res?.structuredContent?.swarm) {
            return { ok: true, structured: res.structuredContent };
          }
          return { ok: false };
        } catch {
          return { ok: false };
        }
      },
      commitState: (res) => {
        if (res?.ok && res.structured) {
          payload = res.structured;
          syncFromPayload(res.structured);
          activeNav = 'project';
          selectedBeeId = null;
          issuesDrawerOpen = false;
          benchmarksProjectId = null;
          workerFilter = 'all';
          runFilter = 'all';
        }
      },
    });
  } else if (action === 'toggle-queen-menu') {
    queenMenuOpen = !queenMenuOpen;
    queenActionStatus = '';
    render();
  } else if (action === 'close-queen-menu') {
    queenMenuOpen = false;
    render();
  } else if (action === 'select-queen-model') {
    const pid = el.dataset.provider;
    if (!pid) return;
    queenActionStatus = 'Updating Queen Bee…';
    render();
    const change = rolesConfig.orchestrationMode === 'swarm'
      ? runTool('app_set_roles_config', { projectId: payload.swarm.activeProjectId, patch: { swarmConfig: { queen: pid } } })
      : runTool('app_set_queen_model', { provider: pid });
    void change.then((res) => {
      if (res.ok) {
        queenMenuOpen = false;
        queenActionStatus = '';
      } else {
        queenActionStatus = res.error || 'Could not update Queen Bee model.';
      }
      render();
    });
  } else if (action === 'open-issues-drawer') {
    issuesDrawerOpen = true;
    issuesDrawerTab = 'issues';
    selectedBeeId = null;
    scrimDiorama.stop();
    queenMenuOpen = false;
    render();
    document.getElementById('issues-drawer')?.focus({ preventScroll: true });
  } else if (action === 'close-issues-drawer') {
    issuesDrawerOpen = false;
    render();
  } else if (action === 'issues-tab') {
    issuesDrawerTab = el.dataset.tab === 'review' ? 'review' : 'issues';
    render();
  } else if (action === 'inspect-from-issues') {
    inspectBeeById(el.dataset.beeId, true);
  } else if (action === 'back-to-issues') {
    selectedBeeId = null;
    selectedBeeLog = null;
    openedInspectorFromIssues = false;
    scrimDiorama.stop();
    issuesDrawerOpen = true;
    render();
    document.getElementById('issues-drawer')?.focus({ preventScroll: true });
  } else if (action === 'toggle-stage') {
    const key = el.dataset.stageKey;
    const cur = getWorkflow(payload?.usage).stages[key];
    settingsStatus = 'Saving…';
    render();
    void runTool('app_update_workflow_settings', { stages: { [key]: !cur } }).then((res) => {
      settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update stage.');
      render();
    });
  } else if (action === 'step-workflow') {
    const field = el.dataset.field;
    const delta = Number(el.dataset.delta || 0);
    const wf = getWorkflow(payload?.usage);
    let next;
    if (field === 'maxSelfLoopTries' || field === 'maxEscalationTries') {
      next = Math.min(50, Math.max(1, Math.round(wf[field] + delta)));
    } else if (field === 'maxQueenTries') {
      next = Math.min(3, Math.max(1, Math.round(wf.maxQueenTries + delta)));
    } else {
      next = Math.min(10, Math.max(7, Math.round((wf.targetQualityScore + delta) * 2) / 2));
    }
    saveWorkflowThreshold(field, next);
  } else if (action === 'set-queen-fallback') {
    const fb = el.dataset.fallback;
    if (!['orchestrate_only', 'take_over'].includes(fb)) return;
    settingsStatus = 'Saving…';
    render();
    void runTool('app_update_workflow_settings', { queenFallback: fb }).then((res) => {
      settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update Queen Bee fallback.');
      render();
    });
  } else if (action === 'toggle-second-reviewer') {
    const wf = getWorkflow(payload?.usage);
    const nextPol = wf.secondReviewPolicy === 'off' ? 'mandatory' : 'off';
    settingsStatus = 'Saving…';
    render();
    void runTool('app_update_workflow_settings', { secondReviewPolicy: nextPol }).then((res) => {
      settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update the Review Council policy.');
      render();
    });
  } else if (action === 'set-second-policy') {
    const pol = el.dataset.policy;
    if (!['mandatory', 'optional', 'off'].includes(pol)) return;
    settingsStatus = 'Saving…';
    render();
    void runTool('app_update_workflow_settings', { secondReviewPolicy: pol }).then((res) => {
      settingsStatus = res.ok ? 'Saved · synced to Overview' : (res.error || 'Could not update the Review Council policy.');
      render();
    });
  } else if (action === 'save-benchmarks') {
    benchmarksStatus = 'Saving…';
    render();
    void runTool('app_set_project_benchmarks', {
      projectId: projectSettingsId,
      benchmarks: benchmarksDraft,
    }).then((res) => {
      benchmarksStatus = res.ok ? 'Saved' : (res.error || 'Could not save benchmarks.');
      render();
    });
  } else if (action === 'toggle-available-models') {
    showAvailableModels = !showAvailableModels;
    render();
  } else if (action === 'toggle-catalog-model') {
    const existingId = el.dataset.existingId;
    const isEnabled = el.dataset.isEnabled === '1';
    const name = el.dataset.name;
    if (existingId) {
      modelsActionStatus = isEnabled ? `Hiding ${name}…` : `Enabling ${name}…`;
      render();
      void runTool('app_set_provider_hidden', { provider: existingId, hidden: isEnabled }).then((res) => {
        modelsActionStatus = res.ok ? (isEnabled ? `Hidden ${name}` : `Enabled ${name}`) : (res.error || 'Could not toggle model.');
        render();
      });
    } else {
      const args = {
        name,
        modelId: el.dataset.modelId,
        vendor: el.dataset.vendor,
        cliDriver: el.dataset.cli,
        quotaPool: el.dataset.pool,
        effort: el.dataset.effort || 'high',
      };
      modelsActionStatus = `Enabling ${name}…`;
      render();
      void runTool('app_add_provider', args).then((res) => {
        modelsActionStatus = res.ok ? `Enabled ${name}` : (res.error || 'Could not enable model.');
        render();
      });
    }
  } else if (action === 'toggle-add-model') {
    addModelPanelOpen = !addModelPanelOpen;
    modelsActionStatus = '';
    if (!addModelPanelOpen) localProbeState = null;
    render();
  } else if (action === 'select-custom-preset') {
    const pid = el.dataset.preset || 'ollama';
    const preset = LOCAL_CONNECT_PRESETS.find((p) => p.id === pid) || LOCAL_CONNECT_PRESETS[0];
    customPreset = preset.id;
    localProbeState = null;
    if (preset.isLocal) {
      customModelVendor = 'local';
      customModelCli = 'local';
      customModelPool = 'switch-only';
      customModelEndpoint = preset.endpoint;
    } else {
      customModelVendor = 'claude';
      customModelCli = 'claude';
      customModelPool = 'claude';
      customModelEndpoint = '';
    }
    render();
  } else if (action === 'scan-local-models') {
    const preset = LOCAL_CONNECT_PRESETS.find((p) => p.id === customPreset) || LOCAL_CONNECT_PRESETS[0];
    const url = (customModelEndpoint || preset.endpoint || '').trim();
    if (!url) return;
    localProbeState = { scanning: true, message: `Scanning ${preset.name}…` };
    render();
    void runTool('app_probe_local_endpoint', { endpointUrl: url, preset: preset.id }).then((res) => {
      if (res.ok && res.structured) {
        localProbeState = { scanning: false, ...res.structured };
      } else {
        localProbeState = {
          scanning: false,
          reachable: false,
          models: [],
          message: res.error || `Could not scan ${preset.name}.`,
        };
      }
      render();
    });
  } else if (action === 'quick-add-local-model') {
    const name = el.dataset.name;
    const modelId = el.dataset.modelId;
    const endpointUrl = el.dataset.endpoint || customModelEndpoint;
    modelsActionStatus = `Adding ${name}…`;
    render();
    void runTool('app_add_provider', {
      name,
      modelId,
      vendor: 'local',
      cliDriver: 'local',
      quotaPool: 'switch-only',
      effort: 'high',
      endpointUrl,
    }).then((res) => {
      modelsActionStatus = res.ok ? `Added ${name}` : (res.error || 'Could not add local model.');
      if (res.ok && Array.isArray(localProbeState?.models)) {
        localProbeState = {
          ...localProbeState,
          models: localProbeState.models.map((m) => (m.modelId === modelId ? { ...m, alreadyAdded: true } : m)),
        };
      }
      render();
    });
  } else if (action === 'quick-add-model') {
    const args = {
      name: el.dataset.name,
      modelId: el.dataset.modelId,
      vendor: el.dataset.vendor,
      cliDriver: el.dataset.cli,
      quotaPool: el.dataset.pool,
      effort: el.dataset.effort || 'high',
    };
    modelsActionStatus = `Adding ${args.name}…`;
    render();
    void runTool('app_add_provider', args).then((res) => {
      modelsActionStatus = res.ok ? `Added ${args.name}` : (res.error || 'Could not add model.');
      if (res.ok && Array.isArray(discoveredModels)) {
        discoveredModels = discoveredModels.map((m) => (m.modelId === args.modelId ? { ...m, alreadyAdded: true } : m));
      }
      render();
    });
  } else if (action === 'submit-custom-model') {
    const cleanName = customModelName.trim();
    const cleanId = customModelId.trim() || cleanName;
    if (!cleanName) {
      modelsActionStatus = 'Enter a display name for the custom model.';
      render();
      return;
    }
    modelsActionStatus = `Adding ${cleanName}…`;
    render();
    void runTool('app_add_provider', {
      name: cleanName,
      modelId: cleanId,
      vendor: customModelVendor,
      cliDriver: customModelCli,
      quotaPool: customModelPool,
      effort: customModelEffort,
      endpointUrl: customModelEndpoint.trim() || undefined,
    }).then((res) => {
      if (res.ok) {
        modelsActionStatus = `Added ${cleanName}`;
        customModelName = '';
        customModelId = '';
        customModelEndpoint = '';
        addModelPanelOpen = false;
      } else {
        modelsActionStatus = res.error || 'Could not add custom model.';
      }
      render();
    });
  } else if (action === 'remove-provider') {
    const pid = el.dataset.provider;
    modelsActionStatus = 'Removing…';
    render();
    void runTool('app_remove_provider', { provider: pid }).then((res) => {
      modelsActionStatus = res.ok ? 'Model removed' : (res.error || 'Could not remove model.');
      render();
    });
  } else if (action === 'discover-models') {
    modelsActionStatus = 'Scanning local CLI configs…';
    render();
    void runTool('app_discover_models', {}).then((res) => {
      if (res.ok) {
        discoveredModels = res.structured?.discoveredModels || [];
        modelsActionStatus = `Found ${discoveredModels.length} CLI model reference${discoveredModels.length === 1 ? '' : 's'}`;
      } else {
        modelsActionStatus = res.error || 'CLI model scan failed.';
      }
      render();
    });
  } else if (action === 'close-discover') {
    discoveredModels = null;
    render();
  } else if (action === 'refresh') {
    void runTool('app_refresh_usage', { headless: true }).then((res) => {
      if (!res.ok) void runTool('usage_swarm_snapshot');
    });
  } else if (action === 'filter-workers') {
    workerFilter = el.dataset.filter || 'all';
    render();
  } else if (action === 'toggle-overview-all') {
    overviewShowAll = !overviewShowAll;
    render();
  } else if (action === 'protocol') {
    const proto = el.dataset.proto;
    const activeCount = payload?.swarm?.counts?.working || 0;
    if (proto === 'end_now' && activeCount > 0 && !endNowArmed) {
      endNowArmed = true;
      if (endNowArmTimer) clearTimeout(endNowArmTimer);
      endNowArmTimer = setTimeout(() => {
        endNowArmed = false;
        endNowArmTimer = null;
        render();
      }, 5000);
      render();
      return;
    }
    disarmEndNow();
    void runTool('app_set_swarm_protocol', { protocol: proto });
  } else if (action === 'priority') {
    void runTool('app_set_priority', { provider: el.dataset.provider, priority: el.dataset.priority });
  } else if (action === 'prompt-reset-track') {
    const pid = el.dataset.provider;
    const pname = el.dataset.providerName || pid;
    const currentlyUsed = el.dataset.resetUsed === '1';
    if (!currentlyUsed) {
      pendingResetConfirm = { providerId: pid, providerName: pname };
      render();
    } else {
      pendingResetConfirm = null;
      void runTool('app_toggle_reset', { provider: pid, resetUsed: false });
    }
  } else if (action === 'confirm-reset-used') {
    const pid = el.dataset.provider;
    pendingResetConfirm = null;
    void runTool('app_toggle_reset', { provider: pid, resetUsed: true });
  } else if (action === 'cancel-reset-confirm') {
    pendingResetConfirm = null;
    render();
  } else if (action === 'toggle-reset') {
    void runTool('app_toggle_reset', { provider: el.dataset.provider });
  } else if (action === 'clear-fails') {
    void runTool('app_clear_fails');
  } else if (action === 'prune-stale') {
    void runTool('app_prune_stale');
  } else if (action === 'retry-bee') {
    e.stopPropagation();
    const bid = el.dataset.beeId;
    void runTool('app_retry_bee', { beeId: bid }).then(async (res) => {
      if (res.ok && app.getHostCapabilities()?.message) {
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: `Retry failed/stopped worker "${bid}".` }],
        });
      }
    }).catch(console.error);
  } else if (action === 'stop-bee') {
    e.stopPropagation();
    const bid = el.dataset.beeId;
    void runTool('app_stop_bee', { beeId: bid });
  } else if (action === 'inspect-bee') {
    if (el.matches('.hm-board-card')) {
      const nestedControl = e.target.closest('a[href], button, input, textarea, select, label, summary, [role="button"], [role="link"], [contenteditable]:not([contenteditable="false"]), [tabindex]');
      if ((nestedControl && nestedControl !== el) || window.getSelection()?.toString()) return;
    }
    inspectBeeById(el.dataset.beeId, false);
  } else if (action === 'toggle-inspector-stage') {
    const stageIdx = el.dataset.stageIdx;
    if (stageIdx) {
      if (expandedInspectorStages.has(stageIdx)) expandedInspectorStages.delete(stageIdx);
      else expandedInspectorStages.add(stageIdx);
      render();
    }
  } else if (action === 'close-inspect') {
    closeInspector();
  } else if (action === 'refresh-log') {
    if (selectedBeeId) void loadBeeLog(selectedBeeId);
  } else if (action === 'open-log' || action === 'copy-log') {
    void handleLogPath(action);
  }
});

// --- Settings (Phone-App Drag + Windows-Snap 2-Column) and Gen 1 drag-and-drop ---
function clearSettingsDropTarget() {
  settingsDrag?.target?.removeAttribute('data-settings-drop');
  settingsDrag?.snapEl?.removeAttribute('data-snap-active');
}

function endSettingsDrag() {
  clearSettingsDropTarget();
  settingsDrag?.source?.classList.remove('is-settings-dragging');
  document.querySelector('.hm-settings-stage')?.classList.remove('is-settings-grid-dragging');
  settingsDrag = null;
}

document.addEventListener('dragstart', (e) => {
  const grip = e.target.closest?.('.hm-settings-grip');
  if (grip) {
    if (busy) { e.preventDefault(); return; }
    const source = grip.closest('[data-settings-section]');
    settingsDrag = { source, target: null, snapEl: null };
    source.classList.add('is-settings-dragging');
    document.querySelector('.hm-settings-stage')?.classList.add('is-settings-grid-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', source.dataset.settingsSection);
    return;
  }
  const card = e.target.closest?.('[data-g1-drag-pid]');
  if (!card) return;
  g1DragPid = card.dataset.g1DragPid;
  card.classList.add('dragging');
  try {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', g1DragPid);
  } catch { /* ignore */ }
});

document.addEventListener('dragover', (e) => {
  if (settingsDrag) {
    const snapEl = e.target.closest?.('[data-snap-zone]');
    if (snapEl) {
      if (settingsDrag.snapEl !== snapEl || settingsDrag.target) {
        clearSettingsDropTarget();
        settingsDrag.target = null;
        settingsDrag.snapEl = snapEl;
      }
      snapEl.dataset.snapActive = 'true';
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      return;
    }
    const target = e.target.closest?.('[data-settings-section]');
    if (settingsDrag.target !== target || settingsDrag.snapEl) {
      clearSettingsDropTarget();
      settingsDrag.snapEl = null;
      settingsDrag.target = target;
    }
    if (!target || target === settingsDrag.source) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = target.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (relX < 0.24) {
      target.dataset.settingsDrop = 'left';
    } else if (relX > 0.76) {
      target.dataset.settingsDrop = 'right';
    } else {
      target.dataset.settingsDrop = relY < 0.5 ? 'before' : 'after';
    }
    return;
  }
  if (!g1DragPid) return;
  const card = e.target.closest?.('[data-g1-drag-pid]');
  if (!card || card.dataset.g1DragPid === g1DragPid) return;
  e.preventDefault();
  card.classList.add('drag-over');
});

document.addEventListener('dragleave', (e) => {
  const card = e.target.closest?.('[data-g1-drag-pid]');
  if (card) card.classList.remove('drag-over');
});

document.addEventListener('dragend', () => {
  endSettingsDrag();
  g1DragPid = null;
  document.querySelectorAll('.dragging, .drag-over').forEach((n) => n.classList.remove('dragging', 'drag-over'));
});

document.addEventListener('drop', (e) => {
  if (settingsDrag) {
    const { source, target, snapEl } = settingsDrag;
    const snapZone = snapEl?.dataset.snapZone;
    const side = target?.dataset.settingsDrop;
    endSettingsDrag();
    const id = source?.dataset.settingsSection;
    if (!id) return;

    if (snapZone && snapEl?.contains(e.target)) {
      e.preventDefault();
      const widths = normalizeSettingsCardWidths(uiPrefs.settingsCardWidths);
      const order = [...uiPrefs.settingsSectionOrder];
      if (snapZone === 'full') {
        widths[id] = 'full';
        void saveSettingsLayout({ order, widths, focusId: id });
      } else {
        widths[id] = 'half';
        const without = order.filter((s) => s !== id);
        const firstHalfIdx = without.findIndex((s) => widths[s] === 'half');
        const insertAt = snapZone === 'left'
          ? (firstHalfIdx >= 0 ? firstHalfIdx : without.length)
          : (firstHalfIdx >= 0 ? Math.min(without.length, firstHalfIdx + 1) : without.length);
        without.splice(insertAt, 0, id);
        void saveSettingsLayout({ order: without, widths, focusId: id });
      }
      return;
    }

    if (!side || !target?.contains(e.target)) return;
    e.preventDefault();
    const order = uiPrefs.settingsSectionOrder.filter((section) => section !== id);
    const targetId = target.dataset.settingsSection;
    const targetIndex = order.indexOf(targetId);
    const widths = normalizeSettingsCardWidths(uiPrefs.settingsCardWidths);
    if (side === 'left') {
      widths[id] = 'half';
      order.splice(Math.max(0, targetIndex), 0, id);
    } else if (side === 'right') {
      widths[id] = 'half';
      order.splice(targetIndex + 1, 0, id);
    } else {
      order.splice(targetIndex + (side === 'after' ? 1 : 0), 0, id);
    }
    void saveSettingsLayout({ order, widths, focusId: id });
    return;
  }
  if (!g1DragPid) return;
  const target = e.target.closest?.('[data-g1-drag-pid]');
  if (!target) return;
  e.preventDefault();
  const fromId = g1DragPid;
  const toId = target.dataset.g1DragPid;
  g1DragPid = null;
  document.querySelectorAll('.dragging, .drag-over').forEach((n) => n.classList.remove('dragging', 'drag-over'));
  if (!fromId || !toId || fromId === toId) return;
  const nodes = [...document.querySelectorAll('[data-g1-drag-pid]')];
  const ids = nodes.map((n) => n.dataset.g1DragPid).filter(Boolean);
  const uniqueIds = [...new Set(ids)];
  const fi = uniqueIds.indexOf(fromId);
  const ti = uniqueIds.indexOf(toId);
  if (fi < 0 || ti < 0) return;
  uniqueIds.splice(fi, 1);
  uniqueIds.splice(ti, 0, fromId);
  void runTool('app_set_order', { order: uniqueIds });
});

// --- MCP App Host Handshake ---
app.ontoolresult = (result) => {
  if (result?.structuredContent?.usage && result?.structuredContent?.swarm) {
    if (scrimDiorama?.isArcadePlaying?.()) {
      deferredPollPayload = result.structuredContent;
      payload = result.structuredContent;
      return;
    }
    payload = result.structuredContent;
    deferredPollPayload = null;
    lastPollContentSig = JSON.stringify(payload);
    syncFromPayload(result.structuredContent);
    render();
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) hostTheme = ctx.theme;
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  applyEffectiveTheme();
};

await app.connect();
const hostCtx = app.getHostContext();
if (hostCtx?.theme) hostTheme = hostCtx.theme;
if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);
applyEffectiveTheme();

if (!payload) {
  await pollSnapshot();
}

setInterval(pollSnapshot, 3000);
