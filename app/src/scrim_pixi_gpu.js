// PixiJS layers for the seasonal scrim, critters, and arcade.
import 'pixi.js/unsafe-eval';
import {
  CanvasSource,
  Container,
  Geometry,
  Graphics,
  Mesh,
  Shader,
  State,
  Texture,
  UniformGroup,
  WebGLRenderer,
} from 'pixi.js';

function makeCanvasTexture(w, h, paintFn, scaleMode = 'linear') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) paintFn(g, w, h);
  const src = new CanvasSource({ resource: c, resolution: 1, autoDensity: false, scaleMode });
  return new Texture({ source: src });
}

function bakeCoreTextures() {
  // 1. Soft radial glow bokeh/pollen/boid/firefly texture (uploaded ONCE -> tintable for 500+ sprites at ~0.1ms!)
  const softDot = makeCanvasTexture(32, 32, (g, w, h) => {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rad = g.createRadialGradient(cx, cy, 0.5, cx, cy, cx);
    rad.addColorStop(0.0, 'rgba(255,255,255,1)');
    rad.addColorStop(0.32, 'rgba(255,255,255,0.78)');
    rad.addColorStop(0.68, 'rgba(255,255,255,0.22)');
    rad.addColorStop(1.0, 'rgba(255,255,255,0)');
    g.fillStyle = rad;
    g.fillRect(0, 0, w, h);
  });

  // 2. Crisp snow / spark particle circle
  const crispDot = makeCanvasTexture(20, 20, (g, w, h) => {
    const cx = w * 0.5;
    const rad = g.createRadialGradient(cx, cx, 1, cx, cx, cx - 1);
    rad.addColorStop(0.0, 'rgba(255,255,255,1)');
    rad.addColorStop(0.72, 'rgba(255,255,255,0.92)');
    rad.addColorStop(1.0, 'rgba(255,255,255,0)');
    g.fillStyle = rad;
    g.fillRect(0, 0, w, h);
  });

  // 3. Pointed autumn leaf / sakura petal sprite (tintable + rotatable!)
  const leaf = makeCanvasTexture(32, 20, (g) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(2, 10);
    g.quadraticCurveTo(16, 1, 30, 10);
    g.quadraticCurveTo(16, 19, 2, 10);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(4, 10);
    g.lineTo(27, 10);
    g.stroke();
  });

  // 4. Glossy luminous Pinball / Breakout sphere with built-in golden halo!
  const ball = makeCanvasTexture(56, 56, (g, w, h) => {
    const cx = w * 0.5;
    const halo = g.createRadialGradient(cx, cx, 4, cx, cx, cx);
    halo.addColorStop(0.0, 'rgba(255,251,235,1)');
    halo.addColorStop(0.28, 'rgba(253,224,71,0.94)');
    halo.addColorStop(0.42, 'rgba(245,185,66,0.52)');
    halo.addColorStop(0.72, 'rgba(245,185,66,0.14)');
    halo.addColorStop(1.0, 'rgba(245,185,66,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, w, h);

    g.fillStyle = '#fffbeb';
    g.beginPath();
    g.arc(cx, cx, 10, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#f5b942';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(cx - 3.2, cx - 3.2, 3.2, 0, Math.PI * 2);
    g.fill();
  });

  // 5. Collectible glowing Nectar Ring (+3) for elevated Flappy Bee!
  const nectarRing = makeCanvasTexture(52, 52, (g, w, h) => {
    const cx = w * 0.5;
    const glow = g.createRadialGradient(cx, cx, 8, cx, cx, cx);
    glow.addColorStop(0.0, 'rgba(253,224,71,0.0)');
    glow.addColorStop(0.45, 'rgba(253,224,71,0.34)');
    glow.addColorStop(0.72, 'rgba(56,189,248,0.22)');
    glow.addColorStop(1.0, 'rgba(56,189,248,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    g.strokeStyle = '#fde047';
    g.lineWidth = 3.2;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const x = cx + Math.cos(a) * 14.5;
      const y = cx + Math.sin(a) * 14.5;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.stroke();

    g.strokeStyle = '#fffbeb';
    g.lineWidth = 1.4;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const x = cx + Math.cos(a) * 11;
      const y = cx + Math.sin(a) * 11;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.stroke();
  });

  // 6. Logo-matched Flappy HiveMind Bee Sprites (wings up & wings down — warm gold shields + cream forewings + amber hindwings!)
  const paintFlappyBee = (wingUp) => makeCanvasTexture(68, 52, (g) => {
    g.translate(34, 28);
    // Warm amber hindwing
    g.fillStyle = 'rgba(221, 162, 54, 0.72)';
    g.beginPath();
    g.ellipse(-6, wingUp ? -11 : -4, 9, 4.5, wingUp ? -0.45 : -0.15, 0, Math.PI * 2);
    g.fill();
    // Cream-pearl angular forewing (matching assets/logo.svg #F4E6C5!)
    g.fillStyle = 'rgba(244, 230, 197, 0.94)';
    g.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.ellipse(-2, wingUp ? -14 : -7, 13, 6.2, wingUp ? -0.32 : 0.12, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Sleek tapered dark inner body
    g.fillStyle = '#181a22';
    g.beginPath();
    g.ellipse(-1, 1, 16, 10.2, 0, 0, Math.PI * 2);
    g.fill();
    // 3 sculpted golden-amber logo segments (#C6871E -> #DDA236 -> #F2BE54)
    g.fillStyle = '#c6871e';
    g.beginPath();
    g.ellipse(-11, 1, 6, 7.2, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#dda236';
    g.fillRect(-7, -8.8, 5.5, 19.6);
    g.fillStyle = '#f2be54';
    g.fillRect(1.5, -9.2, 6, 20.2);
    // Rounded golden-amber head + V antenna
    g.fillStyle = '#dda236';
    g.beginPath();
    g.arc(11.5, 0, 7.6, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#fad26a';
    g.lineWidth = 1.7;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(15, -5.5);
    g.lineTo(22, -12.5);
    g.moveTo(16, -2.5);
    g.lineTo(24, -7.5);
    g.stroke();
    // Glossy eye + highlight glint
    g.fillStyle = '#0f172a';
    g.beginPath();
    g.arc(14.5, -1.5, 2.7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fffbeb';
    g.beginPath();
    g.arc(15.4, -2.4, 1.1, 0, Math.PI * 2);
    g.fill();
  });

  const beeUp = paintFlappyBee(true);
  const beeDown = paintFlappyBee(false);

  // 7. Silky golden-twilight atmospheric sky gradient for Flappy Bee (baked ONCE into GPU memory!)
  const twilightSky = makeCanvasTexture(4, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#090e22');
    grad.addColorStop(0.28, '#141f42');
    grad.addColorStop(0.54, '#2b2d56');
    grad.addColorStop(0.76, '#583b4e');
    grad.addColorStop(0.92, '#8b543b');
    grad.addColorStop(1.00, '#a6683c');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });

  // 8. Pre-baked Flappy Bee glossy golden honeycomb pipe shaft + flanged lip cap + seamless skyline & floor!
  //    Eliminates 100% of per-frame Graphics.clear() polygon rebuilds inside Flappy Bee!
  const honeyPipeBody = makeCanvasTexture(58, 66, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.00, '#92400e');
    grad.addColorStop(0.16, '#f59e0b');
    grad.addColorStop(0.32, '#fef08a');
    grad.addColorStop(0.56, '#d97706');
    grad.addColorStop(0.88, '#b45309');
    grad.addColorStop(1.00, '#78350f');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120, 53, 15, 0.42)';
    g.lineWidth = 1.4;
    for (let y = 22; y < h; y += 22) {
      g.beginPath();
      g.moveTo(2, y);
      g.lineTo(w - 2, y);
      g.stroke();
    }
    g.strokeStyle = '#fde047';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(1, 0); g.lineTo(1, h);
    g.moveTo(w - 1, 0); g.lineTo(w - 1, h);
    g.stroke();
  });

  const honeyPipeCap = makeCanvasTexture(66, 16, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.00, '#b45309');
    grad.addColorStop(0.18, '#fbbf24');
    grad.addColorStop(0.34, '#fffbeb');
    grad.addColorStop(0.64, '#f59e0b');
    grad.addColorStop(1.00, '#92400e');
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(1, 1, w - 2, h - 2, 4);
    g.fill();
    g.strokeStyle = '#fffbeb';
    g.lineWidth = 1.6;
    g.stroke();
  });

  const skylineTile = makeCanvasTexture(288, 140, (g, w, h) => {
    const buildings = [
      { x: 0,   bw: 46, bh: 92, col: '#1a223b' },
      { x: 48,  bw: 30, bh: 64, col: '#131a30' },
      { x: 80,  bw: 56, bh: 118, col: '#1d2744' },
      { x: 138, bw: 28, bh: 74, col: '#141b32' },
      { x: 168, bw: 52, bh: 102, col: '#1b2440' },
      { x: 222, bw: 36, bh: 82, col: '#151d34' },
      { x: 260, bw: 28, bh: 60, col: '#1a223b' },
    ];
    for (const b of buildings) {
      g.fillStyle = b.col;
      g.fillRect(b.x, h - b.bh, b.bw, b.bh);
      // Warm glowing amber window dots
      g.fillStyle = 'rgba(253, 224, 71, 0.28)';
      for (let wy = h - b.bh + 12; wy < h - 14; wy += 14) {
        for (let wx = b.x + 8; wx < b.x + b.bw - 8; wx += 11) {
          if (((wx * 13 + wy * 7) % 5) === 0) g.fillRect(wx, wy, 4, 6);
        }
      }
    }
  });

  const groundStrip = makeCanvasTexture(56, 64, (g, w, h) => {
    g.fillStyle = '#19140f';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f5b942';
    g.fillRect(0, 0, w, 5);
    g.strokeStyle = 'rgba(217, 119, 6, 0.48)';
    g.lineWidth = 4;
    for (let x = -28; x <= w + 28; x += 28) {
      g.beginPath();
      g.moveTo(x, 5);
      g.lineTo(x - 11, 20);
      g.stroke();
    }
  });

  skylineTile.source.addressMode = 'repeat';
  groundStrip.source.addressMode = 'repeat';

  return {
    softDot, crispDot, leaf, ball, nectarRing, beeUp, beeDown,
    twilightSky, honeyPipeBody, honeyPipeCap, skylineTile, groundStrip,
  };
}

