// Hivemind v1.0 panel (MCP App).
// Default view = the live AI-usage + CLI Swarm screen; 16 independent uiPrefs controls transform it
// (sidebar nav, light theme, KPI wave header, worker table, slide-over inspector, Models & Quota page, ...).
// Standalone preview: when window.__HIVEMIND_MOCK_DATA__ is set, no host connection is made and every
// server tool is answered locally from the mock payload (headless visual tests render every view).
import { App, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import {
  PROTO_TAG, workButton, waveBanner, nextPrioPingPong, startWorkMessage, planFilePath,
  normalizeUiPrefs, normalizeRolesConfig, uiPrefAttrs, deepMerge, prioLabel, protoLabel, protoTag,
  modelLabel, parseModelId, boardStatus, boardFilter, BOARD_TABS, waveKpis, waveProgress, PROTOCOLS,
} from "./hive_logic.js";
import { initSnow } from "./snow.js";
import { renderSettings, fmtRange, manualPathHTML, trustCommandsHTML } from "./settings_view.js";
import { renderInspector, renderDrawer, esc } from "./inspector_view.js";

/* =====================================================================
   Host bridge (real MCP App host, or local mock for standalone preview)
   ===================================================================== */
const MOCK_SRC = typeof window !== "undefined" ? window.__HIVEMIND_MOCK_DATA__ : null;
const MOCK = MOCK_SRC ? (typeof structuredClone === "function" ? structuredClone(MOCK_SRC) : JSON.parse(JSON.stringify(MOCK_SRC))) : null;

let app = null;
if (!MOCK) {
  try {
    app = new App({ name: "Hivemind", version: "1.0.0" }, {});
  } catch (e) {
    console.warn("Hivemind: App bridge unavailable", e);
  }
}

const host = {
  canCall: () => !!MOCK || !!app?.getHostCapabilities?.()?.serverTools,
  canMessage: () => !!MOCK || !!app?.getHostCapabilities?.()?.message,
  async call(name, args = {}) {
    if (MOCK) return mockCall(name, args);
    return app.callServerTool({ name, arguments: args });
  },
  async send(text) {
    if (MOCK) return { ok: true };
    return app.sendMessage({ role: "user", content: [{ type: "text", text }] });
  },
};

function mockFull() {
  return { structuredContent: { ...MOCK, swarm: MOCK.swarm } };
}
function mockSwarm() {
  return { structuredContent: { ok: true, ...(MOCK.swarm || {}) } };
}
async function mockCall(name, a) {
  const pj = () => MOCK.projects || (MOCK.projects = { recent: [] });
  switch (name) {
    case "app_set_ui_prefs":
      MOCK.uiPrefs = deepMerge(MOCK.uiPrefs || {}, a.patch || {});
      return { structuredContent: { ok: true, uiPrefs: MOCK.uiPrefs } };
    case "app_set_roles_config":
      MOCK.rolesConfig = deepMerge(MOCK.rolesConfig || {}, a.patch || {});
      return { structuredContent: { ok: true, rolesConfig: MOCK.rolesConfig } };
    case "app_set_priority": {
      const p = (MOCK.providers || []).find((x) => x.id === a.provider);
      if (p) p.prio = String(a.priority || "normal").toLowerCase();
      return mockFull();
    }
    case "app_set_order": {
      const byId = new Map((MOCK.providers || []).map((p) => [p.id, p]));
      MOCK.providers = a.order.map((id) => byId.get(id)).filter(Boolean);
      MOCK.order = a.order;
      return mockFull();
    }
    case "app_set_swarm_protocol":
      if (MOCK.swarm) {
        MOCK.swarm.protocol = a.mode;
        if (a.mode === "full_tilt" || a.mode === "normal") MOCK.swarm.lastRunProtocol = a.mode;
      }
      return mockSwarm();
    case "app_clear_failed_workers":
      for (const w of MOCK.swarm?.workers || []) if (w.status === "failed") w.dismissed = true;
      return mockSwarm();
    case "usage_swarm_snapshot":
      return { structuredContent: { ok: true, ...(MOCK.swarm || {}), projects: MOCK.projects } };
    case "app_select_project": {
      const p = pj();
      const hit = (p.recent || []).find((r) => r.path === a.path);
      if (hit) { p.activePath = hit.path; p.active = { ...(p.active || {}), ...hit, benchmarks: hit.benchmarks || [] }; }
      return { structuredContent: { ok: true, projects: p, swarm: MOCK.swarm } };
    }
    case "app_pick_project_folder": {
      if (a.path) {
        const p = pj();
        const name = String(a.path).split(/[\\/]/).filter(Boolean).pop() || a.path;
        const hit = (p.recent || []).find((r) => r.path === a.path) || { path: a.path, name, benchmarks: [] };
        if (!(p.recent || []).includes(hit)) p.recent = [hit, ...(p.recent || [])];
        p.activePath = hit.path; p.active = { ...hit };
        return { structuredContent: { ok: true, cancelled: false, projects: p, swarm: MOCK.swarm } };
      }
      return { structuredContent: { ok: true, cancelled: true, projects: pj() } };
    }
    case "app_trust_project_commands":
      if (pj().active) pj().active.trustedCommands = !!a.trusted;
      return { structuredContent: { ok: true, projects: pj() } };
    case "app_save_benchmarks":
      if (pj().active) { pj().active.benchmarks = a.benchmarks; if (a.planFile) pj().active.planFile = a.planFile; }
      return { structuredContent: { ok: true, projects: pj() } };
    case "app_get_attempt_trail":
      return { structuredContent: { ok: true, workerId: a.workerId, stages: [], attempts: [], ...(MOCK.attemptTrails?.[a.workerId] || {}) } };
    case "app_iterate_worker":
      return { structuredContent: { ok: true, message: `Iteration queued for ${a.workerId} (preview)` } };
    case "app_open_google_login":
      return { structuredContent: { ok: true, message: "Preview mode: Google Login opens from the live host." } };
    default:
      return mockFull();
  }
}

/* =====================================================================
   State
   ===================================================================== */
const SW_POLL_MS = 3000;
const USAGE_POLL_MS = 10_000;
const FIVE_H_MS = 5 * 3.6e6;
const WEEK_MS = 7 * 24 * 3.6e6;
const ROLE_LABEL = { worker: "Workers", head: "Head", review: "Review" };
const TRUST_KEY = "hivemind_trust_prompt_dismissed_v1";

const st = {
  snap: null,
  sw: null,
  projects: null,
  platform: null,
  prefs: normalizeUiPrefs(),
  roles: normalizeRolesConfig(),
  view: "overview",          // overview | quota | settings
  settingsTab: "ui",
  projMenu: false,
  hovered: null,
  busy: false,
  err: "",
  info: "",
  cliProbe: null,
  cliProbeAt: 0,
  pingBusy: false,
  hiveEnabled: false,
  hiveBusy: false,
  swErr: "",
  swSkewMs: 0,
  swLastOk: 0,
  swBusy: false,
  swProtoBusy: false,
  startBusy: false,
  manualPath: null,          // { message, value } when the OS folder picker is unavailable
  hostTheme: "",             // host color-scheme, applied only when theme === "ide"
  swOpen: true,
  swDoneOpen: false,
  openCards: new Set(),
  drawerId: null,
  trails: new Map(),
  trailLoading: new Set(),
  trailStamp: new Map(),
  inspUi: new Map(),
  boardTab: "all",
  boardQuery: "",
  benchDraft: null,
  setBusy: false,
  setFlash: null,
  trustDismissed: loadJSON(TRUST_KEY, {}),
};
const prioDir = {};

function loadJSON(key, dflt) {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? dflt; } catch { return dflt; }
}
function saveJSON(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
}

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sign = (d) => `${d > 0 ? "+" : ""}${Number(d || 0).toFixed(1)}%`;
const L = () => st.prefs.labels;
const activeProject = () => st.projects?.active || st.sw?.project || null;
const inspUi = (id) => {
  if (!st.inspUi.has(id)) st.inspUi.set(id, { trailOpen: false, openAttempts: new Set(), note: "", iterBusy: false, iterMsg: "", iterErr: false });
  return st.inspUi.get(id);
};

/* =====================================================================
   Formatting helpers (ported from the live panel)
   ===================================================================== */
function fmtIn(ms, nowMs) {
  if (!ms || ms <= nowMs) return "reset";
  const mins = Math.round((ms - nowMs) / 60_000);
  const totalH = Math.floor(mins / 60), m = mins % 60;
  if (totalH >= 24) {
    const d = Math.floor(totalH / 24), h = totalH % 24;
    return h > 0 ? `${d}d ${h}h` : `${d}d`;
  }
  return totalH > 0 ? `${totalH}h ${m}m` : `${m}m`;
}

function fmtAge(updatedAt, nowMs) {
  if (!updatedAt || !Number.isFinite(updatedAt)) return "";
  const diff = Math.max(0, nowMs - updatedAt);
  if (diff < 60_000) return "<1m ago";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
}

function parseResetMs(text) {
  if (!text || typeof text !== "string") return null;
  const d = /(\d+)\s*d(?:ay)?s?/i.exec(text);
  const h = /(\d+)\s*h(?:our|r)?s?/i.exec(text);
  const m = /(\d+)\s*m(?:in(?:ute)?)?s?/i.exec(text);
  if (!d && !h && !m) return null;
  return ((Number(d?.[1] || 0) * 24 + Number(h?.[1] || 0)) * 60 + Number(m?.[1] || 0)) * 60_000;
}

function ensureWeeklyPace(s) {
  const nowMs = s.nowMs || Date.now();
  for (const p of s.providers) {
    if (p.weeklyPacePct == null) {
      let remMs = null;
      if (p.resetsAt && p.resetsAt > nowMs) remMs = p.resetsAt - nowMs;
      else if (p.resetText) {
        const parsed = parseResetMs(p.resetText);
        if (parsed != null && parsed <= WEEK_MS) {
          const elapsed = p.updatedAt ? Math.max(0, nowMs - p.updatedAt) : 0;
          remMs = Math.max(0, parsed - elapsed);
        }
      }
      if (remMs != null && remMs > 0 && remMs <= WEEK_MS) p.weeklyPacePct = +clamp((1 - remMs / WEEK_MS) * 100, 0, 100).toFixed(2);
    }
    const effPace = p.weeklyPacePct ?? s.pacePct;
    if (p.pct != null && effPace != null) p.delta = +(p.pct - effPace).toFixed(2);
  }
}

function ensureFiveHPace(s) {
  const nowMs = s.nowMs || Date.now();
  for (const p of s.providers) {
    if (p.fiveHPacePct == null) {
      let remMs = null;
      if (p.fiveHResetsAt && p.fiveHResetsAt > nowMs) remMs = p.fiveHResetsAt - nowMs;
      else if (p.fiveHResetText) {
        const parsed = parseResetMs(p.fiveHResetText);
        if (parsed != null && parsed <= FIVE_H_MS) {
          const elapsed = p.updatedAt ? Math.max(0, nowMs - p.updatedAt) : 0;
          remMs = Math.max(0, parsed - elapsed);
        }
      }
      if (remMs != null && remMs > 0 && remMs <= FIVE_H_MS) p.fiveHPacePct = +clamp((1 - remMs / FIVE_H_MS) * 100, 0, 100).toFixed(2);
    }
    if (p.fiveHDelta == null && p.fiveH != null && p.fiveHPacePct != null) p.fiveHDelta = +(p.fiveH - p.fiveHPacePct).toFixed(2);
  }
}

const PRIO_VALUES = new Set(["burn", "normal", "save"]);
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

/** Accepts the v1 contract payload (pace{}, routing{}) and the legacy one (pacePct, routes). */
function normalizeSnap(sc) {
  const s = { ...sc };
  s.providers = (sc.providers || []).map((p) => {
    const prio = String(p.prio || p.priority || "normal").toLowerCase();
    return {
      ...p,
      // both values are interpolated into class/style attributes — never trust them raw
      prio: PRIO_VALUES.has(prio) ? prio : "normal",
      color: typeof p.color === "string" && COLOR_RE.test(p.color) ? p.color : "#9aa0a6",
    };
  });
  if (Array.isArray(sc.order) && sc.order.length) {
    const rank = new Map(sc.order.map((id, i) => [id, i]));
    s.providers.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
  }
  s.pacePct = Number(sc.pacePct ?? sc.pace?.pct ?? 0);
  s.hoursElapsed = Number(sc.hoursElapsed ?? sc.pace?.elapsedHours ?? (s.pacePct / 100) * 168);
  s.ratePerHour = Number(sc.pace?.ratePerHour ?? 100 / 168);
  s.routes = sc.routing || sc.routes || {};
  s.nowMs = sc.nowMs || Date.now();
  ensureWeeklyPace(s);
  ensureFiveHPace(s);
  return s;
}

const rateTxt = (s) => `${(s?.ratePerHour ?? 100 / 168).toFixed(3)} %/h`;

function routeLine(s) {
  if (!s) return "";
  if (s.routes?.summary) return s.routes.summary;
  const name = (id) => s.providers.find((p) => p.id === id)?.short || id;
  return ["worker", "head", "review"]
    .filter((r) => Array.isArray(s.routes?.[r]))
    .map((r) => `${ROLE_LABEL[r]}: ${s.routes[r].slice(0, r === "worker" ? 3 : 1).map(name).join(" > ")}`)
    .join(" · ");
}

function prioTip(p) {
  const r = rateTxt(st.snap);
  return { burn: "BURN: run freely up to reset", normal: `NORMAL: follow ${r} pace`, save: "SAVE: spare unless needed" }[p] || "";
}

