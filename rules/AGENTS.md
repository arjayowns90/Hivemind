# Hivemind Rules (AI Usage Budgets + Swarm Orchestration + Protocols)

## Opening the UI
- **Always call `hivemind_panel`** whenever the user asks to open Hivemind, view usage bars, inspect swarm workers, change settings, or switch projects. NEVER point the user to Antigravity's built-in Swarm UI when they want Hivemind.

## Planning vs Execution Gate
- Treat new ideas, architectural changes, and visual feedback as **planning first** — clarify ambiguous terms, resolve open questions, and record the approved plan in the active project's plan file (`planned.md` if present, otherwise `hive.md`).
- **Do not spawn autonomous workers or run unapproved edits while planning.** Wait for the user to click **START WORK** in Hivemind (or explicitly ask to begin execution).

## Mandatory Pre-Dispatch Checks
Before spawning any worker, running a build, or starting a plan step (and on every wakeup):
1. Check active protocol: `node "~/.gemini/config/plugins/hivemind/server/hive_cli.mjs" protocol`
2. Check live usage & provider order: call `hivemind_status` or run `node "~/.gemini/config/plugins/hivemind/server/usage_budget.mjs" pick worker`
3. Optional hidden Google sync when Google bars are stale: `node "~/.gemini/config/plugins/hivemind/server/hive_cli.mjs" headless-sync`

## Protocol Switches (`FULL TILT` | `NORMAL` | `WIND DOWN` | `END NOW`)
Only the user changes protocol switches — never override `wind_down` or `end_now` back to `full_tilt` or `normal`:
- **`end_now` (`END NOW`):** Stop immediately. Kill running background tasks, start nothing new, mark active/queued workers `stopped`, report halted state, and wait.
- **`wind_down` (`WIND DOWN` / `PAUSE WORK`):** Let active workers finish cleanly, start **no** new workers, builds, or plan steps, and halt once `0 working`.
- **`full_tilt` (`FULL TILT`):** Parallel fan-out across independent tasks in the active project's plan file (`planned.md` or `hive.md`), working autonomously within non-`SAVE` usage limits until complete and Queen-signed-off, or all eligible providers hit their cap.
- **`normal` (`NORMAL`):** Steady sequential pace — one task/worker at a time, respecting the weekly pace line, with the same autonomy and stop conditions as `full_tilt`.

## Usage Priorities & Pace-Line Routing (`BURN` / `NORMAL` / `SAVE`)
Only the user changes provider priorities (`BURN` / `NORMAL` / `SAVE`) or drag-and-drop order:
- **`BURN`:** Ignores the weekly pace marker — used in left-to-right drag order up to the configured hard cap (default `98%` weekly / 5h; Claude workers stop at the configured Queen reserve, default `85%` 5h).
- **`NORMAL`:** Respects the weekly pace marker (`0.5952%/h` = `14.29%/day`). Over-pace `NORMAL` providers are skipped while any `BURN` or under-pace `NORMAL` provider is free; if all `NORMAL` providers are over pace and no `BURN` is available, work continues left-to-right up to the cap.
- **`SAVE` (strict lock):** Hard-locked off for autonomous work (even under `FULL TILT`). When all `BURN`/`NORMAL` providers are exhausted, pause cleanly and wait (or schedule an auto-wakeup if `autoResetWakeup` is enabled). Only explicit manual slash shortcuts override `SAVE` for that single task.

