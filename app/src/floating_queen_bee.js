// HiveMind v3.5.1 / v3.6 — Halo Cortana-Style `@pixi/3d` Holo-Projector Queen Bee + Detachable 3D Companion
// - At Rest (default docked): Queen Bee lives cleanly as a calm flat 2D icon inside the `Queen Bee · Standby / Active`
//   status bar (ZERO floating bottom-right orb clutter, 0% 3D GPU overhead!).
// - On Hover over that Queen Bee bar icon: rises as a sleek Halo Cortana-style Holo-Projector Hover Card featuring a
//   REAL `@pixi/3d` View3D sculpted PBR 3D Queen Bee hovering & flapping right above glowing concentric holo-emitter rings,
//   with centered `Queen Bee (Orchestrator)` title + description beneath and a `Drag out ↗` grab handle!
// - On Grab & Drag: detaches smoothly into a free-floating draggable 3D companion node anywhere over the UI
//   (`localStorage`-persisted, single-click quick controls + `Dock back to bar`, double-click snaps back to bar!).

import './pixi3d_csp_bridge.js';
import { Container, WebGLRenderer } from 'pixi.js';
import {
  CapsuleGeometry,
  ConeGeometry,
  Container3D,
  CylinderGeometry,
  DirectionalLight,
  Material3D,
  Mesh3D,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  View3D,
} from '@pixi/3d';

const ORB_POS_KEY = 'hivemind_queen_orb_pos_v2';
const ORB_DETACHED_KEY = 'hivemind_queen_orb_detached_v2';
const ORB_SIZE = 54;
const HOLO_W = 248;
const HOLO_H = 148;
const DETACH_STAGE = 114;
const MARGIN = 16;
const DEG2RAD = Math.PI / 180;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readSavedPos() {
  try {
    const raw = window.localStorage?.getItem(ORB_POS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.x === 'number' && typeof p?.y === 'number') return p;
  } catch { /* ignore */ }
  return null;
}

function savePos(x, y) {
  try {
    window.localStorage?.setItem(ORB_POS_KEY, JSON.stringify({ x: Math.round(x), y: Math.round(y) }));
  } catch { /* ignore */ }
}

function readSavedDetached() {
  try {
    return window.localStorage?.getItem(ORB_DETACHED_KEY) === '1';
  } catch { return false; }
}

function saveDetached(val) {
  try {
    if (val) window.localStorage?.setItem(ORB_DETACHED_KEY, '1');
    else window.localStorage?.removeItem(ORB_DETACHED_KEY);
  } catch { /* ignore */ }
}

// Calm flat 2D Queen Bee icon (used inside bar & detached orb at rest — 0% idle GPU!)
export function renderCalm2DQueenSvg(size = 24) {
  return `
    <svg class="hm-qorb-2d-svg" viewBox="0 0 40 40" width="${size}" height="${size}" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="hmQ2dGold" x1="20%" y1="10%" x2="80%" y2="95%">
          <stop offset="0%" stop-color="#FDE68A"/>
          <stop offset="52%" stop-color="#F5B942"/>
          <stop offset="100%" stop-color="#C98A1C"/>
        </linearGradient>
      </defs>
      <ellipse cx="12.5" cy="18.5" rx="7.2" ry="3.8" transform="rotate(-26 12.5 18.5)" fill="#E2E8F0" fill-opacity="0.72" stroke="#94A3B8" stroke-opacity="0.45" stroke-width="0.8"/>
      <ellipse cx="27.5" cy="18.5" rx="7.2" ry="3.8" transform="rotate(26 27.5 18.5)" fill="#E2E8F0" fill-opacity="0.72" stroke="#94A3B8" stroke-opacity="0.45" stroke-width="0.8"/>
      <ellipse cx="20" cy="24.5" rx="7.4" ry="8.4" fill="url(#hmQ2dGold)"/>
      <path d="M13 22.8c2.2 1.2 11.8 1.2 14 0v2.5c-2.2 1.2-11.8 1.2-14 0v-2.5Z" fill="#1F160D"/>
      <path d="M14.2 27.3c1.8 1 9.8 1 11.6 0-.4 1-.9 1.9-1.6 2.5-1.8.8-6.6.8-8.4 0-.7-.6-1.2-1.5-1.6-2.5Z" fill="#1F160D"/>
      <circle cx="20" cy="15.2" r="4.8" fill="#1F160D"/>
      <circle cx="18.4" cy="15" r="0.9" fill="#FFFBEB"/>
      <circle cx="21.6" cy="15" r="0.9" fill="#FFFBEB"/>
      <path d="M16 9.8 17.2 6l2.8 2 2.8-2L24 9.8Z" fill="#F5B942" stroke="#92400E" stroke-width="0.6" stroke-linejoin="round"/>
    </svg>`;
}

