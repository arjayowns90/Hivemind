// Settings view: 3 tabs — UI & Look (16 independent controls), Roles & High Council, Pipeline & Benchmarks.
// Pure string renderer. panel.js wires every data-act / data-roles / data-roles-range element:
//   UI pills   -> app_set_ui_prefs { patch } immediately + live data-* attributes
//   Roles      -> app_set_roles_config { patch }
//   Benchmarks -> app_save_benchmarks { path, benchmarks, planFile }
//   Trust      -> app_trust_project_commands { path, trusted }
import { ACCENT_SWATCHES, modelOptions, modelLabel } from "./hive_logic.js";
import { esc } from "./inspector_view.js";

export const SETTINGS_TABS = [
  { key: "ui", label: "UI & Look", sub: "16 independent controls — customize every look, style, and layout (no presets)" },
  { key: "roles", label: "Roles & High Council", sub: "High Council seats, Quick Decision seats, Swarm roles & quota guardrails" },
  { key: "pipeline", label: "Pipeline & Benchmarks", sub: "Pipeline stages, quality gates & per-project hive.md benchmarks" },
];

const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

/* ---------- small control builders ---------- */

function seg(key, value, options, act = "ui") {
  return `<div class="seg" role="group">${options
    .map(([v, label]) => `<button type="button" class="${String(v) === String(value) ? "on" : ""}" data-act="${act}" data-key="${esc(key)}" data-val="${esc(v)}" aria-pressed="${String(v) === String(value)}">${esc(label)}</button>`)
    .join("")}</div>`;
}

function toggle(on, attrs, label = "") {
  return `<button type="button" class="toggle${on ? " on" : ""}" ${attrs} role="switch" aria-checked="${!!on}" aria-label="${esc(label)}"></button>`;
}

function row(num, title, desc, control) {
  return `<div class="ctrl-row">
    <div class="cl"><div class="ctrl-lbl">${num ? `${num}. ` : ""}${title}</div>${desc ? `<div class="ctrl-desc">${desc}</div>` : ""}</div>
    <div class="cc">${control}</div>
  </div>`;
}

function modelSelect(path, value, catalog) {
  const opts = modelOptions(value, catalog)
    .map((o) => `<option value="${esc(o.value)}"${o.value === value ? " selected" : ""}>${esc(o.label)}</option>`)
    .join("");
  return `<select class="select-box" data-roles="${esc(path)}" aria-label="${esc(path)}">${opts}</select>`;
}

export function fmtRange(kind, v) {
  const n = Number(v);
  if (kind === "reserve") return `${n}% (reserves ${100 - n}%)`;
  if (kind === "tries") return `${n} ${n === 1 ? "try" : "tries"}`;
  if (kind === "score") return `${n.toFixed(1)} / 10`;
  return `${n}%`;
}

function slider(title, path, value, { min, max, step = 1, kind = "pct" }) {
  return `<div class="slider-block">
    <div class="sh"><span>${title}</span><span class="mono" data-range-out="${esc(path)}">${esc(fmtRange(kind, value))}</span></div>
    <input class="slider" type="range" min="${min}" max="${max}" step="${step}" value="${esc(value)}" data-roles-range="${esc(path)}" data-fmt="${kind}" aria-label="${esc(title)}" />
  </div>`;
}

/* ---------- tab 1: UI & Look (16 independent controls, zero presets) ---------- */

