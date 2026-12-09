// Worker & Review Inspector — rendered either inline (inside a bee card / table row) or as a slide-over right drawer.
// Pure string renderer: panel.js owns state, data fetching (app_get_attempt_trail) and click handling via data-act.
import { normalizeTrail, modelLabel, fmtScore } from "./hive_logic.js";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const STATUS_TAG = {
  working: ["work", "Working"],
  queued: ["muted", "Queued"],
  done: ["done", "Verified"],
  failed: ["bad", "Failed"],
  stopped: ["muted", "Stopped"],
};

function stageRow(st) {
  const badge = st.badge ? `<span class="tpill">${esc(st.badge)}</span>` : "";
  const status = st.status === "passed" || st.status === "done" || st.status === "approved" || (st.score != null && st.status !== "reviewing")
    ? ""
    : st.tone === "rev"
      ? `<span class="st-tag rev">${esc(st.statusLabel)}</span>`
      : st.tone === "bad"
        ? `<span class="st-tag bad">${esc(st.statusLabel)}</span>`
        : `<span class="muted">${esc(st.statusLabel)}</span>`;
  const sc = st.score != null ? `<span class="sc">${esc(st.scoreText)}</span>` : `<span class="sc muted">—</span>`;
  return `<div class="stage-row${st.enabled ? "" : " off"}" title="${esc(st.note || st.label)}">
    <span class="sl"><b class="mono">${st.num}</b> ${esc(st.label)} ${badge} ${status}</span>${sc}
  </div>`;
}

function verdictBox(title, v, { cls = "", fallbackModel = "", offText = "", disabled = false } = {}) {
  if (!v && !offText) return "";
  if (!v) {
    const tag = disabled ? "Off" : "Pending";
    return `<div class="verdict-box ${cls}"><div class="vh"><b style="font-size:12.5px">${esc(title)}</b><span class="tpill">${tag}</span></div>
      <div class="vt muted">${esc(offText)}</div></div>`;
  }
  const model = v.model ? modelLabel(v.model, { short: true }) : fallbackModel;
  const st = v.status ? `${model ? `${model} · ` : ""}${v.status}` : model;
  const pillCls = /reject|fail/i.test(v.status) ? "bad" : /approv|pass|sign/i.test(v.status) ? "ok" : "warn";
  return `<div class="verdict-box ${cls}">
    <div class="vh"><b style="font-size:12.5px">${esc(title)}</b>
      <span class="row nw" style="gap:6px">${v.score != null ? `<span class="mono" style="font-weight:700">${esc(v.scoreText)}</span>` : ""}${st ? `<span class="tpill ${pillCls}">${esc(st)}</span>` : ""}</span></div>
    <div class="vt muted">${esc(v.text || "No notes yet.")}</div>
  </div>`;
}

function attemptTrail(trail, ui) {
  const n = trail.attempts.length;
  const total = n ? trail.attempts[n - 1].total : 0;
  const open = !!ui.trailOpen;
  const items = trail.attempts
    .map((a) => {
      const aOpen = ui.openAttempts?.has(a.n);
      return `<div class="trail-item">
        <div class="ti" data-act="insp-attempt" data-n="${a.n}"><span>${aOpen ? "▾" : "▸"} Try ${a.n}/${a.total} — ${esc(a.label)}</span>
          <span class="mono sc${a.best ? " best" : ""}">${esc(a.scoreText)}</span></div>
        ${aOpen ? `<pre>${esc(a.output || "(no output captured for this try)")}</pre>` : ""}
      </div>`;
    })
    .join("");
  return `<div class="insp-card sf">
    <div class="ih" data-act="insp-trail-toggle"><b style="font-size:12px">${open ? "▾" : "▸"} Attempt trail${n ? ` (Try 1..${n})` : ""}</b>
      <span class="mono muted" style="font-size:11px">${n ? `Try ${n}/${total}` : "no tries yet"}</span></div>
    ${open ? items || `<div class="muted" style="font-size:11.5px">No attempts recorded yet.</div>` : ""}
  </div>`;
}

/**
 * @param {object} o
 * @param {object} o.worker   swarm worker
 * @param {object|null} o.trail raw app_get_attempt_trail result (or null while loading)
 * @param {boolean} o.loading
 * @param {object} o.pipeline rolesConfig.pipeline
 * @param {"inline"|"drawer"} o.mode
 * @param {object} o.ui { trailOpen, openAttempts:Set<number>, iterBusy, iterMsg, note }
 * @param {object} o.meta { kindLabel, effort, elapsed, queenModel, auditModel }
 */