function tipEdgeClass(pct) {
  if (pct < 16) return " edge-l";
  if (pct > 84) return " edge-r";
  return "";
}

function paceTipText(p, nowMs) {
  const left = p.fiveHResetsAt ? ` · ${fmtIn(p.fiveHResetsAt, nowMs)} left` : "";
  return `${p.short} · ${p.fiveHPacePct.toFixed(0)}%${left}`;
}

function wkPaceTipText(p, fallbackPace, nowMs) {
  const pct = p.weeklyPacePct ?? fallbackPace;
  const left = p.resetsAt
    ? ` · ${fmtIn(p.resetsAt, nowMs)} left`
    : p.resetText ? ` · ${p.resetText.replace(/^fully refresh in\s+/i, "")}` : "";
  return `${p.short} · ${pct.toFixed(0)}%${left}`;
}

const notInstalled = (p) => p.installed === false;

/* =====================================================================
   Usage renderers
   ===================================================================== */
function prioBtn(p) {
  return `<button type="button" class="prio ${p.prio}" data-act="prio" data-pid="${esc(p.id)}" title="${esc(prioTip(p.prio))} (click to change)" ${st.busy ? "disabled" : ""}>${esc(prioLabel(p.prio, L()))}</button>`;
}

function summaries(s) {
  const liveWk = s.providers.filter((p) => p.pct != null);
  const liveFh = s.providers.filter((p) => p.fiveH != null);
  return {
    liveWk, liveFh,
    wk: liveWk.length ? liveWk.map((p) => `${p.short} ${p.pct.toFixed(0)}%`).join(" · ") : "no live readings yet",
    fh: liveFh.length
      ? liveFh.map((p) => `${p.short} ${p.fiveH.toFixed(0)}%${p.fiveHResetsAt ? ` (${fmtIn(p.fiveHResetsAt, s.nowMs)})` : ""}`).join(" · ")
      : "no live 5h readings",
  };
}

function minimalHTML(s) {
  const sm = summaries(s);
  const pace = clamp(s.pacePct, 0, 100);
  const hasPerModelWk = s.providers.some((p) => p.weeklyPacePct != null);
  const wkNeedles = s.providers.filter((p) => p.weeklyPacePct != null).map((p) => {
    const pct = clamp(p.weeklyPacePct, 0.8, 99.2);
    const txt = wkPaceTipText(p, s.pacePct, s.nowMs);
    return `<div class="fh-pace" data-pace="${esc(p.id)}" style="left:${pct}%;--pc:${p.color}" title="${esc(txt)}"><span class="pace-tip mono${tipEdgeClass(pct)}">${esc(txt)}</span></div>`;
  }).join("");
  const fhNeedles = s.providers.filter((p) => p.fiveHPacePct != null).map((p) => {
    const pct = clamp(p.fiveHPacePct, 0.8, 99.2);
    const txt = paceTipText(p, s.nowMs);
    return `<div class="fh-pace" data-pace="${esc(p.id)}" style="left:${pct}%;--pc:${p.color}" title="${esc(txt)}"><span class="pace-tip mono${tipEdgeClass(pct)}">${esc(txt)}</span></div>`;
  }).join("");
  const marker = (p, v) => `<div class="marker" data-marker="${esc(p.id)}" style="left:${clamp(v, 1.5, 98.5)}%;background:${p.color};${p.prio === "save" ? "filter:saturate(.5)" : ""}"></div>`;
  const grid7 = [1, 2, 3, 4, 5, 6].map((i) => `<div class="grid" style="left:${((i / 7) * 100).toFixed(4)}%"></div>`).join("");
  const grid5 = [1, 2, 3, 4].map((i) => `<div class="grid" style="left:${i * 20}%"></div>`).join("");
  const pills = s.providers.map((p, idx) => {
    const stat = notInstalled(p)
      ? `<span class="ni-badge">Not installed</span>`
      : p.pct != null
        ? `<span class="mono" style="font-weight:600">${p.pct.toFixed(0)}%</span><span class="mono ${p.delta > 0 ? "over" : "under"}" style="font-size:11px">${sign(p.delta)}</span>`
        : `<span class="mono muted" style="font-size:11px">wait</span>`;
    const ageHint = p.updatedAt ? ` · synced ${p.age || fmtAge(p.updatedAt, s.nowMs)}` : "";
    return `<div class="pill${notInstalled(p) ? " ni" : ""}" data-pill="${esc(p.id)}" draggable="true" title="Drag left/right to set priority order (#${idx + 1})${esc(ageHint)}">
      <span class="rank">${idx + 1}</span><span class="dot" style="background:${p.color}"></span><span class="muted">${esc(p.short)}</span>${stat}${prioBtn(p)}
    </div>`;
  }).join("");
  return `<div id="minimal">
    <div class="bar-group">
      <div class="row"><span class="lbl">Live Weekly (vs pace)</span><span class="mono muted" style="font-size:11px">${esc(sm.wk)}</span></div>
      <div id="track-wk" class="track" data-act="expand" title="Click to expand">
        <div class="zone${hasPerModelWk ? " hidden" : ""}" style="width:${pace}%"></div>${grid7}
        <div id="trail-wk" class="trail"></div>
        <div class="needle${hasPerModelWk ? " hidden" : ""}" style="left:${clamp(pace, 1, 99)}%"></div>
        ${wkNeedles}${sm.liveWk.map((p) => marker(p, p.pct)).join("")}
      </div>
    </div>
    <div class="bar-group">
      <div class="row"><span class="lbl">Live 5-Hour Limit (vs pace)</span><span class="mono muted" style="font-size:11px">${esc(sm.fh)}</span></div>
      <div id="track-fh" class="track slim" data-act="expand" title="Click to expand">
        ${grid5}<div id="trail-fh" class="trail"></div>${fhNeedles}${sm.liveFh.map((p) => marker(p, p.fiveH)).join("")}
      </div>
    </div>
    <div class="sec-head row"><span class="lbl">Priority Switches</span><span class="muted" style="font-size:11px">Drag left → right for priority</span></div>
    <div class="pills">${pills}</div>
  </div>`;
}

function stackedCharts(s, { headCls = "" } = {}) {
  const sm = summaries(s);
  const pace = clamp(s.pacePct, 0, 100);
  const hasPerModelWk = s.providers.some((p) => p.weeklyPacePct != null);
  const gridLines = (n) => Array.from({ length: n - 1 }, (_, i) => `<div class="grid" style="left:calc(8px + (100% - 16px) * ${i + 1} / ${n})"></div>`).join("");
  const stripe = (p, val, paceVal, paceTxt, tip) => {
    const mark = paceVal != null
      ? `<div class="stripe-pace" data-pace="${esc(p.id)}" style="left:${clamp(paceVal, 0.8, 99.2)}%;--pc:${p.color}" title="${esc(paceTxt)}"><span class="pace-tip mono${tipEdgeClass(clamp(paceVal, 0.8, 99.2))}">${esc(paceTxt)}</span></div>`
      : "";
    return `<div class="stripe" title="${esc(tip)}"><div class="sclip"><div class="sfill" style="width:${clamp(val, 0.8, 100)}%;background:${p.color};opacity:${p.prio === "save" ? 0.45 : 1}"></div></div>${mark}</div>`;
  };
  const wk = sm.liveWk.length
    ? sm.liveWk.map((p) => {
        const eff = p.weeklyPacePct ?? pace;
        const tip = `${p.name} 7d: ${p.pct.toFixed(1)}%${p.delta != null ? ` (${sign(p.delta)} vs ${eff.toFixed(0)}% pace)` : ""}${p.updatedAt ? ` (${p.age || fmtAge(p.updatedAt, s.nowMs)})` : ""}`;
        return stripe(p, p.pct, hasPerModelWk ? eff : null, wkPaceTipText(p, pace, s.nowMs), tip);
      }).join("")
    : `<div class="muted" style="font-size:11px;padding:2px 0">No live weekly readings yet</div>`;
  const fh = sm.liveFh.length
    ? sm.liveFh.map((p) => {
        const tip = `${p.name} 5h: ${p.fiveH.toFixed(0)}%${p.fiveHDelta != null ? ` (${sign(p.fiveHDelta)} vs 5h pace)` : ""}${p.updatedAt ? ` (${p.age || fmtAge(p.updatedAt, s.nowMs)})` : ""}`;
        return stripe(p, p.fiveH, p.fiveHPacePct, p.fiveHPacePct != null ? paceTipText(p, s.nowMs) : "", tip);
      }).join("")
    : `<div class="muted" style="font-size:11px;padding:2px 0">No live 5-hour readings yet</div>`;
  const vline = hasPerModelWk ? "" : `<div class="vline" style="left:calc(8px + (100% - 16px) * ${pace / 100})"><span class="tag mono" style="transform:${pace < 12 ? "translateX(0)" : pace > 88 ? "translateX(-100%)" : "translateX(-50%)"}">PACE ${s.pacePct.toFixed(2)}%</span></div>`;
  return `<div class="bar-group">
      <div class="row"><span class="lbl ${headCls}">Live Weekly</span><span class="mono muted" style="font-size:11px">${esc(sm.wk)}</span></div>
      <div class="stack${hasPerModelWk ? " no-top" : ""}">${gridLines(7)}${vline}${wk}</div>
      <div class="axis days mono muted"><span>Day 1</span><span>Day 2</span><span>Day 3</span><span>Day 4</span><span>Day 5</span><span>Day 6</span><span>Day 7</span></div>
    </div>
    <div class="bar-group">
      <div class="row"><span class="lbl ${headCls}">Live 5-Hour Limit</span><span class="mono muted" style="font-size:11px">${esc(sm.fh)}</span></div>
      <div class="stack no-top">${gridLines(5)}${fh}</div>
      <div class="axis hours mono muted"><span>1h</span><span>2h</span><span>3h</span><span>4h</span><span>5h</span></div>
    </div>`;
}

function modelCard(p, idx, s) {
  const pace = clamp(s.pacePct, 0, 100);
  const ni = notInstalled(p);
  const hasWk = p.pct != null;
  const hasFh = p.fiveH != null;
  const opacity = p.prio === "save" ? 0.5 : 1;
  const ageTxt = (hasWk || hasFh) && p.updatedAt ? p.age || fmtAge(p.updatedAt, s.nowMs) : "";
  const rightTxt = ni ? "" : hasWk ? `${p.pct.toFixed(0)}%` : p.liveSource === "browser" ? "sign in" : "wait";
  const wkPacePct = p.weeklyPacePct ?? pace;
  const wkResetStr = p.resetsAt ? ` · resets ${fmtIn(p.resetsAt, s.nowMs)}` : p.resetText ? ` · ${p.resetText}` : "";
  const reserve = Number(st.roles.swarmRoles?.claudeQueenReservePct ?? 85);
  const fill = (v) => `<div class="cbar-fill" style="width:${clamp(v, 1, 100)}%;background:${p.color};opacity:${opacity}"></div>`;
  const fhPaceTick = p.fiveHPacePct != null ? `<div class="cbar-tick" style="left:${clamp(p.fiveHPacePct, 1, 99)}%" title="5h pace: ${p.fiveHPacePct.toFixed(1)}%"></div>` : "";
  const fhCapTick = p.id === "claude" ? `<div class="cbar-tick" style="left:${reserve}%;background:#f59e0b;opacity:.85" title="${reserve}% Queen reserve cap"></div>` : "";
  const meta = ni
    ? `<span class="muted" style="font-size:10.5px">${esc(p.detectedPath ? "CLI not on PATH" : "CLI not detected")}</span>`
    : hasWk
      ? `<span class="mono ${p.delta > 0 ? "over" : "under"}" style="font-size:10.5px">${sign(p.delta)}${ageTxt ? ` · ${esc(ageTxt)}` : ""}</span>`
      : `<span class="muted" style="font-size:10.5px">${p.liveSource === "browser" ? "click Google Login" : "next CLI run"}</span>`;
  return `<div class="mcard sf${ni ? " ni" : ""}" data-pill="${esc(p.id)}" draggable="true" title="${ni ? "Not installed — " : ""}Drag left/right to set priority order (#${idx + 1})">
    <div class="row nw">
      <span class="row nw" style="gap:5px;min-width:0"><span class="rank">#${idx + 1}</span><span class="dot" style="background:${p.color}"></span><span class="name">${esc(p.name)}</span></span>
      ${ni ? `<span class="ni-badge">Not installed</span>` : `<span class="mono ${hasWk ? "" : "muted"}" style="font-weight:${hasWk ? 700 : 400};font-size:${hasWk ? 12 : 10.5}px">${rightTxt}</span>`}
    </div>
    <div class="sub muted">${esc(p.sub || "")}${p.freeReset ? " · reset left" : ""}</div>
    <div class="bars">
      <div class="cbar" title="${esc(hasWk ? `Weekly: ${p.pct.toFixed(1)}% used (${sign(p.delta)} vs ${wkPacePct.toFixed(0)}% pace)${wkResetStr}` : "Weekly: awaiting reading")}">
        <span class="cbar-lbl">7d</span>
        <div class="cbar-track">${hasWk ? fill(p.pct) : ""}<div class="cbar-tick" style="left:${clamp(wkPacePct, 1, 99)}%" title="7d pace: ${wkPacePct.toFixed(1)}%"></div></div>
        <span class="cbar-val ${hasWk ? "" : "muted"}">${hasWk ? `${p.pct.toFixed(0)}%` : "—"}</span>
      </div>
      <div class="cbar" title="${esc(hasFh ? `5-hour: ${p.fiveH.toFixed(0)}% used${p.fiveHDelta != null ? ` (${sign(p.fiveHDelta)} vs pace)` : ""}${p.fiveHResetsAt ? ` · resets ${fmtIn(p.fiveHResetsAt, s.nowMs)}` : p.fiveHResetText ? ` · ${p.fiveHResetText}` : ""}` : "5-hour: awaiting reading")}">
        <span class="cbar-lbl">5h</span>
        <div class="cbar-track">${hasFh ? fill(p.fiveH) : ""}${fhPaceTick}${fhCapTick}</div>
        <span class="cbar-val ${hasFh ? "" : "muted"}">${hasFh ? `${p.fiveH.toFixed(0)}%` : "—"}</span>
      </div>
    </div>
    <div class="row nw">${meta}${prioBtn(p)}</div>
  </div>`;
}

