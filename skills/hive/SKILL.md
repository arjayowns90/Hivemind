---
name: hive
description: Activate HiveMind in the current chat so built-in multi-model Swarm workers (Gemini Neon/Carbon/Hydrogen and Google Claude) are unlocked alongside external Claude and Codex CLI workers. Trigger whenever the user types /hive (the unified command; /hivemind is an alias), clicks Enable Hive, or clicks START WORK in HiveMind.
---

# Activate HiveMind (`/hive`)

This skill explicitly instructs the coordinator to activate the built-in `swarm` tool for the current conversation so HiveMind can route across all provider pools (`gemini`, `gemini_carbon`, `gclaude`, `claude`, `codex`, `codex_sol`, `fable`) seamlessly.

## Procedure

1. Check live HiveMind protocol and usage:
   - Run `node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" protocol`
   - Call `usage_status` or `hivemind_status` (read-only) to load current quotas, routing, active project (`trustedCommands`), council/pipeline roles config, and any pending worker `iterationNote`s.
2. Activate the built-in Swarm session for this chat:
   - Call `swarm(action="status")` first.
   - If no swarm is active yet, call `swarm(action="title", title="HiveMind")` to initialize the conversation's swarm session.
3. Open HiveMind UI if requested:
   - If the user asked to open or view the panel, call `usage_panel` or `hivemind_panel` (never direct them to the built-in Swarm UI).
4. Respect planning and pause gates:
   - **If `/hive` was sent with no task attached:** do **not** spawn workers, edit files, or run builds. Reply briefly confirming Hive is active for this chat and wait for the user's next instruction.
   - **If a task or `Start work` instruction accompanied `/hive`:** check the active project's `trustedCommands` before running any custom `hive.md` commands, and proceed under HiveMind's active protocol (`FULL TILT` / `NORMAL` / `WIND DOWN` / `END NOW`) and strict `SAVE` lock.

## Unified command, Quick Dispatch & pipeline (/hive, alias /hivemind)

- /hive is the single canonical command. /hivemind is kept only as an alias that runs this exact procedure (the hivemind skill covers status/budget lookups).
- Quick Dispatch: the HiveMind panel bar writes dispatch_queue.json. Read pending items with `node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" dispatch-list` and enqueue with `dispatch --prompt "..." --model <id> --effort low|med|high|extra [--send]`.
- Run the configured pipeline (Step 1.1 Scout -> 1 Iterator -> 2 Escalator -> 3 Council -> 4 Queen) with `run-pipeline --task "..." [--files a,b]`; it never substitutes a model the user did not choose.