// --- Real `@pixi/3d` Sculpted PBR Queen Bee + Halo Cortana Holo-Emitter Pedestal ---
function createPixi3DQueenRig() {
  let renderer = null;
  let stage2d = null;
  let view3d = null;
  let beeRoot = null;
  let holoPedestal = null;
  let holoRingOuter = null;
  let holoRingMid = null;
  let holoRingInner = null;
  let holoBeam = null;
  let crownGroup = null;
  let antL = null;
  let antR = null;
  let wingFL = null;
  let wingFR = null;
  let wingBL = null;
  let wingBR = null;
  let ready = false;
  let failed = false;
  let initPromise = null;
  let curW = HOLO_W;
  let curH = HOLO_H;

  async function ensureInit(w = HOLO_W, h = HOLO_H) {
    if (ready) {
      resize(w, h);
      return true;
    }
    if (failed) return false;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        curW = w;
        curH = h;
        const r = new WebGLRenderer();
        await r.init({
          width: w,
          height: h,
          resolution: dpr,
          autoDensity: true,
          antialias: true,
          backgroundAlpha: 0,
          powerPreference: 'high-performance',
        });

        r.canvas.className = 'hm-qorb-3d-canvas';
        r.canvas.dataset.renderer = 'pixi3d-webgl2';
        r.canvas.style.width = `${w}px`;
        r.canvas.style.height = `${h}px`;
        r.canvas.setAttribute('aria-hidden', 'true');

        const stage = new Container();
        const v3d = new View3D({
          width: w,
          height: h,
          toneMapping: 'aces',
          environment: {
            skyColor: 0xfff5db,
            groundColor: 0x263448,
            intensity: 1.05,
          },
        });
        stage.addChild(v3d);

        v3d.camera.fov = 34;
        v3d.camera.near = 0.1;
        v3d.camera.far = 40;
        v3d.camera.position.set(0, 0.55, 5.15);
        v3d.camera.lookAt({ x: 0, y: 0.02, z: 0 });

        // Studio 3-point PBR + Cortana holo-cyan under-glow lighting
        const keyLight = new DirectionalLight({
          color: 0xfff4d8,
          intensity: 3.7,
          position: { x: 3.4, y: 5.0, z: 4.5 },
        });
        keyLight.lookAt({ x: 0, y: 0, z: 0 });

        const rimLight = new DirectionalLight({
          color: 0x7dd3fc,
          intensity: 2.3,
          position: { x: -3.6, y: 2.4, z: -2.8 },
        });
        rimLight.lookAt({ x: 0, y: 0, z: 0 });

        const holoUpLight = new PointLight({
          color: 0x38bdf8,
          intensity: 6.2,
          range: 7,
          position: { x: 0, y: -1.45, z: 0.8 },
        });

        const goldBounce = new PointLight({
          color: 0xf5b942,
          intensity: 4.8,
          range: 8,
          position: { x: 1.4, y: -0.9, z: 2.1 },
        });
        v3d.root.addChild(keyLight, rimLight, holoUpLight, goldBounce);

        // Shared PBR Materials — Sculpted 1:1 to Match `assets/logo.svg`!
        // Logo palette: Head & Mid Shield #DDA236, Upper Shield #F2BE54, Tail Shield #C6871E,
        // Cream-Pearl Upper Forewings #F4E6C5, Warm Golden-Amber Lower Hindwings #DDA236, Dark Obsidian Seams #14161D!
        const matShieldTop = new Material3D({
          baseColor: 0xf2be54,
          metallic: 0.36,
          roughness: 0.18,
          clearcoat: { intensity: 0.94, roughness: 0.08 },
          emissive: { color: 0xd97706, strength: 0.18 },
        });
        const matHoneyGold = new Material3D({
          baseColor: 0xdda236,
          metallic: 0.32,
          roughness: 0.20,
          clearcoat: { intensity: 0.92, roughness: 0.10 },
          emissive: { color: 0xb45309, strength: 0.15 },
        });
        const matShieldTail = new Material3D({
          baseColor: 0xc6871e,
          metallic: 0.30,
          roughness: 0.22,
          clearcoat: { intensity: 0.88, roughness: 0.12 },
          emissive: { color: 0x92400e, strength: 0.14 },
        });
        const matObsidian = new Material3D({
          baseColor: 0x14161d,
          metallic: 0.24,
          roughness: 0.24,
          clearcoat: { intensity: 0.82, roughness: 0.14 },
        });
        const matCrownGold = new Material3D({
          baseColor: 0xffdc72,
          metallic: 0.96,
          roughness: 0.11,
          emissive: { color: 0xf5b942, strength: 0.34 },
        });
        const matJewelGem = new Material3D({
          baseColor: 0xfffbeb,
          metallic: 0.10,
          roughness: 0.04,
          emissive: { color: 0x7dd3fc, strength: 1.30 },
        });
        const matJewelRuby = new Material3D({
          baseColor: 0xf43f5e,
          metallic: 0.15,
          roughness: 0.05,
          emissive: { color: 0xfb7185, strength: 1.10 },
        });
        const matEyeGloss = new Material3D({
          baseColor: 0x0b0d14,
          metallic: 0.38,
          roughness: 0.04,
          clearcoat: { intensity: 1.0, roughness: 0.03 },
        });
        const matEyeGlint = new Material3D({
          baseColor: 0xfffbeb,
          metallic: 0.0,
          roughness: 0.02,
          emissive: { color: 0xffffff, strength: 1.25 },
        });
        // Iconic Cream-Pearl Forewings (#F4E6C5, opacity ~0.88 matching logo.svg!)
        const matWing = new Material3D({
          baseColor: 0xf4e6c5,
          metallic: 0.16,
          roughness: 0.10,
          alphaMode: 'blend',
          alpha: 0.82,
          doubleSided: true,
          iridescence: { intensity: 0.78, ior: 1.36 },
          emissive: { color: 0xfef3c7, strength: 0.24 },
        });
        // Warm Golden-Amber Lower Hindwings (#DDA236, opacity ~0.62 matching logo.svg!)
        const matWingHind = new Material3D({
          baseColor: 0xdda236,
          metallic: 0.24,
          roughness: 0.14,
          alphaMode: 'blend',
          alpha: 0.62,
          doubleSided: true,
          iridescence: { intensity: 0.62, ior: 1.34 },
          emissive: { color: 0xf5b942, strength: 0.24 },
        });
        const matWingVein = new Material3D({
          baseColor: 0xfffbeb,
          metallic: 0.55,
          roughness: 0.12,
          alphaMode: 'blend',
          alpha: 0.85,
          emissive: { color: 0xfef3c7, strength: 0.55 },
        });
        const matHoloCyan = new Material3D({
          baseColor: 0x38bdf8,
          metallic: 0.1,
          roughness: 0.15,
          alphaMode: 'blend',
          alpha: 0.80,
          emissive: { color: 0x7dd3fc, strength: 1.30 },
        });
        const matHoloAmber = new Material3D({
          baseColor: 0xf5b942,
          metallic: 0.2,
          roughness: 0.18,
          alphaMode: 'blend',
          alpha: 0.74,
          emissive: { color: 0xfde047, strength: 1.12 },
        });
        const matHoloBeam = new Material3D({
          baseColor: 0x7dd3fc,
          metallic: 0.0,
          roughness: 0.5,
          alphaMode: 'blend',
          alpha: 0.13,
          doubleSided: true,
          emissive: { color: 0x38bdf8, strength: 0.75 },
        });

        // Halo Cortana Holo-Emitter Ring Pedestal + Volumetric Light Beam directly beneath the Queen Bee
        const ped = new Container3D({ position: { x: 0, y: -0.84, z: 0 } });
        const ringOuter = new Mesh3D({
          geometry: new TorusGeometry({ radius: 1.08, tube: 0.022, radialSegments: 10, tubularSegments: 52 }),
          material: matHoloCyan,
        });
        const ringMid = new Mesh3D({
          geometry: new TorusGeometry({ radius: 0.78, tube: 0.017, radialSegments: 10, tubularSegments: 44 }),
          material: matHoloAmber,
          position: { x: 0, y: 0.035, z: 0 },
        });
        const ringInner = new Mesh3D({
          geometry: new TorusGeometry({ radius: 0.46, tube: 0.015, radialSegments: 10, tubularSegments: 36 }),
          material: matHoloCyan,
          position: { x: 0, y: 0.07, z: 0 },
        });
        const beamMesh = new Mesh3D({
          geometry: new CylinderGeometry({ radiusTop: 0.96, radiusBottom: 0.46, height: 1.38, radialSegments: 36, openEnded: true }),
          material: matHoloBeam,
          position: { x: 0, y: 0.70, z: 0 },
        });
        ped.addChild(ringOuter, ringMid, ringInner, beamMesh);
        v3d.root.addChild(ped);

        // Sleek Icon-Matched Sculpted PBR 3D Queen Bee Root
        const root3d = new Container3D({ position: { x: 0, y: 0.24, z: 0 } });
        v3d.root.addChild(root3d);

        // Center-balanced body container (nose +Z, tapered abdomen -Z)
        const bodyGroup = new Container3D({ position: { x: 0, y: 0, z: 0.06 }, rotation: { x: 0.06, y: 0, z: 0 } });
        root3d.addChild(bodyGroup);

        // 1. Sleek Logo-Matched 3-Segment Sculpted Golden-Amber Body Shields over Obsidian Inner Core (`assets/logo.svg`!)
        const abdGroup = new Container3D({ position: { x: 0, y: -0.02, z: -0.04 }, rotation: { x: -0.09, y: 0, z: 0 } });
        bodyGroup.addChild(abdGroup);

        // Sleek dark obsidian inner chassis creating crisp dark separator lines between golden logo plates!
        abdGroup.addChild(
          new Mesh3D({
            geometry: new SphereGeometry({ radius: 0.295, widthSegments: 26, heightSegments: 18 }),
            material: matObsidian,
            position: { x: 0, y: -0.03, z: -0.44 },
            scale: { x: 0.92, y: 0.80, z: 1.72 },
          }),
          // Plate 1: Bright Honey-Gold Shoulder Shield (#F2BE54 — matches logo.svg path #8!)
          new Mesh3D({
            geometry: new SphereGeometry({ radius: 0.355, widthSegments: 30, heightSegments: 20 }),
            material: matShieldTop,
            position: { x: 0, y: 0.025, z: -0.08 },
            scale: { x: 1.04, y: 0.82, z: 0.72 },
          }),
          // Plate 2: Rich Amber Mid Abdomen Shield (#DDA236 — matches logo.svg path #9!)
          new Mesh3D({
            geometry: new SphereGeometry({ radius: 0.355, widthSegments: 30, heightSegments: 20 }),
            material: matHoneyGold,
            position: { x: 0, y: -0.015, z: -0.46 },
            scale: { x: 1.00, y: 0.80, z: 0.68 },
          }),
          // Plate 3: Deep Burnished Amber Tapered Diamond Tail Shield (#C6871E — matches logo.svg path #10!)
          new Mesh3D({
            geometry: new SphereGeometry({ radius: 0.275, widthSegments: 26, heightSegments: 18 }),
            material: matShieldTail,
            position: { x: 0, y: -0.055, z: -0.80 },
            scale: { x: 0.92, y: 0.76, z: 0.82 },
          }),
          new Mesh3D({
            geometry: new ConeGeometry({ radius: 0.205, height: 0.44, radialSegments: 24 }),
            material: matShieldTail,
            position: { x: 0, y: -0.095, z: -1.04 },
            rotation: { x: -Math.PI / 2 - 0.10, y: 0, z: 0 },
            scale: { x: 0.96, y: 1.0, z: 0.82 },
          }),
          // Crisp obsidian separator rings accentuating the 3 clean horizontal logo bands
          new Mesh3D({
            geometry: new TorusGeometry({ radius: 0.33, tube: 0.048, radialSegments: 14, tubularSegments: 36 }),
            material: matObsidian,
            position: { x: 0, y: 0.005, z: -0.27 },
            rotation: { x: Math.PI / 2, y: 0, z: 0 },
            scale: { x: 0.99, y: 1.0, z: 0.84 },
          }),
          new Mesh3D({
            geometry: new TorusGeometry({ radius: 0.295, tube: 0.046, radialSegments: 14, tubularSegments: 36 }),
            material: matObsidian,
            position: { x: 0, y: -0.035, z: -0.64 },
            rotation: { x: Math.PI / 2, y: 0, z: 0 },
            scale: { x: 0.95, y: 1.0, z: 0.82 },
          }),
          new Mesh3D({
            geometry: new ConeGeometry({ radius: 0.046, height: 0.14, radialSegments: 14 }),
            material: matObsidian,
            position: { x: 0, y: -0.125, z: -1.26 },
            rotation: { x: -Math.PI / 2 - 0.12, y: 0, z: 0 },
          }),
        );

        // 2. Crisp Obsidian Neck Seam connecting Shoulder Shield to Golden Logo Head
        bodyGroup.addChild(
          new Mesh3D({
            geometry: new TorusGeometry({ radius: 0.23, tube: 0.045, radialSegments: 12, tubularSegments: 28 }),
            material: matObsidian,
            position: { x: 0, y: 0.035, z: 0.26 },
            rotation: { x: Math.PI / 2 + 0.10, y: 0, z: 0 },
            scale: { x: 1.02, y: 1.0, z: 0.86 },
          }),
        );

        // 3. Sculpted Golden-Amber Head (#DDA236 matching logo.svg path #7!) + Glossy Eyes + Swept V-Antennae + 3-Prong Royal Crown
        const headGroup = new Container3D({ position: { x: 0, y: 0.06, z: 0.48 }, rotation: { x: 0.06, y: 0, z: 0 } });
        bodyGroup.addChild(headGroup);
        headGroup.addChild(
          new Mesh3D({
            geometry: new SphereGeometry({ radius: 0.275, widthSegments: 28, heightSegments: 20 }),
            material: matHoneyGold,
            scale: { x: 1.08, y: 0.88, z: 0.90 },
          }),
        );

        const eyeGeo = new SphereGeometry({ radius: 0.092, widthSegments: 18, heightSegments: 14 });
        const glintBigGeo = new SphereGeometry({ radius: 0.026, widthSegments: 10, heightSegments: 8 });
        const glintSmallGeo = new SphereGeometry({ radius: 0.013, widthSegments: 8, heightSegments: 8 });
        const antPivots = [];

        for (const side of [-1, 1]) {
          headGroup.addChild(
            new Mesh3D({
              geometry: eyeGeo,
              material: matEyeGloss,
              position: { x: side * 0.195, y: 0.015, z: 0.135 },
              rotation: { x: 0, y: side * 0.42, z: -side * 0.12 },
              scale: { x: 0.64, y: 1.20, z: 0.90 },
            }),
            new Mesh3D({
              geometry: glintBigGeo,
              material: matEyeGlint,
              position: { x: side * 0.215, y: 0.052, z: 0.205 },
            }),
            new Mesh3D({
              geometry: glintSmallGeo,
              material: matEyeGlint,
              position: { x: side * 0.234, y: 0.005, z: 0.195 },
            }),
          );

          // Iconic logo.svg V-angled golden antennae (`M15.8 9.2 13.4 5.4 / M20.2 9.2 22.6 5.4`)
          const antBase = new Container3D({
            position: { x: side * 0.11, y: 0.12, z: 0.17 },
            rotation: { x: 0.86, y: side * 0.36, z: -side * 0.32 },
          });
          antBase.addChild(
            new Mesh3D({
              geometry: new CylinderGeometry({ radiusTop: 0.022, radiusBottom: 0.026, height: 0.34, radialSegments: 10 }),
              material: matHoneyGold,
              position: { x: 0, y: 0.17, z: 0 },
            }),
            new Mesh3D({
              geometry: new SphereGeometry({ radius: 0.032, widthSegments: 12, heightSegments: 10 }),
              material: matShieldTop,
              position: { x: 0, y: 0.35, z: 0 },
            }),
          );
          headGroup.addChild(antBase);
          antPivots.push(antBase);
        }

        // 4. Crisp Sculpted 3-Prong 24k Gold Royal Crown with Sparkling Gem Points
        const crown = new Container3D({ position: { x: 0, y: 0.29, z: 0.44 }, rotation: { x: 0.12, y: 0, z: 0 } });
        crown.addChild(
          new Mesh3D({
            geometry: new TorusGeometry({ radius: 0.165, tube: 0.030, radialSegments: 12, tubularSegments: 30 }),
            material: matCrownGold,
            scale: { x: 1.05, y: 1.0, z: 0.88 },
          }),
        );
        const crownProngs = [
          { x: 0,      z: 0.115, h: 0.24, r: 0.054, rotZ: 0,     matGem: matJewelRuby, gemScale: 1.15 },
          { x: -0.15,  z: 0.025, h: 0.19, r: 0.046, rotZ: 0.26,  matGem: matJewelGem,  gemScale: 0.92 },
          { x: 0.15,   z: 0.025, h: 0.19, r: 0.046, rotZ: -0.26, matGem: matJewelGem,  gemScale: 0.92 },
        ];
        const gemOrbGeo = new SphereGeometry({ radius: 0.036, widthSegments: 12, heightSegments: 10 });
        for (const pr of crownProngs) {
          const pWrap = new Container3D({ position: { x: pr.x, y: 0.02, z: pr.z }, rotation: { x: 0.10, y: 0, z: pr.rotZ } });
          pWrap.addChild(
            new Mesh3D({
              geometry: new ConeGeometry({ radius: pr.r, height: pr.h, radialSegments: 10 }),
              material: matCrownGold,
              position: { x: 0, y: pr.h * 0.5, z: 0 },
            }),
            new Mesh3D({
              geometry: gemOrbGeo,
              material: pr.matGem,
              position: { x: 0, y: pr.h + 0.026, z: 0 },
              scale: { x: pr.gemScale, y: pr.gemScale, z: pr.gemScale },
            }),
          );
          crown.addChild(pWrap);
        }
        bodyGroup.addChild(crown);

        // 5. Four Iconic Logo-Matched Wings: Broad Swept Cream-Pearl Forewings (#F4E6C5) + Warm Amber Hindwings (#DDA236)!
        const wingFoilGeo = new SphereGeometry({ radius: 0.46, widthSegments: 26, heightSegments: 14 });
        const makeSweptWingPair = ({ zOff, yOff, lenScale, chordScale, yawSpread, mat, addVein }) => {
          const buildSide = (side) => {
            const pivot = new Container3D({
              position: { x: side * 0.18, y: yOff, z: zOff },
              rotation: { x: 0.08, y: -side * yawSpread, z: -side * 0.16 },
            });
            pivot.addChild(
              new Mesh3D({
                geometry: wingFoilGeo,
                material: mat,
                position: { x: side * 0.56 * lenScale, y: 0, z: 0.04 * lenScale },
                rotation: { x: 0, y: side * 0.14, z: 0 },
                scale: { x: 1.38 * lenScale, y: 0.032, z: 0.54 * chordScale },
              }),
            );
            if (addVein) {
              pivot.addChild(
                new Mesh3D({
                  geometry: new CapsuleGeometry({ radius: 0.012, height: 0.90 * lenScale, radialSegments: 8, heightSegments: 4 }),
                  material: matWingVein,
                  position: { x: side * 0.52 * lenScale, y: 0.015, z: 0.18 * lenScale },
                  rotation: { x: 0, y: side * 0.10, z: Math.PI / 2 },
                }),
              );
            }
            return pivot;
          };
          const lp = buildSide(-1);
          const rp = buildSide(1);
          bodyGroup.addChild(lp, rp);
          return [lp, rp];
        };

        const [fl, fr] = makeSweptWingPair({
          zOff: 0.14, yOff: 0.19, lenScale: 1.18, chordScale: 1.08, yawSpread: -0.22, mat: matWing, addVein: true,
        });
        const [bl, br] = makeSweptWingPair({
          zOff: -0.18, yOff: 0.13, lenScale: 0.84, chordScale: 0.86, yawSpread: 0.42, mat: matWingHind, addVein: false,
        });

        // 6. Subtle Tucked 3D Legs beneath Obsidian Thorax
        const legGeo = new CapsuleGeometry({ radius: 0.022, height: 0.22, radialSegments: 8, heightSegments: 4 });
        for (const side of [-1, 1]) {
          for (const zLeg of [0.14, 0.32]) {
            bodyGroup.addChild(
              new Mesh3D({
                geometry: legGeo,
                material: matObsidian,
                position: { x: side * 0.19, y: -0.22, z: zLeg },
                rotation: { x: 0.36, y: 0, z: side * 0.42 },
              }),
            );
          }
        }

        renderer = r;
        stage2d = stage;
        view3d = v3d;
        beeRoot = root3d;
        holoPedestal = ped;
        holoRingOuter = ringOuter;
        holoRingMid = ringMid;
        holoRingInner = ringInner;
        holoBeam = beamMesh;
        crownGroup = crown;
        antL = antPivots[0];
        antR = antPivots[1];
        wingFL = fl;
        wingFR = fr;
        wingBL = bl;
        wingBR = br;
        ready = true;
        return true;
      } catch (err) {
        console.warn('[HiveMind] @pixi/3d Queen Bee fallback:', err?.message || err);
        failed = true;
        return false;
      }
    })();

    return initPromise;
  }

  function resize(w, h) {
    if (!ready || !renderer || !view3d) return;
    if (w === curW && h === curH) return;
    curW = w;
    curH = h;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.resize(w, h, dpr);
    renderer.canvas.style.width = `${w}px`;
    renderer.canvas.style.height = `${h}px`;
    view3d.setSize(w, h);
  }

  function renderFrame({ pitch, yaw, roll, t, morph, swoop = 1, dragging, activeBuzz, showPedestal }) {
    if (!ready || !renderer || !stage2d || !beeRoot || !view3d) return;

    // 480ms Top-Down Aerial (84° matching 2D icon!) -> Dramatic 3/4 Hero Camera Swoop (16° elevation, 32° azimuth)!
    const sw = clamp(swoop, 0, 1);
    const ease = 1 - Math.pow(1 - sw, 3); // cubicOut

    if (showPedestal) {
      const elevDeg = clamp(84 + (16 - 84) * ease + pitch * 0.38 * ease, 8, 86);
      // Azimuth sweeps smoothly from 176° (overhead top-down with head/crown pointing UP!) -> 34° (sleek 3/4 hero angle!)
      const azimDeg = 176 + (34 - 176) * ease + yaw * 0.55 * ease + Math.sin(t * 0.85) * 6.5 * ease;
      const dist = 5.35 + (4.25 - 5.35) * ease;
      const lookY = -0.08 + (0.06 - (-0.08)) * ease;
      const elRad = elevDeg * DEG2RAD;
      const azRad = azimDeg * DEG2RAD;
      const horiz = dist * Math.cos(elRad);
      view3d.camera.position.set(
        horiz * Math.sin(azRad),
        lookY + dist * Math.sin(elRad),
        horiz * Math.cos(azRad),
      );
      view3d.camera.lookAt({ x: 0, y: lookY, z: 0 });
    } else {
      // Free-floating detached orb: crisp 3/4 hero view responding directly to drag/hover
      view3d.camera.position.set(1.95, 1.05, 3.95);
      view3d.camera.lookAt({ x: 0, y: 0.04, z: 0 });
    }

    if (holoPedestal) {
      holoPedestal.visible = Boolean(showPedestal);
      if (showPedestal) {
        const pedScale = 0.52 + 0.48 * ease;
        holoPedestal.scale.set(pedScale, pedScale, pedScale);
        const pulse = 1 + Math.sin(t * 2.6) * 0.04;
        if (holoRingOuter) holoRingOuter.scale.set(pulse, 1, pulse);
        if (holoRingMid) holoRingMid.rotation.y = -t * 0.7;
        if (holoRingInner) holoRingInner.scale.set(1 + Math.cos(t * 3.1) * 0.06, 1, 1 + Math.cos(t * 3.1) * 0.06);
        if (holoBeam) holoBeam.rotation.y = t * 0.5;
      }
    }

    // Lift smoothly up from the glowing Cortana emitter ring during the 480ms aerial -> 3/4 hero swoop!
    const baseY = showPedestal ? (-0.12 + 0.42 * ease) : 0.04;
    const s = (showPedestal ? (0.86 + 0.20 * ease) : (0.64 + 0.48 * morph)) * (dragging ? 1.06 : 1.0);
    beeRoot.scale.set(s, s, s);
    beeRoot.position.set(0, baseY + Math.sin(t * 2.7) * 0.068 * ease, 0);
    beeRoot.rotation.set(
      (showPedestal ? (pitch * 0.22 * ease - 4 * ease) : (pitch - 5)) * DEG2RAD,
      (showPedestal ? (yaw * 0.25 * ease) : (yaw + Math.sin(t * 1.1) * 12 * morph)) * DEG2RAD,
      (roll * (showPedestal ? ease : 1)) * DEG2RAD,
    );

    if (crownGroup) {
      crownGroup.position.y = 0.29 + Math.sin(t * 3.0) * 0.015 * ease;
    }
    if (antL && antR) {
      const antSway = Math.sin(t * 4.2) * 0.05 * ease;
      antL.rotation.x = 0.86 + antSway;
      antR.rotation.x = 0.86 - antSway;
    }

    // Unfurl iconic logo.svg wings smoothly from swept rest into silky hover-flutter!
    const flapAmp = 0.12 + 0.88 * ease;
    const flapSpeed = dragging ? 46 : (activeBuzz ? 34 : 26);
    const flapFront = Math.sin(t * flapSpeed) * 0.46 * flapAmp;
    const flapBack = Math.sin(t * flapSpeed - 0.65) * 0.36 * flapAmp;
    const frontSpread = -0.18 + 0.10 * (1 - ease);
    const backSpread = 0.48 - 0.10 * ease;
    if (wingFL && wingFR) {
      wingFL.rotation.y = -frontSpread;
      wingFR.rotation.y = frontSpread;
      wingFL.rotation.z = 0.16 + flapFront;
      wingFR.rotation.z = -0.16 - flapFront;
    }
    if (wingBL && wingBR) {
      wingBL.rotation.y = backSpread;
      wingBR.rotation.y = -backSpread;
      wingBL.rotation.z = 0.10 + flapBack;
      wingBR.rotation.z = -0.10 - flapBack;
    }

    renderer.render(stage2d);
  }

  return {
    ensureInit,
    resize,
    renderFrame,
    isReady: () => ready,
    isFailed: () => failed,
    getCanvas: () => renderer?.canvas || null,
  };
}

