<p align="center">
  <img src="assets/logo.svg" alt="HiveMind Logo" width="84" height="84" />
</p>

<h1 align="center">HiveMind</h1>

<p align="center">
  <strong>Multi-model AI swarm orchestrator, live usage-budget router, and customizable control panel built as an Antigravity plugin.</strong>
</p>

<p align="center">
  <em>Coordinate Claude, Codex, Google Claude, Gemini, local OpenAI-compatible servers (Ollama, LM Studio, llama.cpp, vLLM), and a read-only lead reviewer (Queen Bee) from one live panel — with mechanical pause/stop hooks, pace-line routing, and per-project <code>hive.md</code> workspaces.</em>
</p>

---

## Workflow, dispatch and local state

**Quick Dispatch** opens beside the Overview, Board, Members and Graph tabs. Use the button or `Ctrl/Cmd+Shift+K`. Escape collapses the composer and keeps the draft. `Ctrl/Cmd+K` still focuses worker search. Queue and Queue (Send) both save a task for the coordinator.

**System Metrics** sits above Models & quota in the Gen 2 sidebar. The sidebar-free and narrow layouts use a compact strip. Status and snapshot requests share a 4.5-second cache. CPU uses the change in OS counters. RAM and VRAM show used and total memory. When available, `nvidia-smi` supplies GPU utilization and memory for each device, and the panel shows the device with the highest VRAM percentage. Amber starts at 78% and red at 90%. Missing samples show N/A. A quota reset inferred from the clock carries an estimate label.

**Workflow settings** use provider IDs in `stages.builder`, `stages.escalator`, `stages.reviewCouncil` (a list) and `stages.approver`. Add a model in Models & quota or with `app_add_provider`, then pass its returned ID to `app_update_workflow_settings`. For a tracked CLI run, use `node run_bee.mjs --provider <id> --prompt "<task>"`. Codex and Claude are the supported execution adapters. Other protocols require coordinator dispatch. The original role settings, score fields, CLI aliases and `app_neon_review` remain available.

**Local storage** uses Node's built-in SQLite driver when available. Each config directory has a `hivemind_state.sqlite` database in WAL mode. The seven stores cover usage, the worker board, protocol, roles, projects, dispatches and attempt trails. Each imports existing JSON on first use. Writes maintain atomic JSON mirrors for older clients. When editing a mirror, preserve its `_hiveRevision` and reload after saving. Older revisions cannot overwrite newer commits. Legacy fallback directories remain read-only.

If the SQLite module is absent, or `HIVEMIND_STATE_BACKEND=json` is set, HiveMind uses the file-lock backend. Stop writers before switching backends or copying a config directory. Back up the database, any WAL sidecars and JSON files together. A damaged database or malformed primary JSON is quarantined with a `.corrupt.<timestamp>` suffix. Preserve these files when investigating a recovery.

## Highlights

- **Two Workspace Profiles (`Gen 2` Default + `Gen 1` Classic) — Every Control Independently Customizable:**
  - **`Gen 2 · Command Center` (Default):** 3-pane workspace with left Projects sidebar, `Overview | Board | Members | Graph` sub-tabs, Task Stream Table, right-hand Model Routing & Quota rail, 6 color themes, Dot-Wave transitions, 3D `@pixi/3d` Queen Bee Holo-Card, and 8-Mode WebGL2 Inspector Scrim Diorama & Arcade.
  - **`Gen 1 · Classic Compact`:** Stacked `LIVE WEEKLY (Day 1–7)` and `LIVE 5-HOUR LIMIT (1h–5h)` multi-bar pace charts, draggable left-to-right priority cards, `/hive /g /o /a /f /n /q /low /med /high /extra` shortcut strip, classic 4-mode protocol bar, and zero-loss narrow sidebar collapse — **while retaining 100% of Gen 2's features** (Honeycomb Graph, 3D Queen Bee Holo-Card, Board/Members, Local Models, 6 color themes, and WebGL2 Scrim Arcade).
  - **Granular Toggles:** Every layout element and visual/3D/arcade effect can be toggled independently in **Settings**.
