// HiveMind v3.7 — Modular 100% Native PixiJS v8 WebGL2 Hive Arcade Suite Orchestrator
// 8 Curated Experiences (6 full-area themed WebGL2 games + Seasonal Diorama + Critter Hop):
//   1. Seasonal Diorama (default)
//   2. Critter Hop (Chrome Dino runner w/ Jump + Duck under owls)
//   3. Space Cadet Pinball (Full-area deep-space starfield & S-P-A-C-E lanes)
//   4. Neon Brick Breaker (Full-width Arkanoid / DX-Ball)
//   5. Flappy Bee (Full-area twilight skyline, ZERO snow, +3 Nectar Rings)
//   6. Neon Snake (60fps interpolated neon snake w/ 2-input turn buffer)
//   7. Galaga Swarm (Swooping pixel alien drones, shields & twin lasers)
//   8. Neon Blocks (Modern Guideline 10x20 Tetris w/ 7-bag, Ghost, Hold & Next-3)

import { createPinballGame } from './games/game_pinball.js';
import { createBreakoutGame } from './games/game_breakout.js';
import { createFlappyGame } from './games/game_flappy.js';
import { createSnakeGame } from './games/game_snake.js';
import { createInvadersGame } from './games/game_invaders.js';
import { createTetrisGame } from './games/game_tetris.js';
import { createFruitNinjaGame } from './games/game_fruit_ninja.js';

export const ARCADE_MODES = [
  { id: 'diorama',  icon: '❄', name: 'Seasonal Diorama',  sub: '6-season snowpack & critters',      hint: 'Space · Critter Hop',                 hasScore: false, hideSnow: false },
  { id: 'wave',     icon: '〰', name: 'Topographic Wave',  sub: 'Pearl silk & contour ribbons',     hint: 'Click to shift the wave · Space Critter Hop', hasScore: false, hideSnow: true },
  { id: 'milkdrop', icon: '✺', name: 'MilkDrop Visualizer', sub: 'Iridescent feedback & synthesized beats', hint: 'Move to shape the plasma', hasScore: false, hideSnow: true },
  { id: 'hop',      icon: '🐇', name: 'Critter Hop',       sub: 'Jump & duck seasonal runner',       hint: 'Space/↑ Jump · ↓ Duck',               hasScore: true,  hideSnow: false },
  { id: 'pinball',  icon: '🚀', name: 'Space Cadet Pinball', sub: 'Deep-space S-P-A-C-E table',      hint: 'A/D or ←/→ Flippers · Space Launch',  hasScore: true,  hideSnow: true  },
  { id: 'breakout', icon: '⚡', name: 'Neon Brick Breaker', sub: 'Full-width Arkanoid & power-ups',  hint: 'Mouse / ←→ Paddle · Space Launch',    hasScore: true,  hideSnow: true  },
  { id: 'flappy',   icon: '🐝', name: 'Flappy Bee',         sub: 'Twilight skyline & +3 Nectar Rings', hint: 'Space / Click Flap',                 hasScore: true,  hideSnow: true  },
  { id: 'fruit',    icon: '🍉', name: 'Fruit Ninja',       sub: 'Swipe-slice fruits, combos & dodge bombs', hint: 'Swipe / Drag Mouse to Slice · Dodge Bombs', hasScore: true, hideSnow: true },
  { id: 'snake',    icon: '🐍', name: 'Neon Snake',         sub: '60fps glow snake & golden apples', hint: 'WASD / Arrows Move',                  hasScore: true,  hideSnow: true  },
  { id: 'invaders', icon: '👾', name: 'Galaga Swarm',       sub: 'Swooping drones & twin lasers',    hint: 'Mouse / ←→ Move · Space Fire',        hasScore: true,  hideSnow: true  },
  { id: 'tetris',   icon: '🧱', name: 'Neon Blocks',        sub: '7-bag, Ghost, Hold & Next-3',      hint: '←→ Move · ↑ Rotate · Space Drop · C Hold', hasScore: true, hideSnow: true },
];

