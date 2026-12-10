// HiveMind v3.7 — 100% Native PixiJS v8 WebGL2 Inspector Scrim Diorama & Arcade Host
// Strictly runs ONLY while the Worker & Review Inspector Drawer is open (0% idle GPU/CPU when closed; pauses on document.hidden).
//
// Features:
//   - Standalone Topographic Wave and MilkDrop, with WebGL2 and Canvas2D rendering
//   - Layer 2 (`weatherLayer`): 100% WebGL2 6-season snowpack/leaves/petals/fireflies + pooled Sprite critters + Critter Hop runner
//     (Visible ONLY in `Seasonal Diorama` and `Critter Hop` — hidden cleanly in all 6 dedicated full-area games!)
//   - Layer 3 (`arcadeLayer`): 6 full-area themed WebGL2 games (`Space Cadet Pinball`, `Neon Brick Breaker`,
//     `Flappy Bee`, `Neon Snake`, `Galaga Swarm`, `Neon Blocks`)
//   - Clean, roomy permanent-DOM bottom-left dropdown trigger (`min-height: 36px`) opening upward (`z-index: 65`) + `SCORE / HI`!

import { Graphics, Sprite, Text } from 'pixi.js';
import { createScrimCritters } from './scrim_critters.js';
import { createPixiScrimGpu } from './scrim_pixi_gpu.js';
import { ARCADE_MODES, createScrimArcade, isScrimVisualizer } from './scrim_arcade.js';
import { createScrimVisualizer } from './scrim_visualizer.js';
import { createSpritePool, clamp } from './games/arcade_common.js';

const COL_W = 4;
const FILL_SECONDS = 900;
const WIND_PERIOD_S = 900;
const WIND_MAX_PXS = 16;
const MAX_SPRAY = 320;
const MAX_WAKES = 32;
const PACK_STORAGE_KEY = 'hivemind_scrim_pack_v1';
const RUNNER_HI_KEY = 'hivemind_scrim_runner_hi_v1';
const PACK_SAMPLES = 96;
const TWO_PI = Math.PI * 2;

const AUTUMN_HEX = [0xd97706, 0xea580c, 0xb91c1c, 0xca8a04, 0x9a3412];
const SPRING_HEX = [0xffd1e0, 0xffe4ee, 0xfff5f8, 0xf8bbd0];
const CHRISTMAS_HEX = [0xf8c654, 0x40d69e, 0xfee894];
const HALLOWEEN_HEX = [0xfc9844, 0xc68afe, 0xffc46c];

export const WAVE_PRESETS = [
  { id: 'swell',        name: 'Topographic Swell' },
  { id: 'interference', name: 'Twin Ripple Interference' },
  { id: 'aurora',       name: 'Aurora Ribbon Harmonics' },
  { id: 'vortex',       name: 'Spiral Vortex Contour' },
  { id: 'canyon',       name: 'Dual Canyon Ridge' },
];

// Pixel-art sprites for Critter Hop (baked ONCE into GPU Textures!)
const RUNNER_PX = 2.8;
const RUNNER_SPRITES = {
  rabbitRun1: [
    '.....aa.....',
    '......aap...',
    '.......aaaa.',
    '..aaaaaaeac.',
    '.caaaaaaaaa.',
    '..aaaaaaaab.',
    '..bb.....bb.',
    '.bb.......bb',
  ],
  rabbitRun2: [
    '....aa......',
    '.....aap....',
    '......aaaa..',
    '..aaaaaaeac.',
    '.caaaaaaaaa.',
    '..aaaaaaaab.',
    '....bb.bb...',
    '...bb...bb..',
  ],
  rabbitDuck: [
    '............',
    '............',
    '............',
    '....aaaa....',
    '.caaaaaaeac.',
    '.aaaaaaaaaab',
    '..bbbbbbbb..',
  ],
  rabbitJump: [
    '.....aa.....',
    '......aaa...',
    '........aaa.',
    '...aaaaaaea.',
    '.ccaaaaaaaa.',
    '..aaaaaaaa..',
    '.bb......bb.',
    'bb........bb',
  ],
  beeFly1: [
    '...ww.ww....',
    '..wccwccw...',
    '..dygdydy...',
    '.ddygdydyd..',
    '..dygdydy...',
  ],
  beeFly2: [
    '............',
    '..dygdydy...',
    '.ddygdydyd..',
    '..dygdydy...',
    '...ww.ww....',
  ],
  owlGlide: [
    'ww....aa....ww',
    'wwww.aeea.wwww',
    '..wwaaaaaaww..',
    '....aaabaa....',
  ],
  snowman: [
    '....dddd....',
    '...dddddd...',
    '....cccc....',
    '...cecoec...',
    '....cccc....',
    '...rrrrrr...',
    '..cccccccc..',
    '.ccckcckccc.',
    '..cccccccc..',
    '.cccccccccc.',
    '.bbbbbbbbbb.',
  ],
  pineStump: [
    '.....gg.....',
    '....gggg....',
    '...gssssg...',
    '..gggggggg..',
    '.ggssssssgg.',
    'gggggggggggg',
    '....tttt....',
    '....tbbt....',
    '...tttttt...',
  ],
  pumpkin: [
    '.....gg.....',
    '....gggg....',
    '..oooooooo..',
    '.oooyoooyoo.',
    '.oooooooooo.',
    '.ooyyyyyyoo.',
    '.oooooooooo.',
    '..dddddddd..',
  ],
  cactus: [
    '....gggg....',
    '.gg.gllg....',
    '.gg.gllg.gg.',
    '.ggggllg.gg.',
    '..gggllgggg.',
    '....gllg....',
    '....gllg....',
    '...dddddd...',
  ],
  honeyPillar: [
    '...yyyyyy...',
    '..yyggggyy..',
    '..ygyyygyy..',
    '..yyggggyy..',
    '..ygyyygyy..',
    '..yyggggyy..',
    '.dddddddddd.',
  ],
};