- **4 Mechanical Lifecycle Protocols (`FULL TILT` · `NORMAL` · `WIND DOWN` · `END NOW`):**
  - `NORMAL` allows one non-Queen worker per project. For workers without a live PID, a heartbeat or log update renews the lease. The default lease is 120 seconds. Set `HIVEMIND_HEARTBEAT_TIMEOUT_MS` to change it. Workers become `stale` halfway through the lease and `lost` at expiry, freeing their slot.
  - `END NOW` publishes cancellation in `protocol.json` for the hooks and runners, then sweeps every project. A tracked process stays `cancelling` or `kill_failed` while its PID is live. Use Retry after resuming to requeue a stopped worker.
  - `--force-manual` only overrides SAVE for the requested task. `--read-only` selects the Codex read-only sandbox or Claude plan mode with read tools.
  - Final approval uses the worker project's `targetQualityScore`. To explicitly accept a lower score, pass `--force-override` to `hive_cli.mjs attempt` or `approval-review`, or set `forceOverride: true` in `app_record_approval`. The decision retains the override.
  - HiveMind preserves malformed JSON state beside the original path as `<file>.corrupt.<timestamp>` and reports the recovery path on stderr.
- **Live Quota Tracking & Pace-Line Routing:**
  - Reads live weekly & 5-hour limits across Codex rollouts, Claude stream-json taps, and optional isolated headless Google sync (`Google Login`), with `BURN` / `NORMAL` / `SAVE` locks, configurable Claude 5h Queen Reserve (default `85%`), and hard auto-skip caps (default `98%`).
- **4-Step Autonomous Pipeline + Read-Only Multi-AI Councils:**
  - Configure **Iterator → Auto-Escalator → 2nd-Opinion Reviewer → Queen Bee Sign-Off** alongside **High Council (3-Round Read-Only Debate)** and **Quick Decision (1-Round Parallel)** seat selectors, plus `/low`, `/med`, `/high`, and `/extra` (`xhigh`) effort overrides.
- **Local Model Scanner & Custom Providers:**
  - 1-click localhost scan for **Ollama (`:11434`)**, **LM Studio (`:1234`)**, **llama.cpp (`:8080`)**, and **vLLM (`:8000`)** with strict localhost-only SSRF protection, plus CLI config discovery.
- **Safe `hive.md` Workspaces & Command Trust Gate:**
  - Auto-tracks workspaces, creates/reads `hive.md` (and respects existing `planned.md` read-only), stores per-project quality benchmarks, and guards `## Custom Commands` with SHA-256 trust revocation whenever commands change.

---

## Screenshots

### Gen 2 — Command Center (Default)

| Overview & Live Task Stream | Expanding PixiJS WebGL2 Honeycomb Graph |
|---|---|
| ![Gen 2 Overview Dark](docs/screenshots/01_gen2_overview_dark.png) | ![Gen 2 Honeycomb Graph](docs/screenshots/02_gen2_honeycomb_graph.png) |

| Worker Inspector & WebGL2 Scrim Diorama / Arcade | Models, Quota & Local Endpoint Scanner |
|---|---|
| ![Gen 2 Inspector and Scrim](docs/screenshots/03_gen2_inspector_arcade.png) | ![Gen 2 Models and Local Scanner](docs/screenshots/04_gen2_models_local.png) |

### Unified Settings (Gen 2 / Gen 1 Profiles, Toggles, Pipeline & High Council)

![Unified Settings](docs/screenshots/05_gen2_settings_unified.png)

### Gen 1 — Classic Compact (Full Feature Parity)

| Stacked 7d/5h Charts, Draggable Cards & 4-Mode Bar | Honeycomb Graph inside Gen 1 | Narrow Sidebar Collapse |
|---|---|---|
| ![Gen 1 Classic Dark](docs/screenshots/06_gen1_classic_dark.png) | ![Gen 1 Honeycomb Graph](docs/screenshots/07_gen1_honeycomb_graph.png) | ![Gen 1 Narrow Sidebar](docs/screenshots/08_gen1_narrow_sidebar.png) |

