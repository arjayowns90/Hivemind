// HiveMind v3.8 — Fruit Ninja (100% Native PixiJS v8 WebGL2 — ZERO Snow!)
// Benchmark: Halfbrick Fruit Ninja
// - Warm midnight-indigo dojo wood-plank & radial lantern backdrop (alpha: 0.84)
// - Fluid glowing Katana Blade Ribbon (works via mouse-drag OR fast pointer swipe across scrim!)
// - 6 lush stylized fruits: Watermelon, Orange, Kiwi, Strawberry, Pineapple & rare Golden Honeycomb (+5 + Frenzy!)
// - True split-in-half slicing perpendicular to exact blade cut angle + directional juice droplets + 3s fading dojo splashes
// - 0.18s Combo Blitz Chains (3x COMBO! +6, 4x BLITZ! +10) with micro slow-mo punch
// - Sizzling iron Bombs with lit sparking fuse (instant flash + shake Game Over) + 3-life top-right X-marks!

import { CanvasSource, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  clamp,
  closestPointOnSeg,
  createOverlayBanner,
  createPopupPool,
  createSpritePool,
  readHi,
  saveHi,
} from './arcade_common.js';

const FRUIT_SPECS = [
  { id: 'watermelon', r: 30, juice: 0xf43f5e, splashHex: '#f43f5e', pts: 1, weight: 22 },
  { id: 'orange',     r: 25, juice: 0xf97316, splashHex: '#fb923c', pts: 1, weight: 22 },
  { id: 'kiwi',       r: 23, juice: 0x84cc16, splashHex: '#a3e635', pts: 1, weight: 20 },
  { id: 'strawberry', r: 22, juice: 0xe11d48, splashHex: '#fb7185', pts: 1, weight: 20 },
  { id: 'pineapple',  r: 28, juice: 0xfacc15, splashHex: '#fde047', pts: 1, weight: 16 },
  { id: 'honeycomb',  r: 27, juice: 0xf5b942, splashHex: '#fde047', pts: 5, weight: 7, golden: true },
];

function makeTex(size, drawFn) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) drawFn(g, size);
  const src = new CanvasSource({ resource: c, resolution: 1, autoDensity: false, scaleMode: 'linear' });
  return new Texture({ source: src });
}