function uiTab(p) {
  const accentIsCustom = !ACCENT_SWATCHES.includes(String(p.accent).toLowerCase());
  const swatches = `<div class="swatches">${ACCENT_SWATCHES.map(
    (c) => `<button type="button" class="swatch${String(p.accent).toLowerCase() === c ? " on" : ""}" style="background:${c}" data-act="ui" data-key="accent" data-val="${c}" title="${c}" aria-label="Accent ${c}"></button>`
  ).join("")}<input type="color" class="swatch-custom${accentIsCustom ? " on" : ""}" value="${esc(p.accent)}" data-ui-color="accent" title="Custom accent" aria-label="Custom accent color" />
    <span class="tpill mono">${esc(p.accent)}</span></div>`;

  const look = `<div class="pcard sf">
    <div class="set-section-title">Visual Look &amp; Style</div>
    <div class="set-section-sub">Transform colors, surfaces, fonts, labels, and animations independently (no presets)</div>
    ${row(1, "Color Theme / Surface", "Base canvas &amp; panel background", seg("theme", p.theme, [["default", "Default"], ["dark", "Dark"], ["light", "Light"], ["warm", "Warm"], ["ide", "IDE"]]))}
    ${row(2, "Accent Color", "Highlights, active states &amp; progress bars", swatches)}
    ${row(3, "Card &amp; Border Style", "Hairline studio vs soft elevated vs framed", seg("cardStyle", p.cardStyle, [["flat", "Flat"], ["soft", "Soft"], ["framed", "Framed"]]))}
    ${row(4, "Corner Roundness", "Radius on cards, buttons &amp; pills", seg("radius", p.radius, [["sharp", "Sharp"], ["medium", "Medium"], ["rounded", "Rounded"]]))}
    ${row(5, "Spacing &amp; Density", "Compact default packing vs airy studio", seg("density", p.density, [["compact", "Compact"], ["balanced", "Balanced"], ["spacious", "Spacious"]]))}
    ${row(6, "Typography Feel", "Technical mono accents vs clean sans", seg("typography", p.typography, [["mono", "Mono Accents"], ["sans", "Clean Sans"]]))}
    ${row(7, "Priority &amp; Protocol Labels", "BURN/FULL TILT vs Pri/Full send", seg("labels", p.labels, [["default", "BURN / FULL TILT"], ["studio", "Pri / Full send"]]))}
    ${row(8, "Season Flair (❄) &amp; Bees", "Top-left seasonal button + animated critters &amp; bees",
      `<span class="tgl-lbl">❄ Flair ${toggle(p.seasonFlair, `data-act="ui-toggle" data-key="seasonFlair"`, "Season Flair")}</span>
       <span class="tgl-lbl">🐝 Bees ${toggle(p.animatedBees, `data-act="ui-toggle" data-key="animatedBees"`, "Animated bees")}</span>`)}
  </div>`;

  const layout = `<div class="pcard sf">
    <div class="set-section-title">Layout &amp; Structure</div>
    <div class="set-section-sub">Mix any sidebar, usage-bar layout, worker table, and inspector — narrow panes auto-collapse with nothing hidden</div>
    ${row(9, "Layout Width", "Side pane vs full-width IDE pane", seg("layoutWidth", p.layoutWidth, [["side", "Side Pane"], ["full", "Full-Width"]]))}
    ${row(10, "Navigation Style", "Single-screen top bar vs left sidebar", seg("navStyle", p.navStyle, [["single", "Single Screen"], ["sidebar", "Left Sidebar"]]))}
    ${row(11, "Project Switcher", "Right of Hive Enabled vs sidebar dropdown", seg("projectSwitcher", p.projectSwitcher, [["top", "Top-Right"], ["sidebar", "Sidebar"]]))}
    ${row(12, "AI Usage Bars Layout", "Stacked 7d/5h + cards, Minimal, Rail, or Own Page", seg("usageLayout", p.usageLayout, [["stacked", "Stacked 7d/5h"], ["minimal", "Minimal"], ["rail", "Rail"], ["page", "Own Page"]]))}
    ${row(13, "Wave Header &amp; KPIs", "Standard wave box vs progress + 4 KPIs", seg("waveHeader", p.waveHeader, [["box", "Wave Box"], ["kpi", "KPI Cards"]]))}
    ${row(14, "Worker Board Style", "Buzzing/Finished cards vs filterable table", seg("workerBoard", p.workerBoard, [["cards", "Bee Cards"], ["table", "Table"]]))}
    ${row(15, "Worker Inspector", "Expand inline vs slide-over right drawer", seg("inspectorMode", p.inspectorMode, [["inline", "Inline"], ["drawer", "Slide-Over"]]))}
    <div class="note-box"><b>Zero-Loss Narrow Collapse:</b> When the panel is dragged narrower, nothing is hidden — every button, shortcut, usage bar, and card stays with the exact same look and stacks cleanly.</div>
  </div>`;

  return `<div class="set-grid-2">${look}${layout}</div>`;
}