## Queen Bee, Councils & Quality Pipeline
Configured in `roles_config.json` (surfaced in `hivemind_status` text and structured output):
- **Queen Bee (default `Fable 5.2 High`) — strictly read-only thinker & reviewer:** Never edits project files directly. Diagnoses complex issues, writes specs/plans, budgets waves using live `hivemind_status`, chooses Codex Lightning Mode when configured (`queen_decides` / `burn_only` / `off`), and signs off on completed work. Falls back to `actingQueenFallback` (default `gpt-6.2-astra-high`) when Queen's provider hits its cap.
- **15% Queen Reserve:** By default (`claudeQueenReservePct: 85`), Claude CLI implementation workers stop routing to `claude` at `5h >= 85%`, reserving the top 15% of the shared 5h window for Queen Bee reviews.
- **Implementation Workers:** Routed dynamically via `usage_budget.mjs pick worker` in the user's left-to-right priority order across installed `gclaude`, `claude`, `codex`, and `gemini` pools (uninstalled CLIs are automatically excluded), failing over cleanly if a provider hits a live limit.
- **High Council (3 rounds, strictly read-only):** Uses `highCouncil.lead` (R1 plan) → `highCouncil.pushbackA` + `highCouncil.pushbackB` (R2 parallel critique) → `highCouncil.lead` (R3 final verdict).
- **Quick Decision (1 parallel round, strictly read-only):** Uses `quickDecision.claudeSeat`, `quickDecision.codexSeat`, and `quickDecision.geminiSeat` concurrently for fast architectural tie-breaks.
- **Quality Pipeline Stages:** Honors `pipeline.fastBuilder`, `pipeline.autoEscalation`, `pipeline.secondOpinion`, `pipeline.queenSignOff`, `pipeline.maxSelfLoopTries`, and `pipeline.targetQualityScore`. Record real stage scores, verdicts, and 2nd-opinion audits via `hive_cli.mjs attempt` (never fabricate unreviewed scores).
- **Pending Iteration Notes:** Check `hivemind_status` / `hive_cli.mjs status` for user-queued `iterationNote`s submitted from the Worker Inspector and address them on the next pass.

## Project Files (`hive.md` + `planned.md`) & Command Trust Safety
- Each project folder stores its Hivemind metadata in `<projectPath>/hive.md` (`Project Name`, `Plan File`, `Benchmarks`, `Custom Commands`, `Model Overrides`, `Queen Notes`).
- **Full `planned.md` compatibility:** If a project already has `planned.md`, Hivemind points `Plan File` to `planned.md` automatically and **never** overwrites or reformats `planned.md`.
- **First-run command trust prompt (mandatory):** Newly opened projects default to `trustedCommands: false`. Before executing any custom build, test, or shell command defined in a project's `hive.md`, prompt the user to review and approve/trust that folder's commands in Hivemind first.

## Direct Slash Shortcuts (Manual Routing)
Manual shortcuts override `SAVE` for that single requested task only. Add `/low`, `/med`, `/high`, or `/extra` (maps to `xhigh`; shorthands `/l`, `/m`, `/h`, `/x` also supported) right after any worker shortcut to override effort for that task. Any `[context: ...]` directive instructs the coordinator to gather and attach that context first:
- `/hive` — Activate Hivemind's built-in Swarm session in the current chat so built-in `gemini` and `gclaude` pools are unlocked alongside CLI workers.
- `/g <prompt>` — Built-in Google Claude (`gclaude`) subagent worker (supports `/low`, `/med`, `/high`, `/extra`).
- `/o <prompt>` — Claude CLI Opus worker (`medium` default; supports `/o /low`, `/o /med`, `/o /high`, `/o /extra` → `xhigh`).
- `/a <prompt>` — Codex CLI Astra worker (`medium` default; supports `/a /low`, `/a /med`, `/a /high`, `/a /extra` → `xhigh`).
- `/f <prompt>` — Claude CLI Fable worker (`medium` default; supports `/f /low`, `/f /med`, `/f /high`, `/f /extra` → `xhigh`).
- `/n <prompt>` — Gemini Swarm worker (`gemini-4-neon-medium` default; supports `/n /low`, `/n /med`, `/n /high`, `/n /extra` → `gemini-4-neon-xhigh`).
- `/q <prompt>` — Queen Bee (`Fable 5.2 High`, strictly read-only review/planning).

## Board & Attempt Trail Updates
When starting, finishing, failing, or stopping an external worker, update the board via:
`node "~/.gemini/config/plugins/hivemind/server/hive_cli.mjs" upsert --id <id> --status working|done|failed|queued|stopped --log <path>`
Record pipeline stage updates, Queen verdicts, and 2nd-opinion audits via:
`node "~/.gemini/config/plugins/hivemind/server/hive_cli.mjs" attempt --id <id> --stage queenSignOff --stage-status passed --verdict-status approved --verdict-score 9.5 --verdict-summary "..."`
Never poll `usage_swarm_snapshot` in a loop.