function paintFruitCore(g, id, cx, cy, r) {
  if (id === 'watermelon') {
    // Deep emerald striped rind
    g.fillStyle = '#15803d';
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#052e16';
    g.lineWidth = 3.2;
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.arc(cx + i * 5.5, cy, r * 0.92, -0.9, 0.9);
      g.stroke();
    }
    // Pale green pith ring + juicy crimson flesh
    g.fillStyle = '#bbf7d0';
    g.beginPath(); g.arc(cx, cy, r * 0.84, 0, Math.PI * 2); g.fill();
    const fl = g.createRadialGradient(cx - 5, cy - 5, 3, cx, cy, r * 0.78);
    fl.addColorStop(0, '#fb7185');
    fl.addColorStop(0.6, '#e11d48');
    fl.addColorStop(1, '#be123c');
    g.fillStyle = fl;
    g.beginPath(); g.arc(cx, cy, r * 0.78, 0, Math.PI * 2); g.fill();
    // Crisp black teardrop seeds
    g.fillStyle = '#0f172a';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.25;
      g.save();
      g.translate(cx + Math.cos(a) * r * 0.48, cy + Math.sin(a) * r * 0.48);
      g.rotate(a);
      g.beginPath(); g.ellipse(0, 0, 3.2, 1.7, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  } else if (id === 'orange') {
    // Rich citrus peel
    const peel = g.createRadialGradient(cx - 8, cy - 8, 4, cx, cy, r);
    peel.addColorStop(0, '#fdba74');
    peel.addColorStop(0.55, '#f97316');
    peel.addColorStop(1, '#c2410c');
    g.fillStyle = peel;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    // White pith & 8 bright tangerine segments
    g.fillStyle = '#ffedd5';
    g.beginPath(); g.arc(cx, cy, r * 0.85, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 8; i++) {
      const a0 = (i * Math.PI) / 4 + 0.08;
      const a1 = ((i + 1) * Math.PI) / 4 - 0.08;
      g.fillStyle = '#fb923c';
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, r * 0.77, a0, a1);
      g.closePath();
      g.fill();
    }
    g.fillStyle = '#fff7ed';
    g.beginPath(); g.arc(cx, cy, 4.2, 0, Math.PI * 2); g.fill();
  } else if (id === 'kiwi') {
    // Warm fuzzy kiwi skin
    g.fillStyle = '#78350f';
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    // Vivid lime-emerald flesh
    const fl = g.createRadialGradient(cx, cy, 3, cx, cy, r * 0.86);
    fl.addColorStop(0, '#ecfccb');
    fl.addColorStop(0.32, '#a3e635');
    fl.addColorStop(0.85, '#65a30d');
    fl.addColorStop(1, '#4d7c0f');
    g.fillStyle = fl;
    g.beginPath(); g.arc(cx, cy, r * 0.87, 0, Math.PI * 2); g.fill();
    // Pale starburst core + seed ring
    g.fillStyle = '#fefce8';
    g.beginPath(); g.ellipse(cx, cy, r * 0.28, r * 0.19, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#14532d';
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      g.beginPath();
      g.arc(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45, 1.7, 0, Math.PI * 2);
      g.fill();
    }
  } else if (id === 'strawberry') {
    // Plump ruby berry heart
    const grad = g.createRadialGradient(cx - 6, cy - 4, 4, cx, cy + 4, r);
    grad.addColorStop(0, '#fb7185');
    grad.addColorStop(0.5, '#e11d48');
    grad.addColorStop(1, '#9f1239');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx, cy + r * 0.96);
    g.bezierCurveTo(cx + r * 1.05, cy + r * 0.35, cx + r * 0.98, cy - r * 0.72, cx, cy - r * 0.56);
    g.bezierCurveTo(cx - r * 0.98, cy - r * 0.72, cx - r * 1.05, cy + r * 0.35, cx, cy + r * 0.96);
    g.closePath();
    g.fill();
    // Golden seeds
    g.fillStyle = '#fde047';
    const seedPts = [[-10, -4], [0, -2], [10, -4], [-8, 8], [2, 10], [9, 7], [-3, 18], [4, 17]];
    for (const [sx, sy] of seedPts) {
      g.beginPath(); g.ellipse(cx + sx, cy + sy, 1.5, 2.2, 0.2, 0, Math.PI * 2); g.fill();
    }
    // Leafy emerald crown
    g.fillStyle = '#22c55e';
    g.beginPath();
    g.moveTo(cx, cy - r * 0.55);
    g.lineTo(cx - 14, cy - r * 0.82); g.lineTo(cx - 6, cy - r * 0.42);
    g.lineTo(cx, cy - r * 0.92); g.lineTo(cx + 6, cy - r * 0.42);
    g.lineTo(cx + 14, cy - r * 0.82);
    g.closePath();
    g.fill();
  } else if (id === 'pineapple') {
    // Spiky green crown
    g.fillStyle = '#16a34a';
    g.beginPath();
    g.moveTo(cx - 10, cy - r * 0.55);
    g.lineTo(cx - 16, cy - r * 1.08);
    g.lineTo(cx - 4, cy - r * 0.72);
    g.lineTo(cx, cy - r * 1.15);
    g.lineTo(cx + 4, cy - r * 0.72);
    g.lineTo(cx + 16, cy - r * 1.08);
    g.lineTo(cx + 10, cy - r * 0.55);
    g.closePath();
    g.fill();
    // Golden oval body with cross-hatch diamond pattern
    const body = g.createRadialGradient(cx - 6, cy, 4, cx, cy + 4, r * 0.92);
    body.addColorStop(0, '#fef08a');
    body.addColorStop(0.55, '#eab308');
    body.addColorStop(1, '#a16207');
    g.fillStyle = body;
    g.beginPath(); g.ellipse(cx, cy + 6, r * 0.78, r * 0.88, 0, 0, Math.PI * 2); g.fill();
    g.save();
    g.beginPath(); g.ellipse(cx, cy + 6, r * 0.76, r * 0.86, 0, 0, Math.PI * 2); g.clip();
    g.strokeStyle = 'rgba(146, 64, 14, 0.55)';
    g.lineWidth = 1.8;
    for (let d = -40; d <= 40; d += 11) {
      g.beginPath(); g.moveTo(cx + d - 24, cy - 28); g.lineTo(cx + d + 24, cy + 36); g.stroke();
      g.beginPath(); g.moveTo(cx + d + 24, cy - 28); g.lineTo(cx + d - 24, cy + 36); g.stroke();
    }
    g.restore();
  } else {
    // Rare Golden Honeycomb Fruit (+5 + FRENZY!)
    const aura = g.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 1.2);
    aura.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
    aura.addColorStop(0.65, 'rgba(245, 185, 66, 0.45)');
    aura.addColorStop(1, 'rgba(245, 185, 66, 0)');
    g.fillStyle = aura;
    g.fillRect(0, 0, cx * 2, cy * 2);

    const drawHex = (hx, hy, hr) => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = hx + Math.cos(a) * hr;
        const py = hy + Math.sin(a) * hr;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    };
    const grad = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, '#fffbeb');
    grad.addColorStop(0.45, '#fde047');
    grad.addColorStop(1, '#d97706');
    drawHex(cx, cy, r * 0.94);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.4;
    g.stroke();

    // Inner honeycomb cells
    g.strokeStyle = 'rgba(180, 83, 9, 0.55)';
    g.lineWidth = 1.6;
    drawHex(cx, cy, r * 0.44); g.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      drawHex(cx + Math.cos(a) * r * 0.52, cy + Math.sin(a) * r * 0.52, r * 0.22);
      g.stroke();
    }
  }
  // Glossy specular dome highlight
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.beginPath();
  g.ellipse(cx - r * 0.28, cy - r * 0.32, r * 0.28, r * 0.14, -0.55, 0, Math.PI * 2);
  g.fill();
}

