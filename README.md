# HiveMind — Multi-Model Antigravity Swarm & Quota Command Center (v3.8)

**HiveMind** is a permanent Antigravity MCP App plugin that brings live multi-provider AI quota telemetry, strict `SAVE` locks, autonomous wave orchestration (`Full send` / `Wind down` / `End now`), an expanding PixiJS WebGL2 Honeycomb Hive Graph, a `@pixi/3d` PBR Queen Bee Holo-Projector, a frosted-pearl halftone micro-dot silk-wave transition engine, and a 100% WebGL2 Inspector Scrim Diorama & Arcade directly into your IDE.

---

## Highlights (v3.8)

- **Workspace Command Overview:** Unified sticky single-row header (`Full send`, `Wind down`, `End now`), flush `Overview | Board | Members | Graph` project sub-tabs, `GOAL` + progress & KPI strip, live `Running` worker cards with animated role-tinted SVG bees, and a 2-line scannable `Task Stream Table`.
- **Ultra-Clean Quota Right Rail & Models Manager:** Distraction-free read-only percentage bars, `Manage models →` shortcut, and `Queen Bee queue` on the right rail; authoritative `Priority | Auto | Save` routing controls, CLI auto-discovery, and local runner presets (`Ollama`, `LM Studio`, `llama.cpp`, `vLLM`) inside **Models & quota**.
- **Official `@pixi/3d` PBR Queen Bee Holo-Projector:** Calm 2D Queen Bee icon at rest (`0%` 3D GPU); hover to bloom open a Halo-style holo-card with a logo-matched sculpted `@pixi/3d` PBR Queen Bee swooping smoothly from top-down (`84°`) to 3/4 hero (`16°`) above glowing holo-emitter rings.
- **Frosted-Pearl Halftone Micro-Dot Silk-Wave Transitions:** Flush `0px`-gap content-only stage transitions (`720ms` smooth breath, zero void flash) featuring a bandless diagonal S-curve specular ribbon gliding across an ultra-fine `5.5px` circular halftone dot grid in both Light & Dark Mode.
- **Expanding Multi-Ring PixiJS WebGL2 Honeycomb Hive Graph:** Unlimited spiral axial Goal hexagons around the central Queen Bee, organic golden pheromone dispatch threads, `0.5x | 1x | 2x | 4x` timeline playback with a scrolling **Worker Progress Timeline** beneath, and click-to-zoom **Nested Inner Worker Honeycombs** (`← All Goals`).
- **100% Native PixiJS WebGL2 Inspector Scrim (Zero CPU 2D Overlay, Zero `backdrop-filter` Lag, `107–151 FPS`):** Active *only* while inspecting a worker (`0%` GPU/CPU when closed!), with an **adaptive HUD pill** (bottom-left while browsing Seasonal Diorama, gliding smoothly to top-left during gameplay so 100% of the bottom edge stays unobstructed) and 8 distinct modes:
  1. **Seasonal Diorama** *(Default — 6-season accumulating snowpack/leaf-bank/blossom drift, physical mouse snow-plowing & spray physics, & woodland critters)*
  2. **Critter Hop** *(Jump & duck seasonal endless runner with full unobstructed bottom runway)*
  3. **Space Cadet Pinball** *(Full-area translucent deep-space table, `S-P-A-C-E` rollover lanes, saucer pop-bumpers, drop targets, 8x sub-stepped flippers, 6s Ball-Save)*
  4. **Neon Brick Breaker** *(Edge-to-edge synthwave Arkanoid with `MULTI`, `WIDE`, `LASER`, and `FIRE` power-ups)*
  5. **Flappy Bee** *(Pre-baked GPU `TilingSprite` twilight skyline, pooled honeycomb pipes with fair clamped gaps, `+3` Nectar Rings, medal cards)*
  6. **Neon Snake** *(Translucent cosmic glass 60fps interpolated snake with buffered turns & golden apples)*
  7. **Galaga Swarm** *(Swooping formations, shields & twin lasers)*
  8. **Neon Blocks** *(7-bag Guideline Tetris with Ghost piece, Hold, Next-3 & SRS wall-kicks)*
- **6 Curated Color Themes:** `Honey Amber`, `Cyber Cyan`, `Emerald Matrix`, `Royal Amethyst`, `Sakura Rose`, and `Warm Sandstone` across Light & Dark Mode.

---

## Visual Tour

### Overview & `@pixi/3d` PBR Queen Bee Holo-Projector (Dark & Light Mode)
![HiveMind v3.8 Overview Dark Mode](docs/screenshots/overview-dark.png)
![HiveMind v3.8 Queen Bee Holo-Projector](docs/screenshots/queen-holo-dark.png)
![HiveMind v3.8 Overview Light Mode](docs/screenshots/overview-light.png)

### Frosted-Pearl Halftone Micro-Dot Silk-Wave Transitions (Light & Dark Mode)
![Frosted Pearl Silk-Wave Light Mode](docs/screenshots/pearl-wave-light.png)
![Obsidian Pearl Silk-Wave Dark Mode](docs/screenshots/pearl-wave-dark.png)

### Expanding Multi-Ring PixiJS Honeycomb Hive Graph
![Expanding Multi-Ring Honeycomb Graph](docs/screenshots/hive-graph-dark.png)

### PixiJS WebGL2 Inspector Scrim Diorama & 8-Mode Arcade Suite (`107–151 FPS`)
![Seasonal Diorama & Roomy Scrim Dropdown](docs/screenshots/inspector-diorama-dark.png)
![Critter Hop — Adaptive Top-Left HUD & Full Snowpack Runway](docs/screenshots/arcade-critter-hop-dark.png)
![Space Cadet Pinball](docs/screenshots/arcade-pinball-dark.png)
![Neon Brick Breaker](docs/screenshots/arcade-breakout-dark.png)
![Flappy Bee](docs/screenshots/arcade-flappy-dark.png)
![Neon Snake](docs/screenshots/arcade-snake-dark.png)

---

## Quick Install & Development

1. Place this folder at `~/.gemini/config/plugins/hivemind` (or install via Antigravity Plugins).
2. Install dependencies and build the strict-CSP single-file MCP App bundle:
   ```bash
   npm install
   npm run build
   ```
3. Run the automated smoke test suite (26 MCP tools + bundle & CSP checks):
   ```bash
   node smoke_test.mjs
   ```

## License

See [LICENSE](LICENSE).
