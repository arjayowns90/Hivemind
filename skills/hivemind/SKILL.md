---
name: hivemind
description: >-
  Control and monitor the HiveMind permanent Antigravity plugin: live Claude/Codex AI Usage
  bars, BURN/NORMAL/SAVE provider routing (`usage_budget.mjs`), Live Hive Bee Board
  (`hive_cli.mjs`), Claude stream-json rate-limit tapping (`claude_stream_tap.mjs`), and
  FULL TILT / WIND DOWN / END NOW protocols.
---

# HiveMind Control Plugin

All HiveMind runtime files live in `~/.gemini/config/plugins/hivemind/`.

## State Files
- `~/.gemini/config/usage_state.json` — 5 provider rows (`codex`, `claude`, `fable`, `gemini`, `gclaude`), `BURN`/`NORMAL`/`SAVE` priorities, free-reset toggles, and weekly anchor.
- `~/.gemini/config/claude_rate_limits.json` — live Claude Code Weekly & 5h limits captured from `--verbose --output-format stream-json` `rate_limit_event` lines by `claude_stream_tap.mjs`.
- `~/.gemini/config/cli_swarm_state.json` — atomic Live Hive Bee Board state (`protocol`, header, pinned Queen Bee telemetry, working/failed/queued/finished bees, PIDs, and log paths).

## CLI Reference

```bash
# 1. Check live protocol before EVERY worker / build / step / wakeup
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" protocol

# 2. Route best non-SAVE provider under 98% for worker | head | review
node "~/.gemini/config/plugins/hivemind/usage_budget.mjs" route worker
node "~/.gemini/config/plugins/hivemind/usage_budget.mjs" route review

# 3. Update mission header, Sol-Loop (5x -> Astra) escalation, Carbon 2nd-opinion & Neon >=9/10 sign-off
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" set-header --title "Round 85" --subtitle "Sol 5x->Astra + Carbon + Neon >=9/10 Gate" --badge "Active"
node "~/.gemini/config/plugins/hivemind/run_bee.mjs" --provider codex --model gpt-6.2-sol --max-sol-tries 5 --target-score 9 --id bee-1 --title "Feature Slice" --prompt-file prompt.txt --log bee-1.jsonl
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" carbon-review --id bee-1 --score 9 --summary "Carbon 4 (High) independent 2nd-opinion pass"
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" neon-review --id bee-1 --score 9.5 --verdict approve --summary "Neon 4 (XHigh) independent diff + visual sign-off"
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" sol-loop --round 2 --max 5 --status awaiting_neon --sol-score 9 --carbon-score 9 --summary "Awaiting Neon >=9/10 gate"
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" clear-fails
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" status
node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" json

# 4. Tap Claude Code stream-json output so live Claude 5h/weekly bars stay updated
claude -p --verbose --output-format stream-json "..." | node "~/.gemini/config/plugins/hivemind/claude_stream_tap.mjs" --tee "C:/path/to/worker.jsonl"
```

## MCP Tools (`hivemind_hivemind`)
- **`usage_panel`**: Opens/updates the **HiveMind** side-pane & global MCP App dashboard.
- **`usage_status`**: Returns live Codex/Claude bars, linear pace (`0.5952 %/h`), priorities, routing recommendations, and active Hive protocol.
- **`usage_reset_used`**: Marks/unmarks a provider's free-reset toggle when explicitly requested by the user.
- App-only tools (`visibility: ["app"]`): `usage_swarm_snapshot` (polled every 3s), `app_set_priority`, `app_toggle_reset`, `app_set_swarm_protocol`, `app_clear_fails`, `app_read_bee_log`.
