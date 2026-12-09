// HiveMind v3.7 — Neon Snake (100% Native PixiJS v8 WebGL2)
// Benchmark: Google Snake / Slither
// Full-area obsidian-emerald grid, silky 60fps interpolated glowing neon snake (`WASD` / Arrows with 2-input turn buffer
// so rapid hairpin turns NEVER self-bonk!), pulsing fruits + bonus timed Golden Apples (+30) with GPU burst particles!

import { Container, Graphics, Text } from 'pixi.js';
import {
  clamp,
  createOverlayBanner,
  createPopupPool,
  createSpritePool,
  lerp,
  readHi,
  saveHi,
} from './arcade_common.js';

export function createSnakeGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const bgGfx = new Graphics();
  const snakeGfx = new Graphics();
  const fxLayer = new Container();
  const textLayer = new Container();
  root.addChild(bgGfx, snakeGfx, fxLayer, textLayer);

  const glowPool = createSpritePool(fxLayer, textures.softDot, 96);
  const popups = createPopupPool(textLayer, 12);
  const banner = createOverlayBanner(textLayer);

  const hudTxt = new Text({
    text: 'LENGTH 4 · SPEED 1.0x',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11.5, fontWeight: '700', fill: '#6ee7b7' },
  });
  hudTxt.anchor.set(1, 0);
  hudTxt.position.set(600, 18);
  textLayer.addChild(hudTxt);

  let W = 0;
  let H = 0;
  let gridSig = '';

  const snk = {
    score: 0,
    hi: readHi('snake'),
    dead: false,
    started: false,
    cols: 24,
    rows: 18,
    cell: 28,
    ox: 20,
    oy: 42,
    body: [],
    prevBody: [],
    dir: { x: 1, y: 0 },
    turnQueue: [],
    stepAccum: 0,
    stepDur: 0.115,
    apple: { x: 14, y: 9 },
    golden: null, // { x, y, ttl }
    sparks: [],
    simT: 0,
  };

  function computeGrid() {
    const padX = 20;
    const topY = 72;
    const botY = 20;
    const availW = Math.max(240, W - padX * 2);
    const availH = Math.max(200, H - topY - botY);
    const cell = clamp(Math.floor(Math.min(availW / 24, availH / 18)), 20, 32);
    snk.cell = cell;
    snk.cols = Math.max(12, Math.floor(availW / cell));
    snk.rows = Math.max(10, Math.floor(availH / cell));
    snk.ox = Math.round((W - snk.cols * cell) * 0.5);
    snk.oy = Math.round(topY + (availH - snk.rows * cell) * 0.5);
    hudTxt.position.set(W - 20, 18);
  }

  function rebuildGridBg() {
    bgGfx.clear();
    // Sleek ~82% translucent obsidian-emerald cosmic veil (matches Neon Brick Breaker's transparency!)
    bgGfx.rect(0, 0, W, H).fill({ color: 0x050e0c, alpha: 0.78 });
    const gw = snk.cols * snk.cell;
    const gh = snk.rows * snk.cell;
    bgGfx.roundRect(snk.ox - 2, snk.oy - 2, gw + 4, gh + 4, 10)
      .fill({ color: 0x061914, alpha: 0.22 })
      .stroke({ color: 0x10b981, width: 1.8, alpha: 0.62 });
    for (let r = 0; r < snk.rows; r++) {
      for (let c = 0; c < snk.cols; c++) {
        if ((r + c) % 2 === 0) {
          bgGfx.rect(snk.ox + c * snk.cell, snk.oy + r * snk.cell, snk.cell, snk.cell)
            .fill({ color: 0x10b981, alpha: 0.045 });
        }
      }
    }
  }

  function freeCell() {
    for (let tries = 0; tries < 200; tries++) {
      const x = Math.floor(Math.random() * snk.cols);
      const y = Math.floor(Math.random() * snk.rows);
      const occ = snk.body.some((b) => b.x === x && b.y === y) ||
        (snk.apple && snk.apple.x === x && snk.apple.y === y) ||
        (snk.golden && snk.golden.x === x && snk.golden.y === y);
      if (!occ) return { x, y };
    }
    return { x: 0, y: 0 };
  }

  function cellCenter(gx, gy) {
    return { x: snk.ox + (gx + 0.5) * snk.cell, y: snk.oy + (gy + 0.5) * snk.cell };
  }

  function spawnBurst(gx, gy, col, count = 14) {
    const pt = cellCenter(gx, gy);
    for (let i = 0; i < count && snk.sparks.length < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 55 + Math.random() * 165;
      snk.sparks.push({ x: pt.x, y: pt.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, r: 0.16 + Math.random() * 0.14, life: 0, max: 0.42 });
    }
  }

  function init(w, h) {
    W = w || W || 740;
    H = h || H || 720;
    computeGrid();
    gridSig = '';
    snk.score = 0;
    snk.dead = false;
    snk.started = true;
    snk.dir = { x: 1, y: 0 };
    snk.turnQueue.length = 0;
    snk.stepAccum = 0;
    snk.stepDur = 0.118;
    const cx = Math.floor(snk.cols * 0.35);
    const cy = Math.floor(snk.rows * 0.5);
    snk.body = [
      { x: cx, y: cy },
      { x: cx - 1, y: cy },
      { x: cx - 2, y: cy },
      { x: cx - 3, y: cy },
    ];
    snk.prevBody = snk.body.map((b) => ({ ...b }));
    snk.apple = freeCell();
    snk.golden = null;
    snk.sparks.length = 0;
    popups.clear();
    banner.hide();
    onHudDirty?.();
  }

  function queueDir(nx, ny) {
    if (snk.dead) {
      init(W, H);
      return;
    }
    const last = snk.turnQueue.length > 0 ? snk.turnQueue[snk.turnQueue.length - 1] : snk.dir;
    // Block 180-degree instant reversal or duplicate direction
    if ((nx === -last.x && ny === -last.y) || (nx === last.x && ny === last.y)) return;
    if (snk.turnQueue.length < 2) {
      snk.turnQueue.push({ x: nx, y: ny });
    }
  }

  function advanceOneCell() {
    snk.prevBody = snk.body.map((b) => ({ ...b }));
    if (snk.turnQueue.length > 0) {
      snk.dir = snk.turnQueue.shift();
    }
    const head = snk.body[0];
    const nx = head.x + snk.dir.x;
    const ny = head.y + snk.dir.y;

    // Wall collision
    if (nx < 0 || nx >= snk.cols || ny < 0 || ny >= snk.rows) {
      snk.dead = true;
      spawnBurst(head.x, head.y, 0xef4444, 18);
      onHudDirty?.();
      return;
    }

    const willEatApple = nx === snk.apple.x && ny === snk.apple.y;
    const willEatGold = Boolean(snk.golden && nx === snk.golden.x && ny === snk.golden.y);
    const tailLen = (willEatApple || willEatGold) ? snk.body.length : (snk.body.length - 1);

    // Self collision (ignoring moving tail tip unless growing!)
    for (let i = 0; i < tailLen; i++) {
      if (snk.body[i].x === nx && snk.body[i].y === ny) {
        snk.dead = true;
        spawnBurst(nx, ny, 0xef4444, 18);
        onHudDirty?.();
        return;
      }
    }

    snk.body.unshift({ x: nx, y: ny });
    if (willEatApple) {
      snk.score += 10;
      if (snk.score > snk.hi) { snk.hi = snk.score; saveHi('snake', snk.hi); }
      const pt = cellCenter(nx, ny);
      popups.spawn(pt.x, pt.y - 12, '+10', 0x4ade80);
      spawnBurst(nx, ny, 0xf43f5e, 14);
      snk.apple = freeCell();
      snk.stepDur = Math.max(0.068, 0.118 - Math.floor(snk.score / 40) * 0.006);
      if (!snk.golden && Math.random() < 0.28) {
        snk.golden = { ...freeCell(), ttl: 6.5 };
      }
      onHudDirty?.();
    } else if (willEatGold) {
      snk.score += 30;
      if (snk.score > snk.hi) { snk.hi = snk.score; saveHi('snake', snk.hi); }
      const pt = cellCenter(nx, ny);
      popups.spawn(pt.x, pt.y - 14, 'GOLDEN +30!', 0xfde047);
      spawnBurst(nx, ny, 0xfde047, 22);
      snk.golden = null;
      onHudDirty?.();
    } else {
      snk.body.pop();
    }

    // Pad prevBody if snake grew so interpolation stays seamless
    while (snk.prevBody.length < snk.body.length) {
      snk.prevBody.push({ ...snk.prevBody[snk.prevBody.length - 1] });
    }
  }

  function step(dt) {
    snk.simT += dt;
    for (let i = snk.sparks.length - 1; i >= 0; i--) {
      const s = snk.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.pow(0.12, dt);
      s.vy *= Math.pow(0.12, dt);
      if (s.life >= s.max) snk.sparks.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (snk.dead) return;

    if (snk.golden) {
      snk.golden.ttl -= dt;
      if (snk.golden.ttl <= 0) snk.golden = null;
    }

    snk.stepAccum += dt;
    while (snk.stepAccum >= snk.stepDur && !snk.dead) {
      snk.stepAccum -= snk.stepDur;
      advanceOneCell();
    }
  }

  function render() {
    const sig = `${W}:${H}`;
    if (sig !== gridSig) {
      gridSig = sig;
      const prevCols = snk.cols;
      const prevRows = snk.rows;
      computeGrid();
      if (prevCols !== snk.cols || prevRows !== snk.rows) {
        for (const seg of snk.body) {
          seg.x = clamp(seg.x, 0, snk.cols - 1);
          seg.y = clamp(seg.y, 0, snk.rows - 1);
        }
        snk.apple.x = clamp(snk.apple.x, 0, snk.cols - 1);
        snk.apple.y = clamp(snk.apple.y, 0, snk.rows - 1);
      }
      rebuildGridBg();
    }

    const spdMul = (0.118 / snk.stepDur).toFixed(1);
    const hudStr = `LENGTH ${snk.body.length} · SPEED ${spdMul}x`;
    if (hudTxt.text !== hudStr) hudTxt.text = hudStr;

    const alphaT = snk.dead ? 1 : clamp(snk.stepAccum / snk.stepDur, 0, 1);
    snakeGfx.clear();
    glowPool.begin();

    // Pulsing Neon Crimson Apple
    const apPt = cellCenter(snk.apple.x, snk.apple.y);
    const pulse = 1 + 0.14 * Math.sin(snk.simT * 6);
    glowPool.alloc(apPt.x, apPt.y, 0.95 * pulse, 0.95 * pulse, 0xf43f5e, 0.55);
    snakeGfx.circle(apPt.x, apPt.y, snk.cell * 0.34 * pulse)
      .fill({ color: 0xf43f5e, alpha: 0.96 })
      .stroke({ color: 0xfda4af, width: 1.5 });
    snakeGfx.circle(apPt.x - 2.5, apPt.y - 2.5, snk.cell * 0.10)
      .fill({ color: 0xffffff, alpha: 0.85 });

    // Bonus Timed Golden Apple (+30)
    if (snk.golden) {
      const gp = cellCenter(snk.golden.x, snk.golden.y);
      const blink = snk.golden.ttl > 1.8 || (Math.floor(snk.simT * 10) % 2 === 0);
      if (blink) {
        const gpPulse = 1 + 0.18 * Math.sin(snk.simT * 9);
        glowPool.alloc(gp.x, gp.y, 1.25 * gpPulse, 1.25 * gpPulse, 0xfde047, 0.65);
        snakeGfx.circle(gp.x, gp.y, snk.cell * 0.38 * gpPulse)
          .fill({ color: 0xf5b942, alpha: 0.98 })
          .stroke({ color: 0xfffbeb, width: 1.8 });
      }
    }

    // Silky 60fps Interpolated Glowing Neon Emerald Snake
    const pts = [];
    for (let i = 0; i < snk.body.length; i++) {
      const cur = snk.body[i];
      const prev = snk.prevBody[Math.min(i, snk.prevBody.length - 1)] || cur;
      const gx = lerp(prev.x, cur.x, alphaT);
      const gy = lerp(prev.y, cur.y, alphaT);
      pts.push(cellCenter(gx, gy));
    }

    if (pts.length > 1) {
      // Smooth continuous glowing neon spine
      snakeGfx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) snakeGfx.lineTo(pts[i].x, pts[i].y);
      snakeGfx.stroke({ color: 0x10b981, width: snk.cell * 0.72, cap: 'round', join: 'round', alpha: 0.92 });

      snakeGfx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) snakeGfx.lineTo(pts[i].x, pts[i].y);
      snakeGfx.stroke({ color: 0x6ee7b7, width: snk.cell * 0.30, cap: 'round', join: 'round', alpha: 0.78 });
    }

    if (pts.length > 0) {
      const h = pts[0];
      glowPool.alloc(h.x, h.y, 1.15, 1.15, 0x34d399, 0.48);
      snakeGfx.circle(h.x, h.y, snk.cell * 0.42)
        .fill({ color: 0x34d399, alpha: 1 })
        .stroke({ color: 0xd1fae5, width: 1.6 });
      // Crisp directional eyes
      const ex = snk.dir.x * (snk.cell * 0.14);
      const ey = snk.dir.y * (snk.cell * 0.14);
      const px = -snk.dir.y * (snk.cell * 0.17);
      const py = snk.dir.x * (snk.cell * 0.17);
      snakeGfx.circle(h.x + ex + px, h.y + ey + py, 2.5).fill({ color: 0x052e16 });
      snakeGfx.circle(h.x + ex - px, h.y + ey - py, 2.5).fill({ color: 0x052e16 });
    }

    for (const s of snk.sparks) {
      const a = clamp(1 - s.life / s.max, 0, 1);
      glowPool.alloc(s.x, s.y, s.r * a, s.r * a, s.col, a * 0.92);
    }
    glowPool.end();

    if (snk.dead) {
      banner.show({
        x: W * 0.5,
        y: H * 0.48,
        w: 256,
        h: 82,
        title: 'SNAKE CRASHED',
        sub: `SCORE ${snk.score} · HI ${snk.hi} · LEN ${snk.body.length}`,
        extra: 'Press SPACE or Arrow Key to Retry',
        accent: 0x10b981,
        titleTint: 0x6ee7b7,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'snake',
    enter(w, h) { root.visible = true; init(w, h); },
    leave() { root.visible = false; },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      step(dt);
      render();
    },
    onKeyDown(ev) {
      const k = ev.key;
      if (k === 'ArrowUp' || k === 'w' || k === 'W') { ev.preventDefault(); queueDir(0, -1); return true; }
      if (k === 'ArrowDown' || k === 's' || k === 'S') { ev.preventDefault(); queueDir(0, 1); return true; }
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { ev.preventDefault(); queueDir(-1, 0); return true; }
      if (k === 'ArrowRight' || k === 'd' || k === 'D') { ev.preventDefault(); queueDir(1, 0); return true; }
      if (ev.code === 'Space' && snk.dead) { ev.preventDefault(); init(W, H); return true; }
      return false;
    },
    onKeyUp() {},
    onPointerDown(x, y) {
      if (snk.dead) { init(W, H); return true; }
      const head = snk.body[0];
      if (!head) return true;
      const pt = cellCenter(head.x, head.y);
      const dx = x - pt.x;
      const dy = y - pt.y;
      if (Math.abs(dx) > Math.abs(dy)) queueDir(dx >= 0 ? 1 : -1, 0);
      else queueDir(0, dy >= 0 ? 1 : -1);
      return true;
    },
    onPointerUp() {},
    onPointerMove() {},
    getScoreMeta: () => ({ score: snk.score, hi: snk.hi, gameOver: snk.dead }),
  };
}
