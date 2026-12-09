// HiveMind v3.7 — Neon Blocks (100% Native PixiJS v8 WebGL2)
// Benchmark: Tetris Effect / Modern Guideline Tetris
// Deep indigo starlight backdrop, authentic 10x20 glass well with 7-Bag randomizer, Ghost Landing Silhouette,
// Hold piece (`C` / `Shift`), Next-3 Queue, Hard Drop (`Space`), Soft Drop (`↓`), SRS Wall-Kicks,
// glowing line-clear particle sweeps + `TETRIS!` banner!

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

const COLS = 10;
const ROWS = 20;

const PIECES = {
  I: { col: 0x38bdf8, hi: 0xbae6fd, mat: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]] },
  O: { col: 0xfde047, hi: 0xfef9c3, mat: [[1,1],[1,1]] },
  T: { col: 0xa855f7, hi: 0xe9d5ff, mat: [[0,1,0],[1,1,1],[0,0,0]] },
  S: { col: 0x22c55e, hi: 0x86efac, mat: [[0,1,1],[1,1,0],[0,0,0]] },
  Z: { col: 0xf43f5e, hi: 0xfda4af, mat: [[1,1,0],[0,1,1],[0,0,0]] },
  J: { col: 0x3b82f6, hi: 0x93c5fd, mat: [[1,0,0],[1,1,1],[0,0,0]] },
  L: { col: 0xf97316, hi: 0xfdba74, mat: [[0,0,1],[1,1,1],[0,0,0]] },
};
const BAG_KEYS = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

function rotateCW(mat) {
  const n = mat.length;
  const out = Array.from({ length: n }, () => Array(n).fill(0));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) out[c][n - 1 - r] = mat[r][c];
  }
  return out;
}

