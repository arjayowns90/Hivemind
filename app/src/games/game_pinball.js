// HiveMind v3.7 — Space Cadet Pinball (100% Native PixiJS v8 WebGL2)
// Benchmark: Windows 3D Pinball: Space Cadet
// Full-area deep-space starfield & nebula backdrop (NO small boxy cutout!), tall sleek neon-framed playfield (~90% height):
//   - S-P-A-C-E top rollover lanes (5 lanes -> multiplier up to 5x + +1000 WARP BONUS!)
//   - 4 Space-Saucer glowing hexagonal pop-bumpers with live tier upgrades (100 -> 250 -> 500!)
//   - Flush left-wall 3 drop-targets (+500 TARGET SWEEP + fresh Ball-Save!) — ZERO behind-target gaps!
//   - Flush angled neon slingshots funneling directly onto flippers — ZERO dead side pockets!
//   - Smooth semicircular top launch arch + right thruster plunger lane + one-way top gate!
//   - 8x sub-stepped swept-capsule flippers (A/D, ←/→, Z/Slash) + 6s Ball-Save shield!
//   - Generous >= 3.4x ball-radius gap clearance everywhere + anti-trap impulse failsafe!

import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  clamp,
  closestPointOnSeg,
  createOverlayBanner,
  createPopupPool,
  createSpaceBackdrop,
  createSpritePool,
  hexVerts,
  readHi,
  saveHi,
} from './arcade_common.js';

const LANE_LETTERS = ['S', 'P', 'A', 'C', 'E'];
const BUMPER_TIERS = [
  { pts: 100, col: 0x38bdf8 }, // Cyan Plasma
  { pts: 250, col: 0xf5b942 }, // Solar Gold
  { pts: 500, col: 0xf43f5e }, // Hypernova Ruby
];