export function renderInspector({ worker: w, trail: rawTrail, loading, pipeline, mode, ui = {}, meta = {} }) {
  if (!w) return "";
  const trail = normalizeTrail(rawTrail || {}, pipeline);
  const [stCls, stLbl] = STATUS_TAG[w.status] || ["muted", w.status || "—"];
  const modelTxt = `${w.model || meta.kindLabel || ""}${meta.effort ? ` (${meta.effort[0].toUpperCase()}${meta.effort.slice(1)})` : ""}`;
  const headMeta = [w.id, modelTxt, w.status, meta.elapsed].filter(Boolean).map(esc).join(" · ");
  const isDrawer = mode === "drawer";

  const header = isDrawer
    ? `<div class="insp-h">
        <span class="insp-kicker">Worker &amp; Review Inspector</span>
        <span class="row nw" style="gap:6px">
          <button type="button" class="btn primary sm" data-act="insp-iterate" data-wid="${esc(w.id)}" ${ui.iterBusy ? "disabled" : ""}>${ui.iterBusy ? "Queuing…" : "Iterate"}</button>
          <button type="button" class="chip" data-act="insp-close" title="Close inspector" aria-label="Close inspector">✕</button>
        </span>
      </div>
      <div>
        <div class="insp-title">🐝 ${esc(w.name || w.id)}</div>
        <div class="insp-meta mono muted">${headMeta} <span class="st-tag ${stCls}">${esc(stLbl)}</span></div>
      </div>`
    : `<div class="insp-h">
        <span class="insp-kicker">Inspector · ${esc(w.status || "")}</span>
        <button type="button" class="btn primary sm" data-act="insp-iterate" data-wid="${esc(w.id)}" ${ui.iterBusy ? "disabled" : ""}>${ui.iterBusy ? "Queuing…" : "Iterate"}</button>
      </div>`;

  const note = `<div class="iter-row">
      <input type="text" data-note-for="${esc(w.id)}" data-fk="note-${esc(w.id)}" placeholder="Optional iteration note for the next try…" value="${esc(ui.note || "")}" />
    </div>${ui.iterMsg ? `<div class="${ui.iterErr ? "err" : "info"}" style="margin-top:0">${esc(ui.iterMsg)}</div>` : ""}`;

  if (loading && !rawTrail) {
    return `<div class="insp ${isDrawer ? "" : "inline"}">${header}${note}<div class="muted">Loading attempt trail…</div></div>`;
  }

  const stages = `<div class="stage-box">${trail.stages.map(stageRow).join("")}</div>`;
  const verdict = verdictBox("Queen Bee Autonomous Verdict", trail.verdict, {
    fallbackModel: meta.queenModel || "",
    disabled: pipeline?.queenSignOff === false,
    offText: pipeline?.queenSignOff === false ? "Queen Sign-Off stage is disabled in Pipeline settings." : "Awaiting Queen Bee review.",
  });
  const audit = verdictBox("2nd-Opinion Audit", trail.audit, {
    cls: "audit",
    fallbackModel: meta.auditModel || "",
    disabled: pipeline?.secondOpinion === false,
    offText: pipeline?.secondOpinion === false ? "2nd-Opinion Reviewer is disabled in Pipeline settings." : "No 2nd-opinion audit yet.",
  });
  const fallbackOut = [w.summary, ...(w.recentLines || [])].filter(Boolean).join("\n");
  const completion = trail.completion || fallbackOut;
  const done = `<div class="insp-card sf">
      <b style="font-size:12px">Worker completion</b>
      ${completion ? `<pre class="out">${esc(completion)}</pre>` : `<div class="muted" style="font-size:11.5px;margin-top:5px">No completion output yet.</div>`}
    </div>`;
  const err = trail.error ? `<div class="err">${esc(trail.error)}</div>` : "";

  return `<div class="insp ${isDrawer ? "" : "inline"}" data-insp="${esc(w.id)}">
    ${header}${note}${err}${stages}${verdict}${audit}${attemptTrail(trail, ui)}${done}
  </div>`;
}

/** Slide-over wrapper. */
export function renderDrawer(inner) {
  return inner ? `<aside class="insp-drawer" role="dialog" aria-label="Worker &amp; Review Inspector">${inner}</aside>` : "";
}

export { fmtScore };
