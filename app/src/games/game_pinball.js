// HiveMind v3.8 — Space Cadet Pinball (100% Native PixiJS v8 WebGL2)
// Benchmark: Windows 3D Pinball: Space Cadet
// Ground-up arcade overhaul:
//   - Brushed metallic steel & neon cabinet rails over translucent starship deck art (nebula thruster trails, mission chevrons, hyperspace rings)
//   - Animated Wormhole / Hyperspace Kickout Hole (0.45s warp capture -> +750 HYPERSPACE! -> energetic scatter launch into bumpers)
//   - Glowing Left Orbit / Ramp Shot channel with kinetic Hyperspace Spinner Gate (+300 ORBIT RAMP + spin bonus)
//   - 3-bank Mission Drop Targets advancing Cadet -> Ensign -> Lieutenant -> Captain -> Admiral (+multiplier + Ball-Save recharge!)
//   - S-P-A-C-E top rollover lanes (5 lanes -> multiplier up to 5x + +1000 SPACE WARP!)
//   - Triangular 3+1 Pop-Bumper Cluster with metallic steel caps, tier upgrades (100 -> 250 -> 500) & radial shockwave rings
//   - Springy angled Slingshots funneling straight onto flippers (ZERO dead side pockets!)
//   - 10x sub-stepped swept-capsule metallic flippers (strong tip kick + controllable inner cradle/aiming, ZERO tunneling!)
//   - Launch Skill Shot plunger gauge with sweet-spot bonus (+400 SKILL SHOT!)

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
const MISSION_RANKS = ['CADET', 'ENSIGN', 'LIEUTENANT', 'CAPTAIN', 'ADMIRAL'];
const BUMPER_TIERS = [
  { pts: 100, col: 0x38bdf8, rim: 0xbae6fd }, // Cyan Plasma
  { pts: 250, col: 0xf5b942, rim: 0xfef08a }, // Solar Gold
  { pts: 500, col: 0xf43f5e, rim: 0xfda4af }, // Hypernova Ruby
];