export function createPixiScrimGpu() {
  let renderer = null;
  let stage = null;
  let weatherLayer = null;
  let groundGfx = null;
  let particleContainer = null;
  let critterContainer = null;
  let runnerContainer = null;
  let arcadeLayer = null;
  let textures = null;
  const pixelTexCache = new Map();

  let initPromise = null;
  let ready = false;
  let failed = false;
  let curW = 0;
  let curH = 0;
  let curDpr = 1;

  function bakePixelTexture(cacheKey, grid, pal, px = 2.65) {
    const existing = pixelTexCache.get(cacheKey);
    if (existing) return existing;
    const rows = grid.length;
    const cols = grid[0].length;
    const w = Math.max(2, Math.ceil(cols * px));
    const h = Math.max(2, Math.ceil(rows * px));
    const tex = makeCanvasTexture(w, h, (g) => {
      for (let r = 0; r < rows; r++) {
        const line = grid[r];
        for (let c = 0; c < cols; c++) {
          const ch = line[c];
          if (ch === '.' || ch === ' ') continue;
          const col = pal[ch];
          if (!col) continue;
          g.fillStyle = col;
          g.fillRect(Math.floor(c * px), Math.floor(r * px), Math.ceil(px), Math.ceil(px));
        }
      }
    }, 'nearest');
    pixelTexCache.set(cacheKey, tex);
    return tex;
  }

  async function init(w, h, dpr) {
    if (ready) {
      resize(w, h, dpr);
      return true;
    }
    if (failed) return false;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        const initW = Math.max(64, Math.round(w || 640));
        const initH = Math.max(64, Math.round(h || 480));
        const initDpr = Math.min(1.5, dpr || window.devicePixelRatio || 1);

        const webgl = new WebGLRenderer();
        await webgl.init({
          width: initW,
          height: initH,
          resolution: initDpr,
          autoDensity: true,
          backgroundAlpha: 0,
          antialias: true,
          roundPixels: false,
          powerPreference: 'high-performance',
          hello: false,
        });

        const canvas = webgl.canvas;
        canvas.id = 'hm-scrim-diorama-canvas';
        canvas.className = 'hm-scrim-diorama-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.dataset.renderer = 'pixi-webgl2';
        canvas.style.display = 'none';
        document.body.appendChild(canvas);

        stage = new Container();
        stage.roundPixels = false;

        weatherLayer = new Container();
        groundGfx = new Graphics();
        particleContainer = new Container();
        critterContainer = new Container();
        runnerContainer = new Container();
        weatherLayer.addChild(groundGfx, particleContainer, critterContainer, runnerContainer);
        stage.addChild(weatherLayer);

        // Layer 3: 100% Native PixiJS WebGL2 Arcade Layer (Pinball / Breakout / Flappy Bee / Starlight Swarm)
        arcadeLayer = new Container();
        stage.addChild(arcadeLayer);

        textures = bakeCoreTextures();
        renderer = webgl;
        curW = initW;
        curH = initH;
        curDpr = initDpr;
        ready = true;
        return true;
      } catch (err) {
        console.warn('[HiveMind] PixiJS WebGL2 unavailable:', err?.message || err);
        failed = true;
        return false;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  function resize(w, h, dpr) {
    if (!ready || !renderer) return;
    const nw = Math.max(64, Math.round(w));
    const nh = Math.max(64, Math.round(h));
    const ndpr = Math.min(1.5, dpr || window.devicePixelRatio || 1);
    if (nw === curW && nh === curH && ndpr === curDpr) return;
    curW = nw;
    curH = nh;
    curDpr = ndpr;
    renderer.resize(nw, nh, ndpr);
  }

  function renderFrame() {
    if (ready && renderer && stage) renderer.render(stage);
  }

  function show() {
    if (renderer?.canvas) renderer.canvas.style.display = 'block';
  }

  function hide() {
    if (renderer?.canvas) renderer.canvas.style.display = 'none';
  }

  return {
    init,
    resize,
    renderFrame,
    show,
    hide,
    isReady: () => ready,
    hasFailed: () => failed,
    getCanvas: () => renderer?.canvas || null,
    getLayers: () => ({ weatherLayer, groundGfx, particleContainer, critterContainer, runnerContainer, arcadeLayer }),
    getTextures: () => textures,
    bakePixelTexture,
    getSize: () => ({ w: curW, h: curH }),
  };
}
