# HiveMind — Multi-Model Antigravity Swarm & Quota Command Center (v3.7)

**HiveMind** is a permanent Antigravity MCP App plugin that brings live multi-provider AI quota telemetry, strict `SAVE` locks, autonomous wave orchestration (`Full send` / `Wind down` / `End now`), an expanding PixiJS WebGL2 Honeycomb Hive Graph, a `@pixi/3d` PBR Queen Bee Holo-Projector, and a 100% WebGL2 Inspector Scrim Diorama & Arcade directly into your IDE.

---

## Highlights (v3.7)

- **Workspace Command Overview:** Unified sticky header (`Full send`, `Wind down`, `End now`), flush `Overview | Board | Members | Graph` project sub-tabs, `GOAL` + progress & KPI strip, live `Running` worker cards with animated role-tinted SVG bees, and a 2-line scannable `Task Stream Table`.
- **Ultra-Clean Quota Right Rail & Models Manager:** Distraction-free read-only percentage bars, `Manage models →` shortcut, and `Queen Bee queue` on the right rail; authoritative `Priority | Auto | Save` routing controls, CLI auto-discovery, and local runner presets (`Ollama`, `LM Studio`, `llama.cpp`, `vLLM`) inside **Models & quota**.
- **Official `@pixi/3d` PBR Queen Bee Holo-Projector:** Calm 2D Queen Bee icon at rest (`0%` 3D GPU); hover to bloom open a frosted Halo-style holo-card with a logo-matched sculpted `@pixi/3d` PBR Queen Bee swooping smoothly from top-down (`84°`) to 3/4 hero (`16°`) above glowing holo-emitter rings.
- **Expanding Multi-Ring PixiJS WebGL2 Honeycomb Hive Graph:** Unlimited spiral axial Goal hexagons around the central Queen Bee, organic golden pheromone dispatch threads, `0.5x | 1x | 2x | 4x` timeline playback with a scrolling **Worker Progress Timeline** beneath, and click-to-zoom **Nested Inner Worker Honeycombs** (`← All Goals`).
- **100% Native PixiJS WebGL2 Inspector Scrim (Zero CPU 2D Overlay, `84–138 FPS`):** Active *only* while inspecting a worker (`0%` GPU/CPU when closed!), featuring a roomy bottom-left dropdown switcher with 8 distinct modes:
  1. **Seasonal Diorama** *(Default — 6-season accumulating snowpack/leaf-bank/blossom drift, cursor wind wakes, & woodland critters)*
  2. **Critter Hop** *(Jump & duck seasonal endless runner)*
  3. **Space Cadet Pinball** *(Full-area deep-space table, `S-P-A-C-E` rollover lanes, saucer pop-bumpers, drop targets, 8x sub-stepped flippers, 6s Ball-Save)*
  4. **Neon Brick Breaker** *(Edge-to-edge synthwave Arkanoid with `MULTI`, `WIDE`, `LASER`, and `FIRE` power-ups)*
  5. **Flappy Bee** *(Twilight skyline, honeycomb pipe gates, `+3` Nectar Rings, medal cards)*
  6. **Neon Snake** *(60fps interpolated snake with buffered turns & golden apples)*
  7. **Galaga Swarm** *(Swooping formations, shields & twin lasers)*
  8. **Neon Blocks** *(7-bag Guideline Tetris with Ghost piece, Hold, Next-3 & SRS wall-kicks)*
- **6 Curated Color Themes & Architectural Dot-Wave Transitions:** `Honey Amber`, `Cyber Cyan`, `Emerald Matrix`, `Royal Amethyst`, `Sakura Rose`, and `Warm Sandstone` across Light & Dark Mode, plus flush `0px`-gap monochrome/amber 3D dot-wave transitions.

---

## Visual Tour

### Overview & `@pixi/3d` PBR Queen Bee Holo-Projector (Dark Mode)
![HiveMind v3.7 Overview & Queen Bee Holo-Projector](docs/screenshots/01_overview_holo_queen_dark.png)

### Light Mode Architectural Dot-Wave Transition & Ultra-Clean Right Rail
![HiveMind v3.7 Light Mode Transition & Clean Right Rail](docs/screenshots/02_light_dotwave_clean_rail.png)

### Expanding Multi-Ring PixiJS Honeycomb Hive Graph & Nested Worker Drill-Down
![Expanding Multi-Ring Honeycomb Graph](docs/screenshots/03_hive_multiring_graph.png)
![Nested Inner Worker Honeycomb](docs/screenshots/04_hive_zoomed_workers.png)

### PixiJS WebGL2 Inspector Scrim Diorama & 8-Mode Arcade Suite (`84–138 FPS`)
![Seasonal Diorama & Roomy Scrim Dropdown](docs/screenshots/05_scrim_dropdown_diorama.png)
![Space Cadet Pinball](docs/screenshots/06_space_cadet_pinball.png)
![Neon Brick Breaker](docs/screenshots/07_neon_brick_breaker.png)
![Flappy Bee](docs/screenshots/08_flappy_bee.png)

### Settings & Curated Color Themes (`Cyber Cyan`)
![Settings & Cyber Cyan Theme](docs/screenshots/09_settings_cyber_cyan.png)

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