---

## Quick Start

### Requirements
- **Node.js `>= 22`** (Windows, macOS, or Linux)
- **Google Antigravity** (with plugin support enabled)
- Optional CLIs for external workers: `claude` (Claude Code CLI), `codex` (OpenAI Codex CLI), or a local OpenAI-compatible runner (`Ollama`, `LM Studio`, `llama.cpp`, `vLLM`)

### Install & Build

```bash
git clone https://github.com/arjayowns90/Hivemind.git
cd Hivemind
npm install
npm run build
npm test
```

### Load as an Antigravity Plugin

Copy or symlink the repository into your Antigravity plugins directory (for example `~/.gemini/config/plugins/hivemind/`) and enable **HiveMind** in Antigravity's Plugins Manager.

Antigravity automatically wires:
- **MCP App Server:** `mcp_config.json` -> `node ${PLUGIN_ROOT}/server.mjs --data_dir=${PLUGIN_DATA}`
- **Protocol Safety Hooks:** `hooks.json` -> `node ${PLUGIN_ROOT}/hooks/protocol_gate.mjs`
- **Rules & Skills:** `rules/AGENTS.md`, `skills/hivemind/SKILL.md`, `skills/hive/SKILL.md`

---

## Direct Chat Shortcuts

Manual shortcuts route a single request directly to the named model (and override `SAVE` for that one task only):

| Shortcut | Target |
|---|---|
| `/hive` (alias `/hivemind`) | Unified command: activate HiveMind Swarm in the current chat |
| `/g <prompt>` | Built-in Google Claude worker |
| `/o <prompt>` | Claude CLI Opus worker |
| `/a <prompt>` | Codex CLI Astra worker |
| `/f <prompt>` | Claude CLI Fable worker |
| `/n <prompt>` | Gemini 4 Neon Swarm worker |
| `/q <prompt>` | Read-only Queen Bee planner / reviewer |
| `/low` · `/med` · `/high` · `/extra` | Override effort (`low` / `medium` / `high` / `xhigh`) on any worker shortcut |
| `[context: ...]` | Instruct the coordinator to bundle named files, logs, or recent messages with the prompt |

---

## Architecture

```text
Hivemind/
├── server.mjs               # Unified MCP server (44 public + app-only tools)
├── hive_cli.mjs             # CLI for protocol, board upserts, reviews & Google sync
├── usage_budget.mjs         # Pace-line & SAVE-lock routing engine CLI
├── claude_stream_tap.mjs    # Stream-JSON rate-limit tap for Claude CLI workers
├── run_bee.mjs              # Autonomous multi-try worker & escalation runner
├── run_claude_worker.mjs    # Hardened Claude CLI worker runner (/low../extra)
├── run_codex_worker.mjs     # Hardened Codex CLI worker runner (/low../extra)
├── lib/                     # paths, platform_probe, settings_store, project_store,
│                            # usage_core, swarm_core, headless_reader, cli_probe
├── hooks/                   # protocol_gate.mjs, claude_statusline.mjs, rl_store.mjs
├── app/
│   ├── build.mjs            # Cross-platform esbuild bundler -> app/dist/panel.html
│   └── src/                 # panel.js, panel.css, gen1_view.js, settings_unified.js,
│                            # hive_graph_pixi.js, floating_queen_bee.js,
│                            # scrim_diorama.js, scrim_pixi_gpu.js, scrim_arcade.js, games/
├── rules/AGENTS.md          # Project-agnostic HiveMind orchestration rules
├── skills/                  # hivemind/ and hive/ Antigravity skills
├── smoke_test.mjs           # Isolated end-to-end test, tool-parity & privacy suite
└── docs/screenshots/        # Clean demo screenshots (Gen 2 + Gen 1 + Settings)
```

---

## Credits & License

Built by **`arjayowns90`** and **`Gerbzz`**.

Released under the [MIT License](LICENSE).
