# Hivemind

**Hivemind** is an Antigravity plugin that lets you run **Claude, Codex (ChatGPT), Google Claude, and Gemini** together from one customizable control panel. It tracks live weekly and 5-hour usage across every account, routes work automatically without blowing past your limits, includes a built-in read-only lead reviewer (**Queen Bee**) and a 3-AI debate mode (**High Council**), gives you instant pause and emergency stop controls, and saves project settings in a simple `hive.md` file.

## Features

- **Live Usage Bars Across All Your Subscriptions:** Real-time 7-day weekly and 5-hour usage bars for ChatGPT Pro (`codex`), Claude (`claude`), Claude Fable (`fable`), Google Claude (`gclaude`), and Google Gemini (`gemini`).
- **Automatic Smart Routing & Priority Switches:** Drag models left-to-right to set your preferred order, and mark each one as **BURN** (use freely up to the cap), **NORMAL** (pace evenly across the week), or **SAVE** (keep reserved from automatic runs). Includes an automatic 5-hour reserve for the lead reviewer (default `85%`) and a hard safety cutoff (`98%`).
- **Four Run Modes with Real Pause & Stop Controls:**
  - **FULL TILT** — Run independent tasks in parallel across your allowed models.
  - **NORMAL** — Work steadily one task at a time, staying under your weekly pace.
  - **WIND DOWN (`PAUSE WORK`)** — Let currently running workers finish cleanly, and block anything new from starting.
  - **END NOW** — Hard emergency stop that halts running workers and blocks new actions through Antigravity hooks.
- **Built-In Review & Multi-AI Debate Modes:**
  - **Lead Reviewer (`Queen Bee`)** — A strictly read-only high-reasoning model that plans waves, checks quotas, and signs off finished work without editing files directly.
  - **3-AI Debate (`High Council`) & Fast 3-AI Check (`Quick Decision`)** — Pick which Claude, Codex, and Gemini models sit in each seat to stress-test plans and catch bugs before shipping.
  - **Configurable Quality Pipeline** — Toggle self-loop retries, automatic escalation to stronger models, 2nd-opinion audits, and priority-tier Codex runs (**Lightning Mode**).
- **Per-Project Workspaces (`hive.md`):** Pick any project folder with your system folder picker to create or load a `hive.md` settings file. If your project already has a `planned.md` task list, Hivemind reads wave progress directly from it. Custom test/build commands inside a newly opened repo's `hive.md` require your one-time approval and automatically re-prompt if those commands change.
- **Customizable UI:** Adjust the look and layout piece by piece — theme, accent color, card style, corner roundness, spacing, typography, labels, seasonal weather effects, animated worker bees, side panel vs. full-page layout, optional left sidebar, project picker placement, usage bar style, wave scorecards, worker table view, and slide-over review inspector. Resizing the side panel narrower automatically stacks controls to fit.

## Cross-Platform Support

Hivemind runs natively on **Windows**, **macOS**, and **Linux** (**Node.js 22+** required):
- Automatically detects installed `claude`, `codex`, and Chrome/Chromium/Edge binaries — uninstalled providers are neatly dimmed until installed.
- Native folder picker on every OS (`PowerShell` on Windows, `osascript` on macOS, `zenity`/`kdialog` on Linux, plus an inline manual path input for headless/SSH/WSL environments).
- Cross-platform process stop handling and atomic JSON config saves.

## Installation (Antigravity Plugin)

1. Clone or copy this repository into your Antigravity plugins folder:
   - **Windows:** `%USERPROFILE%\.gemini\config\plugins\hivemind`
   - **macOS / Linux:** `~/.gemini/config/plugins/hivemind`
2. Install server dependencies, build the UI panel, and run the test suite:
   ```bash
   cd server
   npm install
   npm run build
   npm test
   ```
3. Reload Antigravity plugins, then open **Hivemind** in the side panel beside your chat or as a full-page tab from Antigravity's left sidebar.

## Optional: Live Claude Code Rate-Limit Hook

Claude usage bars update whenever you click **Ping CLIs** or run a Claude worker through Hivemind. To keep Claude bars live during interactive Claude Code terminal sessions as well, point Claude Code's `statusLine` setting (`~/.claude/settings.json`) to Hivemind's lightweight status hook:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.gemini/config/plugins/hivemind/hooks/claude_statusline.mjs"
  }
}
```

For custom headless `claude -p --verbose --output-format stream-json` pipelines, you can also pipe stdout through `node ~/.gemini/config/plugins/hivemind/hooks/claude_stream_tap.mjs --live-log <path>` to capture live rate-limit windows and 1-line progress updates.

## How `hive.md` Works

When you open a project folder in Hivemind, it looks for `<project>/hive.md` and creates a starter file if one doesn't exist yet (`Test:` and `Build:` start blank until you add your own commands):

```markdown
# Hivemind Project — MyProject

- **Project Name:** MyProject
- **Plan File:** planned.md

## Benchmarks
- Keep builds green with zero regressions
- Verify changed code paths with automated tests

## Custom Commands
- Test:
- Build:

## Model Overrides
- Default Worker Effort: inherit
- Codex Lightning: inherit

## Queen Notes
- Architecture decisions and review checklists live here.
```

- If `planned.md` already exists in the folder, `Plan File` points to it automatically and tracks wave progress in read-only mode.
- Custom commands in `hive.md` start **untrusted** until you review and approve them inside Hivemind; trust is tied to a SHA-256 hash of `## Custom Commands`, so any edit requires fresh approval.

## Screenshots

### Default View (Side Panel)
![Default Overview](docs/screenshots/01_default_wide.png)

### Full-Page Light Layout & Review Inspector
![Studio Inspector View](docs/screenshots/03_studio_light_inspector.png)

### Settings — UI & Look
![Settings UI](docs/screenshots/04_settings_ui.png)

### Settings — Roles, High Council & Routing
![Settings Roles and High Council](docs/screenshots/05_settings_roles_council.png)

### Models & Quota
![Models and Quota](docs/screenshots/06_models_quota_page.png)

## License

MIT License — Copyright (c) 2026 [arjayowns90](https://github.com/arjayowns90/Hivemind). See [LICENSE](LICENSE).