export function createFloatingQueenBee({ isEnabled, isReducedMotion, onSetProtocol, onHide }) {
  // DOM elements:
  // 1) Holo-Projector Hover Card (Halo Cortana style — appears cleanly above Queen Bee bar on hover!)
  // 2) Detachable Free-Floating Orb (hidden by default at rest! Appears ONLY when user drags Queen Bee out!)
  let holoCard = null;
  let holoStageMount = null;
  let orbHost = null;
  let orb2dEl = null;
  let orb3dMount = null;
  let orbPopover = null;
  let trailLayer = null;

  const pixi3d = createPixi3DQueenRig();

  let detached = readSavedDetached();
  let posX = 0;
  let posY = 0;
  let holoOpen = false;
  let holoCloseTimer = null;
  let holoAnchorEl = null;

  let orbHovered = false;
  let dragging = false;
  let dragMoved = false;
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragStartPosX = 0;
  let dragStartPosY = 0;
  let pointerId = null;
  let lastClientX = 0;
  let lastClientY = 0;
  let lastTrailAt = 0;
  let orbPopoverOpen = false;

  // Smooth spring 3D state + 480ms Top-Down Aerial (84°) -> 3/4 Hero (16°) Camera Swoop state
  let morph = 0;
  let holoSwoop = 0;
  let curPitch = 0;
  let curYaw = 0;
  let curRoll = 0;
  let tgtPitch = 0;
  let tgtYaw = 0;
  let tgtRoll = 0;
  let simTime = 0;
  let lastFrameT = null;
  let rafId = null;

  let data = {
    modelName: 'Gemini 4 Neon',
    dotColor: '#60A5FA',
    statusLabel: 'Standby',
    statusCls: 'is-idle',
    summary: 'Autonomous orchestrator and final shipping gate.',
    activeWorkers: 0,
    totalWorkers: 0,
    proto: 'full_send',
    busy: false,
  };

  function defaultPos() {
    return {
      x: Math.max(MARGIN, window.innerWidth - ORB_SIZE - 26),
      y: Math.max(MARGIN + 52, window.innerHeight - ORB_SIZE - 26),
    };
  }

  function clampPos(x, y) {
    return {
      x: clamp(x, MARGIN, Math.max(MARGIN, window.innerWidth - ORB_SIZE - MARGIN)),
      y: clamp(y, MARGIN + 48, Math.max(MARGIN + 48, window.innerHeight - ORB_SIZE - MARGIN)),
    };
  }

  function applyOrbPos() {
    if (!orbHost) return;
    orbHost.style.left = `${Math.round(posX)}px`;
    orbHost.style.top = `${Math.round(posY)}px`;
    if (orbPopoverOpen) positionOrbPopover();
  }

  function mountCanvasInto(targetMount, w, h) {
    if (!targetMount || !pixi3d.isReady()) return;
    const canvas = pixi3d.getCanvas();
    if (!canvas) return;
    pixi3d.resize(w, h);
    if (canvas.parentElement !== targetMount) {
      targetMount.innerHTML = '';
      targetMount.appendChild(canvas);
    }
  }

  function wake3DEngine(targetMode) {
    const w = targetMode === 'holo' ? HOLO_W : DETACH_STAGE;
    const h = targetMode === 'holo' ? HOLO_H : DETACH_STAGE;
    if (!pixi3d.isReady() && !pixi3d.isFailed()) {
      void pixi3d.ensureInit(w, h).then((ok) => {
        if (!ok) return;
        if (holoOpen && holoStageMount) mountCanvasInto(holoStageMount, HOLO_W, HOLO_H);
        else if (detached && orb3dMount) mountCanvasInto(orb3dMount, DETACH_STAGE, DETACH_STAGE);
      });
    } else if (pixi3d.isReady()) {
      if (targetMode === 'holo' && holoStageMount) mountCanvasInto(holoStageMount, HOLO_W, HOLO_H);
      else if (detached && orb3dMount) mountCanvasInto(orb3dMount, DETACH_STAGE, DETACH_STAGE);
    }
    startLoop();
  }

  function spawnPollenMote(cx, cy) {
    if (!trailLayer || isReducedMotion()) return;
    const now = performance.now();
    if (now - lastTrailAt < 36) return;
    lastTrailAt = now;
    const mote = document.createElement('span');
    mote.className = 'hm-qorb-mote';
    mote.style.left = `${Math.round(cx + (Math.random() - 0.5) * 14)}px`;
    mote.style.top = `${Math.round(cy + (Math.random() - 0.5) * 14)}px`;
    trailLayer.appendChild(mote);
    setTimeout(() => mote.remove(), 540);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameT = null;
  }

  function startLoop() {
    if (rafId !== null || document.hidden) return;
    if (!holoOpen && (!isEnabled() || !detached)) return;
    lastFrameT = null;
    rafId = requestAnimationFrame(tick);
  }

  function syncDetachedVisuals() {
    if (orb2dEl) {
      const restVis = Math.max(0, 1 - morph * 1.35);
      orb2dEl.style.opacity = restVis.toFixed(3);
      orb2dEl.style.transform = `scale(${(1 - morph * 0.20).toFixed(3)})`;
    }
    if (orb3dMount) {
      const vis3d = Math.min(1, morph * 1.25);
      orb3dMount.style.opacity = vis3d.toFixed(3);
      orb3dMount.style.visibility = (detached && morph > 0.01) ? 'visible' : 'hidden';
    }
    if (orbHost) {
      orbHost.classList.toggle('is-3d-active', detached && morph > 0.08);
    }
  }

  function tick(now) {
    rafId = null;
    if (document.hidden) return;
    if (!holoOpen && (!isEnabled() || !detached) && morph <= 0.004 && holoSwoop <= 0.004) return;
    if (lastFrameT === null) lastFrameT = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameT) / 1000));
    lastFrameT = now;
    simTime += dt;

    const want3D = !isReducedMotion() && (holoOpen || (isEnabled() && detached && (orbHovered || dragging)));
    const targetMorph = want3D ? 1 : 0;
    const morphRate = targetMorph > morph ? 9.2 : 6.8;
    morph += (targetMorph - morph) * Math.min(1, dt * morphRate);
    if (Math.abs(targetMorph - morph) < 0.004) morph = targetMorph;

    // Linear 0..1 ramp over 480ms AFTER WebGL is ready so frame 0 ALWAYS starts at 84° top-down aerial!
    if (holoOpen && !isReducedMotion()) {
      if (pixi3d.isReady()) holoSwoop = Math.min(1, holoSwoop + dt / 0.48);
    } else {
      holoSwoop = Math.max(0, holoSwoop - dt / 0.28);
    }

    const ease = Math.min(1, dt * 11);
    curPitch += (tgtPitch - curPitch) * ease;
    curYaw += (tgtYaw - curYaw) * ease;
    curRoll += (tgtRoll - curRoll) * ease;
    if (!want3D) {
      tgtPitch = 0;
      tgtYaw = 0;
      tgtRoll = 0;
    } else if (dragging) {
      tgtRoll *= Math.pow(0.06, dt);
    }

    if (detached) syncDetachedVisuals();

    if (morph > 0.005 || holoSwoop > 0.004) {
      if (pixi3d.isReady()) {
        if ((holoOpen || holoSwoop > 0.004) && holoStageMount) {
          mountCanvasInto(holoStageMount, HOLO_W, HOLO_H);
          pixi3d.renderFrame({
            pitch: curPitch,
            yaw: curYaw,
            roll: curRoll,
            t: simTime,
            morph,
            swoop: holoSwoop,
            dragging: false,
            activeBuzz: data.activeWorkers > 0,
            showPedestal: true,
          });
        } else if (detached && orb3dMount) {
          mountCanvasInto(orb3dMount, DETACH_STAGE, DETACH_STAGE);
          pixi3d.renderFrame({
            pitch: curPitch,
            yaw: curYaw,
            roll: curRoll,
            t: simTime,
            morph,
            swoop: 1,
            dragging,
            activeBuzz: data.activeWorkers > 0,
            showPedestal: false,
          });
        }
      }
      rafId = requestAnimationFrame(tick);
    } else {
      // Settled cleanly -> 0% idle GPU/CPU!
      if (detached) syncDetachedVisuals();
    }
  }

  // --- Halo Cortana Holo-Projector Hover Card ---
  function positionHoloCard(anchor) {
    if (!holoCard || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const cw = 288;
    const ch = holoCard.offsetHeight || 258;
    const pad = 12;
    let left = rect.left + rect.width * 0.5 - cw * 0.36;
    left = clamp(left, pad, Math.max(pad, window.innerWidth - cw - pad));
    let top = rect.top - ch - 12;
    if (top < pad + 44) top = rect.bottom + 10;
    top = clamp(top, pad + 44, Math.max(pad + 44, window.innerHeight - ch - pad));
    holoCard.style.left = `${Math.round(left)}px`;
    holoCard.style.top = `${Math.round(top)}px`;
  }

  function showHoloCard(anchor) {
    mountDom();
    if (holoCloseTimer) {
      clearTimeout(holoCloseTimer);
      holoCloseTimer = null;
    }
    const wasClosed = !holoOpen;
    holoAnchorEl = anchor;
    holoOpen = true;
    if (wasClosed && holoSwoop < 0.05) {
      holoSwoop = 0; // Fresh hover starts directly overhead at 84° aerial matching our 2D Queen Bee icon!
    }
    if (holoCard) {
      const stEl = holoCard.querySelector('.hm-holo-status-chip');
      if (stEl) {
        stEl.innerHTML = `<i class="hm-dot" style="background:${escHtml(data.dotColor)}"></i>${escHtml(data.modelName)} · ${escHtml(data.statusLabel)}`;
      }
      const detBtn = holoCard.querySelector('.hm-holo-detach-btn');
      if (detBtn) detBtn.style.display = isEnabled() ? 'inline-flex' : 'none';
      holoCard.classList.add('visible');
      positionHoloCard(anchor);
    }
    tgtPitch = 0;
    tgtYaw = 0;
    tgtRoll = 0;
    wake3DEngine('holo');
  }

  function scheduleCloseHoloCard(delay = 140) {
    if (holoCloseTimer) clearTimeout(holoCloseTimer);
    holoCloseTimer = setTimeout(() => {
      holoCloseTimer = null;
      holoOpen = false;
      if (holoCard) holoCard.classList.remove('visible');
      startLoop(); // smoothly ease morph -> 0 and stop ticker!
    }, delay);
  }

  function detachFromPoint(clientX, clientY, startPointerEvent = null) {
    mountDom();
    holoOpen = false;
    if (holoCard) holoCard.classList.remove('visible');
    detached = true;
    saveDetached(true);
    const next = clampPos(clientX - ORB_SIZE * 0.5, clientY - ORB_SIZE * 0.5);
    posX = next.x;
    posY = next.y;
    savePos(posX, posY);
    applyOrbPos();
    if (orbHost) orbHost.style.display = 'flex';
    if (trailLayer) trailLayer.style.display = 'block';
    orbHovered = true;
    wake3DEngine('orb');
    if (startPointerEvent && orbHost) {
      pointerId = startPointerEvent.pointerId;
      dragging = true;
      dragMoved = true;
      dragStartClientX = startPointerEvent.clientX;
      dragStartClientY = startPointerEvent.clientY;
      lastClientX = startPointerEvent.clientX;
      lastClientY = startPointerEvent.clientY;
      dragStartPosX = posX;
      dragStartPosY = posY;
      orbHost.classList.add('is-dragging');
      try { orbHost.setPointerCapture(startPointerEvent.pointerId); } catch { /* ignore */ }
    }
  }

  function dockBackToBar() {
    closeOrbPopover();
    detached = false;
    saveDetached(false);
    orbHovered = false;
    dragging = false;
    morph = 0;
    syncDetachedVisuals();
    if (orbHost) orbHost.style.display = 'none';
    stopLoop();
  }

  function renderOrbPopoverContent() {
    if (!orbPopover) return;
    const p = data.proto || 'full_send';
    orbPopover.innerHTML = `
      <div class="hm-qorb-pop-head">
        <div style="display:flex;align-items:center;gap:7px;min-width:0">
          <span class="hm-qorb-pop-title">Queen Bee</span>
          <span class="hm-qorb-pop-status">${escHtml(data.statusLabel)}</span>
        </div>
        <button type="button" class="hm-qorb-pop-x" data-qorb-action="close" aria-label="Close">×</button>
      </div>
      <div class="hm-qorb-pop-meta">
        <span class="hm-qorb-model-chip"><i class="hm-dot" style="background:${escHtml(data.dotColor)}"></i>${escHtml(data.modelName)}</span>
        <span class="mono hm-qorb-count">${data.activeWorkers} active · ${data.totalWorkers} total</span>
      </div>
      <div class="hm-qorb-pop-summary">${escHtml(data.summary)}</div>
      <div class="hm-qorb-pop-protos" role="group" aria-label="Quick swarm protocol">
        <button type="button" class="hm-proto-btn ${p === 'full_send' ? 'active-full' : ''}" data-qorb-action="proto" data-proto="full_send" ${data.busy ? 'disabled' : ''}>Full send</button>
        <button type="button" class="hm-proto-btn ${p === 'wind_down' ? 'active-wind' : ''}" data-qorb-action="proto" data-proto="wind_down" ${data.busy ? 'disabled' : ''}>Wind down</button>
        <button type="button" class="hm-proto-btn ${p === 'end_now' ? 'active-end' : ''}" data-qorb-action="proto" data-proto="end_now" ${data.busy ? 'disabled' : ''}>End now</button>
      </div>
      <div class="hm-qorb-pop-foot">
        <button type="button" class="hm-qorb-hide-btn" data-qorb-action="dock">Dock back to bar</button>
        <button type="button" class="hm-qorb-hide-btn" data-qorb-action="hide">Disable 3D</button>
      </div>`;
  }

  function positionOrbPopover() {
    if (!orbPopover) return;
    const pw = 258;
    const ph = orbPopover.offsetHeight || 176;
    const pad = 12;
    let left = posX + ORB_SIZE - pw;
    if (left < pad) left = posX;
    left = clamp(left, pad, Math.max(pad, window.innerWidth - pw - pad));
    let top = posY - ph - 10;
    if (top < pad + 48) top = posY + ORB_SIZE + 10;
    top = clamp(top, pad + 48, Math.max(pad + 48, window.innerHeight - ph - pad));
    orbPopover.style.width = `${pw}px`;
    orbPopover.style.left = `${Math.round(left)}px`;
    orbPopover.style.top = `${Math.round(top)}px`;
  }

  function openOrbPopover() {
    if (!orbPopover) return;
    orbPopoverOpen = true;
    renderOrbPopoverContent();
    orbPopover.style.display = 'flex';
    positionOrbPopover();
  }

  function closeOrbPopover() {
    orbPopoverOpen = false;
    if (orbPopover) orbPopover.style.display = 'none';
  }

  function mountDom() {
    if (holoCard) return;

    trailLayer = document.createElement('div');
    trailLayer.className = 'hm-qorb-trails';
    trailLayer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(trailLayer);

    // 1. Halo Cortana-Style Holo-Projector Hover Card (anchored above Queen Bee bar on hover!)
    holoCard = document.createElement('div');
    holoCard.id = 'hm-queen-holo-card';
    holoCard.className = 'hm-queen-holo-card';
    holoCard.setAttribute('role', 'tooltip');
    holoCard.innerHTML = `
      <div class="hm-holo-stage">
        <div class="hm-holo-beam-glow" aria-hidden="true"></div>
        <div class="hm-holo-3d-mount" id="hm-holo-3d-mount"></div>
        <div class="hm-holo-emitter-base" aria-hidden="true"></div>
      </div>
      <div class="hm-holo-copy">
        <div class="hm-holo-title">Queen Bee (Orchestrator)</div>
        <div class="hm-holo-desc">Autonomous orchestrator and final shipping gate. Click to change which non-Save-locked model leads reviews and approves completed waves.</div>
        <div class="hm-holo-foot">
          <span class="hm-holo-status-chip"><i class="hm-dot" style="background:${escHtml(data.dotColor)}"></i>${escHtml(data.modelName)} · ${escHtml(data.statusLabel)}</span>
          <button type="button" class="hm-holo-detach-btn" data-holo-action="detach" title="Drag Queen Bee out as a free-floating 3D node">Drag out ↗</button>
        </div>
      </div>`;
    holoStageMount = holoCard.querySelector('#hm-holo-3d-mount');
    document.body.appendChild(holoCard);

    holoCard.addEventListener('pointerenter', () => {
      if (holoCloseTimer) { clearTimeout(holoCloseTimer); holoCloseTimer = null; }
      holoOpen = true;
      wake3DEngine('holo');
    });

    holoCard.addEventListener('pointermove', (e) => {
      if (!holoOpen) return;
      const r = holoCard.getBoundingClientRect();
      const nx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
      const ny = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
      tgtYaw = nx * 36;
      tgtPitch = -ny * 20;
      tgtRoll = nx * 7;
    });

    holoCard.addEventListener('pointerleave', () => {
      scheduleCloseHoloCard(140);
    });

    holoCard.addEventListener('pointerdown', (e) => {
      const detachBtn = e.target.closest('[data-holo-action="detach"]');
      if (detachBtn && e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
        detachFromPoint(e.clientX, e.clientY, e);
      }
    });

    // 2. Detachable Free-Floating 3D Companion Orb (hidden unless user explicitly drags Queen Bee out!)
    orbHost = document.createElement('div');
    orbHost.id = 'hm-queen-orb';
    orbHost.className = 'hm-qorb';
    orbHost.style.display = detached ? 'flex' : 'none';
    orbHost.setAttribute('role', 'button');
    orbHost.setAttribute('tabindex', '0');
    orbHost.setAttribute('aria-label', 'Floating Queen Bee — drag to move, click for controls, double-click to dock back to bar');
    orbHost.innerHTML = `
      <span class="hm-qorb-halo" aria-hidden="true"></span>
      <span class="hm-qorb-2d" aria-hidden="true">${renderCalm2DQueenSvg(32)}</span>
      <span class="hm-qorb-3d-mount" aria-hidden="true"></span>
      <span class="hm-qorb-badge-dot ${escHtml(data.statusCls)}" aria-hidden="true"></span>`;

    orb2dEl = orbHost.querySelector('.hm-qorb-2d');
    orb3dMount = orbHost.querySelector('.hm-qorb-3d-mount');
    if (orb3dMount) {
      orb3dMount.style.opacity = '0';
      orb3dMount.style.visibility = 'hidden';
    }
    document.body.appendChild(orbHost);

    orbPopover = document.createElement('div');
    orbPopover.id = 'hm-queen-orb-popover';
    orbPopover.className = 'hm-qorb-popover';
    orbPopover.setAttribute('role', 'dialog');
    orbPopover.setAttribute('aria-label', 'Queen Bee quick controls');
    document.body.appendChild(orbPopover);

    const saved = readSavedPos() || defaultPos();
    const clamped = clampPos(saved.x, saved.y);
    posX = clamped.x;
    posY = clamped.y;
    applyOrbPos();

    orbHost.addEventListener('pointerenter', () => {
      orbHovered = true;
      tgtPitch = 6;
      tgtYaw = -12;
      wake3DEngine('orb');
    });

    orbHost.addEventListener('pointermove', (e) => {
      if (dragging) return;
      orbHovered = true;
      const rect = orbHost.getBoundingClientRect();
      const nx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      tgtYaw = nx * 36;
      tgtPitch = -ny * 24;
      tgtRoll = nx * 10;
      wake3DEngine('orb');
    });

    orbHost.addEventListener('pointerleave', () => {
      orbHovered = false;
      if (!dragging) startLoop();
    });

    orbHost.addEventListener('dblclick', (e) => {
      e.preventDefault();
      dockBackToBar();
    });

    orbHost.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      pointerId = e.pointerId;
      dragging = true;
      dragMoved = false;
      dragStartClientX = e.clientX;
      dragStartClientY = e.clientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      dragStartPosX = posX;
      dragStartPosY = posY;
      orbHost.classList.add('is-dragging');
      try { orbHost.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      wake3DEngine('orb');
      e.preventDefault();
    });

    orbHost.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - dragStartClientX;
      const dy = e.clientY - dragStartClientY;
      if (Math.hypot(dx, dy) > 5) {
        dragMoved = true;
        if (orbPopoverOpen) closeOrbPopover();
      }
      if (!dragMoved) return;
      const vx = e.clientX - lastClientX;
      const vy = e.clientY - lastClientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const next = clampPos(dragStartPosX + dx, dragStartPosY + dy);
      posX = next.x;
      posY = next.y;
      applyOrbPos();

      tgtRoll = clamp(-vx * 1.45, -34, 34);
      tgtYaw = clamp(vx * 1.7, -42, 42);
      tgtPitch = clamp(vy * 1.1, -26, 26);
      spawnPollenMote(posX + ORB_SIZE * 0.5, posY + ORB_SIZE * 0.5);
    });

    const endDrag = (e) => {
      if (!dragging || (pointerId !== null && e.pointerId !== pointerId)) return;
      dragging = false;
      orbHost.classList.remove('is-dragging');
      try { orbHost.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      pointerId = null;

      if (dragMoved) {
        savePos(posX, posY);
      } else {
        if (orbPopoverOpen) closeOrbPopover();
        else openOrbPopover();
      }
      startLoop();
    };
    orbHost.addEventListener('pointerup', endDrag);
    orbHost.addEventListener('pointercancel', endDrag);

    orbPopover.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-qorb-action]');
      if (!btn) return;
      const act = btn.dataset.qorbAction;
      if (act === 'close') closeOrbPopover();
      else if (act === 'dock') dockBackToBar();
      else if (act === 'proto') {
        const proto = btn.dataset.proto;
        if (proto) onSetProtocol?.(proto);
        closeOrbPopover();
      } else if (act === 'hide') {
        closeOrbPopover();
        onHide?.();
      }
    });

    // Global delegation for hovering the Queen Bee bar icon (.hm-queen-holo-trigger) -> ALWAYS shows Halo Cortana 3D Holo Card!
    document.addEventListener('pointerover', (e) => {
      const trig = e.target.closest?.('.hm-queen-holo-trigger');
      if (trig) showHoloCard(trig);
    });

    document.addEventListener('pointermove', (e) => {
      if (!holoOpen || !holoAnchorEl) return;
      const trig = e.target.closest?.('.hm-queen-holo-trigger');
      if (!trig) return;
      const r = trig.getBoundingClientRect();
      const nx = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
      const ny = clamp(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1);
      tgtYaw = nx * 32;
      tgtPitch = -ny * 18;
      tgtRoll = nx * 6;
    });

    document.addEventListener('pointerout', (e) => {
      const trig = e.target.closest?.('.hm-queen-holo-trigger');
      if (!trig) return;
      if (e.relatedTarget && (trig.contains(e.relatedTarget) || holoCard?.contains(e.relatedTarget))) return;
      scheduleCloseHoloCard(150);
    });

    document.addEventListener('pointerdown', (e) => {
      if (orbPopoverOpen && !orbHost?.contains(e.target) && !orbPopover?.contains(e.target)) {
        closeOrbPopover();
      }
    });

    window.addEventListener('resize', () => {
      if (holoOpen && holoAnchorEl) positionHoloCard(holoAnchorEl);
      if (orbHost) {
        const c = clampPos(posX, posY);
        posX = c.x;
        posY = c.y;
        applyOrbPos();
      }
    });
  }

  function setEnabled(enabled) {
    mountDom();
    if (enabled) {
      detached = true;
      saveDetached(true);
      if (orbHost) orbHost.style.display = 'flex';
      if (trailLayer) trailLayer.style.display = 'block';
    } else {
      closeOrbPopover();
      detached = false;
      saveDetached(false);
      orbHovered = false;
      dragging = false;
      if (orbHost) orbHost.style.display = 'none';
      if (trailLayer) trailLayer.style.display = 'none';
      if (!holoOpen) {
        morph = 0;
        stopLoop();
      }
    }
  }

  function updateData(next) {
    data = { ...data, ...next };
    mountDom();
    const orbOn = Boolean(isEnabled());
    if (orbHost) {
      orbHost.style.display = orbOn ? 'flex' : 'none';
      orbHost.classList.toggle('is-buzzing', data.activeWorkers > 0);
      const dot = orbHost.querySelector('.hm-qorb-badge-dot');
      if (dot) dot.className = `hm-qorb-badge-dot ${data.statusCls || 'is-idle'}`;
    }
    if (trailLayer) trailLayer.style.display = orbOn ? 'block' : 'none';
    if (orbPopoverOpen) renderOrbPopoverContent();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stopLoop();
    } else if (holoOpen || (isEnabled() && (orbHovered || dragging || morph > 0.005))) {
      startLoop();
    }
  }

  return {
    updateData,
    setEnabled,
    onVisibilityChange,
    closePopover: () => {
      closeOrbPopover();
      holoOpen = false;
      if (holoCard) holoCard.classList.remove('visible');
    },
    showHoloCard,
    dockBackToBar,
    getRendererType: () => (pixi3d.isReady() ? 'pixi3d-webgl2' : (pixi3d.isFailed() ? 'canvas2d-fallback' : 'idle-2d')),
  };
}
