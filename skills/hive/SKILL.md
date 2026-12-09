---
name: hive
description: Activate Hivemind in the current chat so built-in multi-model Swarm workers (Gemini Neon/Hydrogen and Google Claude) are unlocked alongside external Claude and Codex CLI workers. Trigger whenever the user types /hive, clicks Enable Hive, or clicks START WORK in Hivemind.
---

# Activate Hivemind (`/hive`)

This skill explicitly instructs the coordinator to activate the built-in `swarm` tool for the current conversation so Hivemind can route across all 5 provider pools (`gclaude`, `claude`, `codex`, `fable`, `gemini`) seamlessly.

## Procedure

1. Check live Hivemind protocol and usage:
   - Run `node "~/.gemini/config/plugins/hivemind/server/hive_cli.mjs" protocol`
   - Call `hivemind_status` (read-only) to load current quotas, routing, active project (`trustedCommands`), council/pipeline roles config, and any pending worker `iterationNote`s.
2. Activate the built-in Swarm session for this chat:
   - Call `swarm(action="status")` first.
   - If no swarm is active yet, call `swarm(action="title", title="Hivemind")` to initialize the conversation's swarm session.
3. Open Hivemind UI if requested:
   - If the user asked to open or view the panel, call `hivemind_panel` (never direct them to the built-in Swarm UI).
4. Respect planning and pause gates:
   - **If `/hive` was sent with no task attached:** do **not** spawn workers, edit files, or run builds. Reply briefly confirming Hive is active for this chat and wait for the user's next instruction.
   - **If a task or `Start work` instruction accompanied `/hive`:** check the active project's `trustedCommands` before running any custom `hive.md` commands, and proceed under Hivemind's active protocol (`FULL TILT` / `NORMAL` / `WIND DOWN` / `END NOW`) and strict `SAVE` lock.