/* ---------- tab 2: Roles & High Council ---------- */

function rolesTab(rc, catalog) {
  const hc = rc.highCouncil || {};
  const qd = rc.quickDecision || {};
  const sr = rc.swarmRoles || {};
  const council = `<div class="pcard sf">
    <div class="set-section-title">High Council Settings (3-Round Read-Only Debate)</div>
    <div class="set-section-sub">Choose the exact model &amp; effort for every High Council seat</div>
    ${row("", "Round 1 &amp; 3 — Lead Planner / Decider", "Plans in R1, accepts/rejects pushback &amp; decides in R3", modelSelect("highCouncil.lead", hc.lead, catalog))}
    ${row("", "Round 2 — Pushback Seat A", "Attacks claims &amp; surfaces missing risks in parallel", modelSelect("highCouncil.pushbackA", hc.pushbackA, catalog))}
    ${row("", "Round 2 — Pushback Seat B", "Cross-provider counter-proposals via Antigravity Swarm", modelSelect("highCouncil.pushbackB", hc.pushbackB, catalog))}
    <div class="set-section-title" style="margin-top:14px">Quick Decision Settings (1 Parallel Round)</div>
    <div class="set-section-sub">Fast 3-AI consensus check when full 3 rounds aren't needed</div>
    ${row("", "Claude Seat", "", modelSelect("quickDecision.claudeSeat", qd.claudeSeat, catalog))}
    ${row("", "Codex / GPT Seat", "", modelSelect("quickDecision.codexSeat", qd.codexSeat, catalog))}
    ${row("", "Gemini Seat", "", modelSelect("quickDecision.geminiSeat", qd.geminiSeat, catalog))}
  </div>`;

  const swarm = `<div class="pcard sf">
    <div class="set-section-title">Swarm Roles &amp; Routing Guardrails</div>
    <div class="set-section-sub">Configure every Hivemind worker, Queen Bee, reserve &amp; failover rule</div>
    ${row("", "Queen Bee (Read-Only Reviewer)", "Plans, budgets quotas &amp; signs off waves", modelSelect("swarmRoles.queenBee", sr.queenBee, catalog))}
    ${row("", `Acting Queen Fallback (≥ ${esc(sr.hardQuotaCapPct ?? 98)}%)`, "Takes over review if the Queen's 5h window hits the cap", modelSelect("swarmRoles.actingQueenFallback", sr.actingQueenFallback, catalog))}
    ${row("", "Default Worker Effort", "Applies to autonomous workers (override with /h)", seg("swarmRoles.defaultWorkerEffort", sr.defaultWorkerEffort, [["low", "Low"], ["medium", "Medium"], ["high", "High"]], "roles-seg"))}
    ${row("", "Codex Lightning Mode", "Priority tier on heavy tasks / BURN headroom", seg("swarmRoles.codexLightning", sr.codexLightning, [["off", "Off"], ["queen_decides", "Queen Decides"], ["burn_only", "BURN Only"]], "roles-seg"))}
    <div style="margin-top:10px;padding-top:2px;border-top:1px solid var(--border)">
      ${slider("Claude 5h Queen Reserve Cutoff", "swarmRoles.claudeQueenReservePct", sr.claudeQueenReservePct ?? 85, { min: 50, max: 95, kind: "reserve" })}
      ${slider("Hard Auto-Skip Quota Cap", "swarmRoles.hardQuotaCapPct", sr.hardQuotaCapPct ?? 98, { min: 85, max: 100, kind: "pct" })}
    </div>
    <div style="margin-top:8px">${row("", "Auto-Schedule Reset Wakeup Timer", "Resume queued work automatically 2m after quota resets",
      toggle(sr.autoResetWakeup !== false, `data-act="roles-toggle" data-path="swarmRoles.autoResetWakeup"`, "Auto-Schedule Reset Wakeup"))}</div>
  </div>`;
  return `<div class="set-grid-2">${council}${swarm}</div>`;
}

