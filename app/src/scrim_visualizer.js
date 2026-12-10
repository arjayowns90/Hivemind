import { createScrimMilkdrop } from './scrim_milkdrop.js';

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 fragment;
uniform vec2 pointer;
uniform vec3 background;
uniform vec3 panel;
uniform vec3 accent;
uniform float time;
uniform float influence;
uniform float variation;

const float tau = 6.2831853;

vec3 silk() {
  vec2 st = vec2(uv.x, 1.0 - uv.y);
  float cross = st.x + st.y - 1.0;
  float along = st.x - st.y;
  float fold = cross + 0.105 * sin(along * 3.8 - time * 0.7)
    + 0.035 * sin(along * 9.0 + cross * 10.0 + time * 0.52 + variation);
  float field = fold * 37.0 + 1.3 * sin(along * 5.4 + time * 0.45);
  float sheen = 0.5 + 0.5 * sin(field);
  float pearlescence = 0.5 + 0.5 * sin(along * 5.0 + 3.0 * cross - time * 0.4);
  float softness = exp(-2.25 * cross * cross);
  vec3 pearl = mix(vec3(0.73, 0.80, 0.99), vec3(1.0, 0.92, 0.76), pearlescence);
  pearl = mix(pearl, accent, 0.23);
  vec3 ink = mix(background * 0.72, panel, 0.30);
  vec3 color = mix(ink, pearl, softness * (0.12 + 0.64 * pow(sheen, 2.7)));

  float contour = abs(fract(field / tau * 3.0 + 0.12) - 0.5);
  float line = 1.0 - smoothstep(0.016, 0.016 + fwidth(contour), contour);
  color = mix(color, mix(pearl, vec3(1.0), 0.53), line * softness * (0.10 + 0.21 * sheen));
  vec2 dots = vec2(gl_FragCoord.x + floor(gl_FragCoord.y / 4.8) * 2.4, gl_FragCoord.y) / 4.8;
  float dotShape = 1.0 - smoothstep(0.14, 0.27, length(fract(dots) - 0.5));
  float glance = exp(-8.0 * dot(st - vec2(pointer.x, 1.0 - pointer.y), st - vec2(pointer.x, 1.0 - pointer.y))) * influence;
  return mix(color, pearl * 0.4 + 0.6, dotShape * softness * (0.10 + 0.52 * sheen + glance * 0.15));
}

