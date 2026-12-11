# HiveMind Rules (AI Usage Budgets + Multi-Model Swarm Orchestration + Protocols)

## Opening the UI
- **Always call `usage_panel` or `hivemind_panel`** whenever the user asks to open HiveMind, view usage bars, inspect swarm workers, change settings, or switch projects. NEVER direct the user to Antigravity's built-in Swarm UI when they want HiveMind.
- HiveMind ships two customizable Command Center layouts (switchable anytime in Settings): **Gen 2** (default 3-pane Command Center with left Projects rail, right Models rail, and Overview / Board / Members / Graph views) and **Gen 1** (compact stacked 7d/5h charts, draggable priority cards, and classic 4-mode protocol bar with all visual/graph/inspector features retained).

## Planning vs Execution Gate
- Treat new ideas, architectural changes, and visual feedback as **planning first** — clarify ambiguous terms, resolve open questions, and record the approved plan in the active project's plan file (`planned.md` if present, otherwise `hive.md`).
- **Do not spawn autonomous workers or run unapproved edits while planning.** Wait for the user to click **START WORK** in HiveMind (or explicitly ask to begin execution).

## Mandatory Pre-Dispatch Checks
Before spawning any worker, running a build, or starting a plan step (and on every wakeup):
1. Check active protocol: `node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" protocol`
2. Check live usage & routing order: call `usage_status` / `hivemind_status` or run `node "~/.gemini/config/plugins/hivemind/usage_budget.mjs" route worker` (or `pick worker`)
3. Optional hidden Google sync when Google bars are stale: `node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" headless-sync`

## Protocol Switches (`FULL TILT` | `NORMAL` | `WIND DOWN` | `END NOW`)
Only the user changes protocol switches — never override `wind_down` or `end_now` back to `full_tilt` (`full_send`) or `normal`:
- **`end_now` (`END NOW`):** Stop immediately. Kill tracked running worker PID trees, start nothing new, mark active/queued workers `stopped`, report halted state, and wait.
- **`wind_down` (`WIND DOWN` / `PAUSE WORK`):** Let active workers finish cleanly, start **no** new workers, builds, or plan steps, and halt once `0 working`.
- **`full_send` / `full_tilt` (`FULL TILT`):** Parallel fan-out across independent tasks in the active project's plan file (`planned.md` or `hive.md`), working autonomously within non-`SAVE` usage limits until complete and Queen-signed-off, or all eligible providers hit their cap.
- **`normal` (`NORMAL`):** Steady sequential pace — one task/worker at a time, respecting the weekly pace line, with the same autonomy and stop conditions as `FULL TILT`.
- Hard enforcement is backed by `hooks/protocol_gate.mjs` (`PreToolUse`, `PreInvocation`, `PostInvocation`) reading `protocol.json` atomically.

## Usage Priorities & Pace-Line Routing (`BURN` / `NORMAL` / `SAVE`)
Only the user changes provider priorities (`BURN` / `NORMAL` / `SAVE`) or drag-and-drop order:
- **`BURN` (`Priority`):** Ignores the weekly pace marker — used in priority order up to the configured hard cap (default `98%` weekly / 5h; Claude CLI workers stop at the configured Queen reserve, default `85%` 5h).
- **`NORMAL` (`Auto`):** Respects the weekly pace marker (`0.5952%/h` = `14.29%/day`). Over-pace `NORMAL` providers are skipped while any `BURN` or under-pace `NORMAL` provider is free; if all `NORMAL` providers are over pace and no `BURN` is available, work continues up to the cap.
- **`SAVE` (strict lock):** Hard-locked off for autonomous work (even under `FULL TILT`). When all `BURN`/`NORMAL` providers are exhausted, pause cleanly and wait (or schedule an auto-wakeup if `autoResetWakeup` is enabled). Only explicit manual slash shortcuts override `SAVE` for that single task.
- **Local Model Endpoints:** Users can scan and register local OpenAI-compatible servers (`Ollama`, `LM Studio`, `llama.cpp`, `vLLM`) restricted strictly to `localhost` / `127.0.0.1` via Settings.

