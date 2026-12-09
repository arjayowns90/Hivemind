// Pure Hivemind panel logic (no DOM, no Node APIs) — bundled into panel.js and unit-testable from Node.

export const PROTO_TAG = { full_tilt: "FULL TILT", normal: "NORMAL", wind_down: "WIND DOWN", end_now: "END NOW" };
export const RUN_PROTOCOLS = ["full_tilt", "normal"];
export const PROTOCOLS = ["full_tilt", "normal", "wind_down", "end_now"];

/* ------------------------------------------------------------------ */
/* Defaults (mirrors the shared backend contract)                      */
/* ------------------------------------------------------------------ */

export const DEFAULT_UI_PREFS = Object.freeze({
  schemaVersion: 1,
  theme: "default",
  accent: "#eab308",
  cardStyle: "soft",
  radius: "medium",
  density: "compact",
  typography: "mono",
  labels: "default",
  seasonFlair: false,
  animatedBees: true,
  layoutWidth: "side",
  navStyle: "single",
  projectSwitcher: "top",
  usageLayout: "stacked",
  waveHeader: "box",
  workerBoard: "cards",
  inspectorMode: "inline",
});

export const UI_PREF_CHOICES = Object.freeze({
  theme: ["default", "dark", "light", "warm", "ide"],
  cardStyle: ["flat", "soft", "framed"],
  radius: ["sharp", "medium", "rounded"],
  density: ["compact", "balanced", "spacious"],
  typography: ["mono", "sans"],
  labels: ["default", "studio"],
  layoutWidth: ["side", "full"],
  navStyle: ["single", "sidebar"],
  projectSwitcher: ["top", "sidebar"],
  usageLayout: ["stacked", "minimal", "rail", "page"],
  waveHeader: ["box", "kpi"],
  workerBoard: ["cards", "table"],
  inspectorMode: ["inline", "drawer"],
});

export const ACCENT_SWATCHES = ["#eab308", "#f59e0b", "#3b82f6", "#22c55e", "#a855f7", "#f43f5e", "#14b8a6"];

