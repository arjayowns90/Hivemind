// HiveMind v3.6.2 — 100% Pure PixiJS v8 WebGL2 GPU Scrim Engine (ZERO CPU 2D Overlay Canvas!)
// Uses `pixi.js/unsafe-eval` so ZERO `new Function` / `eval` calls occur under strict Antigravity MCP App CSP.
// Scene Graph (ALL rendered directly in WebGL2 in a single GPU pass, ZERO per-frame texture uploads!):
//   - Layer 0: GPU Atmospheric Caustic Bloom GLSL Shader Quad
//   - Layer 1: GPU Instanced 5,632-Dot (88x64) True 3D Perspective Prismatic Micro-Dot Wave GLSL Shader
//   - Layer 2: Native PixiJS Container (`weatherLayer`) — GPU Graphics snowbank + pooled Sprite weather & critters + Hop runner
//   - Layer 3: Native PixiJS Container (`arcadeLayer`) — 100% WebGL2 Honeycomb Pinball, Nectar Breakout, Flappy Bee & 500-Boid Starlight Swarm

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

const BLOOM_VERT = `
precision highp float;
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const BLOOM_FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uPhase;
uniform float uEnv;
uniform float uDark;
uniform vec2 uSeedOff;

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float env = clamp(uEnv, 0.0, 1.0);

  float diag = uv.x * 0.72 + uv.y * 0.68;
  float ribbon1 = pow(0.5 + 0.5 * sin(diag * 7.2 - uPhase * 0.75 + uSeedOff.x), 3.0);
  float ribbon2 = pow(0.5 + 0.5 * sin((uv.x * 0.58 - uv.y * 0.82) * 5.6 + uPhase * 0.58 + uSeedOff.y), 3.2);

  vec2 b1 = vec2(0.28 + 0.09 * sin(uPhase * 0.48 + uSeedOff.x), 0.42 + 0.08 * cos(uPhase * 0.40 + uSeedOff.y));
  vec2 b2 = vec2(0.68 + 0.08 * cos(uPhase * 0.44 + uSeedOff.y), 0.30 + 0.08 * sin(uPhase * 0.52 + uSeedOff.x));
  vec2 b3 = vec2(0.50 + 0.09 * sin(uPhase * 0.36 - uSeedOff.y), 0.64 + 0.07 * cos(uPhase * 0.46 + uSeedOff.x));

  float d1 = smoothstep(0.60, 0.0, length(uv - b1));
  float d2 = smoothstep(0.52, 0.0, length(uv - b2));
  float d3 = smoothstep(0.54, 0.0, length(uv - b3));

  vec3 baseCol = mix(vec3(0.969, 0.973, 0.988), vec3(0.043, 0.055, 0.067), uDark);
  float baseA = mix(0.11, 0.14, uDark) * env;

  vec3 cyanCol = mix(vec3(0.545, 0.847, 0.988), vec3(0.220, 0.540, 0.620), uDark);
  float cyanA = (d1 * d1 * 0.16 + ribbon1 * 0.11) * mix(0.85, 1.05, uDark) * env;

  vec3 lavCol = mix(vec3(0.820, 0.706, 0.988), vec3(0.460, 0.340, 0.640), uDark);
  float lavA = (d3 * d3 * 0.14 + ribbon2 * 0.10) * mix(0.80, 1.0, uDark) * env;

  vec3 goldCol = mix(vec3(0.976, 0.855, 0.560), vec3(0.880, 0.710, 0.340), uDark);
  float goldA = (d2 * d2 * 0.13 + ribbon1 * ribbon2 * 0.16) * mix(0.88, 1.0, uDark) * env;

  vec3 premul = baseCol * baseA + cyanCol * cyanA + lavCol * lavA + goldCol * goldA;
  float alpha = clamp(baseA + cyanA + lavA + goldA, 0.0, 0.62);
  gl_FragColor = vec4(premul, alpha);
}
`;

