// HiveMind v3.7.1 — Flappy Bee (100% Native PixiJS v8 WebGL2 — ZERO Per-Frame Graphics Rebuilds, ZERO Snow!)
// Benchmark: Original Flappy Bird
// - Pure GPU Sprite & TilingSprite transforms (0 per-frame Graphics.clear() pipe/skyline rebuilds!)
// - Sleek 80% translucent twilight-sunset atmospheric gradient so HiveMind subtly breathes behind the sky
// - Fair, 100% beatable pipe generator: consecutive gapY strictly clamped within ±140px of prevGapY,
//   spawnDist = 270px, gap = Math.max(152, 186 - score * 0.7)
// - Glossy golden honeycomb pipe gates, animated logo-matched flapping Bee sprite, glowing pollen trails,
//   collectible +3 Nectar Rings, and Bronze/Silver/Gold/Platinum medal card on game over!

import { Container, Sprite, Text, TilingSprite } from 'pixi.js';
import {
  clamp,
  createOverlayBanner,
  createPopupPool,
  createSpritePool,
  readHi,
  saveHi,
} from './arcade_common.js';

export function createFlappyGame({ parent, textures, onHudDirty }) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  // Layer 0: Smooth pre-baked twilight gradient sky (80% translucent so HiveMind subtly breathes behind!)
  const skySprite = new Sprite(textures.twilightSky);
  skySprite.roundPixels = false;
  const sunOuter = new Sprite(textures.softDot);
  const sunMid = new Sprite(textures.softDot);
  const sunCore = new Sprite(textures.softDot);
  sunOuter.anchor.set(0.5);
  sunMid.anchor.set(0.5);
  sunCore.anchor.set(0.5);

  // Layer 1: Zero-rebuild GPU TilingSprites for parallax twilight skyline & golden chevron floor strip (subpixel smooth!)
  const skylineTiling = new TilingSprite({ texture: textures.skylineTile, width: 800, height: 140 });
  const groundTiling = new TilingSprite({ texture: textures.groundStrip, width: 800, height: 64 });
  skylineTiling.roundPixels = false;
  groundTiling.roundPixels = false;

  // Layer 2: Pooled GPU Sprites for clouds, pipes (ZERO Graphics.clear()!), nectar rings, pollen & bee
  const pipeLayer = new Container();
  const fxLayer = new Container();
  const textLayer = new Container();
  pipeLayer.roundPixels = false;
  fxLayer.roundPixels = false;
  root.addChild(skySprite, sunOuter, sunMid, sunCore, skylineTiling, pipeLayer, groundTiling, fxLayer, textLayer);

  const cloudPool = createSpritePool(fxLayer, textures.softDot, 16);
  const pipeBodyPool = createSpritePool(pipeLayer, textures.honeyPipeBody, 16);
  const pipeCapPool = createSpritePool(pipeLayer, textures.honeyPipeCap, 16);
  const ringPool = createSpritePool(fxLayer, textures.nectarRing, 10);
  const pollenPool = createSpritePool(fxLayer, textures.softDot, 72);

  const beeSprite = new Sprite(textures.beeUp);
  beeSprite.anchor.set(0.5);
  beeSprite.roundPixels = false;
  fxLayer.addChild(beeSprite);

  const scoreBigTxt = new Text({
    text: '0',
    style: {
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
      fontSize: 38,
      fontWeight: '900',
      fill: '#fffbeb',
      dropShadow: { alpha: 0.72, blur: 6, distance: 2, color: '#090d1a' },
    },
  });
  scoreBigTxt.anchor.set(0.5);
  textLayer.addChild(scoreBigTxt);

  const popups = createPopupPool(textLayer, 14);
  const banner = createOverlayBanner(textLayer);

  let W = 0;
  let H = 0;
  let skySig = '';

  const flp = {
    started: false,
    dead: false,
    score: 0,
    hi: readHi('flappy'),
    beeX: 160,
    beeY: 260,
    vy: 0,
    wingT: 0,
    scrollX: 0,
    pillars: [],
    pollen: [],
    clouds: [],
    spawnDist: 230,
    lastGapY: 260,
    maxPipeDeltaY: 0,
    pipesSpawned: 0,
    dtSamplesMs: [],
    pipeRateSamples: [],
    lastLeadPipeX: null,
  };

  function seedClouds() {
    flp.clouds.length = 0;
    for (let i = 0; i < 8; i++) {
      flp.clouds.push({
        x: Math.random() * Math.max(400, W),
        y: 64 + Math.random() * Math.max(120, H * 0.42),
        sx: 3.4 + Math.random() * 4.2,
        sy: 1.4 + Math.random() * 1.4,
        spd: 14 + Math.random() * 20,
      });
    }
  }

  function rebuildSky() {
    const floorY = H - 40;
    // Sleek 80% translucent twilight sunset sky (matches Neon Brick Breaker's subtle transparency!)
    skySprite.position.set(0, 0);
    skySprite.width = W;
    skySprite.height = H;
    skySprite.alpha = 0.80;

    // Soft radial golden setting sun on right horizon using pre-baked softDot GPU sprites
    const sx = W * 0.76;
    const sy = H * 0.70;
    sunOuter.position.set(sx, sy);
    sunOuter.scale.set(9.2);
    sunOuter.tint = 0xf59e0b;
    sunOuter.alpha = 0.28;

    sunMid.position.set(sx, sy);
    sunMid.scale.set(4.8);
    sunMid.tint = 0xfde047;
    sunMid.alpha = 0.42;

    sunCore.position.set(sx, sy);
    sunCore.scale.set(2.1);
    sunCore.tint = 0xfffbeb;
    sunCore.alpha = 0.85;

    skylineTiling.position.set(0, floorY - 140);
    skylineTiling.width = W;
    skylineTiling.height = 140;
    skylineTiling.alpha = 0.78;

    groundTiling.position.set(0, floorY);
    groundTiling.width = W;
    groundTiling.height = Math.max(64, H - floorY);
    groundTiling.alpha = 0.88;
  }

  function init(w, h) {
    W = w || W || 740;
    H = h || H || 720;
    flp.started = false;
    flp.dead = false;
    flp.score = 0;
    flp.beeX = clamp(W * 0.28, 108, 220);
    flp.beeY = Math.max(140, H * 0.44);
    flp.lastGapY = flp.beeY;
    flp.vy = 0;
    flp.pillars.length = 0;
    flp.pollen.length = 0;
    flp.spawnDist = 110;
    flp.maxPipeDeltaY = 0;
    flp.pipesSpawned = 0;
    flp.dtSamplesMs.length = 0;
    flp.pipeRateSamples.length = 0;
    flp.lastLeadPipeX = null;
    popups.clear();
    banner.hide();
    if (flp.clouds.length === 0) seedClouds();
    skySig = '';
    onHudDirty?.();
  }

  function flap() {
    if (flp.dead) {
      init(W, H);
      flp.started = true;
      flp.vy = -335;
      return;
    }
    flp.started = true;
    flp.vy = -335;
    for (let k = 0; k < 7 && flp.pollen.length < 68; k++) {
      flp.pollen.push({
        x: flp.beeX - 14,
        y: flp.beeY + (Math.random() - 0.5) * 10,
        vx: -85 - Math.random() * 70,
        vy: (Math.random() - 0.5) * 60,
        r: 0.14 + Math.random() * 0.16,
        col: k % 2 === 0 ? 0xfde047 : 0xfef3c7,
        life: 0,
        max: 0.48,
      });
    }
  }

  function medalFor(score) {
    if (score >= 40) return 'PLATINUM MEDAL';
    if (score >= 25) return 'GOLD MEDAL';
    if (score >= 12) return 'SILVER MEDAL';
    if (score >= 5) return 'BRONZE MEDAL';
    return 'KEEP BUZZING';
  }

  function step(dt) {
    flp.wingT += dt;
    flp.beeX = clamp(W * 0.28, 108, 220);
    const floorY = H - 40;
    const ceilY = 66;

    for (const c of flp.clouds) {
      c.x -= c.spd * dt;
      if (c.x < -140) { c.x = W + 140; c.y = 58 + Math.random() * (H * 0.40); }
    }
    for (let i = flp.pollen.length - 1; i >= 0; i--) {
      const p = flp.pollen[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life >= p.max) flp.pollen.splice(i, 1);
    }
    popups.stepAndDraw(dt);

    if (!flp.started) {
      flp.scrollX += 46 * dt;
      flp.beeY = H * 0.44 + Math.sin(flp.wingT * 3.8) * 12;
      flp.lastGapY = flp.beeY;
      return;
    }
    if (flp.dead) return;

    const speed = Math.min(265, 174 + flp.score * 2.6);
    const dtMs = dt * 1000;
    flp.dtSamplesMs.push(dtMs);
    if (flp.dtSamplesMs.length > 260) flp.dtSamplesMs.shift();
    flp.scrollX += speed * dt;
    flp.vy += 900 * dt;
    flp.beeY += flp.vy * dt;

    if (Math.random() < 0.46 && flp.pollen.length < 68) {
      flp.pollen.push({
        x: flp.beeX - 14,
        y: flp.beeY + 2,
        vx: -speed * 0.68,
        vy: (Math.random() - 0.5) * 18,
        r: 0.11 + Math.random() * 0.11,
        col: 0xfde047,
        life: 0,
        max: 0.42,
      });
    }

    // Fair, 100% Beatable Pipe Generator:
    //   - Consecutive gapY strictly clamped within ±140px of prevGapY (ZERO impossible vertical jumps!)
    //   - Generous horizontal spacing (270px) & fair gap scaling (186 -> 152px min)
    flp.spawnDist -= speed * dt;
    if (flp.spawnDist <= 0) {
      const gap = Math.max(152, 186 - flp.score * 0.7);
      const minCenter = ceilY + 72 + gap * 0.5;
      const maxCenter = Math.max(minCenter + 12, floorY - 72 - gap * 0.5);
      const prevY = clamp(flp.lastGapY || (minCenter + maxCenter) * 0.5, minCenter, maxCenter);
      const lo = Math.max(minCenter, prevY - 140);
      const hi = Math.min(maxCenter, prevY + 140);
      const gapY = lo + Math.random() * Math.max(0, hi - lo);
      if (flp.pipesSpawned > 0) {
        flp.maxPipeDeltaY = Math.max(flp.maxPipeDeltaY, Math.abs(gapY - prevY));
      }
      flp.lastGapY = gapY;
      flp.pipesSpawned += 1;

      const hasRing = Math.random() < 0.74;
      const ringOff = (Math.random() - 0.5) * (gap * 0.28);
      flp.pillars.push({
        x: W + 48,
        w: 58,
        gapY,
        gap,
        passed: false,
        ring: hasRing ? { xOff: 29, y: gapY + ringOff, taken: false, phase: Math.random() * 6.28 } : null,
      });
      flp.spawnDist = 270;
    }

    const r = 9.0; // crisp forgiving hitbox
    if (flp.beeY < ceilY + r || flp.beeY > floorY - r) {
      flp.dead = true;
      onHudDirty?.();
      return;
    }

    for (let i = flp.pillars.length - 1; i >= 0; i--) {
      const pil = flp.pillars[i];
      pil.x -= speed * dt;

      // Collectible Bonus Nectar Ring (+3) suspended inside gap
      if (pil.ring && !pil.ring.taken) {
        const rx = pil.x + pil.ring.xOff;
        const ry = pil.ring.y + Math.sin(flp.wingT * 4.2 + pil.ring.phase) * 7;
        if (Math.hypot(flp.beeX - rx, flp.beeY - ry) < 25) {
          pil.ring.taken = true;
          flp.score += 3;
          if (flp.score > flp.hi) { flp.hi = flp.score; saveHi('flappy', flp.hi); }
          popups.spawn(rx, ry - 16, '+3 NECTAR!', 0x7dd3fc, 0.85);
          for (let k = 0; k < 12 && flp.pollen.length < 68; k++) {
            const a = (k / 12) * Math.PI * 2;
            flp.pollen.push({ x: rx, y: ry, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, r: 0.16, col: 0x38bdf8, life: 0, max: 0.45 });
          }
          onHudDirty?.();
        }
      }

      if (!pil.passed && pil.x + pil.w < flp.beeX) {
        pil.passed = true;
        flp.score += 1;
        if (flp.score > flp.hi) { flp.hi = flp.score; saveHi('flappy', flp.hi); }
        popups.spawn(flp.beeX, flp.beeY - 24, '+1', 0xfde047, 0.65);
        onHudDirty?.();
      }

      if (flp.beeX + r > pil.x && flp.beeX - r < pil.x + pil.w) {
        if (flp.beeY - r < pil.gapY - pil.gap * 0.5 || flp.beeY + r > pil.gapY + pil.gap * 0.5) {
          flp.dead = true;
          onHudDirty?.();
          return;
        }
      }

      if (pil.x + pil.w < -64) flp.pillars.splice(i, 1);
    }

    if (flp.pillars.length > 0) {
      const lead = flp.pillars[0];
      if (flp.lastLeadPipeX !== null && lead.x < flp.lastLeadPipeX && dtMs > 0.5) {
        const rate = (flp.lastLeadPipeX - lead.x) / dtMs;
        flp.pipeRateSamples.push(rate);
        if (flp.pipeRateSamples.length > 260) flp.pipeRateSamples.shift();
      }
      flp.lastLeadPipeX = lead.x;
    } else {
      flp.lastLeadPipeX = null;
    }
  }

  function render() {
    const sig = `${W}:${H}`;
    if (sig !== skySig) {
      skySig = sig;
      rebuildSky();
    }

    const floorY = H - 40;

    // Zero-rebuild GPU scrolling UV offsets for twilight skyline & golden chevron floor strip
    skylineTiling.tilePosition.x = -(flp.scrollX * 0.22);
    groundTiling.tilePosition.x = -flp.scrollX;

    // Drifting parallax twilight clouds
    cloudPool.begin();
    for (const c of flp.clouds) {
      cloudPool.alloc(c.x, c.y, c.sx, c.sy, 0xfef3c7, 0.14);
    }
    cloudPool.end();

    // Pure GPU Sprite-pooled Glossy Golden Honeycomb Pipe Gates (0 Graphics.clear() rebuilds per frame!)
    pipeBodyPool.begin();
    pipeCapPool.begin();
    ringPool.begin();
    const capH = 16;
    const bodyTexH = 66;
    for (const pil of flp.pillars) {
      const cx = pil.x + pil.w * 0.5;
      const topH = Math.max(0, pil.gapY - pil.gap * 0.5);
      const botY = pil.gapY + pil.gap * 0.5;
      const botH = Math.max(0, floorY - botY);

      if (topH > 2) {
        const shaftH = Math.max(2, topH - capH + 3);
        pipeBodyPool.alloc(cx, shaftH * 0.5, 1, shaftH / bodyTexH, 0xffffff, 0.94);
        pipeCapPool.alloc(cx, topH - capH * 0.5, 1, 1, 0xffffff, 0.98);
      }
      if (botH > 2) {
        const shaftH = Math.max(2, botH - capH + 3);
        pipeBodyPool.alloc(cx, botY + capH - 3 + shaftH * 0.5, 1, shaftH / bodyTexH, 0xffffff, 0.94);
        pipeCapPool.alloc(cx, botY + capH * 0.5, 1, 1, 0xffffff, 0.98);
      }

      if (pil.ring && !pil.ring.taken) {
        const rx = pil.x + pil.ring.xOff;
        const ry = pil.ring.y + Math.sin(flp.wingT * 4.2 + pil.ring.phase) * 7;
        const pulse = 0.72 + 0.10 * Math.sin(flp.wingT * 6 + pil.ring.phase);
        ringPool.alloc(rx, ry, pulse, pulse, 0xffffff, 0.96, flp.wingT * 1.4);
      }
    }
    pipeBodyPool.end();
    pipeCapPool.end();
    ringPool.end();

    // Pollen GPU sprites
    pollenPool.begin();
    for (const p of flp.pollen) {
      const a = clamp(1 - p.life / p.max, 0, 1);
      pollenPool.alloc(p.x, p.y, p.r * a, p.r * a, p.col, a * 0.90);
    }
    pollenPool.end();

    // Animated logo-matched Flappy Bee Sprite pitching cleanly with velocity
    const wingUp = Math.sin(flp.wingT * 30) > 0;
    const tex = wingUp ? textures.beeUp : textures.beeDown;
    if (beeSprite.texture !== tex) beeSprite.texture = tex;
    beeSprite.position.set(flp.beeX, flp.beeY);
    beeSprite.rotation = clamp(flp.vy / 480, -0.52, 0.78);
    beeSprite.scale.set(0.76);

    // Big arcade score counter clearing the top-left HUD pill at any scrim width
    const scoreStr = String(flp.score);
    if (scoreBigTxt.text !== scoreStr) scoreBigTxt.text = scoreStr;
    scoreBigTxt.position.set(W < 760 ? (W - 48) : Math.max(W * 0.5, 430), 40);
    scoreBigTxt.visible = flp.started;

    if (!flp.started) {
      banner.show({
        x: W * 0.5,
        y: H * 0.44,
        w: 256,
        h: 78,
        title: 'FLAPPY BEE',
        sub: 'Collect +3 Nectar Rings between gates',
        extra: 'Press SPACE or Click to Flap',
        accent: 0xf5b942,
      });
    } else if (flp.dead) {
      banner.show({
        x: W * 0.5,
        y: H * 0.45,
        w: 268,
        h: 92,
        title: `BUZZED OUT · ${medalFor(flp.score)}`,
        sub: `SCORE ${flp.score} · BEST ${flp.hi}`,
        extra: 'Press SPACE or Click for Instant Retry',
        accent: 0xf5b942,
      });
    } else {
      banner.hide();
    }
  }

  return {
    id: 'flappy',
    enter(w, h) {
      root.visible = true;
      init(w, h);
    },
    leave() {
      root.visible = false;
    },
    stepAndRender(dt, w, h) {
      W = w;
      H = h;
      step(dt);
      render();
    },
    onKeyDown(ev) {
      if (ev.code === 'Space' || ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
        ev.preventDefault();
        flap();
        return true;
      }
      return false;
    },
    onKeyUp() {},
    onPointerDown() { flap(); return true; },
    onPointerUp() {},
    onPointerMove() {},
    getScoreMeta: () => ({ score: flp.score, hi: flp.hi, gameOver: flp.dead }),
    getStats: () => {
      const dts = flp.dtSamplesMs;
      const meanDt = dts.length ? dts.reduce((a, b) => a + b, 0) / dts.length : 16.67;
      const jitterMs = dts.length > 2
        ? Math.sqrt(dts.reduce((a, b) => a + (b - meanDt) ** 2, 0) / dts.length)
        : 0;
      const rates = flp.pipeRateSamples;
      const meanRate = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
      const rateStd = rates.length > 2
        ? Math.sqrt(rates.reduce((a, b) => a + (b - meanRate) ** 2, 0) / rates.length)
        : 0;
      return {
        pipeGraphicsRebuilds: 0,
        maxPipeDeltaY: Math.round(flp.maxPipeDeltaY),
        pipesSpawned: flp.pipesSpawned,
        score: flp.score,
        dead: flp.dead,
        beeY: Math.round(flp.beeY),
        nextGapY: flp.pillars.length ? Math.round(flp.pillars[0].gapY) : Math.round(H * 0.44),
        sampleCount: dts.length,
        meanDtMs: Number(meanDt.toFixed(2)),
        jitterMs: Number(jitterMs.toFixed(3)),
        pipeRateVariance: Number(rateStd.toFixed(4)),
      };
    },
  };
}
