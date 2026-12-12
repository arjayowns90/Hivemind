// HiveMind v3.6 — Expanding Multi-Ring PixiJS v8 WebGL2 Honeycomb Hive Graph
// Features:
//   - Growing multi-ring spiral axial Honeycomb (Ring 1=6, Ring 2=12, Ring 3=18... NO 6-hex cap!)
//   - Universal Goal / Run naming (works cleanly for any workspace — Rounds, Sprint Goals, Feature Waves, Chat Titles)
//   - Smooth PixiJS Camera with auto-fit, mouse-wheel zoom, click-drag pan, and Reset View button
//   - Click ANY Goal hex -> smooth camera zoom-in to Nested Inner Worker Honeycomb (each worker gets its own inner hex!)
//     with sleek `← All Goals` breadcrumb (and Esc to zoom back out) + click any inner worker hex to open Inspector!
//   - Graceful flying-in jewel-colored pixel bees with flapping wings & golden pollen flight ribbons
//   - Refined organic glowing golden pheromone light-threads between Coordinator & active goals (ZERO arcade blue orbs!)
//   - Live Play / Pause + 0.5x | 1x | 2x | 4x Speed + Scrubber + scrolling Chronological Worker Progress Timeline beneath
//   - 0% GPU/CPU when off Graph->Hive tab or document.hidden; strict CSP safe via 'pixi.js/unsafe-eval'

import 'pixi.js/unsafe-eval';
import { ARCADE_BEE_HUES, arcadeBeeHue, arcadeBeePixels } from './arcade_bee_avatar.js';
import { recordedScore } from './bee_status.js';
import {
  CanvasSource,
  Container,
  Graphics,
  Sprite,
  Texture,
  WebGLRenderer,
} from 'pixi.js';

const STAGE_W = 860;
const STAGE_H = 596;
const CX = STAGE_W * 0.5;
const CY = STAGE_H * 0.5;
const HEX_R = 86;
const HEX_GAP = 11;
const HEX_S = HEX_R + HEX_GAP / Math.sqrt(3);
const SQRT3 = Math.sqrt(3);

const BUBBLE_GLYPHS = {
  '?': [6, 9, 2, 0, 2], '!': [2, 2, 2, 0, 2], '…': [0, 0, 0, 0, 21],
  '✓': [0, 1, 10, 4, 0], '#': [5, 15, 5, 15, 5], '.': [0, 0, 0, 0, 2],
  0: [6, 9, 9, 9, 6], 1: [2, 6, 2, 2, 7], 2: [6, 9, 2, 4, 15],
  3: [14, 1, 6, 1, 14], 4: [2, 6, 10, 15, 2], 5: [15, 8, 14, 1, 14],
  6: [7, 8, 14, 9, 6], 7: [15, 1, 2, 4, 4], 8: [6, 9, 6, 9, 6], 9: [6, 9, 7, 1, 14],
};

function drawPixelBubble(ctx, label, color) {
  const w = Math.max(13, label.length * 6 + 5);
  const box = (x, y, width, h, fill) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, width, h);
  };
  box(1, 1, w - 2, 11, '#281e28');
  box(0, 2, w, 9, '#281e28');
  box(2, 0, w - 4, 11, '#2b202d');
  box(2, 2, w - 4, 8, color);
  box(1, 3, w - 2, 6, color);
  box(4, 11, 5, 2, '#281e28');
  box(4, 10, 3, 2, color);
  box(4, 13, 2, 1, '#281e28');
  const start = Math.floor((w - label.length * 6 + 1) / 2);
  Array.from(label).forEach((char, index) => {
    BUBBLE_GLYPHS[char]?.forEach((row, y) => {
      for (let x = 0; x < 5; x++) {
        if (row & (1 << (4 - x))) box(start + index * 6 + x, y + 3, 1, 1, '#281e28');
      }
    });
  });
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hashStr(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shortHandle(bee, maxLen = 10) {
  const raw = String(bee.id || bee.title || 'worker');
  return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
}

function wrapTitle(title, maxChars = 16) {
  const clean = String(title || 'Goal').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
      if (lines.length === 1) break;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) lines.length = 2;
  if (lines[0]?.length > maxChars) lines[0] = `${lines[0].slice(0, maxChars - 1)}…`;
  if (lines[1]?.length > maxChars) lines[1] = `${lines[1].slice(0, maxChars - 1)}…`;
  return lines;
}

function hexVerts(cx, cy, r) {
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return pts;
}

function axialToPixel(q, r) {
  return {
    x: 1.5 * HEX_S * q,
    y: SQRT3 * HEX_S * (r + q * 0.5),
  };
}

// Infinite spiral axial ring generator starting at Ring 1 (6, 12, 18, 24... hexes expanding outward!)
const AXIAL_DIRS = [
  [1, 0],   // SE
  [0, 1],   // S
  [-1, 1],  // SW
  [-1, 0],  // NW
  [0, -1],  // N
  [1, -1],  // NE
];

