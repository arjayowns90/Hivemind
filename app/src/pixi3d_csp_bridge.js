// HiveMind v3.5.1 — Strict-CSP Bridge between `pixi.js/unsafe-eval` and `@pixi/3d`
// Why: `@pixi/3d` registers 4 custom entries in PixiJS's `uniformParsers` (`mat4x4<f32>.elements`,
// `mat3x3<f32>.elements`, `vec3<f32>.xyz`, `vec3<f32>.rgb`) beyond the 5 built-in PixiJS entries,
// while `pixi.js/unsafe-eval` indexes a fixed 5-entry polyfill table. This bridge supplies native
// zero-eval uploaders for those 4 `@pixi/3d` types so `@pixi/3d` runs with STRICT_CSP_ERRORS=0!

import 'pixi.js/unsafe-eval';
import '@pixi/3d/webgl';
import { GlUboSystem, GlUniformGroupSystem } from 'pixi.js';

function matchPixi3DUniformKind(u) {
  if (!u || !u.value) return null;
  const v = u.value;
  if (u.type === 'mat4x4<f32>' && v.elements?.length === 16) return 'mat4_elements';
  if (u.type === 'mat3x3<f32>' && v.elements?.length === 9) return 'mat3_elements';
  if (u.type === 'vec3<f32>' && u.size === 1 && v.x !== undefined) return 'vec3_xyz';
  if (u.type === 'vec3<f32>' && v.r !== undefined && v.g !== undefined && v.b !== undefined) return 'vec3_rgb';
  return null;
}

const origUniformsSync = GlUniformGroupSystem.prototype._generateUniformsSync;
const origUboSync = GlUboSystem.prototype._generateUboSync;

GlUniformGroupSystem.prototype._generateUniformsSync = function patchedGenerateUniformsSync(group, uniformData) {
  const custom = [];
  const restStructures = {};
  let hasRest = false;

  for (const name in group.uniformStructures) {
    if (!uniformData[name]) continue;
    const u = group.uniformStructures[name];
    const kind = matchPixi3DUniformKind(u);
    if (kind) {
      custom.push({ name, kind });
    } else {
      restStructures[name] = u;
      hasRest = true;
    }
  }

  if (custom.length === 0) {
    return origUniformsSync.call(this, group, uniformData);
  }

  const restFn = hasRest
    ? origUniformsSync.call(this, { ...group, uniformStructures: restStructures }, uniformData)
    : null;

  return (ud, uv, renderer) => {
    if (restFn) restFn(ud, uv, renderer);
    const gl = renderer.gl;
    for (let i = 0; i < custom.length; i++) {
      const { name, kind } = custom[i];
      const v = uv[name];
      const uInfo = ud[name];
      if (!v || !uInfo) continue;
      if (kind === 'mat4_elements') {
        gl.uniformMatrix4fv(uInfo.location, false, v.elements);
      } else if (kind === 'mat3_elements') {
        gl.uniformMatrix3fv(uInfo.location, false, v.elements);
      } else if (kind === 'vec3_xyz') {
        const cv = uInfo.value;
        if (!cv || cv[0] !== v.x || cv[1] !== v.y || cv[2] !== v.z) {
          if (cv) { cv[0] = v.x; cv[1] = v.y; cv[2] = v.z; }
          gl.uniform3f(uInfo.location, v.x, v.y, v.z);
        }
      } else if (kind === 'vec3_rgb') {
        const cv = uInfo.value;
        if (!cv || cv[0] !== v.r || cv[1] !== v.g || cv[2] !== v.b) {
          if (cv) { cv[0] = v.r; cv[1] = v.g; cv[2] = v.b; }
          gl.uniform3f(uInfo.location, v.r, v.g, v.b);
        }
      }
    }
  };
};

GlUboSystem.prototype._generateUboSync = function patchedGenerateUboSync(uboElements) {
  const custom = [];
  const rest = [];

  for (let i = 0; i < uboElements.length; i++) {
    const el = uboElements[i];
    const kind = matchPixi3DUniformKind(el?.data);
    if (kind) {
      custom.push({ name: el.data.name, offset: el.offset / 4, kind });
    } else {
      rest.push(el);
    }
  }

  if (custom.length === 0) {
    return origUboSync.call(this, uboElements);
  }

  const restFn = rest.length > 0 ? origUboSync.call(this, rest) : null;

  return (uniforms, data, dataInt32, offset) => {
    if (restFn) restFn(uniforms, data, dataInt32, offset);
    for (let i = 0; i < custom.length; i++) {
      const { name, offset: elOff, kind } = custom[i];
      const v = uniforms[name];
      if (!v) continue;
      const base = offset + elOff;
      if (kind === 'mat4_elements') {
        const e = v.elements;
        for (let k = 0; k < 16; k++) data[base + k] = e[k];
      } else if (kind === 'mat3_elements') {
        const e = v.elements;
        data[base] = e[0];     data[base + 1] = e[1]; data[base + 2] = e[2];
        data[base + 4] = e[3]; data[base + 5] = e[4]; data[base + 6] = e[5];
        data[base + 8] = e[6]; data[base + 9] = e[7]; data[base + 10] = e[8];
      } else if (kind === 'vec3_xyz') {
        data[base] = v.x;
        data[base + 1] = v.y;
        data[base + 2] = v.z;
      } else if (kind === 'vec3_rgb') {
        data[base] = v.r;
        data[base + 1] = v.g;
        data[base + 2] = v.b;
      }
    }
  };
};