function bakeFruitAtlas() {
  const map = {};
  const SZ = 96;
  const cx = SZ * 0.5;
  const cy = SZ * 0.5;
  for (const spec of FRUIT_SPECS) {
    const r = spec.r * 1.24;
    const whole = makeTex(SZ, (g) => {
      paintFruitCore(g, spec.id, cx, cy, r);
    });
    const halfTop = makeTex(SZ, (g) => {
      g.save();
      g.beginPath();
      g.rect(0, 0, SZ, cy);
      g.clip();
      paintFruitCore(g, spec.id, cx, cy, r);
      g.restore();
      // Crisp wet sliced seam highlight
      g.strokeStyle = 'rgba(255,255,255,0.86)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(cx - r * 0.85, cy - 1);
      g.lineTo(cx + r * 0.85, cy - 1);
      g.stroke();
    });
    const halfBot = makeTex(SZ, (g) => {
      g.save();
      g.beginPath();
      g.rect(0, cy, SZ, SZ - cy);
      g.clip();
      paintFruitCore(g, spec.id, cx, cy, r);
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,0.86)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(cx - r * 0.85, cy + 1);
      g.lineTo(cx + r * 0.85, cy + 1);
      g.stroke();
    });
    map[spec.id] = { whole, halfTop, halfBot, spec };
  }

  // Sizzling Iron Bomb Texture with crimson warning emblem & rope fuse
  const bomb = makeTex(SZ, (g) => {
    const r = 28;
    // Pulsing crimson threat aura baked gently around perimeter
    const danger = g.createRadialGradient(cx, cy + 4, r * 0.7, cx, cy + 4, r * 1.45);
    danger.addColorStop(0, 'rgba(239, 68, 68, 0.36)');
    danger.addColorStop(1, 'rgba(239, 68, 68, 0)');
    g.fillStyle = danger;
    g.fillRect(0, 0, SZ, SZ);

    // Twisted hemp fuse curving upward
    g.strokeStyle = '#d97706';
    g.lineWidth = 4.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx, cy - r + 4);
    g.quadraticCurveTo(cx + 8, cy - r - 10, cx + 18, cy - r - 12);
    g.stroke();

    // Iron collar cap
    g.fillStyle = '#475569';
    g.fillRect(cx - 7, cy - r - 1, 14, 7);

    // Metallic dark iron sphere
    const iron = g.createRadialGradient(cx - 9, cy - 5, 3, cx, cy + 4, r);
    iron.addColorStop(0, '#64748b');
    iron.addColorStop(0.32, '#1e293b');
    iron.addColorStop(0.82, '#090d16');
    iron.addColorStop(1, '#020617');
    g.fillStyle = iron;
    g.beginPath(); g.arc(cx, cy + 4, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ef4444';
    g.lineWidth = 2.0;
    g.stroke();

    // Bold crimson X warning mark on front
    g.strokeStyle = '#ef4444';
    g.lineWidth = 4.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - 9, cy - 5); g.lineTo(cx + 9, cy + 13);
    g.moveTo(cx + 9, cy - 5); g.lineTo(cx - 9, cy + 13);
    g.stroke();
  });

  // Organic juicy splatter texture (tinted per fruit!)
  const splash = makeTex(80, (g) => {
    const scx = 40;
    const scy = 40;
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rad = 16 + ((i * 19) % 13);
      const px = scx + Math.cos(a) * rad;
      const py = scy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    const drops = [[-26, -12, 5], [28, -8, 4.5], [16, 26, 5.5], [-22, 22, 4], [4, -28, 3.8], [-30, 8, 3.2]];
    for (const [dx, dy, dr] of drops) {
      g.beginPath(); g.arc(scx + dx, scy + dy, dr, 0, Math.PI * 2); g.fill();
    }
  });

  return { fruits: map, bomb, splash };
}

function bakeDojoBackdrop(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(64, Math.round(w));
  c.height = Math.max(64, Math.round(h));
  const g = c.getContext('2d');
  if (g) {
    // Warm midnight-indigo dojo wood base
    const base = g.createLinearGradient(0, 0, 0, c.height);
    base.addColorStop(0, '#0f1326');
    base.addColorStop(0.5, '#19182c');
    base.addColorStop(1, '#12101e');
    g.fillStyle = base;
    g.fillRect(0, 0, c.width, c.height);

    // Subtle horizontal cedar dojo planks + grain lines
    const plankH = 64;
    for (let y = 0; y < c.height; y += plankH) {
      g.fillStyle = (Math.floor(y / plankH) % 2 === 0) ? 'rgba(255, 224, 178, 0.025)' : 'rgba(15, 23, 42, 0.14)';
      g.fillRect(0, y, c.width, plankH);
      g.strokeStyle = 'rgba(0, 0, 0, 0.36)';
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke();
      g.strokeStyle = 'rgba(245, 185, 66, 0.045)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, y + 2); g.lineTo(c.width, y + 2); g.stroke();
    }

    // Warm radial golden dojo lantern glow in center
    const lantern = g.createRadialGradient(
      c.width * 0.5, c.height * 0.44, 16,
      c.width * 0.5, c.height * 0.44, Math.max(c.width, c.height) * 0.62,
    );
    lantern.addColorStop(0.0, 'rgba(245, 185, 66, 0.18)');
    lantern.addColorStop(0.45, 'rgba(234, 88, 12, 0.07)');
    lantern.addColorStop(1.0, 'rgba(6, 8, 20, 0.42)');
    g.fillStyle = lantern;
    g.fillRect(0, 0, c.width, c.height);
  }
  const src = new CanvasSource({ resource: c, resolution: 1, autoDensity: false, scaleMode: 'linear' });
  return new Texture({ source: src });
}