const WAVE_DOT_VERT = `
precision highp float;

attribute vec2 aCorner;
attribute vec2 aGridUv;

uniform vec2 uRes;
uniform float uPhase;
uniform float uEnv;
uniform float uPreset;
uniform float uDark;
uniform float uSweepCenter;
uniform float uHasSweep;
uniform vec4 uSeedA;
uniform vec4 uSeedB;
uniform vec4 uSeedC;

varying vec2 vCorner;
varying float vElev;
varying float vDepth;
varying float vMask;
varying float vPrism;
varying float vCaustic;

void main() {
  float w = max(1.0, uRes.x);
  float h = max(1.0, uRes.y);
  float aspect = clamp(w / h, 0.6, 2.1);

  float nx = aGridUv.x;
  float ny = aGridUv.y;
  float sx = nx * aspect;

  float diagU = nx * 0.64 + ny * 0.36;
  float localMask = 1.0;
  if (uHasSweep > 0.5) {
    float du = diagU - uSweepCenter;
    localMask = exp(-(du * du) / 0.34);
  }

  float offA = uSeedA.x;
  float offB = uSeedA.y;
  float spin = uSeedA.z;
  float fxA = uSeedA.w * aspect;
  float fyA = uSeedB.x;
  float fxB = uSeedB.y * aspect;
  float fyB = uSeedB.z;
  float c1x = uSeedB.w;
  float c1y = uSeedC.x;
  float c2x = uSeedC.y;
  float c2y = uSeedC.z;

  float p1 = uPhase * 1.08 + offA;
  float p2 = uPhase * 0.86 + offB;
  float p3 = uPhase * 1.36;

  float z = 0.0;
  float dzdx = 0.0;
  float dzdy = 0.0;

  if (uPreset > 0.5 && uPreset < 1.5) {
    float r1x = sx - c1x * aspect;
    float r1y = ny - c1y;
    float d1 = length(vec2(r1x, r1y));
    float r2x = sx - c2x * aspect;
    float r2y = ny - c2y;
    float d2 = length(vec2(r2x, r2y));
    float a1 = d1 * 9.2 - p1 * 1.35;
    float a2 = d2 * 8.4 - p2 * 1.15;
    float a3 = nx * (2.2 * aspect) + ny * 2.1 + p3 * 0.5;
    z = 0.46 * cos(a1) + 0.42 * cos(a2) + 0.14 * sin(a3);
    float inv1 = d1 > 0.001 ? 1.0 / d1 : 0.0;
    float inv2 = d2 > 0.001 ? 1.0 / d2 : 0.0;
    dzdx = -0.46 * 9.2 * sin(a1) * r1x * inv1 - 0.42 * 8.4 * sin(a2) * r2x * inv2 + 0.14 * 2.2 * cos(a3);
    dzdy = -0.46 * 9.2 * sin(a1) * r1y * inv1 - 0.42 * 8.4 * sin(a2) * r2y * inv2 + 0.14 * 2.1 * cos(a3);
  } else if (uPreset >= 1.5 && uPreset < 2.5) {
    float warp = 0.28 * sin(ny * 4.4 + p2 * 0.9);
    float a1 = (nx + warp) * (4.6 * aspect) - p1;
    float a2 = (nx - warp * 0.7) * (2.7 * aspect) + ny * 1.9 + p2;
    float a3 = ny * 5.2 - nx * (1.8 * aspect) + p3 * 0.7;
    z = 0.48 * sin(a1) + 0.32 * cos(a2) + 0.20 * sin(a3);
    dzdx = 0.48 * 4.6 * cos(a1) - 0.32 * 2.7 * sin(a2) - 0.20 * 1.8 * cos(a3);
    dzdy = 0.48 * 2.2 * cos(a1) - 0.32 * 1.9 * sin(a2) + 0.20 * 5.2 * cos(a3);
  } else if (uPreset >= 2.5 && uPreset < 3.5) {
    float rx = sx - c1x * aspect;
    float ry = ny - c1y;
    float r = length(vec2(rx, ry));
    float ang = atan(ry, rx);
    float a1 = r * 7.4 - spin * ang * 2.0 - p1 * 1.15;
    float a2 = r * 4.2 + spin * ang * 1.0 + p2 * 0.8;
    float a3 = nx * (2.6 * aspect) - ny * 2.4 + p3 * 0.55;
    z = 0.50 * sin(a1) + 0.30 * cos(a2) + 0.18 * sin(a3);
    float invR = r > 0.002 ? 1.0 / r : 0.0;
    float drdx = rx * invR;
    float drdy = ry * invR;
    float dthdx = clamp(-ry * invR * invR, -4.0, 4.0);
    float dthdy = clamp(rx * invR * invR, -4.0, 4.0);
    float c1v = 0.50 * cos(a1);
    float s2v = -0.30 * sin(a2);
    dzdx = c1v * (7.4 * drdx - spin * 2.0 * dthdx) + s2v * (4.2 * drdx) + 0.18 * 2.6 * cos(a3);
    dzdy = c1v * (7.4 * drdy - spin * 2.0 * dthdy) + s2v * (4.2 * drdy) - 0.18 * 2.4 * cos(a3);
  } else if (uPreset >= 3.5) {
    float ridge1 = ny - (0.34 + 0.16 * sin(nx * 3.8 + p1 * 0.65));
    float ridge2 = ny - (0.68 + 0.15 * cos(nx * 3.1 - p2 * 0.58));
    float bell1 = exp(-(ridge1 * ridge1) / 0.048);
    float bell2 = exp(-(ridge2 * ridge2) / 0.056);
    float a3 = nx * (4.2 * aspect) + ny * 4.5 + p3 * 0.8;
    float a4 = nx * (2.4 * aspect) - ny * 2.9 - p1 * 0.7;
    z = 0.72 * (bell1 - bell2) + 0.24 * sin(a3) + 0.22 * cos(a4);
    dzdx = -0.72 * (bell1 * ridge1 * (-0.6) + bell2 * ridge2 * 0.5) + 0.24 * 4.2 * cos(a3) - 0.22 * 2.4 * sin(a4);
    dzdy = -0.72 * (bell1 * (2.0 * ridge1 / 0.048) - bell2 * (2.0 * ridge2 / 0.056)) * 0.22 + 0.24 * 4.5 * cos(a3) + 0.22 * 2.9 * sin(a4);
  } else {
    float a1 = nx * fxA + ny * fyA + p1;
    float a2 = nx * fxB - ny * fyB - p2;
    float a3 = nx * (4.3 * aspect) + ny * 3.9 + p3;
    float rx = sx - c1x * aspect;
    float ry = ny - c1y;
    float rDist = length(vec2(rx, ry));
    float a4 = rDist * 5.6 - p2 * 1.25;
    z = 0.44 * sin(a1) + 0.32 * cos(a2) + 0.13 * sin(a3) + 0.21 * cos(a4);
    float invR = rDist > 0.001 ? 1.0 / rDist : 0.0;
    dzdx = 0.44 * 3.2 * cos(a1) - 0.32 * 2.35 * sin(a2) + 0.13 * 4.4 * cos(a3) - 0.21 * 5.6 * sin(a4) * rx * invR;
    dzdy = 0.44 * 2.15 * cos(a1) + 0.32 * 3.4 * sin(a2) + 0.13 * 3.9 * cos(a3) - 0.21 * 5.6 * sin(a4) * ry * invR;
  }

  float persp = 1.82 / (1.82 - z * 0.32);
  float cx = (nx - 0.5) * w * persp + w * 0.5 + clamp(dzdx * 6.2, -22.0, 22.0) + z * 8.5;
  float cy = (ny - 0.5) * h * persp + h * 0.5 + clamp(dzdy * 6.2, -22.0, 22.0) - z * 21.0;

  float causticWave = 0.5 + 0.5 * sin(nx * (4.1 * aspect) + ny * 3.5 - uPhase * 1.15 + z * 1.45);
  float caustic = pow(causticWave, 2.5);
  float prism = clamp((dzdx - dzdy) * 0.24, -1.0, 1.0);

  float rim = (-dzdx * 0.42 - dzdy * 0.62) * 0.11;
  float elev = clamp((0.44 + 0.42 * z + rim + caustic * 0.24) * mix(1.0, 0.34 + 0.66 * localMask, uHasSweep), 0.0, 1.0);

  float radius = (0.56 + pow(elev, 1.32) * 1.24 + caustic * 0.28) * (0.92 + 0.18 * persp);
  vec2 posPx = vec2(cx, cy) + aCorner * (radius * 1.65);

  vec2 clip = vec2((posPx.x / w) * 2.0 - 1.0, 1.0 - (posPx.y / h) * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);

  vCorner = aCorner;
  vElev = elev;
  vDepth = clamp(z * 0.5 + 0.5, 0.0, 1.0);
  vMask = localMask;
  vPrism = prism;
  vCaustic = caustic;
}
`;

