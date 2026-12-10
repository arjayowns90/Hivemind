// HiveMind v3.7 — Galaga Swarm (100% Native PixiJS v8 WebGL2)
// Benchmark: Galaga / Space Invaders DX
// Full-area deep-space starfield, sleek neon starfighter (`A`/`D` or mouse + `Space`/hold-to-fire) battling swooping
// pixel-art alien drone formations & armored Boss waves, destructible neon shields, twin-laser power-ups & explosion particles!

import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  clamp,
  createOverlayBanner,
  createPopupPool,
  createSpaceBackdrop,
  createSpritePool,
  readHi,
  saveHi,
} from './arcade_common.js';

const SHIP_GRID = [
  '.....w.....',
  '....wcw....',
  '....ccc....',
  '...ccbcc...',
  '..cwcwcwc..',
  '.cccbbbccc.',
  'r.ccbbbcc.r',
  'r.c..o..c.r',
];
const SHIP_PAL = { w: '#ffffff', c: '#38bdf8', b: '#1d4ed8', r: '#f43f5e', o: '#f5b942' };

const DRONE_A_GRID = [
  '..c.....c..',
  '...c...c...',
  '..ccccccc..',
  '.ccwcccwcc.',
  'ccccccccccc',
  'c.ccccccc.c',
  'c.c.....c.c',
  '...cc.cc...',
];
const DRONE_B_GRID = [
  '....ppp....',
  '..ppppppp..',
  '.ppwpppwpp.',
  'ppppppppppp',
  '..pp...pp..',
  '.p..ppp..p.',
  'p.........p',
];
const BOSS_GRID = [
  '....gggg....',
  '..gggggggg..',
  '.ggryggyrgg.',
  'gggggggggggg',
  'gg.ggyygg.gg',
  '.g..gggg..g.',
  '...g....g...',
];