export function createTetrisGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const backdrop = createSpaceBackdrop(root, textures, {
    bgColor: 0x060718,
    bgAlpha: 0.82,
    starCount: 115,
    nebulaTints: [0x6366f1, 0x38bdf8, 0xa855f7],
  });

  const dynGfx = new Graphics();
  const fxLayer = new Container();
  const textLayer = new Container();
  root.addChild(dynGfx, fxLayer, textLayer);

  const sparkPool = createSpritePool(fxLayer, textures.softDot, 120);
  const popups = createPopupPool(textLayer, 12);
  const banner = createOverlayBanner(textLayer);

  const makeLbl = (text, fill = '#94a3b8') => {
    const t = new Text({
      text,
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 10.5, fontWeight: '700', fill },
    });
    textLayer.addChild(t);
    return t;
  };
  const holdLbl = makeLbl('HOLD (C)', '#94a3b8');
  const nextLbl = makeLbl('NEXT', '#94a3b8');
  const statLbl = makeLbl('LVL 1 · 0 LINES', '#c4b5fd');

  let W = 0;
  let H = 0;
  const keys = { down: false };

  const tet = {
    score: 0,
    hi: readHi('tetris'),
    lines: 0,
    level: 1,
    gameOver: false,
    board: [],
    bag: [],
    queue: [],
    cur: null, // { type, mat, x, y }
    hold: null,
    holdUsed: false,
    dropAccum: 0,
    sparks: [],
    clearFlash: [], // { row, life }
  };

  function refillBag() {
    const arr = [...BAG_KEYS];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    tet.bag.push(...arr);
  }

  function popType() {
    while (tet.queue.length < 4) {
      if (tet.bag.length === 0) refillBag();
      tet.queue.push(tet.bag.shift());
    }
    const next = tet.queue.shift();
    if (tet.bag.length === 0) refillBag();
    tet.queue.push(tet.bag.shift());
    return next;
  }

  function collides(mat, px, py) {
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const bx = px + c;
        const by = py + r;
        if (bx < 0 || bx >= COLS || by >= ROWS) return true;
        if (by >= 0 && tet.board[by][bx]) return true;
      }
    }
    return false;
  }

  function spawnPiece(type = null) {
    const t = type || popType();
    const mat = PIECES[t].mat.map((row) => [...row]);
    const x = Math.floor((COLS - mat[0].length) * 0.5);
    const y = t === 'I' ? -1 : 0;
    tet.cur = { type: t, mat, x, y };
    tet.holdUsed = false;
    if (collides(mat, x, y)) {
      tet.gameOver = true;
      onHudDirty?.();
    }
  }

  function computeWell() {
    const cell = clamp(Math.floor((H - 100) / ROWS), 18, 31);
    const wellW = COLS * cell;
    const wellH = ROWS * cell;
    const ox = Math.round((W - wellW) * 0.5);
    const oy = Math.round(Math.max(76, (H - 20 - wellH) * 0.5 + 22));
    return { cell, wellW, wellH, ox, oy };
  }

  function lockPiece() {
    const { mat, x, y, type } = tet.cur;
    for (let r = 0; r < mat.length; r++) {
      for (let c = 0; c < mat[r].length; c++) {
        if (!mat[r][c]) continue;
        const by = y + r;
        const bx = x + c;
        if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) {
          tet.board[by][bx] = type;
        }
      }
    }

    // Check full lines
    const cleared = [];
    for (let r = ROWS - 1; r >= 0; r--) {
      if (tet.board[r].every(Boolean)) cleared.push(r);
    }

    if (cleared.length > 0) {
      const well = computeWell();
      for (const r of cleared) {
        tet.clearFlash.push({ row: r, life: 0.28 });
        for (let c = 0; c < COLS && tet.sparks.length < 110; c++) {
          const sx = well.ox + (c + 0.5) * well.cell;
          const sy = well.oy + (r + 0.5) * well.cell;
          tet.sparks.push({
            x: sx,
            y: sy,
            vx: (Math.random() - 0.5) * 260,
            vy: -60 - Math.random() * 140,
            col: cleared.length >= 4 ? 0xfde047 : 0x7dd3fc,
            r: 0.18 + Math.random() * 0.16,
            life: 0,
            max: 0.52,
          });
        }
      }
      // Remove cleared rows from top
      for (const r of [...cleared].sort((a, b) => a - b)) {
        tet.board.splice(r, 1);
        tet.board.unshift(Array(COLS).fill(null));
      }
      const ptsTable = [0, 100, 300, 500, 800];
      const gained = (ptsTable[cleared.length] || 800) * tet.level;
      tet.score += gained;
      tet.lines += cleared.length;
      tet.level = 1 + Math.floor(tet.lines / 10);
      if (tet.score > tet.hi) { tet.hi = tet.score; saveHi('tetris', tet.hi); }
      const label = cleared.length >= 4 ? `TETRIS! +${gained}` : (cleared.length === 3 ? `TRIPLE +${gained}` : (cleared.length === 2 ? `DOUBLE +${gained}` : `+${gained}`));
      popups.spawn(well.ox + well.wellW * 0.5, well.oy + cleared[0] * well.cell, label, cleared.length >= 4 ? 0xfde047 : 0x7dd3fc, 1.0);
      onHudDirty?.();
    }

    spawnPiece();
  }

  function tryMove(dx, dy) {
    if (!tet.cur || tet.gameOver) return false;
    if (!collides(tet.cur.mat, tet.cur.x + dx, tet.cur.y + dy)) {
      tet.cur.x += dx;
      tet.cur.y += dy;
      return true;
    }
    return false;
  }

  function tryRotate() {
    if (!tet.cur || tet.gameOver) return;
    const rot = rotateCW(tet.cur.mat);
    // Modern SRS-style wall kicks
    const kicks = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]];
    for (const [kx, ky] of kicks) {
      if (!collides(rot, tet.cur.x + kx, tet.cur.y + ky)) {
        tet.cur.mat = rot;
        tet.cur.x += kx;
        tet.cur.y += ky;
        return;
      }
    }
  }

  function hardDrop() {
    if (!tet.cur || tet.gameOver) return;
    let dropped = 0;
    while (tryMove(0, 1)) dropped++;
    tet.score += dropped * 2;
    if (tet.score > tet.hi) { tet.hi = tet.score; saveHi('tetris', tet.hi); }
    lockPiece();
    onHudDirty?.();
  }

  function doHold() {
    if (!tet.cur || tet.gameOver || tet.holdUsed) return;
    const prevHold = tet.hold;
    tet.hold = tet.cur.type;
    if (prevHold) spawnPiece(prevHold);
    else spawnPiece();
    tet.holdUsed = true;
  }

  function init(w, h) {
    W = w || W || 740;
    H = h || H || 720;
    tet.score = 0;
    tet.lines = 0;
    tet.level = 1;
    tet.gameOver = false;
    tet.board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    tet.bag.length = 0;
    tet.queue.length = 0;
    tet.hold = null;
    tet.holdUsed = false;
    tet.dropAccum = 0;
    tet.sparks.length = 0;
    tet.clearFlash.length = 0;
    keys.down = false;
    popups.clear();
    banner.hide();
    spawnPiece();
    onHudDirty?.();
  }

  function step(dt) {
    for (let i = tet.sparks.length - 1; i >= 0; i--) {
      const s = tet.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 320 * dt;
      if (s.life >= s.max) tet.sparks.splice(i, 1);
    }
    for (let i = tet.clearFlash.length - 1; i >= 0; i--) {
      tet.clearFlash[i].life -= dt;
      if (tet.clearFlash[i].life <= 0) tet.clearFlash.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (tet.gameOver || !tet.cur) return;

    const baseInterval = Math.max(0.08, 0.72 * Math.pow(0.84, tet.level - 1));
    const interval = keys.down ? Math.min(0.055, baseInterval * 0.16) : baseInterval;
    tet.dropAccum += dt;
    if (tet.dropAccum >= interval) {
      tet.dropAccum = 0;
      if (tryMove(0, 1)) {
        if (keys.down) {
          tet.score += 1;
          if (tet.score > tet.hi) { tet.hi = tet.score; saveHi('tetris', tet.hi); }
        }
      } else {
        lockPiece();
      }
    }
  }

  function drawCell(x, y, sz, col, hi, alpha = 1) {
    dynGfx.roundRect(x + 1, y + 1, sz - 2, sz - 2, 4)
      .fill({ color: col, alpha })
      .stroke({ color: hi, width: 1.2, alpha: alpha * 0.92 });
    dynGfx.roundRect(x + 3.5, y + 3.5, sz - 7, 3.5, 1.5)
      .fill({ color: 0xffffff, alpha: alpha * 0.32 });
  }

  function drawMiniPiece(type, cx, cy, sz) {
    const spec = PIECES[type];
    if (!spec) return;
    const mat = spec.mat;
    const h = mat.length;
    const w = mat[0].length;
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        if (!mat[r][c]) continue;
        drawCell(cx + (c - w * 0.5) * sz, cy + (r - h * 0.5) * sz, sz, spec.col, spec.hi, 0.95);
      }
    }
  }

  function render() {
    const well = computeWell();
    const { cell, wellW, wellH, ox, oy } = well;
    dynGfx.clear();

    // Translucent 10x20 Neon Glass Well (sleek layered transparency matching Breakout!)
    dynGfx.roundRect(ox - 3, oy - 3, wellW + 6, wellH + 6, 10)
      .fill({ color: 0x090c20, alpha: 0.36 })
      .stroke({ color: 0x6366f1, width: 2.0, alpha: 0.74 });

    // Subtle interior grid
    for (let c = 1; c < COLS; c++) {
      dynGfx.moveTo(ox + c * cell, oy).lineTo(ox + c * cell, oy + wellH)
        .stroke({ color: 0x6366f1, width: 1, alpha: 0.08 });
    }
    for (let r = 1; r < ROWS; r++) {
      dynGfx.moveTo(ox, oy + r * cell).lineTo(ox + wellW, oy + r * cell)
        .stroke({ color: 0x6366f1, width: 1, alpha: 0.08 });
    }

    // Side HUD Boxes (HOLD left, NEXT-3 right)
    const sideW = Math.min(106, Math.max(78, Math.floor((W - wellW) * 0.42)));
    const showSides = ox > sideW + 18;
    holdLbl.visible = showSides;
    nextLbl.visible = showSides;
    statLbl.position.set(ox, oy - 18);
    const statStr = `LVL ${tet.level} · ${tet.lines} LINES`;
    if (statLbl.text !== statStr) statLbl.text = statStr;

    if (showSides) {
      const hx = ox - sideW - 14;
      dynGfx.roundRect(hx, oy, sideW, 92, 9)
        .fill({ color: 0x0b0f26, alpha: 0.36 })
        .stroke({ color: 0x6366f1, width: 1.4, alpha: 0.52 });
      holdLbl.position.set(hx + 10, oy + 8);
      if (tet.hold) drawMiniPiece(tet.hold, hx + sideW * 0.5, oy + 56, 15);

      const nx = ox + wellW + 14;
      dynGfx.roundRect(nx, oy, sideW, 224, 9)
        .fill({ color: 0x0b0f26, alpha: 0.36 })
        .stroke({ color: 0x6366f1, width: 1.4, alpha: 0.52 });
      nextLbl.position.set(nx + 10, oy + 8);
      for (let i = 0; i < 3; i++) {
        if (tet.queue[i]) drawMiniPiece(tet.queue[i], nx + sideW * 0.5, oy + 54 + i * 62, 14);
      }
    }

    // Settled Board Blocks
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const type = tet.board[r][c];
        if (!type) continue;
        const spec = PIECES[type];
        drawCell(ox + c * cell, oy + r * cell, cell, spec.col, spec.hi, 0.94);
      }
    }

    // Line-clear radiant flash bars
    for (const fl of tet.clearFlash) {
      dynGfx.rect(ox, oy + fl.row * cell, wellW, cell)
        .fill({ color: 0xfef08a, alpha: clamp(fl.life / 0.28, 0, 1) * 0.72 });
    }

    // Ghost Landing Silhouette + Active Falling Piece
    if (tet.cur && !tet.gameOver) {
      const spec = PIECES[tet.cur.type];
      let gy = tet.cur.y;
      while (!collides(tet.cur.mat, tet.cur.x, gy + 1)) gy++;

      for (let r = 0; r < tet.cur.mat.length; r++) {
        for (let c = 0; c < tet.cur.mat[r].length; c++) {
          if (!tet.cur.mat[r][c]) continue;
          const by = gy + r;
          if (by >= 0) {
            dynGfx.roundRect(ox + (tet.cur.x + c) * cell + 2, oy + by * cell + 2, cell - 4, cell - 4, 4)
              .stroke({ color: spec.col, width: 1.6, alpha: 0.42 });
          }
        }
      }

      for (let r = 0; r < tet.cur.mat.length; r++) {
        for (let c = 0; c < tet.cur.mat[r].length; c++) {
          if (!tet.cur.mat[r][c]) continue;
          const by = tet.cur.y + r;
          if (by >= 0) {
            drawCell(ox + (tet.cur.x + c) * cell, oy + by * cell, cell, spec.col, spec.hi, 1.0);
          }
        }
      }
    }

    // Line-Clear Spark Particles
    sparkPool.begin();
    for (const s of tet.sparks) {
      const a = clamp(1 - s.life / s.max, 0, 1);
      sparkPool.alloc(s.x, s.y, s.r * a, s.r * a, s.col, a * 0.92);
    }
    sparkPool.end();

    if (tet.gameOver) {
      banner.show({
        x: ox + wellW * 0.5,
        y: oy + wellH * 0.46,
        w: Math.min(250, wellW + 24),
        h: 82,
        title: 'WELL TOPPED OUT',
        sub: `SCORE ${tet.score} · ${tet.lines} LINES`,
        extra: 'Press SPACE to Start New Game',
        accent: 0x818cf8,
        titleTint: 0xc4b5fd,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'tetris',
    enter(w, h) { root.visible = true; init(w, h); },
    leave() { root.visible = false; keys.down = false; },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      backdrop.stepAndDraw(dt, w, h, 0.55);
      step(dt);
      render();
    },
    onKeyDown(ev) {
      const k = ev.key;
      if (tet.gameOver && ev.code === 'Space') { ev.preventDefault(); init(W, H); return true; }
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { ev.preventDefault(); tryMove(-1, 0); return true; }
      if (k === 'ArrowRight' || k === 'd' || k === 'D') { ev.preventDefault(); tryMove(1, 0); return true; }
      if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === 'x' || k === 'X') { ev.preventDefault(); tryRotate(); return true; }
      if (k === 'ArrowDown' || k === 's' || k === 'S') { ev.preventDefault(); keys.down = true; return true; }
      if (ev.code === 'Space') { ev.preventDefault(); hardDrop(); return true; }
      if (k === 'c' || k === 'C' || k === 'Shift') { ev.preventDefault(); doHold(); return true; }
      return false;
    },
    onKeyUp(ev) {
      const k = ev.key;
      if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = false;
    },
    onPointerDown() {
      if (tet.gameOver) init(W, H);
      else tryRotate();
      return true;
    },
    onPointerUp() {},
    onPointerMove() {},
    getScoreMeta: () => ({ score: tet.score, hi: tet.hi, gameOver: tet.gameOver }),
  };
}
