---
name: hivemind
description: Check live multi-provider AI usage budgets, BURN/NORMAL/SAVE priority switches, active project hive.md/planned.md waves, and Swarm routing before dispatching workers or opening the HiveMind panel.
---

# HiveMind

> `/hive` is the unified command; `/hivemind` is an alias that routes to the `hive` skill procedure.

HiveMind manages live AI usage quotas, pace-line routing, customizable Gen 2 and Gen 1 Command Center panels, 4-step pipeline + Queen Bee reviews, project plans (`hive.md` / `planned.md`), local model endpoints, and protocol switches (`FULL TILT` / `NORMAL` / `WIND DOWN` / `END NOW`).

Config directory: `~/.gemini/config/hivemind/` (overrideable with `HIVEMIND_CONFIG_DIR`). On first run, HiveMind reads legacy state from `~/.gemini/config/ai-usage-budget/` and `~/.gemini/config/` without modifying legacy files.

## Built-In Providers

| ID | Provider | Runner | Live Source |
| --- | --- | --- | --- |
| `gemini` | Gemini 4 Neon | Antigravity Swarm | Hidden headless Antigravity reader (`hivemind_browser_usage.json`) or switch-only |
| `gemini_carbon` | Gemini 4 Carbon | Antigravity Swarm | Hidden headless Antigravity reader (`hivemind_browser_usage.json`) or switch-only |
| `codex` | GPT-6.2-Astra | `codex` CLI | `~/.codex/sessions/**/rollout-*.jsonl` + `codex_rate_limits.json` |
| `codex_sol` | GPT-6.2-Sol | `codex` CLI | `~/.codex/sessions/**/rollout-*.jsonl` + `codex_rate_limits.json` |
| `claude` | Claude Opus 5.5 | `claude` CLI | `claude_rate_limits.json` via CLI stream-tap / statusline |
| `gclaude` | Google Claude | Antigravity Built-in | Hidden headless Antigravity reader (`hivemind_browser_usage.json`) or switch-only |
| `fable` | Claude Fable 5.2 | `claude` CLI | `fable_rate_limits.json` + shared 5h window |

Custom cloud and localhost OpenAI-compatible endpoints (`Ollama`, `LM Studio`, `llama.cpp`, `vLLM`) can also be added directly from Settings.

## MCP Tools

- `usage_panel` / `hivemind_panel` — Open the HiveMind UI panel (`aux_pane` and `global` entrypoints). Always call this when the user asks to open HiveMind.
- `usage_status` / `hivemind_status` — Read live quotas, pace, routing order, detected platform binaries, active project (`trustedCommands`), High Council / Quick Decision seats, pipeline settings, and pending worker `iterationNote`s.
- `usage_reset_used` / `hivemind_reset_used` — Toggle the free weekly reset flag for a provider.

## Routing & Caps

- Pace baseline: `0.5952%/h` (`14.29%/day` across a 168-hour week).
- Priority switches: `BURN` (`Priority`) -> `NORMAL` (`Auto`) -> `SAVE` (locked off for autonomous work).
- Dynamic caps from `roles_config.json`:
  - `swarmRoles.claudeQueenReservePct` (default `85%`): reserves top 15% of Claude's 5h window for Queen Bee reviews.
  - `swarmRoles.hardQuotaCapPct` (default `98%`): hard weekly & 5h auto-skip cap.

## CLI Helpers

Run from `~/.gemini/config/plugins/hivemind/`:
- `node hive_cli.mjs protocol` — Print active protocol (`full_send` | `normal` | `wind_down` | `end_now`).
- `node hive_cli.mjs upsert --id <id> --title "<name>" --provider claude --model "Opus 5.5" --status working --log <path>` — Update a worker on the live board.
- `node hive_cli.mjs attempt --id <id> --verdict-status approved --verdict-score 9.2 --verdict-summary "..."` — Record real pipeline verdicts and 2nd-opinion audits in the Inspector trail.
- `node hive_cli.mjs headless-sync` — Trigger a hidden background sync of Google quotas.
- `node usage_budget.mjs pick worker` — Pick the highest-priority eligible provider for a worker.
- `node usage_budget.mjs route head --json` — Print the ordered routing decision for a role (`head`, `queen`, `worker`, `review`, `code`, `verify`).
- `node run_bee.mjs --provider codex --id <id> --title "<title>" --prompt-file <file> --log <log>` — Run a tracked multi-try self-loop worker with automatic escalation.

## Project Files & Command Trust

- Per-project metadata lives in `<projectPath>/hive.md`.
- Existing `planned.md` files are auto-detected and read-only from HiveMind's perspective (never overwritten).
- Custom build/test commands in a newly opened repo's `hive.md` remain untrusted (`trustedCommands: false`) until explicitly approved by the user; any edit to `## Custom Commands` revokes trust automatically via SHA-256 hash verification.