export const DEFAULT_ROLES_CONFIG = Object.freeze({
  schemaVersion: 1,
  highCouncil: { lead: "fable-5.2-high", pushbackA: "gpt-6.2-astra-high", pushbackB: "gemini-4-neon-high" },
  quickDecision: {
    claudeSeat: "claude-sonnet-5.5-medium",
    codexSeat: "gpt-6.2-sol-medium",
    geminiSeat: "gemini-4-hydrogen-medium",
  },
  swarmRoles: {
    queenBee: "fable-5.2-high",
    actingQueenFallback: "gpt-6.2-astra-high",
    defaultWorkerEffort: "medium",
    codexLightning: "queen_decides",
    claudeQueenReservePct: 85,
    hardQuotaCapPct: 98,
    autoResetWakeup: true,
  },
  pipeline: {
    fastBuilder: true,
    autoEscalation: true,
    secondOpinion: false,
    queenSignOff: true,
    maxSelfLoopTries: 3,
    targetQualityScore: 9.0,
  },
});

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** Deep merge (objects only; arrays and scalars replace). Never mutates inputs. */
export function deepMerge(base, patch) {
  if (!isObj(patch)) return patch === undefined ? base : patch;
  const out = isObj(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  return out;
}

/** Normalize uiPrefs: unknown enum values fall back to defaults so the DOM never gets an unstyled data-* value. */
export function normalizeUiPrefs(raw) {
  const p = { ...DEFAULT_UI_PREFS, ...(isObj(raw) ? raw : {}) };
  for (const [k, choices] of Object.entries(UI_PREF_CHOICES)) {
    if (!choices.includes(p[k])) p[k] = DEFAULT_UI_PREFS[k];
  }
  if (typeof p.accent !== "string" || !/^#[0-9a-f]{3,8}$/i.test(p.accent)) p.accent = DEFAULT_UI_PREFS.accent;
  p.seasonFlair = !!p.seasonFlair;
  p.animatedBees = p.animatedBees !== false;
  return p;
}

export function normalizeRolesConfig(raw) {
  return deepMerge(DEFAULT_ROLES_CONFIG, isObj(raw) ? raw : {});
}

/** data-* attributes applied to <html> for a given uiPrefs object. */
export function uiPrefAttrs(prefs) {
  const p = normalizeUiPrefs(prefs);
  return {
    "data-theme": p.theme,
    "data-accent": p.accent,
    "data-cards": p.cardStyle,
    "data-radius": p.radius,
    "data-density": p.density,
    "data-typo": p.typography,
    "data-labels": p.labels,
    "data-width": p.layoutWidth,
    "data-nav": p.navStyle,
    "data-switcher": p.projectSwitcher,
    "data-usage-layout": p.usageLayout,
    "data-wave-header": p.waveHeader,
    "data-board": p.workerBoard,
    "data-inspector": p.inspectorMode,
    "data-flair": p.seasonFlair ? "on" : "off",
    "data-bees": p.animatedBees ? "on" : "off",
  };
}

/* ------------------------------------------------------------------ */
/* Label vocabulary: "default" (BURN / FULL TILT) vs "studio" (Pri / Full send) */
/* ------------------------------------------------------------------ */

const VOCAB = {
  default: {
    prio: { burn: "BURN", normal: "NORMAL", save: "SAVE" },
    proto: { full_tilt: "⚡ FULL TILT", normal: "🚶 NORMAL", wind_down: "🌙 WIND DOWN", end_now: "⛔ END NOW" },
    tag: { full_tilt: "FULL TILT", normal: "NORMAL", wind_down: "WIND DOWN", end_now: "END NOW" },
    start: "▶ START WORK",
    starting: "▶ STARTING…",
    pause: "⏸ PAUSE WORK",
  },
  studio: {
    prio: { burn: "Pri", normal: "Norm", save: "Save" },
    proto: { full_tilt: "Full send", normal: "Steady", wind_down: "Wind down", end_now: "End now" },
    tag: { full_tilt: "Full send", normal: "Steady", wind_down: "Wind down", end_now: "End now" },
    start: "▶ Start work",
    starting: "▶ Starting…",
    pause: "⏸ Pause work",
  },
};

export function vocab(labels) {
  return VOCAB[labels] || VOCAB.default;
}

export function prioLabel(prio, labels) {
  return vocab(labels).prio[prio] || String(prio || "").toUpperCase();
}

export function protoLabel(mode, labels) {
  return vocab(labels).proto[mode] || vocab(labels).proto.full_tilt;
}

export function protoTag(mode, labels) {
  return vocab(labels).tag[mode] || vocab(labels).tag.full_tilt;
}

/* ------------------------------------------------------------------ */
/* Protocol + priority helpers                                          */
/* ------------------------------------------------------------------ */

/** Display path of the active project's plan file (no hardcoded project). */
export function planFilePath(project) {
  if (!project) return "planned.md";
  const plan = project.planFile || "planned.md";
  if (!project.path) return plan;
  if (/^([a-z]:)?[\\/]/i.test(plan)) return plan;
  const sep = project.path.includes("\\") ? "\\" : "/";
  return `${project.path.replace(/[\\/]+$/, "")}${sep}${plan}`;
}

/**
 * START WORK <-> PAUSE WORK toggle.
 * - Bees buzzing (working > 0) under a running protocol (full_tilt|normal) -> PAUSE WORK (sets wind_down).
 * - Otherwise -> START WORK (resumes lastRunProtocol, default full_tilt).
 */
export function workButton(protocol, working, lastRunProtocol, opts = {}) {
  const v = vocab(opts.labels);
  const running = RUN_PROTOCOLS.includes(protocol || "full_tilt");
  if ((Number(working) || 0) > 0 && running) {
    return {
      action: "pause", mode: "wind_down", label: v.pause, cls: "pause_work",
      title: "Pause Work: switch to WIND DOWN — active bees finish cleanly, nothing new launches",
    };
  }
  const resume = RUN_PROTOCOLS.includes(lastRunProtocol) ? lastRunProtocol : "full_tilt";
  const plan = opts.project ? planFilePath(opts.project) : "the active project's plan file";
  return {
    action: "start", mode: resume, label: v.start, cls: "start_work",
    title: `Start Work: set ${PROTO_TAG[resume]} and tell the active chat to kick off ${plan}`,
  };
}

/** Chat message sent by START WORK (project-aware, zero hardcoded paths). */
export function startWorkMessage(mode, project) {
  const plan = planFilePath(project);
  const pace = mode === "normal" ? "steady sequential pace, respect the pace line" : "parallel fan-out across independent tasks";
  return `/hive — Start work on ${plan} now (${PROTO_TAG[mode] || PROTO_TAG.full_tilt} — ${pace}; obey Hivemind switches and Queen Bee sign-off).`;
}

/**
 * Ping-pong priority cycle: Save -> Normal -> Burn -> Normal -> Save -> Normal -> Burn ...
 * Tracks per-provider direction (+1 toward burn, -1 toward save) so Burn never wraps straight to Save.
 */
export function nextPrioPingPong(cur, dir = 1) {
  if (cur === "save") return { prio: "normal", dir: 1 };
  if (cur === "burn") return { prio: "normal", dir: -1 };
  return dir < 0 ? { prio: "save", dir: 1 } : { prio: "burn", dir: -1 };
}

/** Live wave banner text from swarm.planned (plan file); falls back to the stored swarm title/goal/wave. */
export function waveBanner(s) {
  const p = s?.planned;
  const hive = s?.title || (s?.project?.name ? `${s.project.name} Hive` : "CLI Swarm");
  const planName = s?.project?.planFile || "planned.md";
  if (p?.ok && p.title) {
    return { title: hive, goal: p.title, goalTip: p.header || p.title, wave: `${p.done}/${p.total} done`, live: true };
  }
  if (p?.ok && p.allDone) {
    return { title: hive, goal: `${planName} — all waves done ✔`, goalTip: "", wave: "", live: true };
  }
  return { title: hive, goal: s?.goal || "", goalTip: s?.goal || "", wave: s?.wave || "", live: false };
}

/* ------------------------------------------------------------------ */
/* Model catalog for Roles & High Council dropdowns                     */
/* ------------------------------------------------------------------ */

export const MODEL_FAMILIES = [
  { base: "fable-5.2", label: "Claude Fable 5.2", short: "Fable 5.2", provider: "fable" },
  { base: "claude-opus-5.5", label: "Claude Opus 5.5", short: "Opus 5.5", provider: "claude" },
  { base: "claude-sonnet-5.5", label: "Claude Sonnet 5.5", short: "Sonnet 5.5", provider: "claude" },
  { base: "gclaude-opus-5.5", label: "Google Opus 5.5 (built-in)", short: "G-Opus 5.5", provider: "gclaude" },
  { base: "gpt-6.2-astra", label: "GPT-6.2 Astra", short: "Astra 6.2", provider: "codex" },
  { base: "gpt-6.2-sol", label: "GPT-6.2 Sol", short: "Sol 6.2", provider: "codex" },
  { base: "gemini-4-neon", label: "Gemini 4 Neon", short: "Neon 4", provider: "gemini" },
  { base: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", short: "Hydrogen 4", provider: "gemini" },
];
export const EFFORTS = ["low", "medium", "high", "xhigh"];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

/** Parse "fable-5.2-high" -> { family, effort }. Unknown ids keep a readable label. */
export function parseModelId(id) {
  const str = String(id || "");
  const m = /^(.*)-(low|medium|high)$/.exec(str);
  const base = m ? m[1] : str;
  const effort = m ? m[2] : null;
  const family = MODEL_FAMILIES.find((f) => f.base === base) || null;
  return { id: str, base, effort, family };
}

export function modelLabel(id, { short = false } = {}) {
  const { base, effort, family } = parseModelId(id);
  const name = family ? (short ? family.short : family.label) : base || "—";
  return effort ? `${name} (${cap(effort)})` : name;
}

/** Options for a model <select>; `extra` keeps any unknown current value selectable. */
export function modelOptions(current, catalog) {
  const fams = Array.isArray(catalog) && catalog.length ? catalog : MODEL_FAMILIES;
  const opts = [];
  for (const f of fams) for (const e of EFFORTS) opts.push({ value: `${f.base}-${e}`, label: `${f.label} (${cap(e)})` });
  if (current && !opts.some((o) => o.value === current)) opts.unshift({ value: current, label: modelLabel(current) });
  return opts;
}

/* ------------------------------------------------------------------ */
/* Stage / attempt trail helpers                                        */
/* ------------------------------------------------------------------ */

export const STAGES = [
  { key: "fastBuilder", num: "01", label: "Fast Builder", aliases: ["fast_builder", "builder", "fast"] },
  { key: "autoEscalation", num: "02", label: "Auto-Escalation", aliases: ["auto_escalation", "escalation"] },
  { key: "secondOpinion", num: "03", label: "2nd-Opinion Audit", aliases: ["second_opinion", "audit", "review"] },
  { key: "queenSignOff", num: "04", label: "Queen Sign-Off", aliases: ["queen_sign_off", "queen", "signoff"] },
];

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function fmtScore(score) {
  const n = num(score);
  return n == null ? "—" : `${n.toFixed(1)}/10`;
}

function pickStage(stages, def, idx) {
  if (Array.isArray(stages)) {
    return (
      stages.find((s) => [def.key, ...def.aliases].includes(String(s?.key || s?.id || s?.stage || "").replace(/[-\s]/g, "_")) ||
        [def.key, ...def.aliases].includes(s?.key || s?.id || s?.stage)) ||
      stages.find((s) => String(s?.num || s?.index) === def.num || Number(s?.num || s?.index) === idx + 1) ||
      null
    );
  }
  if (isObj(stages)) {
    for (const k of [def.key, ...def.aliases]) if (stages[k] != null) return isObj(stages[k]) ? stages[k] : { status: stages[k] };
  }
  return null;
}

/**
 * Normalize attempt-trail stages into the fixed 4-stage list.
 * Each row: { key, num, label, enabled, status, statusLabel, score, scoreText, badge, tone }
 */
export function normalizeStages(stages, pipeline = DEFAULT_ROLES_CONFIG.pipeline, attempts = []) {
  const tries = Array.isArray(attempts) ? attempts.length : 0;
  const maxTries = num(pipeline?.maxSelfLoopTries) || 3;
  return STAGES.map((def, idx) => {
    const raw = pickStage(stages, def, idx) || {};
    const enabled = pipeline?.[def.key] !== false;
    const status = String(raw.status || (enabled ? "pending" : "off")).toLowerCase();
    const score = num(raw.score);
    let badge = raw.badge || raw.model || "";
    if (def.key === "fastBuilder") {
      const t = num(raw.try) || num(raw.attempt) || (tries || null);
      const m = num(raw.maxTries) || maxTries;
      if (t) badge = `Try ${t}/${m}`;
    }
    const statusLabel = !enabled
      ? "Off"
      : status === "skipped" ? "Skipped"
      : status === "reviewing" || status === "running" || status === "working" ? (def.key === "queenSignOff" ? "Reviewing…" : "Running…")
      : status === "failed" || status === "rejected" ? "Failed"
      : status === "passed" || status === "approved" || status === "done" ? "Passed"
      : status === "pending" ? "Pending"
      : cap(status);
    const tone = !enabled || status === "skipped" || status === "pending" ? "muted"
      : status === "failed" || status === "rejected" ? "bad"
      : status === "reviewing" || status === "running" || status === "working" ? "rev"
      : "ok";
    return {
      key: def.key, num: def.num, label: def.label, enabled, status, statusLabel,
      score, scoreText: fmtScore(score), badge: badge ? String(badge) : "", tone,
      note: raw.note || raw.summary || "",
    };
  });
}

/** Normalize attempts -> [{ n, total, label, score, scoreText, best, output }] */
export function normalizeAttempts(attempts, pipeline = DEFAULT_ROLES_CONFIG.pipeline) {
  const list = Array.isArray(attempts) ? attempts : [];
  const total = Math.max(list.length, num(pipeline?.maxSelfLoopTries) || 0) || list.length;
  const scores = list.map((a) => num(a?.score));
  const best = scores.reduce((m, s) => (s != null && (m == null || s > m) ? s : m), null);
  const target = num(pipeline?.targetQualityScore);
  return list.map((a, i) => {
    const n = num(a?.try) || num(a?.n) || num(a?.attempt) || i + 1;
    const score = num(a?.score);
    return {
      n,
      total: num(a?.total) || num(a?.maxTries) || total,
      label: String(a?.label || a?.title || a?.summary || a?.note || (a?.ok ? "Passed" : "Attempt")),
      score,
      scoreText: fmtScore(score),
      best: score != null && score === best,
      passed: score != null && target != null ? score >= target : !!a?.ok,
      model: a?.model || "",
      output: String(a?.output || a?.completion || a?.log || ""),
      at: a?.at || a?.endedAt || a?.startedAt || "",
    };
  });
}

/** Normalize verdict / audit blocks -> { status, model, text, score, scoreText } */
export function normalizeVerdict(v) {
  if (v == null || v === "") return null;
  if (typeof v === "string") return { status: "", model: "", text: v, score: null, scoreText: "—" };
  const score = num(v.score);
  return {
    status: String(v.status || v.decision || v.verdict || ""),
    model: String(v.model || v.reviewer || ""),
    text: String(v.text || v.summary || v.note || v.reason || ""),
    score,
    scoreText: fmtScore(score),
  };
}

export function normalizeCompletion(c) {
  if (c == null) return "";
  if (typeof c === "string") return c;
  return String(c.text || c.summary || c.output || "");
}

/** Full attempt-trail payload normalizer (app_get_attempt_trail). */
export function normalizeTrail(res, pipeline) {
  const attempts = normalizeAttempts(res?.attempts, pipeline);
  return {
    ok: res?.ok !== false,
    workerId: res?.workerId || "",
    stages: normalizeStages(res?.stages, pipeline, res?.attempts),
    verdict: normalizeVerdict(res?.verdict),
    audit: normalizeVerdict(res?.audit),
    attempts,
    completion: normalizeCompletion(res?.completion),
    error: res?.error || "",
  };
}

/* ------------------------------------------------------------------ */
/* Worker board helpers (table view + KPIs)                             */
/* ------------------------------------------------------------------ */

/** Board status for the table: working | reviewing | escalated | verified | queued | failed | stopped */
export function boardStatus(w) {
  const st = String(w?.status || "");
  const stage = String(w?.stage || "").toLowerCase();
  if (st === "working" && (w?.reviewing || /review|audit|queen|sign/.test(stage))) return "reviewing";
  if (st === "working" && (w?.escalated || /escalat/.test(stage))) return "escalated";
  if (st === "done") return w?.escalated ? "escalated" : "verified";
  return st || "queued";
}

export const BOARD_TABS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "reviewing", label: "Reviewing" },
  { key: "escalated", label: "Escalated" },
  { key: "verified", label: "Verified" },
];

export function boardFilter(workers, tab, query) {
  const q = String(query || "").trim().toLowerCase();
  return (workers || []).filter((w) => {
    const bs = boardStatus(w);
    const okTab = tab === "all" || !tab
      ? true
      : tab === "active" ? w.status === "working" || w.status === "queued"
      : bs === tab;
    if (!okTab) return false;
    if (!q) return true;
    return `${w.id} ${w.name || ""} ${w.role || ""} ${w.model || ""}`.toLowerCase().includes(q);
  });
}

/** Wave KPIs: prefers server-provided swarm.kpis, else derives from worker fields. */
export function waveKpis(s, pipeline = DEFAULT_ROLES_CONFIG.pipeline) {
  const workers = s?.workers || [];
  const k = s?.kpis || {};
  const avg = (vals) => {
    const v = vals.filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const sc = (w, key) => num(w?.scores?.[key] ?? w?.[`${key}Score`]);
  const reviewAvg = num(k.reviewAvg) ?? avg(workers.map((w) => sc(w, "audit") ?? sc(w, "secondOpinion")));
  const queenScore = num(k.queenScore) ?? avg(workers.map((w) => sc(w, "queen")));
  const done = workers.filter((w) => w.status === "done");
  const escalated = num(k.escalated) ?? workers.filter((w) => w.escalated).length;
  const fastPassed = num(k.fastPassed) ?? done.filter((w) => !w.escalated).length;
  return [
    { key: "review", label: "2nd Review Avg", value: pipeline?.secondOpinion === false ? "Off" : reviewAvg == null ? "—" : reviewAvg.toFixed(1), unit: pipeline?.secondOpinion === false || reviewAvg == null ? "" : "/10" },
    { key: "queen", label: "Queen Sign-Off", value: pipeline?.queenSignOff === false ? "Off" : queenScore == null ? "—" : queenScore.toFixed(1), unit: pipeline?.queenSignOff === false || queenScore == null ? "" : "/10" },
    { key: "fast", label: "Fast Passed", value: pipeline?.fastBuilder === false ? "Off" : String(fastPassed), unit: "" },
    { key: "esc", label: "Escalated", value: pipeline?.autoEscalation === false ? "Off" : String(escalated), unit: "" },
  ];
}

/** Progress summary for the KPI wave header. */
export function waveProgress(s) {
  const c = s?.counts || { total: 0, done: 0, working: 0, failed: 0 };
  const p = s?.planned;
  const total = p?.ok && p.total ? p.total : c.total;
  const done = p?.ok && p.total ? p.done : c.done;
  const pct = total ? (done / total) * 100 : 0;
  return { total, done, pct, working: c.working || 0, failed: c.failed || 0, queued: c.queued || 0 };
}
