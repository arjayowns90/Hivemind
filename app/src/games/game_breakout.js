// HiveMind v3.7 — Neon Brick Breaker (100% Native PixiJS v8 WebGL2)
// Benchmark: Arkanoid / DX-Ball
// Full-width dark synthwave star-grid spanning edge-to-edge across the ENTIRE scrim (ZERO small center box!):
//   - Multi-tier glowing neon steel / prism / explosive brick formations across looping stages
//   - Smooth wide energy paddle (Mouse + Arrow/A-D keys) with authentic English spin bounce
//   - Catchable falling power-up capsules: MULTI (3-ball), WIDE, LASER (auto-fire twin plasma), FIRE (piercing fireball!)
//   - GPU shatter particle pool + micro screen-shake + combo multiplier!

import { CanvasSource, Container, Graphics, Text, Texture } from 'pixi.js';
import {
  clamp,
  createOverlayBanner,
  createPopupPool,
  createSpaceBackdrop,
  createSpritePool,
  readHi,
  saveHi,
} from './arcade_common.js';

const ROW_THEMES = [
  { col: 0xf43f5e, hi: 0xfda4af }, // Ruby
  { col: 0xf59e0b, hi: 0xfde68a }, // Amber
  { col: 0x38bdf8, hi: 0xbae6fd }, // Cyan
  { col: 0xa855f7, hi: 0xe9d5ff }, // Violet
  { col: 0x22c55e, hi: 0x86efac }, // Emerald
  { col: 0xec4899, hi: 0xf9a8d4 }, // Magenta
];

const POWERUP_META = {
  multi: { col: 0x38bdf8, hex: '#38bdf8', hi: '#bae6fd', dark: '#082032' },
  wide:  { col: 0x4ade80, hex: '#4ade80', hi: '#bbf7d0', dark: '#072414' },
  laser: { col: 0xf43f5e, hex: '#f43f5e', hi: '#fda4af', dark: '#2a0914' },
  fire:  { col: 0xfb923c, hex: '#fb923c', hi: '#fef08a', dark: '#2b1206' },
};