function cardsHTML(s) {
  return `<div class="cards">${s.providers.map((p, i) => modelCard(p, i, s)).join("")}</div>`;
}

function railHTML(s) {
  const items = s.providers.map((p, idx) => {
    const ni = notInstalled(p);
    const bar = (lbl, v) => `<div class="cbar"><span class="cbar-lbl">${lbl}</span><div class="cbar-track">${v != null ? `<div class="cbar-fill" style="width:${clamp(v, 1, 100)}%;background:${p.color}"></div>` : ""}</div><span class="cbar-val ${v != null ? "" : "muted"}">${v != null ? `${v.toFixed(0)}%` : "—"}</span></div>`;
    return `<div class="rail-item sf${ni ? " ni" : ""}" data-pill="${esc(p.id)}" draggable="true" title="Drag to reorder (#${idx + 1})">
      <span class="row nw" style="gap:5px"><span class="rank">${idx + 1}</span><span class="dot" style="background:${p.color}"></span><b style="font-size:12px">${esc(p.short)}</b></span>
      <div class="rb">${ni ? `<span class="ni-badge" style="align-self:flex-start">Not installed</span>` : `${bar("7d", p.pct)}${bar("5h", p.fiveH)}`}</div>
      ${prioBtn(p)}
    </div>`;
  }).join("");
  return `<div class="exp"><div class="sec-head row" style="margin-top:0"><span class="lbl">Model Rail · 7d / 5h</span><span class="muted" style="font-size:11px">Drag left → right for priority</span></div><div class="rail">${items}</div></div>`;
}

function stackedHTML(s) {
  const hasPerModelWk = s.providers.some((p) => p.weeklyPacePct != null);
  const elapsed = hasPerModelWk
    ? `Per-model 7-day pace (each bar tracks its own reset · ${rateTxt(s)})`
    : `Week ${s.hoursElapsed.toFixed(1)} h / 168 h · target ${s.pacePct.toFixed(2)}% (${rateTxt(s)})`;
  return `<div id="expanded" class="exp">
    <div class="row muted mono" style="font-size:12px"><span>${esc(elapsed)}</span></div>
    ${stackedCharts(s)}
    <div class="sec-head row"><span class="lbl">Model Controls &amp; Live Reads</span><span class="muted" style="font-size:11px">Drag left → right for priority</span></div>
    ${cardsHTML(s)}
  </div>`;
}

function usageHTML() {
  const layout = st.prefs.usageLayout;
  if (layout === "page") return "";
  const s = st.snap;
  if (!s) return `<div class="exp muted" style="font-size:12px">Loading live usage…</div>`;
  if (layout === "minimal") return minimalHTML(s);
  if (layout === "rail") return railHTML(s);
  return stackedHTML(s);
}

function quotaHTML() {
  const s = st.snap;
  const single = st.prefs.navStyle === "single";
  const head = `<div class="main-head${single ? " view-head" : ""}">
    <div style="min-width:0">
      <div class="row" style="justify-content:flex-start;gap:8px">
        ${single ? `<button type="button" class="chip" data-act="nav" data-view="overview">← Overview</button>` : ""}
        <span style="font-size:18px;font-weight:800">Models &amp; Quota Routing</span>
      </div>
      <div class="muted" style="font-size:12px">Per-model 7-day pace (each bar tracks its own reset · ${esc(rateTxt(s))}) · Drag cards left → right for priority</div>
    </div>
    <div class="h-btns">${googleBtn("btn")}${pingBtn("btn")}${refreshBtn("btn")}</div>
  </div>`;
  if (!s) return `${head}<div class="muted" style="margin-top:12px">Loading live usage…</div>`;
  const plat = st.platform || {};
  const clis = ["claude", "codex", "browser"].filter((k) => plat[k]);
  const allOk = clis.length && clis.every((k) => plat[k].installed);
  const probe = clis.length
    ? `<span class="tpill ${allOk ? "ok" : "warn"}" title="${esc(clis.map((k) => `${k}: ${plat[k].installed ? plat[k].path || "found" : "not found"}`).join(" · "))}">Cross-Platform CLI Probe ${allOk ? "✓" : "· partial"}</span>`
    : "";
  return `${head}
    <div class="pcard sf" style="margin-top:12px;display:flex;flex-direction:column;gap:4px">${stackedCharts(s)}</div>
    <div style="margin-top:12px">${cardsHTML(s)}</div>
    <div class="pcard sf" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="min-width:0"><div style="font-weight:700;font-size:13px">Live Worker Route Order</div>
        <div class="mono muted" style="font-size:12px;margin-top:2px;overflow-wrap:anywhere">${esc(routeLine(s))}</div></div>
      ${probe}
    </div>`;
}

/* =====================================================================
   Top bar / sidebar
   ===================================================================== */
function pingState() {
  const cp = st.cliProbe || {};
  const nextAt = Number(cp.nextAllowedAt) || (cp.cooldownLeftSec ? st.cliProbeAt + cp.cooldownLeftSec * 1000 : 0);
  const remMs = Math.max(0, nextAt - Date.now());
  if (st.pingBusy || cp.inFlight || cp.running) return { disabled: true, label: "⚡ Pinging…", title: "Running minimal Claude & Codex usage check…" };
  if (remMs > 0) {
    const secs = Math.ceil(remMs / 1000);
    const m = Math.floor(secs / 60), s = secs % 60;
    return { disabled: true, label: `⚡ Ping (${m}:${String(s).padStart(2, "0")})`, title: `CLI usage ping on cooldown (${m}m ${s}s left)` };
  }
  return { disabled: false, label: "⚡ Ping CLIs", title: "Send a tiny 'ok' check to Claude & Codex CLIs to refresh their live usage bars (3-minute cooldown)" };
}

const flairBtn = () => `<button type="button" class="chip flair-btn${st.prefs.seasonFlair ? "" : " off"}" data-act="flair" title="${esc(snow.title ? snow.title() : "Season Flair")}">${esc(snow.label ? snow.label() : st.prefs.seasonFlair ? "❄ On" : "❄ Off")}</button>`;
function hiveBtn() {
  const en = st.hiveEnabled;
  const label = st.hiveBusy ? "🐝 Enabling…" : en ? "🐝 Hive Enabled" : "🐝 Enable Hive";
  const title = en ? "Hive is enabled in this chat (Gemini & Google Swarm workers unlocked)" : "Enable Hive in this chat (sends /hive to unlock Gemini & Google Swarm workers)";
  return `<button type="button" class="chip hive-btn${en && !st.hiveBusy ? " enabled" : ""}" data-act="hive" title="${esc(title)}" ${st.hiveBusy ? "disabled" : ""}>${label}</button>`;
}
const googleBtn = (cls = "chip") => `<button type="button" class="${cls}" data-act="google" title="Manual sign-in for Antigravity (Google bars only — never opens on its own)">Google Login</button>`;
function pingBtn(cls = "chip") {
  const p = pingState();
  return `<button type="button" class="${cls}" data-act="ping" title="${esc(p.title)}" ${p.disabled ? "disabled" : ""}>${esc(p.label)}</button>`;
}
const refreshBtn = (cls = "chip") => `<button type="button" class="${cls}" data-act="refresh" title="Refresh live usage bars &amp; re-read local CLI limits (free, 0 tokens)" ${st.busy ? "disabled" : ""}>↻ Refresh</button>`;
const settingsBtn = () => `<button type="button" class="chip${st.view === "settings" ? " on" : ""}" data-act="settings" title="Look, layout, roles, High Council & pipeline settings">⚙ Settings</button>`;
function usageToggleBtn() {
  if (st.prefs.usageLayout === "page") {
    return st.view === "quota"
      ? `<button type="button" class="chip on" data-act="nav" data-view="overview">← Overview</button>`
      : `<button type="button" class="chip" data-act="nav" data-view="quota" title="Open the Models &amp; Quota page">📊 Models &amp; Quota</button>`;
  }
  const exp = st.prefs.usageLayout === "stacked";
  return `<button type="button" class="chip" data-act="usage-toggle" title="${exp ? "Switch to the minimal single-track view" : "Expand to stacked 7d/5h charts + model cards"}">${exp ? "Minimal ▴" : "Expand ▾"}</button>`;
}

function projMenuHTML(cls = "proj-menu") {
  const pj = st.projects || {};
  const activePath = pj.activePath || pj.active?.path || "";
  const recent = Array.isArray(pj.recent) ? pj.recent : [];
  const list = recent.length ? recent : pj.active ? [pj.active] : [];
  const opts = list.map((r) => {
    const on = r.path === activePath;
    return `<button type="button" class="ws-opt${on ? " active" : ""}" data-act="proj-select" data-path="${esc(r.path)}" title="${esc(r.path)}">
      <span style="min-width:0">${on ? "✓ " : "&nbsp;&nbsp;&nbsp;"}${esc(r.name || r.path)}<span class="p mono">${esc(r.path)}</span></span>
      <span class="mono muted">${r.taskCount != null ? esc(r.taskCount) : ""}</span></button>`;
  }).join("");
  return `<div class="${cls}" role="menu">${opts || `<div class="muted" style="padding:6px 8px;font-size:12px">No project folders yet</div>`}
    <button type="button" class="ws-opt add" data-act="proj-add">+ Add Project Folder</button></div>`;
}

function projChip() {
  const a = activeProject();
  return `<span class="proj-wrap"><button type="button" class="chip proj-btn" data-act="proj" aria-expanded="${st.projMenu}" title="${esc(a ? `Active project: ${a.name || ""} — ${a.path || ""}` : "Pick a project folder (hive.md is created automatically)")}">📁 Project Folder</button>${st.projMenu ? projMenuHTML() : ""}</span>`;
}

function projDrop() {
  const a = activeProject();
  return `<button type="button" class="ws-drop" data-act="proj" aria-expanded="${st.projMenu}" title="${esc(a?.path || "")}"><span class="ell">📁 ${esc(a?.name || "Project Folder")}</span><span class="muted">${st.projMenu ? "▴" : "▾"}</span></button>${st.projMenu ? projMenuHTML("ws-menu") : ""}`;
}

const CMD_KEY = `<div class="cmd-key" title="Direct chat shortcuts (override SAVE for that one task)">
  <span class="ck" title="Enable Hive in this chat"><i class="ck-dot" style="background:#fbbf24"></i><code>/hive</code> Enable</span>
  <span class="ck-sep">|</span>
  <span class="ck" title="G-Opus: built-in Google Opus 5.5 worker"><i class="ck-dot" style="background:#a855f7"></i><code>/g</code> G-Opus</span>
  <span class="ck" title="Opus: claude CLI Opus 5.5 worker"><i class="ck-dot" style="background:#f59e0b"></i><code>/o</code> Opus</span>
  <span class="ck" title="Astra: codex CLI GPT-6.2 Astra worker"><i class="ck-dot" style="background:#10b981"></i><code>/a</code> Astra</span>
  <span class="ck" title="Fable: claude CLI Fable 5.2 worker"><i class="ck-dot" style="background:#f43f5e"></i><code>/f</code> Fable</span>
  <span class="ck" title="Neon: Gemini 4 Neon Swarm worker"><i class="ck-dot" style="background:#3b82f6"></i><code>/n</code> Neon</span>
  <span class="ck" title="Queen Bee (strictly read-only)"><i class="ck-dot" style="background:#f43f5e"></i><code>/q</code> Queen (R/O)</span>
  <span class="ck-sep">|</span>
  <span class="ck" title="Add /low, /med, /high, or /extra right after any worker shortcut to override effort (shorthand /l /m /h /x also supported)"><code>/low</code> <code>/med</code> <code>/high</code> <code>/extra</code></span>
  <span class="ck" title="Coordinator gathers the named chat/files/logs first and attaches them to the prompt"><code>[context: …]</code></span>
</div>`;

function topbarHTML() {
  const p = st.prefs;
  return `<div class="row topbar">
    <div class="grp">${flairBtn()}</div>
    <div class="grp right">${hiveBtn()}${p.projectSwitcher === "top" ? projChip() : ""}${settingsBtn()}${googleBtn()}${pingBtn()}${refreshBtn()}${usageToggleBtn()}</div>
  </div>
  ${p.projectSwitcher === "sidebar" ? `<div class="proj-bar">${projDrop()}</div>` : ""}
  ${CMD_KEY}`;
}

