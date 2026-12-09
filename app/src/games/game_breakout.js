// HiveMind v3.7 — Neon Brick Breaker (100% Native PixiJS v8 WebGL2)
// Benchmark: Arkanoid / DX-Ball
// Full-width dark synthwave star-grid spanning edge-to-edge across the ENTIRE scrim (ZERO small center box!):
//   - Multi-tier glowing neon steel / prism / explosive brick formations across looping stages
//   - Smooth wide energy paddle (Mouse + Arrow/A-D keys) with authentic English spin bounce
//   - Catchable falling power-up capsules: MULTI (3-ball), WIDE, LASER (auto-fire twin plasma), FIRE (piercing fireball!)
//   - GPU shatter particle pool + micro screen-shake + combo multiplier!

import { Container, Graphics, Text } from 'pixi.js';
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

const CAPSULE_META = {
  multi: { label: 'MULTI', col: 0x38bdf8 },
  wide:  { label: 'WIDE',  col: 0x4ade80 },
  laser: { label: 'LASER', col: 0xf43f5e },
  fire:  { label: 'FIRE',  col: 0xfb923c },
};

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

  const ballPool = createSpritePool(fxLayer, textures.ball, 12);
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

  // Pooled capsule labels
  const capLabels = [];
  for (let i = 0; i < 8; i++) {
    const t = new Text({
      text: '',
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 8.5, fontWeight: '800', fill: '#ffffff' },
    });
    t.anchor.set(0.5);
    t.visible = false;
    textLayer.addChild(t);
    capLabels.push(t);
  }

  let W = 0;
  let H = 0;
  let gridSig = '';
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

      // Drop catchable power-up capsules (~20% rate)
      if (Math.random() < 0.20 && brk.powerups.length < 5) {
        const kinds = ['multi', 'wide', 'laser', 'fire'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        brk.powerups.push({ x: cx, y: cy, vy: 155, kind });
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

    // Falling power-up capsules
    for (let i = brk.powerups.length - 1; i >= 0; i--) {
      const p = brk.powerups[i];
      p.y += p.vy * dt;
      if (Math.abs(p.y - py) < 15 && Math.abs(p.x - brk.paddleX) < brk.paddleW * 0.5 + 22) {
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

    // Power-up capsules
    for (let i = 0; i < capLabels.length; i++) {
      const lbl = capLabels[i];
      if (i < brk.powerups.length) {
        const p = brk.powerups[i];
        const meta = CAPSULE_META[p.kind];
        dynGfx.roundRect(p.x - 24, p.y - 9, 48, 18, 9)
          .fill({ color: 0x0b1120, alpha: 0.92 })
          .stroke({ color: meta.col, width: 1.8, alpha: 0.96 });
        if (lbl.text !== meta.label) lbl.text = meta.label;
        lbl.tint = meta.col;
        lbl.position.set(p.x, p.y);
        lbl.visible = true;
      } else {
        lbl.visible = false;
      }
    }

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
  };
}
