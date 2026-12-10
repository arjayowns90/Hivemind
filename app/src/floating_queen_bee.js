// Queen Bee status cards and the live WebGL companion.

import './pixi3d_csp_bridge.js';
import { Container, WebGLRenderer } from 'pixi.js';
import {
  Container3D,
  CylinderGeometry,
  DirectionalLight,
  Geometry3D,
  Material3D,
  Mesh3D,
  PointLight,
  TorusGeometry,
  View3D,
} from '@pixi/3d';

const ORB_POS_KEY = 'hivemind_queen_orb_pos_v2';
const ORB_SIZE = 54;
const HOLO_W = 248;
const HOLO_H = 148;
const DETACH_STAGE = ORB_SIZE;
const MARGIN = 16;
const DEG2RAD = Math.PI / 180;
const VOXEL_UNIT = 0.138;

// Each face uses a normal and two ordered corner axes (counterclockwise from outside).
const VOXEL_FACES = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
];

function addVoxelBlock(voxels, material, x, y, z, width = 1, height = 1, depth = 1) {
  for (let i = x; i < x + width; i++) {
    for (let j = y; j < y + height; j++) {
      for (let k = z; k < z + depth; k++) {
        voxels.set(`${i},${j},${k}`, { cell: [i, j, k], material });
      }
    }
  }
}