function sidebarHTML() {
  const p = st.prefs;
  const c = st.sw?.counts || {};
  const live = swLive() === "Live";
  const wb = st.sw ? waveBanner(st.sw) : null;
  const proj = activeProject();
  const nav = [
    ["overview", "Overview", c.total ? `<span class="tpill">${c.total}</span>` : ""],
    ["quota", "Models &amp; Quota", ""],
    ["settings", "Settings", ""],
  ].map(([v, label, badge]) => `<button type="button" class="nav-item${st.view === v ? " active" : ""}" data-act="nav" data-view="${v}"><span>${label}</span>${badge}</button>`).join("");
  const usageChip = p.usageLayout === "page" ? "" : usageToggleBtn();
  return `<div class="side-top">
      <div class="brand"><span class="brand-ico">🐝</span><span>Hivemind</span><span class="dot" style="background:${live ? "var(--ok)" : "var(--muted)"}" title="${live ? "Live" : "Connecting"}"></span></div>
      ${flairBtn()}
    </div>
    ${p.projectSwitcher === "sidebar" ? `<div class="proj-side" style="display:flex;flex-direction:column;gap:6px">${projDrop()}</div>` : ""}
    <nav class="nav-list">${nav}</nav>
    <div class="side-actions">${hiveBtn()}${p.projectSwitcher === "top" ? projChip() : ""}${googleBtn()}${pingBtn()}${refreshBtn()}${usageChip}</div>
    ${CMD_KEY}
    <div class="sidebar-foot">
      <div><b>${esc(st.sw?.wave || wb?.wave || "No active wave")}</b> · ${c.working || 0} working</div>
      <div>${esc(proj ? `hive.md → ${proj.planFile || "planned.md"}` : "No project folder")} · ${live ? "Live sync" : "Connecting"}</div>
    </div>`;
}

/* =====================================================================
   CLI Swarm board
   ===================================================================== */
const KIND = {
  opus: { body: "#f5b700", stripe: "#3d2b00", label: "Opus", color: "#f97316" },
  fable: { body: "#e0335c", stripe: "#3b0a18", label: "Fable", crown: true, color: "#e0335c" },
  astra: { body: "#10b981", stripe: "#053b2a", label: "Astra", color: "#10b981" },
  gemini: { body: "#3b82f6", stripe: "#0b2559", label: "Gemini", color: "#3b82f6" },
  gclaude: { body: "#a855f7", stripe: "#2e1065", label: "G-Opus", color: "#a855f7" },
};

const PROTO_TEXT = {
  default: {
    full_tilt: "⚡ FULL TILT — parallel fan-out across independent tasks; obeys AI Usage switches (never uses SAVE models)",
    normal: "🚶 NORMAL — steady sequential pace (one task at a time), respecting the weekly pace line",
    wind_down: "🌙 WIND DOWN — finishing active bees, then pause; nothing new launches until START WORK / prompt",
    end_now: "⛔ END NOW — halted immediately; all active & queued tasks stopped until resumed",
  },
  studio: {
    full_tilt: "Full send — parallel fan-out across independent tasks; obeys usage switches (never uses Save models)",
    normal: "Steady — one task at a time, respecting the weekly pace line",
    wind_down: "Wind down — finishing active workers, then pause; nothing new launches until Start work",
    end_now: "End now — halted immediately; all active & queued tasks stopped until resumed",
  },
};

const PROTO_TITLE = {
  full_tilt: "Full Tilt: parallel fan-out across independent tasks, running all planned work autonomously, obeying usage switches (never SAVE models), until done or allowed usage hits 100%",
  normal: "Normal: steady sequential pace (one task at a time), respecting the weekly pace line",
  wind_down: "Wind Down: let active bees finish cleanly, launch nothing new, and pause until START WORK / prompt",
  end_now: "End Now: halt immediately — stop all active & queued tasks",
};

const swNow = () => Date.now() + st.swSkewMs;