const WAVE_DOT_FRAG = `
precision highp float;

uniform float uEnv;
uniform float uDark;

varying vec2 vCorner;
varying float vElev;
varying float vDepth;
varying float vMask;
varying float vPrism;
varying float vCaustic;

void main() {
  float dist = length(vCorner);
  if (dist > 1.0) discard;

  float core = smoothstep(0.68, 0.16, dist);
  float silkHalo = smoothstep(1.0, 0.24, dist) * (0.16 + 0.42 * vCaustic * vElev);
  float shape = clamp(core + silkHalo, 0.0, 1.0);

  float k = vElev;
  float cyanShoulder = clamp(-vPrism, 0.0, 1.0);
  float lavShoulder = clamp(vPrism, 0.0, 1.0);

  vec3 darkBase = mix(vec3(0.420, 0.470, 0.540), vec3(0.740, 0.800, 0.860), smoothstep(0.0, 0.62, k));
  vec3 darkPrism = darkBase
    + vec3(0.180, 0.440, 0.520) * (cyanShoulder * 0.48)
    + vec3(0.360, 0.220, 0.520) * (lavShoulder * 0.46);
  vec3 darkChampagne = mix(darkPrism, vec3(0.965, 0.855, 0.610), smoothstep(0.54, 0.84, k));
  vec3 darkCol = mix(darkChampagne, vec3(0.996, 0.992, 0.980), clamp(vCaustic * 0.72 + smoothstep(0.82, 1.0, k) * 0.55, 0.0, 1.0));

  vec3 lightBase = mix(vec3(0.560, 0.620, 0.700), vec3(0.380, 0.580, 0.690), smoothstep(0.0, 0.52, k));
  vec3 lightPrism = mix(lightBase, vec3(0.310, 0.710, 0.840), cyanShoulder * 0.52);
  lightPrism = mix(lightPrism, vec3(0.650, 0.510, 0.890), lavShoulder * 0.52);
  vec3 lightGold = mix(lightPrism, vec3(0.880, 0.680, 0.290), smoothstep(0.56, 0.86, k));
  vec3 lightCol = mix(lightGold, vec3(1.0, 0.988, 0.955), clamp(vCaustic * 0.64 + smoothstep(0.84, 1.0, k) * 0.42, 0.0, 1.0));

  vec3 col = mix(lightCol, darkCol, uDark);
  float baseAlpha = mix(0.16 + pow(k, 1.24) * 0.64 + vCaustic * 0.18, 0.15 + pow(k, 1.26) * 0.68 + vCaustic * 0.18, uDark);
  float alpha = clamp(baseAlpha * uEnv * shape * vMask, 0.0, 0.94);

  gl_FragColor = vec4(col * alpha, alpha);
}
`;