export function createPinballGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const backdrop = createSpaceBackdrop(root, textures, {
    bgColor: 0x050814,
    bgAlpha: 0.84,
    starCount: 140,
    nebulaTints: [0x2563eb, 0x9333ea, 0xf5b942],
  });

  const staticGfx = new Graphics();
  const dynGfx = new Graphics();
  const fxLayer = new Container();
  const labelLayer = new Container();
  root.addChild(staticGfx, dynGfx, fxLayer, labelLayer);

  const trailPool = createSpritePool(fxLayer, textures.softDot, 28);
  const sparkPool = createSpritePool(fxLayer, textures.softDot, 96);
  const ballSprite = new Sprite(textures.ball);
  ballSprite.anchor.set(0.5);
  ballSprite.roundPixels = false;
  fxLayer.addChild(ballSprite);

  const popups = createPopupPool(labelLayer, 18);
  const banner = createOverlayBanner(labelLayer);

  // Cached static/HUD text labels (ZERO per-frame Text allocations!)
  const hudRankTxt = new Text({
    text: 'CADET · 1x',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 10.5, fontWeight: '800', fill: '#7dd3fc' },
  });
  hudRankTxt.anchor.set(0, 0.5);

  const hudPromptTxt = new Text({
    text: 'Hold & Release SPACE for Skill Shot',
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
      dropShadow: { alpha: 0.88, blur: 5, distance: 1, color: '#000000' },
    },
  });
  hudBannerTxt.anchor.set(0.5);
  hudBannerTxt.visible = false;

  const saveTxt = new Text({
    text: 'SAVE',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 8.5, fontWeight: '800', fill: '#bbf7d0' },
  });
  saveTxt.anchor.set(0.5);

  const wormholeTxt = new Text({
    text: 'WARP',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 7.5, fontWeight: '800', fill: '#e9d5ff' },
  });
  wormholeTxt.anchor.set(0.5);

  const orbitTxt = new Text({
    text: 'ORBIT',
    style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 7.5, fontWeight: '800', fill: '#7dd3fc' },
  });
  orbitTxt.anchor.set(0.5);

  const laneTexts = LANE_LETTERS.map((ch) => {
    const t = new Text({
      text: ch,
      style: { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 10.5, fontWeight: '800', fill: '#e2e8f0' },
    });
    t.anchor.set(0.5);
    labelLayer.addChild(t);
    return t;
  });
  labelLayer.addChild(hudRankTxt, hudPromptTxt, hudBannerTxt, saveTxt, wormholeTxt, orbitTxt);

  const keys = { left: false, right: false };
  let W = 0;
  let H = 0;
  let staticSig = '';

  const pb = {
    score: 0,
    hi: readHi('pinball'),
    ballsLeft: 3,
    mult: 1,
    rankIdx: 0,
    gameOver: false,
    inLane: true,
    pendingSkillShot: false,
    ballSaveTimer: 0,
    plungerCharge: 0,
    plungerCharging: false,
    ball: { x: 0, y: 0, vx: 0, vy: 0, r: 7.5 },
    trail: [],
    sparks: [],
    rings: [],
    lFlipAngle: 0.44,
    rFlipAngle: 0.44,
    lFlipVel: 0,
    rFlipVel: 0,
    bumpers: [],
    dropTargets: [],
    lanesLit: [false, false, false, false, false],
    slingsFlash: [0, 0],
    // Wormhole / Hyperspace Kickout Hole
    wormholeHold: 0,
    wormholeCooldown: 0,
    wormholeFlash: 0,
    // Left Orbit / Ramp Spinner Gate
    spinnerAngle: 0,
    spinnerVel: 0,
    orbitCooldown: 0,
    orbitFlash: 0,
    bannerText: '',
    bannerTimer: 0,
    layout: null,
    // Playtest & anti-trap telemetry
    stallAnchorX: 0,
    stallAnchorY: 0,
    stallSec: 0,
    stuckFrames: 0,
    maxStuckFrames: 0,
    bumperHits: 0,
    laneHits: 0,
    targetHits: 0,
    flipperHits: 0,
    wormholeHits: 0,
    orbitHits: 0,
    antiTrapKicks: 0,
    simTime: 0,
  };

  function buildLayout(w, h) {
    // Tall, classic Space Cadet cabinet proportions clearing top-left HUD pill cleanly
    const th = clamp(h - 84, 470, 790);
    const tw = clamp(Math.min(w - 40, th * 0.67), 332, 504);
    const tx = Math.round((w - tw) * 0.5);
    const ty = Math.round(Math.max(66, (h - 18 - th) * 0.5 + 22));
    const laneW = Math.round(clamp(tw * 0.088, 32, 42));
    const playLeft = tx + 11;
    const playRight = tx + tw - laneW;
    const playW = playRight - playLeft;
    const playCx = (playLeft + playRight) * 0.5;

    // Smooth semicircular upper launch arch so plunger shots glide smoothly across top into S-P-A-C-E lanes
    const archR = tw * 0.5 - 11;
    const archCx = tx + tw * 0.5;
    const archCy = ty + archR + 10;
    const wallSplitY = archCy + 14;

    const flipY = ty + th - 66;
    const flipLen = Math.round(playW * 0.29);
    const flipGap = Math.round(playW * 0.078);
    const lPivot = { x: playCx - flipGap - flipLen * 0.88, y: flipY };
    const rPivot = { x: playCx + flipGap + flipLen * 0.88, y: flipY };

    // 5 Top S-P-A-C-E Rollover Lanes (spaced cleanly > 4.6x ball.r!)
    const rollY = Math.max(archCy - archR * 0.26, ty + th * 0.165);
    const rollSpacing = Math.min(playW * 0.168, (playW - 52) / 5);
    const lanes = LANE_LETTERS.map((label, idx) => ({
      x: playCx + (idx - 2) * rollSpacing,
      y: rollY,
      label,
    }));
    const laneDividers = [-1.5, -0.5, 0.5, 1.5].map((off) => ({
      x: playCx + off * rollSpacing,
      y1: rollY - 11,
      y2: rollY + 11,
    }));

    // Left Orbit / Ramp Channel with Kinetic Spinner Gate (upper-left ramp approach, wide >= 34px opening!)
    const orbitGuideX = playLeft + clamp(playW * 0.115, 33, 42);
    const orbitTopY = archCy + 6;
    const orbitBotY = ty + th * 0.34;
    const spinnerPos = { x: (playLeft + orbitGuideX) * 0.5, y: (orbitTopY + orbitBotY) * 0.52 };

    // Animated Wormhole / Hyperspace Kickout Hole (mid-upper-right pocket with clear open approach!)
    const wormhole = {
      x: playRight - clamp(playW * 0.135, 36, 52),
      y: ty + th * 0.32,
      r: 17,
    };

    // Triangular 3+1 Pop-Bumper Cluster with metallic steel caps & generous clear channels (> 5.5x ball.r!)
    const bR = Math.round(clamp(playW * 0.064, 19, 26));
    const bumpers = [
      { x: playCx,                y: ty + th * 0.31, r: bR,                  tier: 0, hits: 0, flash: 0 },
      { x: playCx - playW * 0.21, y: ty + th * 0.43, r: bR - 1,              tier: 0, hits: 0, flash: 0 },
      { x: playCx + playW * 0.21, y: ty + th * 0.43, r: bR - 1,              tier: 0, hits: 0, flash: 0 },
      { x: playCx,                y: ty + th * 0.545, r: Math.max(16, bR - 3), tier: 1, hits: 0, flash: 0 },
    ];

    // 3-Bank Mission Drop-Targets mounted FLUSH on left wall below Orbit lane (ZERO gap behind targets!)
    const dropTargets = [0, 1, 2].map((idx) => ({
      x: playLeft + 3,
      y: ty + th * (0.43 + idx * 0.068),
      h: Math.round(th * 0.046),
      down: false,
      flash: 0,
    }));

    // Flush-mounted angled neon slingshot bumpers + continuous sloped flipper inlanes (ZERO dead side pockets!)
    const slingTopY = flipY - 122;
    const slingOutY = flipY - 40;
    const slingL = [
      { x: playLeft + 2,  y: slingTopY },
      { x: playLeft + 2,  y: slingOutY },
      { x: lPivot.x - 4,  y: flipY - 14 },
    ];
    const slingR = [
      { x: playRight - 2, y: slingTopY },
      { x: playRight - 2, y: slingOutY },
      { x: rPivot.x + 4,  y: flipY - 14 },
    ];

    // Mission chevron deck lights leading up toward center bumper cluster
    const chevrons = [0, 1, 2, 3, 4].map((idx) => ({
      x: playCx,
      y: flipY - 44 - idx * 24,
      rankReq: idx,
    }));

    return {
      tx, ty, tw, th, laneW, playLeft, playRight, playW, playCx,
      archR, archCx, archCy, wallSplitY,
      flipY, flipLen, lPivot, rPivot,
      lanes, laneDividers, bumpers, dropTargets, slingL, slingR,
      orbitGuideX, orbitTopY, orbitBotY, spinnerPos,
      wormhole, chevrons,
      plungerX: tx + tw - laneW * 0.5 - 3,
      plungerRestY: ty + th - 48,
      ballSavePos: { x: playCx, y: flipY + 28 },
      _w: w,
      _h: h,
    };
  }

  function resetBall(L, keepSave = false) {
    pb.inLane = true;
    pb.pendingSkillShot = false;
    pb.plungerCharge = 0;
    pb.plungerCharging = false;
    pb.wormholeHold = 0;
    pb.wormholeCooldown = 0;
    pb.ballSaveTimer = keepSave ? 5.5 : 6.5;
    pb.ball.x = L.plungerX;
    pb.ball.y = L.plungerRestY - 12;
    pb.ball.vx = 0;
    pb.ball.vy = 0;
    pb.trail.length = 0;
    pb.stallSec = 0;
    pb.stuckFrames = 0;
    pb.stallAnchorX = pb.ball.x;
    pb.stallAnchorY = pb.ball.y;
  }

  function showBanner(text, dur = 1.45) {
    pb.bannerText = text;
    pb.bannerTimer = dur;
  }

  function spawnSparks(x, y, col, count = 10) {
    for (let i = 0; i < count && pb.sparks.length < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 75 + Math.random() * 220;
      pb.sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, col, life: 0, max: 0.34 + Math.random() * 0.28, r: 0.14 + Math.random() * 0.16 });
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
    pb.rankIdx = 0;
    pb.gameOver = false;
    pb.lanesLit = [false, false, false, false, false];
    pb.rings.length = 0;
    pb.sparks.length = 0;
    pb.bannerText = '';
    pb.bannerTimer = 0;
    pb.wormholeHold = 0;
    pb.wormholeCooldown = 0;
    pb.wormholeFlash = 0;
    pb.spinnerAngle = 0;
    pb.spinnerVel = 0;
    pb.orbitCooldown = 0;
    pb.orbitFlash = 0;
    pb.bumperHits = 0;
    pb.laneHits = 0;
    pb.targetHits = 0;
    pb.flipperHits = 0;
    pb.wormholeHits = 0;
    pb.orbitHits = 0;
    pb.antiTrapKicks = 0;
    pb.stallSec = 0;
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
    // Sweet-spot skill shot window (0.68..0.86) awards +400 SKILL SHOT on playfield entry!
    pb.pendingSkillShot = p >= 0.68 && p <= 0.88;
    pb.ball.y = Math.min(pb.ball.y, pb.layout.plungerRestY - 14);
    pb.ball.vy = -(1110 + p * 390);
    pb.ball.vx = -(16 + Math.random() * 18);
    pb.ballSaveTimer = 6.5;
    pb.plungerCharge = 0;
    pb.plungerCharging = false;
    spawnSparks(pb.layout.plungerX, pb.layout.plungerRestY, pb.pendingSkillShot ? 0x4ade80 : 0x38bdf8, 14);
  }

  function rebuildStaticGfx(L) {
    staticGfx.clear();

    // Translucent angled starship deck plate so deep-space nebula breathes gently behind deck artwork!
    staticGfx.roundRect(L.tx, L.ty, L.tw, L.th, 20)
      .fill({ color: 0x070d1f, alpha: 0.46 })
      .stroke({ color: 0x94a3b8, width: 3.2, alpha: 0.58 });
    staticGfx.roundRect(L.tx + 2.5, L.ty + 2.5, L.tw - 5, L.th - 5, 18)
      .stroke({ color: 0x38bdf8, width: 1.4, alpha: 0.44 });

    // Subtle glowing starship nebula thruster trails on deck
    staticGfx.moveTo(L.playCx - L.playW * 0.14, L.flipY - 18)
      .lineTo(L.playCx - L.playW * 0.28, L.ty + L.th * 0.22)
      .stroke({ color: 0x38bdf8, width: 2.0, alpha: 0.08 });
    staticGfx.moveTo(L.playCx + L.playW * 0.14, L.flipY - 18)
      .lineTo(L.playCx + L.playW * 0.28, L.ty + L.th * 0.22)
      .stroke({ color: 0xa855f7, width: 2.0, alpha: 0.08 });

    // Hyperspace orbital multiplier rings behind the triangular pop-bumper cluster
    staticGfx.circle(L.playCx, L.ty + L.th * 0.42, L.playW * 0.37)
      .stroke({ color: 0x38bdf8, width: 1.2, alpha: 0.16 });
    staticGfx.circle(L.playCx, L.ty + L.th * 0.42, L.playW * 0.24)
      .stroke({ color: 0xa855f7, width: 1.1, alpha: 0.14 });
    staticGfx.circle(L.playCx, L.ty + L.th * 0.42, L.playW * 0.12)
      .stroke({ color: 0xf5b942, width: 1.1, alpha: 0.14 });

    // Glowing metallic semicircular upper launch arch (explicit moveTo avoids stray Pixi v8 line!)
    staticGfx.moveTo(L.archCx - (L.archR + 2.5), L.archCy)
      .arc(L.archCx, L.archCy, L.archR + 2.5, Math.PI, 0)
      .stroke({ color: 0xe2e8f0, width: 3.6, alpha: 0.46 });
    staticGfx.moveTo(L.archCx - L.archR, L.archCy)
      .arc(L.archCx, L.archCy, L.archR, Math.PI, 0)
      .stroke({ color: 0x38bdf8, width: 2.4, alpha: 0.92 });

    // Metallic brushed side rails + right plunger outer channel
    staticGfx.moveTo(L.playLeft, L.archCy).lineTo(L.playLeft, L.ty + L.th - 16)
      .stroke({ color: 0xcbd5e1, width: 3.4, alpha: 0.62 });
    staticGfx.moveTo(L.playLeft, L.archCy).lineTo(L.playLeft, L.ty + L.th - 16)
      .stroke({ color: 0x38bdf8, width: 1.6, alpha: 0.92 });

    staticGfx.moveTo(L.tx + L.tw - 11, L.archCy).lineTo(L.tx + L.tw - 11, L.ty + L.th - 16)
      .stroke({ color: 0xcbd5e1, width: 3.4, alpha: 0.62 });
    staticGfx.moveTo(L.tx + L.tw - 11, L.archCy).lineTo(L.tx + L.tw - 11, L.ty + L.th - 16)
      .stroke({ color: 0x38bdf8, width: 1.6, alpha: 0.92 });

    // Plunger inner chrome divider rail
    staticGfx.moveTo(L.playRight, L.wallSplitY).lineTo(L.playRight, L.ty + L.th - 16)
      .stroke({ color: 0x94a3b8, width: 2.8, alpha: 0.80 });

    // Left Orbit / Ramp inner neon guide rail
    staticGfx.moveTo(L.orbitGuideX, L.orbitTopY).lineTo(L.orbitGuideX, L.orbitBotY)
      .stroke({ color: 0x7dd3fc, width: 2.6, alpha: 0.78 });
    staticGfx.circle(L.orbitGuideX, L.orbitTopY, 3.6).fill({ color: 0xe2e8f0, alpha: 0.9 });
    staticGfx.circle(L.orbitGuideX, L.orbitBotY, 3.6).fill({ color: 0xe2e8f0, alpha: 0.9 });

    // Bottom angled inlane funnels feeding straight onto flipper pivots
    staticGfx.moveTo(L.playLeft, L.slingL[1].y).lineTo(L.lPivot.x, L.lPivot.y)
      .stroke({ color: 0xcbd5e1, width: 3.4, alpha: 0.78 });
    staticGfx.moveTo(L.playLeft, L.slingL[1].y).lineTo(L.lPivot.x, L.lPivot.y)
      .stroke({ color: 0x38bdf8, width: 1.6, alpha: 0.92 });

    staticGfx.moveTo(L.playRight, L.slingR[1].y).lineTo(L.rPivot.x, L.rPivot.y)
      .stroke({ color: 0xcbd5e1, width: 3.4, alpha: 0.78 });
    staticGfx.moveTo(L.playRight, L.slingR[1].y).lineTo(L.rPivot.x, L.rPivot.y)
      .stroke({ color: 0xc084fc, width: 1.6, alpha: 0.92 });

    // Physical glowing divider fins between S-P-A-C-E lanes with chrome pins
    for (const d of L.laneDividers) {
      staticGfx.moveTo(d.x, d.y1).lineTo(d.x, d.y2)
        .stroke({ color: 0x7dd3fc, width: 2.4, alpha: 0.75 });
      staticGfx.circle(d.x, d.y1, 2.2).fill({ color: 0xf8fafc, alpha: 0.92 });
      staticGfx.circle(d.x, d.y2, 2.2).fill({ color: 0xf8fafc, alpha: 0.92 });
    }

    // Position static S-P-A-C-E letters + HUD text
    for (let i = 0; i < L.lanes.length; i++) {
      laneTexts[i].position.set(L.lanes[i].x, L.lanes[i].y);
    }
    hudRankTxt.position.set(L.playLeft + 14, L.ty + 24);
    hudPromptTxt.position.set(L.playCx, L.flipY - 66);
    hudBannerTxt.position.set(L.playCx, L.ty + L.th * 0.14);
    saveTxt.position.set(L.ballSavePos.x, L.ballSavePos.y);
    wormholeTxt.position.set(L.wormhole.x, L.wormhole.y + L.wormhole.r + 9);
    orbitTxt.position.set(L.spinnerPos.x, L.orbitBotY + 11);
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
        pb.plungerCharge = Math.min(1, pb.plungerCharge + dt * 1.35);
      }
      if (!pb.inLane && pb.ballSaveTimer > 0) {
        pb.ballSaveTimer = Math.max(0, pb.ballSaveTimer - dt);
      }
    }

    // Crisp flipper kinematics (snappy upward swing, controlled release)
    const targetL = keys.left ? -0.58 : 0.44;
    const targetR = keys.right ? -0.58 : 0.44;
    const prevL = pb.lFlipAngle;
    const prevR = pb.rFlipAngle;
    pb.lFlipAngle += (targetL - pb.lFlipAngle) * Math.min(1, dt * (keys.left ? 44 : 24));
    pb.rFlipAngle += (targetR - pb.rFlipAngle) * Math.min(1, dt * (keys.right ? 44 : 24));
    pb.lFlipVel = (pb.lFlipAngle - prevL) / Math.max(0.001, dt);
    pb.rFlipVel = (pb.rFlipAngle - prevR) / Math.max(0.001, dt);

    // Decay FX & spinner physics
    for (const b of pb.bumpers) b.flash = Math.max(0, b.flash - dt * 3.8);
    for (const t of pb.dropTargets) t.flash = Math.max(0, t.flash - dt * 4.2);
    pb.slingsFlash[0] = Math.max(0, pb.slingsFlash[0] - dt * 4.6);
    pb.slingsFlash[1] = Math.max(0, pb.slingsFlash[1] - dt * 4.6);
    pb.wormholeCooldown = Math.max(0, pb.wormholeCooldown - dt);
    pb.wormholeFlash = Math.max(0, pb.wormholeFlash - dt * 2.4);
    pb.orbitCooldown = Math.max(0, pb.orbitCooldown - dt);
    pb.orbitFlash = Math.max(0, pb.orbitFlash - dt * 3.0);
    pb.bannerTimer = Math.max(0, pb.bannerTimer - dt);

    if (Math.abs(pb.spinnerVel) > 0.2) {
      const prevRev = Math.floor(pb.spinnerAngle / Math.PI);
      pb.spinnerAngle += pb.spinnerVel * dt;
      const curRev = Math.floor(pb.spinnerAngle / Math.PI);
      if (curRev > prevRev && !pb.gameOver) {
        addScore(50, L.spinnerPos.x + 14, L.spinnerPos.y - 6, '+50', 0x7dd3fc);
      }
      pb.spinnerVel *= Math.pow(0.18, dt);
    } else {
      pb.spinnerVel = 0;
    }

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

    // Animated Wormhole / Hyperspace Kickout Hole capture (0.45s warp burst -> energetic launch into bumpers!)
    if (pb.wormholeHold > 0) {
      pb.wormholeHold -= dt;
      ball.x += (L.wormhole.x - ball.x) * Math.min(1, dt * 24);
      ball.y += (L.wormhole.y - ball.y) * Math.min(1, dt * 24);
      ball.vx = 0;
      ball.vy = 0;
      pb.stallSec = 0;
      pb.stuckFrames = 0;
      if (pb.wormholeHold <= 0) {
        pb.wormholeHold = 0;
        pb.wormholeCooldown = 1.4;
        pb.wormholeFlash = 1;
        // Fire cleanly toward center/left bumper cluster at randomized energetic angle!
        const ang = Math.PI * (0.76 + Math.random() * 0.42); // 137°..212° leftward/upward into bumpers!
        const spd = 720 + Math.random() * 140;
        ball.x = L.wormhole.x + Math.cos(ang) * (L.wormhole.r + ball.r + 3);
        ball.y = L.wormhole.y + Math.sin(ang) * (L.wormhole.r + ball.r + 3);
        ball.vx = Math.cos(ang) * spd;
        ball.vy = Math.sin(ang) * spd;
        pb.rings.push({ x: L.wormhole.x, y: L.wormhole.y, r: 10, maxR: 68, col: 0xc084fc, life: 0, max: 0.45 });
        pb.rings.push({ x: L.wormhole.x, y: L.wormhole.y, r: 6, maxR: 48, col: 0x38bdf8, life: 0, max: 0.36 });
        spawnSparks(L.wormhole.x, L.wormhole.y, 0xc084fc, 22);
      }
      return;
    }

    const SUBSTEPS = 10;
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

      ball.vy += 765 * subDt;
      ball.vx *= Math.pow(0.9978, subDt * 60);
      ball.vy *= Math.pow(0.9986, subDt * 60);
      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp > 1380) {
        ball.vx = (ball.vx / sp) * 1380;
        ball.vy = (ball.vy / sp) * 1380;
      }

      // Smooth semicircular top launch arch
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
            const rest = pb.inLane ? 0.20 : 0.66;
            ball.vx -= (1 + rest) * vn * nx;
            ball.vy -= (1 + rest) * vn * ny;
            if (pb.inLane && ball.x > L.archCx) {
              ball.vx = Math.min(ball.vx, -255);
            }
          }
        }
      }

      // One-way exit gate from shooter lane into main playfield + Skill Shot award
      if (pb.inLane && ball.x < L.playRight - ball.r - 4) {
        pb.inLane = false;
        if (pb.pendingSkillShot) {
          pb.pendingSkillShot = false;
          addScore(400, L.playCx, L.ty + L.th * 0.14, 'SKILL SHOT +400!', 0x4ade80);
          showBanner('LAUNCH SKILL SHOT · +400!', 1.2);
        }
      }

      // Outer walls (below arch equator)
      const outerRight = L.tx + L.tw - 11;
      if (ball.y >= L.archCy - 4) {
        if (ball.x < L.playLeft + ball.r) {
          ball.x = L.playLeft + ball.r;
          if (ball.vx < 0) ball.vx *= -0.78;
        }
        if (ball.x > outerRight - ball.r) {
          ball.x = outerRight - ball.r;
          if (ball.vx > 0) ball.vx *= -0.78;
        }
      }

      // Plunger inner wall + closed one-way top gate once ball enters playfield
      const divTop = pb.inLane ? L.wallSplitY : (L.archCy - L.archR * 0.56);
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
          if (ball.vx > 0) ball.vx *= -0.78;
        }
      }

      // Left Orbit / Ramp Guide Rail + Kinetic Spinner Trigger
      bounceSegment(L.orbitGuideX, L.orbitTopY, L.orbitGuideX, L.orbitBotY, 0.72, 0, 2.4);
      if (!pb.inLane && pb.orbitCooldown <= 0 &&
          ball.x > L.playLeft && ball.x < L.orbitGuideX &&
          Math.abs(ball.y - L.spinnerPos.y) < 12 && ball.vy < -140) {
        pb.orbitCooldown = 0.75;
        pb.orbitFlash = 1;
        pb.orbitHits += 1;
        pb.spinnerVel = Math.min(48, Math.abs(ball.vy) * 0.055 + 14);
        ball.vy = Math.min(ball.vy * 1.15, -620); // magnetic ramp boost up into S-P-A-C-E arch!
        pb.rings.push({ x: L.spinnerPos.x, y: L.spinnerPos.y, r: 6, maxR: 34, col: 0x38bdf8, life: 0, max: 0.35 });
        spawnSparks(L.spinnerPos.x, L.spinnerPos.y, 0x7dd3fc, 12);
        addScore(300, L.spinnerPos.x + 36, L.spinnerPos.y - 10, 'ORBIT +300!', 0x7dd3fc);
        showBanner('LEFT ORBIT RAMP · SPINNER ACTIVE!', 1.1);
      }

      // Animated Wormhole / Hyperspace Kickout Hole capture check
      if (!pb.inLane && pb.wormholeCooldown <= 0 &&
          Math.hypot(ball.x - L.wormhole.x, ball.y - L.wormhole.y) < L.wormhole.r - 1) {
        pb.wormholeHold = 0.45;
        pb.wormholeFlash = 1;
        pb.wormholeHits += 1;
        pb.rings.push({ x: L.wormhole.x, y: L.wormhole.y, r: L.wormhole.r + 12, maxR: 4, col: 0xc084fc, life: 0, max: 0.42 });
        spawnSparks(L.wormhole.x, L.wormhole.y, 0x38bdf8, 16);
        addScore(750, L.wormhole.x - 16, L.wormhole.y - 22, '+750 HYPERSPACE!', 0xe9d5ff);
        showBanner('WORMHOLE HYPERSPACE · +750!', 1.35);
        break;
      }

      // Physical lane divider fins
      for (const div of L.laneDividers) {
        bounceSegment(div.x, div.y1, div.x, div.y2, 0.52, 0, 2.0);
      }

      // Angled sloped inlanes feeding cleanly onto left & right flippers
      bounceSegment(L.playLeft, L.slingL[1].y, L.lPivot.x, L.lPivot.y, 0.45, 0, 3.2);
      bounceSegment(L.playRight, L.slingR[1].y, L.rPivot.x, L.rPivot.y, 0.45, 0, 3.2);

      // Flush-mounted springy neon slingshots angled directly onto flippers (ZERO behind-sling traps!)
      bounceSegment(L.slingL[0].x, L.slingL[0].y, L.slingL[2].x, L.slingL[2].y, 0.96, 290, 3.2, (hx, hy) => {
        pb.slingsFlash[0] = 1;
        pb.rings.push({ x: hx, y: hy, r: 8, maxR: 46, col: 0x38bdf8, life: 0, max: 0.34 });
        spawnSparks(hx, hy, 0x38bdf8, 9);
        addScore(50, hx + 16, hy - 8, '+50', 0x7dd3fc);
      });
      bounceSegment(L.slingR[0].x, L.slingR[0].y, L.slingR[2].x, L.slingR[2].y, 0.96, 290, 3.2, (hx, hy) => {
        pb.slingsFlash[1] = 1;
        pb.rings.push({ x: hx, y: hy, r: 8, maxR: 46, col: 0xc084fc, life: 0, max: 0.34 });
        spawnSparks(hx, hy, 0xc084fc, 9);
        addScore(50, hx - 16, hy - 8, '+50', 0xd8b4fe);
      });

      // 3-Bank Mission Drop-Targets -> Rank progression (CADET -> ENSIGN -> LIEUTENANT -> CAPTAIN -> ADMIRAL)
      for (const t of pb.dropTargets) {
        if (t.down) continue;
        bounceSegment(t.x, t.y - t.h * 0.5, t.x, t.y + t.h * 0.5, 0.90, 210, 4.0, () => {
          t.down = true;
          t.flash = 1;
          pb.targetHits += 1;
          pb.rings.push({ x: t.x + 6, y: t.y, r: 6, maxR: 40, col: 0xfb923c, life: 0, max: 0.35 });
          spawnSparks(t.x + 8, t.y, 0xfb923c, 10);
          addScore(150, t.x + 36, t.y, '+150', 0xfdba74);
          if (pb.dropTargets.every((x) => x.down)) {
            pb.rankIdx = Math.min(MISSION_RANKS.length - 1, pb.rankIdx + 1);
            pb.mult = Math.min(5, pb.mult + 1);
            const rankName = MISSION_RANKS[pb.rankIdx];
            const bonus = 500 * (pb.rankIdx + 1);
            addScore(bonus, L.playCx, L.ty + L.th * 0.34, `RANK ${rankName}!`, 0xfde047);
            showBanner(`PROMOTED · ${rankName} (${pb.mult}x · BALL SAVE!)`, 1.65);
            pb.ballSaveTimer = Math.max(pb.ballSaveTimer, 6.5);
            for (const x of pb.dropTargets) { x.down = false; x.flash = 1; }
          }
        });
      }

      // Triangular 3+1 Pop-Bumper Cluster with steel caps & punchy rebound impulses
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
          const outSpeed = Math.max(540, Math.min(860, Math.hypot(ball.vx, ball.vy) * 1.14 + 240));
          ball.vx = nx * outSpeed;
          ball.vy = ny * outSpeed;
          b.flash = 1;
          b.hits += 1;
          pb.bumperHits += 1;
          if (b.hits >= 3 && b.tier < 2) {
            b.tier += 1;
            b.hits = 0;
            showBanner(`BUMPER OVERDRIVE · ${BUMPER_TIERS[b.tier].pts} PTS!`, 1.15);
          }
          const tierSpec = BUMPER_TIERS[b.tier];
          pb.rings.push({ x: b.x, y: b.y, r: b.r, maxR: b.r + 48, col: tierSpec.col, life: 0, max: 0.38 });
          spawnSparks(b.x + nx * b.r, b.y + ny * b.r, tierSpec.col, 13);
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

      // 10x Sub-Stepped Swept-Capsule Flippers (strong tip kick + controllable inner half cradle/aim!)
      const collideFlipper = (piv, tip, ang, angVel, side) => {
        const cp = closestPointOnSeg(ball.x, ball.y, piv.x, piv.y, tip.x, tip.y);
        const dx = ball.x - cp.x;
        const dy = ball.y - cp.y;
        const dist = Math.hypot(dx, dy);
        const minD = ball.r + 6.6;
        if (dist < minD && dist > 1e-4) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = cp.x + nx * minD;
          ball.y = cp.y + ny * minD;
          const lever = (0.28 + cp.t * 0.72) * L.flipLen;
          const tx = -Math.sin(ang) * angVel * lever * (side < 0 ? 1 : -1);
          const ty = Math.cos(ang) * angVel * lever;
          const rvx = ball.vx - tx;
          const rvy = ball.vy - ty;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const swingingUp = angVel < -1.1;
            const heldUp = (side < 0 ? keys.left : keys.right) && Math.abs(angVel) < 1.1;
            // Controllable cradle on inner half when held up; punchy arcade tip kick on swing!
            const bounce = swingingUp ? 0.94 : (heldUp && cp.t < 0.45 ? 0.22 : 0.46);
            ball.vx -= (1 + bounce) * vn * nx;
            ball.vy -= (1 + bounce) * vn * ny;
            if (swingingUp) {
              const tipPower = cp.t > 0.45 ? (460 + cp.t * 520) : (320 + cp.t * 360);
              ball.vy = Math.min(ball.vy, -tipPower);
              // Accurate aim spread: early inner hit shoots across/up, late outer tip aims wide into orbit/wormhole!
              ball.vx += (side < 0 ? 1 : -1) * (cp.t - 0.34) * 390;
              pb.flipperHits += 1;
              spawnSparks(cp.x, cp.y, 0xfde047, 8);
            }
          }
        }
      };
      collideFlipper(L.lPivot, lTip, curLAng, pb.lFlipVel, -1);
      collideFlipper(L.rPivot, rTip, curRAng, pb.rFlipVel, 1);

      // Drain check + Ball-Save auto-relaunch
      if (!pb.inLane && ball.y > L.ty + L.th + 14) {
        if (pb.ballSaveTimer > 0) {
          showBanner('BALL SAVED · RELAUNCHING!', 1.2);
          resetBall(L, false);
          pb.ballSaveTimer = 0;
          firePlunger(0.82);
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

    // Proactive Anti-Trap Failsafe: detects genuine positional stall (not brief bounce apexes or intentional cradles)
    const movedFromAnchor = Math.hypot(ball.x - pb.stallAnchorX, ball.y - pb.stallAnchorY);
    const cradling = (keys.left || keys.right) && ball.y > L.flipY - 42 && ball.y < L.flipY + 26;
    if (!pb.inLane && !cradling && movedFromAnchor < 4.5 && Math.hypot(ball.vx, ball.vy) < 26) {
      pb.stallSec += dt;
      if (pb.stallSec >= 0.32) {
        pb.antiTrapKicks += 1;
        pb.stallSec = 0;
        ball.vx = (L.playCx - ball.x) * 2.6 + (Math.random() - 0.5) * 180;
        ball.vy = -460;
        pb.stallAnchorX = ball.x;
        pb.stallAnchorY = ball.y;
        pb.rings.push({ x: ball.x, y: ball.y, r: 8, maxR: 38, col: 0x38bdf8, life: 0, max: 0.34 });
      }
      if (pb.stallSec >= 0.55) {
        pb.stuckFrames += 1;
        if (pb.stuckFrames > pb.maxStuckFrames) pb.maxStuckFrames = pb.stuckFrames;
      }
    } else {
      pb.stallAnchorX = ball.x;
      pb.stallAnchorY = ball.y;
      pb.stallSec = 0;
      pb.stuckFrames = 0;
    }

    pb.trail.push({ x: ball.x, y: ball.y });
    if (pb.trail.length > 20) pb.trail.shift();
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

    // Illuminated Mission Chevron Lights down center deck (lighting progressively with Mission Rank!)
    for (const ch of L.chevrons) {
      const lit = ch.rankReq <= pb.rankIdx;
      const pulse = lit ? (0.68 + 0.30 * Math.sin(pb.simTime * 5.2 - ch.rankReq * 0.7)) : 0.14;
      const col = lit ? (ch.rankReq === pb.rankIdx ? 0xf5b942 : 0x38bdf8) : 0x475569;
      dynGfx.moveTo(ch.x - 13, ch.y + 5)
        .lineTo(ch.x, ch.y - 5)
        .lineTo(ch.x + 13, ch.y + 5)
        .stroke({ color: col, width: lit ? 2.6 : 1.5, cap: 'round', join: 'round', alpha: pulse });
    }

    // Glowing Left Orbit / Ramp channel arrows + kinetic Spinner Gate
    const orbPulse = 0.45 + 0.45 * Math.sin(pb.simTime * 4.5);
    const orbCol = pb.orbitFlash > 0.1 ? 0xffffff : 0x38bdf8;
    for (let k = 0; k < 3; k++) {
      const ay = L.orbitBotY - 14 - k * 24;
      dynGfx.moveTo(L.spinnerPos.x - 6, ay + 4)
        .lineTo(L.spinnerPos.x, ay - 4)
        .lineTo(L.spinnerPos.x + 6, ay + 4)
        .stroke({ color: orbCol, width: 1.8, alpha: Math.min(1, 0.25 + orbPulse * 0.45 + pb.orbitFlash * 0.5) });
    }
    const spinScale = Math.max(0.18, Math.abs(Math.cos(pb.spinnerAngle)));
    dynGfx.roundRect(L.playLeft + 4, L.spinnerPos.y - 4 * spinScale, (L.orbitGuideX - L.playLeft) - 8, 8 * spinScale, 2)
      .fill({ color: pb.spinnerVel > 4 ? 0xfef08a : 0x7dd3fc, alpha: 0.90 })
      .stroke({ color: 0xffffff, width: 1.0, alpha: 0.85 });

    // Animated Wormhole / Hyperspace Kickout Hole
    const wh = L.wormhole;
    const whPulse = 0.5 + 0.5 * Math.sin(pb.simTime * 5.5);
    const activeGlow = pb.wormholeHold > 0 ? 1.0 : (pb.wormholeFlash * 0.8 + whPulse * 0.35);
    dynGfx.circle(wh.x, wh.y, wh.r + 5 + whPulse * 3)
      .stroke({ color: 0x38bdf8, width: 1.5, alpha: 0.25 + activeGlow * 0.45 });
    dynGfx.circle(wh.x, wh.y, wh.r)
      .fill({ color: 0x09061a, alpha: 0.95 })
      .stroke({ color: pb.wormholeHold > 0 ? 0xfef08a : 0xc084fc, width: 2.4, alpha: 0.95 });
    // Swirling accretion vortex arms
    for (let arm = 0; arm < 3; arm++) {
      const a0 = pb.simTime * (pb.wormholeHold > 0 ? 11.5 : 3.2) + (arm * Math.PI * 2) / 3;
      const ax1 = wh.x + Math.cos(a0) * (wh.r * 0.32);
      const ay1 = wh.y + Math.sin(a0) * (wh.r * 0.32);
      const ax2 = wh.x + Math.cos(a0 + 0.9) * (wh.r * 0.82);
      const ay2 = wh.y + Math.sin(a0 + 0.9) * (wh.r * 0.82);
      dynGfx.moveTo(ax1, ay1).lineTo(ax2, ay2)
        .stroke({ color: arm % 2 === 0 ? 0x38bdf8 : 0xe879f9, width: 1.8, cap: 'round', alpha: 0.78 });
    }
    dynGfx.circle(wh.x, wh.y, 4.5 + activeGlow * 2)
      .fill({ color: pb.wormholeHold > 0 ? 0xffffff : 0xa855f7, alpha: 0.92 });

    // Closed one-way top gate glow once ball enters playfield
    if (!pb.inLane) {
      dynGfx.moveTo(L.playRight, L.archCy - L.archR * 0.56)
        .lineTo(L.playRight, L.wallSplitY)
        .stroke({ color: 0x4ade80, width: 2.2, alpha: 0.78 });
    }

    // Thruster spring plunger coil + Launch Skill Shot power gauge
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

    // Illuminated Skill Shot side gauge beside plunger lane
    if (pb.inLane && !pb.gameOver) {
      const gX = L.playRight + 3.5;
      const gH = 68;
      const gTop = L.plungerRestY - gH - 18;
      dynGfx.roundRect(gX, gTop, 4.5, gH, 2).fill({ color: 0x0f172a, alpha: 0.85 });
      // Sweet spot indicator (68%..88%)
      dynGfx.rect(gX - 1, gTop + gH * 0.12, 6.5, gH * 0.20)
        .fill({ color: 0x4ade80, alpha: 0.42 });
      if (pb.plungerCharge > 0.01) {
        const fillH = gH * pb.plungerCharge;
        const gCol = pb.plungerCharge >= 0.68 && pb.plungerCharge <= 0.88 ? 0x4ade80 : (pb.plungerCharge > 0.88 ? 0xf43f5e : 0x38bdf8);
        dynGfx.roundRect(gX, gTop + gH - fillH, 4.5, fillH, 2).fill({ color: gCol, alpha: 0.96 });
      }
    }

    // Mission Rank & Multiplier + Remaining ball pips
    const rankStr = `${MISSION_RANKS[pb.rankIdx]} · ${pb.mult}x`;
    if (hudRankTxt.text !== rankStr) hudRankTxt.text = rankStr;
    for (let b = 0; b < 3; b++) {
      dynGfx.circle(L.playRight - 14 - b * 14, L.ty + 24, 4.4)
        .fill({ color: b < pb.ballsLeft ? 0xf5b942 : 0x334155, alpha: b < pb.ballsLeft ? 0.95 : 0.45 });
    }

    // S-P-A-C-E Top Rollover Lanes
    for (let i = 0; i < L.lanes.length; i++) {
      const ln = L.lanes[i];
      const lit = pb.lanesLit[i];
      dynGfx.circle(ln.x, ln.y, 11.2)
        .fill({ color: lit ? 0xf5b942 : 0x0f172a, alpha: lit ? 0.94 : 0.72 })
        .stroke({ color: lit ? 0xfef08a : 0x38bdf8, width: 1.5, alpha: lit ? 1 : 0.56 });
      laneTexts[i].tint = lit ? 0x0f1014 : 0xe2e8f0;
    }

    // 3-Bank Mission Drop-Targets
    for (const t of pb.dropTargets) {
      const col = t.down ? 0x334155 : (t.flash > 0.1 ? 0xffffff : 0xfb923c);
      dynGfx.roundRect(t.x - 2, t.y - t.h * 0.5, t.down ? 3.5 : 7.0, t.h, 3)
        .fill({ color: col, alpha: t.down ? 0.35 : 0.96 })
        .stroke({ color: t.down ? 0x475569 : 0xfef08a, width: 1.0, alpha: t.down ? 0.3 : 0.9 });
    }

    // Flush Angled Neon Slingshots with Steel Posts
    const drawSling = (pts, flash, col) => {
      const flat = [pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y];
      dynGfx.poly(flat)
        .fill({ color: col, alpha: 0.14 + flash * 0.44 })
        .stroke({ color: flash > 0.1 ? 0xffffff : col, width: 2.2 + flash * 1.4, alpha: 0.92 });
      for (const pt of pts) {
        dynGfx.circle(pt.x, pt.y, 3.2).fill({ color: 0xe2e8f0, alpha: 0.92 });
      }
    };
    drawSling(L.slingL, pb.slingsFlash[0], 0x38bdf8);
    drawSling(L.slingR, pb.slingsFlash[1], 0xc084fc);

    // Triangular 3+1 Pop-Bumpers with Metallic Steel Caps & Glowing Plasma Skirts
    for (const b of pb.bumpers) {
      const tier = BUMPER_TIERS[b.tier];
      const rad = b.r + b.flash * 4.5;
      // Outer glowing plasma hex skirt
      dynGfx.poly(hexVerts(b.x, b.y, rad, false))
        .fill({ color: b.flash > 0.12 ? 0xffffff : tier.col, alpha: 0.28 + b.flash * 0.52 })
        .stroke({ color: b.flash > 0.12 ? 0xffffff : tier.rim, width: 2.4 + b.flash * 1.4, alpha: 0.96 });
      // Brushed metallic steel bumper cap ring
      dynGfx.circle(b.x, b.y, rad * 0.62)
        .fill({ color: 0x1e293b, alpha: 0.96 })
        .stroke({ color: 0xe2e8f0, width: 2.2, alpha: 0.92 });
      // Inner luminous jewel core + specular glint
      dynGfx.circle(b.x, b.y, rad * 0.32)
        .fill({ color: b.flash > 0.12 ? 0xffffff : tier.col, alpha: 0.95 });
      dynGfx.circle(b.x - rad * 0.16, b.y - rad * 0.16, rad * 0.11)
        .fill({ color: 0xffffff, alpha: 0.85 });
    }

    // Ball-Save Green Hex Shield between flippers
    if (pb.ballSaveTimer > 0 && !pb.gameOver) {
      const blink = pb.ballSaveTimer > 1.8 || (Math.floor(pb.ballSaveTimer * 8) % 2 === 0);
      if (blink) {
        dynGfx.poly(hexVerts(L.ballSavePos.x, L.ballSavePos.y, 13, false))
          .fill({ color: 0x22c55e, alpha: 0.32 })
          .stroke({ color: 0x4ade80, width: 1.8, alpha: 0.95 });
        saveTxt.visible = true;
      } else {
        saveTxt.visible = false;
      }
    } else {
      saveTxt.visible = false;
    }

    // Radial Shockwave Rings
    for (const rg of pb.rings) {
      const u = rg.life / rg.max;
      const rr = rg.r + (rg.maxR - rg.r) * (1 - Math.pow(1 - u, 2.2));
      dynGfx.circle(rg.x, rg.y, Math.max(1, rr))
        .stroke({ color: rg.col, width: 2.3 * (1 - u * 0.55), alpha: (1 - u) * 0.90 });
    }

    // Metallic Swept-Capsule Flippers with Gold Core Inlay
    const drawFlipper = (piv, ang, side) => {
      const tx = piv.x + (side < 0 ? Math.cos(ang) : -Math.cos(ang)) * L.flipLen;
      const ty = piv.y + Math.sin(ang) * L.flipLen;
      dynGfx.moveTo(piv.x, piv.y).lineTo(tx, ty)
        .stroke({ color: 0xcbd5e1, width: 13.5, cap: 'round', alpha: 0.95 });
      dynGfx.moveTo(piv.x, piv.y).lineTo(tx, ty)
        .stroke({ color: 0xf5b942, width: 8.5, cap: 'round', alpha: 0.96 });
      dynGfx.moveTo(piv.x, piv.y).lineTo(tx, ty)
        .stroke({ color: 0xfffbeb, width: 3.0, cap: 'round', alpha: 0.95 });
      dynGfx.circle(piv.x, piv.y, 5.5).fill({ color: 0x0f172a, alpha: 0.96 })
        .stroke({ color: 0xe2e8f0, width: 1.8 });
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
    const holdShrink = pb.wormholeHold > 0 ? (0.45 + 0.30 * Math.abs(Math.sin(pb.simTime * 18))) : 0.76;
    ballSprite.scale.set(holdShrink);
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
        w: 248,
        h: 86,
        title: `MISSION COMPLETE · ${MISSION_RANKS[pb.rankIdx]}`,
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
      rank: MISSION_RANKS[pb.rankIdx],
      mult: pb.mult,
      bumperHits: pb.bumperHits,
      laneHits: pb.laneHits,
      targetHits: pb.targetHits,
      flipperHits: pb.flipperHits,
      wormholeHits: pb.wormholeHits,
      orbitHits: pb.orbitHits,
      antiTrapKicks: pb.antiTrapKicks,
      stuckFrames: pb.stuckFrames,
      maxStuckFrames: pb.maxStuckFrames,
      score: pb.score,
      ballsLeft: pb.ballsLeft,
    }),
  };
}
