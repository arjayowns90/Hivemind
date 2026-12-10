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
uniform vec2 size;
uniform vec2 pointer;
uniform vec3 background;
uniform vec3 panel;
uniform vec3 accent;
uniform float time;
uniform float influence;
uniform float variation;
uniform bool milkdrop;
uniform sampler2D history;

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

vec3 plasma() {
  float beat = pow(0.5 + 0.5 * cos(time * tau * 1.42), 8.0);
  float treble = pow(0.5 + 0.5 * cos(time * tau * 2.84 + 1.4), 13.0);
  vec2 origin = mix(vec2(0.5), pointer, influence * 0.36);
  vec2 aspect = vec2(size.x / size.y, 1.0);
  vec2 p = (uv - origin) * aspect;
  float r = length(p);
  float a = atan(p.y, p.x);
  float spin = a + 0.85 * r - time * 0.18;
  float symmetry = abs(fract(spin / tau * 7.0) - 0.5);
  float swirl = sin(12.0 * r - time * 1.35 + 3.0 * sin(a * 4.0 + r * 4.0 + time * 0.4));
  float field = 19.0 * r + symmetry * 4.7 + 1.48 * swirl - time * 1.8;
  float strand = pow(0.5 + 0.5 * cos(field), 15.0);
  float haze = pow(0.5 + 0.5 * cos(field - 0.48), 2.8);
  float sparks = pow(0.5 + 0.5 * sin(a * 28.0 + r * 60.0), 16.0) * strand;
  float ring = pow(0.5 + 0.5 * cos(r * 35.0 - time * 5.0 + 0.4 * sin(a * 7.0)), 21.0);
  vec3 spectral = 0.54 + 0.46 * cos(vec3(0.1, 2.1, 4.3) + r * 10.0 + 2.5 * swirl + time * 0.56);
  vec3 color = mix(spectral, accent, 0.25);
  vec3 dark = mix(vec3(0.013, 0.009, 0.034), mix(background, panel, 0.35), 0.07);
  vec3 light = dark + color * (haze * 0.13 + strand * 0.35 + ring * (0.19 + beat * 0.30))
    + mix(color, vec3(0.96, 0.88, 1.0), 0.65) * (sparks * 0.24 + treble * ring * 0.19);
  float twist = 0.014 + 0.011 * sin(r * 8.0 - time) + influence * 0.013;
  vec2 back = mat2(cos(twist), -sin(twist), sin(twist), cos(twist)) * p;
  back *= 0.982 - beat * 0.012;
  back += 0.003 * vec2(sin(p.y * 9.0 + time), cos(p.x * 10.0 - time));
  vec3 trail = texture(history, clamp(origin + back / aspect, 0.002, 0.998)).rgb;
  vec3 mixed = 1.0 - (1.0 - light) * (1.0 - pow(trail, vec3(1.23)) * 0.86);
  return mix(mixed, dark + color * 0.42, exp(-210.0 * r * r) * 0.43);
}

void main() {
  fragment = vec4(milkdrop ? plasma() : silk(), 1.0);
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
    ['size', 'pointer', 'background', 'panel', 'accent', 'time', 'influence', 'variation', 'milkdrop', 'history']
      .map((name) => [name, gl.getUniformLocation(program, name)]),
  );
  gl.uniform1i(uniforms.history, 0);
  let buffers = [];
  let front = 0;

  function releaseFeedback() {
    for (const buffer of buffers) {
      gl.deleteTexture(buffer.texture);
      gl.deleteFramebuffer(buffer.framebuffer);
    }
    buffers = [];
  }

  function createBuffer(width, height) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  }

  // The wave still binds a complete texture because both modes share a shader.
  const blank = createBuffer(1, 1);
  return {
    resize() {
      releaseFeedback();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.size, canvas.width, canvas.height);
    },
    palette(colors) {
      for (const [name, color] of Object.entries(colors)) gl.uniform3fv(uniforms[name], color);
    },
    draw(mode, time, pointer, variation) {
      const milkdrop = mode === 'milkdrop';
      gl.uniform1i(uniforms.milkdrop, milkdrop ? 1 : 0);
      gl.uniform1f(uniforms.time, time);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform1f(uniforms.influence, pointer.influence);
      gl.uniform1f(uniforms.variation, variation);
      if (!milkdrop) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, blank.texture);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return;
      }
      if (!buffers.length) {
        buffers = [createBuffer(canvas.width, canvas.height), createBuffer(canvas.width, canvas.height)];
        front = 0;
      }
      const back = 1 - front;
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffers[back].framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, buffers[front].texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, buffers[back].framebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      front = back;
    },
    releaseFeedback,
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
    releaseFeedback() { ctx.clearRect(0, 0, canvas.width, canvas.height); },
  };
}

export function createScrimVisualizer() {
  let canvas;
  let renderer;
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

  function useFallback() {
    const fallback = createCanvas();
    fallback.dataset.renderer = 'canvas2d-fallback';
    canvas?.remove();
    canvas = fallback;
    renderer = createCanvasRenderer(canvas);
    paletteKey = undefined;
    document.body.append(canvas);
  }

  function ensureCanvas() {
    if (canvas) return;
    canvas = createCanvas();
    renderer = createWebGLRenderer(canvas);
    if (!renderer) { useFallback(); return; }
    canvas.dataset.renderer = 'webgl2';
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      useFallback();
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
    draw({ id, w, h, dpr, dt, frameMs, alpha, variation }) {
      ensureCanvas();
      if (!renderer) return;
      if (id !== mode) {
        renderer.releaseFeedback();
        mode = id;
        canvas.dataset.mode = id;
        time = 0;
        renderScale = 1;
        frameSamples = 0;
        frameMean = 0;
      }
      // Retain full detail on accelerated renderers and scale back on slower devices.
      frameMean = frameSamples === 0 ? Math.min(40, frameMs) : frameMean * 0.92 + Math.min(40, frameMs) * 0.08;
      if (++frameSamples >= 18 && frameMean > 19.5 && renderScale > 0.58) {
        renderScale = Math.max(0.58, renderScale * 0.86);
        frameSamples = 0;
      }
      const limit = canvas.dataset.renderer === 'webgl2' && id === 'wave' ? 1400 : 900;
      const scale = Math.min(dpr, limit / Math.max(w, h)) * renderScale;
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      if (canvas.width !== width || canvas.height !== height || !paletteKey) {
        canvas.width = width;
        canvas.height = height;
        renderer.resize();
      }
      if (canvas.style.width !== `${w}px`) canvas.style.width = `${w}px`;
      if (canvas.style.height !== `${h}px`) canvas.style.height = `${h}px`;
      if (canvas.style.display !== 'block') canvas.style.display = 'block';
      if (canvas.style.opacity !== String(alpha)) canvas.style.opacity = alpha;
      syncPalette();
      time += dt;
      for (const key of ['x', 'y', 'influence']) pointer[key] += (target[key] - pointer[key]) * Math.min(1, dt * 5);
      renderer.draw(id, time, pointer, variation);
    },
    point(x, y, inside) {
      if (inside) { target.x = x; target.y = y; }
      target.influence = Number(inside);
    },
    hide() {
      if (canvas) canvas.style.display = 'none';
      if (mode) renderer?.releaseFeedback();
      mode = undefined;
      target.influence = 0;
    },
    getRenderer: () => canvas?.dataset.renderer || 'uninitialized',
  };
}