// Pre-bake 2.3x supersampled 64x64 stylized WebGL2 icon orb textures (rendered crisply at 28x28px!)
function bakePowerupOrbTextures() {
  const mkOrb = (kind, drawIcon) => {
    const meta = POWERUP_META[kind];
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (g) {
      const cx = size * 0.5;
      const cy = size * 0.5;
      // Soft outer radiant glow
      const glow = g.createRadialGradient(cx, cy, 12, cx, cy, 31);
      glow.addColorStop(0.0, `${meta.hex}66`);
      glow.addColorStop(0.62, `${meta.hex}2e`);
      glow.addColorStop(1.0, `${meta.hex}00`);
      g.fillStyle = glow;
      g.fillRect(0, 0, size, size);

      // Metallic bevel rim
      const rim = g.createLinearGradient(10, 8, 54, 56);
      rim.addColorStop(0.0, '#ffffff');
      rim.addColorStop(0.28, meta.hi);
      rim.addColorStop(0.62, meta.hex);
      rim.addColorStop(1.0, '#1e293b');
      g.fillStyle = rim;
      g.beginPath();
      g.arc(cx, cy, 24.5, 0, Math.PI * 2);
      g.fill();

      // Dark jewel core
      const core = g.createRadialGradient(cx - 5, cy - 6, 2, cx, cy, 20.5);
      core.addColorStop(0.0, '#1e293b');
      core.addColorStop(0.6, meta.dark);
      core.addColorStop(1.0, '#040711');
      g.fillStyle = core;
      g.beginPath();
      g.arc(cx, cy, 20.2, 0, Math.PI * 2);
      g.fill();

      // Inner crisp energy ring
      g.strokeStyle = `${meta.hi}cc`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(cx, cy, 19.2, 0, Math.PI * 2);
      g.stroke();

      // Top glass specular arc
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.beginPath();
      g.ellipse(cx, cy - 10, 12.5, 5.2, 0, 0, Math.PI * 2);
      g.fill();

      // Custom stylized vector emblem inside core
      g.save();
      g.translate(cx, cy);
      drawIcon(g, meta);
      g.restore();
    }
    const src = new CanvasSource({ resource: c, resolution: 1, autoDensity: false, scaleMode: 'linear' });
    return new Texture({ source: src });
  };

  return {
    // Multi-Ball (Cyan): 3 glowing triad orbs in triangle formation with orbital connector lines
    multi: mkOrb('multi', (g, m) => {
      const pts = [
        { x: 0, y: -8.5 },
        { x: -8.2, y: 6.2 },
        { x: 8.2, y: 6.2 },
      ];
      g.strokeStyle = m.hi;
      g.lineWidth = 2.0;
      g.globalAlpha = 0.72;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      g.lineTo(pts[1].x, pts[1].y);
      g.lineTo(pts[2].x, pts[2].y);
      g.closePath();
      g.stroke();
      g.globalAlpha = 1;
      for (const p of pts) {
        g.fillStyle = m.hex;
        g.beginPath();
        g.arc(p.x, p.y, 5.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(p.x - 1.4, p.y - 1.4, 2.0, 0, Math.PI * 2);
        g.fill();
      }
    }),
    // Wide Paddle (Emerald): bold horizontal double-headed expand arrows (◄━━►) inside capsule bar
    wide: mkOrb('wide', (g, m) => {
      g.fillStyle = 'rgba(74, 222, 128, 0.24)';
      g.strokeStyle = m.hex;
      g.lineWidth = 2.0;
      g.beginPath();
      g.roundRect(-14.5, -5.8, 29, 11.6, 5.8);
      g.fill();
      g.stroke();
      // Center beam
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-8.5, 0);
      g.lineTo(8.5, 0);
      g.stroke();
      // Left & right bold arrowheads
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(-13.2, 0); g.lineTo(-7.0, -4.4); g.lineTo(-7.0, 4.4); g.closePath();
      g.moveTo(13.2, 0);  g.lineTo(7.0, -4.4);  g.lineTo(7.0, 4.4);  g.closePath();
      g.fill();
    }),
    // Twin Lasers (Ruby/Magenta): twin parallel upward energy bolts with muzzle flare
    laser: mkOrb('laser', (g, m) => {
      for (const ox of [-6.0, 6.0]) {
        // Muzzle base flare
        g.fillStyle = m.hi;
        g.beginPath();
        g.arc(ox, 9.5, 3.6, 0, Math.PI * 2);
        g.fill();
        // Outer crimson beam
        g.fillStyle = m.hex;
        g.beginPath();
        g.roundRect(ox - 2.6, -11.5, 5.2, 20.5, 2.6);
        g.fill();
        // Bright white-hot core + pointed tip
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(ox, -13.2);
        g.lineTo(ox + 1.9, -8.5);
        g.lineTo(ox + 1.2, 8.2);
        g.lineTo(ox - 1.2, 8.2);
        g.lineTo(ox - 1.9, -8.5);
        g.closePath();
        g.fill();
      }
    }),
    // Fireball (Solar Orange): stylized layered flame emblem with white-hot core
    fire: mkOrb('fire', (g, m) => {
      // Outer orange flame silhouette
      g.fillStyle = m.hex;
      g.beginPath();
      g.moveTo(0, -13.5);
      g.bezierCurveTo(6.5, -7.5, 11.5, -1.5, 10.2, 5.2);
      g.bezierCurveTo(9.0, 11.0, 4.5, 13.4, 0, 13.4);
      g.bezierCurveTo(-4.8, 13.4, -9.8, 10.6, -10.4, 4.8);
      g.bezierCurveTo(-11.0, -0.8, -6.4, -5.8, -4.2, -9.0);
      g.bezierCurveTo(-3.2, -6.2, -2.0, -5.2, -1.0, -6.5);
      g.bezierCurveTo(-0.4, -9.2, -0.2, -11.5, 0, -13.5);
      g.closePath();
      g.fill();
      // Mid golden inner flame
      g.fillStyle = '#fde047';
      g.beginPath();
      g.moveTo(0.4, -6.2);
      g.bezierCurveTo(4.8, -1.5, 6.6, 2.5, 5.6, 6.6);
      g.bezierCurveTo(4.6, 10.2, 2.2, 11.4, 0, 11.4);
      g.bezierCurveTo(-2.8, 11.4, -5.4, 9.5, -5.6, 6.0);
      g.bezierCurveTo(-5.8, 2.2, -2.6, -2.2, 0.4, -6.2);
      g.closePath();
      g.fill();
      // White-hot inner heart
      g.fillStyle = '#fffbeb';
      g.beginPath();
      g.ellipse(0, 6.6, 2.8, 4.0, 0, 0, Math.PI * 2);
      g.fill();
    }),
  };
}