## 4-Step Pipeline Workflow, Queen Bee & Councils
Configured in `usage_state.json` (`workflow`) and `roles_config.json`:
- **Step 1 — Fast Builder (Iterator):** Runs fast coding + self-audit loops up to `maxSelfLoopTries` targeting `targetQualityScore` (default `>= 9/10`), updating HiveMind live on every attempt.
- **Step 2 — Auto-Escalator:** If the fast builder exhausts its tries without reaching the target score, HiveMind escalates automatically with the attempt log to the configured escalation model (up to `maxEscalationTries`).
- **Step 3 — Multi-Model Review Council:** Configurable 1..N cross-model read-only audit & parallel scoring council (`workflow.roles.councilReviewers`, synced 1:1 with `highCouncil` and backward-compatible `secondReviewer = councilReviewers[0]`) checking every deliverable against active project benchmarks in `hive.md`.
- **Step 4 — Queen Bee Sign-Off:** The Queen Bee reviews final deliverables, verifies build/test/visual proof, and approves or bounces for rework. When `queenFallback` is `orchestrate_only`, the Queen stays read-only and flags the user after max tries; when set to `take_over`, she may take over directly.
- **15% Queen Reserve:** By default (`claudeQueenReservePct: 85`), Claude CLI implementation workers stop routing to `claude` at `5h >= 85%`, reserving the top 15% of the shared 5h window for Queen Bee reviews.
- **High Council (3 rounds, strictly read-only, synced with Step 3 Review Council):** Uses Seat #1 (`highCouncil.lead`) for R1 plan → Seats #2..N (`highCouncil.members` / `pushbackA`, `pushbackB`) for R2 parallel critique & scoring → Seat #1 for R3 final verdict.
- **Quick Decision (1 parallel round, strictly read-only):** Uses `quickDecision.claudeSeat`, `quickDecision.codexSeat`, and `quickDecision.geminiSeat` concurrently for fast architectural tie-breaks.
- **Pending Iteration Notes:** Check `usage_status` / `hive_cli.mjs status` for user-queued `iterationNote`s submitted from the Worker Inspector and address them on the next pass.

## Project Files (`hive.md` + `planned.md`) & Command Trust Safety
- Each project folder stores its HiveMind metadata in `<projectPath>/hive.md` (`Project Name`, `Plan File`, `Benchmarks`, `Custom Commands`, `Model Overrides`, `Queen Notes`).
- **Full `planned.md` compatibility:** If a project already has `planned.md`, HiveMind points `Plan File` to `planned.md` automatically and **never** overwrites or reformats `planned.md`.
- **SHA-256 command trust gate (mandatory):** Newly opened projects default to `trustedCommands: false`, and any edit to `## Custom Commands` in `hive.md` automatically revokes trust via SHA-256 hash check. Always prompt the user to review and approve/trust custom commands in HiveMind before executing them.

## Direct Slash Shortcuts (Manual Routing)
Manual shortcuts override `SAVE` for that single requested task only. Add `/low`, `/med`, `/high`, or `/extra` (maps to `xhigh`; shorthands `/l`, `/m`, `/h`, `/x` also supported) right after any worker shortcut to override effort for that task. Any `[context: ...]` directive instructs the coordinator to gather and attach that context first:
- `/hivemind` — alias of `/hive` (identical behavior; `/hive` is the unified command).
- `/hive` — Activate HiveMind's built-in Swarm session in the current chat so built-in `gemini` and `gclaude` pools are unlocked alongside CLI workers.
- `/g <prompt>` — Built-in Google Claude (`gclaude`) subagent worker.
- `/o <prompt>` — Claude CLI Opus worker (`medium` default; supports `/low`, `/med`, `/high`, `/extra`).
- `/a <prompt>` — Codex CLI Astra worker (`medium` default; supports `/low`, `/med`, `/high`, `/extra`).
- `/f <prompt>` — Claude CLI Fable worker (`medium` default; supports `/low`, `/med`, `/high`, `/extra`).
- `/n <prompt>` — Gemini Swarm worker (`gemini-4-neon-medium` default; supports `/low`, `/med`, `/high`, `/extra`).
- `/q <prompt>` — Queen Bee (`high` effort, strictly read-only review/planning).

## Board & Attempt Trail Updates
When starting, finishing, failing, or stopping an external worker, update the board via:
`node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" upsert --id <id> --status working|done|failed|queued|stopped --log <path>`
Record pipeline stage updates, Queen verdicts, and 2nd-opinion audits via:
`node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" attempt --id <id> --verdict-status approved --verdict-score 9.5 --verdict-summary "..."`
Never poll `usage_swarm_snapshot` in a loop.