function dur(sec) {
  if (sec == null || !Number.isFinite(sec)) return "—";
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}
function durShort(sec) {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const m = Math.floor(sec / 60);
  if (m < 1) return `${Math.max(0, Math.floor(sec))}s`;
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function effortStack(level, mini = false) {
  const n = level === "high" ? 3 : level === "medium" ? 2 : level === "low" ? 1 : 0;
  if (!n) return "";
  const label = level[0].toUpperCase() + level.slice(1);
  const w = mini ? 11 : 13;
  const gap = mini ? 3.2 : 3.8;
  const h = Math.ceil(4 + (n - 1) * gap + 2);
  const paths = [];
  for (let i = 0; i < n; i++) {
    const y = 1.6 + i * gap;
    paths.push(`<path d="M2 ${(y + 2.8).toFixed(1)} L${(w / 2).toFixed(1)} ${y.toFixed(1)} L${w - 2} ${(y + 2.8).toFixed(1)}"/>`);
  }
  return `<span class="eff-stack" title="Effort: ${label}" aria-label="Effort: ${label}"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke="currentColor" stroke-width="${mini ? "1.45" : "1.65"}" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</svg></span>`;
}

function bee(kind, size, cls = "") {
  const k = KIND[kind] || KIND.opus;
  const crown = k.crown
    ? `<path d="M3.6 13.4 4.4 9.2 6.4 11.4 8.4 8.2 10.4 11.4 12.4 9.2 13.2 13.4Z" fill="#ffd54a" stroke="#b8860b" stroke-width=".6" stroke-linejoin="round"/><circle cx="8.4" cy="8.2" r=".9" fill="#fff3b0"/>`
    : `<path d="M7 13.2Q6 8.6 3.4 7.6M10 13Q10.8 8.4 13.2 7.2" stroke="#2a2a2a" stroke-width="1.1" fill="none" stroke-linecap="round"/><circle cx="3.4" cy="7.6" r="1.2" fill="#2a2a2a"/><circle cx="13.2" cy="7.2" r="1.2" fill="#2a2a2a"/>`;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
    <g class="wing" opacity=".85"><ellipse cx="15.5" cy="9" rx="4.2" ry="6" transform="rotate(-20 15.5 9)" fill="#d8ecff" stroke="#9cc3e6" stroke-width=".7"/><ellipse cx="21" cy="9.5" rx="3.8" ry="5.4" transform="rotate(18 21 9.5)" fill="#d8ecff" stroke="#9cc3e6" stroke-width=".7"/></g>
    <path d="M27 19.5 30.6 20.2 27 21.6Z" fill="${k.stripe}"/>
    <ellipse cx="18.5" cy="20" rx="9" ry="7.2" fill="${k.body}"/>
    <path d="M16 13.2Q13.8 20 16 26.8M21.4 13.4Q19.2 20 21.4 26.6" stroke="${k.stripe}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <circle cx="8.6" cy="18.6" r="5.8" fill="${k.body}"/><circle cx="8.6" cy="18.6" r="5.8" fill="#000" opacity=".08"/>
    <circle cx="7" cy="17.6" r="1.7" fill="#1d1d1d"/><circle cx="6.4" cy="17" r=".6" fill="#fff"/>
    <circle cx="10.4" cy="17.4" r="1.5" fill="#1d1d1d"/><circle cx="9.9" cy="16.9" r=".5" fill="#fff"/>
    <ellipse cx="5.3" cy="20.6" rx="1.2" ry=".8" fill="#ff8fa3" opacity=".75"/>
    <path d="M7.6 21.2Q8.8 22.3 10 21.2" stroke="#1d1d1d" stroke-width=".8" fill="none" stroke-linecap="round"/>
    ${crown}
  </svg>`;
}

/** Pixel-art Queen Bee for the standby card. */
const QUEEN_PX = `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <rect x="8" y="4" width="3" height="3" fill="#fbbf24"/><rect x="13" y="3" width="3" height="4" fill="#fbbf24"/><rect x="18" y="4" width="3" height="3" fill="#fbbf24"/>
  <rect x="8" y="7" width="13" height="2" fill="#f59e0b"/>
  <g class="wing"><ellipse cx="10" cy="12" rx="5" ry="3" fill="#e2e8f0" opacity=".75"/><ellipse cx="19" cy="12" rx="5" ry="3" fill="#e2e8f0" opacity=".75"/></g>
  <rect x="7" y="13" width="14" height="9" rx="4" fill="#e0335c"/>
  <rect x="10" y="13" width="3" height="9" fill="#18181b"/><rect x="16" y="13" width="3" height="9" fill="#18181b"/>
  <circle cx="9" cy="16" r="1.2" fill="#fff"/>
</svg>`;

const CHECK = `<svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="6" fill="#22c55e"/><path d="M3.2 6.2 5.1 8 8.8 4.2" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CROSS = `<svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="6" fill="#ef4444"/><path d="M4 4 8 8M8 4 4 8" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const STOP = `<svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="6" fill="#6b7280"/><rect x="3.7" y="3.7" width="4.6" height="4.6" rx="1" fill="#fff"/></svg>`;

function statusIcon(w) {
  if (w.status === "done") return CHECK;
  if (w.status === "failed") return CROSS;
  if (w.status === "stopped") return STOP;
  if (w.status === "queued") return `<span class="sdot q"></span>`;
  const idle = w.logAgeSeconds != null && w.logAgeSeconds > 600;
  return `<span class="sdot${idle ? " idle" : ""}"></span>`;
}

function elapsedOf(w) {
  if (w.startedAt) {
    const s0 = Date.parse(w.startedAt);
    const en = w.endedAt ? Date.parse(w.endedAt) : swNow();
    if (Number.isFinite(s0)) return (en - s0) / 1000;
  }
  return Number.isFinite(w.elapsedSeconds) ? w.elapsedSeconds : null;
}

function agoInfo(w) {
  if (!w.logModifiedAt) return w.logPath ? { t: "no log yet", c: "" } : { t: "", c: "" };
  const a = Math.max(0, (swNow() - Date.parse(w.logModifiedAt)) / 1000);
  if (w.status !== "working") return { t: `log ${dur(a)} ago`, c: "" };
  if (a < 90) return { t: `log ${dur(a)} ago`, c: "fresh" };
  if (a < 900) return { t: `quiet · log ${dur(a)} ago`, c: "stale" };
  return { t: `idle · log ${dur(a)} ago`, c: "stale" };
}

function clientKind(w) {
  const m = `${w?.model || ""}`.toLowerCase();
  const p = `${w?.provider || ""}`.toLowerCase();
  const r = `${w?.role || ""} ${w?.id || ""}`.toLowerCase();
  if (m.includes("fable") || p === "fable") return "fable";
  if (p === "gclaude" || /g-?opus|gclaude|google[\s_-]*(claude|opus)/.test(m)) return "gclaude";
  if (p === "gemini" || /gemini|neon|hydrogen|flash/.test(m) || (m.includes("subagent") && !/opus|claude|sonnet/.test(m))) return "gemini";
  if (p === "codex" || /gpt|astra|\bsol\b|codex/.test(m)) return "astra";
  if (/gemini|neon/.test(r) && !/opus|claude|sonnet/.test(m)) return "gemini";
  return w?.kind && KIND[w.kind] ? w.kind : "opus";
}

function clientEffort(w, kind) {
  if (w?.effortLevel) return w.effortLevel;
  const raw = `${w?.effort || ""} ${w?.model || ""}`.toLowerCase();
  if (/\bhigh\b|\(h\)|--effort\s+high/.test(raw)) return "high";
  if (/\blow\b|\(l\)|flash_lite|--effort\s+low/.test(raw)) return "low";
  if (/\bmedium\b|\bmed\b|\(m\)|--effort\s+medium/.test(raw)) return "medium";
  if (kind === "fable" && /queen|review|council/i.test(`${w?.id || ""} ${w?.role || ""}`)) return "high";
  if (/subagent|worker|builder|fixer/i.test(`${w?.model || ""} ${w?.role || ""}`)) return st.roles.swarmRoles?.defaultWorkerEffort || "medium";
  return null;
}

const isQueen = (w) => w.kind === "fable" || /queen|review/i.test(w.id);

function inspectorFor(w, mode) {
  const k = clientKind(w);
  return renderInspector({
    worker: w,
    trail: st.trails.get(w.id) || null,
    loading: st.trailLoading.has(w.id),
    pipeline: st.roles.pipeline,
    mode,
    ui: inspUi(w.id),
    meta: {
      kindLabel: KIND[k]?.label,
      effort: clientEffort(w, k),
      elapsed: dur(elapsedOf(w)),
      queenModel: modelLabel(st.roles.swarmRoles?.queenBee, { short: true }),
      auditModel: modelLabel(st.roles.highCouncil?.pushbackB, { short: true }),
    },
  });
}

function logDrawer(w) {
  if (st.prefs.inspectorMode !== "inline" || !st.openCards.has(w.id)) return "";
  const lines = (w.recentLines || []).map((l) => `<li class="mono">${esc(l)}</li>`).join("");
  return `<div class="drawer">
    ${w.summary ? `<div class="sum">${esc(w.summary)}</div>` : ""}
    ${lines ? `<ol>${lines}</ol>` : `<div class="muted">${w.logPath ? (w.logExists ? "Log is empty." : "Log not found yet.") : "No log path set."}</div>`}
    <div class="meta muted mono">${esc(w.id)} · ${esc(w.provider)}${w.wave ? ` · ${esc(w.wave)}` : ""}${w.startedAt ? ` · start ${esc(new Date(w.startedAt).toLocaleTimeString())}` : ""}${w.endedAt ? ` · end ${esc(new Date(w.endedAt).toLocaleTimeString())}` : ""}</div>
    ${inspectorFor(w, "inline")}
  </div>`;
}

function beeCard(w) {
  const k = clientKind(w);
  const eff = clientEffort(w, k);
  const ago = agoInfo(w);
  const act = w.lastActivity || (w.status === "queued" ? "Waiting to start" : w.summary || "");
  const sel = st.prefs.inspectorMode === "drawer" && st.drawerId === w.id;
  return `<div class="bee sf ${esc(k)} ${esc(w.status)}${sel ? " selected" : ""}" data-id="${esc(w.id)}" title="Click to inspect: stage scores, verdicts, attempt trail & recent log lines">
    <div class="row" style="gap:8px;align-items:flex-start">
      <div class="av-col"><div class="av">${bee(k, 34)}<span class="st">${statusIcon(w)}</span></div>${effortStack(eff, false)}</div>
      <div class="main-col">
        <div class="row"><span class="name ell">${esc(w.name || w.id)}</span><span class="mpill">${esc(w.model || KIND[k]?.label)}</span>
          <span class="timer mono" data-el="${esc(w.id)}">${dur(elapsedOf(w))}</span></div>
        <div class="role muted ell" title="${esc(w.role)}">${esc(w.role)}</div>
        ${act || ago.t ? `<div class="act"><span class="txt mono ell" title="${esc(act)}">${esc(act)}</span><span class="ago ${ago.c}" data-ago="${esc(w.id)}">${esc(ago.t)}</span></div>` : ""}
      </div>
    </div>
    ${logDrawer(w)}
  </div>`;
}

function miniCard(w) {
  const k = clientKind(w);
  const eff = clientEffort(w, k);
  return `<div class="bee sf mini ${esc(k)} ${esc(w.status)}" data-id="${esc(w.id)}" title="${esc(w.role)}">
    <div class="row" style="gap:7px;align-items:flex-start">
      <div class="av-col"><div class="av">${bee(k, 24)}<span class="st" style="width:12px;height:12px">${statusIcon(w)}</span></div>${effortStack(eff, true)}</div>
      <div class="main-col">
        <div class="row"><span class="name ell">${esc(w.name || w.id)}</span><span class="timer mono muted">${dur(elapsedOf(w))}</span></div>
        <div class="row"><span class="role muted ell" style="flex:1">${esc(w.role)}</span><span class="mpill">${esc(w.model)}</span></div>
      </div>
    </div>
    ${logDrawer(w)}
  </div>`;
}

function swLive() {
  const ok = st.swLastOk && Date.now() - st.swLastOk < SW_POLL_MS * 4;
  if (MOCK && st.swLastOk) return "Live";
  return ok ? "Live" : st.swLastOk ? "Stale" : "Connecting";
}

function swHeadHTML() {
  const live = swLive();
  const s = st.sw;
  let sum = "";
  if (s?.counts) {
    const c = s.counts;
    const extra = [c.queued ? `${c.queued} queued` : "", c.failed ? `${c.failed} failed` : "", c.stopped ? `${c.stopped} stopped` : ""].filter(Boolean).join(" · ");
    sum = `· ${protoTag(s.protocol, L())} · ${c.working} working · ${c.done}/${c.total} done${extra ? ` · ${extra}` : ""} · ${live}`;
  }
  return `<div id="sw-head" class="row sp keep" data-act="sw-toggle" title="Click to collapse / expand the CLI Swarm board">
      <div class="row" style="gap:6px;flex:1">
        <span class="caret">${st.swOpen ? "▾" : "▸"}</span>
        <span class="mascot">${bee("opus", 20)}</span>
        <span class="ttl">CLI Swarm</span>
        <span class="sum mono muted ell" data-sw-sum>${esc(sum)}</span>
      </div>
      <span class="live${live === "Live" ? "" : " off"}" data-sw-live><i></i><span>${live}</span></span>
    </div>
    ${st.swErr ? `<div class="err">${esc(st.swErr)}</div>` : ""}`;
}

function boardLists(s) {
  const by = (x) => s.workers.filter((w) => w.status === x);
  const workingAll = by("working").sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  const activeQueen = workingAll.find(isQueen);
  const lastQueen = activeQueen || [...s.workers].reverse().find(isQueen);
  const working = workingAll.filter((w) => w !== activeQueen);
  const failedAll = by("failed").sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));
  const failed = failedAll.filter((w) => !w.dismissed);
  const failedDone = failedAll.filter((w) => w.dismissed);
  const stopped = by("stopped").sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));
  const queued = by("queued");
  const done = [...failedDone, ...stopped, ...by("done").sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)))];
  return { activeQueen, lastQueen, working, failed, queued, attn: [...failed, ...queued], done };
}

function protoButtons(cls = "pbtn") {
  const s = st.sw || {};
  const proto = s.protocol || "full_tilt";
  const wb = workButton(proto, s.counts?.working, s.lastRunProtocol, { labels: L(), project: activeProject() });
  const busy = st.swProtoBusy || st.startBusy;
  const startLbl = st.startBusy ? (L() === "studio" ? "▶ Starting…" : "▶ STARTING…") : wb.label;
  const start = `<button type="button" class="${cls} ${wb.cls}" data-act="start-work" data-action="${wb.action}" title="${esc(wb.title)}" ${busy ? "disabled" : ""}>${esc(startLbl)}</button>`;
  return start + PROTOCOLS.map((m) => `<button type="button" class="${cls} ${m}${proto === m ? " on" : ""}" data-act="proto" data-mode="${m}" title="${esc(PROTO_TITLE[m])}" ${busy ? "disabled" : ""}>${esc(protoLabel(m, L()))}</button>`).join("");
}

function protoNote() {
  const s = st.sw || {};
  const proto = s.protocol || "full_tilt";
  const txt = PROTO_TEXT[L()] || PROTO_TEXT.default;
  return `<div class="proto-note ${proto}">${esc(s.protocolReason && proto === "end_now" ? `⛔ ${s.protocolReason}` : txt[proto] || txt.full_tilt)}</div>`;
}

function waveBoxHTML() {
  const s = st.sw;
  const c = s.counts || { total: 0, done: 0, working: 0 };
  const wb = waveBanner(s);
  const proj = activeProject();
  const tot = Math.max(1, c.total);
  const files = proj ? ` <span class="files">· hive.md → ${esc(proj.planFile || "planned.md")}</span>` : "";
  const title = proj?.name && !s.title ? `${proj.name} Hive` : wb.title;
  return `<div class="proto-bar"><span class="lbl">Protocol</span><div class="proto-btns">${protoButtons()}</div></div>
    ${protoNote()}
    <div class="goal sf">
      <div class="row sp"><span class="t ell" title="${esc(proj?.path || "")}">${esc(title)}${files}</span>${wb.wave ? `<span class="wave muted mono" title="${esc(wb.live ? "Active wave checkboxes done / total" : wb.wave)}">${esc(wb.wave)}</span>` : ""}</div>
      <div class="g muted" title="${esc(wb.live ? `Live from ${proj?.planFile || "planned.md"}: ${wb.goalTip}` : wb.goalTip)}">${esc(wb.goal)}</div>
      <div class="bar" title="Done (green) and buzzing (striped)"><b style="width:${(c.done / tot) * 100}%"></b><s style="left:${(c.done / tot) * 100}%;width:${(c.working / tot) * 100}%"></s></div>
      <div class="row sp stats"><span class="mono">${c.done} of ${c.total} bees done</span><span class="mono muted">${esc([`${c.working} buzzing now`, c.queued ? `${c.queued} queued` : "", c.failed ? `${c.failed} failed` : "", c.stopped ? `${c.stopped} stopped` : ""].filter(Boolean).join(" · "))}</span></div>
    </div>`;
}

function waveKpiHTML() {
  const s = st.sw;
  const wb = waveBanner(s);
  const proj = activeProject();
  const pg = waveProgress(s);
  const kpis = waveKpis(s, st.roles.pipeline);
  const sub = [wb.wave ? `${wb.wave}` : "", (s.counts?.working || 0) > 0 ? "Active" : protoTag(s.protocol, L()), proj?.name].filter(Boolean).join(" · ");
  return `<div class="kpi-wrap">
    <div class="main-head">
      <div style="min-width:0"><div class="h-sub ell">${esc(sub)}</div><div class="h-title">${esc(wb.goal || wb.title)}</div>
        ${proj ? `<div class="muted" style="font-size:11.5px;margin-top:2px">📁 ${esc(proj.name || "")} · hive.md → ${esc(proj.planFile || "planned.md")}</div>` : ""}</div>
      <div class="h-btns proto-btns">${protoButtons("pbtn")}</div>
    </div>
    ${protoNote()}
    <div class="pcard sf">
      <div class="prog-head">
        <div class="l"><span class="mono" style="font-weight:700">${pg.done} / ${pg.total} completed · ${pg.pct.toFixed(1)}%</span>
          ${pg.working ? `<button type="button" class="tpill warn" data-act="board-tab" data-tab="active" style="cursor:pointer">${pg.working} Active →</button>` : ""}</div>
        <span class="muted" style="font-size:12px">${pg.working} buzzing · ${pg.failed} errors${pg.queued ? ` · ${pg.queued} queued` : ""}</span>
      </div>
      <div class="bar-track" style="height:9px"><div class="bar-fill prog-fill" style="width:${pg.pct.toFixed(1)}%"></div></div>
    </div>
    <div class="kpi-row">${kpis.map((k) => `<div class="kpi sf"><div class="kpi-lbl">${esc(k.label)}</div><div class="kpi-val">${esc(k.value)}${k.unit ? `<small>${esc(k.unit)}</small>` : ""}</div></div>`).join("")}</div>
  </div>`;
}

function queenModelShort() {
  return modelLabel(st.roles.swarmRoles?.queenBee, { short: true }).replace(/ \((Low|Medium|High)\)$/, "");
}

function queenHTML(lists) {
  const { activeQueen, lastQueen } = lists;
  const qm = queenModelShort();
  if (st.prefs.waveHeader === "kpi") {
    const q = activeQueen || lastQueen;
    const eff = parseModelId(st.roles.swarmRoles?.queenBee).effort;
    const when = q?.endedAt || q?.startedAt;
    const verdict = q ? `${activeQueen ? "Reviewing" : "Last review"}: ${q.summary || q.name || q.id}` : "Wakes on wave sign-off & escalation only";
    return `<div class="sec"><div class="queen-row sf"${q ? ` data-id="${esc(q.id)}" style="cursor:pointer"` : ""}>
      <div class="ql"><b>👑 Queen Bee · ${activeQueen ? "Reviewing" : "Standby"}</b><span class="mpill">${esc(qm)}${eff ? ` · ${eff[0].toUpperCase()}${eff.slice(1)}` : ""}</span>
        <span class="muted ell" style="font-size:12px;max-width:100%">${esc(verdict)}</span></div>
      <span class="mono muted" style="font-size:11px">${when ? esc(new Date(when).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })) : ""}</span>
    </div>${q && st.prefs.inspectorMode === "inline" && st.openCards.has(q.id) ? `<div class="pcard sf" style="margin-top:6px">${inspectorFor(q, "inline")}</div>` : ""}</div>`;
  }
  const body = activeQueen
    ? beeCard(activeQueen)
    : `<div class="bee sf fable queen-card">
        <div class="queen-px">${QUEEN_PX}${effortStack("high", true)}</div>
        <div class="main-col">
          <div class="row"><span class="name ell">Queen Bee · Standby</span><span class="mpill">${esc(qm)}</span></div>
          <div class="role muted ell">${lastQueen ? `Last review: ${esc(lastQueen.name || lastQueen.id)} (${esc(lastQueen.status)}) — wakes on wave sign-off or escalation` : "Wakes on wave sign-off &amp; escalation only (workers do all coding)"}</div>
        </div>
      </div>`;
  return `<div class="sec"><div class="sec-h row"><span>👑 Queen Bee (Review &amp; Escalation)</span></div><div class="list">${body}</div></div>`;
}

function boardCardsHTML(lists) {
  const { working, failed, queued, attn, done } = lists;
  const attnLbl = failed.length && queued.length ? "⚠ Failed & queued" : failed.length ? "⚠ Failed" : "Queued";
  return `<div class="sec">
      <div class="sec-h row"><span>🐝 Buzzing now</span><span class="n">${working.length}</span></div>
      <div class="list">${working.length ? working.map(beeCard).join("") : `<div class="empty muted">No worker bees buzzing right now.</div>`}</div>
    </div>
    ${attn.length ? `<div class="sec">
      <div class="sec-h row sp${failed.length ? " alert" : ""}">
        <div class="row"><span>${attnLbl}</span><span class="n">${attn.length}</span></div>
        ${failed.length ? `<button type="button" class="chip" data-act="clear-fails" style="font-size:11px;padding:1px 7px" title="Move failed cards into Finished">Clear fails</button>` : ""}
      </div>
      <div class="list">${attn.map(beeCard).join("")}</div>
    </div>` : ""}
    ${done.length ? `<div class="sec">
      <div class="sec-h row click" data-act="sw-done"><span>${st.swDoneOpen ? "▾" : "▸"}</span><span>Finished</span><span class="n">${done.length}</span></div>
      ${st.swDoneOpen ? `<div class="donegrid">${done.map(miniCard).join("")}</div>` : ""}
    </div>` : ""}`;
}

const ST_TAG = {
  working: ["work", "Working"], reviewing: ["rev", "Reviewing"], escalated: ["rev", "Escalated"], verified: ["done", "Verified"],
  queued: ["muted", "Queued"], failed: ["bad", "Failed"], stopped: ["muted", "Stopped"],
};

function boardTableHTML(lists) {
  const s = st.sw;
  const order = { working: 0, queued: 1, failed: 2, stopped: 3, done: 4 };
  const idx = new Map(s.workers.map((w, i) => [w.id, i + 1]));
  const rows = boardFilter(s.workers, st.boardTab, st.boardQuery).sort((a, b) =>
    (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(b.endedAt || b.startedAt || "").localeCompare(String(a.endedAt || a.startedAt || "")) || (idx.get(b.id) - idx.get(a.id)));
  const nActive = s.workers.filter((w) => w.status === "working" || w.status === "queued").length;
  const tabs = BOARD_TABS.map((t) => `<button type="button" class="tab-pill${st.boardTab === t.key ? " active" : ""}" data-act="board-tab" data-tab="${t.key}">${esc(t.label)}${t.key === "active" ? ` (${nActive})` : ""}</button>`).join("");
  const body = rows.map((w) => {
    const k = clientKind(w);
    const [cls, lbl] = ST_TAG[boardStatus(w)] || ["muted", w.status];
    const sel = st.prefs.inspectorMode === "drawer" ? st.drawerId === w.id : st.openCards.has(w.id);
    const inline = st.prefs.inspectorMode === "inline" && st.openCards.has(w.id)
      ? `<div class="wrow-insp">${inspectorFor(w, "inline")}</div>` : "";
    return `<div class="wrow${sel ? " selected" : ""}" data-act="worker" data-wid="${esc(w.id)}" title="${esc(w.role || "")}">
        <span class="w-num mono muted">#${String(idx.get(w.id)).padStart(2, "0")}</span>
        <span class="w-title">${esc(w.name || w.id)}</span>
        <span class="w-model"><span class="dot" style="background:${KIND[k]?.color || "#f97316"}"></span><span class="ell">${esc(w.model || KIND[k]?.label)}</span></span>
        <span class="w-st"><span class="st-tag ${cls}">${esc(lbl)}</span></span>
        <span class="w-time mono muted" data-el-short="${esc(w.id)}">${durShort(elapsedOf(w))}</span>
      </div>${inline}`;
  }).join("");
  const failedOpen = lists.failed.length
    ? `<button type="button" class="chip" data-act="clear-fails" style="font-size:11px;padding:1px 7px">Clear fails (${lists.failed.length})</button>` : "";
  return `<div class="sec">
    <div class="tabs-bar"><div class="tab-pills">${tabs}</div>
      <div class="row" style="gap:6px">${failedOpen}<input class="search-box" type="search" data-fk="search" data-board-search placeholder="🔍 Filter workers..." value="${esc(st.boardQuery)}" /></div></div>
    <div class="wtable sf">${body || `<div class="empty muted" style="border:0">No workers match this filter.</div>`}</div>
  </div>`;
}

function swFootHTML() {
  const s = st.sw;
  const upd = s?.updatedAt ? new Date(s.updatedAt).toLocaleTimeString() : "never";
  return `<div class="foot muted mono">state updated ${esc(upd)} · polled ${st.swLastOk ? new Date(st.swLastOk).toLocaleTimeString() : "—"} · every ${SW_POLL_MS / 1000}s</div>`;
}

function trustHTML() {
  const pj = activeProject();
  if (!pj?.path || pj.trustedCommands !== false || !(pj.customCommands?.length) || st.trustDismissed[pj.path]) return "";
  return `<div class="trust-banner">
    <span>🛡 <b>${esc(pj.name || "This project")}</b>: <code>hive.md</code> defines ${pj.customCommands.length} custom test/build command${pj.customCommands.length === 1 ? "" : "s"}. Review them — trust so workers may run them?</span>
    ${trustCommandsHTML(pj.customCommands)}
    <span class="tb-btns"><button type="button" class="btn sm primary" data-act="trust" data-val="true">Trust commands</button>
      <button type="button" class="btn sm" data-act="trust-dismiss">Not now</button></span>
  </div>`;
}

/* =====================================================================
   Region rendering (memoized innerHTML + focus restore = no flicker)
   ===================================================================== */
let bgRender = false;
/** Re-render from a background source (3 s swarm poll, 10 s usage poll, async trail fetch). */
function renderBg() {
  bgRender = true;
  try { renderAll(); } finally { bgRender = false; }
}
const isFormField = (n) => !!n && /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName || "");

function setHTML(el, html) {
  if (!el || el.__html === html) return false;
  const ae = document.activeElement;
  // Background ticks never clobber a container the user is typing/selecting in (the skipped region
  // keeps its stale __html, so the next user-driven or post-blur render repaints it).
  if (bgRender && isFormField(ae) && el.contains(ae)) return false;
  let fk = null, selS = null, selE = null;
  if (ae && el.contains(ae) && ae.dataset?.fk) {
    fk = ae.dataset.fk;
    try { selS = ae.selectionStart; selE = ae.selectionEnd; } catch {}
  }
  el.innerHTML = html;
  el.__html = html;
  if (fk) {
    const n = el.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (n) {
      if (isFormField(ae) && isFormField(n) && n.tagName !== "SELECT" && ae.type !== "range" && n.value !== ae.value) n.value = ae.value;
      n.focus();
      try { if (selS != null) n.setSelectionRange(selS, selE); } catch {}
    }
  }
  return true;
}

function msgHTML() {
  return `${st.err ? `<div class="err">${esc(st.err)}</div>` : ""}${st.info ? `<div class="info">${esc(st.info)}</div>` : ""}${manualPathHTML(st.manualPath, st.busy)}`;
}

function viewSkeleton() {
  if (st.view === "settings") return `<div id="r-msg"></div><div id="r-settings"></div>`;
  if (st.view === "quota") return `<div id="r-quota"></div><div id="status" class="status mono muted"></div><div id="r-msg"></div>`;
  const statusLine = st.prefs.usageLayout === "page" ? "" : `<div id="status" class="status mono muted"></div>`;
  return `<div id="r-trust"></div><div id="r-usage"></div>${statusLine}<div id="r-msg"></div>
    <section id="swarm"><div id="r-sw-head"></div><div id="r-sw-body"><div id="r-sw-wave"></div><div id="r-sw-queen"></div><div id="r-sw-board"></div><div id="r-sw-foot"></div></div></section>`;
}

function renderAll() {
  const root = $("app");
  if (!root) return;
  const p = st.prefs;
  if (st.view === "quota" && p.navStyle === "single" && p.usageLayout !== "page") st.view = "overview";
  const side = p.navStyle === "sidebar";
  setHTML(root, side
    ? `<div class="shell side"><aside class="sidebar" id="r-side"></aside><main class="main" id="r-view"></main></div>`
    : `<div class="shell single page"><div id="r-top"></div><div id="r-view"></div></div>`);
  if (side) setHTML($("r-side"), sidebarHTML());
  else setHTML($("r-top"), topbarHTML());

  setHTML($("r-view"), viewSkeleton());
  if (st.view === "settings") {
    setHTML($("r-settings"), renderSettings({
      tab: st.settingsTab, uiPrefs: st.prefs, rolesConfig: st.roles, project: activeProject(),
      catalog: st.roles.modelCatalog, draft: st.benchDraft, busy: st.setBusy, flash: st.setFlash, single: !side,
    }));
    setHTML($("r-msg"), msgHTML());
  } else if (st.view === "quota") {
    setHTML($("r-quota"), quotaHTML());
    setHTML($("r-msg"), msgHTML());
  } else {
    setHTML($("r-trust"), trustHTML());
    setHTML($("r-usage"), usageHTML());
    setHTML($("r-msg"), msgHTML());
    renderSwarmRegions();
  }

  // slide-over inspector
  const dw = p.inspectorMode === "drawer" && st.drawerId ? st.sw?.workers?.find((w) => w.id === st.drawerId) : null;
  if (p.inspectorMode === "drawer" && st.drawerId && st.sw && !dw) st.drawerId = null;
  setHTML($("drawer-root"), dw ? renderDrawer(inspectorFor(dw, "drawer")) : "");
  document.body.classList.toggle("drawer-open", !!dw);
  applyHover();
}

function renderSwarmRegions() {
  setHTML($("r-sw-head"), swHeadHTML());
  const body = $("r-sw-body");
  if (body) body.classList.toggle("hidden", !st.swOpen);
  if (!st.sw?.workers) {
    setHTML($("r-sw-wave"), `<div class="empty muted" style="margin-top:8px">Connecting to the CLI Swarm…</div>`);
    setHTML($("r-sw-queen"), "");
    setHTML($("r-sw-board"), "");
    setHTML($("r-sw-foot"), "");
    return;
  }
  if (!st.swOpen) return;
  const lists = boardLists(st.sw);
  setHTML($("r-sw-wave"), st.prefs.waveHeader === "kpi" ? waveKpiHTML() : waveBoxHTML());
  setHTML($("r-sw-queen"), queenHTML(lists));
  setHTML($("r-sw-board"), st.prefs.workerBoard === "table" ? boardTableHTML(lists) : boardCardsHTML(lists));
  setHTML($("r-sw-foot"), swFootHTML());
}

/* ---------- hover (markers / trails / status line) ---------- */
function applyHover() {
  const s = st.snap;
  const status = $("status");
  const id = st.hovered;
  document.querySelectorAll("[data-marker]").forEach((el) => {
    const hit = !id || el.dataset.marker === id;
    el.style.transform = `translate(-50%, -50%) scale(${id ? (hit ? 1.35 : 0.9) : 1})`;
    el.style.opacity = hit ? "1" : "0.35";
  });
  const twk = $("trail-wk"), tfh = $("trail-fh");
  if (!s || !id) {
    if (twk) twk.style.opacity = "0";
    if (tfh) tfh.style.opacity = "0";
    if (status) status.textContent = st.view === "quota" ? "" : routeLine(s);
    return;
  }
  const p = s.providers.find((x) => x.id === id);
  if (!p) return;
  if (twk) {
    if (p.pct != null) { twk.style.width = `calc(${clamp(p.pct, 1, 100)}% - 4px)`; twk.style.background = p.color; twk.style.opacity = "0.45"; } else twk.style.opacity = "0";
  }
  if (tfh) {
    if (p.fiveH != null) { tfh.style.width = `calc(${clamp(p.fiveH, 1, 100)}% - 4px)`; tfh.style.background = p.color; tfh.style.opacity = "0.45"; } else tfh.style.opacity = "0";
  }
  if (!status) return;
  const tip = prioTip(p.prio);
  if (notInstalled(p)) {
    status.textContent = `${p.name} (${p.sub}): not installed on this machine · ${tip}`;
  } else if (p.pct == null && p.fiveH == null) {
    const why = p.liveSource === "browser" ? "sign in to Antigravity via Google Login" : "updates on next CLI run";
    status.textContent = `${p.name} (${p.sub}): ${why} · ${tip}`;
  } else {
    const wkReset = p.resetsAt ? ` (resets ${fmtIn(p.resetsAt, s.nowMs)})` : p.resetText ? ` (${p.resetText})` : "";
    const wkPaceLbl = p.weeklyPacePct != null ? ` vs ${p.weeklyPacePct.toFixed(0)}%` : "";
    const wk = p.pct == null ? "7d —" : `7d ${p.pct.toFixed(1)}% (${sign(p.delta)}${wkPaceLbl})${wkReset}`;
    const fhReset = p.fiveHResetsAt ? ` (resets ${fmtIn(p.fiveHResetsAt, s.nowMs)})` : p.fiveHResetText ? ` (${p.fiveHResetText})` : p.fiveHResetPassed ? " (window reset)" : "";
    const fhDelta = p.fiveHDelta != null ? ` (${sign(p.fiveHDelta)})` : "";
    const fh = p.fiveH == null ? "" : ` · 5h ${p.fiveH.toFixed(0)}%${fhDelta}${fhReset}`;
    const age = p.updatedAt ? ` · ${p.age || fmtAge(p.updatedAt, s.nowMs)}` : "";
    const rs = p.freeReset ? " · free reset left" : "";
    status.textContent = `${p.name}: ${wk}${fh}${age}${rs} · ${tip}`;
  }
}

/* =====================================================================
   Prefs / roles application
   ===================================================================== */
/** Readable text on an accent fill: dark ink on light/yellow/amber/green accents, white on dark blue/purple. */
function accentTextFor(hex) {
  let h = String(hex || "").replace("#", "");
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}/i.test(h)) return "#141208";
  const lin = (i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  const vsWhite = 1.05 / (L + 0.05);
  const vsInk = (L + 0.05) / (0.0062 + 0.05); // #141208
  return vsInk >= vsWhite ? "#141208" : "#ffffff";
}

/** Only the "ide" theme follows the host's color-scheme; every other theme uses its own CSS color-scheme. */
function applyColorScheme() {
  const de = document.documentElement;
  if (st.prefs.theme === "ide" && st.hostTheme) de.style.colorScheme = st.hostTheme;
  else de.style.removeProperty("color-scheme");
}

function applyPrefs(raw) {
  st.prefs = normalizeUiPrefs(raw);
  const de = document.documentElement;
  for (const [k, v] of Object.entries(uiPrefAttrs(st.prefs))) de.setAttribute(k, v);
  de.style.setProperty("--accent", st.prefs.accent);
  de.style.setProperty("--accent-text", accentTextFor(st.prefs.accent));
  applyColorScheme();
  snow.setEnabled(st.prefs.seasonFlair);
  snow.setCritters(st.prefs.animatedBees);
}

async function setPref(patch) {
  const prev = st.prefs;
  applyPrefs(deepMerge(st.prefs, patch));
  if ("inspectorMode" in patch) { st.drawerId = null; st.openCards.clear(); }
  renderAll();
  if (!host.canCall()) return;
  try {
    const res = await host.call("app_set_ui_prefs", { patch });
    if (res?.isError || res?.structuredContent?.ok === false) throw new Error(res?.content?.[0]?.text || res?.structuredContent?.error || "rejected");
    if (res?.structuredContent?.uiPrefs) applyPrefs(res.structuredContent.uiPrefs);
  } catch (e) {
    applyPrefs(prev);
    st.err = `app_set_ui_prefs failed: ${e?.message || e}`;
  }
  renderAll();
}

function pathPatch(path, value) {
  const keys = path.split(".");
  const out = {};
  let o = out;
  keys.forEach((k, i) => { if (i === keys.length - 1) o[k] = value; else o = o[k] = {}; });
  return out;
}

async function setRoles(patch) {
  const prev = st.roles;
  st.roles = normalizeRolesConfig(deepMerge(st.roles, patch));
  renderAll();
  if (!host.canCall()) return;
  try {
    const res = await host.call("app_set_roles_config", { patch });
    if (res?.isError || res?.structuredContent?.ok === false) throw new Error(res?.content?.[0]?.text || res?.structuredContent?.error || "rejected");
    if (res?.structuredContent?.rolesConfig) st.roles = normalizeRolesConfig(res.structuredContent.rolesConfig);
    st.setFlash = null;
  } catch (e) {
    st.roles = prev;
    st.setFlash = { err: true, text: `app_set_roles_config failed: ${e?.message || e}` };
  }
  renderAll();
}

/* =====================================================================
   Server calls
   ===================================================================== */
function take(res) {
  if (res?.isError) { st.err = res.content?.[0]?.text || "Tool error"; return false; }
  const sc = res?.structuredContent;
  if (!sc) return true;
  if (sc.uiPrefs) applyPrefs(sc.uiPrefs);
  if (sc.rolesConfig) st.roles = normalizeRolesConfig(sc.rolesConfig);
  if (sc.projects) st.projects = sc.projects;
  if (sc.platform) st.platform = sc.platform;
  if (sc.cliProbe) { st.cliProbe = sc.cliProbe; st.cliProbeAt = Date.now(); }
  if (sc.swarm) takeSwarm(sc.swarm);
  else if (Array.isArray(sc.workers)) takeSwarm(sc);
  if (sc.providers) { st.snap = normalizeSnap(sc); st.err = ""; }
  if (sc.ok === false && sc.error) st.err = sc.error;
  return true;
}

/** Quiet 10 s usage poll — rendered as a background tick so focused inputs are never clobbered. */
async function refreshUsageBg() {
  if (!host.canCall()) return;
  try { take(await host.call("app_refresh_usage", {})); }
  catch (e) { st.err = `app_refresh_usage failed: ${e?.message || e}`; }
  renderBg();
}

async function call(name, args = {}, { quiet = false } = {}) {
  if (!host.canCall()) { st.err = "This view cannot call the server (no serverTools)."; renderAll(); return null; }
  if (!quiet) { st.busy = true; renderAll(); }
  try {
    const res = await host.call(name, args);
    take(res);
    return res;
  } catch (e) {
    st.err = `${name} failed: ${e?.message || e}`;
    return null;
  } finally {
    if (!quiet) st.busy = false;
    renderAll();
  }
}

function takeSwarm(s) {
  if (!s || !Array.isArray(s.workers)) return;
  if (s.ok === false) { st.swErr = `CLI Swarm: ${s.error || "unavailable"}`; return; }
  st.sw = s;
  if (s.projects && !st.projects) st.projects = s.projects;
  if (typeof s.hive?.enabled === "boolean") st.hiveEnabled = s.hive.enabled;
  if (s.now) st.swSkewMs = Date.parse(s.now) - Date.now();
  st.swLastOk = Date.now();
  st.swErr = "";
  // re-fetch attempt trails of open inspectors when their worker changed
  for (const id of openInspectorIds()) {
    const w = s.workers.find((x) => x.id === id);
    if (!w) continue;
    const stamp = `${w.status}|${w.endedAt || ""}|${w.stage || ""}|${w.attempt || ""}`;
    if (st.trailStamp.has(id) && st.trailStamp.get(id) !== stamp) fetchTrail(id);
    st.trailStamp.set(id, stamp);
  }
}

function openInspectorIds() {
  const ids = new Set(st.openCards);
  if (st.drawerId) ids.add(st.drawerId);
  return ids;
}

async function pollSwarm() {
  if (st.swBusy || !host.canCall()) return;
  st.swBusy = true;
  try {
    const res = await host.call("usage_swarm_snapshot", {});
    if (res?.isError) st.swErr = res.content?.[0]?.text || "CLI Swarm tool error";
    else {
      const sc = res?.structuredContent;
      if (sc?.projects) st.projects = sc.projects;
      takeSwarm(sc);
    }
  } catch (e) {
    st.swErr = `usage_swarm_snapshot failed: ${e?.message || e}`;
  } finally {
    st.swBusy = false;
    renderBg();
  }
}

async function setProtocol(mode, reason = "") {
  if (st.swProtoBusy || !host.canCall()) return;
  st.swProtoBusy = true;
  const prevSw = st.sw;
  if (st.sw) { st.sw = { ...st.sw, protocol: mode }; if (mode === "full_tilt" || mode === "normal") st.sw.lastRunProtocol = mode; }
  renderAll();
  const rollback = () => { if (st.sw && prevSw) st.sw = { ...st.sw, protocol: prevSw.protocol, lastRunProtocol: prevSw.lastRunProtocol }; };
  try {
    const res = await host.call("app_set_swarm_protocol", reason ? { mode, reason } : { mode });
    if (res?.isError || res?.structuredContent?.ok === false) {
      rollback();
      st.swErr = res?.content?.[0]?.text || res?.structuredContent?.error || "Protocol switch error";
    } else take(res);
  } catch (e) {
    rollback();
    st.swErr = `app_set_swarm_protocol failed: ${e?.message || e}`;
  } finally {
    st.swProtoBusy = false;
    renderAll();
  }
}

async function startWork() {
  if (st.startBusy || !host.canCall()) return;
  const mode = workButton(st.sw?.protocol, 0, st.sw?.lastRunProtocol).mode;
  st.startBusy = true;
  renderAll();
  try {
    const res = await host.call("app_set_swarm_protocol", { mode, reason: "Start Work clicked in panel" });
    if (res?.isError) { st.swErr = res.content?.[0]?.text || "Start Work error"; return; }
    take(res);
    if (host.canMessage()) {
      await host.send(startWorkMessage(mode, activeProject()));
      st.hiveEnabled = true;
    } else {
      st.swErr = `Protocol set to ${PROTO_TAG[mode]}. Open Hivemind in a chat side pane so Start Work can message the active chat.`;
    }
  } catch (e) {
    st.swErr = `Start Work failed: ${e?.message || e}`;
  } finally {
    st.startBusy = false;
    renderAll();
  }
}

async function clearFails() {
  if (st.swProtoBusy) return;
  st.swProtoBusy = true;
  const touched = [];
  for (const w of st.sw?.workers || []) if (w.status === "failed" && !w.dismissed) { w.dismissed = true; touched.push(w.id); }
  renderAll();
  const rollback = () => {
    const ids = new Set(touched);
    for (const w of st.sw?.workers || []) if (ids.has(w.id)) w.dismissed = false;
  };
  try {
    const res = await host.call("app_clear_failed_workers", {});
    if (res?.isError || res?.structuredContent?.ok === false) {
      rollback();
      st.swErr = res?.content?.[0]?.text || res?.structuredContent?.error || "Clear fails error";
    } else take(res);
  } catch (e) {
    rollback();
    st.swErr = `app_clear_failed_workers failed: ${e?.message || e}`;
  } finally {
    st.swProtoBusy = false;
    renderAll();
  }
}

async function enableHive() {
  if (st.hiveBusy) return;
  if (st.hiveEnabled) { st.err = ""; renderAll(); return; }
  if (!host.canMessage()) { st.err = "Open Hivemind in a chat side panel so Enable Hive can message the active chat."; renderAll(); return; }
  st.hiveBusy = true;
  renderAll();
  try {
    await host.send("/hive");
    st.hiveEnabled = true;
    st.err = "";
  } catch (e) {
    st.err = `Enable Hive failed: ${e?.message || e}`;
  } finally {
    st.hiveBusy = false;
    renderAll();
  }
}

async function pingClis() {
  if (st.pingBusy || pingState().disabled) return;
  st.pingBusy = true;
  renderAll();
  try {
    take(await host.call("app_ping_clis", {}));
  } catch (e) {
    st.err = `Ping CLIs failed: ${e?.message || e}`;
  } finally {
    st.pingBusy = false;
    renderAll();
  }
}

async function googleLogin() {
  const res = await call("app_open_google_login", {});
  const sc = res?.structuredContent;
  if (sc?.message) { st.info = sc.message; renderAll(); setTimeout(() => { st.info = ""; renderAll(); }, 6000); }
}

async function setPriority(id, prio) {
  const p = st.snap?.providers.find((x) => x.id === id);
  if (!p) return;
  const prev = p.prio;
  p.prio = prio;
  renderAll();
  const res = await call("app_set_priority", { provider: id, priority: prio.toUpperCase() });
  if (!res || res.isError || res.structuredContent?.ok === false) {
    const cur = st.snap?.providers.find((x) => x.id === id);
    if (cur && cur.prio === prio) cur.prio = prev;
    renderAll();
  }
}

async function setOrder(order) {
  if (!st.snap) return;
  const snapRef = st.snap;
  const prevProviders = snapRef.providers.slice();
  const prevOrder = snapRef.order;
  const byId = new Map(snapRef.providers.map((x) => [x.id, x]));
  snapRef.providers = order.map((id) => byId.get(id)).filter(Boolean);
  snapRef.order = order;
  renderAll();
  const res = await call("app_set_order", { order });
  if ((!res || res.isError || res.structuredContent?.ok === false) && st.snap === snapRef) {
    snapRef.providers = prevProviders;
    snapRef.order = prevOrder;
    renderAll();
  }
}

async function projectCall(name, args) {
  st.projMenu = false;
  renderAll();
  try {
    const res = await host.call(name, args);
    if (res?.isError) { st.err = res.content?.[0]?.text || `${name} error`; return; }
    const sc = res?.structuredContent || {};
    take(res);
    if (name === "app_pick_project_folder" && sc.needsManualPath) {
      st.err = "";
      st.manualPath = { message: sc.message || "Folder picker unavailable — enter a folder path manually.", value: args.path || st.manualPath?.value || "" };
      return;
    }
    if (sc.ok === false) { st.err = sc.message || sc.error || `${name} failed`; return; }
    if (sc.cancelled) st.info = "";
    else st.manualPath = null;
    st.benchDraft = null;
  } catch (e) {
    st.err = `${name} failed: ${e?.message || e}`;
  } finally {
    renderAll();
  }
}

function submitManualPath() {
  const path = String(st.manualPath?.value || "").trim();
  if (!path) { st.err = "Enter a folder path first."; renderAll(); return; }
  projectCall("app_pick_project_folder", { path });
}

async function trustProject(trusted) {
  const pj = activeProject();
  if (!pj?.path) return;
  st.setBusy = true;
  renderAll();
  try {
    const res = await host.call("app_trust_project_commands", { path: pj.path, trusted });
    if (res?.isError) throw new Error(res.content?.[0]?.text || "error");
    take(res);
    st.setFlash = { text: trusted ? "Project commands trusted ✓" : "Project command trust revoked" };
  } catch (e) {
    st.setFlash = { err: true, text: `app_trust_project_commands failed: ${e?.message || e}` };
    st.err = st.view === "settings" ? st.err : st.setFlash.text;
  } finally {
    st.setBusy = false;
    renderAll();
  }
}

async function saveBenchmarks() {
  const pj = activeProject();
  const draft = st.benchDraft || {};
  const text = draft.text ?? (pj?.benchmarks || []).join("\n");
  const benchmarks = text.split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);
  const planFile = (draft.planFile ?? pj?.planFile ?? "").trim() || undefined;
  st.setBusy = true;
  renderAll();
  try {
    const res = await host.call("app_save_benchmarks", { path: pj?.path, benchmarks, ...(planFile ? { planFile } : {}) });
    if (res?.isError || res?.structuredContent?.ok === false) throw new Error(res?.content?.[0]?.text || res?.structuredContent?.error || "error");
    take(res);
    st.benchDraft = null;
    st.setFlash = { text: `Saved ${benchmarks.length} benchmark${benchmarks.length === 1 ? "" : "s"} to hive.md` };
  } catch (e) {
    st.setFlash = { err: true, text: `app_save_benchmarks failed: ${e?.message || e}` };
  } finally {
    st.setBusy = false;
    renderAll();
  }
}

/* ---------- inspector ---------- */
async function fetchTrail(id) {
  if (st.trailLoading.has(id) || !host.canCall()) return;
  st.trailLoading.add(id);
  renderAll();
  try {
    const res = await host.call("app_get_attempt_trail", { workerId: id });
    if (res?.isError) st.trails.set(id, { ok: false, error: res.content?.[0]?.text || "Attempt trail unavailable" });
    else st.trails.set(id, res?.structuredContent || { ok: false, error: "empty response" });
  } catch (e) {
    st.trails.set(id, { ok: false, error: `app_get_attempt_trail failed: ${e?.message || e}` });
  } finally {
    st.trailLoading.delete(id);
    renderBg();
  }
}

function toggleWorker(id) {
  if (st.prefs.inspectorMode === "drawer") {
    st.drawerId = st.drawerId === id ? null : id;
    if (st.drawerId && !st.trails.has(id)) fetchTrail(id);
  } else {
    if (st.openCards.has(id)) st.openCards.delete(id);
    else { st.openCards.add(id); if (!st.trails.has(id)) fetchTrail(id); }
  }
  renderAll();
}

async function iterateWorker(id) {
  const ui = inspUi(id);
  if (ui.iterBusy) return;
  ui.iterBusy = true;
  ui.iterMsg = "";
  renderAll();
  try {
    const args = ui.note.trim() ? { workerId: id, note: ui.note.trim() } : { workerId: id };
    const res = await host.call("app_iterate_worker", args);
    const sc = res?.structuredContent;
    if (res?.isError || sc?.ok === false) throw new Error(res?.content?.[0]?.text || sc?.error || sc?.message || "rejected");
    ui.iterMsg = sc?.message || "Iteration queued";
    ui.iterErr = false;
    ui.note = "";
    take(res);
    fetchTrail(id);
  } catch (e) {
    ui.iterMsg = `Iterate failed: ${e?.message || e}`;
    ui.iterErr = true;
  } finally {
    ui.iterBusy = false;
    renderAll();
  }
}

/* =====================================================================
   Events (delegated — regions re-render freely)
   ===================================================================== */
function onClick(e) {
  const t = e.target;
  if (st.projMenu && !t.closest(".proj-wrap, .proj-side, .proj-bar")) { st.projMenu = false; renderAll(); }
  const a = t.closest("[data-act]");
  if (!a) {
    const card = t.closest("#swarm [data-id]");
    if (card && !t.closest(".drawer, .insp, input, textarea, select")) toggleWorker(card.dataset.id);
    return;
  }
  if (a.disabled) return;
  const d = a.dataset;
  switch (d.act) {
    case "flair": setPref({ seasonFlair: !st.prefs.seasonFlair }); break;
    case "hive": enableHive(); break;
    case "proj": e.stopPropagation(); st.projMenu = !st.projMenu; renderAll(); break;
    case "proj-select": projectCall("app_select_project", { path: d.path }); break;
    case "proj-add": projectCall("app_pick_project_folder", {}); break;
    case "proj-manual-open": submitManualPath(); break;
    case "proj-manual-cancel": st.manualPath = null; renderAll(); break;
    case "settings": st.view = st.view === "settings" ? "overview" : "settings"; renderAll(); break;
    case "nav": st.view = d.view; renderAll(); window.scrollTo?.(0, 0); break;
    case "google": googleLogin(); break;
    case "ping": pingClis(); break;
    case "refresh": call("app_refresh_usage", {}); break;
    case "usage-toggle": setPref({ usageLayout: st.prefs.usageLayout === "stacked" ? "minimal" : "stacked" }); break;
    case "expand": if (!t.closest("[data-pace]")) setPref({ usageLayout: "stacked" }); break;
    case "prio": {
      e.stopPropagation();
      const p = st.snap?.providers.find((x) => x.id === d.pid);
      if (!p) break;
      const step = nextPrioPingPong(p.prio, prioDir[p.id] ?? 1);
      prioDir[p.id] = step.dir;
      setPriority(p.id, step.prio);
      break;
    }
    case "sw-toggle": st.swOpen = !st.swOpen; renderAll(); break;
    case "sw-done": st.swDoneOpen = !st.swDoneOpen; renderAll(); break;
    case "start-work":
      if (d.action === "pause") setProtocol("wind_down", "Pause Work clicked in panel");
      else startWork();
      break;
    case "proto": setProtocol(d.mode); break;
    case "clear-fails": clearFails(); break;
    case "worker": if (!t.closest(".wrow-insp")) toggleWorker(d.wid); break;
    case "board-tab":
      st.boardTab = d.tab;
      if (!st.swOpen) st.swOpen = true;
      renderAll();
      if (st.prefs.workerBoard === "cards" && a.closest(".kpi-wrap")) {
        const board = $("r-sw-board");
        board?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      }
      break;
    case "insp-close": st.drawerId = null; renderAll(); break;
    case "insp-iterate": iterateWorker(d.wid); break;
    case "insp-trail-toggle": {
      const id = a.closest("[data-insp]")?.dataset.insp;
      if (id) { const ui = inspUi(id); ui.trailOpen = !ui.trailOpen; renderAll(); }
      break;
    }
    case "insp-attempt": {
      const id = a.closest("[data-insp]")?.dataset.insp;
      if (id) {
        const ui = inspUi(id);
        const n = Number(d.n);
        ui.openAttempts.has(n) ? ui.openAttempts.delete(n) : ui.openAttempts.add(n);
        renderAll();
      }
      break;
    }
    case "set-tab": st.settingsTab = d.tab; st.setFlash = null; renderAll(); break;
    case "ui": {
      const v = d.val;
      if (st.prefs[d.key] !== v) setPref({ [d.key]: v });
      break;
    }
    case "ui-toggle": setPref({ [d.key]: !st.prefs[d.key] }); break;
    case "roles-seg": setRoles(pathPatch(d.key, d.val)); break;
    case "roles-toggle": {
      const cur = d.path.split(".").reduce((o, k) => o?.[k], st.roles);
      setRoles(pathPatch(d.path, !(cur !== false)));
      break;
    }
    case "trust": trustProject(d.val === "true"); break;
    case "trust-dismiss": {
      const pj = activeProject();
      if (pj?.path) { st.trustDismissed[pj.path] = Date.now(); saveJSON(TRUST_KEY, st.trustDismissed); }
      renderAll();
      break;
    }
    case "bench-save": saveBenchmarks(); break;
    default: break;
  }
}

function onInput(e) {
  const t = e.target;
  if (t.matches?.("[data-roles-range]")) {
    const out = document.querySelector(`[data-range-out="${CSS.escape(t.dataset.rolesRange)}"]`);
    if (out) out.textContent = fmtRange(t.dataset.fmt, t.value);
  } else if (t.matches?.("[data-board-search]")) {
    st.boardQuery = t.value;
    renderAll();
  } else if (t.matches?.("[data-note-for]")) {
    inspUi(t.dataset.noteFor).note = t.value;
  } else if (t.matches?.("[data-bench]")) {
    st.benchDraft = { ...(st.benchDraft || {}), text: t.value };
  } else if (t.matches?.("[data-planfile]")) {
    st.benchDraft = { ...(st.benchDraft || {}), planFile: t.value };
  } else if (t.matches?.("[data-manual-path]")) {
    if (st.manualPath) st.manualPath.value = t.value;
  }
}

function onChange(e) {
  const t = e.target;
  if (t.matches?.("select[data-roles]")) setRoles(pathPatch(t.dataset.roles, t.value));
  else if (t.matches?.("[data-roles-range]")) setRoles(pathPatch(t.dataset.rolesRange, Number(t.value)));
  else if (t.matches?.("[data-ui-color]")) setPref({ accent: t.value });
}

function onKey(e) {
  if (e.key === "Escape") {
    if (st.projMenu) { st.projMenu = false; renderAll(); }
    else if (st.drawerId) { st.drawerId = null; renderAll(); }
  } else if (e.key === "Enter" && e.target.matches?.("[data-note-for]")) {
    iterateWorker(e.target.dataset.noteFor);
  } else if (e.key === "Enter" && e.target.matches?.("[data-manual-path]")) {
    submitManualPath();
  }
}

function onHover(e) {
  const el = e.target.closest?.("[data-marker],[data-pill],[data-pace]");
  const id = el ? el.dataset.marker || el.dataset.pill || el.dataset.pace : null;
  if (id !== st.hovered) { st.hovered = id; applyHover(); }
}

/* drag-to-reorder (cards, pills, rail) */
let dragId = null;
function onDragStart(ev) {
  const el = ev.target.closest?.("[data-pill][draggable='true']");
  if (!el) return;
  if (ev.target.closest("button")) { ev.preventDefault(); return; }
  dragId = el.dataset.pill;
  el.classList.add("dragging");
  try { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", dragId); } catch {}
}
function onDragOver(ev) {
  const el = ev.target.closest?.("[data-pill][draggable='true']");
  if (!el || !dragId || dragId === el.dataset.pill) return;
  ev.preventDefault();
  try { ev.dataTransfer.dropEffect = "move"; } catch {}
  el.classList.add("drag-over");
}
function onDragLeave(ev) {
  const el = ev.target.closest?.("[data-pill]");
  if (el && !el.contains(ev.relatedTarget)) el.classList.remove("drag-over");
}
function onDrop(ev) {
  const el = ev.target.closest?.("[data-pill][draggable='true']");
  if (!el) return;
  ev.preventDefault();
  el.classList.remove("drag-over");
  let fromId = dragId;
  if (!fromId) { try { fromId = ev.dataTransfer.getData("text/plain"); } catch {} }
  const toId = el.dataset.pill;
  if (!fromId || !toId || fromId === toId || !st.snap?.providers) return;
  const ids = st.snap.providers.map((x) => x.id);
  const fromIdx = ids.indexOf(fromId), toIdx = ids.indexOf(toId);
  if (fromIdx < 0 || toIdx < 0) return;
  ids.splice(fromIdx, 1);
  ids.splice(toIdx, 0, fromId);
  setOrder(ids);
}
function onDragEnd() {
  dragId = null;
  document.querySelectorAll(".dragging, .drag-over").forEach((n) => n.classList.remove("dragging", "drag-over"));
}

/* 1 s tick: timers, "log Xs ago", live pill, ping cooldown — patched in place */
function tick() {
  const live = swLive();
  document.querySelectorAll("[data-sw-live]").forEach((el) => { el.classList.toggle("off", live !== "Live"); el.lastElementChild.textContent = live; });
  const ps = pingState();
  document.querySelectorAll('[data-act="ping"]').forEach((b) => { b.textContent = ps.label; b.disabled = ps.disabled; b.title = ps.title; });
  if (!st.sw?.workers) return;
  for (const w of st.sw.workers) {
    if (w.status !== "working") continue;
    const id = CSS.escape(w.id);
    const el = document.querySelector(`#swarm [data-el="${id}"]`);
    if (el) el.textContent = dur(elapsedOf(w));
    const es = document.querySelector(`#swarm [data-el-short="${id}"]`);
    if (es) es.textContent = durShort(elapsedOf(w));
    const ag = document.querySelector(`#swarm [data-ago="${id}"]`);
    if (ag) { const a = agoInfo(w); ag.textContent = a.t; ag.className = `ago ${a.c}`; }
  }
}

