// HiveMind v3.7 — 100% Native PixiJS v8 WebGL2 Pixel-Art Woodland, Sky Critters & Honeybees
// Exclusively rendered inside the dimmed Worker & Review Inspector scrim diorama
// (ONLY in Seasonal Diorama — ZERO CPU 2D overlay, ZERO per-frame createRadialGradient()!).

import { Graphics, Sprite } from 'pixi.js';

const PX = 2.65;

const SPRITES = {
  rabbit: {
    palWinter: { a: '#f1f5f9', b: '#cbd5e1', c: '#ffffff', e: '#0f172a', p: '#f4a6b8' },
    palWarm:   { a: '#a8825e', b: '#7c5c3e', c: '#efe4d4', e: '#0f172a', p: '#e899a8' },
    frames: {
      chill1: [
        '......aa....',
        '......ap....',
        '.....aap....',
        '.....aaaa...',
        '....aaaeac..',
        '....aaaaaa..',
        '...aaaccc...',
        '..aaaaaa....',
        '.caaaaaab...',
        '.caaaabbb...',
        '..bbbb.bb...',
      ],
      chill2: [
        '.....aa.....',
        '......aa....',
        '.....aap....',
        '.....aaaa...',
        '....aaaeac..',
        '....aaaaap..',
        '...aaaccc...',
        '..aaaaaa....',
        '.caaaaaab...',
        '.caaaabbb...',
        '..bbbb.bb...',
      ],
      crouch: [
        '............',
        '............',
        '.....aa.....',
        '......aap...',
        '.......aaaa.',
        '..aaaaaaeac.',
        '.caaaaaaaaa.',
        '.caaaaaabb..',
        '..bbbbbbbb..',
        '..bb....bb..',
      ],
      hop: [
        '............',
        '.....aa.....',
        '......aaa...',
        '........aaa.',
        '...aaaaaaea.',
        '.ccaaaaaaaa.',
        '..aaaaaaaa..',
        '.bb......bb.',
        'bb........bb',
        '............',
      ],
    },
  },

  fox: {
    pal: { a: '#ea580c', b: '#c2410c', c: '#fff7ed', d: '#1e1b18', e: '#0f172a', w: '#ffffff' },
    frames: {
      trot1: [
        '...........d..d.',
        '..........aa.aa.',
        '..ww......aaaaa.',
        '.wcaa....aaaeaa.',
        'wcaaa...aaaacccd',
        '.aaaa..aaaaaa...',
        '..aaaaaaaaaaa...',
        '....aaaaaaaa....',
        '....a.aa..a.a...',
        '...d..d...d..d..',
      ],
      trot2: [
        '...........d..d.',
        '..........aa.aa.',
        '.www......aaaaa.',
        'wcaaa....aaaeaa.',
        '.aaaa...aaaacccd',
        '..aaaa.aaaaaa...',
        '...aaaaaaaaaa...',
        '....aaaaaaaa....',
        '.....aa...aa....',
        '....d..d.d..d...',
      ],
      run1: [
        '............d...',
        '..........d.aa..',
        'www........aaaa.',
        'caaaa.....aaaeaa',
        '.aaaaaaaaaaacccd',
        '..aaaaaaaaaaa...',
        '...aa......aa...',
        '..d.........dd..',
        '.d..............',
      ],
      run2: [
        '...........d....',
        '.........d.aa...',
        'www.......aaaaa.',
        'caaaa....aaaeaa.',
        '.aaaaaaaaaaacccd',
        '...aaaaaaaaaa...',
        '.....aa...aa....',
        '....dd.....dd...',
        '................',
      ],
      sniff: [
        '................',
        '..ww.......d.d..',
        '.wcaa.....aaaa..',
        'wcaaa....aaaaa..',
        '.aaaa...aaaaaa..',
        '..aaaaaaaaaaeaa.',
        '...aaaaaaaaacccd',
        '....aa.....aa...',
        '....d......d....',
      ],
    },
  },

  badger: {
    pal: { a: '#64748b', b: '#475569', c: '#f8fafc', d: '#1e293b', e: '#0f172a' },
    frames: {
      walk1: [
        '................',
        '..........cc....',
        '...aaaaaaaacc...',
        '..aaaaaaaaadcd..',
        '.daaaaaaaaacccd.',
        '.daaaaaaaaaaddd.',
        '..ddddddddddd...',
        '..dd..dd..dd.d..',
        '..d...d....d.d..',
      ],
      walk2: [
        '................',
        '..........cc....',
        '..aaaaaaaaacc...',
        '.daaaaaaaaadcd..',
        '.daaaaaaaaacccd.',
        '..aaaaaaaaaaddd.',
        '..ddddddddddd...',
        '...dd.dd.dd..d..',
        '...d...d..d.....',
      ],
      sniff: [
        '................',
        '................',
        '...aaaaaaaacc...',
        '..aaaaaaaaadcd..',
        '.daaaaaaaaaccc..',
        '.daaaaaaaaaaadd.',
        '..ddddddddddddd.',
        '..dd..dd...dd...',
      ],
    },
  },

  squirrel: {
    pal: { a: '#c2410c', b: '#9a3412', c: '#fed7aa', e: '#0f172a', d: '#7c2d12' },
    frames: {
      run1: [
        '.aaa........',
        'aabaa.......',
        'aaabaa...a..',
        '.aaaa...aaa.',
        '..aaa..aaea.',
        '...aaaaaaaa.',
        '....aaacaa..',
        '...d.....dd.',
      ],
      run2: [
        '..aaa.......',
        '.aabaa......',
        '.aaabaa..a..',
        '..aaa...aaa.',
        '...aaa.aaea.',
        '....aaaaaaa.',
        '.....aacaa..',
        '....dd...d..',
      ],
      perk: [
        '.aaa........',
        'aabaa..a....',
        'aaaba.aaa...',
        'aaaba.aaea..',
        '.aaa..aaac..',
        '..aaa.aaac..',
        '...aaaaa....',
        '...bbbbb....',
      ],
    },
  },

  hedgehog: {
    pal: { a: '#57534e', b: '#292524', c: '#d6c3a5', d: '#a89274', e: '#0f172a' },
    frames: {
      walk1: [
        '................',
        '...b.b.b.b......',
        '..babababab.....',
        '.bababababcc....',
        '.bababababcec...',
        '..bbbbbbbbccd...',
        '...d..d..d..d...',
      ],
      walk2: [
        '................',
        '..b.b.b.b.......',
        '.babababab......',
        '.bababababcc....',
        '..bababababec...',
        '..bbbbbbbbccd...',
        '....d..d..d.....',
      ],
    },
  },

  deer: {
    pal: { a: '#b45309', b: '#92400e', c: '#fef3c7', d: '#451a03', e: '#0f172a', h: '#d6b88c' },
    frames: {
      trot1: [
        '...............h..h.',
        '..............h.hh..',
        '...............hh...',
        '..............aaaa..',
        '.............aaaeaa.',
        '.............aaaaccd',
        '............aaa.....',
        '..c........aaaa.....',
        '.caaaaaaaaaaaa......',
        '..aaaaaaaaaaa.......',
        '...aaacccccaa.......',
        '...aa.....aa........',
        '..aa.......aa.......',
        '..a.........a.......',
        '.d...........d......',
      ],
      trot2: [
        '...............h..h.',
        '..............h.hh..',
        '...............hh...',
        '..............aaaa..',
        '.............aaaeaa.',
        '.............aaaaccd',
        '............aaa.....',
        '..c........aaaa.....',
        '.caaaaaaaaaaaa......',
        '..aaaaaaaaaaa.......',
        '...aaacccccaa.......',
        '....aa...aa.........',
        '....aa...aa.........',
        '.....a...a..........',
        '....d.....d.........',
      ],
      graze: [
        '....................',
        '....................',
        '....................',
        '....................',
        '..c.................',
        '.caaaaaaaaaaa.......',
        '..aaaaaaaaaaaa......',
        '...aaacccccaaaa..h..',
        '...aa.....aaaaaa.hh.',
        '...aa......aaaaaaa..',
        '...a........aaaeaa..',
        '..d..........aaaccd.',
        '....................',
      ],
      bound: [
        '................h..h',
        '...............h.hh.',
        '................hh..',
        '...............aaaa.',
        '..............aaaeaa',
        '.............aaaaccd',
        '..c........aaaa.....',
        '.caaaaaaaaaaaa......',
        '..aaaaaaaaaaa.......',
        '...aaacccccaa.......',
        '..aa.......aaa......',
        '.aa.........aaa.....',
        'd............d......',
      ],
    },
  },

  bird: {
    palWinter: { a: '#78716c', b: '#57534e', r: '#ef4444', c: '#f8fafc', e: '#0f172a', y: '#f59e0b' },
    palWarm:   { a: '#38bdf8', b: '#0284c7', r: '#f97316', c: '#fff7ed', e: '#0f172a', y: '#f59e0b' },
    frames: {
      flyUp: [
        '....bb......',
        '...baab.....',
        '....aa..aa..',
        '.bb.aaa.aea.',
        '..aaaaaaaryy',
        '....aarrr...',
        '.....ccc....',
      ],
      flyDown: [
        '............',
        '........aa..',
        '.bb.aaaaaea.',
        '..aaaaaaaryy',
        '...baaarrr..',
        '....bbccc...',
        '.....b......',
      ],
      hop: [
        '.......aa...',
        '......aaea..',
        '..b..aaaaryy',
        '.bbbaaaarrr.',
        '...baaaaccc.',
        '....aaccc...',
        '.....y..y...',
      ],
      peck: [
        '............',
        '..b.........',
        '.bbbaaa.....',
        '...baaaaa...',
        '....aaaraea.',
        '.....cccrryy',
        '.....y..y...',
      ],
    },
  },

  owl: {
    palWinter: { a: '#f1f5f9', b: '#cbd5e1', c: '#ffffff', d: '#94a3b8', e: '#f59e0b', k: '#0f172a' },
    palWarm:   { a: '#92400e', b: '#78350f', c: '#fde68a', d: '#451a03', e: '#f59e0b', k: '#0f172a' },
    palSpooky: { a: '#6d28d9', b: '#4c1d95', c: '#ddd6fe', d: '#2e1065', e: '#fbbf24', k: '#0f172a' },
    frames: {
      flapUp: [
        '....dd......dd..',
        '...baab....baab.',
        '..baaaab..baaa..',
        '...aaaaaabaccca.',
        '.ddaaaaaaaacekec',
        '..daaaaaaaaccck.',
        '....bbbbbb......',
      ],
      glide: [
        '................',
        '..........aaaa..',
        'ddbbbbbaaaaccca.',
        '.baaaaaaaaacekec',
        '..daaaaaaaaccck.',
        '....bbbbbb......',
        '................',
      ],
      flapDown: [
        '................',
        '..........aaaa..',
        '.ddaaaaaabaccca.',
        '..daaaaaaaacekec',
        '...baaaab..ccck.',
        '....baab........',
        '.....dd.........',
      ],
    },
  },

  bat: {
    pal: { a: '#3b0764', b: '#581c87', c: '#a855f7', e: '#fb923c' },
    frames: {
      up: [
        'bb..........bb',
        'babb......bbab',
        '.babb.aa.bbab.',
        '..bbbaaeabbb..',
        '.....aaaa.....',
      ],
      down: [
        '.....aaaa.....',
        '..bbbaaeabbb..',
        '.babb.aa.bbab.',
        'babb......bbab',
        'bb..........bb',
      ],
    },
  },

  bee: {
    pal: { y: '#f5b942', g: '#fde68a', d: '#1f160c', w: '#e0f2fe', c: '#ffffff' },
    frames: {
      up: [
        '...ww.ww....',
        '..wccwccw...',
        '..dygdydy...',
        '.ddygdydyd..',
        '..dygdydy...',
      ],
      down: [
        '............',
        '..dygdydy...',
        '.ddygdydyd..',
        '..dygdydy...',
        '...ww.ww....',
      ],
    },
  },
};