export const isScrimVisualizer = (id) => id === 'wave' || id === 'milkdrop';

export function createScrimArcade({ onHudDirty }) {
  let activeId = 'diorama';
  let mountedLayer = null;
  let games = null;
  let W = 0;
  let H = 0;

  function ensureMounted(arcadeLayer, textures, bakePixelTexture) {
    if (games && mountedLayer === arcadeLayer) return true;
    if (!arcadeLayer || !textures) return false;
    mountedLayer = arcadeLayer;
    games = {
      pinball:  createPinballGame({ parent: arcadeLayer, textures, onHudDirty }),
      breakout: createBreakoutGame({ parent: arcadeLayer, textures, onHudDirty }),
      flappy:   createFlappyGame({ parent: arcadeLayer, textures, onHudDirty }),
      fruit:    createFruitNinjaGame({ parent: arcadeLayer, textures, onHudDirty }),
      snake:    createSnakeGame({ parent: arcadeLayer, textures, onHudDirty }),
      invaders: createInvadersGame({ parent: arcadeLayer, textures, bakePixelTexture, onHudDirty }),
      tetris:   createTetrisGame({ parent: arcadeLayer, textures, onHudDirty }),
    };
    if (games[activeId] && W > 0 && H > 0) {
      games[activeId].enter(W, H);
    }
    return true;
  }

  function setMode(id, w, h) {
    W = w || W;
    H = h || H;
    const prev = games?.[activeId];
    if (prev) prev.leave();
    activeId = id;
    const next = games?.[activeId];
    if (next && W > 0 && H > 0) {
      next.enter(W, H);
    }
    onHudDirty?.();
  }

  function stepAndRender(dt, w, h, arcadeLayer, textures, bakePixelTexture) {
    W = w;
    H = h;
    if (activeId === 'diorama' || isScrimVisualizer(activeId) || activeId === 'hop') {
      if (arcadeLayer) arcadeLayer.visible = false;
      return;
    }
    if (!ensureMounted(arcadeLayer, textures, bakePixelTexture)) return;
    arcadeLayer.visible = true;
    games[activeId]?.stepAndRender(dt, w, h);
  }

  function onKeyDown(ev) {
    return Boolean(games?.[activeId]?.onKeyDown?.(ev));
  }

  function onKeyUp(ev) {
    games?.[activeId]?.onKeyUp?.(ev);
  }

  function onPointerMove(x, y, inside) {
    games?.[activeId]?.onPointerMove?.(x, y, inside);
  }

  function onPointerDown(x, y, inside) {
    if (!inside) return false;
    return Boolean(games?.[activeId]?.onPointerDown?.(x, y, inside));
  }

  function onPointerUp() {
    games?.[activeId]?.onPointerUp?.();
  }

  function getScoreMeta() {
    return games?.[activeId]?.getScoreMeta?.() || { score: 0, hi: 0, gameOver: false };
  }

  function getPinballStats() {
    return games?.pinball?.getStats?.() || null;
  }

  function getFlappyStats() {
    return games?.flappy?.getStats?.() || null;
  }

  function getFruitStats() {
    return games?.fruit?.getStats?.() || null;
  }

  function spawnBreakoutDemoOrbs() {
    games?.breakout?.spawnDemoOrbs?.();
  }

  return {
    mount: ensureMounted,
    setMode,
    getMode: () => activeId,
    stepAndRender,
    onKeyDown,
    onKeyUp,
    onPointerMove,
    onPointerDown,
    onPointerUp,
    getScoreMeta,
    getPinballStats,
    getFlappyStats,
    getFruitStats,
    spawnBreakoutDemoOrbs,
    isInteractiveMode: () => activeId !== 'diorama' && !isScrimVisualizer(activeId),
    isDedicatedGame: () => activeId !== 'diorama' && !isScrimVisualizer(activeId) && activeId !== 'hop',
  };
}
