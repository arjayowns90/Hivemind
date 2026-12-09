// HiveMind v3.7 — Flappy Bee (100% Native PixiJS v8 WebGL2 — ZERO CPU 2D Overlay, ZERO Snow!)
// Benchmark: Original Flappy Bird
// Full-area sunlit twilight parallax skyline, glossy golden honeycomb pipe gates, animated logo-matched flapping Bee sprite
// pitching cleanly with vertical velocity, glowing golden pollen trails, collectible Nectar Rings (+3),
// and Bronze/Silver/Gold/Platinum medal card on game over!

import { Container, Graphics, Sprite, Text } from 'pixi.js';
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

  const skySprite = new Sprite(textures.twilightSky);
  const sunOuter = new Sprite(textures.softDot);
  const sunMid = new Sprite(textures.softDot);
  const sunCore = new Sprite(textures.softDot);
  sunOuter.anchor.set(0.5);
  sunMid.anchor.set(0.5);
  sunCore.anchor.set(0.5);
  const parallaxGfx = new Graphics();
  const pipeGfx = new Graphics();
  const fxLayer = new Container();
  const textLayer = new Container();
  root.addChild(skySprite, sunOuter, sunMid, sunCore, parallaxGfx, pipeGfx, fxLayer, textLayer);

  const cloudPool = createSpritePool(fxLayer, textures.softDot, 18);
  const ringPool = createSpritePool(fxLayer, textures.nectarRing, 10);
  const pollenPool = createSpritePool(fxLayer, textures.softDot, 72);
  const beeSprite = new Sprite(textures.beeUp);
  beeSprite.anchor.set(0.5);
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
    // Smooth GPU-stretched twilight gradient sky (0.01ms GPU cost, ZERO banded rectangles!)
    skySprite.position.set(0, 0);
    skySprite.width = W;
    skySprite.height = H;
    skySprite.alpha = 0.96;

    // Soft radial golden setting sun on right horizon using pre-baked softDot GPU sprites
    const sx = W * 0.76;
    const sy = H * 0.72;
    sunOuter.position.set(sx, sy);
    sunOuter.scale.set(9.2);
    sunOuter.tint = 0xf59e0b;
    sunOuter.alpha = 0.30;

    sunMid.position.set(sx, sy);
    sunMid.scale.set(4.8);
    sunMid.tint = 0xfde047;
    sunMid.alpha = 0.44;

    sunCore.position.set(sx, sy);
    sunCore.scale.set(2.1);
    sunCore.tint = 0xfffbeb;
    sunCore.alpha = 0.88;
  }

  function init(w, h) {
    W = w || W || 740;
    H = h || H || 720;
    flp.started = false;
    flp.dead = false;
    flp.score = 0;
    flp.beeX = clamp(W * 0.28, 108, 220);
    flp.beeY = Math.max(140, H * 0.44);
    flp.vy = 0;
    flp.pillars.length = 0;
    flp.pollen.length = 0;
    flp.spawnDist = 210;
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
    const floorY = H - 64;
    const ceilY = 18;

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
      return;
    }
    if (flp.dead) return;

    const speed = Math.min(285, 178 + flp.score * 3.4);
    flp.scrollX += speed * dt;
    flp.vy += 940 * dt;
    flp.beeY += flp.vy * dt;

    if (Math.random() < 0.48 && flp.pollen.length < 68) {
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

    flp.spawnDist -= speed * dt;
    if (flp.spawnDist <= 0) {
      const gap = Math.max(134, 176 - flp.score * 1.1);
      const minCenter = ceilY + 76 + gap * 0.5;
      const maxCenter = Math.max(minCenter + 12, floorY - 76 - gap * 0.5);
      const gapY = minCenter + Math.random() * (maxCenter - minCenter);
      const hasRing = Math.random() < 0.72;
      const ringOff = (Math.random() - 0.5) * (gap * 0.32);
      flp.pillars.push({
        x: W + 48,
        w: 58,
        gapY,
        gap,
        passed: false,
        ring: hasRing ? { xOff: 29, y: gapY + ringOff, taken: false, phase: Math.random() * 6.28 } : null,
      });
      flp.spawnDist = 252;
    }

    const r = 9.0; // crisp forgiving hitbox!
    if (flp.beeY < ceilY + r || flp.beeY > floorY - r) {
      flp.dead = true;
      onHudDirty?.();
      return;
    }

    for (let i = flp.pillars.length - 1; i >= 0; i--) {
      const pil = flp.pillars[i];
      pil.x -= speed * dt;

      // Collectible Bonus Nectar Ring (+3) suspended inside gap!
      if (pil.ring && !pil.ring.taken) {
        const rx = pil.x + pil.ring.xOff;
        const ry = pil.ring.y + Math.sin(flp.wingT * 4.2 + pil.ring.phase) * 7;
        if (Math.hypot(flp.beeX - rx, flp.beeY - ry) < 24) {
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

      if (pil.x + pil.w < -54) flp.pillars.splice(i, 1);
    }
  }

  function render() {
    const sig = `${W}:${H}`;
    if (sig !== skySig) {
      skySig = sig;
      rebuildSky();
    }

    const floorY = H - 64;

    // Drifting parallax twilight clouds
    cloudPool.begin();
    for (const c of flp.clouds) {
      cloudPool.alloc(c.x, c.y, c.sx, c.sy, 0xfef3c7, 0.16);
    }
    cloudPool.end();

    // Parallax city skyline silhouettes + rolling ground strip
    parallaxGfx.clear();
    const farOff = -(flp.scrollX * 0.18) % 96;
    for (let x = farOff - 96; x < W + 96; x += 96) {
      const h1 = 64 + Math.abs(Math.sin(x * 0.013) * 58);
      parallaxGfx.rect(x, floorY - h1, 66, h1).fill({ color: 0x1e2640, alpha: 0.62 });
      parallaxGfx.rect(x + 68, floorY - h1 * 0.72, 24, h1 * 0.72).fill({ color: 0x161d33, alpha: 0.70 });
    }
    // Ground floor rail with moving chevron stripes
    parallaxGfx.rect(0, floorY, W, H - floorY).fill({ color: 0x1a1510, alpha: 0.94 });
    parallaxGfx.rect(0, floorY, W, 5).fill({ color: 0xf5b942, alpha: 0.92 });
    const stripeOff = -(flp.scrollX % 28);
    for (let x = stripeOff - 28; x < W + 28; x += 28) {
      parallaxGfx.moveTo(x, floorY + 5).lineTo(x - 10, floorY + 18)
        .stroke({ color: 0xd97706, width: 3.5, alpha: 0.45 });
    }

    // Glossy Golden Honeycomb Pipe Gates + Collectible Nectar Rings (+3)
    pipeGfx.clear();
    ringPool.begin();
    for (const pil of flp.pillars) {
      const topH = Math.max(0, pil.gapY - pil.gap * 0.5);
      const botY = pil.gapY + pil.gap * 0.5;
      const botH = Math.max(0, floorY - botY);
      const drawPipe = (y, h, isTop) => {
        if (h <= 2) return;
        pipeGfx.roundRect(pil.x, y, pil.w, h, 8)
          .fill({ color: 0xd97706, alpha: 0.82 })
          .stroke({ color: 0xfde047, width: 2.0, alpha: 0.95 });
        // Left glossy highlight rib + subtle horizontal honeycomb ribs
        pipeGfx.rect(pil.x + 7, y + 4, 8, Math.max(0, h - 8))
          .fill({ color: 0xfef08a, alpha: 0.34 });
        for (let hy = y + 22; hy < y + h - 14; hy += 22) {
          pipeGfx.moveTo(pil.x + 4, hy).lineTo(pil.x + pil.w - 4, hy)
            .stroke({ color: 0x78350f, width: 1.2, alpha: 0.45 });
        }
        // Gleaming flanged lip cap
        const capY = isTop ? (y + h - 13) : y;
        pipeGfx.roundRect(pil.x - 4, capY, pil.w + 8, 13, 4)
          .fill({ color: 0xf5b942, alpha: 0.96 })
          .stroke({ color: 0xfffbeb, width: 1.4, alpha: 0.85 });
      };
      drawPipe(0, topH, true);
      drawPipe(botY, botH, false);

      if (pil.ring && !pil.ring.taken) {
        const rx = pil.x + pil.ring.xOff;
        const ry = pil.ring.y + Math.sin(flp.wingT * 4.2 + pil.ring.phase) * 7;
        const pulse = 0.72 + 0.10 * Math.sin(flp.wingT * 6 + pil.ring.phase);
        ringPool.alloc(rx, ry, pulse, pulse, 0xffffff, 0.96, flp.wingT * 1.4);
      }
    }
    ringPool.end();

    // Pollen GPU sprites
    pollenPool.begin();
    for (const p of flp.pollen) {
      const a = clamp(1 - p.life / p.max, 0, 1);
      pollenPool.alloc(p.x, p.y, p.r * a, p.r * a, p.col, a * 0.90);
    }
    pollenPool.end();

    // Animated logo-matched Flappy Bee Sprite pitching cleanly with velocity!
    const wingUp = Math.sin(flp.wingT * 30) > 0;
    const tex = wingUp ? textures.beeUp : textures.beeDown;
    if (beeSprite.texture !== tex) beeSprite.texture = tex;
    beeSprite.position.set(flp.beeX, flp.beeY);
    beeSprite.rotation = clamp(flp.vy / 480, -0.52, 0.78);
    beeSprite.scale.set(0.76);

    // Big arcade score counter at top-center
    const scoreStr = String(flp.score);
    if (scoreBigTxt.text !== scoreStr) scoreBigTxt.text = scoreStr;
    scoreBigTxt.position.set(W * 0.5, 48);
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
  };
}