/* =====================================================================
   Boot
   ===================================================================== */
const snow = initSnow(document.getElementById("snow-canvas"), { enabled: false, critters: true });

document.addEventListener("click", onClick);
document.addEventListener("input", onInput);
document.addEventListener("change", onChange);
document.addEventListener("keydown", onKey);
document.addEventListener("mouseover", onHover);
document.addEventListener("mouseleave", () => { if (st.hovered) { st.hovered = null; applyHover(); } });
document.addEventListener("dragstart", onDragStart);
document.addEventListener("dragover", onDragOver);
document.addEventListener("dragleave", onDragLeave);
document.addEventListener("drop", onDrop);
document.addEventListener("dragend", onDragEnd);

function applyHostCtx(ctx) {
  if (!ctx) return;
  const de = document.documentElement;
  // NOTE: ext-apps applyDocumentTheme() writes data-theme, which is our uiPrefs theme switch — mirror instead.
  if (ctx.theme) { de.setAttribute("data-host-theme", ctx.theme); st.hostTheme = ctx.theme; applyColorScheme(); }
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function applyMockUi(ui = {}) {
  if (ui.view) st.view = ui.view;
  if (ui.settingsTab) st.settingsTab = ui.settingsTab;
  if (ui.projectMenu) st.projMenu = true;
  if (ui.boardTab) st.boardTab = ui.boardTab;
  if (ui.swDoneOpen) st.swDoneOpen = true;
  if (ui.inspect) {
    const id = ui.inspect;
    if (st.prefs.inspectorMode === "drawer") st.drawerId = id; else st.openCards.add(id);
    if (ui.trailOpen !== false) inspUi(id).trailOpen = true;
    if (MOCK?.attemptTrails?.[id]) st.trails.set(id, { ok: true, workerId: id, ...MOCK.attemptTrails[id] });
    else fetchTrail(id);
  }
}

async function boot() {
  applyPrefs(st.prefs);
  renderAll();
  if (MOCK) {
    take({ structuredContent: MOCK });
    if (MOCK.hiveEnabled != null) st.hiveEnabled = !!MOCK.hiveEnabled;
    applyMockUi(MOCK.ui || {});
    renderAll();
    setInterval(tick, 1000);
    return;
  }
  if (!app) { st.err = "Hivemind host bridge unavailable."; renderAll(); return; }
  app.ontoolresult = (res) => { take(res); renderAll(); };
  app.onhostcontextchanged = (ctx) => applyHostCtx(ctx);
  try {
    await app.connect();
  } catch (e) {
    st.err = `Could not connect to host: ${e?.message || e}`;
    renderAll();
    return;
  }
  applyHostCtx(app.getHostContext?.());
  renderAll();
  if (!st.snap) call("app_refresh_usage", {}, { quiet: true });
  pollSwarm();
  setInterval(() => { if (!st.busy && !document.hidden) refreshUsageBg(); }, USAGE_POLL_MS);
  setInterval(() => { if (!document.hidden) pollSwarm(); }, SW_POLL_MS);
  setInterval(tick, 1000);
}

boot();