/* ---------- shared: trust command list + manual project path ---------- */

/** Exact custom commands from hive.md, shown before the user approves them. */
export function trustCommandsHTML(commands) {
  const list = Array.isArray(commands) ? commands : [];
  if (!list.length) return "";
  return `<ul class="trust-cmds">${list.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ul>`;
}

/** Inline folder-path fallback when the OS folder picker is unavailable (no zenity/kdialog, SSH, WSL). */
export function manualPathHTML(mp, busy) {
  if (!mp) return "";
  return `<div class="info manual-path-box">
    <div>${esc(mp.message || "Folder picker unavailable — enter a folder path manually.")}</div>
    <div class="manual-path">
      <input type="text" class="search-box" data-manual-path data-fk="manual-proj-path" value="${esc(mp.value || "")}" placeholder="/path/to/project" aria-label="Project folder path" spellcheck="false" autocomplete="off" />
      <button type="button" class="btn sm primary" data-act="proj-manual-open" ${busy ? "disabled" : ""}>Open Folder</button>
      <button type="button" class="btn sm" data-act="proj-manual-cancel">Cancel</button>
    </div>
  </div>`;
}

/* ---------- tab 3: Pipeline & Benchmarks ---------- */

function pipelineTab(rc, project, draft, busy) {
  const pl = rc.pipeline || {};
  const sr = rc.swarmRoles || {};
  const queen = modelLabel(sr.queenBee, { short: true });
  const audit = modelLabel(rc.highCouncil?.pushbackB, { short: true }).replace(/ \(.*\)$/, "");
  const stages = [
    ["fastBuilder", "Fast Builder (Self-Loop)", "Auto Worker Pool", "Runs initial implementation and self-review passes"],
    ["autoEscalation", "Auto-Escalation", "Stronger Model", "Delegates automatically when retries exceed max tries"],
    ["secondOpinion", "2nd-Opinion Reviewer", audit || "Cross-model", "Cross-model read-only audit before final sign-off"],
    ["queenSignOff", "Queen Bee Sign-Off", queen, "Final orchestrator verification &amp; wave approval"],
  ];
  const stageCard = `<div class="pcard sf">
    <div class="set-section-title">Active Pipeline Stages</div>
    <div class="set-section-sub">Toggle stages on or off — Overview KPIs and routing update immediately</div>
    ${stages
      .map(([key, title, badge, desc]) =>
        `<div class="ctrl-row">
          <div class="cl"><div class="row" style="justify-content:flex-start;gap:8px"><span class="ctrl-lbl">${title}</span><span class="tpill">${esc(badge)}</span></div><div class="ctrl-desc">${desc}</div></div>
          <div class="cc">${toggle(pl[key] !== false, `data-act="roles-toggle" data-path="pipeline.${key}"`, title)}</div>
        </div>`)
      .join("")}
  </div>`;

  const hasProject = !!project?.path;
  const trusted = project?.trustedCommands === true;
  const benchText = draft?.text ?? (Array.isArray(project?.benchmarks) ? project.benchmarks.join("\n") : "");
  const planFile = draft?.planFile ?? (project?.planFile || "planned.md");
  const cmds = Array.isArray(project?.customCommands) ? project.customCommands : [];
  const trust = hasProject
    ? `<div class="bb-row">
        <span>Custom test/build commands in <code>hive.md</code>: ${trusted ? `<span class="tpill ok">trusted ✓</span>` : `<span class="tpill warn">not trusted</span>`}</span>
        <button type="button" class="btn sm${trusted ? "" : " primary"}" data-act="trust" data-val="${trusted ? "false" : "true"}" ${busy ? "disabled" : ""}>${trusted ? "Revoke trust" : "Trust commands"}</button>
      </div>
      ${cmds.length ? trustCommandsHTML(cmds) : `<div class="muted" style="font-size:11.5px">No custom commands defined in <code>hive.md</code>.</div>`}`
    : "";
  const bench = `<div class="pcard sf">
    <div class="set-section-title">Quality Gate Thresholds &amp; Project Benchmarks (hive.md)</div>
    <div class="set-section-sub">Saved per project in <code>hive.md</code> (never overwrites <code>${esc(project?.planFile || "planned.md")}</code>)</div>
    ${slider("Max Self-Loop Tries Before Escalation", "pipeline.maxSelfLoopTries", pl.maxSelfLoopTries ?? 3, { min: 1, max: 10, kind: "tries" })}
    ${slider("Target Quality Score", "pipeline.targetQualityScore", Number(pl.targetQualityScore ?? 9).toFixed(1), { min: 5, max: 10, step: 0.1, kind: "score" })}
    <div class="bench-box">
      <div style="font-weight:700">Active Project Benchmarks (hive.md)</div>
      ${hasProject
        ? `<div class="muted" style="overflow-wrap:anywhere">📁 ${esc(project.name || project.path)} · <span class="mono">${esc(project.hiveMdPath || "hive.md")}</span></div>
           <label class="bb-row"><span>Plan file</span><input type="text" data-planfile data-fk="planfile" value="${esc(planFile)}" style="flex:1 1 140px;min-width:0" /></label>
           <textarea data-bench data-fk="bench" placeholder="One benchmark per line, e.g.&#10;Visual gate: close-up proof renders required before deploy&#10;Smoke test: npm test">${esc(benchText)}</textarea>
           <div class="bb-row"><span class="muted">One benchmark per line</span>
             <button type="button" class="btn sm primary" data-act="bench-save" ${busy ? "disabled" : ""}>${busy ? "Saving…" : "Save to hive.md"}</button></div>
           ${trust}`
        : `<div class="muted">No project folder selected yet. Use <b>📁 Project Folder</b> to pick one — <code>hive.md</code> is created automatically.</div>
           <div><button type="button" class="btn sm primary" data-act="proj-add">+ Add Project Folder</button></div>`}
    </div>
  </div>`;
  return `<div class="set-grid-2">${stageCard}${bench}</div>`;
}