function drawPixelSprite(ctx, grid, pal, cx, footY, dir, px = PX) {
  const rows = grid.length;
  const cols = grid[0].length;
  const w = cols * px;
  const h = rows * px;
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(footY));
  if (dir < 0) ctx.scale(-1, 1);
  const ox = -w * 0.5;
  const oy = -h;
  for (let r = 0; r < rows; r++) {
    const line = grid[r];
    for (let c = 0; c < cols; c++) {
      const ch = line[c];
      if (ch === '.' || ch === ' ') continue;
      const col = pal[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(Math.floor(ox + c * px), Math.floor(oy + r * px), Math.ceil(px), Math.ceil(px));
    }
  }
  ctx.restore();
}

function drawAlertBubble(ctx, x, y, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rx - 3, ry - 15, 6, 15);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(rx - 1.5, ry - 13, 3, 7);
  ctx.fillRect(rx - 1.5, ry - 4, 3, 2.5);
  ctx.restore();
}

export function createScrimCritters({ emitPuff }) {
  const active = [];
  let nextSpawnIn = 1.2;

  function pickSurfaceY(x, H, heightField, cols, colW, season) {
    if (season === 'summer' || season === 'halloween' || cols < 2 || !heightField || heightField.length === 0) {
      return H - 3;
    }
    const col = Math.max(0, Math.min(cols - 1, Math.round(x / colW)));
    const h = heightField[col] || 0;
    return H - Math.max(0, h - Math.min(3.2, h * 0.14));
  }

  function kickPuff(x, y, dir, season, count = 2, strength = 1) {
    if (typeof emitPuff === 'function') emitPuff(x, y, dir, season, count, strength);
  }

  function spawnChaseFox(rabbit, W) {
    const dir = rabbit.dir;
    const startX = dir > 0 ? -28 : W + 28;
    active.push({
      kind: 'fox',
      dir,
      x: startX,
      hopY: 0,
      phase: 'stalk',
      speed: 72,
      targetRabbit: rabbit,
      chasing: true,
      animT: 0,
      alertT: 0,
    });
  }

  function spawnCritter(W, H, season, forceGround = false) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = dir > 0 ? -34 : W + 34;

    if (!forceGround && season === 'halloween' && Math.random() < 0.45) {
      // Gliding spooky owl or darting twilight bat across the 3D dot-wave sky
      const isBat = Math.random() < 0.55;
      const cruiseY = Math.max(36, H * (0.14 + Math.random() * 0.34));
      active.push({
        kind: isBat ? 'bat' : 'owl',
        dir,
        x: startX,
        y: cruiseY,
        cruiseY,
        hopY: 0,
        phase: 'fly',
        speed: isBat ? (94 + Math.random() * 28) : (62 + Math.random() * 18),
        animT: 0,
      });
      return;
    }

    if (!forceGround && (season === 'spring' || season === 'summer') && Math.random() < 0.34) {
      // Playful golden HiveMind Honeybee meandering gently across the mid-scrim!
      const cruiseY = Math.max(54, H * (0.30 + Math.random() * 0.40));
      active.push({
        kind: 'bee',
        dir,
        x: startX,
        y: cruiseY,
        cruiseY,
        hopY: 0,
        phase: 'buzz',
        speed: 48 + Math.random() * 20,
        animT: Math.random() * 4,
      });
      return;
    }

    const r = Math.random();
    if (r < 0.25) {
      const willChase = Math.random() < 0.62;
      const chillX = dir > 0 ? W * (0.28 + Math.random() * 0.30) : W * (0.42 + Math.random() * 0.30);
      active.push({
        kind: 'rabbit',
        dir,
        x: startX,
        hopY: 0,
        hopVy: 0,
        phase: 'hop',
        wait: 0,
        animT: 0,
        willChase,
        chillX,
        chillDur: 3.0 + Math.random() * 2.5,
        alertT: 0,
        foxSpawned: false,
        fleeing: false,
      });
    } else if (r < 0.38) {
      active.push({
        kind: 'fox',
        dir,
        x: startX,
        hopY: 0,
        phase: 'trot',
        speed: 52 + Math.random() * 16,
        pauseX: Math.random() < 0.55 ? W * (0.28 + Math.random() * 0.44) : -999,
        pauseDur: 1.5 + Math.random() * 1.4,
        pausedDone: false,
        wait: 0,
        animT: 0,
        chasing: false,
        alertT: 0,
      });
    } else if (r < 0.50) {
      active.push({
        kind: 'deer',
        dir,
        x: startX,
        hopY: 0,
        phase: 'trot',
        speed: 46 + Math.random() * 14,
        pauseX: Math.random() < 0.65 ? W * (0.26 + Math.random() * 0.48) : -999,
        pauseDur: 2.0 + Math.random() * 1.8,
        pausedDone: false,
        wait: 0,
        animT: 0,
        fleeing: false,
        alertT: 0,
      });
    } else if (r < 0.63) {
      const landX = W * (0.24 + Math.random() * 0.52);
      const cruiseY = Math.max(30, H * (0.18 + Math.random() * 0.30));
      active.push({
        kind: 'bird',
        dir,
        x: startX,
        y: cruiseY,
        cruiseY,
        hopY: 0,
        phase: 'flyIn',
        landX,
        willLand: Math.random() < 0.78,
        speed: 102 + Math.random() * 30,
        pecksLeft: 2 + Math.floor(Math.random() * 3),
        wait: 0,
        animT: 0,
        fleeing: false,
        alertT: 0,
      });
    } else if (r < 0.75) {
      const cruiseY = Math.max(34, H * (0.14 + Math.random() * 0.24));
      active.push({
        kind: 'owl',
        dir,
        x: startX,
        y: cruiseY,
        cruiseY,
        hopY: 0,
        phase: 'fly',
        speed: 62 + Math.random() * 20,
        animT: 0,
      });
    } else if (r < 0.84) {
      active.push({
        kind: 'squirrel',
        dir,
        x: startX,
        hopY: 0,
        phase: 'dart',
        speed: 94 + Math.random() * 24,
        dartLeft: 62 + Math.random() * 78,
        wait: 0,
        animT: 0,
        alertT: 0,
      });
    } else if (r < 0.92) {
      active.push({
        kind: 'badger',
        dir,
        x: startX,
        hopY: 0,
        phase: 'walk',
        speed: 28 + Math.random() * 9,
        pauseX: Math.random() < 0.55 ? W * (0.26 + Math.random() * 0.48) : -999,
        pauseDur: 1.7 + Math.random() * 1.5,
        pausedDone: false,
        wait: 0,
        animT: 0,
      });
    } else {
      active.push({
        kind: 'hedgehog',
        dir,
        x: startX,
        hopY: 0,
        phase: 'walk',
        speed: 22 + Math.random() * 8,
        wait: 0,
        animT: 0,
      });
    }
  }

  function seedOpeningCast(W, H, season) {
    active.length = 0;
    if (season === 'off' || W < 160 || H < 140) return;

    // Immediately stage a charming living vignette on drawer open so the scrim feels alive right away!
    const rabbitX = W * 0.34;
    const rabbit = {
      kind: 'rabbit',
      dir: 1,
      x: rabbitX,
      hopY: 0,
      hopVy: 0,
      phase: 'chill',
      wait: 2.6,
      animT: 0,
      willChase: true,
      chillX: rabbitX,
      chillDur: 2.6,
      chilledDone: true,
      alertT: 0,
      foxSpawned: false,
      fleeing: false,
    };
    active.push(rabbit);

    // Subtle sky companion (Snowy Owl in winter/christmas, Honeybee in spring/summer, Owl/Bat in halloween, Songbird in autumn)
    if (season === 'spring' || season === 'summer') {
      active.push({
        kind: 'bee',
        dir: -1,
        x: W * 0.72,
        y: Math.max(54, H * 0.38),
        cruiseY: Math.max(54, H * 0.38),
        hopY: 0,
        phase: 'buzz',
        speed: 44,
        animT: 1.1,
      });
    } else if (season === 'halloween') {
      active.push({
        kind: 'owl',
        dir: 1,
        x: W * 0.24,
        y: Math.max(40, H * 0.20),
        cruiseY: Math.max(40, H * 0.20),
        hopY: 0,
        phase: 'fly',
        speed: 58,
        animT: 0.8,
      });
    } else {
      active.push({
        kind: 'owl',
        dir: -1,
        x: W * 0.76,
        y: Math.max(40, H * 0.19),
        cruiseY: Math.max(40, H * 0.19),
        hopY: 0,
        phase: 'fly',
        speed: 56,
        animT: 0.4,
      });
    }
    nextSpawnIn = 7 + Math.random() * 8;
  }

  function stepAndDraw(ctx, dt, W, H, heightField, cols, colW, season, mouse, envAlpha = 1) {
    if (season === 'off' || W < 80 || H < 80 || envAlpha <= 0.02) return;

    if (active.length === 0) {
      nextSpawnIn -= dt;
      if (nextSpawnIn <= 0) {
        spawnCritter(W, H, season);
        nextSpawnIn = 8 + Math.random() * 11;
      }
    }

    const isWinterLike = season === 'winter' || season === 'christmas';

    ctx.save();
    ctx.globalAlpha = Math.min(1, envAlpha);

    for (let i = active.length - 1; i >= 0; i--) {
      const a = active[i];
      a.animT += dt;
      if (a.alertT > 0) a.alertT = Math.max(0, a.alertT - dt);

      const groundY = pickSurfaceY(a.x, H, heightField, cols, colW, season);

      // Cursor proximity startle for timid critters
      if (mouse?.active && (a.kind === 'rabbit' || a.kind === 'squirrel' || a.kind === 'deer' || (a.kind === 'bird' && (a.phase === 'hop' || a.phase === 'peck')))) {
        const refY = (a.kind === 'bird' && typeof a.y === 'number') ? a.y - 8 : groundY - 16;
        const dMouse = Math.hypot(mouse.x - a.x, mouse.y - refY);
        if (dMouse < 52 && !a.fleeing) {
          a.fleeing = true;
          a.alertT = 0.9;
          a.wait = 0;
          a.dartLeft = 9999;
          a.dir = mouse.x > a.x ? -1 : 1;
          if (a.kind === 'rabbit') a.phase = 'flee';
          else if (a.kind === 'deer') a.phase = 'bound';
          else if (a.kind === 'bird') { a.phase = 'flyOut'; a.y = groundY - 4; }
          else a.phase = 'dart';
          kickPuff(a.x, groundY, -a.dir, season, 4, 1.2);
        }
      }

      if (a.kind === 'rabbit') {
        if (a.phase === 'chill') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.willChase && !a.foxSpawned && a.wait <= 1.25) {
            a.foxSpawned = true;
            spawnChaseFox(a, W);
          }
          if (!a.willChase && a.wait <= 0) {
            a.phase = 'hop';
            a.wait = 0.15;
          }
        } else {
          const fast = a.phase === 'flee' || a.fleeing;
          if (a.hopY > 0 || a.hopVy > 0) {
            a.x += (fast ? 156 : 74) * a.dir * dt;
            a.hopY += a.hopVy * dt;
            a.hopVy -= (fast ? 520 : 380) * dt;
            if (a.hopY <= 0) {
              a.hopY = 0;
              a.hopVy = 0;
              kickPuff(a.x - a.dir * 6, groundY, -a.dir, season, fast ? 3 : 2, fast ? 1.15 : 0.7);
              a.wait = fast ? 0.04 : (0.20 + Math.random() * 0.24);
              if (!fast && !a.chilledDone && ((a.dir > 0 && a.x >= a.chillX) || (a.dir < 0 && a.x <= a.chillX))) {
                a.chilledDone = true;
                a.phase = 'chill';
                a.wait = a.chillDur;
              }
            }
          } else {
            a.wait -= dt;
            if (a.wait <= 0) {
              a.hopVy = fast ? (145 + Math.random() * 25) : (104 + Math.random() * 22);
              a.hopY = 0.5;
              kickPuff(a.x - a.dir * 8, groundY, -a.dir, season, fast ? 4 : 2, fast ? 1.25 : 0.75);
            }
          }
        }
      } else if (a.kind === 'fox') {
        if (a.chasing) {
          const rab = a.targetRabbit;
          const dist = rab ? Math.abs(rab.x - a.x) : 999;
          if (a.phase === 'stalk') {
            a.x += a.dir * 64 * dt;
            a.hopY = Math.abs(Math.sin(a.animT * 9)) * 2.5;
            const onScreen = a.dir > 0 ? a.x > 24 : a.x < W - 24;
            if (rab && rab.phase === 'chill' && (dist < Math.max(120, W * 0.28) || onScreen)) {
              rab.phase = 'flee';
              rab.fleeing = true;
              rab.alertT = 0.95;
              rab.wait = 0;
              rab.hopVy = 155;
              rab.hopY = 1;
              kickPuff(rab.x, groundY, -rab.dir, season, 5, 1.3);
              a.phase = 'chase';
            } else if (!rab || rab.phase !== 'chill') {
              a.phase = 'chase';
            }
          } else {
            a.x += a.dir * 144 * dt;
            const bounce = Math.sin(a.animT * 14);
            a.hopY = Math.max(0, bounce) * 9.5;
            if (bounce < -0.82 && Math.random() < 0.45) {
              kickPuff(a.x - a.dir * 10, groundY, -a.dir, season, 2, 1.1);
            }
          }
        } else if (a.phase === 'sniff') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.wait <= 0) a.phase = 'trot';
        } else {
          a.x += a.dir * a.speed * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 9.5)) * 3.0;
          if (Math.random() < dt * 4.5) kickPuff(a.x - a.dir * 8, groundY, -a.dir, season, 1, 0.55);
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true;
            a.phase = 'sniff';
            a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'badger') {
        if (a.phase === 'sniff') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.wait <= 0) a.phase = 'walk';
        } else {
          a.x += a.dir * a.speed * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 7.2)) * 1.8;
          if (Math.random() < dt * 3.5) kickPuff(a.x - a.dir * 6, groundY, -a.dir, season, 1, 0.45);
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true;
            a.phase = 'sniff';
            a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'squirrel') {
        if (a.phase === 'perk') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.wait <= 0) {
            a.phase = 'dart';
            a.dartLeft = 65 + Math.random() * 90;
            kickPuff(a.x - a.dir * 5, groundY, -a.dir, season, 2, 0.7);
          }
        } else {
          const stepX = (a.fleeing ? 148 : a.speed) * dt;
          a.x += a.dir * stepX;
          a.dartLeft -= stepX;
          a.hopY = Math.abs(Math.sin(a.animT * 18)) * 5.0;
          if (Math.random() < dt * 5.5) kickPuff(a.x - a.dir * 6, groundY, -a.dir, season, 1, 0.65);
          if (!a.fleeing && a.dartLeft <= 0 && a.x > 30 && a.x < W - 30) {
            a.phase = 'perk';
            a.wait = 0.8 + Math.random() * 1.0;
          }
        }
      } else if (a.kind === 'hedgehog') {
        a.x += a.dir * a.speed * dt;
        a.hopY = Math.abs(Math.sin(a.animT * 10)) * 0.9;
      } else if (a.kind === 'deer') {
        if (a.phase === 'graze') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.wait <= 0) a.phase = 'trot';
        } else if (a.phase === 'bound' || a.fleeing) {
          a.x += a.dir * 136 * dt;
          const b = Math.sin(a.animT * 11);
          a.hopY = Math.max(0, b) * 14.0;
          if (b < -0.82 && Math.random() < 0.45) kickPuff(a.x - a.dir * 10, groundY, -a.dir, season, 3, 1.25);
        } else {
          a.x += a.dir * a.speed * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 8.2)) * 3.2;
          if (Math.random() < dt * 3.5) kickPuff(a.x - a.dir * 8, groundY, -a.dir, season, 1, 0.55);
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true;
            a.phase = 'graze';
            a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'bird') {
        if (a.phase === 'flyIn') {
          a.x += a.dir * a.speed * dt;
          if (a.willLand) {
            const distToLand = (a.landX - a.x) * a.dir;
            const targetY = distToLand < 120 ? groundY : a.cruiseY + Math.sin(a.animT * 4.5) * 14;
            a.y += (targetY - a.y) * Math.min(1, dt * 3.8);
            if (distToLand <= 6 && Math.abs(a.y - groundY) < 12) {
              a.y = groundY;
              a.phase = 'peck';
              a.wait = 0.7 + Math.random() * 0.6;
              kickPuff(a.x, groundY, -a.dir, season, 2, 0.55);
            }
          } else {
            a.y = a.cruiseY + Math.sin(a.animT * 4.5) * 16;
          }
        } else if (a.phase === 'peck') {
          a.y = groundY;
          a.hopY = 0;
          a.wait -= dt;
          if (a.wait <= 0) {
            if (a.pecksLeft > 0) {
              a.pecksLeft--;
              a.phase = 'hop';
              a.wait = 0.35 + Math.random() * 0.25;
            } else {
              a.phase = 'flyOut';
              kickPuff(a.x, groundY, -a.dir, season, 3, 0.75);
            }
          }
        } else if (a.phase === 'hop') {
          a.x += a.dir * 38 * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 14)) * 5.5;
          a.y = groundY;
          a.wait -= dt;
          if (a.wait <= 0) {
            a.hopY = 0;
            a.phase = 'peck';
            a.wait = 0.65 + Math.random() * 0.65;
          }
        } else {
          a.x += a.dir * (a.fleeing ? 165 : 125) * dt;
          a.y -= (a.fleeing ? 82 : 52) * dt;
          a.hopY = 0;
        }
      } else if (a.kind === 'owl') {
        a.x += a.dir * a.speed * dt;
        a.y = a.cruiseY + Math.sin(a.animT * 2.4) * 10;
      } else if (a.kind === 'bat') {
        a.x += a.dir * a.speed * dt;
        a.y = a.cruiseY + Math.sin(a.animT * 5.6) * 18;
      } else if (a.kind === 'bee') {
        a.x += a.dir * a.speed * dt;
        a.y = a.cruiseY + Math.sin(a.animT * 3.4) * 16 + Math.cos(a.animT * 1.6) * 8;
        if (mouse?.active) {
          const dx = a.x - mouse.x;
          const dy = a.y - mouse.y;
          const d = Math.hypot(dx, dy);
          if (d < 64 && d > 1) {
            a.y += (dy / d) * 38 * dt;
            a.cruiseY = Math.max(44, Math.min(H - 60, a.cruiseY + (dy / d) * 20 * dt));
          }
        }
      }

      if ((a.dir > 0 && a.x > W + 64) || (a.dir < 0 && a.x < -64) || (typeof a.y === 'number' && a.y < -40)) {
        active.splice(i, 1);
        continue;
      }

      const spec = SPRITES[a.kind];
      let pal = spec.pal;
      let frame;
      if (a.kind === 'rabbit') {
        pal = isWinterLike ? spec.palWinter : spec.palWarm;
        if (a.phase === 'chill') frame = Math.sin(a.animT * 3.4) > 0.2 ? spec.frames.chill2 : spec.frames.chill1;
        else frame = a.hopY > 1.5 ? spec.frames.hop : spec.frames.crouch;
      } else if (a.kind === 'fox') {
        if (a.phase === 'sniff') frame = spec.frames.sniff;
        else if (a.phase === 'chase') frame = Math.sin(a.animT * 14) > 0 ? spec.frames.run1 : spec.frames.run2;
        else frame = Math.sin(a.animT * 9.5) > 0 ? spec.frames.trot1 : spec.frames.trot2;
      } else if (a.kind === 'badger') {
        frame = a.phase === 'sniff' ? spec.frames.sniff : (Math.sin(a.animT * 7.2) > 0 ? spec.frames.walk1 : spec.frames.walk2);
      } else if (a.kind === 'squirrel') {
        frame = a.phase === 'perk' ? spec.frames.perk : (Math.sin(a.animT * 18) > 0 ? spec.frames.run1 : spec.frames.run2);
      } else if (a.kind === 'deer') {
        if (a.phase === 'graze') frame = spec.frames.graze;
        else if (a.phase === 'bound' || a.fleeing) frame = spec.frames.bound;
        else frame = Math.sin(a.animT * 8.2) > 0 ? spec.frames.trot1 : spec.frames.trot2;
      } else if (a.kind === 'bird') {
        pal = isWinterLike ? spec.palWinter : spec.palWarm;
        if (a.phase === 'peck') frame = Math.sin(a.animT * 8) > 0 ? spec.frames.peck : spec.frames.hop;
        else if (a.phase === 'hop') frame = spec.frames.hop;
        else frame = Math.sin(a.animT * 18) > 0 ? spec.frames.flyUp : spec.frames.flyDown;
      } else if (a.kind === 'owl') {
        pal = season === 'halloween' ? spec.palSpooky : (isWinterLike ? spec.palWinter : spec.palWarm);
        const flapCycle = Math.sin(a.animT * 4.2);
        frame = flapCycle > 0.55 ? spec.frames.flapUp : (flapCycle < -0.55 ? spec.frames.flapDown : spec.frames.glide);
      } else if (a.kind === 'bat') {
        frame = Math.sin(a.animT * 16) > 0 ? spec.frames.up : spec.frames.down;
      } else if (a.kind === 'bee') {
        frame = Math.sin(a.animT * 28) > 0 ? spec.frames.up : spec.frames.down;
      } else {
        frame = Math.sin(a.animT * 10) > 0 ? spec.frames.walk1 : spec.frames.walk2;
      }

      const isAirborne = a.kind === 'owl' || a.kind === 'bat' || a.kind === 'bee' || (a.kind === 'bird' && (a.phase === 'flyIn' || a.phase === 'flyOut'));
      const footY = isAirborne ? a.y : (groundY - a.hopY);
      const pxScale = a.kind === 'bee' ? 2.1 : PX;

      if (!isAirborne) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
        const shW = Math.max(6, frame[0].length * pxScale * 0.42 * (1 - Math.min(0.45, a.hopY / 38)));
        ctx.beginPath();
        ctx.ellipse(a.x, groundY + 1, shW, 2.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (a.kind === 'bee') {
        // Subtle warm honey-gold shimmer halo around meandering HiveMind bee
        const rg = ctx.createRadialGradient(a.x, footY - 5, 1, a.x, footY - 5, 18);
        rg.addColorStop(0, 'rgba(245, 185, 66, 0.28)');
        rg.addColorStop(1, 'rgba(245, 185, 66, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(a.x, footY - 5, 18, 0, Math.PI * 2);
        ctx.fill();
      }

      drawPixelSprite(ctx, frame, pal, a.x, footY, a.dir, pxScale);

      if (a.alertT > 0) {
        drawAlertBubble(ctx, a.x + a.dir * 4, footY - frame.length * pxScale - 4, a.alertT * 2);
      }
    }

    ctx.restore();
  }

  // Pre-allocated PixiJS WebGL2 Sprite Pool + Shadow Graphics for 0% CPU 2D overhead!
  let shadowGfx = null;
  const spritePool = [];
  const haloPool = [];
  const alertPool = [];

  function ensurePixiPools(container, textures) {
    if (!shadowGfx || shadowGfx.parent !== container) {
      shadowGfx = new Graphics();
      container.addChild(shadowGfx);
      spritePool.length = 0;
      haloPool.length = 0;
      alertPool.length = 0;
      for (let i = 0; i < 16; i++) {
        const halo = new Sprite(textures.softDot);
        halo.anchor.set(0.5);
        halo.tint = 0xf5b942;
        halo.visible = false;
        container.addChild(halo);
        haloPool.push(halo);

        const sp = new Sprite();
        sp.anchor.set(0.5, 1.0);
        sp.visible = false;
        container.addChild(sp);
        spritePool.push(sp);
      }
    }
  }

  function stepAndRenderPixi(dt, W, H, heightField, cols, colW, season, mouse, envAlpha, container, bakePixelTexture, textures) {
    if (!container || !bakePixelTexture || !textures) return;
    ensurePixiPools(container, textures);
    shadowGfx.clear();

    if (season === 'off' || W < 160 || envAlpha <= 0.02) {
      for (const sp of spritePool) sp.visible = false;
      for (const h of haloPool) h.visible = false;
      return;
    }

    nextSpawnIn -= dt;
    if (nextSpawnIn <= 0) {
      if (active.length < 4) spawnForSeason(season, W, H);
      nextSpawnIn = 4.2 + Math.random() * 6.5;
    }

    const isWinterLike = season === 'winter' || season === 'christmas';
    let spIdx = 0;
    let haloIdx = 0;

    for (let i = active.length - 1; i >= 0; i--) {
      const a = active[i];
      a.animT += dt;
      if (a.alertT > 0) a.alertT = Math.max(0, a.alertT - dt);
      const groundY = pickSurfaceY(a.x, H, heightField, cols, colW, season);

      if (mouse?.active && !a.fleeing && a.kind !== 'owl' && a.kind !== 'bat' && a.kind !== 'bee' && a.kind !== 'hedgehog') {
        const cy = a.kind === 'bird' && (a.phase === 'flyIn' || a.phase === 'flyOut') ? a.y : groundY - 12;
        const d = Math.hypot(mouse.x - a.x, mouse.y - cy);
        if (d < 62 && (Math.hypot(mouse.vx || 0, mouse.vy || 0) > 1.2 || d < 32)) {
          a.fleeing = true;
          a.alertT = 0.72;
          a.dir = mouse.x > a.x ? -1 : 1;
          if (a.kind === 'rabbit') a.phase = 'flee';
          else if (a.kind === 'deer') a.phase = 'bound';
          else if (a.kind === 'bird') { a.phase = 'flyOut'; a.y = groundY - 4; }
          else a.phase = 'dart';
          kickPuff(a.x, groundY, -a.dir, season, 4, 1.2);
        }
      }

      if (a.kind === 'rabbit') {
        if (a.phase === 'chill') {
          a.hopY = 0;
          a.wait -= dt;
          if (a.willChase && !a.foxSpawned && a.wait <= 1.25) { a.foxSpawned = true; spawnChaseFox(a, W); }
          if (!a.willChase && a.wait <= 0) { a.phase = 'hop'; a.wait = 0.15; }
        } else {
          const fast = a.phase === 'flee' || a.fleeing;
          if (a.hopY > 0 || a.hopVy > 0) {
            a.x += (fast ? 156 : 74) * a.dir * dt;
            a.hopY += a.hopVy * dt;
            a.hopVy -= (fast ? 520 : 380) * dt;
            if (a.hopY <= 0) {
              a.hopY = 0; a.hopVy = 0;
              kickPuff(a.x - a.dir * 6, groundY, -a.dir, season, fast ? 3 : 2, fast ? 1.15 : 0.7);
              a.wait = fast ? 0.04 : (0.20 + Math.random() * 0.24);
              if (!fast && !a.chilledDone && ((a.dir > 0 && a.x >= a.chillX) || (a.dir < 0 && a.x <= a.chillX))) {
                a.chilledDone = true; a.phase = 'chill'; a.wait = a.chillDur;
              }
            }
          } else {
            a.wait -= dt;
            if (a.wait <= 0) {
              a.hopVy = fast ? (145 + Math.random() * 25) : (104 + Math.random() * 22);
              a.hopY = 0.5;
              kickPuff(a.x - a.dir * 8, groundY, -a.dir, season, fast ? 4 : 2, fast ? 1.25 : 0.75);
            }
          }
        }
      } else if (a.kind === 'fox') {
        if (a.chasing) {
          const rab = a.targetRabbit;
          const dist = rab ? Math.abs(rab.x - a.x) : 999;
          if (a.phase === 'stalk') {
            a.x += a.dir * 64 * dt;
            a.hopY = Math.abs(Math.sin(a.animT * 9)) * 2.5;
            const onScreen = a.dir > 0 ? a.x > 24 : a.x < W - 24;
            if (rab && rab.phase === 'chill' && (dist < Math.max(120, W * 0.28) || onScreen)) {
              rab.phase = 'flee'; rab.fleeing = true; rab.alertT = 0.95; rab.wait = 0; rab.hopVy = 155; rab.hopY = 1;
              kickPuff(rab.x, groundY, -rab.dir, season, 5, 1.3);
              a.phase = 'chase';
            } else if (!rab || rab.phase !== 'chill') a.phase = 'chase';
          } else {
            a.x += a.dir * 144 * dt;
            const bounce = Math.sin(a.animT * 14);
            a.hopY = Math.max(0, bounce) * 9.5;
          }
        } else if (a.phase === 'sniff') {
          a.hopY = 0; a.wait -= dt; if (a.wait <= 0) a.phase = 'trot';
        } else {
          a.x += a.dir * a.speed * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 9.5)) * 3.0;
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true; a.phase = 'sniff'; a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'badger') {
        if (a.phase === 'sniff') { a.hopY = 0; a.wait -= dt; if (a.wait <= 0) a.phase = 'walk'; }
        else {
          a.x += a.dir * a.speed * dt;
          a.hopY = Math.abs(Math.sin(a.animT * 7.2)) * 1.8;
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true; a.phase = 'sniff'; a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'squirrel') {
        if (a.phase === 'perk') { a.hopY = 0; a.wait -= dt; if (a.wait <= 0) { a.phase = 'dart'; a.dartLeft = 65 + Math.random() * 90; } }
        else {
          const stepX = (a.fleeing ? 148 : a.speed) * dt;
          a.x += a.dir * stepX; a.dartLeft -= stepX;
          a.hopY = Math.abs(Math.sin(a.animT * 18)) * 5.0;
          if (!a.fleeing && a.dartLeft <= 0 && a.x > 30 && a.x < W - 30) { a.phase = 'perk'; a.wait = 0.8 + Math.random() * 1.0; }
        }
      } else if (a.kind === 'hedgehog') {
        a.x += a.dir * a.speed * dt;
        a.hopY = Math.abs(Math.sin(a.animT * 10)) * 0.9;
      } else if (a.kind === 'deer') {
        if (a.phase === 'graze') { a.hopY = 0; a.wait -= dt; if (a.wait <= 0) a.phase = 'trot'; }
        else if (a.phase === 'bound' || a.fleeing) { a.x += a.dir * 136 * dt; a.hopY = Math.max(0, Math.sin(a.animT * 11)) * 14.0; }
        else {
          a.x += a.dir * a.speed * dt; a.hopY = Math.abs(Math.sin(a.animT * 8.2)) * 3.2;
          if (!a.pausedDone && a.pauseX > 0 && ((a.dir > 0 && a.x >= a.pauseX) || (a.dir < 0 && a.x <= a.pauseX))) {
            a.pausedDone = true; a.phase = 'graze'; a.wait = a.pauseDur;
          }
        }
      } else if (a.kind === 'bird') {
        if (a.phase === 'flyIn') {
          a.x += a.dir * a.speed * dt;
          if (a.willLand) {
            const distToLand = (a.landX - a.x) * a.dir;
            const targetY = distToLand < 120 ? groundY : a.cruiseY + Math.sin(a.animT * 4.5) * 14;
            a.y += (targetY - a.y) * Math.min(1, dt * 3.8);
            if (distToLand <= 6 && Math.abs(a.y - groundY) < 12) { a.y = groundY; a.phase = 'peck'; a.wait = 0.7 + Math.random() * 0.6; }
          } else a.y = a.cruiseY + Math.sin(a.animT * 4.5) * 16;
        } else if (a.phase === 'peck') {
          a.y = groundY; a.hopY = 0; a.wait -= dt;
          if (a.wait <= 0) {
            if (a.pecksLeft > 0) { a.pecksLeft--; a.phase = 'hop'; a.wait = 0.35 + Math.random() * 0.25; }
            else a.phase = 'flyOut';
          }
        } else if (a.phase === 'hop') {
          a.x += a.dir * 38 * dt; a.hopY = Math.abs(Math.sin(a.animT * 14)) * 5.5; a.y = groundY; a.wait -= dt;
          if (a.wait <= 0) { a.hopY = 0; a.phase = 'peck'; a.wait = 0.65 + Math.random() * 0.65; }
        } else {
          a.x += a.dir * (a.fleeing ? 165 : 125) * dt; a.y -= (a.fleeing ? 82 : 52) * dt; a.hopY = 0;
        }
      } else if (a.kind === 'owl') {
        a.x += a.dir * a.speed * dt; a.y = a.cruiseY + Math.sin(a.animT * 2.4) * 10;
      } else if (a.kind === 'bat') {
        a.x += a.dir * a.speed * dt; a.y = a.cruiseY + Math.sin(a.animT * 5.6) * 18;
      } else if (a.kind === 'bee') {
        a.x += a.dir * a.speed * dt;
        a.y = a.cruiseY + Math.sin(a.animT * 3.4) * 16 + Math.cos(a.animT * 1.6) * 8;
        if (mouse?.active) {
          const dx = a.x - mouse.x; const dy = a.y - mouse.y; const d = Math.hypot(dx, dy);
          if (d < 64 && d > 1) { a.y += (dy / d) * 38 * dt; a.cruiseY = Math.max(44, Math.min(H - 60, a.cruiseY + (dy / d) * 20 * dt)); }
        }
      }

      if ((a.dir > 0 && a.x > W + 64) || (a.dir < 0 && a.x < -64) || (typeof a.y === 'number' && a.y < -40)) {
        active.splice(i, 1);
        continue;
      }

      const spec = SPRITES[a.kind];
      let palKey = 'base';
      let pal = spec.pal;
      let fKey = 'walk1';
      if (a.kind === 'rabbit') {
        palKey = isWinterLike ? 'w' : 'm';
        pal = isWinterLike ? spec.palWinter : spec.palWarm;
        fKey = a.phase === 'chill' ? (Math.sin(a.animT * 3.4) > 0.2 ? 'chill2' : 'chill1') : (a.hopY > 1.5 ? 'hop' : 'crouch');
      } else if (a.kind === 'fox') {
        fKey = a.phase === 'sniff' ? 'sniff' : (a.phase === 'chase' ? (Math.sin(a.animT * 14) > 0 ? 'run1' : 'run2') : (Math.sin(a.animT * 9.5) > 0 ? 'trot1' : 'trot2'));
      } else if (a.kind === 'badger') {
        fKey = a.phase === 'sniff' ? 'sniff' : (Math.sin(a.animT * 7.2) > 0 ? 'walk1' : 'walk2');
      } else if (a.kind === 'squirrel') {
        fKey = a.phase === 'perk' ? 'perk' : (Math.sin(a.animT * 18) > 0 ? 'run1' : 'run2');
      } else if (a.kind === 'deer') {
        fKey = a.phase === 'graze' ? 'graze' : ((a.phase === 'bound' || a.fleeing) ? 'bound' : (Math.sin(a.animT * 8.2) > 0 ? 'trot1' : 'trot2'));
      } else if (a.kind === 'bird') {
        palKey = isWinterLike ? 'w' : 'm';
        pal = isWinterLike ? spec.palWinter : spec.palWarm;
        fKey = a.phase === 'peck' ? (Math.sin(a.animT * 8) > 0 ? 'peck' : 'hop') : (a.phase === 'hop' ? 'hop' : (Math.sin(a.animT * 18) > 0 ? 'flyUp' : 'flyDown'));
      } else if (a.kind === 'owl') {
        palKey = season === 'halloween' ? 'sp' : (isWinterLike ? 'w' : 'm');
        pal = season === 'halloween' ? spec.palSpooky : (isWinterLike ? spec.palWinter : spec.palWarm);
        const fc = Math.sin(a.animT * 4.2);
        fKey = fc > 0.55 ? 'flapUp' : (fc < -0.55 ? 'flapDown' : 'glide');
      } else if (a.kind === 'bat') {
        fKey = Math.sin(a.animT * 16) > 0 ? 'up' : 'down';
      } else if (a.kind === 'bee') {
        fKey = Math.sin(a.animT * 28) > 0 ? 'up' : 'down';
      } else {
        fKey = Math.sin(a.animT * 10) > 0 ? 'walk1' : 'walk2';
      }

      const frame = spec.frames[fKey];
      if (!frame || spIdx >= spritePool.length) continue;

      const isAirborne = a.kind === 'owl' || a.kind === 'bat' || a.kind === 'bee' || (a.kind === 'bird' && (a.phase === 'flyIn' || a.phase === 'flyOut'));
      const footY = isAirborne ? a.y : (groundY - a.hopY);
      const pxScale = a.kind === 'bee' ? 2.1 : PX;

      if (!isAirborne) {
        const shW = Math.max(6, frame[0].length * pxScale * 0.42 * (1 - Math.min(0.45, a.hopY / 38)));
        shadowGfx.ellipse(a.x, groundY + 1, shW, 2.3).fill({ color: 0x0f172a, alpha: 0.28 * envAlpha });
      } else if (a.kind === 'bee' && haloIdx < haloPool.length) {
        const h = haloPool[haloIdx++];
        h.position.set(a.x, footY - 5);
        h.scale.set(1.05);
        h.alpha = 0.26 * envAlpha;
        h.visible = true;
      }

      const tex = bakePixelTexture(`critter:${a.kind}:${palKey}:${fKey}`, frame, pal, pxScale);
      const sp = spritePool[spIdx++];
      if (sp.texture !== tex) sp.texture = tex;
      sp.position.set(Math.round(a.x), Math.round(footY));
      sp.scale.set(a.dir < 0 ? -1 : 1, 1);
      sp.alpha = envAlpha;
      sp.visible = true;
    }

    for (let i = spIdx; i < spritePool.length; i++) spritePool[i].visible = false;
    for (let i = haloIdx; i < haloPool.length; i++) haloPool[i].visible = false;
  }

  function reset() {
    active.length = 0;
    nextSpawnIn = 1.6;
    if (shadowGfx) shadowGfx.clear();
    for (const sp of spritePool) sp.visible = false;
    for (const h of haloPool) h.visible = false;
  }

  return { stepAndDraw, stepAndRenderPixi, seedOpeningCast, reset };
}
