---
name: hivemind
description: Check live multi-provider AI usage budgets, BURN/NORMAL/SAVE priority switches, active project hive.md/planned.md waves, and Swarm routing before dispatching workers or opening the Hivemind panel.
---

# Hivemind

Hivemind manages live AI usage quotas, pace-line routing, Queen Bee reviews, project plans (`hive.md` / `planned.md`), and protocol switches (`FULL TILT` / `NORMAL` / `WIND DOWN` / `END NOW`).

Config directory: `~/.gemini/config/hivemind/` (overrideable with `HIVEMIND_CONFIG_DIR`). On first run, Hivemind reads legacy state from `~/.gemini/config/ai-usage-budget/` without modifying legacy files.

## Providers

| ID | Provider | Runner | Live Source |
| --- | --- | --- | --- |
| `gclaude` | Google Claude | Antigravity built-in subagent | Hidden headless Antigravity reader (`hivemind_browser_usage.json`) |
| `codex` | ChatGPT Pro | `codex` CLI (GPT-6.2 Astra / Sol) | `~/.codex/sessions/**/rollout-*.jsonl` + `codex_rate_limits.json` |
| `claude` | Claude Weekly | `claude` CLI (Opus / Sonnet) | `claude_rate_limits.json` via CLI stream-tap / statusline |
| `fable` | Claude Fable | `claude` CLI (Fable 5.2) | `fable_rate_limits.json` + shared 5h window |
| `gemini` | Google Gemini | Antigravity Swarm (`gemini-4-neon`) | Hidden headless Antigravity reader (`hivemind_browser_usage.json`) |

## MCP Tools

- `hivemind_panel` — Open the Hivemind UI panel (`aux_pane` and `global` entrypoints). Always call this when the user asks to open Hivemind.
- `hivemind_status` — Read live quotas, pace, routing order, detected platform binaries, active project (`trustedCommands`), High Council / Quick Decision seats, pipeline settings, and pending worker `iterationNote`s.
- `hivemind_reset_used` — Mark a free weekly reset used (`claude` or `codex`) so stale pre-reset readings are ignored.

## Routing & Caps

- Pace baseline: `0.5952%/h` (`14.29%/day` across a 168-hour week).
- Tiers (`server/core.mjs`): `0` = `BURN` + under-pace `NORMAL` → `1` = over-pace `NORMAL` → `2` = `SAVE` (locked off for autonomous work) → `3` = exhausted.
- Dynamic caps from `roles_config.json`:
  - `swarmRoles.claudeQueenReservePct` (default `85%`): reserves top 15% of Claude's 5h window for Queen Bee.
  - `swarmRoles.hardQuotaCapPct` (default `98%`): hard weekly & 5h cap.

## CLI Helpers

Run from `~/.gemini/config/plugins/hivemind/server/`:
- `node hive_cli.mjs protocol` — Print active protocol (`full_tilt` | `normal` | `wind_down` | `end_now`).
- `node hive_cli.mjs upsert --id <id> --name "<name>" --provider claude --model "Opus 5.5" --status working --log <path>` — Update a worker on the live board.
- `node hive_cli.mjs attempt --id <id> --stage fastBuilder|autoEscalation|secondOpinion|queenSignOff --stage-status passed --verdict-status approved --verdict-score 9.2 --verdict-summary "..."` — Record real pipeline stages, Queen verdicts, and 2nd-opinion audits in the Inspector trail.
- `node hive_cli.mjs headless-sync` — Trigger a hidden background sync of Google quotas.
- `node usage_budget.mjs pick worker` — Pick the highest-priority eligible installed provider for a worker.
- `node usage_budget.mjs route head` — Print the ordered routing list for a role (`head`, `worker`, `code`, `review`, `verify`).

## Project Files & Command Trust

- Per-project metadata lives in `<projectPath>/hive.md`.
- Existing `planned.md` files are auto-detected and read-only from Hivemind's perspective (never overwritten).
- Custom build/test commands in a newly opened repo's `hive.md` remain untrusted (`trustedCommands: false`) until explicitly approved by the user.