function buildVoxelMeshes(voxels) {
  const groups = new Map();
  for (const { cell, material } of voxels.values()) {
    if (!groups.has(material)) groups.set(material, { positions: [], normals: [], indices: [] });
    const { positions, normals, indices } = groups.get(material);
    for (const [normal, u, v] of VOXEL_FACES) {
      const neighbor = cell.map((value, axis) => value + normal[axis]);
      if (voxels.has(neighbor.join(','))) continue;
      const base = positions.length / 3;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        positions.push(...cell.map((value, axis) =>
          (value + (normal[axis] + s * u[axis] + t * v[axis]) / 2) * VOXEL_UNIT));
        normals.push(...normal);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return [...groups].map(([material, { positions, normals, indices }]) => new Mesh3D({
    material,
    geometry: new Geometry3D({
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint16Array(indices),
    }),
  }));
}

function createVoxelQueenBee() {
  const honey = new Material3D({ baseColor: 0xf5b942, roughness: 0.68 });
  const ink = new Material3D({ baseColor: 0x1d1916, roughness: 0.78 });
  const gold = new Material3D({ baseColor: 0xffc449, metallic: 0.35, roughness: 0.38 });
  const glint = new Material3D({
    baseColor: 0xfff3cc, roughness: 0.4, emissive: { color: 0xd8f3ff, strength: 0.45 },
  });
  const ruby = new Material3D({
    baseColor: 0xfa5272, roughness: 0.48, emissive: { color: 0xff315b, strength: 0.32 },
  });
  const frost = new Material3D({
    baseColor: 0xd8f3ff, roughness: 0.53, alphaMode: 'blend', alpha: 0.7,
  });
  const pearl = new Material3D({
    baseColor: 0xffffff, roughness: 0.42, alphaMode: 'blend', alpha: 0.88,
    emissive: { color: 0x9fe8ff, strength: 0.22 },
  });

  const body = new Map();
  // Abdomen slices narrow toward the stinger. The stepped corners catch the key light.
  const abdomen = [
    [-8, 0, ink], [-7, 1, honey], [-6, 2, honey], [-5, 3, ink], [-4, 3, honey],
    [-3, 4, honey], [-2, 4, ink], [-1, 4, ink], [0, 3, honey], [1, 3, honey],
  ];
  for (const [z, radius, color] of abdomen) {
    addVoxelBlock(body, color, -radius, -1, z, radius * 2 + 1, 3);
    if (radius >= 2) addVoxelBlock(body, color, 1 - radius, -2, z, radius * 2 - 1, 5);
    if (radius >= 3) addVoxelBlock(body, color, 2 - radius, 3, z, radius * 2 - 3);
  }

  // Thorax, head, visor, and paired eyes.
  addVoxelBlock(body, ink, -2, -1, 2, 5, 4);
  addVoxelBlock(body, honey, -3, -1, 3, 7, 4, 3);
  addVoxelBlock(body, honey, -2, -2, 3, 5, 6, 3);
  addVoxelBlock(body, honey, -2, -1, 6, 5, 4);
  addVoxelBlock(body, ink, -2, 0, 6, 5, 2);
  for (const side of [-1, 1]) {
    addVoxelBlock(body, glint, side * 2, 1, 7);
    addVoxelBlock(body, glint, side * 2, 2, 7);
    addVoxelBlock(body, ink, side * 3, 3, 5, 1, 2);
    addVoxelBlock(body, gold, side * 4, 4, 5);
  }

  // Three crown points, a white-gold rim, and the front-facing ruby.
  addVoxelBlock(body, gold, -2, 4, 4, 5, 1, 3);
  addVoxelBlock(body, gold, -2, 5, 6, 5);
  addVoxelBlock(body, gold, -2, 6, 6);
  addVoxelBlock(body, gold, 2, 6, 6);
  addVoxelBlock(body, gold, 0, 6, 6, 1, 2);
  addVoxelBlock(body, glint, 0, 7, 6);
  addVoxelBlock(body, ruby, 0, 5, 7);
  addVoxelBlock(body, ruby, 0, 5, 5);

  const root = new Container3D();
  root.addChild(...buildVoxelMeshes(body));

  const wings = [-1, 1].map((side) => {
    const plate = new Map();
    const wing = new Container3D({ position: { x: side * 3 * VOXEL_UNIT, y: 2 * VOXEL_UNIT, z: VOXEL_UNIT } });
    // Stepped forewing and shorter hindwing share a shoulder hinge.
    for (const [z, start, end] of [[4, 4, 6], [3, 2, 7], [2, 1, 7], [1, 0, 6],
      [0, 0, 4], [-1, 0, 2], [-2, 1, 4], [-3, 2, 5], [-4, 3, 4]]) {
      for (let x = start; x <= end; x++) {
        addVoxelBlock(plate, frost, side * x, 0, z);
      }
    }
    for (const [x, z] of [[3, 2], [4, 2], [5, 3], [6, 3], [3, -3]]) {
      addVoxelBlock(plate, pearl, side * x, 1, z);
    }
    wing.addChild(...buildVoxelMeshes(plate));
    root.addChild(wing);
    return wing;
  });
  return { root, wings };
}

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

// Both Queen Bee surfaces use the same voxel sculpt and camera choreography.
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
  let wings = [];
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
        const dpr = w === DETACH_STAGE ? 2 : Math.min(2, window.devicePixelRatio || 1);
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
            intensity: 0.62,
          },
        });
        stage.addChild(v3d);

        v3d.camera.fov = 34;
        v3d.camera.near = 0.1;
        v3d.camera.far = 40;
        v3d.camera.position.set(0, 0.55, 5.15);
        v3d.camera.lookAt({ x: 0, y: 0.02, z: 0 });

        // Directional key and rim with cyan and gold bounce.
        const keyLight = new DirectionalLight({
          color: 0xffebc4,
          intensity: 2.55,
          position: { x: 3.4, y: 5.0, z: 4.5 },
        });
        keyLight.lookAt({ x: 0, y: 0, z: 0 });

        const rimLight = new DirectionalLight({
          color: 0x7dd3fc,
          intensity: 1.6,
          position: { x: -3.6, y: 2.4, z: -2.8 },
        });
        rimLight.lookAt({ x: 0, y: 0, z: 0 });

        const holoUpLight = new PointLight({
          color: 0x38bdf8,
          intensity: 2.0,
          range: 7,
          position: { x: 0, y: -1.45, z: 0.8 },
        });

        const goldBounce = new PointLight({
          color: 0xf5b942,
          intensity: 2.2,
          range: 8,
          position: { x: 1.4, y: -0.9, z: 2.1 },
        });
        v3d.root.addChild(keyLight, rimLight, holoUpLight, goldBounce);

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

        // Holo-Emitter Ring Pedestal + Volumetric Light Beam directly beneath the Queen Bee
        const ped = new Container3D({ position: { x: 0, y: -0.84, z: 0 } });
        const ringOuter = new Mesh3D({
          geometry: new TorusGeometry({ radius: 1.02, tube: 0.022, radialSegments: 10, tubularSegments: 52 }),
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

        const queen = createVoxelQueenBee();
        v3d.root.addChild(queen.root);

        renderer = r;
        stage2d = stage;
        view3d = v3d;
        beeRoot = queen.root;
        holoPedestal = ped;
        holoRingOuter = ringOuter;
        holoRingMid = ringMid;
        holoRingInner = ringInner;
        holoBeam = beamMesh;
        wings = queen.wings;
        ready = true;
        return true;
      } catch (err) {
        console.warn('[HiveMind] Queen Bee WebGL unavailable:', err?.message || err);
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

  function renderFrame({ pitch, yaw, roll, t, swoop = 1, dragging, activeBuzz, showPedestal }) {
    if (!ready || !renderer || !stage2d || !beeRoot || !view3d) return;

    const sw = clamp(swoop, 0, 1);
    const ease = sw * sw * (3 - 2 * sw);
    const elev = (83 + (30 - 83) * ease + pitch * 0.38 * ease) * DEG2RAD;
    const azim = (180 + (41 - 180) * ease + yaw * 0.55 * ease) * DEG2RAD;
    const dist = showPedestal ? 5.55 - 0.72 * ease : 5.65 - 0.45 * ease;
    const lookY = showPedestal ? -0.08 + 0.14 * ease : 0.16;
    const horiz = dist * Math.cos(elev);
    view3d.camera.position.set(
      horiz * Math.sin(azim),
      lookY + dist * Math.sin(elev),
      horiz * Math.cos(azim),
    );
    view3d.camera.lookAt({ x: 0, y: lookY, z: 0 });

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

    // Lift smoothly up from the glowing emitter ring during the 480ms aerial -> 3/4 hero swoop!
    const baseY = showPedestal ? (-0.12 + 0.32 * ease) : 0.04;
    const s = (showPedestal ? (0.86 + 0.18 * ease) : 0.91) * (dragging ? 1.06 : 1.0);
    beeRoot.scale.set(s, s, s);
    beeRoot.position.set(0, baseY + Math.sin(t * 2.7) * 0.068 * ease, 0);
    beeRoot.rotation.set(
      (showPedestal ? (pitch * 0.22 * ease - 4 * ease) : ((pitch - 5) * ease)) * DEG2RAD,
      (showPedestal ? (yaw * 0.25 * ease) : ((yaw * 0.25 + Math.sin(t * 1.1) * 6) * ease)) * DEG2RAD,
      (roll * ease) * DEG2RAD,
    );

    const flapSpeed = dragging ? 46 : (activeBuzz ? 34 : 26);
    const flap = Math.sin(t * flapSpeed) * (0.045 + 0.36 * ease);
    wings[0].rotation.z = -0.12 - flap;
    wings[1].rotation.z = 0.12 + flap;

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
  // 1) Holo-Projector Hover Card (— appears cleanly above Queen Bee bar on hover!)
  // 2) Detachable Free-Floating Orb (hidden by default at rest! Appears ONLY when user drags Queen Bee out!)
  let holoCard = null;
  let holoStageMount = null;
  let orbHost = null;
  let orb3dMount = null;
  let orbPopover = null;
  let trailLayer = null;

  const holoRig = createPixi3DQueenRig();
  const orbRig = createPixi3DQueenRig();

  let detached = isEnabled();
  let posX = 0;
  let posY = 0;
  let holoOpen = false;
  let holoCloseTimer = null;
  let holoAnchorEl = null;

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
  let orbPinned = false;
  let orbCloseTimer = null;

  // Smooth spring 3D state + 480ms Top-Down Aerial (84°) -> 3/4 Hero (16°) Camera Swoop state
  let orbSwoop = 0;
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

  function wake3DEngine(target) {
    const isHolo = target === 'holo';
    const rig = isHolo ? holoRig : orbRig;
    const mount = isHolo ? holoStageMount : orb3dMount;
    const w = isHolo ? HOLO_W : DETACH_STAGE;
    const h = isHolo ? HOLO_H : DETACH_STAGE;
    if (rig.isReady() || rig.isFailed()) {
      startLoop();
      return;
    }
    void rig.ensureInit(w, h).then((ok) => {
      if (!ok) return;
      mount.appendChild(rig.getCanvas());
      startLoop();
    });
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
    if (!holoOpen && !orbVisible()) return;
    lastFrameT = null;
    rafId = requestAnimationFrame(tick);
  }

  function orbVisible() {
    return detached && isEnabled();
  }

  function tick(now) {
    rafId = null;
    const visible = orbVisible();
    if (document.hidden || (!holoOpen && !visible)) return;
    const dt = lastFrameT === null ? 0 : clamp((now - lastFrameT) / 1000, 0.001, 0.05);
    lastFrameT = now;
    const reduced = isReducedMotion();
    if (!reduced) simTime += dt;

    const hero = orbPopoverOpen || dragging;
    orbSwoop = reduced ? Number(hero) : clamp(orbSwoop + (hero ? dt / 0.48 : -dt / 0.32), 0, 1);
    if (holoOpen && holoRig.isReady()) holoSwoop = reduced ? 1 : Math.min(1, holoSwoop + dt / 0.48);
    if (!hero && !holoOpen) tgtPitch = tgtYaw = tgtRoll = 0;
    if (dragging) tgtRoll *= Math.pow(0.06, dt);
    const ease = Math.min(1, dt * 11);
    curPitch += (tgtPitch - curPitch) * ease;
    curYaw += (tgtYaw - curYaw) * ease;
    curRoll += (tgtRoll - curRoll) * ease;
    const pose = {
      pitch: curPitch,
      yaw: curYaw,
      roll: curRoll,
      t: simTime,
      activeBuzz: data.activeWorkers > 0,
    };

    if (visible && orbRig.isReady()) {
      orbHost.classList.toggle('is-3d-active', hero);
      orbRig.renderFrame({ ...pose, swoop: orbSwoop, dragging, showPedestal: false });
    }
    if (holoOpen && holoRig.isReady()) {
      holoRig.renderFrame({ ...pose, swoop: holoSwoop, dragging: false, showPedestal: true });
    }
    rafId = requestAnimationFrame(tick);
  }

  // --- Holo-Projector Hover Card ---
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
    holoAnchorEl = anchor;
    if (!holoOpen) holoSwoop = 0;
    holoOpen = true;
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
      if (!orbVisible()) stopLoop();
    }, delay);
  }

  function detachFromPoint(clientX, clientY, startPointerEvent = null) {
    mountDom();
    holoOpen = false;
    if (holoCard) holoCard.classList.remove('visible');
    detached = true;
    const next = clampPos(clientX - ORB_SIZE * 0.5, clientY - ORB_SIZE * 0.5);
    posX = next.x;
    posY = next.y;
    savePos(posX, posY);
    applyOrbPos();
    if (orbHost) orbHost.style.display = 'flex';
    if (trailLayer) trailLayer.style.display = 'block';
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
    dragging = false;
    orbSwoop = 0;
    if (orbHost) orbHost.style.display = 'none';
    if (trailLayer) trailLayer.style.display = 'none';
    if (!holoOpen) stopLoop();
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
    const pad = 12;
    orbPopover.style.width = `${pw}px`;
    const ph = orbPopover.offsetHeight || 176;
    let left = posX + ORB_SIZE - pw;
    if (left < pad) left = posX;
    left = clamp(left, pad, Math.max(pad, window.innerWidth - pw - pad));
    let top = posY - ph - 10;
    if (top < pad + 48) top = posY + ORB_SIZE + 10;
    top = clamp(top, pad + 48, Math.max(pad + 48, window.innerHeight - ph - pad));
    orbPopover.style.left = `${Math.round(left)}px`;
    orbPopover.style.top = `${Math.round(top)}px`;
  }

  function openOrbPopover() {
    if (!orbPopover) return;
    cancelOrbClose();
    if (orbPopoverOpen) return;
    orbPopoverOpen = true;
    orbHost?.setAttribute('aria-expanded', 'true');
    renderOrbPopoverContent();
    orbPopover.style.display = 'flex';
    positionOrbPopover();
  }

  function closeOrbPopover() {
    cancelOrbClose();
    orbPinned = false;
    orbPopoverOpen = false;
    orbHost?.setAttribute('aria-expanded', 'false');
    if (orbPopover) orbPopover.style.display = 'none';
  }

  function cancelOrbClose() {
    clearTimeout(orbCloseTimer);
    orbCloseTimer = null;
  }

  function scheduleOrbClose() {
    cancelOrbClose();
    if (!orbPinned && !dragging) orbCloseTimer = setTimeout(closeOrbPopover, 220);
  }

  function toggleOrbPin() {
    if (orbPinned) closeOrbPopover();
    else {
      orbPinned = true;
      openOrbPopover();
    }
  }

  function mountDom() {
    if (holoCard) return;

    trailLayer = document.createElement('div');
    trailLayer.className = 'hm-qorb-trails';
    trailLayer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(trailLayer);

    // 1. Holo-Projector Hover Card (anchored above Queen Bee bar on hover!)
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

    // Floating companion with a dedicated WebGL canvas.
    orbHost = document.createElement('div');
    orbHost.id = 'hm-queen-orb';
    orbHost.className = 'hm-qorb';
    orbHost.style.display = detached ? 'flex' : 'none';
    orbHost.setAttribute('role', 'button');
    orbHost.setAttribute('tabindex', '0');
    orbHost.setAttribute('aria-controls', 'hm-queen-orb-popover');
    orbHost.setAttribute('aria-expanded', 'false');
    orbHost.setAttribute('aria-label', 'Floating Queen Bee — drag to move, click for controls, double-click to dock back to bar');
    orbHost.innerHTML = `
      <span class="hm-qorb-halo" aria-hidden="true"></span>
      <span class="hm-qorb-3d-mount" aria-hidden="true"></span>
      <span class="hm-qorb-badge-dot ${escHtml(data.statusCls)}" aria-hidden="true"></span>`;

    orb3dMount = orbHost.querySelector('.hm-qorb-3d-mount');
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

    orbHost.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch' && !dragging) openOrbPopover();
    });
    orbHost.addEventListener('pointerleave', scheduleOrbClose);
    orbHost.addEventListener('focus', openOrbPopover);
    orbHost.addEventListener('blur', (event) => {
      if (!orbPopover.contains(event.relatedTarget)) scheduleOrbClose();
    });
    orbHost.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) toggleOrbPin();
      } else if (event.key === 'Escape') closeOrbPopover();
    });
    orbPopover.addEventListener('pointerenter', cancelOrbClose);
    orbPopover.addEventListener('pointerleave', scheduleOrbClose);
    orbPopover.addEventListener('focusin', cancelOrbClose);
    orbPopover.addEventListener('focusout', (event) => {
      if (!orbPopover.contains(event.relatedTarget)) scheduleOrbClose();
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

      if (dragMoved) savePos(posX, posY);
      else if (e.type === 'pointerup') toggleOrbPin();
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

    // Global delegation for hovering the Queen Bee bar icon (.hm-queen-holo-trigger) -> ALWAYS shows 3D Holo Card!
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
      if (orbVisible() && !dragging) {
        const saved = readSavedPos() || defaultPos();
        const c = clampPos(saved.x, saved.y);
        posX = c.x;
        posY = c.y;
        applyOrbPos();
      }
    });
  }

  function setEnabled(enabled) {
    mountDom();
    detached = enabled;
    if (!enabled) {
      closeOrbPopover();
      dragging = false;
      orbSwoop = 0;
      if (!holoOpen) stopLoop();
    }
    orbHost.style.display = enabled ? 'flex' : 'none';
    trailLayer.style.display = enabled ? 'block' : 'none';
    if (enabled) {
      const saved = readSavedPos() || defaultPos();
      const next = clampPos(saved.x, saved.y);
      posX = next.x;
      posY = next.y;
      applyOrbPos();
      wake3DEngine('orb');
    }
  }

  function updateData(next) {
    data = { ...data, ...next };
    mountDom();
    const orbOn = orbVisible();
    if (orbHost) {
      orbHost.style.display = orbOn ? 'flex' : 'none';
      orbHost.classList.toggle('is-buzzing', data.activeWorkers > 0);
      const dot = orbHost.querySelector('.hm-qorb-badge-dot');
      if (dot) dot.className = `hm-qorb-badge-dot ${data.statusCls || 'is-idle'}`;
    }
    if (trailLayer) trailLayer.style.display = orbOn ? 'block' : 'none';
    if (orbOn && !orbRig.isReady() && !orbRig.isFailed()) wake3DEngine('orb');
    if (orbPopoverOpen && !orbPopover.contains(document.activeElement)) {
      renderOrbPopoverContent();
      positionOrbPopover();
    }
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stopLoop();
    } else if (holoOpen || orbVisible()) {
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
    getRendererType: () => (orbRig.isReady() || holoRig.isReady() ? 'pixi3d-webgl2' : 'unavailable'),
  };
}