void main() {
  fragment = vec4(silk(), 1.0);
}`;

function createWebGLRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const uniforms = Object.fromEntries(
    ['pointer', 'background', 'panel', 'accent', 'time', 'influence', 'variation']
      .map((name) => [name, gl.getUniformLocation(program, name)]),
  );
  return {
    resize() {
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    palette(colors) {
      for (const [name, color] of Object.entries(colors)) gl.uniform3fv(uniforms[name], color);
    },
    draw(_mode, time, pointer, variation) {
      gl.uniform1f(uniforms.time, time);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform1f(uniforms.influence, pointer.influence);
      gl.uniform1f(uniforms.variation, variation);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function createCanvasRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  let colors = {};
  const rgb = (c) => `rgb(${c.map((ch) => Math.round(ch * 255)).join(' ')})`;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 6;
  const dots = tile.getContext('2d');
  dots.fillStyle = '#fff9eb77';
  dots.fillRect(1, 1, 1.4, 1.4);
  dots.fillRect(4, 4, 1.4, 1.4);
  const pearlPattern = ctx.createPattern(tile, 'repeat');
  return {
    resize() {},
    palette(next) { colors = next; },
    draw(mode, time, pointer, variation) {
      const { width: w, height: h } = canvas;
      const milkdrop = mode === 'milkdrop';
      ctx.globalCompositeOperation = 'source-over';
      if (milkdrop) {
        ctx.fillStyle = rgb(colors.background.map((channel, index) => channel * 0.065 + [0.025, 0.018, 0.048][index]));
        ctx.globalAlpha = 0.24;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
        const cx = w * (0.5 + (pointer.x - 0.5) * pointer.influence * 0.36);
        const cy = h * (0.5 + (0.5 - pointer.y) * pointer.influence * 0.36);
        ctx.globalCompositeOperation = 'lighter';
        const pulse = (0.5 + 0.5 * Math.cos(time * 8.92)) ** 7;
        for (let band = 1; band <= 18; band++) {
          const radius = band * Math.max(w, h) / 27;
          const hue = (band * 29 + time * 15) % 360;
          ctx.strokeStyle = `hsla(${hue},84%,64%,${0.24 + pulse * 0.14})`;
          ctx.lineWidth = band % 3 === 0 ? 2.2 : 1.05;
          ctx.beginPath();
          for (let i = 0; i <= 168; i++) {
            const a = i * Math.PI / 84;
            const r = radius * (1 + Math.sin(a * 7 + band * 0.58 - time * 1.6) * 0.17);
            ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          }
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
        return;
      }
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, rgb(colors.background));
      base.addColorStop(0.49, rgb(colors.panel));
      base.addColorStop(1, rgb(colors.background));
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let band = -18; band <= 18; band++) {
        const tint = ctx.createLinearGradient(0, h, w, 0);
        tint.addColorStop(0, '#8ea2d990');
        tint.addColorStop(0.52, band % 3 === 0 ? '#fff5dfd0' : '#d6d0f6a0');
        tint.addColorStop(1, rgb(colors.accent));
        ctx.strokeStyle = tint;
        ctx.globalAlpha = 0.35 + 0.6 * Math.exp(-band * band / 165);
        ctx.lineWidth = 1 + (band % 3 === 0 ? 5 : 0);
        ctx.beginPath();
        for (let i = 0; i <= 55; i++) {
          const u = -0.35 + i * 1.7 / 55;
          const y = 1 - u + band * 0.062 + 0.10 * Math.sin(u * 6.5 - time * 0.6)
            + 0.027 * Math.cos(u * 14 + band * 0.51 + variation + time * 0.3);
          ctx.lineTo(u * w, y * h);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = pearlPattern;
      ctx.fillRect(0, 0, w, h);
    },
  };
}

export function createScrimVisualizer({ onMilkdropStateChange }) {
  let canvas;
  let renderer;
  let milkdrop;
  let paletteKey;
  let mode;
  let time = 0;
  let renderScale = 1;
  let frameMean = 0;
  let frameSamples = 0;
  const pointer = { x: 0.5, y: 0.5, influence: 0 };
  const target = { ...pointer };

  function createCanvas() {
    const el = document.createElement('canvas');
    el.className = 'hm-scrim-diorama-canvas';
    el.id = 'hm-scrim-visualizer';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }

  function disposeCanvas() {
    const previous = canvas;
    canvas = undefined;
    milkdrop?.destroy();
    milkdrop = undefined;
    renderer?.destroy?.();
    renderer = undefined;
    previous?.remove();
    paletteKey = undefined;
  }

  function useFallback() {
    disposeCanvas();
    canvas = createCanvas();
    canvas.dataset.mode = mode;
    canvas.dataset.renderer = 'canvas2d-fallback';
    renderer = createCanvasRenderer(canvas);
    document.body.append(canvas);
    if (mode === 'milkdrop') onMilkdropStateChange();
  }

  function selectMode(id, w, h, dpr) {
    if (id === mode) return;
    disposeCanvas();
    mode = id;
    time = 0;
    frameSamples = 0;
    frameMean = 0;
    renderScale = 1;
    canvas = createCanvas();
    canvas.dataset.mode = id;
    if (id === 'milkdrop') {
      milkdrop = createScrimMilkdrop(canvas, {
        width: w, height: h, pixelRatio: Math.min(dpr, 900 / Math.max(w, h)),
      }, onMilkdropStateChange);
    } else {
      renderer = createWebGLRenderer(canvas);
    }
    if (!milkdrop && !renderer) { useFallback(); return; }
    canvas.dataset.renderer = milkdrop ? 'butterchurn-webgl2' : 'webgl2';
    const currentCanvas = canvas;
    canvas.addEventListener('webglcontextlost', () => {
      if (canvas === currentCanvas) useFallback();
    }, { once: true });
    document.body.append(canvas);
  }

  function syncPalette() {
    const root = document.documentElement;
    const key = `${root.dataset.theme}:${root.dataset.palette}`;
    if (key === paletteKey) return;
    const probe = document.createElement('span');
    probe.hidden = true;
    document.body.append(probe);
    const swatch = document.createElement('canvas');
    swatch.width = swatch.height = 1;
    const ctx = swatch.getContext('2d', { willReadFrequently: true });
    const colors = {};
    for (const [name, css] of [['background', 'bg'], ['panel', 'panel'], ['accent', 'accent']]) {
      probe.style.color = `var(--${css})`;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(probe).color;
      ctx.fillRect(0, 0, 1, 1);
      colors[name] = Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (channel) => channel / 255);
    }
    probe.remove();
    renderer.palette(colors);
    paletteKey = key;
  }

  return {
    startMilkdrop(w, h, dpr) { selectMode('milkdrop', w, h, dpr); },
    getMilkdrop: () => milkdrop,
    draw({ id, w, h, dpr, dt, frameMs, alpha, variation }) {
      selectMode(id, w, h, dpr);
      if (!renderer && !milkdrop) return;
      // Retain full detail on accelerated renderers and scale back on slower devices.
      frameMean = frameSamples === 0 ? Math.min(40, frameMs) : frameMean * 0.92 + Math.min(40, frameMs) * 0.08;
      if (++frameSamples >= 18 && frameMean > 19.5 && renderScale > 0.58) {
        renderScale = Math.max(0.58, renderScale * 0.86);
        frameSamples = 0;
      }
      const limit = canvas.dataset.renderer === 'webgl2' && id === 'wave' ? 1400 : 900;
      const scale = Math.min(dpr, limit / Math.max(w, h)) * renderScale;
      if (canvas.style.width !== `${w}px`) canvas.style.width = `${w}px`;
      if (canvas.style.height !== `${h}px`) canvas.style.height = `${h}px`;
      if (canvas.style.display !== 'block') canvas.style.display = 'block';
      if (canvas.style.opacity !== String(alpha)) canvas.style.opacity = alpha;
      for (const key of ['x', 'y', 'influence']) pointer[key] += (target[key] - pointer[key]) * Math.min(1, dt * 5);
      if (milkdrop) {
        try {
          milkdrop.draw(w, h, scale, frameMs / 1000, pointer);
        } catch {
          useFallback();
        }
        return;
      }
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      if (canvas.width !== width || canvas.height !== height || !paletteKey) {
        canvas.width = width;
        canvas.height = height;
        renderer.resize();
      }
      syncPalette();
      time += dt;
      renderer.draw(id, time, pointer, variation);
    },
    point(x, y, inside) {
      if (inside) { target.x = x; target.y = y; }
      target.influence = Number(inside);
    },
    hide() {
      disposeCanvas();
      mode = undefined;
      target.influence = 0;
    },
    getRenderer: () => canvas?.dataset.renderer || 'uninitialized',
  };
}