const OBS_PALETTES = {
  snowman:     { c: '#f8fafc', b: '#cbd5e1', d: '#1e293b', e: '#0f172a', o: '#f97316', r: '#ef4444', k: '#334155' },
  pineStump:   { g: '#15803d', s: '#f1f5f9', t: '#92400e', b: '#78350f' },
  pumpkin:     { g: '#15803d', o: '#ea580c', y: '#fde047', d: '#9a3412' },
  cactus:      { g: '#16a34a', l: '#4ade80', d: '#14532d' },
  honeyPillar: { y: '#f5b942', g: '#fde68a', d: '#92400e' },
  owlGlide:    { w: '#e2e8f0', a: '#94a3b8', b: '#475569', e: '#fde047' },
};

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createInspectorScrimDiorama({ getSeason, getCrittersEnabled, isReducedMotion, isInspectorOpen, playScrimPearlWave, stopScrimPearlWave, onArcadeStateChange }) {
  const pixiGpu = createPixiScrimGpu();
  const visualizer = createScrimVisualizer({ onMilkdropStateChange: updateHud });
  let hudEl = null;
  let hudRefs = null;
  let dropdownOpen = false;
  let rafId = null;

  let mode = 'idle'; // 'idle' | 'open' | 'closing'
  let W = 0;
  let H = 0;
  let dpr = 1;
  let activeSeasonKey = 'winter';
  let arcadeModeId = 'diorama';

  // PixiJS WebGL2 pooled containers bound once GPU initializes
  let particlePool = null;
  let runnerGfx = null;
  let runnerHeroSp = null;
  let runnerObsPool = null;
  let runnerMsgTxt = null;
  let runnerSubTxt = null;
  let pixiPoolsBound = false;

  // Frame performance telemetry (measured live in Chromium!)
  let fpsFrameCount = 0;
  let totalFrames = 0;
  let fpsLastCheck = 0;
  let measuredFps = 60;
  let avgJsMs = 1.0;
  let maxArcadeFrameDtMs = 0;
  let arcadeWarmupFrames = 0;
  let waveRippleBoost = 0;
  let plowCarveTotal = 0;
  let lastMovingFlakes = 0;

  let wavePresetIdx = -1;
  let wavePreset = WAVE_PRESETS[0];
  let startTime = null;
  let lastTime = null;
  let closeStartTime = null;
  let closeDur = 360;

  let cols = 0;
  let heightField = new Float32Array(0);
  let nextField = new Float32Array(0);
  let particles = [];
  let spray = [];
  let wakes = [];
  let lastWallMs = Date.now();
  let lastPersistMs = Date.now();

  const mouse = { x: 0, y: 0, vx: 0, vy: 0, pvx: 0, pvy: 0, active: false, lastMove: 0 };

  // Upgraded Critter Hop Runner (Chrome Dino Benchmark: Jump + Duck under Gliding Owls + Day/Night shifts every 500pts!)
  const runner = {
    active: false,
    dead: false,
    x: 84,
    yOff: 0,
    vy: 0,
    ducking: false,
    fastFall: false,
    score: 0,
    hiScore: readRunnerHi(),
    speed: 240,
    animT: 0,
    obstacles: [],
    nextObsDist: 280,
    lastHudScore: -1,
  };

  function readRunnerHi() {
    try {
      const n = Number(window.localStorage?.getItem(RUNNER_HI_KEY) || 0);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    } catch { return 0; }
  }

  function saveRunnerHi(val) {
    try { window.localStorage?.setItem(RUNNER_HI_KEY, String(Math.floor(val))); } catch { /* ignore */ }
  }

  function emitPuff(x, y, dir, season, count = 3, strength = 1) {
    const isLeaf = season === 'autumn';
    const isPetal = season === 'spring';
    const isEmber = season === 'halloween';
    for (let k = 0; k < count && spray.length < MAX_SPRAY; k++) {
      spray.push({
        kind: isLeaf ? 'leaf' : (isPetal ? 'petal' : (isEmber ? 'ember' : 'snow')),
        x: x + (Math.random() - 0.5) * 8,
        y: y - 1 - Math.random() * 3,
        vx: dir * (22 + Math.random() * 44) * strength + (Math.random() - 0.5) * 28,
        vy: -(24 + Math.random() * 48) * strength,
        r: isLeaf ? (4.0 + Math.random() * 2.5) : (isPetal ? (2.8 + Math.random() * 2) : (1.3 + Math.random() * 1.5)),
        rot: Math.random() * TWO_PI,
        vrot: (Math.random() - 0.5) * 6,
        flip: Math.random() * TWO_PI,
        tint: isLeaf
          ? AUTUMN_HEX[Math.floor(Math.random() * AUTUMN_HEX.length)]
          : (isPetal
            ? SPRING_HEX[Math.floor(Math.random() * SPRING_HEX.length)]
            : (isEmber ? HALLOWEEN_HEX[Math.floor(Math.random() * HALLOWEEN_HEX.length)] : 0xf8fcff)),
        mass: 0.25,
        alpha: 0.78 + Math.random() * 0.20,
        life: 0,
      });
    }
  }

  const critters = createScrimCritters({ emitPuff });
  const arcade = createScrimArcade({ onHudDirty: () => updateHud() });

  function setDropdownOpen(open) {
    dropdownOpen = Boolean(open);
    if (hudRefs?.menuEl) hudRefs.menuEl.classList.toggle('open', dropdownOpen);
    if (hudRefs?.triggerBtn) hudRefs.triggerBtn.setAttribute('aria-expanded', dropdownOpen ? 'true' : 'false');
  }

  function applyArcadeModeImmediate(valid, withOpeningHop = false) {
    if (arcadeModeId === 'milkdrop' && valid !== 'milkdrop') visualizer.hide();
    arcadeModeId = valid;
    maxArcadeFrameDtMs = 0;
    arcadeWarmupFrames = 4;
    if (valid === 'wave') {
      pickFreshWavePreset();
      waveRippleBoost = 0.35;
    }
    if (isScrimVisualizer(valid)) pixiGpu.hide();
    else {
      visualizer.hide();
      preparePixi();
    }
    if (valid === 'milkdrop' && mode === 'open' && W > 0 && H > 0) visualizer.startMilkdrop(W, H, dpr);
    if (pixiGpu.isReady() && !isScrimVisualizer(valid)) {
      const { weatherLayer, arcadeLayer } = pixiGpu.getLayers();
      arcade.mount(arcadeLayer, pixiGpu.getTextures(), pixiGpu.bakePixelTexture);
      const dedicated = valid !== 'diorama' && valid !== 'hop';
      const showWeather = valid === 'diorama' || valid === 'hop';
      if (arcadeLayer) arcadeLayer.visible = dedicated;
      if (weatherLayer) weatherLayer.visible = showWeather;
    }
    if (valid === 'hop') {
      arcade.setMode('hop', W, H);
      startRunner();
      if (withOpeningHop) {
        runner.vy = 430;
        runner.yOff = 2;
        emitPuff(runner.x, runnerGroundY(runner.x), -1, activeSeasonKey, 5, 1.15);
      }
    } else {
      stopRunner();
      arcade.setMode(valid, W, H);
    }
    updateHud();
    onArcadeStateChange?.(arcade.isInteractiveMode());
  }

  function selectArcadeMode(nextId) {
    const valid = ARCADE_MODES.some((m) => m.id === nextId) ? nextId : 'diorama';
    const changed = valid !== arcadeModeId;
    setDropdownOpen(false);

    if (valid === 'milkdrop') {
      // Keep audio initialization inside the mode button's user activation.
      stopScrimPearlWave?.();
      applyArcadeModeImmediate(valid);
      return;
    }
    if (changed && mode === 'open' && !isReducedMotion() && typeof playScrimPearlWave === 'function' && W > 40 && H > 40) {
      playScrimPearlWave({
        w: W,
        h: H,
        durationMs: 600,
        onPeak: () => {
          if (mode === 'open') applyArcadeModeImmediate(valid, false);
        },
      });
    } else {
      applyArcadeModeImmediate(valid, false);
    }
  }

  function capFor(season) {
    if (season === 'summer' || season === 'halloween' || season === 'off') return 0;
    if (season === 'spring') return Math.max(22, H * 0.14);
    return Math.max(64, H * 0.28);
  }

  function initialDriftHeight(season, idx, totalCols) {
    const cap = capFor(season);
    if (cap <= 0) return 0;
    const u = idx / Math.max(1, totalCols - 1);
    const base = season === 'spring' ? 15 : 30;
    const contour = Math.sin(u * Math.PI * 2.4 + 0.5) * 6.5 + Math.cos(u * Math.PI * 5.2 + 1.3) * 3.0;
    return Math.min(cap, Math.max(10, base + contour));
  }

  function targetCount(season) {
    if (season === 'winter') return Math.max(110, Math.min(220, Math.round(W * 0.26)));
    if (season === 'christmas') return Math.max(120, Math.min(230, Math.round(W * 0.28)));
    if (season === 'autumn') return Math.max(42, Math.min(90, Math.round(W * 0.11)));
    if (season === 'spring') return Math.max(48, Math.min(100, Math.round(W * 0.13)));
    if (season === 'summer') return Math.max(48, Math.min(100, Math.round(W * 0.13)));
    if (season === 'halloween') return Math.max(48, Math.min(95, Math.round(W * 0.12)));
    return 0;
  }

  function spawnParticle(season, randomY = false) {
    const depth = 0.25 + Math.random() * 0.75;
    if (season === 'winter' || season === 'christmas') {
      const isBokeh = season === 'christmas' && Math.random() < 0.20;
      const baseVy = isBokeh ? (18 + depth * 22) : (36 + depth * 52);
      return {
        kind: isBokeh ? 'bokeh' : 'snow',
        x: Math.random() * Math.max(1, W),
        y: randomY ? Math.random() * Math.max(1, H) : -4 - Math.random() * 32,
        r: isBokeh ? (3.2 + depth * 3.2) : (1.2 + depth * 2.2),
        vx: 0,
        vy: baseVy,
        baseVy,
        driftPhase: Math.random() * TWO_PI,
        driftAmp: 7 + Math.random() * 14,
        driftFreq: 0.7 + Math.random() * 1.1,
        alpha: isBokeh ? (0.48 + depth * 0.36) : (0.46 + depth * 0.50),
        weight: isBokeh ? 0 : (0.55 + depth * 0.85),
        drag: 1.9 + (1 - depth) * 1.4,
        tint: isBokeh ? CHRISTMAS_HEX[Math.floor(Math.random() * CHRISTMAS_HEX.length)] : 0xf2f8ff,
      };
    }
    if (season === 'autumn') {
      return {
        kind: 'leaf',
        x: Math.random() * Math.max(1, W),
        y: randomY ? Math.random() * Math.max(1, H) : -10 - Math.random() * 40,
        r: 4.4 + depth * 4.2,
        vx: 0,
        vy: 26 + depth * 32,
        baseVy: 26 + depth * 32,
        rot: Math.random() * TWO_PI,
        vrot: (Math.random() - 0.5) * 2.6,
        flip: Math.random() * TWO_PI,
        vflip: 1.8 + Math.random() * 2.4,
        driftPhase: Math.random() * TWO_PI,
        driftAmp: 22 + Math.random() * 28,
        driftFreq: 1.1 + Math.random() * 1.0,
        tint: AUTUMN_HEX[Math.floor(Math.random() * AUTUMN_HEX.length)],
        alpha: 0.70 + depth * 0.26,
        weight: 0.7 + depth * 0.7,
        drag: 2.2,
      };
    }
    if (season === 'spring') {
      return {
        kind: 'petal',
        x: Math.random() * Math.max(1, W),
        y: randomY ? Math.random() * Math.max(1, H) : -8 - Math.random() * 36,
        r: 3.0 + depth * 3.0,
        vx: 0,
        vy: 20 + depth * 26,
        baseVy: 20 + depth * 26,
        rot: Math.random() * TWO_PI,
        vrot: (Math.random() - 0.5) * 2.0,
        flip: Math.random() * TWO_PI,
        vflip: 1.6 + Math.random() * 2.0,
        driftPhase: Math.random() * TWO_PI,
        driftAmp: 16 + Math.random() * 24,
        driftFreq: 0.9 + Math.random() * 1.0,
        tint: SPRING_HEX[Math.floor(Math.random() * SPRING_HEX.length)],
        alpha: 0.62 + depth * 0.34,
        weight: 0.5 + depth * 0.5,
        drag: 2.5,
      };
    }
    if (season === 'halloween') {
      return {
        kind: 'ember',
        x: Math.random() * Math.max(1, W),
        y: randomY ? Math.random() * Math.max(1, H) : H + 6 + Math.random() * 28,
        r: 1.8 + depth * 2.2,
        vx: 0,
        vy: -(14 + depth * 22),
        baseVy: -(14 + depth * 22),
        driftPhase: Math.random() * TWO_PI,
        driftAmp: 14 + Math.random() * 20,
        driftFreq: 0.9 + Math.random() * 1.2,
        tint: HALLOWEEN_HEX[Math.floor(Math.random() * HALLOWEEN_HEX.length)],
        alpha: 0.55 + depth * 0.42,
        weight: 0,
        drag: 1.8,
      };
    }
    // summer fireflies & golden motes
    const isGlint = Math.random() < 0.32;
    return {
      kind: isGlint ? 'glint' : 'mote',
      x: Math.random() * Math.max(1, W),
      y: Math.random() * Math.max(1, H),
      r: isGlint ? (2.2 + depth * 2.0) : (1.1 + depth * 1.5),
      vx: 0,
      vy: 0,
      baseVy: (Math.random() - 0.55) * 11,
      driftPhase: Math.random() * TWO_PI,
      driftAmp: 9 + Math.random() * 15,
      driftFreq: 0.45 + Math.random() * 0.75,
      tint: isGlint ? 0xfff4b4 : 0xffecaf,
      alpha: isGlint ? 0.90 : (0.34 + depth * 0.40),
      weight: 0,
      drag: 1.6,
    };
  }

  function applyElapsedFill(season, elapsedSec) {
    const cap = capFor(season);
    if (cap <= 0 || cols < 2 || elapsedSec <= 0.25) return;
    const clampedSec = Math.min(elapsedSec, FILL_SECONDS * 2.2);
    const refH = season === 'spring' ? cap * 0.55 : Math.max(24, H * 0.14);
    const addH = (refH / FILL_SECONDS) * clampedSec;
    if (addH <= 0) return;
    for (let i = 0; i < cols; i++) {
      heightField[i] = Math.min(cap, Math.max(0, heightField[i] + addH));
    }
  }

  function savePackState() {
    if (cols < 2 || H <= 0 || capFor(activeSeasonKey) <= 0) return;
    try {
      const bins = [];
      for (let k = 0; k < PACK_SAMPLES; k++) {
        const idx = Math.min(cols - 1, Math.round((k / (PACK_SAMPLES - 1)) * (cols - 1)));
        bins.push(Number((heightField[idx] / H).toFixed(4)));
      }
      window.localStorage?.setItem(PACK_STORAGE_KEY, JSON.stringify({ season: activeSeasonKey, savedAt: Date.now(), bins }));
      lastPersistMs = Date.now();
    } catch { /* ignore */ }
  }

  function restorePackState(season) {
    const cap = capFor(season);
    if (cap <= 0 || cols < 2 || H <= 0) return false;
    try {
      const raw = window.localStorage?.getItem(PACK_STORAGE_KEY);
      if (!raw) return false;
      const st = JSON.parse(raw);
      if (!st || st.season !== season || !Array.isArray(st.bins) || st.bins.length < 2) return false;
      const elapsedSec = Math.max(0, (Date.now() - Number(st.savedAt || 0)) / 1000);
      if (elapsedSec > 86400) return false;
      const n = st.bins.length;
      for (let i = 0; i < cols; i++) {
        const u = (i / (cols - 1)) * (n - 1);
        const a = Math.floor(u);
        const b = Math.min(n - 1, a + 1);
        const t = u - a;
        const norm = (Number(st.bins[a]) || 0) * (1 - t) + (Number(st.bins[b]) || 0) * t;
        heightField[i] = Math.min(cap, Math.max(6, norm * H));
      }
      return true;
    } catch { return false; }
  }

  function pickFreshWavePreset() {
    let nextIdx = Math.floor(Math.random() * WAVE_PRESETS.length);
    if (WAVE_PRESETS.length > 1 && nextIdx === wavePresetIdx) {
      nextIdx = (nextIdx + 1 + Math.floor(Math.random() * (WAVE_PRESETS.length - 1))) % WAVE_PRESETS.length;
    }
    wavePresetIdx = nextIdx;
    wavePreset = WAVE_PRESETS[wavePresetIdx];
  }

  function readScrimBounds() {
    if (typeof window === 'undefined') return { w: 0, h: 0 };
    const vw = Math.round(document.documentElement.clientWidth || window.innerWidth);
    const vh = Math.round(window.innerHeight || document.documentElement.clientHeight);
    const drawer = document.getElementById('review-inspector');
    const drawerW = drawer ? drawer.offsetWidth : Math.min(540, vw);
    return { w: Math.max(0, Math.round(vw - drawerW)), h: Math.max(0, vh) };
  }

  function ensureElements() {
    if (typeof document === 'undefined') return false;
    if (!hudEl) {
      // PERMANENT DOM created ONCE — roomy upward-opening bottom-left dropdown menu + SCORE / HI!
      hudEl = document.createElement('div');
      hudEl.id = 'hm-scrim-hud';
      hudEl.className = 'hm-scrim-hud';
      hudEl.style.display = 'none';
      hudEl.innerHTML = `
        <div class="hm-scrim-dd-wrap">
          <div class="hm-scrim-dd-menu" id="hm-scrim-dd-menu" role="menu" aria-label="Hive Arcade games and scrim modes">
            ${ARCADE_MODES.map((m) => `
              <button type="button" class="hm-scrim-dd-item ${m.id === 'diorama' ? 'active' : ''}" role="menuitemradio" aria-checked="${m.id === 'diorama'}" data-scrim-action="pick-mode" data-mode-id="${m.id}">
                <span class="hm-scrim-dd-ico" aria-hidden="true">${m.icon}</span>
                <span class="hm-scrim-dd-copy">
                  <span class="hm-scrim-dd-name">${m.name}</span>
                  <span class="hm-scrim-dd-sub">${m.sub}</span>
                </span>
                <span class="hm-scrim-dd-check" aria-hidden="true">✓</span>
              </button>
            `).join('')}
          </div>
          <button type="button" class="hm-scrim-dd-trigger" id="hm-scrim-dd-trigger" data-scrim-action="toggle-dd" aria-haspopup="menu" aria-expanded="false">
            <span id="hm-scrim-dd-ico">❄</span>
            <span id="hm-scrim-dd-label">Seasonal Diorama</span>
            <span class="hm-scrim-dd-chev" aria-hidden="true">▾</span>
          </button>
        </div>
        <div class="hm-milkdrop-controls" role="group" aria-label="MilkDrop controls" hidden>
          <button type="button" data-scrim-action="milkdrop-prev" aria-label="Previous preset">‹</button>
          <span class="hm-milkdrop-preset" aria-live="polite"></span>
          <button type="button" data-scrim-action="milkdrop-next" aria-label="Next preset">›</button>
          <button type="button" data-scrim-action="milkdrop-auto" aria-label="Auto-cycle presets" aria-pressed="true">Auto</button>
          <button type="button" data-scrim-action="milkdrop-audio" aria-label="Mic / Audio" aria-pressed="false">Mic / Audio</button>
        </div>
        <span class="hm-milkdrop-status" role="status"></span>
        <span class="hm-scrim-hud-score mono" id="hm-scrim-hud-score" style="display:none"></span>
        <span class="hm-scrim-hud-hint" id="hm-scrim-hud-hint">Space · Critter Hop</span>`;

      const stopBubble = (ev) => ev.stopPropagation();
      hudEl.addEventListener('pointerdown', stopBubble);
      hudEl.addEventListener('mousedown', stopBubble);
      hudEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const btn = ev.target.closest('[data-scrim-action]');
        if (!btn) return;
        const act = btn.dataset.scrimAction;
        if (act === 'toggle-dd') {
          setDropdownOpen(!dropdownOpen);
        } else if (act === 'pick-mode') {
          selectArcadeMode(btn.dataset.modeId);
          hudRefs.triggerBtn.focus({ preventScroll: true });
        } else {
          const milkdrop = visualizer.getMilkdrop();
          if (act === 'milkdrop-prev') milkdrop?.stepPreset(-1);
          if (act === 'milkdrop-next') milkdrop?.stepPreset(1);
          if (act === 'milkdrop-auto') milkdrop?.toggleAuto();
          if (act === 'milkdrop-audio') void milkdrop?.toggleAudio();
        }
      });

      document.body.appendChild(hudEl);
      hudRefs = {
        triggerBtn: hudEl.querySelector('#hm-scrim-dd-trigger'),
        triggerIco: hudEl.querySelector('#hm-scrim-dd-ico'),
        triggerLbl: hudEl.querySelector('#hm-scrim-dd-label'),
        menuEl: hudEl.querySelector('#hm-scrim-dd-menu'),
        menuItems: [...hudEl.querySelectorAll('[data-scrim-action="pick-mode"]')],
        scoreEl: hudEl.querySelector('#hm-scrim-hud-score'),
        hintEl: hudEl.querySelector('#hm-scrim-hud-hint'),
        milkdropControls: hudEl.querySelector('.hm-milkdrop-controls'),
        milkdropPreset: hudEl.querySelector('.hm-milkdrop-preset'),
        milkdropStatus: hudEl.querySelector('.hm-milkdrop-status'),
        milkdropAuto: hudEl.querySelector('[data-scrim-action="milkdrop-auto"]'),
        milkdropAudio: hudEl.querySelector('[data-scrim-action="milkdrop-audio"]'),
      };
    }
    return true;
  }

  function updateHud() {
    if (!hudEl || !hudRefs) return;
    if (mode === 'idle' || W < 220) {
      hudEl.style.display = 'none';
      setDropdownOpen(false);
      return;
    }
    hudEl.style.display = 'flex';
    hudEl.style.maxWidth = `${Math.max(220, W - 28)}px`;
    const isGameActive = arcade.isInteractiveMode();
    hudEl.classList.toggle('is-top-dock', isGameActive);
    const isMilkdrop = arcadeModeId === 'milkdrop';
    hudEl.classList.toggle('is-milkdrop', isMilkdrop);
    const milkdrop = isMilkdrop ? visualizer.getMilkdrop()?.state() : null;
    hudRefs.milkdropControls.hidden = !milkdrop;
    if (hudRefs.milkdropStatus.textContent !== (milkdrop?.status || '')) {
      hudRefs.milkdropStatus.textContent = milkdrop?.status || '';
    }
    if (milkdrop) {
      if (hudRefs.milkdropPreset.textContent !== milkdrop.name) hudRefs.milkdropPreset.textContent = milkdrop.name;
      hudRefs.milkdropAuto.textContent = milkdrop.auto ? 'Auto' : 'Lock';
      hudRefs.milkdropAuto.setAttribute('aria-pressed', String(milkdrop.auto));
      hudRefs.milkdropAudio.textContent = milkdrop.pending ? 'Connecting…' : milkdrop.live ? 'Mic Live' : 'Mic / Audio';
      hudRefs.milkdropAudio.disabled = milkdrop.pending;
      hudRefs.milkdropAudio.setAttribute('aria-pressed', String(milkdrop.live));
    }

    const curMode = ARCADE_MODES.find((m) => m.id === arcadeModeId) || ARCADE_MODES[0];
    if (hudRefs.triggerIco) hudRefs.triggerIco.textContent = curMode.icon;
    if (hudRefs.triggerLbl) hudRefs.triggerLbl.textContent = curMode.name;

    for (const btn of hudRefs.menuItems) {
      const isAct = btn.dataset.modeId === arcadeModeId;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-checked', isAct ? 'true' : 'false');
    }

    if (arcadeModeId === 'hop') {
      const scoreStr = String(Math.floor(runner.score)).padStart(4, '0');
      const hiStr = String(Math.floor(runner.hiScore)).padStart(4, '0');
      hudRefs.scoreEl.style.display = 'inline';
      hudRefs.scoreEl.textContent = `HI ${hiStr} · ${scoreStr}`;
      hudRefs.hintEl.textContent = runner.dead ? 'Space · Retry' : curMode.hint;
    } else if (curMode.hasScore) {
      const sm = arcade.getScoreMeta();
      const pad = arcadeModeId === 'flappy' ? 3 : 5;
      const scoreStr = String(Math.floor(sm.score)).padStart(pad, '0');
      const hiStr = String(Math.floor(sm.hi)).padStart(pad, '0');
      hudRefs.scoreEl.style.display = 'inline';
      hudRefs.scoreEl.textContent = `HI ${hiStr} · ${scoreStr}`;
      hudRefs.hintEl.textContent = sm.gameOver ? 'Space · Play Again' : curMode.hint;
    } else {
      hudRefs.scoreEl.style.display = 'none';
      hudRefs.hintEl.textContent = milkdrop ? '' : isMilkdrop ? 'Canvas fallback' : curMode.hint;
    }
    const hudH = hudEl.offsetHeight || 48;
    hudEl.style.setProperty('--hud-dock-y', `${Math.max(0, Math.round(H - hudH - 28))}px`);
  }

  function ensurePixiWeatherPools() {
    if (pixiPoolsBound || !pixiGpu.isReady()) return;
    const { particleContainer, runnerContainer } = pixiGpu.getLayers();
    const textures = pixiGpu.getTextures();
    if (!particleContainer || !runnerContainer || !textures) return;

    particlePool = createSpritePool(particleContainer, textures.crispDot, 260);

    runnerGfx = new Graphics();
    runnerHeroSp = new Sprite();
    runnerHeroSp.anchor.set(0.5, 1.0);
    runnerHeroSp.visible = false;
    runnerMsgTxt = new Text({
      text: 'BONK! · Space to retry',
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12, fontWeight: '700', fill: '#fde047' },
    });
    runnerMsgTxt.anchor.set(0.5);
    runnerMsgTxt.visible = false;
    runnerSubTxt = new Text({
      text: '',
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 10.5, fontWeight: '600', fill: '#cbd5e1' },
    });
    runnerSubTxt.anchor.set(0.5);
    runnerSubTxt.visible = false;

    runnerContainer.addChild(runnerGfx);
    runnerObsPool = createSpritePool(runnerContainer, textures.crispDot, 12);
    runnerContainer.addChild(runnerHeroSp, runnerMsgTxt, runnerSubTxt);
    pixiPoolsBound = true;
  }

  function syncSizeAndField(forceResetSeason = false) {
    const { w: nW, h: nH } = readScrimBounds();
    if (nW < 40 || nH < 40) return false;
    const nDpr = Math.min(1.5, window.devicePixelRatio || 1);
    const season = getSeason();
    const seasonChanged = forceResetSeason || season !== activeSeasonKey;
    const sizeChanged = nW !== W || nH !== H || nDpr !== dpr;
    if (!sizeChanged && !seasonChanged) return true;

    const oldCols = cols;
    const oldField = heightField;
    const oldCap = capFor(activeSeasonKey);

    W = nW;
    H = nH;
    dpr = nDpr;
    activeSeasonKey = season;

    if (pixiGpu.isReady() && !isScrimVisualizer(arcadeModeId)) {
      pixiGpu.resize(W, H, dpr);
      pixiGpu.show();
    }

    cols = Math.max(2, Math.ceil(W / COL_W) + 1);
    heightField = new Float32Array(cols);
    nextField = new Float32Array(cols);

    const newCap = capFor(season);
    if (!seasonChanged && oldCols > 0 && newCap > 0) {
      const ratio = oldCap > 0 ? newCap / oldCap : 1;
      for (let i = 0; i < cols; i++) {
        const src = Math.min(oldCols - 1, Math.round((i / (cols - 1)) * (oldCols - 1)));
        heightField[i] = Math.min(newCap, Math.max(6, oldField[src] * ratio));
      }
    } else if (newCap > 0) {
      if (!restorePackState(season)) {
        for (let i = 0; i < cols; i++) heightField[i] = initialDriftHeight(season, i, cols);
      }
    }

    if (seasonChanged) {
      particles.length = 0;
      spray.length = 0;
      wakes.length = 0;
    }

    const want = targetCount(season);
    while (particles.length < want) particles.push(spawnParticle(season, true));
    if (particles.length > want) particles.length = want;

    updateHud();
    return true;
  }

  function depositAt(col, amount, cap) {
    if (cap <= 0 || amount <= 0) return;
    const k = [0.10, 0.22, 0.36, 0.22, 0.10];
    for (let o = -2; o <= 2; o++) {
      const idx = col + o;
      if (idx >= 0 && idx < cols && heightField[idx] < cap) {
        heightField[idx] = Math.min(cap, heightField[idx] + amount * k[o + 2]);
      }
    }
  }

  function scatterParticles(mx, my, vx, vy, speed) {
    const hitR = Math.min(46, 20 + speed * 0.45);
    const hitR2 = hitR * hitR;
    const ux = vx / speed;
    const uy = vy / speed;
    const svx = Math.max(-500, Math.min(500, vx * 14));
    const svy = Math.max(-220, Math.min(260, vy * 8.5));
    for (let i = 0; i < particles.length; i++) {
      const f = particles[i];
      const dx = f.x - mx;
      const dy = f.y - my;
      const d2 = dx * dx + dy * dy;
      if (d2 >= hitR2 || d2 < 0.001) continue;
      const d = Math.sqrt(d2);
      const falloff = 1 - d / hitR;
      const wt = falloff * falloff;
      const side = (dx * (-uy) + dy * ux) >= 0 ? 1 : -1;
      const bow = (24 + Math.min(90, speed * 3.0)) * wt;
      f.vx += (svx * 0.56 * falloff) + (-uy * side * bow * 0.55);
      f.vy += (svy * 0.35 * falloff) + (ux * side * bow * 0.32);
    }
  }

  function addWakeNode(x, y, vx, vy, pvx, pvy, speed) {
    if (speed < 4) return;
    const ux = vx / speed;
    const uy = vy / speed;
    const cross = pvx * vy - pvy * vx;
    const spinSign = Math.abs(cross) > 4 ? Math.sign(cross) : (wakes.length % 2 === 0 ? 1 : -1);
    const strength = Math.min(1.0, (speed - 3) / 32);
    wakes.push({
      x, y, ux, uy,
      vx: clamp(vx * 16, -560, 560),
      vy: clamp(vy * 9.5, -240, 280),
      spin: spinSign * (45 + strength * 95),
      len: Math.min(96, 42 + speed * 1.25),
      width: Math.min(36, 18 + speed * 0.38),
      age: 0,
      ttl: 0.44 + strength * 0.38,
    });
    if (wakes.length > MAX_WAKES) wakes.shift();
  }

  function sampleWindField(px, py) {
    let wx = 0;
    let wy = 0;
    for (let j = 0; j < wakes.length; j++) {
      const w = wakes[j];
      const dx = px - w.x;
      const dy = py - w.y;
      const along = dx * w.ux + dy * w.uy;
      const across = -dx * w.uy + dy * w.ux;
      const na = along / w.len;
      const nc = across / w.width;
      const e2 = na * na + nc * nc;
      if (e2 >= 1) continue;
      const lifeFade = 1 - w.age / w.ttl;
      if (lifeFade <= 0) continue;
      const spatial = 1 - e2;
      const weight = lifeFade * lifeFade * spatial * spatial;
      const curl = Math.sin(clamp(nc, -1, 1) * Math.PI) * w.spin * 0.45;
      wx += (w.vx * 0.92 + (-w.uy) * curl) * weight;
      wy += (w.vy * 0.78 + w.ux * curl * 0.55) * weight;
    }
    return [clamp(wx, -540, 540), clamp(wy, -210, 260)];
  }

  // Authentic RJ-grade circular snow-scoop plowing: physically carves heightField[],
  // piles soft lateral snow mounds beside the cursor, and launches tumbling snow/leaf spray arcs!
  function interactPile(season, x0, y0, x1, y1, vx, vy) {
    const cap = capFor(season);
    if (cap <= 0 || cols < 2) return;
    const speed = Math.hypot(vx, vy);
    if (speed < 0.8) return;
    const scoopR = Math.min(26, 16 + speed * 0.16);
    const steps = Math.max(1, Math.min(10, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 7)));
    const stepScale = 1 / Math.max(1, Math.sqrt(steps));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const mx = x0 + (x1 - x0) * t;
      const my = y0 + (y1 - y0) * t;
      const cMin = Math.max(0, Math.floor((mx - scoopR) / COL_W));
      const cMax = Math.min(cols - 1, Math.ceil((mx + scoopR) / COL_W));

      for (let i = cMin; i <= cMax; i++) {
        const cx = i * COL_W;
        const dx = cx - mx;
        const absDx = Math.abs(dx);
        if (absDx >= scoopR) continue;
        const surfY = H - heightField[i];
        const halfChord = Math.sqrt(scoopR * scoopR - dx * dx);
        const scoopTop = my - halfChord;
        const scoopBot = my + halfChord;
        if (scoopBot <= surfY || scoopTop >= H) continue;

        const overlapTop = Math.max(surfY, scoopTop);
        const overlapBot = Math.min(H, scoopBot);
        const overlapH = Math.max(0, overlapBot - overlapTop);
        if (overlapH <= 0.35) continue;

        const overburden = Math.max(0, scoopTop - surfY);
        const isUndercut = overburden > scoopR * 0.6;
        const bite = Math.min(heightField[i], overlapH * (isUndercut ? 0.28 : 0.44) * stepScale);
        if (bite <= 0.12) continue;

        heightField[i] = Math.max(0, heightField[i] - bite);
        plowCarveTotal += bite;

        // Push displaced snow into a soft lateral mound right beside the cursor path
        const dir = Math.abs(vx) > 1.0 ? Math.sign(vx) : (dx >= 0 ? 1 : -1);
        const pushCols = isUndercut ? 2 : Math.max(2, Math.min(6, Math.round(2 + Math.abs(vx) * 0.06)));
        const lateralKeep = bite * (isUndercut ? 0.26 : 0.42);
        for (let k = -1; k <= 1; k++) {
          const tc = i + dir * pushCols + k;
          if (tc >= 0 && tc < cols) {
            const wt = k === 0 ? 0.5 : 0.25;
            heightField[tc] = Math.min(cap * 1.08, heightField[tc] + lateralKeep * wt);
          }
        }

        // Launch energetic snow/leaf/petal spray particles arcing out of the carved scoop
        if (spray.length < MAX_SPRAY && Math.random() < Math.min(0.68, 0.20 + bite * 0.07)) {
          const isLeaf = season === 'autumn';
          const isPetal = season === 'spring';
          const ejectBoost = 0.78 + Math.min(1.2, speed * 0.02);
          spray.push({
            kind: isLeaf ? 'leaf' : (isPetal ? 'petal' : 'snow'),
            x: cx + (Math.random() - 0.5) * COL_W,
            y: isUndercut
              ? Math.min(H - 2, surfY + Math.random() * 8)
              : Math.min(H - 2, overlapTop + Math.random() * Math.min(10, overlapH)),
            vx: isUndercut
              ? (Math.random() - 0.5) * 28 + dir * 12
              : vx * 5.2 + dir * (22 + Math.random() * 52) * ejectBoost + (Math.random() - 0.5) * 30,
            vy: isUndercut
              ? (8 + Math.random() * 24)
              : Math.min(-24, vy * 3.2 - (28 + Math.random() * 64) * ejectBoost),
            r: isLeaf ? (4.4 + Math.random() * 3.2) : (isPetal ? (3.0 + Math.random() * 2.2) : (1.5 + Math.random() * 2.2)),
            rot: Math.random() * TWO_PI,
            vrot: (Math.random() - 0.5) * 5.5,
            flip: Math.random() * TWO_PI,
            tint: isLeaf
              ? AUTUMN_HEX[Math.floor(Math.random() * AUTUMN_HEX.length)]
              : (isPetal ? SPRING_HEX[Math.floor(Math.random() * SPRING_HEX.length)] : 0xf8fcff),
            mass: Math.min(1.6, 0.45 + bite * 0.14),
            alpha: 0.78 + Math.random() * 0.22,
            life: 0,
          });
        }
      }
    }
  }

  // --- Critter Hop Runner (Chrome Dino Benchmark: Jump + Duck under Gliding Owls + Day/Night shifts every 500pts!) ---
  function runnerGroundY(xPos) {
    if (cols > 0 && capFor(activeSeasonKey) > 0) {
      const idx = clamp(Math.round(xPos / COL_W), 0, cols - 1);
      return H - Math.max(12, heightField[idx]);
    }
    return H - 30;
  }

  function startRunner() {
    runner.active = true;
    runner.dead = false;
    runner.x = Math.max(66, Math.min(114, W * 0.14));
    runner.yOff = 0;
    runner.vy = 0;
    runner.ducking = false;
    runner.fastFall = false;
    runner.score = 0;
    runner.speed = 248;
    runner.animT = 0;
    runner.obstacles.length = 0;
    runner.nextObsDist = 270;
    runner.lastHudScore = -1;
    critters.reset();
    updateHud();
  }

  function stopRunner() {
    runner.active = false;
    runner.dead = false;
    runner.obstacles.length = 0;
    if (runnerGfx) runnerGfx.clear();
    if (runnerHeroSp) runnerHeroSp.visible = false;
    if (runnerObsPool) runnerObsPool.clear();
    if (runnerMsgTxt) runnerMsgTxt.visible = false;
    if (runnerSubTxt) runnerSubTxt.visible = false;
  }

  function jumpRunner() {
    if (!runner.active) {
      const wasDiorama = arcadeModeId !== 'hop';
      arcadeModeId = 'hop';
      setDropdownOpen(false);
      updateHud();
      if (wasDiorama && mode === 'open' && !isReducedMotion() && typeof playScrimPearlWave === 'function' && W > 40 && H > 40) {
        playScrimPearlWave({
          w: W,
          h: H,
          durationMs: 600,
          onPeak: () => {
            if (mode === 'open' && arcadeModeId === 'hop') {
              applyArcadeModeImmediate('hop', true);
            }
          },
        });
      } else {
        applyArcadeModeImmediate('hop', true);
      }
      return;
    }
    if (runner.dead) { startRunner(); return; }
    if (runner.yOff <= 4) {
      runner.vy = 435;
      runner.yOff = 2;
      runner.ducking = false;
      emitPuff(runner.x, runnerGroundY(runner.x), -1, activeSeasonKey, 4, 1.1);
    }
  }

  function stepAndRenderRunnerPixi(dt, envAlpha) {
    ensurePixiWeatherPools();
    if (!runnerGfx || !runnerHeroSp || !runnerObsPool) return;
    runnerGfx.clear();

    if (!runner.active) {
      runnerHeroSp.visible = false;
      runnerObsPool.clear();
      runnerMsgTxt.visible = false;
      runnerSubTxt.visible = false;
      return;
    }

    runner.animT += dt;
    const groundY = runnerGroundY(runner.x);

    // Subtle day/night tint milestone every 500 points (Chrome Dino homage!)
    const nightPhase = Math.floor(runner.score / 500) % 2 === 1;
    if (nightPhase) {
      runnerGfx.rect(0, 0, W, H).fill({ color: 0x0f172a, alpha: 0.24 * envAlpha });
    }

    if (!runner.dead) {
      runner.speed = Math.min(440, 248 + runner.score * 0.22);
      runner.score += dt * 15;
      if (runner.score > runner.hiScore) {
        runner.hiScore = Math.floor(runner.score);
        saveRunnerHi(runner.hiScore);
      }
      if (Math.floor(runner.score) !== runner.lastHudScore) {
        runner.lastHudScore = Math.floor(runner.score);
        updateHud();
      }

      if (runner.yOff > 0 || runner.vy !== 0) {
        runner.yOff += runner.vy * dt;
        runner.vy -= (runner.fastFall ? 2250 : 1240) * dt;
        if (runner.yOff <= 0) {
          runner.yOff = 0;
          runner.vy = 0;
          runner.fastFall = false;
          emitPuff(runner.x - 4, groundY, -1, activeSeasonKey, 3, 0.85);
        }
      }

      runner.nextObsDist -= runner.speed * dt;
      if (runner.nextObsDist <= 0) {
        // Spawn either a ground obstacle OR a gliding aerial Owl (duck under with ↓!) once score > 120
        const spawnOwl = runner.score > 120 && Math.random() < 0.28;
        if (spawnOwl) {
          runner.obstacles.push({ kind: 'owlGlide', x: W + 32, aerial: true, altY: 26 + (Math.random() < 0.45 ? 24 : 0) });
        } else {
          const groundKinds = (activeSeasonKey === 'winter' || activeSeasonKey === 'christmas')
            ? ['snowman', 'pineStump']
            : (activeSeasonKey === 'autumn' || activeSeasonKey === 'halloween' ? ['pumpkin', 'pineStump'] : ['cactus', 'honeyPillar']);
          runner.obstacles.push({ kind: groundKinds[Math.floor(Math.random() * groundKinds.length)], x: W + 32, aerial: false, altY: 0 });
        }
        runner.nextObsDist = 230 + Math.random() * 190 + (runner.speed - 248) * 0.35;
      }

      const heroH = runner.ducking ? 16 : 24;
      const heroW = runner.ducking ? 26 : 18;
      const hLeft = runner.x - heroW * 0.5;
      const hRight = runner.x + heroW * 0.5;
      const hBot = groundY - runner.yOff;
      const hTop = hBot - heroH;

      for (let i = runner.obstacles.length - 1; i >= 0; i--) {
        const ob = runner.obstacles[i];
        ob.x -= runner.speed * dt;
        const obGround = runnerGroundY(ob.x);
        const obBot = ob.aerial ? (obGround - ob.altY) : obGround;
        const obH = ob.aerial ? 13 : 24;
        const obW = ob.aerial ? 32 : 22;
        if (hRight > ob.x - obW * 0.44 && hLeft < ob.x + obW * 0.44 && hBot > obBot - obH + 3 && hTop < obBot - 2) {
          runner.dead = true;
          emitPuff(runner.x, hBot, 0, activeSeasonKey, 8, 1.3);
          updateHud();
        }
        if (ob.x < -54) runner.obstacles.splice(i, 1);
      }
    }

    // Draw obstacles via pooled GPU sprites
    runnerObsPool.begin();
    for (const ob of runner.obstacles) {
      const obGround = runnerGroundY(ob.x);
      const obY = ob.aerial ? (obGround - ob.altY) : obGround;
      const tex = pixiGpu.bakePixelTexture(`obs:${ob.kind}`, RUNNER_SPRITES[ob.kind], OBS_PALETTES[ob.kind], RUNNER_PX);
      const sp = runnerObsPool.alloc(Math.round(ob.x), Math.round(obY), 1, 1, 0xffffff, envAlpha, 0, tex);
      sp.anchor.set(0.5, 1.0);
    }
    runnerObsPool.end();

    // Draw Hero Sprite
    const isBeeHero = activeSeasonKey === 'spring' || activeSeasonKey === 'summer';
    let hKey;
    let hPal;
    if (isBeeHero) {
      hKey = Math.sin(runner.animT * 24) > 0 ? 'beeFly1' : 'beeFly2';
      hPal = { w: '#f8fafc', c: '#bae6fd', y: '#f5b942', g: '#fde68a', d: '#1e160f' };
    } else {
      hKey = runner.yOff > 3 ? 'rabbitJump' : (runner.ducking ? 'rabbitDuck' : (Math.sin(runner.animT * 18) > 0 ? 'rabbitRun1' : 'rabbitRun2'));
      hPal = (activeSeasonKey === 'winter' || activeSeasonKey === 'christmas')
        ? { a: '#f1f5f9', b: '#cbd5e1', c: '#ffffff', e: '#0f172a', p: '#f4a6b8' }
        : { a: '#a8825e', b: '#7c5c3e', c: '#efe4d4', e: '#0f172a', p: '#e899a8' };
    }
    const heroTex = pixiGpu.bakePixelTexture(`hero:${activeSeasonKey}:${hKey}`, RUNNER_SPRITES[hKey], hPal, RUNNER_PX);
    if (runnerHeroSp.texture !== heroTex) runnerHeroSp.texture = heroTex;
    runnerHeroSp.position.set(Math.round(runner.x), Math.round(groundY - runner.yOff));
    runnerHeroSp.alpha = envAlpha;
    runnerHeroSp.visible = true;

    // Ground shadow beneath hero
    const shW = Math.max(5, 13 * (1 - Math.min(0.6, runner.yOff / 90)));
    runnerGfx.ellipse(runner.x, groundY + 1, shW, 2.5).fill({ color: 0x0f172a, alpha: 0.30 * envAlpha });

    if (runner.dead) {
      runnerGfx.roundRect(W * 0.5 - 122, H * 0.44 - 28, 244, 56, 12)
        .fill({ color: 0x090d1a, alpha: 0.88 })
        .stroke({ color: 0xf5b942, width: 1.6, alpha: 0.92 });
      runnerMsgTxt.position.set(W * 0.5, H * 0.44 - 8);
      runnerMsgTxt.visible = true;
      const subStr = `SCORE ${Math.floor(runner.score)} · BEST ${Math.floor(runner.hiScore)}`;
      if (runnerSubTxt.text !== subStr) runnerSubTxt.text = subStr;
      runnerSubTxt.position.set(W * 0.5, H * 0.44 + 13);
      runnerSubTxt.visible = true;
    } else {
      runnerMsgTxt.visible = false;
      runnerSubTxt.visible = false;
    }
  }

  function stepAndRenderWeatherPixi(dt, tSec, season, envAlpha) {
    ensurePixiWeatherPools();
    const { groundGfx, critterContainer } = pixiGpu.getLayers();
    const textures = pixiGpu.getTextures();
    if (!groundGfx || !particlePool || !textures) return;

    groundGfx.clear();

    if (season === 'off') {
      particlePool.clear();
      return;
    }

    const cap = capFor(season);
    const ambientWindX = Math.sin((tSec / WIND_PERIOD_S) * TWO_PI) * WIND_MAX_PXS;

    // 1. Step wakes
    for (let j = wakes.length - 1; j >= 0; j--) {
      const w = wakes[j];
      w.age += dt;
      if (w.age >= w.ttl) { wakes.splice(j, 1); continue; }
      w.x += w.vx * 0.34 * dt;
      w.y += w.vy * 0.22 * dt;
      const decay = Math.pow(0.14, dt);
      w.vx *= decay; w.vy *= decay;
    }

    let baseDeposit = 0;
    if (cap > 0 && particles.length > 0) {
      const meanVy = (season === 'winter' || season === 'christmas') ? 62 : (season === 'autumn' ? 42 : 30);
      const expectedLandings = Math.max(1, (particles.length * meanVy) / Math.max(80, H * 0.84));
      const refH = season === 'spring' ? cap * 0.55 : Math.max(24, H * 0.14);
      baseDeposit = (cols * refH) / (FILL_SECONDS * expectedLandings);
    }

    // 2. Step particles & allocate GPU Sprites (ZERO createRadialGradient!)
    let movingCount = 0;
    particlePool.begin();
    for (let i = 0; i < particles.length; i++) {
      const f = particles[i];
      const targetVx = ambientWindX + Math.sin(tSec * f.driftFreq + f.driftPhase) * f.driftAmp;
      const targetVy = season === 'summer' ? f.baseVy + Math.cos(tSec * f.driftFreq * 0.7 + f.driftPhase) * 6 : f.baseVy;

      let windVx = 0; let windVy = 0;
      if (wakes.length > 0) [windVx, windVy] = sampleWindField(f.x, f.y);
      const relax = 1 - Math.exp(-f.drag * dt);
      f.vx += (targetVx + windVx - f.vx) * relax;
      f.vy += (targetVy + windVy - f.vy) * relax;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (Math.abs(f.vx) + Math.abs(f.vy) > 4) movingCount += 1;
      if (f.rot !== undefined) f.rot += (f.vrot + f.vx * 0.015) * dt;
      if (f.flip !== undefined) f.flip += f.vflip * dt;

      if (season === 'summer') {
        if (f.x < -16 || f.x > W + 16 || f.y < -16 || f.y > H + 16) particles[i] = spawnParticle(season, true);
      } else if (season === 'halloween') {
        if (f.x < -16 || f.x > W + 16 || f.y < -22) particles[i] = spawnParticle(season, false);
      } else {
        if (f.x < -16 || f.x > W + 16) { particles[i] = spawnParticle(season, false); continue; }
        if (f.kind === 'bokeh') {
          if (f.y > H + 16) particles[i] = spawnParticle(season, false);
        } else {
          const col = clamp(Math.round(f.x / COL_W), 0, cols - 1);
          if (f.y >= H - heightField[col] && f.vy > 0) {
            depositAt(col, baseDeposit * f.weight, cap);
            particles[i] = spawnParticle(season, false);
          }
        }
      }

      // GPU Sprite draw
      if (f.kind === 'leaf' || f.kind === 'petal') {
        const squash = 0.35 + 0.65 * Math.abs(Math.cos(f.flip || 0));
        const sc = f.r / 14;
        particlePool.alloc(f.x, f.y, sc, sc * squash, f.tint, f.alpha * envAlpha, f.rot || 0, textures.leaf);
      } else if (f.kind === 'bokeh' || f.kind === 'ember' || f.kind === 'glint') {
        const pulse = 0.58 + 0.42 * Math.sin(tSec * 2.8 + f.driftPhase);
        const sc = (f.r * 2.4) / 16;
        particlePool.alloc(f.x, f.y, sc, sc, f.tint, f.alpha * pulse * envAlpha, 0, textures.softDot);
      } else {
        const sc = Math.max(0.14, f.r / 8.5);
        particlePool.alloc(f.x, f.y, sc, sc, f.tint, f.alpha * envAlpha, 0, textures.crispDot);
      }
    }

    // 3. Step kicked-up spray puffs
    const grav = (season === 'winter' || season === 'christmas') ? 460 : 250;
    for (let i = spray.length - 1; i >= 0; i--) {
      const p = spray[i];
      p.life += dt;
      p.vx += (ambientWindX - p.vx) * (1 - Math.exp(-2.6 * dt));
      p.vy += grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.rot !== undefined) p.rot += (p.vrot || 0) * dt;
      if (p.x < -14 || p.x > W + 14 || p.y > H + 14 || p.life > 3.2) { spray.splice(i, 1); continue; }
      if (cap > 0 && p.vy > 0 && p.life > 0.08) {
        const col = clamp(Math.round(p.x / COL_W), 0, cols - 1);
        if (p.y >= H - heightField[col]) {
          depositAt(col, p.mass, cap * 1.06);
          spray.splice(i, 1);
          continue;
        }
      }
      const fade = clamp(1 - p.life / 3.2, 0, 1);
      const tex = (p.kind === 'leaf' || p.kind === 'petal') ? textures.leaf : textures.crispDot;
      const sc = p.r / 10;
      particlePool.alloc(p.x, p.y, sc, sc, p.tint, p.alpha * fade * envAlpha, p.rot || 0, tex);
    }
    particlePool.end();
    lastMovingFlakes = movingCount;

    // 4. Mass-conserving snowbank avalanche slump (preserves carved scoop trenches!) + pure WebGL2 Graphics contour fill
    if (cap > 0) {
      const maxStep = season === 'autumn' ? 2.8 : 2.1;
      nextField.set(heightField);
      for (let i = 0; i < cols; i++) {
        const hVal = heightField[i];
        if (hVal > cap) {
          const excess = (hVal - cap) * Math.min(0.26, dt * 3.0);
          nextField[i] -= excess;
          if (i > 0) nextField[i - 1] += excess * 0.5;
          if (i < cols - 1) nextField[i + 1] += excess * 0.5;
        }
        if (i > 0 && hVal - heightField[i - 1] > maxStep) {
          const f = (hVal - heightField[i - 1] - maxStep) * 0.26;
          nextField[i] -= f;
          nextField[i - 1] += f;
        }
        if (i < cols - 1 && hVal - heightField[i + 1] > maxStep) {
          const f = (hVal - heightField[i + 1] - maxStep) * 0.26;
          nextField[i] -= f;
          nextField[i + 1] += f;
        }
      }
      for (let i = 1; i < cols - 1; i++) {
        heightField[i] = nextField[i] * 0.96 + (nextField[i - 1] + nextField[i + 1]) * 0.02;
      }
      heightField[0] = nextField[0] * 0.98 + nextField[1] * 0.02;
      heightField[cols - 1] = nextField[cols - 1] * 0.98 + nextField[cols - 2] * 0.02;

      const bankCol = (season === 'winter' || season === 'christmas') ? 0xeaf2fc : (season === 'autumn' ? 0xb45309 : 0xfbcfe8);
      const rimCol = (season === 'winter' || season === 'christmas') ? 0xffffff : (season === 'autumn' ? 0xfbbf24 : 0xfff1f5);

      groundGfx.moveTo(0, H);
      for (let i = 0; i < cols; i++) {
        groundGfx.lineTo(i * COL_W, H - heightField[i]);
      }
      groundGfx.lineTo(W, H);
      groundGfx.closePath();
      groundGfx.fill({ color: bankCol, alpha: 0.90 * envAlpha });

      groundGfx.moveTo(0, H - heightField[0]);
      for (let i = 1; i < cols; i++) {
        groundGfx.lineTo(i * COL_W, H - heightField[i]);
      }
      groundGfx.stroke({ color: rimCol, width: 1.8, alpha: 0.96 * envAlpha });
    }

    // 5. Ambient Woodland & Sky Critters (ONLY in Seasonal Diorama!)
    if (getCrittersEnabled() && arcadeModeId === 'diorama' && !runner.active) {
      critters.stepAndRenderPixi(dt, W, H, heightField, cols, COL_W, season, mouse, envAlpha, critterContainer, pixiGpu.bakePixelTexture, textures);
    } else {
      critters.reset();
    }
  }

  function tick(now) {
    rafId = null;
    if (mode === 'idle' || document.hidden || isReducedMotion()) return;
    if (!isInspectorOpen() && mode !== 'closing') { stop(); return; }
    if (!syncSizeAndField(false)) { stop(); return; }

    const jsStart = performance.now();
    try {
      if (startTime === null) startTime = now;
      if (lastTime === null) lastTime = now;
      const rawDtMs = Math.max(0.5, now - lastTime);
      const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000));
      lastTime = now;

      // Jitter-clamped true monotonic frame delta (eliminates EMA beat/judder on 60/120/144Hz displays!)
      const arcadeDt = Math.min(0.033, Math.max(0.001, rawDtMs / 1000));
      if (arcade.isInteractiveMode()) {
        if (arcadeWarmupFrames > 0) arcadeWarmupFrames -= 1;
        else if (rawDtMs > maxArcadeFrameDtMs) maxArcadeFrameDtMs = rawDtMs;
      }
      if (waveRippleBoost > 0) {
        waveRippleBoost = Math.max(0, waveRippleBoost - dt * 1.45);
      }

      // Live FPS tracker
      fpsFrameCount += 1;
      totalFrames += 1;
      if (fpsLastCheck === 0) fpsLastCheck = now;
      const fpsDelta = now - fpsLastCheck;
      if (fpsDelta >= 400) {
        measuredFps = Math.round((fpsFrameCount * 1000) / fpsDelta);
        fpsFrameCount = 0;
        fpsLastCheck = now;
      }

      const nowWall = Date.now();
      const wallGap = (nowWall - lastWallMs) / 1000;
      lastWallMs = nowWall;
      if (wallGap > 0.8 && activeSeasonKey !== 'off') applyElapsedFill(activeSeasonKey, Math.min(wallGap, 180));
      if (nowWall - lastPersistMs >= 3000) savePackState();

      let sceneAlpha = 1;

      if (mode === 'open') {
        const elapsedMs = now - startTime;
        const SURGE_MS = 520;
        if (elapsedMs < SURGE_MS) {
          const u = elapsedMs / SURGE_MS;
          sceneAlpha = smoothstep(0.0, 0.65, u);
        }
      } else {
        if (closeStartTime === null) closeStartTime = now;
        const cT = Math.min(1, (now - closeStartTime) / closeDur);
        const fade = 1 - smoothstep(0.0, 1.0, cT);
        sceneAlpha = fade;
        if (cT >= 1) { stop(); return; }
      }

      if (isScrimVisualizer(arcadeModeId)) {
        visualizer.draw({
          id: arcadeModeId, w: W, h: H, dpr, dt: dt * (1 + waveRippleBoost * 1.3), frameMs: rawDtMs, alpha: sceneAlpha,
          variation: wavePresetIdx * 1.37,
        });
      } else if (pixiGpu.isReady()) {
        const { weatherLayer, arcadeLayer } = pixiGpu.getLayers();
        const textures = pixiGpu.getTextures();
        const dedicatedGame = arcade.isDedicatedGame();
        const showWeather = arcadeModeId === 'diorama' || arcadeModeId === 'hop';

        if (dedicatedGame) {
          // ZERO snow & ZERO dot-wave overhead in all dedicated full-area arcade games!
          if (weatherLayer) weatherLayer.visible = false;
          arcade.stepAndRender(arcadeDt, W, H, arcadeLayer, textures, pixiGpu.bakePixelTexture);
          if (arcadeLayer) arcadeLayer.alpha = sceneAlpha;
        } else if (showWeather) {
          // Pure Seasonal Diorama / Critter Hop: snowpack, weather & critters with ZERO dot-wave behind it!
          if (arcadeLayer) arcadeLayer.visible = false;
          if (weatherLayer) {
            weatherLayer.visible = true;
            weatherLayer.alpha = sceneAlpha;
          }
          stepAndRenderWeatherPixi(dt, now * 0.001, activeSeasonKey, sceneAlpha);
          stepAndRenderRunnerPixi(runner.active ? arcadeDt : dt, sceneAlpha);
        }

        pixiGpu.renderFrame();
      }

      const jsMs = performance.now() - jsStart;
      avgJsMs = avgJsMs * 0.88 + jsMs * 0.12;
    } catch (err) {
      console.warn('[HiveMind] scrim tick recovered:', err?.message || err);
    } finally {
      if (mode !== 'idle' && !document.hidden && !isReducedMotion()) {
        rafId = requestAnimationFrame(tick);
      }
    }
  }

  function preparePixi() {
    if (isScrimVisualizer(arcadeModeId) || pixiGpu.hasFailed()) return;
    const show = () => {
      if (mode === 'idle' || isScrimVisualizer(arcadeModeId)) return;
      pixiGpu.resize(W, H, dpr);
      pixiGpu.show();
      ensurePixiWeatherPools();
      const { arcadeLayer } = pixiGpu.getLayers();
      arcade.mount(arcadeLayer, pixiGpu.getTextures(), pixiGpu.bakePixelTexture);
    };
    if (pixiGpu.isReady()) show();
    else void pixiGpu.init(W, H, dpr).then((ok) => { if (ok) show(); });
  }

  function start() {
    if (isReducedMotion() || typeof window === 'undefined') return;
    if (!ensureElements()) return;
    pickFreshWavePreset();
    const initialSeason = getSeason();
    const initialMode = initialSeason === 'off' ? 'wave' : 'diorama';
    arcadeModeId = initialMode;
    arcade.setMode(initialMode, W, H);
    waveRippleBoost = 0;
    stopRunner();
    setDropdownOpen(false);
    mode = 'open';
    startTime = null;
    lastTime = null;
    closeStartTime = null;
    fpsFrameCount = 0;
    fpsLastCheck = 0;
    lastWallMs = Date.now();
    if (!syncSizeAndField(false)) return;
    if (getCrittersEnabled() && activeSeasonKey !== 'off') critters.seedOpeningCast(W, H, activeSeasonKey);
    else critters.reset();

    if (isScrimVisualizer(initialMode)) pixiGpu.hide();
    else { visualizer.hide(); preparePixi(); }

    updateHud();
    if (rafId === null && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function dismiss(duration = 360) {
    stopScrimPearlWave?.();
    if (mode === 'idle' || arcadeModeId === 'milkdrop' || isReducedMotion()) { stop(); return; }
    savePackState();
    stopRunner();
    setDropdownOpen(false);
    mode = 'closing';
    closeDur = duration;
    closeStartTime = null;
    lastTime = null;
    if (hudEl) hudEl.style.display = 'none';
    if (rafId === null && !document.hidden) rafId = requestAnimationFrame(tick);
  }

  function stop() {
    stopScrimPearlWave?.();
    savePackState();
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    mode = 'idle';
    startTime = null;
    lastTime = null;
    closeStartTime = null;
    setDropdownOpen(false);
    stopRunner();
    critters.reset();
    arcadeModeId = 'diorama';
    arcade.setMode('diorama', W, H);
    pixiGpu.hide();
    visualizer.hide();
    if (hudEl) hudEl.style.display = 'none';
    onArcadeStateChange?.(false);
  }

  function pause() {
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    visualizer.getMilkdrop()?.pause();
    lastTime = null;
    if (mode === 'open') savePackState();
  }

  function resume() {
    if (mode !== 'idle' && isInspectorOpen() && !document.hidden && !isReducedMotion() && rafId === null) {
      lastWallMs = Date.now();
      lastTime = null;
      visualizer.getMilkdrop()?.resume();
      rafId = requestAnimationFrame(tick);
    }
  }

  function refreshPrefs() {
    if (mode === 'open') {
      const nextSeason = getSeason();
      const seasonChanged = nextSeason !== activeSeasonKey;
      const applyPrefs = () => {
        if (mode !== 'open') return;
        syncSizeAndField(true);
        if (activeSeasonKey === 'off' && arcadeModeId === 'diorama') {
          applyArcadeModeImmediate('wave');
        } else if (activeSeasonKey !== 'off' && arcadeModeId === 'wave') {
          applyArcadeModeImmediate('diorama');
        }
        if (getCrittersEnabled() && activeSeasonKey !== 'off') critters.seedOpeningCast(W, H, activeSeasonKey);
        else critters.reset();
      };
      if (seasonChanged && !isReducedMotion() && typeof playScrimPearlWave === 'function' && W > 40 && H > 40) {
        playScrimPearlWave({ w: W, h: H, durationMs: 600, onPeak: applyPrefs });
      } else {
        applyPrefs();
      }
    }
  }

  // Expose lightweight read-only perf & playtest diagnostics for automated verification
  if (typeof window !== 'undefined') {
    window.__hivemindScrimDiag = () => ({
      renderer: isScrimVisualizer(arcadeModeId) ? visualizer.getRenderer() : (pixiGpu.isReady() ? 'pixi-webgl2' : 'uninitialized'),
      cpuOverlay2D: isScrimVisualizer(arcadeModeId) && visualizer.getRenderer() === 'canvas2d-fallback',
      mode: arcadeModeId,
      wavePreset: wavePreset?.id || 'swell',
      dropdownOpen,
      fps: measuredFps,
      frameCount: totalFrames,
      milkdrop: visualizer.getMilkdrop()?.state() ?? null,
      avgJsMs: Number(avgJsMs.toFixed(2)),
      maxFrameDtMs: Number(maxArcadeFrameDtMs.toFixed(2)),
      showBgWave: arcadeModeId === 'wave',
      bgWaveHidden: arcadeModeId !== 'wave',
      weatherVisible: !isScrimVisualizer(arcadeModeId) && pixiGpu.isReady() && Boolean(pixiGpu.getLayers().weatherLayer?.visible),
      movingFlakes: isScrimVisualizer(arcadeModeId) ? 0 : lastMovingFlakes,
      sprayCount: isScrimVisualizer(arcadeModeId) ? 0 : spray.length,
      plowCarveTotal: Number(plowCarveTotal.toFixed(2)),
      scrimW: W,
      scrimH: H,
      hudTopDock: arcade.isInteractiveMode(),
      runnerActive: runner.active,
      runnerX: Math.round(runner.x),
      pinballStats: arcade.getPinballStats(),
      flappyStats: arcade.getFlappyStats?.() || null,
      fruitStats: arcade.getFruitStats?.() || null,
    });
    window.__hivemindScrimTest = {
      selectMode: (id) => applyArcadeModeImmediate(id, false),
      spawnBreakoutDemoOrbs: () => arcade.spawnBreakoutDemoOrbs?.(),
    };

    const handlePointerMove = (ev) => {
      if (mode !== 'open' || W <= 0) return;
      const nx = ev.clientX;
      const ny = ev.clientY;
      const inside = nx >= 0 && nx <= W && ny >= 0 && ny <= H;
      if (isScrimVisualizer(arcadeModeId)) {
        visualizer.point(nx / W, 1 - ny / H, inside);
        return;
      }
      arcade.onPointerMove(nx, ny, inside);
      if (activeSeasonKey === 'off' || arcadeModeId === 'wave' || arcade.isDedicatedGame()) return;
      if (!inside) { mouse.active = false; return; }
      const now = performance.now();
      if (mouse.active && now - mouse.lastMove < 160) {
        mouse.pvx = mouse.vx; mouse.pvy = mouse.vy;
        mouse.vx = nx - mouse.x; mouse.vy = ny - mouse.y;
        const speed = Math.hypot(mouse.vx, mouse.vy);
        if (speed >= 0.8) {
          scatterParticles(nx, ny, mouse.vx, mouse.vy, speed);
          addWakeNode(nx, ny, mouse.vx, mouse.vy, mouse.pvx, mouse.pvy, speed);
          interactPile(activeSeasonKey, mouse.x, mouse.y, nx, ny, mouse.vx, mouse.vy);
        }
      } else { mouse.vx = 0; mouse.vy = 0; }
      mouse.x = nx; mouse.y = ny; mouse.active = true; mouse.lastMove = now;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    window.addEventListener('pointerdown', (ev) => {
      if (mode !== 'open' || W <= 0) return;
      if (hudEl && ev.target instanceof Node && hudEl.contains(ev.target)) return;
      if (dropdownOpen) {
        setDropdownOpen(false);
        return;
      }
      const inside = ev.clientX >= 0 && ev.clientX <= W && ev.clientY >= 0 && ev.clientY <= H;
      if (!inside) return;
      if (arcadeModeId === 'wave') {
        pickFreshWavePreset();
        waveRippleBoost = 0.85;
        return;
      }
      if (arcade.isDedicatedGame()) {
        arcade.onPointerDown(ev.clientX, ev.clientY, true);
      }
    });

    window.addEventListener('pointerup', () => {
      if (mode !== 'open') return;
      arcade.onPointerUp();
    });

    window.addEventListener('mouseleave', () => {
      mouse.active = false;
      visualizer.point(0, 0, false);
      arcade.onPointerMove(-1, -1, false);
      arcade.onPointerUp();
    }, { passive: true });

    window.addEventListener('resize', () => {
      if (mode !== 'idle') syncSizeAndField(false);
    }, { passive: true });

    window.addEventListener('keydown', (ev) => {
      if (mode !== 'open' || !isInspectorOpen()) return;
      const tag = ev.target?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target?.isContentEditable) return;

      if (ev.key === 'Escape' && dropdownOpen) {
        setDropdownOpen(false);
        ev.stopPropagation();
        return;
      }

      if (arcade.isDedicatedGame()) {
        arcade.onKeyDown(ev);
        return;
      }
      if (arcadeModeId === 'milkdrop') return;
      if (ev.code === 'Space' || (runner.active && (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W'))) {
        ev.preventDefault();
        jumpRunner();
      } else if (runner.active && (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S')) {
        ev.preventDefault();
        runner.ducking = true;
        runner.fastFall = true;
      }
    });

    window.addEventListener('keyup', (ev) => {
      arcade.onKeyUp(ev);
      if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') {
        runner.ducking = false;
        runner.fastFall = false;
      }
    });
  }

  return {
    start,
    dismiss,
    stop,
    pause,
    resume,
    refreshPrefs,
    startRunner,
    stopRunner,
    selectArcadeMode,
    getArcadeMode: () => arcadeModeId,
    isArcadePlaying: () => mode === 'open' && arcade.isInteractiveMode(),
    isArcadeCapturingPointer: () => arcadeModeId !== 'diorama' || dropdownOpen,
    getPreset: () => wavePreset,
    isActive: () => mode !== 'idle',
  };
}