/**
 * @param {object} o { tab, uiPrefs, rolesConfig, project, draft, busy, flash, single }
 */
export function renderSettings({ tab = "ui", uiPrefs, rolesConfig, project, catalog, draft, busy, flash, single }) {
  const t = SETTINGS_TABS.find((x) => x.key === tab) || SETTINGS_TABS[0];
  const head = `<div class="main-head${single ? " view-head" : ""}">
    <div style="min-width:0">
      <div class="row" style="justify-content:flex-start;gap:8px">
        ${single ? `<button type="button" class="chip" data-act="nav" data-view="overview">← Overview</button>` : ""}
        <span style="font-size:18px;font-weight:800">Settings</span>
      </div>
      <div class="muted" style="font-size:12px">${esc(t.sub)}</div>
    </div>
    <div class="seg set-tabs" role="tablist">${SETTINGS_TABS.map(
      (x) => `<button type="button" role="tab" class="${x.key === t.key ? "on" : ""}" data-act="set-tab" data-tab="${x.key}" aria-selected="${x.key === t.key}">${esc(x.label)}</button>`
    ).join("")}</div>
  </div>`;
  const body = t.key === "roles" ? rolesTab(rolesConfig, catalog) : t.key === "pipeline" ? pipelineTab(rolesConfig, project, draft, busy) : uiTab(uiPrefs);
  const msg = flash ? `<div class="${flash.err ? "err" : "info"}">${esc(flash.text)}</div>` : "";
  return `<section class="settings" data-settings-tab="${t.key}">${head}${msg}${body}</section>`;
}

export { get as getPath };