function buildInstancedGridData(cols = 88, rows = 64) {
  const count = cols * rows;
  const gridUv = new Float32Array(count * 2);
  let ptr = 0;
  for (let r = 0; r < rows; r++) {
    const ny = -0.10 + (r / (rows - 1)) * 1.20;
    for (let c = 0; c < cols; c++) {
      const nx = -0.10 + (c / (cols - 1)) * 1.20;
      gridUv[ptr++] = nx;
      gridUv[ptr++] = ny;
    }
  }
  return { gridUv, count };
}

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
  let bloomMesh = null;
  let waveMesh = null;
  let bloomUniforms = null;
  let waveUniforms = null;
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

        // Layer 0: GPU Atmospheric Bloom Shader Quad
        bloomUniforms = new UniformGroup({
          uPhase: { value: 0, type: 'f32' },
          uEnv: { value: 0.45, type: 'f32' },
          uDark: { value: 0, type: 'f32' },
          uSeedOff: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
        });
        const bloomGeo = new Geometry({
          attributes: {
            aPos: { buffer: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), format: 'float32x2' },
          },
          indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
        });
        const bloomShader = Shader.from({
          gl: { vertex: BLOOM_VERT, fragment: BLOOM_FRAG, name: 'hm-scrim-bloom' },
          resources: { bloomUniforms },
        });
        const bloomState = State.for2d();
        bloomState.blend = true;
        bloomMesh = new Mesh({ geometry: bloomGeo, shader: bloomShader, state: bloomState });
        stage.addChild(bloomMesh);

        // Layer 1: GPU Instanced 5,632-Dot True 3D Perspective Silky Prismatic Wave Shader Mesh
        const { gridUv, count } = buildInstancedGridData(88, 64);
        waveUniforms = new UniformGroup({
          uRes: { value: new Float32Array([initW, initH]), type: 'vec2<f32>' },
          uPhase: { value: 0, type: 'f32' },
          uEnv: { value: 0.45, type: 'f32' },
          uPreset: { value: 0, type: 'f32' },
          uDark: { value: 0, type: 'f32' },
          uSweepCenter: { value: 0.5, type: 'f32' },
          uHasSweep: { value: 0, type: 'f32' },
          uSeedA: { value: new Float32Array([0, 0, 1, 3.1]), type: 'vec4<f32>' },
          uSeedB: { value: new Float32Array([2.15, 2.25, 3.4, 0.34]), type: 'vec4<f32>' },
          uSeedC: { value: new Float32Array([0.54, 0.72, 0.36, 0]), type: 'vec4<f32>' },
        });
        const waveGeo = new Geometry({
          attributes: {
            aCorner: { buffer: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), format: 'float32x2' },
            aGridUv: { buffer: gridUv, format: 'float32x2', instance: true },
          },
          indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
          instanceCount: count,
        });
        const waveShader = Shader.from({
          gl: { vertex: WAVE_DOT_VERT, fragment: WAVE_DOT_FRAG, name: 'hm-scrim-3d-dots' },
          resources: { waveUniforms },
        });
        const waveState = State.for2d();
        waveState.blend = true;
        waveMesh = new Mesh({ geometry: waveGeo, shader: waveShader, state: waveState });
        stage.addChild(waveMesh);

        // Layer 2: 100% Native PixiJS WebGL2 Weather + Critters + Hop Runner Containers (ZERO 2D overlay canvas!)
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
    if (waveUniforms) {
      waveUniforms.uniforms.uRes[0] = nw;
      waveUniforms.uniforms.uRes[1] = nh;
    }
  }

  function renderFrame({ presetIdx, seed, phase, env, isDark, sweepCenter, showBgWave = true }) {
    if (!ready || !renderer || !stage) return;
    if (bloomMesh) bloomMesh.visible = showBgWave;
    if (waveMesh) waveMesh.visible = showBgWave;

    if (showBgWave) {
      const darkF = isDark ? 1.0 : 0.0;

      bloomUniforms.uniforms.uPhase = phase;
      bloomUniforms.uniforms.uEnv = env;
      bloomUniforms.uniforms.uDark = darkF;
      bloomUniforms.uniforms.uSeedOff[0] = seed.offA;
      bloomUniforms.uniforms.uSeedOff[1] = seed.offB;

      waveUniforms.uniforms.uRes[0] = curW;
      waveUniforms.uniforms.uRes[1] = curH;
      waveUniforms.uniforms.uPhase = phase;
      waveUniforms.uniforms.uEnv = env;
      waveUniforms.uniforms.uPreset = presetIdx;
      waveUniforms.uniforms.uDark = darkF;
      waveUniforms.uniforms.uHasSweep = sweepCenter !== null ? 1.0 : 0.0;
      waveUniforms.uniforms.uSweepCenter = sweepCenter !== null ? sweepCenter : 0.5;
      waveUniforms.uniforms.uSeedA[0] = seed.offA;
      waveUniforms.uniforms.uSeedA[1] = seed.offB;
      waveUniforms.uniforms.uSeedA[2] = seed.spin;
      waveUniforms.uniforms.uSeedA[3] = seed.fxA;
      waveUniforms.uniforms.uSeedB[0] = seed.fyA;
      waveUniforms.uniforms.uSeedB[1] = seed.fxB;
      waveUniforms.uniforms.uSeedB[2] = seed.fyB;
      waveUniforms.uniforms.uSeedB[3] = seed.c1x;
      waveUniforms.uniforms.uSeedC[0] = seed.c1y;
      waveUniforms.uniforms.uSeedC[1] = seed.c2x;
      waveUniforms.uniforms.uSeedC[2] = seed.c2y;
    }

    renderer.render(stage);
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