export function createInvadersGame({ parent, textures, bakePixelTexture, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const backdrop = createSpaceBackdrop(root, textures, {
    bgColor: 0x050714,
    bgAlpha: 0.82,
    starCount: 135,
    nebulaTints: [0x3b82f6, 0xec4899, 0x10b981],
  });

  const dynGfx = new Graphics();
  const spriteLayer = new Container();
  const textLayer = new Container();
  root.addChild(dynGfx, spriteLayer, textLayer);

  const shipTex = bakePixelTexture('galaga-ship', SHIP_GRID, SHIP_PAL, 3.0);
  const droneATex = bakePixelTexture('galaga-drone-a', DRONE_A_GRID, { c: '#38bdf8', w: '#fffbeb' }, 2.6);
  const droneBTex = bakePixelTexture('galaga-drone-b', DRONE_B_GRID, { p: '#c084fc', w: '#fde047' }, 2.7);
  const bossTex = bakePixelTexture('galaga-boss', BOSS_GRID, { g: '#f5b942', r: '#f43f5e', y: '#fef08a' }, 3.4);

  const shipSprite = new Sprite(shipTex);
  shipSprite.anchor.set(0.5);
  spriteLayer.addChild(shipSprite);

  const enemyPool = createSpritePool(spriteLayer, droneATex, 48);
  const sparkPool = createSpritePool(spriteLayer, textures.softDot, 140);
  const popups = createPopupPool(textLayer, 14);
  const banner = createOverlayBanner(textLayer);

  const hudTxt = new Text({
    text: 'WAVE 1 · TWIN LASER',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11.5, fontWeight: '700', fill: '#7dd3fc' },
  });
  hudTxt.anchor.set(1, 0);
  hudTxt.position.set(600, 13);
  textLayer.addChild(hudTxt);

  let W = 0;
  let H = 0;
  const keys = { left: false, right: false, fire: false };
  const ptr = { x: 0, inside: false, down: false };

  const inv = {
    score: 0,
    hi: readHi('invaders'),
    lives: 3,
    wave: 1,
    gameOver: false,
    shipX: 360,
    fireCd: 0,
    twinTimer: 0,
    invuln: 0,
    formX: 0,
    formDir: 1,
    diveCd: 3.1,
    enemies: [],
    bullets: [],
    ebullets: [],
    shields: [],
    powerups: [],
    sparks: [],
    simT: 0,
  };

  function shipY() {
    return H - 40;
  }

  function buildShields() {
    inv.shields.length = 0;
    const count = W > 680 ? 4 : 3;
    const sy = shipY() - 56;
    for (let i = 0; i < count; i++) {
      const cx = (W / (count + 1)) * (i + 1);
      // Each bunker is 6 destructible neon blocks
      for (let b = 0; b < 6; b++) {
        const bx = cx - 27 + (b % 3) * 18;
        const by = sy + Math.floor(b / 3) * 11;
        inv.shields.push({ x: bx, y: by, w: 16, h: 9, hp: 3 });
      }
    }
  }

  function spawnWave(waveNum) {
    inv.enemies.length = 0;
    inv.ebullets.length = 0;
    inv.formX = 0;
    inv.formDir = 1;
    // Gentle Wave 1-2 ramp (3.1s -> 2.55s -> 2.0s), tightening to classic Galaga pace by Wave 4+
    inv.diveCd = Math.max(0.85, 3.1 - (waveNum - 1) * 0.52);

    const cols = clamp(Math.floor((W - 140) / 52), 6, 10);
    const spacingX = Math.min(54, (W - 120) / cols);
    const startX = W * 0.5 - ((cols - 1) * spacingX) * 0.5;
    const rows = 4;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const isBoss = r === 0 && (c === 1 || c === cols - 2 || c === Math.floor(cols * 0.5));
        const kind = isBoss ? 'boss' : (r <= 1 ? 'b' : 'a');
        inv.enemies.push({
          kind,
          homeX: startX + c * spacingX,
          homeY: 94 + r * 42,
          x: startX + c * spacingX,
          y: 94 + r * 42 - 90,
          hp: isBoss ? 3 : 1,
          pts: isBoss ? 250 : (kind === 'b' ? 100 : 60),
          state: 'enter', // 'enter' | 'form' | 'dive'
          diveT: 0,
          diveStartX: 0,
          diveStartY: 0,
          diveTargetX: 0,
          flash: 0,
          phase: (r * 7 + c * 3) * 0.4,
        });
      }
    }
  }

  function init(w, h) {
    W = w || W || 780;
    H = h || H || 720;
    inv.score = 0;
    inv.lives = 3;
    inv.wave = 1;
    inv.gameOver = false;
    inv.shipX = W * 0.5;
    inv.fireCd = 0;
    inv.twinTimer = 0;
    inv.invuln = 0;
    inv.bullets.length = 0;
    inv.ebullets.length = 0;
    inv.powerups.length = 0;
    inv.sparks.length = 0;
    popups.clear();
    banner.hide();
    buildShields();
    spawnWave(1);
    onHudDirty?.();
  }

  function explode(x, y, col, count = 16) {
    for (let i = 0; i < count && inv.sparks.length < 130; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 210;
      inv.sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, r: 0.16 + Math.random() * 0.20, life: 0, max: 0.44 + Math.random() * 0.22 });
    }
  }

  function hitPlayer() {
    if (inv.invuln > 0 || inv.gameOver) return;
    inv.lives -= 1;
    inv.invuln = 1.8;
    explode(inv.shipX, shipY(), 0x38bdf8, 24);
    if (inv.lives <= 0) {
      inv.gameOver = true;
    }
    onHudDirty?.();
  }

  function step(dt) {
    inv.simT += dt;
    inv.fireCd = Math.max(0, inv.fireCd - dt);
    inv.twinTimer = Math.max(0, inv.twinTimer - dt);
    inv.invuln = Math.max(0, inv.invuln - dt);

    for (let i = inv.sparks.length - 1; i >= 0; i--) {
      const s = inv.sparks[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.pow(0.18, dt);
      s.vy *= Math.pow(0.18, dt);
      if (s.life >= s.max) inv.sparks.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (inv.gameOver) return;

    const sy = shipY();
    const moveSpd = 430 * dt;
    if (keys.left) inv.shipX -= moveSpd;
    if (keys.right) inv.shipX += moveSpd;
    if (ptr.inside && !keys.left && !keys.right) {
      inv.shipX += (ptr.x - inv.shipX) * Math.min(1, dt * 18);
    }
    inv.shipX = clamp(inv.shipX, 26, W - 26);

    // Firing (Space or Pointer Hold)
    if ((keys.fire || ptr.down) && inv.fireCd <= 0) {
      inv.fireCd = inv.twinTimer > 0 ? 0.14 : 0.19;
      if (inv.twinTimer > 0) {
        inv.bullets.push({ x: inv.shipX - 10, y: sy - 14, vy: -760 });
        inv.bullets.push({ x: inv.shipX + 10, y: sy - 14, vy: -760 });
      } else {
        inv.bullets.push({ x: inv.shipX, y: sy - 16, vy: -760 });
      }
    }

    // Sway alien formation left/right (gentler 26px/s on Wave 1, ramping smoothly to intense classic pace by Wave 4+)
    const swayLimit = Math.max(24, W * 0.12);
    const swaySpd = Math.min(68, 26 + (inv.wave - 1) * 10);
    inv.formX += inv.formDir * swaySpd * dt;
    if (inv.formX > swayLimit) { inv.formX = swayLimit; inv.formDir = -1; }
    if (inv.formX < -swayLimit) { inv.formX = -swayLimit; inv.formDir = 1; }

    // Trigger Galaga swooping dive-bombers (Wave 1-2 ~30% gentler cadence, ramping cleanly by Wave 4+)
    inv.diveCd -= dt;
    if (inv.diveCd <= 0 && inv.enemies.length > 0) {
      inv.diveCd = Math.max(0.85, 3.1 - (inv.wave - 1) * 0.52);
      const candidates = inv.enemies.filter((e) => e.state === 'form');
      if (candidates.length > 0) {
        const diver = candidates[Math.floor(Math.random() * candidates.length)];
        diver.state = 'dive';
        diver.diveT = 0;
        diver.diveStartX = diver.x;
        diver.diveStartY = diver.y;
        diver.diveTargetX = inv.shipX + (Math.random() - 0.5) * 90;
      }
    }

    // Wave-scaled pacing parameters
    const formFireChance = inv.wave <= 1 ? 0.042 : (inv.wave === 2 ? 0.062 : Math.min(0.16, 0.082 + (inv.wave - 3) * 0.016));
    const maxEBullets = inv.wave <= 1 ? 3 : (inv.wave === 2 ? 4 : 6);
    const formBoltVy = Math.min(340, 175 + (inv.wave - 1) * 32);
    const diveRate = Math.min(0.68, 0.42 + (inv.wave - 1) * 0.085);
    const diveBoltSpd = Math.min(320, 185 + (inv.wave - 1) * 32);

    // Update enemies
    for (const e of inv.enemies) {
      e.flash = Math.max(0, e.flash - dt * 6);
      const tx = e.homeX + inv.formX;
      const ty = e.homeY + Math.sin(inv.simT * 2.5 + e.phase) * 4;
      if (e.state === 'enter') {
        e.x += (tx - e.x) * Math.min(1, dt * 6);
        e.y += (ty - e.y) * Math.min(1, dt * 6);
        if (Math.abs(e.y - ty) < 2) e.state = 'form';
      } else if (e.state === 'form') {
        e.x = tx;
        e.y = ty;
        if (Math.random() < formFireChance * dt && inv.ebullets.length < maxEBullets) {
          inv.ebullets.push({ x: e.x, y: e.y + 14, vx: (Math.random() - 0.5) * 24, vy: formBoltVy });
        }
      } else {
        // Swooping sine-loop Galaga dive!
        e.diveT += dt * diveRate;
        const u = e.diveT;
        e.x = e.diveStartX + (e.diveTargetX - e.diveStartX) * Math.min(1, u * 1.15) + Math.sin(u * Math.PI * 2.4) * 74;
        e.y = e.diveStartY + u * (H - e.diveStartY + 46);
        if (Math.abs(u - 0.42) < dt * 0.65 && inv.ebullets.length < maxEBullets + 1) {
          const ang = Math.atan2(sy - e.y, inv.shipX - e.x);
          inv.ebullets.push({ x: e.x, y: e.y + 10, vx: Math.cos(ang) * diveBoltSpd, vy: Math.sin(ang) * diveBoltSpd });
        }
        if (Math.hypot(e.x - inv.shipX, e.y - sy) < 22) {
          hitPlayer();
          e.state = 'enter';
          e.y = -32;
        } else if (e.y > H + 30) {
          e.state = 'enter';
          e.y = -32;
        }
      }
    }

    // Player bullets vs Shields & Enemies
    for (let i = inv.bullets.length - 1; i >= 0; i--) {
      const b = inv.bullets[i];
      b.y += b.vy * dt;
      if (b.y < 16) { inv.bullets.splice(i, 1); continue; }
      let hit = false;
      for (let j = inv.enemies.length - 1; j >= 0; j--) {
        const e = inv.enemies[j];
        const hr = e.kind === 'boss' ? 20 : 15;
        if (Math.abs(b.x - e.x) < hr && Math.abs(b.y - e.y) < hr) {
          e.hp -= 1;
          e.flash = 1;
          hit = true;
          if (e.hp <= 0) {
            const diveBonus = e.state === 'dive' ? 2 : 1;
            const gained = e.pts * diveBonus;
            inv.score += gained;
            if (inv.score > inv.hi) { inv.hi = inv.score; saveHi('invaders', inv.hi); }
            popups.spawn(e.x, e.y - 10, diveBonus > 1 ? `SWOOP +${gained}` : `+${gained}`, e.kind === 'boss' ? 0xfde047 : 0x7dd3fc);
            explode(e.x, e.y, e.kind === 'boss' ? 0xf5b942 : (e.kind === 'b' ? 0xc084fc : 0x38bdf8), e.kind === 'boss' ? 24 : 12);
            if ((e.kind === 'boss' || Math.random() < 0.10) && inv.powerups.length < 2) {
              inv.powerups.push({ x: e.x, y: e.y, vy: 145 });
            }
            inv.enemies.splice(j, 1);
            onHudDirty?.();
          } else {
            explode(b.x, b.y, 0xfef08a, 5);
          }
          break;
        }
      }
      if (hit) inv.bullets.splice(i, 1);
    }

    // Enemy bullets vs Shields & Player
    for (let i = inv.ebullets.length - 1; i >= 0; i--) {
      const eb = inv.ebullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;
      if (eb.y > H + 12 || eb.x < -12 || eb.x > W + 12) { inv.ebullets.splice(i, 1); continue; }
      let hit = false;
      for (let s = inv.shields.length - 1; s >= 0; s--) {
        const sh = inv.shields[s];
        if (eb.x >= sh.x && eb.x <= sh.x + sh.w && eb.y >= sh.y && eb.y <= sh.y + sh.h) {
          sh.hp -= 1;
          explode(eb.x, eb.y, 0x4ade80, 5);
          if (sh.hp <= 0) inv.shields.splice(s, 1);
          hit = true;
          break;
        }
      }
      if (!hit && Math.abs(eb.x - inv.shipX) < 16 && Math.abs(eb.y - sy) < 14) {
        hitPlayer();
        hit = true;
      }
      if (hit) inv.ebullets.splice(i, 1);
    }

    // Twin-Laser Powerups
    for (let i = inv.powerups.length - 1; i >= 0; i--) {
      const p = inv.powerups[i];
      p.y += p.vy * dt;
      if (Math.abs(p.x - inv.shipX) < 24 && Math.abs(p.y - sy) < 20) {
        inv.twinTimer = 10;
        popups.spawn(inv.shipX, sy - 24, 'TWIN LASERS!', 0xfde047);
        inv.powerups.splice(i, 1);
        continue;
      }
      if (p.y > H + 20) inv.powerups.splice(i, 1);
    }

    if (inv.enemies.length === 0) {
      inv.wave += 1;
      inv.score += 400;
      if (inv.score > inv.hi) { inv.hi = inv.score; saveHi('invaders', inv.hi); }
      popups.spawn(W * 0.5, H * 0.4, `WAVE ${inv.wave} · +400!`, 0x4ade80, 1.3);
      spawnWave(inv.wave);
      onHudDirty?.();
    }
  }

  function render() {
    const hudStr = `WAVE ${inv.wave}${inv.twinTimer > 0 ? ' · TWIN LASERS' : ''}`;
    if (hudTxt.text !== hudStr) hudTxt.text = hudStr;
    hudTxt.position.set(W - 76, 13);

    dynGfx.clear();

    // Lives pips top-right
    for (let l = 0; l < 3; l++) {
      dynGfx.circle(W - 22 - l * 16, 20, 4.8)
        .fill({ color: l < inv.lives ? 0x38bdf8 : 0x334155, alpha: l < inv.lives ? 0.95 : 0.4 });
    }

    // Destructible Neon Shield Bunkers
    for (const sh of inv.shields) {
      const alpha = sh.hp === 3 ? 0.90 : (sh.hp === 2 ? 0.62 : 0.36);
      dynGfx.roundRect(sh.x, sh.y, sh.w, sh.h, 2)
        .fill({ color: 0x22c55e, alpha })
        .stroke({ color: 0x86efac, width: 1.0, alpha: 0.75 });
    }

    // Player Lasers
    for (const b of inv.bullets) {
      dynGfx.roundRect(b.x - 1.8, b.y - 8, 3.6, 14, 2).fill({ color: 0x7dd3fc, alpha: 0.98 });
    }
    // Enemy Plasma Bolts
    for (const eb of inv.ebullets) {
      dynGfx.circle(eb.x, eb.y, 4.2).fill({ color: 0xf43f5e, alpha: 0.95 });
    }
    // Powerups
    for (const p of inv.powerups) {
      dynGfx.circle(p.x, p.y, 9.5).fill({ color: 0xf5b942, alpha: 0.92 }).stroke({ color: 0xfffbeb, width: 1.6 });
    }

    // GPU Enemy Pixel Sprites
    enemyPool.begin();
    for (const e of inv.enemies) {
      const tex = e.kind === 'boss' ? bossTex : (e.kind === 'b' ? droneBTex : droneATex);
      const tint = e.flash > 0.15 ? 0xffffff : 0xffffff;
      const rot = e.state === 'dive' ? Math.sin(e.diveT * 5) * 0.35 : 0;
      const sc = e.flash > 0.15 ? 1.12 : 1.0;
      enemyPool.alloc(e.x, e.y, sc, sc, tint, 1, rot, tex);
    }
    enemyPool.end();

    // Explosion Sparks
    sparkPool.begin();
    for (const s of inv.sparks) {
      const a = clamp(1 - s.life / s.max, 0, 1);
      sparkPool.alloc(s.x, s.y, s.r * a, s.r * a, s.col, a * 0.92);
    }
    sparkPool.end();

    // Starfighter Sprite
    const sy = shipY();
    shipSprite.position.set(inv.shipX, sy);
    shipSprite.visible = !inv.gameOver && (inv.invuln <= 0 || Math.floor(inv.simT * 14) % 2 === 0);

    if (inv.gameOver) {
      banner.show({
        x: W * 0.5,
        y: H * 0.48,
        w: 256,
        h: 82,
        title: 'SWARM OVERRUN',
        sub: `WAVE ${inv.wave} · SCORE ${inv.score} · HI ${inv.hi}`,
        extra: 'Press SPACE or Click for Next Sortie',
        accent: 0x38bdf8,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'invaders',
    enter(w, h) { root.visible = true; init(w, h); },
    leave() { root.visible = false; keys.left = false; keys.right = false; keys.fire = false; ptr.down = false; },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      backdrop.stepAndDraw(dt, w, h, 1.35);
      step(dt);
      render();
    },
    onKeyDown(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; ev.preventDefault(); return true; }
      if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; ev.preventDefault(); return true; }
      if (ev.code === 'Space' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        ev.preventDefault();
        if (inv.gameOver) init(W, H);
        else keys.fire = true;
        return true;
      }
      return false;
    },
    onKeyUp(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
      if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
      if (ev.code === 'Space' || k === 'ArrowUp' || k === 'w' || k === 'W') keys.fire = false;
    },
    onPointerDown() {
      if (inv.gameOver) init(W, H);
      else ptr.down = true;
      return true;
    },
    onPointerUp() { ptr.down = false; },
    onPointerMove(x, _y, inside) { ptr.x = x; ptr.inside = inside; },
    getScoreMeta: () => ({ score: inv.score, hi: inv.hi, gameOver: inv.gameOver }),
  };
}