function generateOuterHexCoords(count) {
  const out = [];
  let ring = 1;
  while (out.length < count) {
    // Start at top hex (0, -ring) and spiral clockwise around the ring!
    let q = 0;
    let r = -ring;
    for (let side = 0; side < 6 && out.length < count; side++) {
      const [dq, dr] = AXIAL_DIRS[side];
      for (let step = 0; step < ring && out.length < count; step++) {
        out.push({ q, r, ring, ...axialToPixel(q, r) });
        q += dq;
        r += dr;
      }
    }
    ring++;
  }
  return out;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function cubicBezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

function cubicTangent(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

function cleanGoalTitleFromTask(rawTitle) {
  const s = String(rawTitle || '').trim();
  if (!s) return '';
  // Strip verbose leading boilerplate ("Round 93d Fix 1:", "R96 W3:", "Wave 2 —") so the real Goal subject shines!
  const stripped = s
    .replace(/^(?:Round\s+\d+[a-z]?|R\d+[a-z]?)\s*(?:Wave\s*\d+|W\d+|Fix\s*\d+|Batch\s*[A-Z0-9-]+)?\s*[:—–-]\s*/i, '')
    .trim();
  return stripped || s;
}

// Universal Goal / Run Grouping — works cleanly for ANY developer's project, NO 6-hex cap!
function buildGoalGroups(nonQueenWorkers, swarm) {
  const activeRound = Number(swarm.header?.round || swarm.pipeline?.round || 0);
  const activeGoalTitle = String(swarm.header?.title || '').trim();
  const byGoal = new Map();

  for (const b of nonQueenWorkers) {
    const explicitGoal = String(b.goalTitle || b.runTitle || '').trim();
    const idPrefixMatch = String(b.id || '').match(/^(r\d+[a-z]?)(?:[-_]|$)/i);
    const titleRoundMatch = String(b.title || '').match(/\b(?:Round|R)\s*(\d+[a-z]?)\b/i);
    const rNum = Number(b.round || 0);

    let key = 'active-goal';
    let sortRank = rNum * 100;
    let label = '';

    if (explicitGoal) {
      key = `goal:${explicitGoal.toLowerCase().slice(0, 48)}`;
      label = explicitGoal;
    } else if (idPrefixMatch) {
      const code = idPrefixMatch[1].toLowerCase();
      key = `wave:${code}`;
      const numPart = parseInt(code.slice(1), 10) || rNum;
      const letterPart = code.replace(/^r\d+/i, '').charCodeAt(0) || 0;
      sortRank = numPart * 100 + letterPart;
      if (numPart === activeRound && activeGoalTitle) label = activeGoalTitle;
      else label = cleanGoalTitleFromTask(b.title) || `Goal · ${code.toUpperCase()}`;
    } else if (titleRoundMatch) {
      const tag = titleRoundMatch[1].toLowerCase();
      key = `wave:r${tag}`;
      const numPart = parseInt(tag, 10) || rNum;
      const letterPart = tag.replace(/^\d+/, '').charCodeAt(0) || 0;
      sortRank = numPart * 100 + letterPart;
      if (numPart === activeRound && activeGoalTitle) label = activeGoalTitle;
      else label = cleanGoalTitleFromTask(b.title) || `Goal · ${tag.toUpperCase()}`;
    } else if (rNum > 0) {
      key = `run:${rNum}`;
      sortRank = rNum * 100;
      label = (rNum === activeRound && activeGoalTitle)
        ? activeGoalTitle
        : (cleanGoalTitleFromTask(b.title) || `Goal #${rNum}`);
    } else {
      key = 'active-goal';
      sortRank = 999999;
      label = activeGoalTitle || cleanGoalTitleFromTask(b.title) || 'Active Goal';
    }

    if (!byGoal.has(key)) {
      byGoal.set(key, { key, sortRank, title: label, bees: [] });
    }
    const g = byGoal.get(key);
    g.bees.push(b);
    if (b.status === 'working' && activeGoalTitle && rNum === activeRound) {
      g.title = activeGoalTitle;
    }
  }

  let groups = Array.from(byGoal.values()).sort((a, b) => {
    const aWork = a.bees.some((x) => x.status === 'working') ? 1 : 0;
    const bWork = b.bees.some((x) => x.status === 'working') ? 1 : 0;
    if (aWork !== bWork) return bWork - aWork;
    return b.sortRank - a.sortRank;
  });

  // If a brand-new project only has 1 giant goal with many tasks, keep it as 1 crisp Goal hex (click to zoom in to every worker!)
  return groups;
}

function makeArcadeBeeCanvas(options) {
  const canvas = document.createElement('canvas');
  const scale = options.isQueen ? 4 : 3;
  canvas.width = canvas.height = 16 * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const { wings, body } = arcadeBeePixels(options);
  for (const [x, y, w, h, color] of [...wings, ...body]) {
    ctx.fillStyle = color;
    ctx.fillRect(x * scale, y * scale, w * scale, h * scale);
  }
  return canvas;
}

export function renderHoneycombHiveShell({
  swarm,
  nonQueenWorkers,
  wf,
  graphMode,
  replayRatio,
  replayPlaying,
  replaySpeed,
  cleanModelName,
  modelDotColor,
  statusDisplay,
  fmtCompactDuration,
}) {
  const totalEvents = Math.max(1, nonQueenWorkers.length + (Array.isArray(swarm.boardMessages) ? swarm.boardMessages.length : 0));
  const isLive = replayRatio >= 0.999 && !replayPlaying;
  const sliderVal = Math.max(0, Math.min(100, Math.round(replayRatio * 100)));
  const currentEventNum = Math.max(1, Math.round(totalEvents * Math.max(0.01, replayRatio)));

  const chronoAll = [...nonQueenWorkers].reverse();
  const offsetIdx = Math.max(0, chronoAll.length - 40);
  const timelineRows = chronoAll.slice(offsetIdx);
  const totalW = Math.max(1, chronoAll.length);
  const activeStepIdx = isLive ? chronoAll.length - 1 : Math.max(0, Math.min(chronoAll.length - 1, Math.round(replayRatio * chronoAll.length) - 1));

  return `
    <section class="hm-card hm-hive-card" aria-label="Interactive PixiJS Honeycomb Hive Graph">
      <div class="hm-hive-toolbar">
        <div class="hm-hive-scrubber-row">
          <div class="hm-hive-transport" role="group" aria-label="Timeline replay controls">
            <button type="button" class="hm-hive-tbtn" data-action="graph-scrub-step" data-step="start" title="Jump to start & replay" aria-label="Jump to start">|&lt;</button>
            <button type="button" class="hm-hive-tbtn" data-action="graph-scrub-step" data-step="-10" title="Step back" aria-label="Step back">&lt;</button>
            <button type="button" class="hm-hive-tbtn is-play ${replayPlaying ? 'active' : ''}" id="hm-hive-play-btn" data-action="graph-replay-toggle" title="${replayPlaying ? 'Pause PixiJS timeline replay' : 'Play animated flying-bee timeline replay'}" aria-label="${replayPlaying ? 'Pause replay' : 'Play replay'}">
              ${replayPlaying ? '❚❚' : '▶'}
            </button>
            <button type="button" class="hm-hive-tbtn" data-action="graph-scrub-step" data-step="10" title="Step forward" aria-label="Step forward">&gt;</button>
          </div>
          <input type="range" class="hm-hive-slider" id="hive-timeline-slider" min="0" max="100" step="1" value="${sliderVal}"
                 data-action="graph-scrub-range" aria-label="Timeline scrub">
          <div class="hm-hive-speed-seg" id="hm-hive-speed-seg" role="group" aria-label="Replay speed">
            ${[0.5, 1, 2, 4].map((sp) => `
              <button type="button" class="hm-hive-speed-btn mono ${Number(replaySpeed) === sp ? 'active' : ''}" data-action="graph-set-speed" data-speed="${sp}" aria-pressed="${Number(replaySpeed) === sp}" title="Set replay speed to ${sp}x">${sp}x</button>
            `).join('')}
          </div>
          <button type="button" class="hm-hive-live-pill ${isLive ? 'is-live' : ''}" id="hm-hive-live-pill" data-action="graph-scrub-live"
                  title="${isLive ? 'Pinned to live swarm telemetry' : 'Jump back to live view'}">
            <span class="hm-live-dot"></span>
            <span id="hm-hive-live-label">${isLive ? 'Live' : `Replay ${currentEventNum}/${totalEvents}`}</span>
          </button>
        </div>

        <div class="hm-hive-subrow">
          <div class="hm-hive-sub-left">
            <button type="button" class="hm-hive-crumb-btn" id="hm-hive-back-btn" data-action="graph-zoom-out" style="display:none" title="Zoom back out to all Goals (Esc)">← All Goals</button>
            <span class="hm-hive-events mono" id="hm-hive-events-meta"><strong>${totalEvents} events</strong> · ${nonQueenWorkers.length} workers · Expanding PixiJS Hive</span>
          </div>
          <div style="display:inline-flex;align-items:center;gap:8px">
            <button type="button" class="hm-hive-reset-btn" id="hm-hive-reset-cam-btn" data-action="graph-reset-camera" title="Fit honeycomb to view">Reset view</button>
            <div class="hm-prio-seg" role="group" aria-label="Graph visualization mode">
              <button type="button" class="hm-prio-btn ${graphMode === 'hive' ? 'active' : ''}" data-action="graph-mode" data-mode="hive" aria-pressed="${graphMode === 'hive'}">Hive</button>
              <button type="button" class="hm-prio-btn ${graphMode === 'pipeline' ? 'active' : ''}" data-action="graph-mode" data-mode="pipeline" aria-pressed="${graphMode === 'pipeline'}">Pipeline</button>
            </div>
          </div>
        </div>
      </div>

      <div class="hm-hive-canvas-host" id="hm-hive-canvas-host" role="region" aria-label="PixiJS WebGL2 Expanding Honeycomb Hive Canvas"></div>

      <div class="hm-hive-legend">
        <span><i class="hm-hive-leg-line is-done"></i>Goal / task verified</span>
        <span><i class="hm-hive-leg-line is-waiting"></i>Golden pheromone dispatch</span>
        <span class="hm-hive-leg-tip" id="hm-hive-legend-tip">Click any Goal hex to zoom into its workers · Scroll to zoom · Drag to pan</span>
      </div>
    </section>

    <section class="hm-card hm-hive-timeline-card" aria-label="Chronological Worker Progress Timeline">
      <div class="hm-hive-tl-head">
        <div>
          <h3 class="hm-card-title">Worker Progress Timeline</h3>
          <div class="hm-hive-tl-sub">Synced live to the PixiJS replay head · click any step # to jump replay or row to inspect</div>
        </div>
        <span class="mono hm-hive-tl-badge" id="hm-hive-tl-counter">${Math.min(chronoAll.length, activeStepIdx + 1)} / ${chronoAll.length} steps</span>
      </div>
      <div class="hm-hive-tl-list" id="hm-hive-timeline-list" role="list">
        ${timelineRows.length === 0 ? '<div class="hm-empty-note">No worker steps recorded yet.</div>' : timelineRows.map((b, localIdx) => {
          const absIdx = offsetIdx + localIdx;
          const pctPos = Math.max(0.02, Math.min(1, (absIdx + 1) / totalW));
          const stateCls = absIdx === activeStepIdx ? 'is-current' : (absIdx < activeStepIdx ? 'is-past' : 'is-future');
          const [stCls, stText] = statusDisplay ? statusDisplay(b, wf?.targetQualityScore ?? 9) : ['done', b.status || 'done'];
          const mLabel = cleanModelName ? cleanModelName(b.model, b.provider) : (b.model || 'Worker');
          const dotCol = modelDotColor ? modelDotColor(b.model, b.provider) : '#60A5FA';
          const dur = fmtCompactDuration ? fmtCompactDuration(b.elapsedSec) : '0s';
          const summary = String(b.latestActivity || b.summary || b.title || '').replace(/\s+/g, ' ').trim();
          return `
            <div class="hm-hive-tl-row ${stateCls}" role="listitem" data-step-index="${absIdx}" data-step-ratio="${pctPos.toFixed(4)}">
              <button type="button" class="hm-hive-tl-jump mono" data-action="graph-timeline-jump" data-ratio="${pctPos.toFixed(4)}" title="Jump PixiJS replay to step #${absIdx + 1}">
                <span class="hm-hive-tl-node" aria-hidden="true"></span>
                #${absIdx + 1}
              </button>
              <button type="button" class="hm-hive-tl-main" data-action="inspect-bee" data-bee-id="${escHtml(b.id)}" title="Open Worker Inspector for ${escHtml(b.id)}">
                <span class="hm-hive-tl-top">
                  <span class="hm-hive-tl-id mono">${escHtml(b.id)}</span>
                  <span class="hm-hive-tl-model"><i class="hm-dot" style="background:${dotCol}"></i>${escHtml(mLabel)}</span>
                  <span class="hm-row-status ${stCls}">${escHtml(stText)}</span>
                  <span class="hm-hive-tl-time mono">${escHtml(dur)}</span>
                </span>
                <span class="hm-hive-tl-desc">${escHtml(summary || b.title || b.id)}</span>
              </button>
            </div>`;
        }).join('')}
      </div>
    </section>`;
}

export function createPixiHiveGraph({
  isReducedMotion,
  cleanModelName,
  approvalGate,
  fmtCompactDuration,
  onInspectBee,
  onShowTooltip,
  onHideTooltip,
  onReplayStateChange,
}) {
  let renderer = null;
  let stage = null;
  let world = null; // Camera-transformed PixiJS world Container!
  let hexGfx = null;
  let arcGfx = null;
  let beeContainer = null;
  let queenSprite = null;
  let labelCanvas = null;
  let labelCtx = null;
  let labelSource = null;
  let labelTexture = null;
  let labelSprite = null;
  let bubbleLayer = null;
  let fallbackCanvas = null;
  let fallbackCtx = null;

  let pixiReady = false;
  let pixiFailed = false;
  let initPromise = null;
  let mountedHost = null;
  let rafId = null;
  let lastFrameT = null;
  let simTime = 0;

  const beeTexCache = new Map();
  const bubbleTextures = new Map();
  const bubbleSprites = [];
  let animateBees = true;
  let deliberation = [];
  let handoffs = new Map();
  let queenTexUp = null;
  let queenTexDown = null;

  let latestSwarm = null;
  let latestWorkers = [];
  let latestWf = null;
  let latestSelectedId = null;
  let lastDataSig = '';
  let lastTheme = '';

  let replayRatio = 1.0;
  let replayPlaying = false;
  let replaySpeed = 1;
  let totalEventsCount = 1;

  // Nested Drill-Down & Camera State
  let zoomedGoalKey = null; // null = Macro Multi-Ring Goals view | string = Nested Inner Worker Hex view!
  let zoomedGoalTitle = '';
  let camX = CX;
  let camY = CY;
  let camScale = 1;
  let tgtCamX = CX;
  let tgtCamY = CY;
  let tgtCamScale = 1;
  let fitCamScale = 1;
  let userMovedCam = false;
  let lastCamSig = '';

  // Pointer Pan / Click state
  let draggingCam = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragCamStartX = 0;
  let dragCamStartY = 0;

  // Scene graph entities (world coordinates centered around 0,0!)
  let allGoalGroups = [];
  let placedHexes = []; // Macro: { kind: 'goal', group, x, y } | Zoomed: { kind: 'worker', bee, actor, x, y }
  const beeActors = new Map();
  const pollenTrails = [];
  const hexBloom = new Map();
  let hoveredHexKey = null;
  let hoveredBeeId = null;
  let labelDirty = true;
  let firstEntryTriggered = false;

  function ensurePixiTextures() {
    if (queenTexUp) return;
    const mkTex = (canvas) => new Texture({
      source: new CanvasSource({ resource: canvas, resolution: 1, scaleMode: 'nearest', autoDensity: false }),
    });
    queenTexUp = mkTex(makeArcadeBeeCanvas({ isQueen: true }));
    queenTexDown = mkTex(makeArcadeBeeCanvas({ isQueen: true, wingUp: false }));
    for (const hueHex of ARCADE_BEE_HUES) {
      for (const [frame, options] of [
        ['up', { active: true }], ['down', { active: true, wingUp: false }], ['rest', {}],
      ]) {
        beeTexCache.set(`${hueHex}-${frame}`, mkTex(makeArcadeBeeCanvas({ hueHex, ...options })));
      }
    }
  }

  function worldToScreen(wx, wy) {
    return {
      x: camX + wx * camScale,
      y: camY + wy * camScale,
    };
  }

  function updateDeliberation(workers, initial) {
    const next = new Map();
    for (const bee of workers) {
      const review = bee.councilReviews?.at(-1);
      const verdict = bee.verdict;
      const score = recordedScore(verdict?.score, review?.score);
      const decision = verdict?.status || verdict?.verdict || review?.verdict;
      const bounced = /rework|reject|bounce|denied|fail/i.test(decision || '');
      if (score === null && !decision && !review) continue;
      const key = JSON.stringify([score, decision, review?.provider, review?.ts, verdict?.updatedAt]);
      const previous = handoffs.get(bee.id);
      const label = bounced ? '?!' : (score !== null ? String(Math.round(score * 10) / 10) : '✓');
      const changed = initial || previous?.key !== key;
      next.set(bee.id, {
        key, label, bounced, reviewer: review?.provider,
        at: changed ? simTime + (initial ? 1.2 + (hashStr(bee.id) % 8) / 10 : 0) : previous.at,
      });
    }
    handoffs = next;
    deliberation = workers.filter((bee) => handoffs.has(bee.id) || bee.status === 'working' ||
      bee.awaitingApproval || (bee.status === 'queued' && bee.attempts?.length));
  }

  function drawDeliberation(paint) {
    if (!animateBees || isReducedMotion() || replayPlaying || replayRatio < 0.999) return;
    const queen = { x: queenSprite?.x ?? 0, y: queenSprite?.y ?? -16 };
    let count = 0;
    for (const bee of deliberation) {
      const actor = beeActors.get(bee.id);
      if (!actor?.visible || actor.flightT < 0.78) continue;
      const handoff = handoffs.get(bee.id);
      const age = simTime - (handoff?.at ?? -100);
      const isHandoff = age >= 0 && age < 3.3;
      const active = bee.status === 'working' || bee.awaitingApproval || (bee.status === 'queued' && bee.attempts?.length);
      if (!isHandoff && !active) continue;
      const attempts = bee.attempts?.length || bee.builderAttempts || 0;
      const time = isHandoff ? age : (simTime + (hashStr(bee.id) % 120) / 24) % 5;
      if (time >= 3.3) continue;
      const reviewer = deliberation.find((candidate) => candidate !== bee && (
        (handoff?.reviewer && handoff.reviewer === candidate.provider) || /review|council/.test(candidate.role || '')
      ) && beeActors.get(candidate.id)?.visible);
      const other = beeActors.get(reviewer?.id) || queen;
      const from = isHandoff ? other : actor;
      const to = isHandoff ? actor : other;
      const u = time / 3.3;
      const travel = 0.16 + 0.49 * u;
      const x = from.x + (to.x - from.x) * travel;
      const y = from.y + (to.y - from.y) * travel - 30 - Math.sin(u * Math.PI) * 14;
      const point = worldToScreen(x, y);
      const label = isHandoff ? handoff.label : (attempts > 1 ? `#${Math.min(attempts, 99)}` : (bee.awaitingApproval ? '?' : (hashStr(bee.id) % 2 ? '?' : '…')));
      const color = isHandoff ? (handoff.bounced ? '#ffc4bb' : '#bdeed7') : '#ffedbc';
      const alpha = Math.min(1, time * 6, (3.3 - time) * 3.6);
      paint(count++, label, color, Math.round(point.x), Math.round(point.y), alpha);
      if (count >= 6) break;
    }
  }

  function drawPixiBubbles() {
    for (const sprite of bubbleSprites) sprite.visible = false;
    drawDeliberation((index, label, color, x, y, alpha) => {
      const key = label + color;
      if (!bubbleTextures.has(key)) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(13, label.length * 6 + 5);
        canvas.height = 14;
        drawPixelBubble(canvas.getContext('2d'), label, color);
        bubbleTextures.set(key, new Texture({
          source: new CanvasSource({ resource: canvas, scaleMode: 'nearest' }),
        }));
      }
      const texture = bubbleTextures.get(key);
      let sprite = bubbleSprites[index];
      if (!sprite) {
        sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 1);
        sprite.scale.set(2);
        bubbleLayer.addChild(sprite);
        bubbleSprites[index] = sprite;
      }
      sprite.texture = texture;
      sprite.position.set(x, y);
      sprite.alpha = alpha;
      sprite.visible = true;
    });
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - camX) / Math.max(0.05, camScale),
      y: (sy - camY) / Math.max(0.05, camScale),
    };
  }

  function computeFitCamera() {
    let minX = -HEX_R;
    let maxX = HEX_R;
    let minY = -HEX_R;
    let maxY = HEX_R;
    for (const h of placedHexes) {
      if (h.x - HEX_R < minX) minX = h.x - HEX_R;
      if (h.x + HEX_R > maxX) maxX = h.x + HEX_R;
      if (h.y - HEX_R < minY) minY = h.y - HEX_R;
      if (h.y + HEX_R > maxY) maxY = h.y + HEX_R;
    }
    const bw = Math.max(200, maxX - minX + 44);
    const bh = Math.max(200, maxY - minY + 44);
    const sc = Math.max(0.36, Math.min(1.04, Math.min((STAGE_W - 28) / bw, (STAGE_H - 24) / bh)));
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    fitCamScale = sc;
    return {
      x: CX - midX * sc,
      y: CY - midY * sc,
      scale: sc,
    };
  }

  function resetCamera(snap = false) {
    userMovedCam = false;
    const fit = computeFitCamera();
    tgtCamX = fit.x;
    tgtCamY = fit.y;
    tgtCamScale = fit.scale;
    if (snap) {
      camX = fit.x;
      camY = fit.y;
      camScale = fit.scale;
    }
    labelDirty = true;
  }

  function zoomIntoGoal(group, clickWorldX = 0, clickWorldY = 0) {
    if (!group) return;
    zoomedGoalKey = group.key;
    zoomedGoalTitle = group.title;
    hoveredHexKey = null;
    hoveredBeeId = null;
    onHideTooltip?.();
    // Smooth zoom-in entrance impulse!
    camScale = Math.max(0.45, fitCamScale * 0.62);
    camX = CX - clickWorldX * 0.2;
    camY = CY - clickWorldY * 0.2;
    pollenTrails.length = 0;
    rebuildSceneLayout({ launchNewBees: !isReducedMotion(), forceRelaunchAll: !isReducedMotion() });
    resetCamera(false);
    syncToolbarDom();
  }

  function zoomOutToAllGoals() {
    if (!zoomedGoalKey) return;
    zoomedGoalKey = null;
    zoomedGoalTitle = '';
    hoveredHexKey = null;
    hoveredBeeId = null;
    onHideTooltip?.();
    camScale = Math.min(1.5, camScale * 1.28);
    pollenTrails.length = 0;
    rebuildSceneLayout({ launchNewBees: false, forceRelaunchAll: false });
    resetCamera(false);
    syncToolbarDom();
  }

  function hitTestBeeWorld(wx, wy) {
    let best = null;
    let bestD = 24;
    for (const actor of beeActors.values()) {
      if (!actor.visible || (actor.flightDelay > 0 && actor.flightT === 0)) continue;
      const d = Math.hypot(wx - actor.x, wy - actor.y);
      if (d < bestD) {
        bestD = d;
        best = actor;
      }
    }
    return best;
  }

  function hitTestHexWorld(wx, wy) {
    for (const h of placedHexes) {
      if (Math.hypot(wx - h.x, wy - h.y) <= HEX_R * 0.88) return h;
    }
    return null;
  }

  function canvasClientToStage(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { sx: CX, sy: CY };
    return {
      sx: ((clientX - rect.left) / rect.width) * STAGE_W,
      sy: ((clientY - rect.top) / rect.height) * STAGE_H,
    };
  }

  function wireCanvasPointerEvents(canvas) {
    if (canvas._hmWired) return;
    canvas._hmWired = true;

    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const { sx, sy } = canvasClientToStage(canvas, ev.clientX, ev.clientY);
      const before = screenToWorld(sx, sy);
      const factor = ev.deltaY < 0 ? 1.14 : 0.88;
      const nextScale = Math.max(0.32, Math.min(2.4, tgtCamScale * factor));
      userMovedCam = true;
      tgtCamScale = nextScale;
      tgtCamX = sx - before.x * nextScale;
      tgtCamY = sy - before.y * nextScale;
      labelDirty = true;
    }, { passive: false });

    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const { sx, sy } = canvasClientToStage(canvas, ev.clientX, ev.clientY);
      draggingCam = true;
      dragMoved = false;
      dragStartX = sx;
      dragStartY = sy;
      dragCamStartX = tgtCamX;
      dragCamStartY = tgtCamY;
      try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    });

    canvas.addEventListener('pointermove', (ev) => {
      const { sx, sy } = canvasClientToStage(canvas, ev.clientX, ev.clientY);
      if (draggingCam) {
        const dx = sx - dragStartX;
        const dy = sy - dragStartY;
        if (Math.hypot(dx, dy) > 5) {
          dragMoved = true;
          userMovedCam = true;
          canvas.style.cursor = 'grabbing';
          onHideTooltip?.();
        }
        if (dragMoved) {
          tgtCamX = dragCamStartX + dx;
          tgtCamY = dragCamStartY + dy;
          camX = tgtCamX;
          camY = tgtCamY;
          labelDirty = true;
        }
        return;
      }

      const { x: wx, y: wy } = screenToWorld(sx, sy);
      const beeHit = hitTestBeeWorld(wx, wy);
      const hexHit = hitTestHexWorld(wx, wy);

      hoveredBeeId = beeHit ? beeHit.bee.id : null;
      hoveredHexKey = hexHit ? (hexHit.kind === 'goal' ? hexHit.group.key : hexHit.bee.id) : null;

      if (zoomedGoalKey && hexHit?.kind === 'worker') {
        canvas.style.cursor = 'pointer';
        onShowTooltip?.(ev.clientX, ev.clientY, hexHit.actor.tipTitle, hexHit.actor.tipBody);
      } else if (beeHit) {
        canvas.style.cursor = 'pointer';
        onShowTooltip?.(ev.clientX, ev.clientY, beeHit.tipTitle, beeHit.tipBody);
      } else if (hexHit?.kind === 'goal') {
        canvas.style.cursor = 'pointer';
        const g = hexHit.group;
        onShowTooltip?.(
          ev.clientX,
          ev.clientY,
          g.title,
          `${g._doneCount} of ${g.bees.length} workers verified — click to zoom into nested worker honeycomb`,
        );
      } else {
        canvas.style.cursor = 'grab';
        onHideTooltip?.();
      }
    });

    const endPan = (ev) => {
      if (!draggingCam) return;
      draggingCam = false;
      try { canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      if (dragMoved) {
        canvas.style.cursor = 'grab';
        return;
      }
      const { sx, sy } = canvasClientToStage(canvas, ev.clientX, ev.clientY);
      const { x: wx, y: wy } = screenToWorld(sx, sy);

      if (zoomedGoalKey) {
        const hexHit = hitTestHexWorld(wx, wy);
        if (hexHit?.kind === 'worker') {
          onHideTooltip?.();
          onInspectBee?.(hexHit.bee.id);
          return;
        }
        const beeHit = hitTestBeeWorld(wx, wy);
        if (beeHit) {
          onHideTooltip?.();
          onInspectBee?.(beeHit.bee.id);
          return;
        }
        // Clicking center hub inside zoomed goal smoothly returns to All Goals!
        if (Math.hypot(wx, wy) <= HEX_R * 0.88) {
          zoomOutToAllGoals();
        }
      } else {
        // In Macro view: clicking a Goal hex zooms into its Nested Worker Honeycomb!
        const hexHit = hitTestHexWorld(wx, wy);
        if (hexHit?.kind === 'goal') {
          zoomIntoGoal(hexHit.group, hexHit.x, hexHit.y);
          return;
        }
        const beeHit = hitTestBeeWorld(wx, wy);
        if (beeHit) {
          onHideTooltip?.();
          onInspectBee?.(beeHit.bee.id);
        }
      }
    };

    canvas.addEventListener('pointerup', endPan);
    canvas.addEventListener('pointercancel', () => { draggingCam = false; });
    canvas.addEventListener('pointerleave', () => {
      hoveredBeeId = null;
      hoveredHexKey = null;
      if (!draggingCam) canvas.style.cursor = 'default';
      onHideTooltip?.();
    });
  }

  function attachCanvasToHost(canvas) {
    if (!mountedHost || !canvas) return;
    if (canvas.parentElement !== mountedHost) {
      mountedHost.innerHTML = '';
      mountedHost.appendChild(canvas);
    }
  }

  function attachActorSprite(actor) {
    if (!beeContainer || !pixiReady) return;
    if (!actor.sprite) {
      const tex = beeTexCache.get(`${actor.hue}-up`) || queenTexUp;
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.5);
      beeContainer.addChild(sp);
      actor.sprite = sp;
    }
  }

  async function initPixi() {
    if (pixiReady) return true;
    if (pixiFailed) return false;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const webgl = new WebGLRenderer();
        await webgl.init({
          width: STAGE_W,
          height: STAGE_H,
          resolution: dpr,
          autoDensity: false,
          backgroundAlpha: 0,
          antialias: true,
          powerPreference: 'high-performance',
          hello: false,
        });

        const canvas = webgl.canvas;
        canvas.id = 'hm-hive-pixi-canvas';
        canvas.className = 'hm-hive-pixi-canvas';
        canvas.dataset.renderer = 'pixi-webgl2';
        wireCanvasPointerEvents(canvas);

        stage = new Container();
        world = new Container();
        hexGfx = new Graphics();
        arcGfx = new Graphics();
        beeContainer = new Container();

        ensurePixiTextures();
        queenSprite = new Sprite(queenTexUp);
        queenSprite.anchor.set(0.5, 0.5);
        queenSprite.x = 0;
        queenSprite.y = -16;

        world.addChild(hexGfx);
        world.addChild(beeContainer);
        world.addChild(queenSprite);
        world.addChild(arcGfx);

        // Screen-space retina crisp label sprite (stays razor sharp at ANY camera zoom!)
        labelCanvas = document.createElement('canvas');
        labelCanvas.width = Math.round(STAGE_W * dpr);
        labelCanvas.height = Math.round(STAGE_H * dpr);
        labelCtx = labelCanvas.getContext('2d');
        labelSource = new CanvasSource({ resource: labelCanvas, resolution: dpr, autoDensity: false });
        labelTexture = new Texture({ source: labelSource, dynamic: true });
        labelSprite = new Sprite(labelTexture);
        labelSprite.width = STAGE_W;
        labelSprite.height = STAGE_H;

        stage.addChild(world);
        stage.addChild(labelSprite);
        bubbleLayer = new Container();
        stage.addChild(bubbleLayer);

        renderer = webgl;
        pixiReady = true;
        labelDirty = true;

        for (const actor of beeActors.values()) {
          attachActorSprite(actor);
        }

        if (mountedHost) attachCanvasToHost(renderer.canvas);
        return true;
      } catch (err) {
        console.warn('[HiveMind] PixiJS Hive Graph fallback:', err?.message || err);
        pixiFailed = true;
        return false;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  function ensureFallbackCanvas() {
    if (!fallbackCanvas && typeof document !== 'undefined') {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.id = 'hm-hive-pixi-canvas';
      fallbackCanvas.className = 'hm-hive-pixi-canvas';
      fallbackCanvas.dataset.renderer = 'canvas2d-fallback';
      fallbackCanvas.width = Math.round(STAGE_W * dpr);
      fallbackCanvas.height = Math.round(STAGE_H * dpr);
      fallbackCtx = fallbackCanvas.getContext('2d');
      wireCanvasPointerEvents(fallbackCanvas);
    }
    return fallbackCanvas;
  }

  function computeLaunchPath(targetX, targetY, seedHash) {
    // Launch smoothly from the visible outer edge of the world bounding area along lush S-curves!
    const ang = Math.atan2(targetY, targetX) + ((seedHash % 100) / 100 - 0.5) * 0.9;
    const dist = Math.hypot(targetX, targetY) + 170 + (seedHash % 60);
    const startX = Math.cos(ang) * dist;
    const startY = Math.sin(ang) * dist;
    const perp = (seedHash % 2 === 0 ? 1 : -1) * (76 + (seedHash % 54));
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    return {
      start: { x: startX, y: startY },
      ctrl1: { x: startX * 0.62 + targetX * 0.38 + nx * perp, y: startY * 0.62 + targetY * 0.38 + ny * perp },
      ctrl2: { x: startX * 0.24 + targetX * 0.76 - nx * (perp * 0.48), y: startY * 0.24 + targetY * 0.76 - ny * (perp * 0.48) },
    };
  }

  function upsertActor(b, tx, ty, hue, flags, launchNewBees, forceRelaunchAll, launchStaggerRef) {
    const h = hashStr(b.id);
    let actor = beeActors.get(b.id);
    const isFresh = !actor || !actor.visible || forceRelaunchAll;
    if (!actor) {
      const pathCfg = computeLaunchPath(tx, ty, h);
      actor = {
        bee: b,
        hue,
        targetX: tx,
        targetY: ty,
        x: launchNewBees ? pathCfg.start.x : tx,
        y: launchNewBees ? pathCfg.start.y : ty,
        start: pathCfg.start,
        ctrl1: pathCfg.ctrl1,
        ctrl2: pathCfg.ctrl2,
        flightT: launchNewBees ? 0 : 1,
        flightDur: 0.80 + (h % 26) / 100,
        flightDelay: launchNewBees ? Math.min(0.40, launchStaggerRef.count * 0.032) : 0,
        phase: (h % 628) / 100,
        rot: 0,
        visible: true,
        sprite: null,
        lastTrailT: 0,
      };
      beeActors.set(b.id, actor);
      attachActorSprite(actor);
      if (launchNewBees) launchStaggerRef.count++;
    } else {
      actor.bee = b;
      actor.hue = hue;
      actor.targetX = tx;
      actor.targetY = ty;
      if (isFresh && launchNewBees) {
        const pathCfg = computeLaunchPath(tx, ty, h);
        actor.start = pathCfg.start;
        actor.ctrl1 = pathCfg.ctrl1;
        actor.ctrl2 = pathCfg.ctrl2;
        actor.x = pathCfg.start.x;
        actor.y = pathCfg.start.y;
        actor.flightT = 0;
        actor.flightDelay = Math.min(0.32, launchStaggerRef.count * 0.028);
        launchStaggerRef.count++;
      } else if (!launchNewBees) {
        actor.x = tx;
        actor.y = ty;
        actor.flightT = 1;
        actor.flightDelay = 0;
      }
      actor.visible = true;
      if (!actor.sprite && pixiReady) attachActorSprite(actor);
    }
    actor.isWork = flags.isWork;
    actor.isDone = flags.isDone;
    actor.isReview = flags.isReview;
    actor.isEscalated = flags.isEscalated;
    actor.tipTitle = flags.tipTitle;
    actor.tipBody = flags.tipBody;
    return actor;
  }

  function rebuildSceneLayout({ launchNewBees = true, forceRelaunchAll = false } = {}) {
    if (!latestSwarm || !latestWf) return;
    const total = latestWorkers.length;
    totalEventsCount = Math.max(1, total + (Array.isArray(latestSwarm.boardMessages) ? latestSwarm.boardMessages.length : 0));

    const isLive = replayRatio >= 0.999 && !replayPlaying;
    const visibleCount = isLive ? total : Math.max(0, Math.round(total * replayRatio));
    const orderedOldestFirst = [...latestWorkers].reverse();
    const activeSlice = isLive ? latestWorkers : orderedOldestFirst.slice(0, visibleCount).reverse();

    const chronoRank = new Map();
    orderedOldestFirst.forEach((b, idx) => chronoRank.set(b.id, total > 1 ? idx / (total - 1) : 0));

    allGoalGroups = buildGoalGroups(activeSlice, latestSwarm);

    // If zoomed into a specific Goal that disappeared during scrub, return gracefully to Macro view
    const activeZoomGroup = zoomedGoalKey ? allGoalGroups.find((g) => g.key === zoomedGoalKey) : null;
    if (zoomedGoalKey && !activeZoomGroup) {
      zoomedGoalKey = null;
      zoomedGoalTitle = '';
    }

    const seenIds = new Set();
    const launchStaggerRef = { count: 0 };
    placedHexes = [];

    if (activeZoomGroup) {
      // === NESTED INNER WORKER HONEYCOMB (1 inner hexagon per individual worker!) ===
      zoomedGoalTitle = activeZoomGroup.title;
      const workers = [...activeZoomGroup.bees].sort((a, b) => {
        const rank = (x) => (x.status === 'working' ? 0 : (x.awaitingApproval ? 1 : (x.status === 'failed' ? 2 : 3)));
        return rank(a) - rank(b);
      });
      // Up to 36 individual worker cells cleanly arranged in spiral rings (Ring 1=6, Ring 2=12, Ring 3=18)
      const shownWorkers = workers.slice(0, 36);
      const coords = generateOuterHexCoords(shownWorkers.length);

      let gDone = 0;
      let gWork = 0;
      for (const b of activeZoomGroup.bees) {
        const [gate] = approvalGate(b, latestWf.targetQualityScore);
        if (b.status === 'working' || b.status === 'queued') gWork++;
        if (b.status === 'done' || gate === 'approved') gDone++;
      }
      activeZoomGroup._doneCount = gDone;
      activeZoomGroup._workCount = gWork;
      activeZoomGroup._allDone = activeZoomGroup.bees.length > 0 && gDone === activeZoomGroup.bees.length;

      shownWorkers.forEach((b, idx) => {
        seenIds.add(b.id);
        const c = coords[idx];
        const rk = chronoRank.get(b.id) ?? 0;
        const inReplayFrontier = !isLive && (replayRatio - rk) < 0.06 && (replayRatio - rk) >= -0.01;
        const isWork = inReplayFrontier || b.status === 'working' || b.status === 'queued';
        const [gate, gateLabel] = approvalGate(b, latestWf.targetQualityScore);
        const isDone = !inReplayFrontier && (b.status === 'done' || gate === 'approved');
        const isReview = Boolean(b.awaitingApproval) && !inReplayFrontier;
        const hue = arcadeBeeHue(b.id, b.provider);
        const scoreInfo = Number.isFinite(b.approvalScore)
          ? `Queen ${b.approvalScore}/10`
          : (Number.isFinite(b.builderScore) ? `${b.builderScore}/10` : gateLabel);
        const actor = upsertActor(
          b,
          c.x,
          c.y - 8,
          hue,
          {
            isWork,
            isDone,
            isReview,
            isEscalated: Boolean(b.escalated),
            tipTitle: `${b.id} · ${b.title || 'Worker'}`,
            tipBody: `${cleanModelName(b.model, b.provider)} · ${scoreInfo} · ${fmtCompactDuration(b.elapsedSec)} — click to open Inspector`,
          },
          launchNewBees,
          forceRelaunchAll,
          launchStaggerRef,
        );
        placedHexes.push({
          kind: 'worker',
          bee: b,
          actor,
          x: c.x,
          y: c.y,
          ring: c.ring,
          modelShort: cleanModelName(b.model, b.provider),
          scoreInfo,
        });
      });
    } else {
      // === MACRO EXPANDING MULTI-RING HONEYCOMB (ALL Goals in spiral axial rings — NO 6-hex cap!) ===
      const coords = generateOuterHexCoords(allGoalGroups.length);

      allGoalGroups.forEach((group, gIdx) => {
        const slot = coords[gIdx];
        const sortedBees = [...group.bees].sort((a, b) => {
          const rank = (x) => (x.status === 'working' ? 0 : (x.awaitingApproval ? 1 : (x.status === 'failed' ? 2 : 3)));
          return rank(a) - rank(b);
        });
        const shown = sortedBees.slice(0, 3);
        group._overflow = Math.max(0, sortedBees.length - shown.length);

        const positionsFor = (n) => {
          const yRow = slot.y + 18;
          if (n === 1) return [[slot.x, yRow]];
          if (n === 2) return [[slot.x - 28, yRow], [slot.x + 28, yRow]];
          return [[slot.x - 42, yRow], [slot.x, yRow + 16], [slot.x + 42, yRow]];
        };
        const beeCoords = positionsFor(shown.length);

        let gDone = 0;
        let gWork = 0;
        let gEsc = 0;
        for (const b of group.bees) {
          const rk = chronoRank.get(b.id) ?? 0;
          const inReplayFrontier = !isLive && (replayRatio - rk) < 0.06 && (replayRatio - rk) >= -0.01;
          const isWork = inReplayFrontier || b.status === 'working' || b.status === 'queued';
          const isDone = !inReplayFrontier && (b.status === 'done' || approvalGate(b, latestWf.targetQualityScore)[0] === 'approved');
          if (isDone) gDone++;
          if (isWork) gWork++;
          if (b.escalated) gEsc++;
        }
        group._doneCount = gDone;
        group._workCount = gWork;
        group._escCount = gEsc;
        group._allDone = group.bees.length > 0 && gDone === group.bees.length;

        const prevB = hexBloom.get(group.key) || { wasDone: group._allDone, flash: 0 };
        if (group._allDone && !prevB.wasDone) prevB.flash = 1.0;
        prevB.wasDone = group._allDone;
        hexBloom.set(group.key, prevB);

        shown.forEach((b, bIdx) => {
          seenIds.add(b.id);
          const [tx, ty] = beeCoords[bIdx];
          const rk = chronoRank.get(b.id) ?? 0;
          const inReplayFrontier = !isLive && (replayRatio - rk) < 0.06 && (replayRatio - rk) >= -0.01;
          const isWork = inReplayFrontier || b.status === 'working' || b.status === 'queued';
          const [gate, gateLabel] = approvalGate(b, latestWf.targetQualityScore);
          const isDone = !inReplayFrontier && (b.status === 'done' || gate === 'approved');
          const isReview = Boolean(b.awaitingApproval) && !inReplayFrontier;
          const hue = arcadeBeeHue(b.id, b.provider);
          const scoreInfo = Number.isFinite(b.approvalScore)
            ? `Queen ${b.approvalScore}/10`
            : (Number.isFinite(b.builderScore) ? `${b.builderScore}/10` : gateLabel);
          upsertActor(
            b,
            tx,
            ty,
            hue,
            {
              isWork,
              isDone,
              isReview,
              isEscalated: Boolean(b.escalated),
              tipTitle: `${b.id} · ${b.title || 'Worker'}`,
              tipBody: `${cleanModelName(b.model, b.provider)} · ${scoreInfo} · ${fmtCompactDuration(b.elapsedSec)} — click hex to zoom in`,
            },
            launchNewBees,
            forceRelaunchAll,
            launchStaggerRef,
          );
        });

        placedHexes.push({
          kind: 'goal',
          group,
          x: slot.x,
          y: slot.y,
          ring: slot.ring,
        });
      });
    }

    for (const [id, actor] of beeActors.entries()) {
      if (!seenIds.has(id)) {
        actor.visible = false;
        if (actor.sprite) actor.sprite.visible = false;
      }
    }

    if (!userMovedCam) {
      const fit = computeFitCamera();
      tgtCamX = fit.x;
      tgtCamY = fit.y;
      tgtCamScale = fit.scale;
    }

    labelDirty = true;
    syncToolbarDom();
  }

  function syncToolbarDom() {
    if (typeof document === 'undefined') return;
    const slider = document.getElementById('hive-timeline-slider');
    const playBtn = document.getElementById('hm-hive-play-btn');
    const livePill = document.getElementById('hm-hive-live-pill');
    const liveLbl = document.getElementById('hm-hive-live-label');
    const backBtn = document.getElementById('hm-hive-back-btn');
    const metaEl = document.getElementById('hm-hive-events-meta');
    const tipEl = document.getElementById('hm-hive-legend-tip');

    const isLive = replayRatio >= 0.999 && !replayPlaying;
    const pct = Math.max(0, Math.min(100, Math.round(replayRatio * 100)));
    const curEvt = Math.max(1, Math.round(totalEventsCount * Math.max(0.01, replayRatio)));

    if (slider && document.activeElement !== slider) slider.value = String(pct);
    if (playBtn) {
      playBtn.classList.toggle('active', replayPlaying);
      playBtn.textContent = replayPlaying ? '❚❚' : '▶';
    }
    if (livePill) livePill.classList.toggle('is-live', isLive);
    if (liveLbl) liveLbl.textContent = isLive ? 'Live' : `Replay ${curEvt}/${totalEventsCount}`;

    if (backBtn) {
      backBtn.style.display = zoomedGoalKey ? 'inline-flex' : 'none';
    }
    if (metaEl) {
      if (zoomedGoalKey) {
        metaEl.innerHTML = `<strong>${escHtml(zoomedGoalTitle)}</strong> · ${placedHexes.length} worker cells`;
      } else {
        metaEl.innerHTML = `<strong>${allGoalGroups.length} goals</strong> · ${latestWorkers.length} workers · Expanding PixiJS Hive`;
      }
    }
    if (tipEl) {
      tipEl.textContent = zoomedGoalKey
        ? 'Click any worker hex to open Inspector · Click center or Esc to return to All Goals'
        : 'Click any Goal hex to zoom into its workers · Scroll to zoom · Drag to pan';
    }

    const speedSeg = document.getElementById('hm-hive-speed-seg');
    if (speedSeg) {
      speedSeg.querySelectorAll('.hm-hive-speed-btn').forEach((btn) => {
        const isAct = Number(btn.dataset.speed) === Number(replaySpeed);
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
      });
    }

    const totalW = latestWorkers.length;
    const activeStepIdx = isLive ? totalW - 1 : Math.max(0, Math.min(totalW - 1, Math.round(replayRatio * totalW) - 1));
    const tlCounter = document.getElementById('hm-hive-tl-counter');
    if (tlCounter) tlCounter.textContent = `${Math.min(totalW, activeStepIdx + 1)} / ${totalW} steps`;
    const tlList = document.getElementById('hm-hive-timeline-list');
    if (tlList) {
      const rows = tlList.querySelectorAll('.hm-hive-tl-row');
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const idx = Number(row.dataset.stepIndex);
        row.classList.toggle('is-current', idx === activeStepIdx);
        row.classList.toggle('is-past', idx < activeStepIdx);
        row.classList.toggle('is-future', idx > activeStepIdx);
      }
    }
  }

  function redrawLabelLayer(isDark) {
    if (!labelCtx || !labelCanvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    labelCtx.clearRect(0, 0, STAGE_W, STAGE_H);

    const ink = isDark ? '#f3f4f6' : '#111827';
    const muted = isDark ? '#9ca3af' : '#64748b';
    const accent = isDark ? '#fde68a' : '#92400e';
    const uiFont = '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';
    const monoFont = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const sc = camScale;
    const titleSz = Math.max(8.2, Math.min(13.5, 11.2 * sc));
    const subSz = Math.max(7.4, Math.min(11.5, 9.8 * sc));
    const lineGap = Math.max(titleSz * 1.22, 13 * sc);
    const subGap = Math.max(subSz * 1.32, 14 * sc);

    labelCtx.textAlign = 'center';
    labelCtx.textBaseline = 'middle';

    // Center Hub label (Queen Bee Coordinator in Macro view, OR Goal Hub title in Zoomed view!)
    const cPt = worldToScreen(0, 0);
    if (zoomedGoalKey) {
      const activeGroup = allGoalGroups.find((g) => g.key === zoomedGoalKey);
      const lines = wrapTitle(zoomedGoalTitle, 14);
      labelCtx.font = `700 ${titleSz.toFixed(1)}px ${uiFont}`;
      labelCtx.fillStyle = accent;
      let nextY = cPt.y + 18 * sc;
      if (lines.length === 1) {
        labelCtx.fillText(lines[0], cPt.x, nextY);
        nextY += subGap;
      } else {
        labelCtx.fillText(lines[0], cPt.x, cPt.y + 13 * sc);
        labelCtx.fillText(lines[1], cPt.x, cPt.y + 13 * sc + lineGap);
        nextY = cPt.y + 13 * sc + lineGap + subGap;
      }
      labelCtx.font = `550 ${subSz.toFixed(1)}px ${monoFont}`;
      labelCtx.fillStyle = muted;
      const done = activeGroup?._doneCount ?? 0;
      const tot = activeGroup?.bees?.length ?? 0;
      labelCtx.fillText(`${done}/${tot} done`, cPt.x, nextY);
    } else {
      const totalShown = latestWorkers.length;
      const isLive = replayRatio >= 0.999 && !replayPlaying;
      const activeCount = isLive ? totalShown : Math.round(totalShown * replayRatio);
      const doneCount = allGoalGroups.reduce((acc, g) => acc + (g._doneCount || 0), 0);
      labelCtx.font = `700 ${titleSz.toFixed(1)}px ${uiFont}`;
      labelCtx.fillStyle = ink;
      const qTitleY = cPt.y + Math.max(15, 23 * sc);
      labelCtx.fillText('Queen Bee', cPt.x, qTitleY);
      labelCtx.font = `550 ${subSz.toFixed(1)}px ${monoFont}`;
      labelCtx.fillStyle = muted;
      labelCtx.fillText(`${doneCount} of ${activeCount} done`, cPt.x, qTitleY + subGap);
    }

    // Outer Hex Labels
    for (const h of placedHexes) {
      const pt = worldToScreen(h.x, h.y);
      if (pt.x < -90 || pt.x > STAGE_W + 90 || pt.y < -90 || pt.y > STAGE_H + 90) continue;

      if (h.kind === 'goal') {
        const g = h.group;
        const lines = wrapTitle(g.title, 15);
        labelCtx.font = `680 ${titleSz.toFixed(1)}px ${uiFont}`;
        labelCtx.fillStyle = ink;
        const baseY = pt.y - 36 * sc;
        let countY;
        if (lines.length === 1) {
          labelCtx.fillText(lines[0], pt.x, baseY);
          countY = baseY + subGap;
        } else {
          const y0 = baseY - lineGap * 0.45;
          const y1 = y0 + lineGap;
          labelCtx.fillText(lines[0], pt.x, y0);
          labelCtx.fillText(lines[1], pt.x, y1);
          countY = y1 + subGap * 0.95;
        }
        labelCtx.font = `550 ${subSz.toFixed(1)}px ${monoFont}`;
        labelCtx.fillStyle = muted;
        labelCtx.fillText(`${g._doneCount}/${g.bees.length}`, pt.x, countY);

        if (g._overflow > 0 && sc >= 0.50) {
          labelCtx.font = `650 ${Math.max(8, 9.5 * sc).toFixed(1)}px ${monoFont}`;
          labelCtx.fillStyle = accent;
          labelCtx.fillText(`+${g._overflow} more`, pt.x, pt.y + 52 * sc);
        }
      } else {
        // Zoomed-In Individual Worker Hex Label!
        labelCtx.font = `680 ${titleSz.toFixed(1)}px ${monoFont}`;
        labelCtx.fillStyle = ink;
        const wTitleY = pt.y + Math.max(15, 21 * sc);
        labelCtx.fillText(shortHandle(h.bee, 11), pt.x, wTitleY);
        labelCtx.font = `500 ${Math.max(7.5, 9 * sc).toFixed(1)}px ${uiFont}`;
        labelCtx.fillStyle = muted;
        labelCtx.fillText(`${h.modelShort.slice(0, 14)} · ${h.scoreInfo}`, pt.x, wTitleY + subGap);
      }
    }

    if (labelSource) labelSource.update();
    labelDirty = false;
  }

  function stepActorsAndTrails(dt) {
    let anySettled = false;

    for (const actor of beeActors.values()) {
      if (!actor.visible) continue;

      if (actor.flightT < 1) {
        if (actor.flightDelay > 0) {
          actor.flightDelay = Math.max(0, actor.flightDelay - dt);
        } else {
          const prevT = actor.flightT;
          actor.flightT = Math.min(1, actor.flightT + dt / actor.flightDur);
          const e = easeOutCubic(actor.flightT);
          const targetPt = { x: actor.targetX, y: actor.targetY };
          const pos = cubicBezier(actor.start, actor.ctrl1, actor.ctrl2, targetPt, e);
          const tan = cubicTangent(actor.start, actor.ctrl1, actor.ctrl2, targetPt, Math.min(0.98, e));
          actor.x = pos.x;
          actor.y = pos.y;
          const tangentAng = Math.atan2(tan.y, tan.x);
          actor.rot = Math.max(-0.55, Math.min(0.55, Math.sin(tangentAng) * 0.45)) * (1 - e);

          if (simTime - actor.lastTrailT > 0.036 && pollenTrails.length < 220) {
            actor.lastTrailT = simTime;
            pollenTrails.push({
              x: actor.x + (Math.random() - 0.5) * 6,
              y: actor.y + (Math.random() - 0.5) * 5,
              vx: -tan.x * 0.035 + (Math.random() - 0.5) * 12,
              vy: -tan.y * 0.035 + (Math.random() - 0.5) * 12,
              r: 1.4 + Math.random() * 1.8,
              life: 0,
              maxLife: 0.55 + Math.random() * 0.35,
              color: Math.random() < 0.65 ? 0xf5b942 : 0xfef08a,
            });
          }

          if (prevT < 0.92 && actor.flightT >= 0.92) anySettled = true;
        }
      } else {
        const bobAmp = actor.isWork ? 2.8 : 0.75;
        const speed = actor.isWork ? 3.2 : 1.1;
        actor.x = actor.targetX + Math.sin(simTime * speed + actor.phase) * (bobAmp * 0.75);
        actor.y = actor.targetY + Math.cos(simTime * speed * 1.35 + actor.phase) * bobAmp;
        actor.rot = actor.isWork ? Math.sin(simTime * speed * 1.1 + actor.phase) * 0.08 : 0;
      }

      if (actor.sprite) {
        actor.sprite.visible = actor.flightDelay <= 0 || actor.flightT > 0;
        actor.sprite.x = actor.x;
        actor.sprite.y = actor.y;
        actor.sprite.rotation = actor.rot;
        const flying = actor.flightT < 1;
        const wingRate = flying ? 34 : 24;
        const wingFrame = flying || actor.isWork
          ? (Math.sin(simTime * wingRate + actor.phase) > 0 ? 'up' : 'down')
          : 'rest';
        const tex = beeTexCache.get(`${actor.hue}-${wingFrame}`);
        if (tex && actor.sprite.texture !== tex) actor.sprite.texture = tex;
        const isHov = hoveredBeeId === actor.bee.id || latestSelectedId === actor.bee.id;
        const sc = isHov ? 1.18 : (zoomedGoalKey ? 1.08 : (flying ? 1.04 : 0.92));
        actor.sprite.scale.set(sc, sc);
      }
    }

    for (let i = pollenTrails.length - 1; i >= 0; i--) {
      const p = pollenTrails[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        pollenTrails.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (const b of hexBloom.values()) {
      if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * 1.4);
    }

    if (anySettled) labelDirty = true;
  }

  // Refined Organic Glowing Golden Pheromone Light-Thread (ZERO arcade blue orbs!)
  function drawGoldenPheromoneThread(sx, sy, ex, ey, phase, isDark) {
    const vx = ex - sx;
    const vy = ey - sy;
    const dist = Math.hypot(vx, vy) || 1;
    const mx = (sx + ex) * 0.5 - (vy / dist) * Math.min(42, dist * 0.16);
    const my = (sy + ey) * 0.5 + (vx / dist) * Math.min(42, dist * 0.16);

    // Whisper-soft organic golden silk base thread
    const segs = 20;
    const baseAlpha = isDark ? 0.24 : 0.30;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const q0x = (1 - t0) * (1 - t0) * sx + 2 * (1 - t0) * t0 * mx + t0 * t0 * ex;
      const q0y = (1 - t0) * (1 - t0) * sy + 2 * (1 - t0) * t0 * my + t0 * t0 * ey;
      const q1x = (1 - t1) * (1 - t1) * sx + 2 * (1 - t1) * t1 * mx + t1 * t1 * ex;
      const q1y = (1 - t1) * (1 - t1) * sy + 2 * (1 - t1) * t1 * my + t1 * t1 * ey;
      arcGfx.moveTo(q0x, q0y).lineTo(q1x, q1y).stroke({ color: 0xdda236, width: 1.4, alpha: baseAlpha });
    }

    // Flowing organic golden pheromone light-wave sliding gracefully along the curve!
    const headT = ((simTime * 0.48) + phase * 0.23) % 1;
    const tailSpan = 0.28;
    const waveSegs = 10;
    for (let s = 0; s < waveSegs; s++) {
      const u0 = s / waveSegs;
      const u1 = (s + 1) / waveSegs;
      const t0 = Math.max(0, headT - (1 - u0) * tailSpan);
      const t1 = Math.max(0, headT - (1 - u1) * tailSpan);
      if (t1 <= t0 + 0.001) continue;
      const q0x = (1 - t0) * (1 - t0) * sx + 2 * (1 - t0) * t0 * mx + t0 * t0 * ex;
      const q0y = (1 - t0) * (1 - t0) * sy + 2 * (1 - t0) * t0 * my + t0 * t0 * ey;
      const q1x = (1 - t1) * (1 - t1) * sx + 2 * (1 - t1) * t1 * mx + t1 * t1 * ex;
      const q1y = (1 - t1) * (1 - t1) * sy + 2 * (1 - t1) * t1 * my + t1 * t1 * ey;
      const bell = Math.sin(u1 * Math.PI); // softly tapered luminous filament (no hard dot!)
      arcGfx.moveTo(q0x, q0y).lineTo(q1x, q1y).stroke({
        color: u1 > 0.65 ? 0xfef08a : 0xf5b942,
        width: 1.5 + bell * 2.2,
        alpha: bell * (isDark ? 0.78 : 0.72),
      });
    }
  }

  function drawPixiScene(isDark) {
    hexGfx.clear();
    arcGfx.clear();

    world.position.set(camX, camY);
    world.scale.set(camScale, camScale);

    const surfaceHex = isDark ? 0x161922 : 0xffffff;
    const borderNeutral = isDark ? 0x333a4a : 0xd8dee6;
    const doneStroke = isDark ? 0x4aa560 : 0x5b9a68;
    const doneFill = isDark ? 0x22c55e : 0x4aa560;
    const buzzStroke = 0xdda236;
    const escStroke = 0xa855f7;

    const anyActive = zoomedGoalKey
      ? placedHexes.some((h) => h.actor?.isWork)
      : allGoalGroups.some((g) => g._workCount > 0);
    const allComplete = placedHexes.length > 0 && (zoomedGoalKey
      ? placedHexes.every((h) => h.actor?.isDone)
      : allGoalGroups.every((g) => g._allDone));

    // Gentle golden pheromone pulse rings radiating from Center Hub when active or replaying
    if (anyActive || replayPlaying) {
      for (let k = 0; k < 2; k++) {
        const u = ((simTime * 0.42) + k * 0.5) % 1;
        const rad = HEX_R * (0.76 + u * 0.65);
        const alpha = (1 - u) * (isDark ? 0.24 : 0.18);
        hexGfx.poly(hexVerts(0, 0, rad)).stroke({ color: 0xf5b942, width: 1.5, alpha });
      }
    }

    // Center Hub Hex (Queen Bee Coordinator in Macro view, OR Goal Hub in Zoomed view!)
    const centerStroke = anyActive ? buzzStroke : (allComplete ? doneStroke : borderNeutral);
    hexGfx.poly(hexVerts(0, 0, HEX_R)).fill({ color: surfaceHex, alpha: 0.96 }).stroke({ color: centerStroke, width: 2.2, alpha: 0.96 });

    // Outer Expanding Spiral Ring Hexes (Macro Goal Hexes OR Zoomed Inner Worker Hexes!)
    for (const h of placedHexes) {
      const key = h.kind === 'goal' ? h.group.key : h.bee.id;
      const isHov = hoveredHexKey === key;
      const bloom = h.kind === 'goal' ? (hexBloom.get(key)?.flash || 0) : 0;

      let strokeCol = borderNeutral;
      let fillCol = surfaceHex;
      let fillAlpha = isDark ? 0.92 : 0.96;
      let strokeW = isHov ? 2.6 : 1.6;

      if (h.kind === 'goal') {
        const g = h.group;
        if (g._workCount > 0) {
          strokeCol = buzzStroke;
          fillCol = 0xf5b942;
          fillAlpha = isDark ? 0.11 : 0.09;
          strokeW = isHov ? 2.8 : 2.1;
        } else if (g._allDone) {
          strokeCol = doneStroke;
          fillCol = doneFill;
          fillAlpha = (isDark ? 0.10 : 0.09) + bloom * 0.16;
          strokeW = isHov ? 2.6 : 1.9;
        } else if (g._escCount > 0) {
          strokeCol = escStroke;
          fillCol = 0xa855f7;
          fillAlpha = isDark ? 0.10 : 0.08;
          strokeW = isHov ? 2.6 : 1.9;
        }
      } else {
        const a = h.actor;
        if (a.isWork) {
          strokeCol = buzzStroke;
          fillCol = 0xf5b942;
          fillAlpha = isDark ? 0.12 : 0.10;
          strokeW = isHov ? 2.8 : 2.1;
        } else if (a.isEscalated) {
          strokeCol = escStroke;
          fillCol = 0xa855f7;
          fillAlpha = isDark ? 0.11 : 0.09;
          strokeW = isHov ? 2.6 : 1.9;
        } else if (a.isDone) {
          strokeCol = doneStroke;
          fillCol = doneFill;
          fillAlpha = isDark ? 0.10 : 0.09;
          strokeW = isHov ? 2.6 : 1.9;
        }
      }

      const verts = hexVerts(h.x, h.y, HEX_R);
      hexGfx.poly(verts).fill({ color: surfaceHex, alpha: 0.96 });
      if (fillCol !== surfaceHex) {
        hexGfx.poly(verts).fill({ color: fillCol, alpha: fillAlpha });
      }
      hexGfx.poly(verts).stroke({ color: isHov ? 0xf5b942 : strokeCol, width: strokeW, alpha: 0.96 });

      if (bloom > 0.02) {
        hexGfx.poly(hexVerts(h.x, h.y, HEX_R + (1 - bloom) * 14)).stroke({ color: 0x4ade80, width: 2, alpha: bloom * 0.6 });
      }

      // Organic Golden Pheromone Thread between Center Hub & active Goal / Worker hex!
      const showThread = h.kind === 'goal' ? (h.group._workCount > 0) : (h.actor.isWork || h.actor.isReview);
      if (showThread) {
        const d = Math.hypot(h.x, h.y) || 1;
        const sx = (h.x / d) * (HEX_R * 0.52);
        const sy = (h.y / d) * (HEX_R * 0.52);
        const ex = h.x - (h.x / d) * (HEX_R * 0.52);
        const ey = h.y - (h.y / d) * (HEX_R * 0.52);
        drawGoldenPheromoneThread(sx, sy, ex, ey, (hashStr(key) % 628) / 100, isDark);
      }
    }

    // Center Queen Bee Sprite (Macro & Zoomed Goal Hub)
    if (queenSprite) {
      const qBuzz = anyActive || replayPlaying;
      queenSprite.x = Math.sin(simTime * 1.4) * (qBuzz ? 2.4 : 0.9);
      queenSprite.y = (zoomedGoalKey ? -22 : -16) + Math.cos(simTime * 2.2) * (qBuzz ? 2.6 : 1.0);
      queenSprite.scale.set(zoomedGoalKey ? 0.82 : 1.0);
      const qUp = qBuzz ? (Math.sin(simTime * 24) > 0) : true;
      const qTex = qUp ? queenTexUp : queenTexDown;
      if (queenSprite.texture !== qTex) queenSprite.texture = qTex;
    }

    // Golden pollen sparkle trails from flying-in bees
    for (let i = 0; i < pollenTrails.length; i++) {
      const p = pollenTrails[i];
      const a = Math.max(0, 1 - p.life / p.maxLife);
      arcGfx.circle(p.x, p.y, p.r * (0.5 + 0.5 * a)).fill({ color: p.color, alpha: a * 0.85 });
    }

    // Per-bee luminous golden pollen flight ribbons & status dots
    for (const actor of beeActors.values()) {
      if (!actor.visible || (actor.flightDelay > 0 && actor.flightT === 0)) continue;

      if (actor.flightT > 0.02 && actor.flightT < 0.99) {
        const eNow = easeOutCubic(actor.flightT);
        const targetPt = { x: actor.targetX, y: actor.targetY };
        const steps = 10;
        const tStart = Math.max(0, eNow - 0.36);
        let prevPt = cubicBezier(actor.start, actor.ctrl1, actor.ctrl2, targetPt, tStart);
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const pt = cubicBezier(actor.start, actor.ctrl1, actor.ctrl2, targetPt, tStart + (eNow - tStart) * u);
          arcGfx.moveTo(prevPt.x, prevPt.y).lineTo(pt.x, pt.y).stroke({
            color: 0xf5b942,
            width: 1.1 + u * 1.8,
            alpha: u * 0.58,
          });
          prevPt = pt;
        }
      }

      if (hoveredBeeId === actor.bee.id || latestSelectedId === actor.bee.id) {
        arcGfx.circle(actor.x, actor.y, 19).stroke({ color: 0xf5b942, width: 1.8, alpha: 0.88 });
      }

      if (actor.flightT >= 0.9) {
        if (actor.isWork) {
          const p = 0.55 + 0.45 * Math.sin(simTime * 5 + actor.phase);
          arcGfx.circle(actor.x + 14, actor.y - 11, 3.0).fill({ color: 0xf5b942, alpha: p });
        } else if (actor.isEscalated) {
          arcGfx.circle(actor.x + 14, actor.y - 11, 2.6).fill({ color: 0xa855f7, alpha: 0.95 });
        } else if (actor.isDone) {
          arcGfx.circle(actor.x + 14, actor.y - 11, 2.5).fill({ color: 0x22c55e, alpha: 0.95 });
        }
      }
    }

    const camSig = `${camX.toFixed(1)}:${camY.toFixed(1)}:${camScale.toFixed(3)}:${zoomedGoalKey || ''}`;
    if (labelDirty || camSig !== lastCamSig || lastTheme !== (isDark ? 'dark' : 'light')) {
      lastCamSig = camSig;
      lastTheme = isDark ? 'dark' : 'light';
      redrawLabelLayer(isDark);
    }

    drawPixiBubbles();
    renderer.render(stage);
  }

  function drawFallback2D(isDark) {
    if (!fallbackCtx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = fallbackCtx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, STAGE_W, STAGE_H);
    const surfaceHex = isDark ? '#161922' : '#ffffff';
    const borderNeutral = isDark ? '#333a4a' : '#d8dee6';

    const drawHex = (wx, wy, stroke) => {
      const p = worldToScreen(wx, wy);
      const v = hexVerts(p.x, p.y, HEX_R * camScale);
      c.beginPath();
      c.moveTo(v[0], v[1]);
      for (let i = 2; i < v.length; i += 2) c.lineTo(v[i], v[i + 1]);
      c.closePath();
      c.fillStyle = surfaceHex;
      c.fill();
      c.strokeStyle = stroke;
      c.lineWidth = 2;
      c.stroke();
    };
    drawHex(0, 0, '#dda236');
    for (const h of placedHexes) {
      drawHex(h.x, h.y, borderNeutral);
    }
    if (labelCanvas) {
      if (labelDirty) redrawLabelLayer(isDark);
      c.drawImage(labelCanvas, 0, 0, STAGE_W, STAGE_H);
    }
    drawDeliberation((_index, label, color, x, y, alpha) => {
      c.save();
      c.translate(x - Math.max(13, label.length * 6 + 5), y - 28);
      c.scale(2, 2);
      c.globalAlpha = alpha;
      drawPixelBubble(c, label, color);
      c.restore();
    });
  }

  function tick(now) {
    rafId = null;
    if (!mountedHost || !mountedHost.isConnected || document.hidden) return;
    if (lastFrameT === null) lastFrameT = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameT) / 1000));
    lastFrameT = now;
    simTime += dt;

    // Smooth camera spring lerp
    if (!draggingCam) {
      const k = Math.min(1, dt * 10);
      camX += (tgtCamX - camX) * k;
      camY += (tgtCamY - camY) * k;
      camScale += (tgtCamScale - camScale) * k;
    }

    if (replayPlaying) {
      const totalW = Math.max(12, latestWorkers.length);
      const ratioPerSec = (2.6 / totalW) * replaySpeed;
      const prevBucket = Math.floor(replayRatio * Math.max(1, latestWorkers.length));
      replayRatio = Math.min(1, replayRatio + dt * ratioPerSec);
      const nextBucket = Math.floor(replayRatio * Math.max(1, latestWorkers.length));
      if (nextBucket !== prevBucket) {
        rebuildSceneLayout({ launchNewBees: true, forceRelaunchAll: false });
      } else {
        syncToolbarDom();
      }
      if (replayRatio >= 1) {
        replayPlaying = false;
        rebuildSceneLayout({ launchNewBees: true, forceRelaunchAll: false });
        onReplayStateChange?.({ replayRatio, replayPlaying, replaySpeed });
      }
    }

    stepActorsAndTrails(dt);

    const isDark = document.documentElement.dataset.theme !== 'light';
    if (pixiReady && renderer) {
      drawPixiScene(isDark);
    } else if (pixiFailed) {
      drawFallback2D(isDark);
    }

    rafId = requestAnimationFrame(tick);
  }

  function mount(hostEl, { swarm, nonQueenWorkers, wf, selectedBeeId, animatedBees }) {
    if (!hostEl) return;
    mountedHost = hostEl;
    const initial = !firstEntryTriggered || latestSwarm?.activeProjectId !== swarm.activeProjectId;
    latestSwarm = swarm;
    latestWorkers = nonQueenWorkers;
    latestWf = wf;
    latestSelectedId = selectedBeeId;
    animateBees = animatedBees !== false;
    if (animateBees) updateDeliberation(nonQueenWorkers, initial);
    else { handoffs.clear(); deliberation = []; }

    const sig = `${swarm.activeProjectId}:${nonQueenWorkers.length}:${nonQueenWorkers.slice(0, 6).map((b) => `${b.id}:${b.status}:${b.awaitingApproval}`).join(',')}`;
    const dataChanged = sig !== lastDataSig;
    lastDataSig = sig;

    if (!firstEntryTriggered) {
      firstEntryTriggered = true;
      pollenTrails.length = 0;
      rebuildSceneLayout({ launchNewBees: !isReducedMotion(), forceRelaunchAll: !isReducedMotion() });
      resetCamera(true);
    } else if (dataChanged || placedHexes.length === 0) {
      rebuildSceneLayout({ launchNewBees: !isReducedMotion(), forceRelaunchAll: false });
    } else {
      syncToolbarDom();
    }

    if (pixiReady && renderer) {
      attachCanvasToHost(renderer.canvas);
    } else if (pixiFailed) {
      attachCanvasToHost(ensureFallbackCanvas());
    } else {
      void initPixi().then((ok) => {
        if (!mountedHost || !mountedHost.isConnected) return;
        if (ok && renderer) {
          attachCanvasToHost(renderer.canvas);
        } else {
          attachCanvasToHost(ensureFallbackCanvas());
        }
      });
    }

    if (rafId === null && !document.hidden) {
      lastFrameT = null;
      rafId = requestAnimationFrame(tick);
    }
  }

  function stop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    replayPlaying = false;
    mountedHost = null;
    firstEntryTriggered = false;
    zoomedGoalKey = null;
    zoomedGoalTitle = '';
    hoveredBeeId = null;
    hoveredHexKey = null;
    onHideTooltip?.();
  }

  function pause() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameT = null;
  }

  function resume() {
    if (mountedHost && mountedHost.isConnected && !document.hidden && rafId === null) {
      lastFrameT = null;
      rafId = requestAnimationFrame(tick);
    }
  }

  function togglePlay() {
    if (replayPlaying) {
      replayPlaying = false;
    } else {
      if (replayRatio >= 0.98) {
        replayRatio = 0.02;
        beeActors.forEach((a) => { a.visible = false; if (a.sprite) a.sprite.visible = false; });
        pollenTrails.length = 0;
      }
      replayPlaying = true;
      rebuildSceneLayout({ launchNewBees: true, forceRelaunchAll: false });
    }
    syncToolbarDom();
    onReplayStateChange?.({ replayRatio, replayPlaying, replaySpeed });
  }

  function seek(nextRatio) {
    replayPlaying = false;
    const prev = replayRatio;
    replayRatio = Math.max(0, Math.min(1, nextRatio));
    rebuildSceneLayout({ launchNewBees: replayRatio > prev && !isReducedMotion(), forceRelaunchAll: false });
    onReplayStateChange?.({ replayRatio, replayPlaying, replaySpeed });
  }

  function setSpeed(nextSpeed) {
    const valid = [0.5, 1, 2, 4].includes(Number(nextSpeed)) ? Number(nextSpeed) : 1;
    replaySpeed = valid;
    syncToolbarDom();
    onReplayStateChange?.({ replayRatio, replayPlaying, replaySpeed });
  }

  function toggleSpeed() {
    const order = [0.5, 1, 2, 4];
    const idx = order.indexOf(Number(replaySpeed));
    setSpeed(order[(idx + 1) % order.length]);
  }

  function jumpLive() {
    replayPlaying = false;
    replayRatio = 1;
    rebuildSceneLayout({ launchNewBees: !isReducedMotion(), forceRelaunchAll: false });
    onReplayStateChange?.({ replayRatio, replayPlaying, replaySpeed });
  }

  return {
    mount,
    stop,
    pause,
    resume,
    togglePlay,
    seek,
    setSpeed,
    toggleSpeed,
    jumpLive,
    resetCamera: () => resetCamera(false),
    zoomOutToAllGoals,
    isZoomedIn: () => Boolean(zoomedGoalKey),
    zoomFirstGoalForTest: () => {
      if (allGoalGroups.length > 0) zoomIntoGoal(allGoalGroups[0], 0, 0);
    },
    getState: () => ({
      replayRatio,
      replayPlaying,
      replaySpeed,
      goalCount: allGoalGroups.length,
      zoomedGoalKey,
      placedCount: placedHexes.length,
    }),
  };
}