export function createFruitNinjaGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const atlas = bakeFruitAtlas();

  const shakeWrap = new Container();
  const bgSprite = new Sprite();
  bgSprite.alpha = 0.84;
  const splashLayer = new Container();
  const entityLayer = new Container();
  const fxGfx = new Graphics();
  const sparkLayer = new Container();
  const textLayer = new Container();
  shakeWrap.addChild(bgSprite, splashLayer, entityLayer, fxGfx, sparkLayer, textLayer);
  root.addChild(shakeWrap);

  const splashPool = createSpritePool(splashLayer, atlas.splash, 32);
  const fruitPool = createSpritePool(entityLayer, atlas.fruits.watermelon.whole, 48);
  const sparkPool = createSpritePool(sparkLayer, textures.softDot, 180);
  const popups = createPopupPool(textLayer, 20);
  const banner = createOverlayBanner(textLayer);

  const hudScoreTxt = new Text({
    text: '0',
    style: {
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
      fontSize: 34,
      fontWeight: '900',
      fill: '#fef08a',
      dropShadow: { alpha: 0.78, blur: 6, distance: 2, color: '#090d1a' },
    },
  });
  hudScoreTxt.anchor.set(0.5, 0);
  textLayer.addChild(hudScoreTxt);

  const hudFrenzyTxt = new Text({
    text: 'HONEYCOMB FRENZY!',
    style: {
      fontFamily: 'ui-monospace, Menlo, monospace',
      fontSize: 12,
      fontWeight: '800',
      fill: '#fde047',
      dropShadow: { alpha: 0.85, blur: 4, distance: 1, color: '#000000' },
    },
  });
  hudFrenzyTxt.anchor.set(0.5);
  hudFrenzyTxt.visible = false;
  textLayer.addChild(hudFrenzyTxt);

  let W = 0;
  let H = 0;
  let bgSig = '';
  let bgTex = null;

  const fn = {
    score: 0,
    hi: readHi('fruit'),
    lives: 3,
    gameOver: false,
    bombHit: false,
    simT: 0,
    waveTimer: 0.5,
    waveNum: 0,
    frenzyTimer: 0,
    slowMoTimer: 0,
    flashAlpha: 0,
    shake: 0,
    // Combo chain tracker (0.18s swipe window!)
    comboCount: 0,
    comboTimer: 0,
    comboX: 0,
    comboY: 0,
    // Active entities
    items: [],    // { kind: 'fruit'|'bomb', fruitId, x, y, vx, vy, r, rot, vrot, sliced, golden, pts, juice }
    halves: [],   // { fruitId, half: 'top'|'bot', x, y, vx, vy, rot, vrot, alpha, life }
    splashes: [], // { x, y, scale, rot, tint, life, max }
    droplets: [], // { x, y, vx, vy, col, r, life, max }
    trail: [],    // { x, y, age, speed }
    ptrDown: false,
    lastPtrX: null,
    lastPtrY: null,
    // Verification telemetry
    totalSlices: 0,
    totalCombos: 0,
  };

  function pickFruitSpec(allowGolden = true) {
    const pool = allowGolden ? FRUIT_SPECS : FRUIT_SPECS.filter((f) => !f.golden);
    const total = pool.reduce((s, f) => s + f.weight, 0);
    let r = Math.random() * total;
    for (const f of pool) {
      r -= f.weight;
      if (r <= 0) return f;
    }
    return pool[0];
  }

  function launchItem({ forceBomb = false, forceGolden = false, xNorm = null } = {}) {
    const margin = Math.max(64, W * 0.14);
    const x = xNorm !== null
      ? clamp(W * xNorm, margin, W - margin)
      : margin + Math.random() * Math.max(80, W - margin * 2);
    const targetX = W * (0.28 + Math.random() * 0.44);
    const peakY = clamp(H * (0.14 + Math.random() * 0.24), 88, H * 0.44);
    const grav = 840;
    const riseH = Math.max(180, (H + 28) - peakY);
    const vy = -Math.sqrt(2 * grav * riseH);
    const flightT = (2 * Math.abs(vy)) / grav;
    const vx = clamp((targetX - x) / Math.max(0.9, flightT * 0.85), -260, 260);

    if (forceBomb) {
      fn.items.push({
        kind: 'bomb',
        fruitId: null,
        x,
        y: H + 34,
        vx,
        vy,
        r: 25,
        rot: (Math.random() - 0.5) * 0.6,
        vrot: (Math.random() - 0.5) * 2.2,
        sliced: false,
        golden: false,
        pts: 0,
        juice: 0xef4444,
      });
      return;
    }

    const spec = forceGolden
      ? FRUIT_SPECS.find((f) => f.golden)
      : pickFruitSpec(fn.waveNum >= 1 && fn.frenzyTimer <= 0);
    fn.items.push({
      kind: 'fruit',
      fruitId: spec.id,
      x,
      y: H + 34,
      vx,
      vy,
      r: spec.r,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.6),
      sliced: false,
      golden: Boolean(spec.golden),
      pts: spec.pts,
      juice: spec.juice,
    });
  }

  function spawnWave() {
    fn.waveNum += 1;
    const count = Math.min(6, 2 + Math.floor(Math.min(4, fn.waveNum * 0.55)) + (Math.random() < 0.45 ? 1 : 0));
    const bombChance = fn.frenzyTimer > 0 ? 0 : Math.min(0.28, 0.12 + fn.waveNum * 0.02);
    let bombsInWave = 0;
    for (let i = 0; i < count; i++) {
      const isBomb = fn.waveNum >= 2 && bombsInWave < 2 && Math.random() < bombChance;
      if (isBomb) bombsInWave += 1;
      launchItem({ forceBomb: isBomb });
    }
    fn.waveTimer = Math.max(1.15, 2.05 - Math.min(0.75, fn.waveNum * 0.06));
  }

  function triggerFrenzyBurst() {
    fn.frenzyTimer = 3.8;
    for (let i = 0; i < 5; i++) {
      launchItem({ forceBomb: false, forceGolden: false, xNorm: 0.18 + i * 0.16 });
    }
    popups.spawn(W * 0.5, H * 0.34, 'HONEYCOMB FRENZY! +5', 0xfde047, 1.35);
  }

  function spawnDroplets(x, y, col, cutAng, count = 16) {
    for (let i = 0; i < count && fn.droplets.length < 170; i++) {
      const spread = (Math.random() - 0.5) * 2.2;
      const a = cutAng + spread;
      const spd = 95 + Math.random() * 290;
      fn.droplets.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        col,
        r: 0.14 + Math.random() * 0.22,
        life: 0,
        max: 0.48 + Math.random() * 0.36,
      });
    }
  }

  function flushCombo() {
    if (fn.comboCount >= 3) {
      const bonus = fn.comboCount * 2;
      fn.score += bonus;
      fn.totalCombos += 1;
      if (fn.score > fn.hi) {
        fn.hi = fn.score;
        saveHi('fruit', fn.hi);
      }
      const label = fn.comboCount >= 4
        ? `${fn.comboCount}x BLITZ! +${bonus}`
        : `${fn.comboCount}x COMBO! +${bonus}`;
      popups.spawn(clamp(fn.comboX, 90, W - 90), clamp(fn.comboY - 26, 70, H - 80), label, 0x7dd3fc, 1.15);
      fn.slowMoTimer = 0.085;
      fn.shake = Math.min(7, fn.shake + 3.2);
      onHudDirty?.();
    }
    fn.comboCount = 0;
    fn.comboTimer = 0;
  }

  function sliceItem(item, cutAng) {
    item.sliced = true;
    if (item.kind === 'bomb') {
      fn.gameOver = true;
      fn.bombHit = true;
      fn.flashAlpha = 0.95;
      fn.shake = 14;
      spawnDroplets(item.x, item.y, 0xef4444, cutAng, 28);
      spawnDroplets(item.x, item.y, 0xfde047, cutAng + 1.5, 22);
      onHudDirty?.();
      return;
    }

    fn.totalSlices += 1;
    fn.score += item.pts;
    if (fn.score > fn.hi) {
      fn.hi = fn.score;
      saveHi('fruit', fn.hi);
    }

    // Track 0.18s combo window
    fn.comboCount += 1;
    fn.comboTimer = 0.18;
    fn.comboX = item.x;
    fn.comboY = item.y;

    // Split cleanly into TWO rotating half-fruit pieces flying perpendicular to blade cut angle!
    const nx = -Math.sin(cutAng);
    const ny = Math.cos(cutAng);
    const sepSpd = 128 + Math.random() * 44;
    fn.halves.push({
      fruitId: item.fruitId,
      half: 'top',
      x: item.x - nx * 7,
      y: item.y - ny * 7,
      vx: item.vx - nx * sepSpd,
      vy: Math.min(item.vy, -65) - ny * sepSpd,
      rot: cutAng,
      vrot: -4.2 - Math.random() * 2.4,
      life: 0,
    });
    fn.halves.push({
      fruitId: item.fruitId,
      half: 'bot',
      x: item.x + nx * 7,
      y: item.y + ny * 7,
      vx: item.vx + nx * sepSpd,
      vy: Math.min(item.vy, -65) + ny * sepSpd,
      rot: cutAng,
      vrot: 4.2 + Math.random() * 2.4,
      life: 0,
    });

    // Subtle fading juice splash on dojo wood backdrop (fades gently over 3 seconds!)
    if (fn.splashes.length >= 28) fn.splashes.shift();
    fn.splashes.push({
      x: item.x,
      y: item.y,
      scale: 0.72 + Math.random() * 0.42,
      rot: Math.random() * Math.PI * 2,
      tint: item.juice,
      life: 0,
      max: 3.0,
    });

    // Directional juice droplets + katana spark glint
    spawnDroplets(item.x, item.y, item.juice, cutAng, item.golden ? 24 : 15);
    spawnDroplets(item.x, item.y, 0xfffbeb, cutAng + Math.PI, 6);

    if (item.golden) {
      triggerFrenzyBurst();
    } else {
      popups.spawn(item.x, item.y - 24, `+${item.pts}`, 0xfffbeb, 0.78);
    }
    onHudDirty?.();
  }

  function performBladeSegment(ax, ay, bx, by) {
    if (fn.gameOver) return;
    const dx = bx - ax;
    const dy = by - ay;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 2) return;
    const cutAng = Math.atan2(dy, dx);

    for (let i = fn.items.length - 1; i >= 0; i--) {
      const it = fn.items[i];
      if (it.sliced) continue;
      const cp = closestPointOnSeg(it.x, it.y, ax, ay, bx, by);
      const dist = Math.hypot(it.x - cp.x, it.y - cp.y);
      if (dist <= it.r + 6) {
        sliceItem(it, cutAng);
        fn.items.splice(i, 1);
        if (fn.gameOver) break;
      }
    }
  }

  function init(w, h) {
    W = w || W || 780;
    H = h || H || 720;
    fn.score = 0;
    fn.lives = 3;
    fn.gameOver = false;
    fn.bombHit = false;
    fn.simT = 0;
    fn.waveTimer = 0.25;
    fn.waveNum = 0;
    fn.frenzyTimer = 0;
    fn.slowMoTimer = 0;
    fn.flashAlpha = 0;
    fn.shake = 0;
    fn.comboCount = 0;
    fn.comboTimer = 0;
    fn.items.length = 0;
    fn.halves.length = 0;
    fn.splashes.length = 0;
    fn.droplets.length = 0;
    fn.trail.length = 0;
    fn.lastPtrX = null;
    fn.lastPtrY = null;
    fn.totalSlices = 0;
    fn.totalCombos = 0;
    popups.clear();
    banner.hide();
    // Launch an inviting opening trio immediately so the dojo springs to life!
    launchItem({ xNorm: 0.30 });
    launchItem({ xNorm: 0.52 });
    launchItem({ xNorm: 0.70 });
    fn.waveTimer = 1.65;
    onHudDirty?.();
  }

  function step(rawDt) {
    fn.simT += rawDt;
    fn.flashAlpha = Math.max(0, fn.flashAlpha - rawDt * 2.2);
    fn.shake = Math.max(0, fn.shake - rawDt * 28);
    if (fn.slowMoTimer > 0) fn.slowMoTimer = Math.max(0, fn.slowMoTimer - rawDt);
    const dt = fn.slowMoTimer > 0 ? rawDt * 0.48 : rawDt;

    // Age katana ribbon trail points
    for (let i = fn.trail.length - 1; i >= 0; i--) {
      fn.trail[i].age += rawDt;
      if (fn.trail[i].age > 0.18) fn.trail.splice(i, 1);
    }

    // Age fading dojo juice splashes (3s fade)
    for (let i = fn.splashes.length - 1; i >= 0; i--) {
      fn.splashes[i].life += rawDt;
      if (fn.splashes[i].life >= fn.splashes[i].max) fn.splashes.splice(i, 1);
    }

    // Step directional juice droplets
    for (let i = fn.droplets.length - 1; i >= 0; i--) {
      const d = fn.droplets[i];
      d.life += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 580 * dt;
      if (d.life >= d.max) fn.droplets.splice(i, 1);
    }

    // Step tumbling split fruit halves
    const grav = 840;
    for (let i = fn.halves.length - 1; i >= 0; i--) {
      const hf = fn.halves[i];
      hf.life += dt;
      hf.x += hf.vx * dt;
      hf.y += hf.vy * dt;
      hf.vy += grav * dt;
      hf.rot += hf.vrot * dt;
      if (hf.y > H + 80) fn.halves.splice(i, 1);
    }

    popups.stepAndDraw(rawDt);

    if (fn.gameOver) return;

    // Combo window countdown
    if (fn.comboTimer > 0) {
      fn.comboTimer -= rawDt;
      if (fn.comboTimer <= 0) flushCombo();
    }

    // Frenzy mode extra fruit spawns
    if (fn.frenzyTimer > 0) {
      fn.frenzyTimer = Math.max(0, fn.frenzyTimer - dt);
      if (Math.random() < dt * 2.6 && fn.items.length < 9) {
        launchItem({ forceBomb: false, forceGolden: false });
      }
    }

    // Wave spawner
    fn.waveTimer -= dt;
    if (fn.waveTimer <= 0 && fn.items.length < 8) {
      spawnWave();
    }

    // Step arcing whole fruits & bombs
    for (let i = fn.items.length - 1; i >= 0; i--) {
      const it = fn.items[i];
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.vy += grav * dt;
      it.rot += it.vrot * dt;

      // Sizzling sparks off bomb fuse
      if (it.kind === 'bomb' && Math.random() < 0.65 && fn.droplets.length < 170) {
        const fx = it.x + Math.cos(it.rot - 1.05) * 32;
        const fy = it.y + Math.sin(it.rot - 1.05) * 32;
        fn.droplets.push({
          x: fx,
          y: fy,
          vx: (Math.random() - 0.5) * 90,
          vy: -40 - Math.random() * 80,
          col: Math.random() < 0.5 ? 0xfde047 : 0xf97316,
          r: 0.14 + Math.random() * 0.12,
          life: 0,
          max: 0.22,
        });
      }

      if (it.y > H + 68 && it.vy > 0) {
        if (it.kind === 'fruit' && !it.golden && fn.frenzyTimer <= 0) {
          fn.lives -= 1;
          fn.shake = Math.min(8, fn.shake + 4);
          popups.spawn(clamp(it.x, 54, W - 54), H - 48, 'MISSED ✕', 0xf43f5e, 0.9);
          if (fn.lives <= 0) {
            fn.gameOver = true;
          }
          onHudDirty?.();
        }
        fn.items.splice(i, 1);
      }
    }
  }

  function render() {
    const sig = `${Math.round(W)}:${Math.round(H)}`;
    if (sig !== bgSig && W > 32 && H > 32) {
      bgSig = sig;
      if (bgTex) { try { bgTex.destroy(true); } catch { /* ignore */ } }
      bgTex = bakeDojoBackdrop(W, H);
      bgSprite.texture = bgTex;
      bgSprite.width = W;
      bgSprite.height = H;
    }

    if (fn.shake > 0.2) {
      shakeWrap.position.set((Math.random() - 0.5) * fn.shake, (Math.random() - 0.5) * fn.shake);
    } else {
      shakeWrap.position.set(0, 0);
    }

    // 1. Fading dojo backdrop juice splashes
    splashPool.begin();
    for (const sp of fn.splashes) {
      const fade = clamp(1 - sp.life / sp.max, 0, 1);
      splashPool.alloc(sp.x, sp.y, sp.scale, sp.scale, sp.tint, 0.34 * fade * fade, sp.rot, atlas.splash);
    }
    splashPool.end();

    // 2. Whole fruits, sizzling bombs & tumbling split fruit halves
    fruitPool.begin();
    for (const hf of fn.halves) {
      const entry = atlas.fruits[hf.fruitId];
      if (!entry) continue;
      const tex = hf.half === 'top' ? entry.halfTop : entry.halfBot;
      fruitPool.alloc(hf.x, hf.y, 0.80, 0.80, 0xffffff, 1, hf.rot, tex);
    }
    for (const it of fn.items) {
      if (it.kind === 'bomb') {
        const pulse = 0.82 + 0.04 * Math.sin(fn.simT * 18);
        fruitPool.alloc(it.x, it.y, pulse, pulse, 0xffffff, 1, it.rot, atlas.bomb);
      } else {
        const entry = atlas.fruits[it.fruitId];
        if (!entry) continue;
        const sc = it.golden ? (0.86 + 0.05 * Math.sin(fn.simT * 9)) : 0.80;
        fruitPool.alloc(it.x, it.y, sc, sc, 0xffffff, 1, it.rot, entry.whole);
      }
    }
    fruitPool.end();

    // 3. Fluid Glowing Katana Blade Ribbon + Top-right 3 X-Mark Lives + Bomb Flash
    fxGfx.clear();

    // Top-right 3 X-Marks (classic Fruit Ninja missed-fruit strikes!)
    const losses = 3 - Math.max(0, fn.lives);
    for (let i = 0; i < 3; i++) {
      const mx = W - 26 - (2 - i) * 24;
      const my = 24;
      const struck = i < losses;
      const col = struck ? 0xf43f5e : 0x64748b;
      const alpha = struck ? 0.96 : 0.38;
      const sz = struck ? 7.2 : 6.0;
      fxGfx.moveTo(mx - sz, my - sz).lineTo(mx + sz, my + sz)
        .moveTo(mx + sz, my - sz).lineTo(mx - sz, my + sz)
        .stroke({ color: col, width: struck ? 3.2 : 2.0, cap: 'round', alpha });
    }

    // Glowing tapered Katana Blade Ribbon (cyan/gold outer glow + blazing white core!)
    if (fn.trail.length >= 2) {
      for (let i = 1; i < fn.trail.length; i++) {
        const p0 = fn.trail[i - 1];
        const p1 = fn.trail[i];
        const frac = i / (fn.trail.length - 1);
        const fade = clamp(1 - p1.age / 0.18, 0, 1);
        const a = frac * fade;
        if (a <= 0.02) continue;
        const outerW = 2.0 + frac * 11.0;
        const coreW = 1.0 + frac * 4.8;
        const edgeCol = fn.frenzyTimer > 0 ? 0xfde047 : 0x38bdf8;
        fxGfx.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
          .stroke({ color: edgeCol, width: outerW, cap: 'round', alpha: a * 0.42 });
        fxGfx.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y)
          .stroke({ color: 0xffffff, width: coreW, cap: 'round', alpha: Math.min(1, a * 0.96) });
      }
    }

    if (fn.flashAlpha > 0.01) {
      fxGfx.rect(0, 0, W, H).fill({ color: 0xffffff, alpha: fn.flashAlpha });
    }

    // 4. Directional Juice Droplets & Fuse Sparks
    sparkPool.begin();
    for (const d of fn.droplets) {
      const a = clamp(1 - d.life / d.max, 0, 1);
      sparkPool.alloc(d.x, d.y, d.r * (0.4 + 0.6 * a), d.r * (0.4 + 0.6 * a), d.col, a * 0.94);
    }
    sparkPool.end();

    // Score & Frenzy HUD clearing top-left mode pill cleanly
    const scoreStr = String(fn.score);
    if (hudScoreTxt.text !== scoreStr) hudScoreTxt.text = scoreStr;
    hudScoreTxt.position.set(W < 760 ? (W - 110) : Math.max(W * 0.5, 430), 12);

    hudFrenzyTxt.position.set(W * 0.5, 62);
    hudFrenzyTxt.visible = fn.frenzyTimer > 0 && !fn.gameOver;

    if (fn.gameOver) {
      banner.show({
        x: W * 0.5,
        y: H * 0.46,
        w: 270,
        h: 90,
        title: fn.bombHit ? 'KABOOM · BOMB SLICED!' : 'DOJO SESSION COMPLETE',
        sub: `SCORE ${fn.score} · BEST ${fn.hi}`,
        extra: 'Press SPACE or Click to Slice Again',
        accent: fn.bombHit ? 0xf43f5e : 0xf5b942,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'fruit',
    enter(w, h) {
      root.visible = true;
      init(w, h);
    },
    leave() {
      root.visible = false;
      fn.ptrDown = false;
      fn.lastPtrX = null;
      fn.lastPtrY = null;
    },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      step(dt);
      render();
    },
    onKeyDown(ev) {
      if (ev.code === 'Space' || ev.key === 'Enter') {
        if (fn.gameOver) {
          ev.preventDefault();
          init(W, H);
          return true;
        }
      }
      return false;
    },
    onKeyUp() {},
    onPointerDown(x, y) {
      if (fn.gameOver) {
        init(W, H);
        return true;
      }
      fn.ptrDown = true;
      fn.lastPtrX = x;
      fn.lastPtrY = y;
      fn.trail.push({ x, y, age: 0, speed: 12 });
      return true;
    },
    onPointerUp() {
      fn.ptrDown = false;
    },
    onPointerMove(x, y, inside) {
      if (!inside) {
        fn.lastPtrX = null;
        fn.lastPtrY = null;
        return;
      }
      if (fn.lastPtrX !== null && fn.lastPtrY !== null) {
        const dist = Math.hypot(x - fn.lastPtrX, y - fn.lastPtrY);
        // Velocity-activated katana swipe OR drag-hold slicing!
        if (fn.ptrDown || dist >= 5.5) {
          fn.trail.push({ x, y, age: 0, speed: dist });
          if (fn.trail.length > 26) fn.trail.shift();
          performBladeSegment(fn.lastPtrX, fn.lastPtrY, x, y);
          // Subtle katana spark glint on brisk swipe
          if (dist > 14 && fn.droplets.length < 160 && Math.random() < 0.45) {
            fn.droplets.push({
              x,
              y,
              vx: (Math.random() - 0.5) * 80,
              vy: (Math.random() - 0.5) * 80,
              col: fn.frenzyTimer > 0 ? 0xfde047 : 0x7dd3fc,
              r: 0.12,
              life: 0,
              max: 0.24,
            });
          }
        }
      }
      fn.lastPtrX = x;
      fn.lastPtrY = y;
    },
    getScoreMeta: () => ({ score: fn.score, hi: fn.hi, gameOver: fn.gameOver }),
    getStats: () => ({
      score: fn.score,
      hi: fn.hi,
      lives: fn.lives,
      totalSlices: fn.totalSlices,
      totalCombos: fn.totalCombos,
      activeItems: fn.items.length,
      activeHalves: fn.halves.length,
      splashes: fn.splashes.length,
      gameOver: fn.gameOver,
      items: fn.items.map((it) => ({ kind: it.kind, fruitId: it.fruitId, x: Math.round(it.x), y: Math.round(it.y), r: it.r })),
    }),
  };
}
