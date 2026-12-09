# Hivemind

**Hivemind** is a multi-model AI swarm orchestrator and live usage budget control suite built as an Antigravity plugin. It coordinates Claude, Codex, Google Claude, Gemini, and Queen Bee review pipelines from one customizable control panel — with hard lifecycle pause/stop gates, pace-line routing, and per-project `hive.md` workspaces.

## Features

- **Live Multi-Provider Usage Budgets:** Real-time Weekly and 5-Hour usage bars for ChatGPT Pro (`codex`), Claude Opus/Sonnet (`claude`), Claude Fable (`fable`), Google Claude (`gclaude`), and Google Gemini (`gemini`) — zero fake percentages.
- **Pace-Line Routing & Priority Switches:** Drag-and-drop provider ordering with per-provider `BURN` / `NORMAL` / `SAVE` controls, automatic Queen Bee 5h quota reserve (configurable, default `85%`), and hard quota caps (`98%`).
- **Four Swarm Protocols with Hard Lifecycle Gate:**
  - `FULL TILT` — Parallel fan-out across independent plan tasks.
  - `NORMAL` — Steady sequential execution respecting the weekly pace line.
  - `WIND DOWN` (`PAUSE WORK`) — Finish active workers cleanly and block new launches.
  - `END NOW` — Immediate stop enforced mechanically via Antigravity `PreInvocation` / `PostInvocation` / `PreToolUse` hooks.
- **Queen Bee & Council Roles:** Configurable High Council seats, Quick Decision seats, Queen Bee read-only sign-off, Codex Lightning Mode, and self-loop quality gates.
- **Per-Project Workspaces (`hive.md` + `planned.md`):** Switch between project folders with a native OS folder picker, auto-create a clean starter `hive.md`, track wave checkboxes from existing `planned.md` files (read-only — never overwritten), and require one-time user trust approval before running custom commands from a repository's `hive.md`.
- **16 Independent UI Controls:** Customize theme, accent color, card style, corner radius, density, typography, labels, seasonal flair, animated bees, layout width, navigation style, project switcher placement, usage bar layout, wave header style, worker board view, and inspector mode — persisted in `ui_prefs.json`.

## Cross-Platform Support

Hivemind runs natively on **Windows**, **macOS**, and **Linux** (**Node.js 22+** — required for built-in WebSocket CDP sync):
- Automatic CLI and Chromium/Chrome/Edge discovery across `win32`, `darwin`, and `linux`.
- Native OS folder picker (`PowerShell` on Windows, `osascript` on macOS, `zenity`/`kdialog` on Linux, with graceful manual path fallback).
- Cross-platform process management and atomic JSON config writes.

## Installation (Antigravity Plugin)

1. Clone or copy this repository into your Antigravity plugins directory:
   - **Windows:** `%USERPROFILE%\.gemini\config\plugins\hivemind`
   - **macOS / Linux:** `~/.gemini/config/plugins/hivemind`
2. Install server dependencies and build the UI panel bundle:
   ```bash
   cd server
   npm install
   npm run build
   npm test
   ```
3. Restart or reload Antigravity plugins, then say **"Open Hivemind"** (or click the **Hivemind** panel entrypoint).

> **Smooth Migration:** Global Hivemind state lives in `~/.gemini/config/hivemind/`. If migrating from a legacy `ai-usage-budget` install, Hivemind automatically reads initial state as a read-only fallback without modifying legacy files.

## Optional: Live Claude Code Rate-Limit Hook

By default, Claude usage bars populate whenever you click **Ping CLIs** or run a Hivemind Claude worker (`server/run_claude_worker.mjs`). To keep Claude bars updated automatically during interactive Claude Code CLI sessions as well, point Claude Code's `statusLine` setting (`~/.claude/settings.json`) to Hivemind's lightweight statusline hook:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.gemini/config/plugins/hivemind/hooks/claude_statusline.mjs"
  }
}
```

For custom headless `claude -p --verbose --output-format stream-json` pipelines, you can also pipe stdout through `node ~/.gemini/config/plugins/hivemind/hooks/claude_stream_tap.mjs --live-log <path>` to capture live `rate_limit_event` windows and 1-line progress logs.

## How `hive.md` Works

When you open a project folder in Hivemind, it looks for `<project>/hive.md` and creates a clean starter file if missing. The starter file leaves `Test:` and `Build:` blank so you can fill in your own commands (shown below with optional example values):

```markdown
# Hivemind Project — MyProject

- **Project Name:** MyProject
- **Plan File:** planned.md

## Benchmarks
- Keep builds green with zero regressions
- Verify changed code paths with automated tests

## Custom Commands
<!-- Starter leaves Test:/Build: empty; populate with your project commands when ready. -->
- Test:
- Build:
<!-- Example once filled in:
- Test: npm test
- Build: npm run build
-->

## Model Overrides
- Default Worker Effort: inherit
- Codex Lightning: inherit

## Queen Notes
- Architecture decisions and review checklists live here.
```

- If `planned.md` already exists in the folder, `Plan File` defaults to `planned.md` automatically. Hivemind reads wave progress from `planned.md` without ever overwriting it.
- Custom commands in `hive.md` start **untrusted** for newly opened folders until you approve them in Hivemind, and trust is tied to a SHA-256 hash of `## Custom Commands` so any edit automatically requires re-approval.

## Screenshots

### Default View (Dark Sidecar & Narrow Auto-Collapse)
![Default Overview](docs/screenshots/01_default_wide.png)

### Wide Light Studio + Slide-Over Worker & Review Inspector
![Studio Inspector View](docs/screenshots/03_studio_light_inspector.png)

### Settings — UI & Look (Independent Controls, Zero Presets)
![Settings UI](docs/screenshots/04_settings_ui.png)

### Settings — Roles, High Council & Routing Guardrails
![Settings Roles and High Council](docs/screenshots/05_settings_roles_council.png)

### Dedicated Models & Quota Routing Page
![Models and Quota](docs/screenshots/06_models_quota_page.png)

## License

MIT License — Copyright (c) 2026 [arjayowns90](https://github.com/arjayowns90/Hivemind). See [LICENSE](LICENSE).