export function createBreakoutGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const backdrop = createSpaceBackdrop(root, textures, {
    bgColor: 0x060816,
    bgAlpha: 0.82,
    starCount: 110,
    nebulaTints: [0x0ea5e9, 0xec4899, 0x8b5cf6],
  });

  const shakeWrap = new Container();
  const gridGfx = new Graphics();
  const dynGfx = new Graphics();
  const fxLayer = new Container();
  const textLayer = new Container();
  shakeWrap.addChild(gridGfx, dynGfx, fxLayer, textLayer);
  root.addChild(shakeWrap);

  const orbTextures = bakePowerupOrbTextures();
  const ballPool = createSpritePool(fxLayer, textures.ball, 12);
  const orbPool = createSpritePool(fxLayer, orbTextures.multi, 10);
  const trailPool = createSpritePool(fxLayer, textures.softDot, 96);
  const sparkPool = createSpritePool(fxLayer, textures.softDot, 160);
  const popups = createPopupPool(textLayer, 16);
  const banner = createOverlayBanner(textLayer);

  const hudLeftTxt = new Text({
    text: 'STAGE 1 · 1x',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11.5, fontWeight: '700', fill: '#7dd3fc' },
  });
  hudLeftTxt.anchor.set(1, 0);
  hudLeftTxt.position.set(600, 14);
  const hudPromptTxt = new Text({
    text: 'Click or Press SPACE to Launch',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11.5, fontWeight: '700', fill: '#fde68a' },
  });
  hudPromptTxt.anchor.set(0.5);
  textLayer.addChild(hudLeftTxt, hudPromptTxt);

  let W = 0;
  let H = 0;
  let gridSig = '';
  let simT = 0;
  const keys = { left: false, right: false };
  const ptr = { x: 0, inside: false };

  const brk = {
    score: 0,
    hi: readHi('breakout'),
    lives: 3,
    level: 1,
    combo: 1,
    gameOver: false,
    launched: false,
    paddleX: 300,
    paddleW: 112,
    wideTimer: 0,
    laserTimer: 0,
    fireTimer: 0,
    laserCd: 0,
    shake: 0,
    bricks: [],
    balls: [],
    lasers: [],
    powerups: [],
    sparks: [],
  };

  function paddleY() {
    return H - 36;
  }

  function spawnStage(lvl) {
    brk.bricks.length = 0;
    const padX = 24;
    const topY = 76;
    const usableW = Math.max(240, W - padX * 2);
    const cols = clamp(Math.floor(usableW / 64), 7, 15);
    const rows = clamp(5 + (lvl % 3), 5, 7);
    const gap = 6;
    const bw = (usableW - gap * (cols - 1)) / cols;
    const bh = clamp(Math.round((H * 0.34) / rows), 18, 25);
    const pattern = (lvl - 1) % 4;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // 4 classic Arkanoid stage formations spanning full scrim width!
        if (pattern === 1 && (r + c) % 2 === 1 && r > 0 && r < rows - 1) continue;
        if (pattern === 2 && Math.abs(c - (cols - 1) * 0.5) > (rows - r) * 1.15 + 1.4) continue;
        if (pattern === 3 && (c === Math.floor(cols * 0.33) || c === Math.floor(cols * 0.66)) && r > 0) continue;

        const isSteel = r === 0 && (c % 2 === 0 || lvl >= 2);
        const isExplosive = !isSteel && r === Math.floor(rows * 0.5) && (c === 2 || c === cols - 3 || c === Math.floor(cols * 0.5));
        const theme = ROW_THEMES[(r + lvl - 1) % ROW_THEMES.length];
        brk.bricks.push({
          x: padX + c * (bw + gap),
          y: topY + r * (bh + gap),
          w: bw,
          h: bh,
          hp: isSteel ? 2 : 1,
          maxHp: isSteel ? 2 : 1,
          steel: isSteel,
          explosive: isExplosive,
          col: isExplosive ? 0xf97316 : (isSteel ? 0x94a3b8 : theme.col),
          hi: isExplosive ? 0xfef08a : (isSteel ? 0xf1f5f9 : theme.hi),
          flash: 0,
        });
      }
    }
  }

  function resetBallOnPaddle() {
    brk.launched = false;
    brk.balls = [{ x: brk.paddleX, y: paddleY() - 14, vx: 0, vy: 0, r: 7.2, trail: [] }];
  }

  function init(w, h) {
    W = w || W || 780;
    H = h || H || 720;
    brk.score = 0;
    brk.lives = 3;
    brk.level = 1;
    brk.combo = 1;
    brk.gameOver = false;
    brk.wideTimer = 0;
    brk.laserTimer = 0;
    brk.fireTimer = 0;
    brk.laserCd = 0;
    brk.shake = 0;
    brk.paddleW = clamp(Math.round(W * 0.145), 94, 144);
    brk.paddleX = W * 0.5;
    brk.powerups.length = 0;
    brk.lasers.length = 0;
    brk.sparks.length = 0;
    popups.clear();
    banner.hide();
    spawnStage(1);
    resetBallOnPaddle();
    gridSig = '';
    onHudDirty?.();
  }

  function launch() {
    if (brk.gameOver) {
      init(W, H);
      return;
    }
    if (brk.launched) return;
    brk.launched = true;
    const spd = 470 + brk.level * 24;
    const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * 0.55;
    if (brk.balls[0]) {
      brk.balls[0].vx = Math.cos(ang) * spd;
      brk.balls[0].vy = Math.sin(ang) * spd;
    }
  }

  function spawnShatter(cx, cy, col, count = 12) {
    for (let i = 0; i < count && brk.sparks.length < 150; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 75 + Math.random() * 220;
      brk.sparks.push({ x: cx, y: cy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, r: 0.16 + Math.random() * 0.18, life: 0, max: 0.42 + Math.random() * 0.22 });
    }
  }

  function damageBrick(idx, isFire = false) {
    const br = brk.bricks[idx];
    if (!br) return;
    br.hp -= isFire ? 2 : 1;
    br.flash = 1;
    const cx = br.x + br.w * 0.5;
    const cy = br.y + br.h * 0.5;

    if (br.hp <= 0) {
      const wasExplosive = br.explosive;
      const col = br.col;
      brk.bricks.splice(idx, 1);
      const pts = (wasExplosive ? 150 : (br.steel ? 120 : 60)) * brk.combo;
      brk.score += pts;
      brk.combo = Math.min(8, brk.combo + 1);
      if (brk.score > brk.hi) {
        brk.hi = brk.score;
        saveHi('breakout', brk.hi);
      }
      brk.shake = Math.min(7, brk.shake + (wasExplosive ? 5.5 : 1.6));
      spawnShatter(cx, cy, col, wasExplosive ? 22 : 10);
      popups.spawn(cx, cy, wasExplosive ? `BOOM +${pts}` : `+${pts}`, wasExplosive ? 0xfb923c : br.hi);

      // Explosive chain reaction knocks out adjacent bricks!
      if (wasExplosive) {
        for (let k = brk.bricks.length - 1; k >= 0; k--) {
          const nb = brk.bricks[k];
          if (Math.hypot((nb.x + nb.w * 0.5) - cx, (nb.y + nb.h * 0.5) - cy) < br.w * 1.45) {
            damageBrick(k, true);
          }
        }
      }

      // Drop catchable glowing icon power-up orbs (~22% rate)
      if (Math.random() < 0.22 && brk.powerups.length < 6) {
        const kinds = ['multi', 'wide', 'laser', 'fire'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        brk.powerups.push({ x: cx, y: cy, vy: 148, kind, phase: Math.random() * 6.28 });
      }
      onHudDirty?.();
    } else {
      spawnShatter(cx, cy, 0xf8fafc, 5);
    }
  }

  function rebuildGridBg() {
    gridGfx.clear();
    // Subtle full-width synthwave perspective horizon grid lines
    const step = 48;
    for (let x = 0; x <= W; x += step) {
      gridGfx.moveTo(x, 0).lineTo(x, H).stroke({ color: 0x38bdf8, width: 1, alpha: 0.045 });
    }
    for (let y = 0; y <= H; y += step) {
      gridGfx.moveTo(0, y).lineTo(W, y).stroke({ color: 0xa855f7, width: 1, alpha: 0.045 });
    }
    // Top energy boundary bar
    gridGfx.moveTo(12, 38).lineTo(W - 12, 38).stroke({ color: 0x38bdf8, width: 1.5, alpha: 0.35 });
  }

  function step(dt) {
    simT += dt;
    const baseW = clamp(Math.round(W * 0.145), 94, 144);
    brk.wideTimer = Math.max(0, brk.wideTimer - dt);
    brk.laserTimer = Math.max(0, brk.laserTimer - dt);
    brk.fireTimer = Math.max(0, brk.fireTimer - dt);
    brk.shake = Math.max(0, brk.shake - dt * 22);
    brk.paddleW = brk.wideTimer > 0 ? Math.min(W * 0.34, baseW * 1.48) : baseW;

    const pMove = 560 * dt;
    if (keys.left) brk.paddleX -= pMove;
    if (keys.right) brk.paddleX += pMove;
    if (ptr.inside && !keys.left && !keys.right) {
      brk.paddleX += (ptr.x - brk.paddleX) * Math.min(1, dt * 22);
    }
    brk.paddleX = clamp(brk.paddleX, brk.paddleW * 0.5 + 10, W - brk.paddleW * 0.5 - 10);

    for (const br of brk.bricks) br.flash = Math.max(0, br.flash - dt * 6);
    for (let i = brk.sparks.length - 1; i >= 0; i--) {
      const s = brk.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 240 * dt;
      if (s.life >= s.max) brk.sparks.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (brk.gameOver) return;

    const py = paddleY();

    // Auto-fire twin plasma lasers while LASER powerup is active!
    if (brk.launched && brk.laserTimer > 0) {
      brk.laserCd -= dt;
      if (brk.laserCd <= 0) {
        brk.laserCd = 0.24;
        const off = brk.paddleW * 0.42;
        brk.lasers.push({ x: brk.paddleX - off, y: py - 10, vy: -740 });
        brk.lasers.push({ x: brk.paddleX + off, y: py - 10, vy: -740 });
      }
    }

    for (let i = brk.lasers.length - 1; i >= 0; i--) {
      const lz = brk.lasers[i];
      lz.y += lz.vy * dt;
      if (lz.y < 38) { brk.lasers.splice(i, 1); continue; }
      let hit = false;
      for (let j = brk.bricks.length - 1; j >= 0; j--) {
        const br = brk.bricks[j];
        if (lz.x >= br.x && lz.x <= br.x + br.w && lz.y >= br.y && lz.y <= br.y + br.h) {
          damageBrick(j, false);
          hit = true;
          break;
        }
      }
      if (hit) brk.lasers.splice(i, 1);
    }

    // Falling power-up orbs (generous 28x28px catch hitbox!)
    for (let i = brk.powerups.length - 1; i >= 0; i--) {
      const p = brk.powerups[i];
      p.y += p.vy * dt;
      if (Math.abs(p.y - py) < 19 && Math.abs(p.x - brk.paddleX) < brk.paddleW * 0.5 + 18) {
        if (p.kind === 'wide') {
          brk.wideTimer = 11;
          popups.spawn(p.x, py - 18, 'WIDE PADDLE!', 0x4ade80);
        } else if (p.kind === 'laser') {
          brk.laserTimer = 8;
          popups.spawn(p.x, py - 18, 'TWIN LASERS!', 0xf43f5e);
        } else if (p.kind === 'fire') {
          brk.fireTimer = 7;
          popups.spawn(p.x, py - 18, 'FIREBALL!', 0xfb923c);
        } else {
          const src = brk.balls[0] || { x: brk.paddleX, y: py - 16, vx: 180, vy: -420, r: 7.2 };
          for (const angOff of [-0.36, 0.36]) {
            if (brk.balls.length >= 6) break;
            const spd = Math.max(440, Math.hypot(src.vx, src.vy));
            const baseA = Math.atan2(src.vy || -1, src.vx || 0.2) + angOff;
            brk.balls.push({ x: src.x, y: src.y, vx: Math.cos(baseA) * spd, vy: Math.sin(baseA) * spd, r: 7.2, trail: [] });
          }
          popups.spawn(p.x, py - 18, 'MULTI-BALL!', 0x38bdf8);
        }
        brk.powerups.splice(i, 1);
        continue;
      }
      if (p.y > H + 20) brk.powerups.splice(i, 1);
    }

    if (!brk.launched) {
      if (brk.balls[0]) {
        brk.balls[0].x = brk.paddleX;
        brk.balls[0].y = py - 14;
      }
      return;
    }

    const isFire = brk.fireTimer > 0;
    const SUB = 3;
    const sdt = dt / SUB;
    for (let bi = brk.balls.length - 1; bi >= 0; bi--) {
      const ball = brk.balls[bi];
      for (let s = 0; s < SUB; s++) {
        ball.x += ball.vx * sdt;
        ball.y += ball.vy * sdt;

        // Full-width edge walls
        if (ball.x < 10 + ball.r) { ball.x = 10 + ball.r; ball.vx = Math.abs(ball.vx); }
        if (ball.x > W - 10 - ball.r) { ball.x = W - 10 - ball.r; ball.vx = -Math.abs(ball.vx); }
        if (ball.y < 38 + ball.r) { ball.y = 38 + ball.r; ball.vy = Math.abs(ball.vy); }

        // Paddle bounce with authentic English spin angle!
        if (ball.vy > 0 && ball.y + ball.r >= py - 6 && ball.y - ball.r <= py + 9 &&
            ball.x >= brk.paddleX - brk.paddleW * 0.5 - ball.r && ball.x <= brk.paddleX + brk.paddleW * 0.5 + ball.r) {
          const hitNorm = clamp((ball.x - brk.paddleX) / (brk.paddleW * 0.5), -0.96, 0.96);
          const spd = Math.min(720, Math.max(460, Math.hypot(ball.vx, ball.vy) * 1.015));
          const ang = -Math.PI * 0.5 + hitNorm * 1.12;
          ball.vx = Math.cos(ang) * spd;
          ball.vy = Math.sin(ang) * spd;
          ball.y = py - 6 - ball.r;
          brk.combo = 1;
          spawnShatter(ball.x, py - 6, 0x7dd3fc, 5);
        }

        // Brick AABB collision
        for (let j = brk.bricks.length - 1; j >= 0; j--) {
          const br = brk.bricks[j];
          const nx = clamp(ball.x, br.x, br.x + br.w);
          const ny = clamp(ball.y, br.y, br.y + br.h);
          const dx = ball.x - nx;
          const dy = ball.y - ny;
          if (dx * dx + dy * dy <= ball.r * ball.r) {
            if (!isFire) {
              if (Math.abs(dx) > Math.abs(dy)) ball.vx = -ball.vx;
              else ball.vy = -ball.vy;
            }
            damageBrick(j, isFire);
            if (!isFire) break;
          }
        }
      }

      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 10) ball.trail.shift();

      if (ball.y > H + 18) brk.balls.splice(bi, 1);
    }

    if (brk.balls.length === 0) {
      brk.lives -= 1;
      brk.combo = 1;
      if (brk.lives <= 0) {
        brk.gameOver = true;
      } else {
        resetBallOnPaddle();
      }
      onHudDirty?.();
    } else if (brk.bricks.length === 0) {
      brk.level += 1;
      brk.score += 500;
      if (brk.score > brk.hi) {
        brk.hi = brk.score;
        saveHi('breakout', brk.hi);
      }
      popups.spawn(W * 0.5, H * 0.38, `STAGE ${brk.level} · +500!`, 0x4ade80, 1.3);
      spawnStage(brk.level);
      resetBallOnPaddle();
      onHudDirty?.();
    }
  }

  function render() {
    const sig = `${W}:${H}`;
    if (sig !== gridSig) {
      gridSig = sig;
      rebuildGridBg();
    }

    if (brk.shake > 0.2) {
      shakeWrap.position.set((Math.random() - 0.5) * brk.shake, (Math.random() - 0.5) * brk.shake);
    } else {
      shakeWrap.position.set(0, 0);
    }

    const hudStr = `STAGE ${brk.level} · ${brk.combo}x${brk.fireTimer > 0 ? ' · FIRE' : ''}${brk.laserTimer > 0 ? ' · LASER' : ''}`;
    if (hudLeftTxt.text !== hudStr) hudLeftTxt.text = hudStr;
    hudLeftTxt.position.set(W - 76, 13);

    dynGfx.clear();

    // Lives pips top-right
    for (let l = 0; l < 3; l++) {
      dynGfx.circle(W - 22 - l * 16, 20, 4.8)
        .fill({ color: l < brk.lives ? 0xf5b942 : 0x334155, alpha: l < brk.lives ? 0.95 : 0.4 });
    }

    // Glowing Full-Width Neon Bricks
    for (const br of brk.bricks) {
      const col = br.flash > 0.12 ? 0xffffff : br.col;
      dynGfx.roundRect(br.x, br.y, br.w, br.h, 5)
        .fill({ color: col, alpha: br.hp > 1 ? 0.92 : 0.78 })
        .stroke({ color: br.hi, width: br.hp > 1 ? 2.0 : 1.2, alpha: 0.95 });
      if (br.hp > 1) {
        dynGfx.roundRect(br.x + 5, br.y + 4, br.w - 10, br.h - 8, 2)
          .stroke({ color: 0xffffff, width: 1.0, alpha: 0.65 });
      }
      if (br.explosive) {
        dynGfx.circle(br.x + br.w * 0.5, br.y + br.h * 0.5, 4)
          .fill({ color: 0xfef08a, alpha: 0.95 });
      }
    }

    // Lasers
    for (const lz of brk.lasers) {
      dynGfx.roundRect(lz.x - 1.8, lz.y - 10, 3.6, 16, 2)
        .fill({ color: 0xf43f5e, alpha: 0.96 });
    }

    // Luminous stylized WebGL2 icon power-up orbs (28x28px glowing pods with pulsing outer aura ring!)
    orbPool.begin();
    for (const p of brk.powerups) {
      const meta = POWERUP_META[p.kind] || POWERUP_META.multi;
      const pulse = 0.5 + 0.5 * Math.sin(simT * 6.8 + (p.phase || 0));
      const auraR = 15.5 + pulse * 3.8;
      dynGfx.circle(p.x, p.y, auraR)
        .stroke({ color: meta.col, width: 1.8, alpha: 0.45 + pulse * 0.42 });
      const orbScale = 0.47 + pulse * 0.035; // 64px * 0.48 ~= 30px crisp jewel orb
      orbPool.alloc(p.x, p.y, orbScale, orbScale, 0xffffff, 1, 0, orbTextures[p.kind] || orbTextures.multi);
    }
    orbPool.end();

    // Sleek Wide Energy Paddle
    const py = paddleY();
    const padCol = brk.laserTimer > 0 ? 0xf43f5e : (brk.wideTimer > 0 ? 0x4ade80 : 0x38bdf8);
    dynGfx.roundRect(brk.paddleX - brk.paddleW * 0.5, py - 6, brk.paddleW, 12, 6)
      .fill({ color: padCol, alpha: 0.94 })
      .stroke({ color: 0xfef08a, width: 1.6, alpha: 0.90 });
    dynGfx.roundRect(brk.paddleX - brk.paddleW * 0.32, py - 2.5, brk.paddleW * 0.64, 5, 2.5)
      .fill({ color: 0xffffff, alpha: 0.80 });

    // GPU Balls, Comet Trails & Shatter Sparks
    ballPool.begin();
    trailPool.begin();
    const ballTint = brk.fireTimer > 0 ? 0xfb923c : 0xffffff;
    for (const ball of brk.balls) {
      for (let i = 0; i < ball.trail.length; i++) {
        const u = (i + 1) / ball.trail.length;
        const pt = ball.trail[i];
        trailPool.alloc(pt.x, pt.y, 0.22 + u * 0.36, 0.22 + u * 0.36, brk.fireTimer > 0 ? 0xfb923c : 0xfde047, u * 0.45);
      }
      ballPool.alloc(ball.x, ball.y, 0.72, 0.72, ballTint, 1);
    }
    ballPool.end();
    trailPool.end();

    sparkPool.begin();
    for (const s of brk.sparks) {
      const a = clamp(1 - s.life / s.max, 0, 1);
      sparkPool.alloc(s.x, s.y, s.r * a, s.r * a, s.col, a * 0.92);
    }
    sparkPool.end();

    hudPromptTxt.position.set(W * 0.5, py - 38);
    hudPromptTxt.visible = !brk.launched && !brk.gameOver;

    if (brk.gameOver) {
      banner.show({
        x: W * 0.5,
        y: H * 0.48,
        w: 248,
        h: 82,
        title: 'SHIELDS DEPLETED',
        sub: `SCORE ${brk.score} · HI ${brk.hi}`,
        extra: 'Press SPACE or Click to Play Again',
        accent: 0x38bdf8,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'breakout',
    enter(w, h) {
      root.visible = true;
      init(w, h);
    },
    leave() {
      root.visible = false;
      keys.left = false;
      keys.right = false;
    },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      backdrop.stepAndDraw(dt, w, h, 0.65);
      step(dt);
      render();
    },
    onKeyDown(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; ev.preventDefault(); return true; }
      if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; ev.preventDefault(); return true; }
      if (ev.code === 'Space' || k === 'ArrowUp' || k === 'w' || k === 'W') { ev.preventDefault(); launch(); return true; }
      return false;
    },
    onKeyUp(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
      if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
    },
    onPointerDown() { launch(); return true; },
    onPointerUp() {},
    onPointerMove(x, _y, inside) { ptr.x = x; ptr.inside = inside; },
    getScoreMeta: () => ({ score: brk.score, hi: brk.hi, gameOver: brk.gameOver }),
    spawnDemoOrbs() {
      const kinds = ['multi', 'wide', 'laser', 'fire'];
      const baseY = Math.max(240, H * 0.54);
      brk.powerups = kinds.map((kind, i) => ({
        x: W * (0.24 + i * 0.175),
        y: baseY + (i % 2 === 0 ? -12 : 14),
        vy: 36,
        kind,
        phase: i * 1.4,
      }));
    },
  };
}
