# HiveMind Control, Usage Budget & Protocol Rules

These rules are permanently active whenever the **HiveMind** plugin is enabled.

## 1. Mandatory Pre-Flight Checks (Every Worker, Build, Plan Step & Wakeup)

Before spawning ANY CLI bee, starting a build/verification step, advancing to the next
plan wave, or acting after a wakeup:

1. Check the live protocol:
   `node "~/.gemini/config/plugins/hivemind/hive_cli.mjs" protocol`
   (or call `usage_status` via MCP).
2. Route the role through the live usage router:
   `node "~/.gemini/config/plugins/hivemind/usage_budget.mjs" route <worker|head|review>`

## 2. Strict Protocol Enforcement (`FULL SEND` / `WIND DOWN` / `END NOW`)

- **`full_send` (`FULL SEND`, legacy alias `full_tilt`)**: Keep advancing autonomously wave-by-wave through the
  active plan until 100% of planned items are verified and Queen-signed-off, or all
  usable `BURN`/`NORMAL` providers hit `>= 98%` / `100%`. Automatically chain the **HiveMind Quality & Escalation Gate**:
  **Fast Iterator Build & Self-Loop (`<= 5` tries to `>= 9/10`; `> 5` tries => Auto-Escalate to Escalator model) -> Optional 2nd-Opinion Reviewer `/10` Audit -> Mandatory Independent Queen Bee `>= 9/10` Sign-Off -> Verify & Visual Proof -> Next Wave**.
- **`wind_down` (`WIND DOWN`)**: Let currently active bees finish cleanly, start ZERO new
  workers, waves, or builds, clean up heavy background agent processes, and halt completely at `0 working`.
- **`end_now` (`END NOW`)**: Immediately halt all work. Active worker PID trees are
  terminated cleanly (process tree kill + log-filename fallback), all `working` and `queued`
  bees are marked `stopped`, and no further steps may run.

## 3. Strict `SAVE` Lock (Zero Exceptions)

- **NEVER** spawn a worker on, route to, or switch to any provider marked **`SAVE`** in
  `~/.gemini/config/usage_state.json` — **even under `FULL SEND`** when all `BURN`/`NORMAL`
  providers reach `100%`.
- Providers at `>= 98%` weekly or 5h limit are automatically skipped by `usage_budget.mjs`.
- If no eligible `BURN`/`NORMAL` provider remains, pause cleanly and report to the user.

## 4. Hive Model Policy & Fast-Oversight Escalation Gate

- **Orchestrator / Queen Bee**: The configured Queen Bee provider (read dynamically from
  `~/.gemini/config/usage_state.json`) leads orchestration, architecture, independent code +
  visual review, and final `>= 9/10` sign-off.
- **Fast Iterator Self-Loop (`<= 5` Tries) -> Automatic Escalation**:
  - Worker slices run via `run_bee.mjs` with built-in fast self-review looping up to the
    configured try limit (`--max-sol-tries 5 --target-score 9`) until the worker honestly
    grades its own slice **9–10/10**.
  - **Strict Fast Oversight**: Stay on top of fast worker cycles via live HiveMind telemetry
    and never let unreviewed output pile up.
  - **Automatic Escalation**: If the fast iterator exhausts its tries and still cannot reach
    **9/10**, HiveMind (`run_bee.mjs`) **automatically escalates** the task to the configured
    auto-escalator model with the full prior attempt history.
- **Secondary Skeptical Reviewer**:
  - An independent read-only second-opinion reviewer (`hive_cli.mjs carbon-review --id <id> --score <0-10>`)
    may be invoked to double-check worker output and flag subtle edge cases, regressions, or UI defects.
- **Mandatory External Production Benchmarks (NEVER Grade Against Prior Drafts!)**:
  - Every `0–10` score MUST be anchored directly against **real shipped production software
    standards and the active project's own `AGENTS.md` benchmarks** (configured per workspace).
    Self-comparing against earlier drafts is forbidden.
- **Mandatory Independent Queen Bee `>= 9/10` Final Gate (ZERO Blind Trust!)**:
  - Worker self-scores of 9–10/10 are treated as optimistic until independently verified.
  - Nothing ships until the Queen Bee independently audits the diff, test output, and live
    visual proofs and records `hive_cli.mjs neon-review --id <id> --score <9-10> --verdict approve`.
    Anything graded `< 9/10` bounces immediately back into rework.
- **Quota-Aware Routing & Live Stream Tapping**:
  - Respect per-provider priority (`BURN` / `NORMAL` / `SAVE`) and live 5h/weekly headroom
    reported by `usage_budget.mjs`.
  - Always pipe Claude Code CLI runs (`claude -p --verbose --output-format stream-json`)
    through `claude_stream_tap.mjs` so live weekly & 5h `rate_limit_event` bars stay exact.

## 5. Mandatory Queen Auto-Rework Loop (Under `FULL SEND`)

- At the end of every wave under `FULL SEND`, run a read-only **Queen Bee** review pass
  (`role: "queen"`).
- Any failures, partial implementations, visual defects, or deeper polish gaps flagged by
  Queen Bee **automatically become the next rework wave**.
- Repeat worker rework -> Queen Bee sign-off until Queen Bee signs off **100% clean** or
  all `BURN`/`NORMAL` quota reaches `100%`.

## 6. User-Only Control Boundary

- **ONLY the user** may change provider priorities (`BURN` / `NORMAL` / `SAVE`), free-reset
  toggles, or Hive protocol switches (`FULL SEND` / `WIND DOWN` / `END NOW`). Agents must
  NEVER flip a `SAVE` lock to `BURN`/`NORMAL` or override `wind_down`/`end_now` on their own.