export function createPinballGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const backdrop = createSpaceBackdrop(root, textures, {
    bgColor: 0x050814,
    bgAlpha: 0.82,
    starCount: 130,
    nebulaTints: [0x2563eb, 0x9333ea, 0xf5b942],
  });

  const staticGfx = new Graphics();
  const dynGfx = new Graphics();
  const fxLayer = new Container();
  const labelLayer = new Container();
  root.addChild(staticGfx, dynGfx, fxLayer, labelLayer);

  const trailPool = createSpritePool(fxLayer, textures.softDot, 24);
  const sparkPool = createSpritePool(fxLayer, textures.softDot, 64);
  const ballSprite = new Sprite(textures.ball);
  ballSprite.anchor.set(0.5);
  fxLayer.addChild(ballSprite);

  const popups = createPopupPool(labelLayer, 16);
  const banner = createOverlayBanner(labelLayer);

  // Cached static/HUD text labels (NEVER recreated per frame!)
  const hudMultTxt = new Text({
    text: '1x WARP',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11, fontWeight: '700', fill: '#7dd3fc' },
  });
  hudMultTxt.anchor.set(0, 0.5);
  const hudPromptTxt = new Text({
    text: 'Hold & Release SPACE to Launch',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11, fontWeight: '700', fill: '#fde68a' },
  });
  hudPromptTxt.anchor.set(0.5);
  const hudBannerTxt = new Text({
    text: '',
    style: {
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: 13.5,
      fontWeight: '800',
      fill: '#fef08a',
      dropShadow: { alpha: 0.85, blur: 4, distance: 1, color: '#000000' },
    },
  });
  hudBannerTxt.anchor.set(0.5);
  hudBannerTxt.visible = false;

  const saveTxt = new Text({
    text: 'SAVE',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 8.5, fontWeight: '800', fill: '#bbf7d0' },
  });
  saveTxt.anchor.set(0.5);

  const laneTexts = LANE_LETTERS.map((ch) => {
    const t = new Text({
      text: ch,
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11, fontWeight: '800', fill: '#e2e8f0' },
    });
    t.anchor.set(0.5);
    labelLayer.addChild(t);
    return t;
  });
  labelLayer.addChild(hudMultTxt, hudPromptTxt, hudBannerTxt, saveTxt);

  const keys = { left: false, right: false };
  let W = 0;
  let H = 0;
  let staticSig = '';

  const pb = {
    score: 0,
    hi: readHi('pinball'),
    ballsLeft: 3,
    mult: 1,
    gameOver: false,
    inLane: true,
    ballSaveTimer: 0,
    plungerCharge: 0,
    plungerCharging: false,
    ball: { x: 0, y: 0, vx: 0, vy: 0, r: 7.5 },
    trail: [],
    sparks: [],
    rings: [],
    lFlipAngle: 0.42,
    rFlipAngle: 0.42,
    lFlipVel: 0,
    rFlipVel: 0,
    bumpers: [],
    dropTargets: [],
    lanesLit: [false, false, false, false, false],
    slingsFlash: [0, 0],
    bannerText: '',
    bannerTimer: 0,
    layout: null,
    // Playtest & anti-trap telemetry
    stuckSec: 0,
    stuckFrames: 0,
    maxStuckFrames: 0,
    bumperHits: 0,
    laneHits: 0,
    targetHits: 0,
    flipperHits: 0,
    antiTrapKicks: 0,
    simTime: 0,
  };

  function buildLayout(w, h) {
    // Tall, generous Space Cadet playfield clearing top-left HUD pill cleanly while freeing bottom edge!
    const th = clamp(h - 86, 460, 770);
    const tw = clamp(Math.min(w - 44, th * 0.66), 320, 488);
    const tx = Math.round((w - tw) * 0.5);
    const ty = Math.round(Math.max(68, (h - 20 - th) * 0.5 + 22));
    const laneW = Math.round(clamp(tw * 0.088, 32, 42));
    const playLeft = tx + 10;
    const playRight = tx + tw - laneW;
    const playW = playRight - playLeft;
    const playCx = (playLeft + playRight) * 0.5;

    // True semicircular top launch arch so plunger shots glide smoothly across top into S-P-A-C-E lanes!
    const archR = tw * 0.5 - 10;
    const archCx = tx + tw * 0.5;
    const archCy = ty + archR + 10;
    const wallSplitY = archCy + 14; // cleanly below semicircle equator!

    const flipY = ty + th - 66;
    const flipLen = Math.round(playW * 0.285);
    const flipGap = Math.round(playW * 0.082);
    const lPivot = { x: playCx - flipGap - flipLen * 0.88, y: flipY };
    const rPivot = { x: playCx + flipGap + flipLen * 0.88, y: flipY };

    // 5 Top S-P-A-C-E Rollover Lanes (spaced >= 38px > 5x ball.r!)
    const rollY = Math.max(archCy - archR * 0.28, ty + th * 0.165);
    const rollSpacing = Math.min(playW * 0.175, (playW - 44) / 5);
    const lanes = LANE_LETTERS.map((label, idx) => ({
      x: playCx + (idx - 2) * rollSpacing,
      y: rollY,
      label,
    }));
    const laneDividers = [-1.5, -0.5, 0.5, 1.5].map((off) => ({
      x: playCx + off * rollSpacing,
      y1: rollY - 12,
      y2: rollY + 12,
    }));

    // 4 Glowing Space-Saucer Hex Pop-Bumpers with >= 46px clear channels (> 6x ball.r!)
    const bR = Math.round(clamp(playW * 0.068, 20, 28));
    const bumpers = [
      { x: playCx,                y: ty + th * 0.30, r: bR,               tier: 0, hits: 0, flash: 0 },
      { x: playCx - playW * 0.24, y: ty + th * 0.42, r: bR - 1,           tier: 0, hits: 0, flash: 0 },
      { x: playCx + playW * 0.24, y: ty + th * 0.42, r: bR - 1,           tier: 0, hits: 0, flash: 0 },
      { x: playCx,                y: ty + th * 0.53, r: Math.max(17, bR - 3), tier: 1, hits: 0, flash: 0 },
    ];

    // 3 Glowing Side Drop-Targets mounted FLUSH on playLeft wall -> ZERO gap behind targets!
    const dropTargets = [0, 1, 2].map((idx) => ({
      x: playLeft + 3,
      y: ty + th * (0.37 + idx * 0.072),
      h: Math.round(th * 0.048),
      down: false,
      flash: 0,
    }));

    // Flush-mounted angled neon slingshot bumpers + continuous sloped flipper inlanes (ZERO dead side pockets!)
    const slingTopY = flipY - 118;
    const slingOutY = flipY - 40;
    const slingL = [
      { x: playLeft + 2,       y: slingTopY },
      { x: playLeft + 2,       y: slingOutY },
      { x: lPivot.x - 4,       y: flipY - 14 },
    ];
    const slingR = [
      { x: playRight - 2,      y: slingTopY },
      { x: playRight - 2,      y: slingOutY },
      { x: rPivot.x + 4,       y: flipY - 14 },
    ];

    return {
      tx, ty, tw, th, laneW, playLeft, playRight, playW, playCx,
      archR, archCx, archCy, wallSplitY,
      flipY, flipLen, lPivot, rPivot,
      lanes, laneDividers, bumpers, dropTargets, slingL, slingR,
      plungerX: tx + tw - laneW * 0.5 - 3,
      plungerRestY: ty + th - 48,
      ballSavePos: { x: playCx, y: flipY + 28 },
      _w: w,
      _h: h,
    };
  }

  function resetBall(L, keepSave = false) {
    pb.inLane = true;
    pb.plungerCharge = 0;
    pb.plungerCharging = false;
    pb.ballSaveTimer = keepSave ? 5.0 : 6.0;
    pb.ball.x = L.plungerX;
    pb.ball.y = L.plungerRestY - 12;
    pb.ball.vx = 0;
    pb.ball.vy = 0;
    pb.trail.length = 0;
    pb.stuckSec = 0;
    pb.stuckFrames = 0;
  }

  function showBanner(text, dur = 1.4) {
    pb.bannerText = text;
    pb.bannerTimer = dur;
  }

  function spawnSparks(x, y, col, count = 10) {
    for (let i = 0; i < count && pb.sparks.length < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 190;
      pb.sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, life: 0, max: 0.35 + Math.random() * 0.25, r: 0.14 + Math.random() * 0.16 });
    }
  }

  function addScore(pts, x, y, label = null, tint = 0xfde047) {
    const gained = Math.round(pts * pb.mult);
    pb.score += gained;
    if (pb.score > pb.hi) {
      pb.hi = pb.score;
      saveHi('pinball', pb.hi);
    }
    popups.spawn(x, y, label || `+${gained}`, tint);
    onHudDirty?.();
  }

  function init(w, h) {
    W = w || W || 700;
    H = h || H || 720;
    pb.score = 0;
    pb.ballsLeft = 3;
    pb.mult = 1;
    pb.gameOver = false;
    pb.lanesLit = [false, false, false, false, false];
    pb.rings.length = 0;
    pb.sparks.length = 0;
    pb.bannerText = '';
    pb.bannerTimer = 0;
    pb.bumperHits = 0;
    pb.laneHits = 0;
    pb.targetHits = 0;
    pb.flipperHits = 0;
    pb.antiTrapKicks = 0;
    pb.stuckSec = 0;
    pb.stuckFrames = 0;
    pb.maxStuckFrames = 0;
    keys.left = false;
    keys.right = false;
    popups.clear();
    banner.hide();
    pb.layout = buildLayout(W, H);
    pb.bumpers = pb.layout.bumpers.map((b) => ({ ...b }));
    pb.dropTargets = pb.layout.dropTargets.map((t) => ({ ...t }));
    resetBall(pb.layout);
    staticSig = '';
    onHudDirty?.();
  }

  function firePlunger(power = null) {
    if (pb.gameOver) {
      init(W, H);
      return;
    }
    if (!pb.inLane || !pb.layout) return;
    const p = power !== null ? power : Math.max(0.68, pb.plungerCharge);
    // Clean strong vertical thruster launch straight into the smooth semicircular launch arch!
    pb.ball.y = Math.min(pb.ball.y, pb.layout.plungerRestY - 14);
    pb.ball.vy = -(1080 + p * 380);
    pb.ball.vx = -(14 + Math.random() * 18);
    pb.ballSaveTimer = 6.0;
    pb.plungerCharge = 0;
    pb.plungerCharging = false;
    spawnSparks(pb.layout.plungerX, pb.layout.plungerRestY, 0x38bdf8, 12);
  }

  function rebuildStaticGfx(L) {
    staticGfx.clear();

    // Sleek open-space neon frame outline ONLY (no solid dark boxy panel hiding the deep-space starfield!)
    staticGfx.roundRect(L.tx, L.ty, L.tw, L.th, 18)
      .stroke({ color: 0x38bdf8, width: 1.5, alpha: 0.22 });

    // Glowing semicircular upper launch arch + sleek neon side rails (explicit moveTo prevents stray Pixi v8 line!)
    staticGfx.moveTo(L.archCx - L.archR, L.archCy)
      .arc(L.archCx, L.archCy, L.archR, Math.PI, 0)
      .stroke({ color: 0x38bdf8, width: 2.8, alpha: 0.88 });
    staticGfx.moveTo(L.archCx - (L.archR + 3), L.archCy)
      .arc(L.archCx, L.archCy, L.archR + 3, Math.PI, 0)
      .stroke({ color: 0x7dd3fc, width: 1.0, alpha: 0.32 });

    // Left outer rail + Right outer plunger wall
    staticGfx.moveTo(L.playLeft, L.archCy).lineTo(L.playLeft, L.ty + L.th - 16)
      .stroke({ color: 0x38bdf8, width: 2.6, alpha: 0.85 });
    staticGfx.moveTo(L.tx + L.tw - 10, L.archCy).lineTo(L.tx + L.tw - 10, L.ty + L.th - 16)
      .stroke({ color: 0x38bdf8, width: 2.6, alpha: 0.85 });

    // Plunger inner divider rail (starts cleanly below semicircle arch equator!)
    staticGfx.moveTo(L.playRight, L.wallSplitY).lineTo(L.playRight, L.ty + L.th - 16)
      .stroke({ color: 0x94a3b8, width: 2.4, alpha: 0.72 });

    // Bottom angled inlane funnels feeding straight onto flipper pivots
    staticGfx.moveTo(L.playLeft, L.slingL[1].y).lineTo(L.lPivot.x, L.lPivot.y)
      .stroke({ color: 0x38bdf8, width: 2.5, alpha: 0.75 });
    staticGfx.moveTo(L.playRight, L.slingR[1].y).lineTo(L.rPivot.x, L.rPivot.y)
      .stroke({ color: 0xc084fc, width: 2.5, alpha: 0.75 });

    // Subtle cosmic hex orbital grid rings behind saucer bumpers
    staticGfx.circle(L.playCx, L.ty + L.th * 0.41, L.playW * 0.38)
      .stroke({ color: 0x38bdf8, width: 1.0, alpha: 0.12 });
    staticGfx.circle(L.playCx, L.ty + L.th * 0.41, L.playW * 0.20)
      .stroke({ color: 0xf5b942, width: 1.0, alpha: 0.10 });

    // Physical glowing divider fins between S-P-A-C-E lanes
    for (const d of L.laneDividers) {
      staticGfx.moveTo(d.x, d.y1).lineTo(d.x, d.y2)
        .stroke({ color: 0x7dd3fc, width: 2.2, alpha: 0.65 });
    }

    // Position static S-P-A-C-E letters + HUD text
    for (let i = 0; i < L.lanes.length; i++) {
      laneTexts[i].position.set(L.lanes[i].x, L.lanes[i].y);
    }
    hudMultTxt.position.set(L.playLeft + 14, L.ty + 24);
    hudPromptTxt.position.set(L.playCx, L.flipY - 62);
    hudBannerTxt.position.set(L.playCx, L.ty + L.th * 0.25);
    saveTxt.position.set(L.ballSavePos.x, L.ballSavePos.y);
  }

  function step(dt) {
    pb.simTime += dt;
    if (!pb.layout || Math.abs(pb.layout._w - W) > 4 || Math.abs(pb.layout._h - H) > 4) {
      pb.layout = buildLayout(W, H);
      pb.bumpers = pb.layout.bumpers.map((b) => ({ ...b }));
      pb.dropTargets = pb.layout.dropTargets.map((t) => ({ ...t }));
      if (pb.inLane) resetBall(pb.layout);
      staticSig = '';
    }
    const L = pb.layout;

    if (!pb.gameOver) {
      if (pb.inLane && pb.plungerCharging) {
        pb.plungerCharge = Math.min(1, pb.plungerCharge + dt * 1.45);
      }
      if (!pb.inLane && pb.ballSaveTimer > 0) {
        pb.ballSaveTimer = Math.max(0, pb.ballSaveTimer - dt);
      }
    }

    // Crisp flipper kinematics
    const targetL = keys.left ? -0.56 : 0.42;
    const targetR = keys.right ? -0.56 : 0.42;
    const prevL = pb.lFlipAngle;
    const prevR = pb.rFlipAngle;
    pb.lFlipAngle += (targetL - pb.lFlipAngle) * Math.min(1, dt * (keys.left ? 40 : 22));
    pb.rFlipAngle += (targetR - pb.rFlipAngle) * Math.min(1, dt * (keys.right ? 40 : 22));
    pb.lFlipVel = (pb.lFlipAngle - prevL) / Math.max(0.001, dt);
    pb.rFlipVel = (pb.rFlipAngle - prevR) / Math.max(0.001, dt);

    // Decay FX
    for (const b of pb.bumpers) b.flash = Math.max(0, b.flash - dt * 3.8);
    for (const t of pb.dropTargets) t.flash = Math.max(0, t.flash - dt * 4.2);
    pb.slingsFlash[0] = Math.max(0, pb.slingsFlash[0] - dt * 4.6);
    pb.slingsFlash[1] = Math.max(0, pb.slingsFlash[1] - dt * 4.6);
    pb.bannerTimer = Math.max(0, pb.bannerTimer - dt);
    for (let i = pb.rings.length - 1; i >= 0; i--) {
      pb.rings[i].life += dt;
      if (pb.rings[i].life >= pb.rings[i].max) pb.rings.splice(i, 1);
    }
    for (let i = pb.sparks.length - 1; i >= 0; i--) {
      const sp = pb.sparks[i];
      sp.life += dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= Math.pow(0.2, dt);
      sp.vy *= Math.pow(0.2, dt);
      if (sp.life >= sp.max) pb.sparks.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (pb.gameOver) return;

    const ball = pb.ball;
    const SUBSTEPS = 8;
    const subDt = dt / SUBSTEPS;

    const bounceSegment = (ax, ay, bx, by, rest = 0.72, extraKick = 0, pad = 3.0, onHit = null) => {
      const cp = closestPointOnSeg(ball.x, ball.y, ax, ay, bx, by);
      const dx = ball.x - cp.x;
      const dy = ball.y - cp.y;
      const dist = Math.hypot(dx, dy);
      const minD = ball.r + pad;
      if (dist < minD && dist > 1e-4) {
        const nx = dx / dist;
        const ny = dy / dist;
        ball.x = cp.x + nx * minD;
        ball.y = cp.y + ny * minD;
        const vn = ball.vx * nx + ball.vy * ny;
        if (vn < 0) {
          ball.vx -= (1 + rest) * vn * nx;
          ball.vy -= (1 + rest) * vn * ny;
          if (extraKick > 0) {
            ball.vx += nx * extraKick;
            ball.vy += ny * extraKick;
          }
          onHit?.(cp.x, cp.y);
        }
      }
    };

    for (let s = 0; s < SUBSTEPS; s++) {
      // Resting in plunger lane awaiting launch
      if (pb.inLane && Math.abs(ball.vy) < 4 && ball.y >= L.plungerRestY - 14) {
        ball.x = L.plungerX;
        ball.y = L.plungerRestY - 12 + pb.plungerCharge * 18;
        ball.vx = 0;
        ball.vy = 0;
        break;
      }

      const subFrac = (s + 1) / SUBSTEPS;
      const curLAng = prevL + (pb.lFlipAngle - prevL) * subFrac;
      const curRAng = prevR + (pb.rFlipAngle - prevR) * subFrac;
      const lTip = { x: L.lPivot.x + Math.cos(curLAng) * L.flipLen, y: L.lPivot.y + Math.sin(curLAng) * L.flipLen };
      const rTip = { x: L.rPivot.x - Math.cos(curRAng) * L.flipLen, y: L.rPivot.y + Math.sin(curRAng) * L.flipLen };

      ball.vy += 760 * subDt;
      ball.vx *= Math.pow(0.9975, subDt * 60);
      ball.vy *= Math.pow(0.9985, subDt * 60);
      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp > 1340) {
        ball.vx = (ball.vx / sp) * 1340;
        ball.vy = (ball.vy / sp) * 1340;
      }

      // Smooth semicircular top launch arch (glides launched ball cleanly across top into S-P-A-C-E lanes!)
      if (ball.y < L.archCy) {
        const maxR = L.archR - ball.r;
        const adx = ball.x - L.archCx;
        const ady = ball.y - L.archCy;
        const ad = Math.hypot(adx, ady);
        if (ad > maxR && ad > 1e-4) {
          const nx = -adx / ad;
          const ny = -ady / ad;
          ball.x = L.archCx - nx * maxR;
          ball.y = L.archCy - ny * maxR;
          const vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            // Low normal bounce + high tangential glide along arch like real steel pinball guide rail!
            const rest = pb.inLane ? 0.22 : 0.65;
            ball.vx -= (1 + rest) * vn * nx;
            ball.vy -= (1 + rest) * vn * ny;
            if (pb.inLane && ball.x > L.archCx) {
              // Keep smooth counterclockwise orbital glide into main playfield!
              ball.vx = Math.min(ball.vx, -240);
            }
          }
        }
      }

      // One-way exit gate from shooter lane into main playfield
      if (pb.inLane && ball.x < L.playRight - ball.r - 4) {
        pb.inLane = false;
      }

      // Outer walls (below arch equator)
      const outerRight = L.tx + L.tw - 10;
      if (ball.y >= L.archCy - 4) {
        if (ball.x < L.playLeft + ball.r) {
          ball.x = L.playLeft + ball.r;
          if (ball.vx < 0) ball.vx *= -0.76;
        }
        if (ball.x > outerRight - ball.r) {
          ball.x = outerRight - ball.r;
          if (ball.vx > 0) ball.vx *= -0.76;
        }
      }

      // Plunger inner wall + closed one-way top gate once ball is in playfield!
      const divTop = pb.inLane ? L.wallSplitY : (L.archCy - L.archR * 0.55);
      if (ball.y > divTop) {
        if (pb.inLane) {
          if (ball.x < L.playRight + ball.r + 2) {
            ball.x = L.playRight + ball.r + 2;
            if (ball.vx < 0) ball.vx *= -0.4;
          }
          if (ball.y > L.plungerRestY - 10 && ball.vy >= 0) {
            ball.y = L.plungerRestY - 10;
            ball.vx = 0;
            ball.vy = 0;
          }
        } else if (ball.x > L.playRight - ball.r) {
          ball.x = L.playRight - ball.r;
          if (ball.vx > 0) ball.vx *= -0.76;
        }
      }

      // Physical lane divider fins
      for (const div of L.laneDividers) {
        bounceSegment(div.x, div.y1, div.x, div.y2, 0.52, 0, 2.0);
      }

      // Angled sloped inlanes feeding cleanly onto left & right flippers
      bounceSegment(L.playLeft, L.slingL[1].y, L.lPivot.x, L.lPivot.y, 0.48, 0, 3.2);
      bounceSegment(L.playRight, L.slingR[1].y, L.rPivot.x, L.rPivot.y, 0.48, 0, 3.2);

      // Flush-mounted angled neon slingshot faces (ZERO gap behind slingshots!)
      bounceSegment(L.slingL[0].x, L.slingL[0].y, L.slingL[2].x, L.slingL[2].y, 0.94, 270, 3.2, (hx, hy) => {
        pb.slingsFlash[0] = 1;
        pb.rings.push({ x: hx, y: hy, r: 8, maxR: 44, col: 0x38bdf8, life: 0, max: 0.34 });
        spawnSparks(hx, hy, 0x38bdf8, 8);
        addScore(50, hx + 16, hy - 8, '+50', 0x7dd3fc);
      });
      bounceSegment(L.slingR[0].x, L.slingR[0].y, L.slingR[2].x, L.slingR[2].y, 0.94, 270, 3.2, (hx, hy) => {
        pb.slingsFlash[1] = 1;
        pb.rings.push({ x: hx, y: hy, r: 8, maxR: 44, col: 0xc084fc, life: 0, max: 0.34 });
        spawnSparks(hx, hy, 0xc084fc, 8);
        addScore(50, hx - 16, hy - 8, '+50', 0xd8b4fe);
      });

      // 3 Flush Left-Wall Drop-Targets (+125 each, +500 TARGET SWEEP + fresh Ball-Save!)
      for (const t of pb.dropTargets) {
        if (t.down) continue;
        bounceSegment(t.x, t.y - t.h * 0.5, t.x, t.y + t.h * 0.5, 0.88, 190, 4.0, () => {
          t.down = true;
          t.flash = 1;
          pb.targetHits += 1;
          pb.rings.push({ x: t.x + 6, y: t.y, r: 6, maxR: 38, col: 0xfb923c, life: 0, max: 0.35 });
          spawnSparks(t.x + 8, t.y, 0xfb923c, 10);
          addScore(125, t.x + 34, t.y, '+125', 0xfdba74);
          if (pb.dropTargets.every((x) => x.down)) {
            addScore(500, L.playCx, L.ty + L.th * 0.35, 'SWEEP +500!', 0xfde047);
            showBanner('TARGET SWEEP +500 · BALL SAVE!', 1.5);
            pb.ballSaveTimer = Math.max(pb.ballSaveTimer, 6.0);
            for (const x of pb.dropTargets) { x.down = false; x.flash = 1; }
          }
        });
      }

      // 4 Glowing Space-Saucer Pop-Bumpers with Tier Upgrades (100 -> 250 -> 500!)
      for (const b of pb.bumpers) {
        const dx = ball.x - b.x;
        const dy = ball.y - b.y;
        const dist = Math.hypot(dx, dy);
        const minD = ball.r + b.r;
        if (dist < minD && dist > 1e-4) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = b.x + nx * minD;
          ball.y = b.y + ny * minD;
          const outSpeed = Math.max(500, Math.min(820, Math.hypot(ball.vx, ball.vy) * 1.12 + 220));
          ball.vx = nx * outSpeed;
          ball.vy = ny * outSpeed;
          b.flash = 1;
          b.hits += 1;
          pb.bumperHits += 1;
          if (b.hits >= 3 && b.tier < 2) {
            b.tier += 1;
            b.hits = 0;
            showBanner(`SAUCER UPGRADED · ${BUMPER_TIERS[b.tier].pts} PTS!`, 1.1);
          }
          const tierSpec = BUMPER_TIERS[b.tier];
          pb.rings.push({ x: b.x, y: b.y, r: b.r, maxR: b.r + 44, col: tierSpec.col, life: 0, max: 0.38 });
          spawnSparks(b.x + nx * b.r, b.y + ny * b.r, tierSpec.col, 12);
          addScore(tierSpec.pts, b.x, b.y - b.r - 6, null, tierSpec.col);
        }
      }

      // 5 Top S-P-A-C-E Rollover Lanes
      for (let i = 0; i < L.lanes.length; i++) {
        const ln = L.lanes[i];
        if (!pb.lanesLit[i] && Math.hypot(ball.x - ln.x, ball.y - ln.y) < 16) {
          pb.lanesLit[i] = true;
          pb.laneHits += 1;
          pb.rings.push({ x: ln.x, y: ln.y, r: 6, maxR: 28, col: 0xfde047, life: 0, max: 0.34 });
          addScore(75, ln.x, ln.y - 12, `${ln.label}!`, 0xfde047);
          if (pb.lanesLit.every(Boolean)) {
            pb.mult = Math.min(5, pb.mult + 1);
            pb.lanesLit = [false, false, false, false, false];
            addScore(1000, L.playCx, L.ty + L.th * 0.22, `WARP ${pb.mult}x!`, 0x4ade80);
            showBanner(`SPACE WARP · ${pb.mult}x MULTIPLIER!`, 1.5);
          }
        }
      }

      // 8x Sub-Stepped Swept-Capsule Flippers
      const collideFlipper = (piv, tip, ang, angVel, side) => {
        const cp = closestPointOnSeg(ball.x, ball.y, piv.x, piv.y, tip.x, tip.y);
        const dx = ball.x - cp.x;
        const dy = ball.y - cp.y;
        const dist = Math.hypot(dx, dy);
        const minD = ball.r + 6.4;
        if (dist < minD && dist > 1e-4) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = cp.x + nx * minD;
          ball.y = cp.y + ny * minD;
          const lever = (0.30 + cp.t * 0.70) * L.flipLen;
          const tx = -Math.sin(ang) * angVel * lever * (side < 0 ? 1 : -1);
          const ty = Math.cos(ang) * angVel * lever;
          const rvx = ball.vx - tx;
          const rvy = ball.vy - ty;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const swingingUp = angVel < -1.2;
            const bounce = swingingUp ? 0.92 : 0.48;
            ball.vx -= (1 + bounce) * vn * nx;
            ball.vy -= (1 + bounce) * vn * ny;
            if (swingingUp) {
              const boost = 410 + cp.t * 460;
              ball.vy = Math.min(ball.vy, -boost);
              ball.vx += (side < 0 ? 1 : -1) * (cp.t - 0.36) * 340;
              pb.flipperHits += 1;
              spawnSparks(cp.x, cp.y, 0xfde047, 7);
            }
          }
        }
      };
      collideFlipper(L.lPivot, lTip, curLAng, pb.lFlipVel, -1);
      collideFlipper(L.rPivot, rTip, curRAng, pb.rFlipVel, 1);

      // Drain check + 6s Ball-Save auto-relaunch
      if (!pb.inLane && ball.y > L.ty + L.th + 14) {
        if (pb.ballSaveTimer > 0) {
          showBanner('BALL SAVED · RELAUNCHING!', 1.2);
          resetBall(L, false);
          pb.ballSaveTimer = 0;
          firePlunger(0.84);
        } else {
          pb.ballsLeft -= 1;
          if (pb.ballsLeft <= 0) {
            pb.gameOver = true;
            onHudDirty?.();
          } else {
            resetBall(L);
            onHudDirty?.();
          }
        }
        break;
      }
    }

    // Failsafe Anti-Trap Pulse: mathematically impossible for a live ball to stall!
    const curSpd = Math.hypot(ball.vx, ball.vy);
    if (!pb.inLane && curSpd < 18) {
      pb.stuckSec += dt;
      pb.stuckFrames += 1;
      if (pb.stuckFrames > pb.maxStuckFrames) pb.maxStuckFrames = pb.stuckFrames;
      if (pb.stuckSec > 0.55) {
        pb.antiTrapKicks += 1;
        pb.stuckSec = 0;
        pb.stuckFrames = 0;
        ball.vx = (L.playCx - ball.x) * 2.4 + (Math.random() - 0.5) * 160;
        ball.vy = -420;
        pb.rings.push({ x: ball.x, y: ball.y, r: 8, maxR: 38, col: 0x38bdf8, life: 0, max: 0.35 });
      }
    } else {
      pb.stuckSec = 0;
      pb.stuckFrames = 0;
    }

    pb.trail.push({ x: ball.x, y: ball.y });
    if (pb.trail.length > 18) pb.trail.shift();
  }

  function render() {
    const L = pb.layout;
    if (!L) return;

    const sig = `${W}:${H}:${L.tx}:${L.ty}`;
    if (sig !== staticSig) {
      staticSig = sig;
      rebuildStaticGfx(L);
    }

    dynGfx.clear();

    // Closed one-way top gate glow once ball enters playfield
    if (!pb.inLane) {
      dynGfx.moveTo(L.playRight, L.archCy - L.archR * 0.55)
        .lineTo(L.playRight, L.wallSplitY)
        .stroke({ color: 0x4ade80, width: 2.2, alpha: 0.78 });
    }

    // Thruster spring plunger coil
    const pTop = L.plungerRestY - 4 + pb.plungerCharge * 18;
    const pBot = L.ty + L.th - 16;
    const coils = 6;
    dynGfx.moveTo(L.plungerX, pBot);
    for (let i = 1; i <= coils; i++) {
      const yy = pBot - ((pBot - pTop) * i) / coils;
      const xx = L.plungerX + (i % 2 === 0 ? -5.5 : 5.5);
      dynGfx.lineTo(xx, yy);
    }
    dynGfx.lineTo(L.plungerX, pTop)
      .stroke({ color: pb.plungerCharging ? 0x38bdf8 : 0xf5b942, width: 2.0, alpha: 0.92 });
    dynGfx.roundRect(L.plungerX - 7, pTop - 3, 14, 5, 2)
      .fill({ color: pb.plungerCharging ? 0x7dd3fc : 0xfde047, alpha: 0.95 });

    // Remaining ball pips (top-right inside arch shoulder)
    const multStr = `${pb.mult}x WARP`;
    if (hudMultTxt.text !== multStr) hudMultTxt.text = multStr;
    for (let b = 0; b < 3; b++) {
      dynGfx.circle(L.playRight - 14 - b * 14, L.ty + 24, 4.4)
        .fill({ color: b < pb.ballsLeft ? 0xf5b942 : 0x334155, alpha: b < pb.ballsLeft ? 0.95 : 0.45 });
    }

    // S-P-A-C-E Top Rollover Lanes
    for (let i = 0; i < L.lanes.length; i++) {
      const ln = L.lanes[i];
      const lit = pb.lanesLit[i];
      dynGfx.circle(ln.x, ln.y, 11.5)
        .fill({ color: lit ? 0xf5b942 : 0x0f172a, alpha: lit ? 0.92 : 0.65 })
        .stroke({ color: lit ? 0xfef08a : 0x38bdf8, width: 1.5, alpha: lit ? 1 : 0.52 });
      laneTexts[i].tint = lit ? 0x0f1014 : 0xe2e8f0;
    }

    // 3 Left-Wall Drop-Targets
    for (const t of pb.dropTargets) {
      const col = t.down ? 0x334155 : (t.flash > 0.1 ? 0xffffff : 0xfb923c);
      dynGfx.roundRect(t.x - 2, t.y - t.h * 0.5, t.down ? 3.5 : 6.5, t.h, 3)
        .fill({ color: col, alpha: t.down ? 0.35 : 0.95 });
    }

    // Flush Angled Neon Slingshots
    const drawSling = (pts, flash, col) => {
      const flat = [pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y];
      dynGfx.poly(flat)
        .fill({ color: col, alpha: 0.12 + flash * 0.42 })
        .stroke({ color: flash > 0.1 ? 0xffffff : col, width: 2.0 + flash * 1.4, alpha: 0.88 });
    };
    drawSling(L.slingL, pb.slingsFlash[0], 0x38bdf8);
    drawSling(L.slingR, pb.slingsFlash[1], 0xc084fc);

    // 4 Glowing Space-Saucer Hex Pop-Bumpers
    for (const b of pb.bumpers) {
      const tier = BUMPER_TIERS[b.tier];
      const rad = b.r + b.flash * 4.5;
      dynGfx.poly(hexVerts(b.x, b.y, rad, false))
        .fill({ color: b.flash > 0.12 ? 0xffffff : tier.col, alpha: 0.24 + b.flash * 0.52 })
        .stroke({ color: b.flash > 0.12 ? 0xffffff : tier.col, width: 2.4 + b.flash * 1.5, alpha: 0.96 });
      dynGfx.circle(b.x, b.y, rad * 0.46)
        .fill({ color: 0x0b1020, alpha: 0.85 })
        .stroke({ color: tier.col, width: 1.5, alpha: 0.90 });
    }

    // Ball-Save Green Hex Shield between flippers
    if (pb.ballSaveTimer > 0 && !pb.gameOver) {
      const blink = pb.ballSaveTimer > 1.8 || (Math.floor(pb.ballSaveTimer * 8) % 2 === 0);
      if (blink) {
        dynGfx.poly(hexVerts(L.ballSavePos.x, L.ballSavePos.y, 13, false))
          .fill({ color: 0x22c55e, alpha: 0.30 })
          .stroke({ color: 0x4ade80, width: 1.8, alpha: 0.95 });
        saveTxt.visible = true;
      } else {
        saveTxt.visible = false;
      }
    } else {
      saveTxt.visible = false;
    }

    // Shockwave Rings
    for (const rg of pb.rings) {
      const u = rg.life / rg.max;
      const rr = rg.r + (rg.maxR - rg.r) * (1 - Math.pow(1 - u, 2.2));
      dynGfx.circle(rg.x, rg.y, rr)
        .stroke({ color: rg.col, width: 2.2 * (1 - u * 0.6), alpha: (1 - u) * 0.88 });
    }

    // Swept Neon Flippers
    const drawFlipper = (piv, ang, side) => {
      const tx = piv.x + (side < 0 ? Math.cos(ang) : -Math.cos(ang)) * L.flipLen;
      const ty = piv.y + Math.sin(ang) * L.flipLen;
      dynGfx.moveTo(piv.x, piv.y).lineTo(tx, ty)
        .stroke({ color: 0xf5b942, width: 12, cap: 'round', alpha: 0.96 });
      dynGfx.moveTo(piv.x, piv.y).lineTo(tx, ty)
        .stroke({ color: 0xfef08a, width: 4.5, cap: 'round', alpha: 0.95 });
      dynGfx.circle(piv.x, piv.y, 5.2).fill({ color: 0x0f172a, alpha: 0.95 })
        .stroke({ color: 0xfde047, width: 1.5 });
    };
    drawFlipper(L.lPivot, pb.lFlipAngle, -1);
    drawFlipper(L.rPivot, pb.rFlipAngle, 1);

    // GPU Comet Trail + Sparks + Ball Sprite
    trailPool.begin();
    for (let i = 0; i < pb.trail.length; i++) {
      const u = (i + 1) / pb.trail.length;
      const pt = pb.trail[i];
      trailPool.alloc(pt.x, pt.y, 0.22 + u * 0.42, 0.22 + u * 0.42, 0xfde047, u * 0.48);
    }
    trailPool.end();

    sparkPool.begin();
    for (const sp of pb.sparks) {
      const a = clamp(1 - sp.life / sp.max, 0, 1);
      sparkPool.alloc(sp.x, sp.y, sp.r * a, sp.r * a, sp.col, a * 0.92);
    }
    sparkPool.end();

    ballSprite.position.set(pb.ball.x, pb.ball.y);
    ballSprite.scale.set(0.76);
    ballSprite.visible = !pb.gameOver;

    // Contextual Prompts / Banners
    hudPromptTxt.visible = pb.inLane && !pb.gameOver;
    if (pb.bannerTimer > 0 && pb.bannerText) {
      if (hudBannerTxt.text !== pb.bannerText) hudBannerTxt.text = pb.bannerText;
      hudBannerTxt.alpha = Math.min(1, pb.bannerTimer * 2.2);
      hudBannerTxt.visible = true;
    } else {
      hudBannerTxt.visible = false;
    }

    if (pb.gameOver) {
      banner.show({
        x: L.playCx,
        y: L.ty + L.th * 0.48,
        w: 238,
        h: 82,
        title: 'MISSION COMPLETE',
        sub: `SCORE ${pb.score} · HI ${pb.hi}`,
        extra: 'Press SPACE or Click to Launch Again',
        accent: 0x38bdf8,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'pinball',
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
      backdrop.stepAndDraw(dt, w, h, 1);
      step(dt);
      render();
    },
    onKeyDown(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A' || k === 'z' || k === 'Z') {
        keys.left = true; ev.preventDefault(); return true;
      }
      if (k === 'ArrowRight' || k === 'd' || k === 'D' || k === '/') {
        keys.right = true; ev.preventDefault(); return true;
      }
      if (ev.code === 'Space' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        ev.preventDefault();
        if (pb.gameOver) init(W, H);
        else if (pb.inLane) pb.plungerCharging = true;
        return true;
      }
      return false;
    },
    onKeyUp(ev) {
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A' || k === 'z' || k === 'Z') keys.left = false;
      if (k === 'ArrowRight' || k === 'd' || k === 'D' || k === '/') keys.right = false;
      if (ev.code === 'Space' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        if (pb.plungerCharging) firePlunger();
      }
    },
    onPointerDown(x) {
      if (pb.gameOver) init(W, H);
      else if (pb.inLane) pb.plungerCharging = true;
      else if (x < W * 0.5) keys.left = true;
      else keys.right = true;
      return true;
    },
    onPointerUp() {
      if (pb.plungerCharging) firePlunger();
      keys.left = false;
      keys.right = false;
    },
    onPointerMove() {},
    getScoreMeta: () => ({ score: pb.score, hi: pb.hi, gameOver: pb.gameOver }),
    getStats: () => ({
      inLane: pb.inLane,
      ballX: Math.round(pb.ball.x),
      ballY: Math.round(pb.ball.y),
      speed: Math.round(Math.hypot(pb.ball.vx, pb.ball.vy)),
      bumperHits: pb.bumperHits,
      laneHits: pb.laneHits,
      targetHits: pb.targetHits,
      flipperHits: pb.flipperHits,
      antiTrapKicks: pb.antiTrapKicks,
      stuckFrames: pb.stuckFrames,
      maxStuckFrames: pb.maxStuckFrames,
      score: pb.score,
      ballsLeft: pb.ballsLeft,
    }),
  };
}
