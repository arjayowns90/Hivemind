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
  **Sol Fast Build & Self-Loop (`<= 5` tries to `>= 9/10`; `> 5` tries => Auto-Escalate to GPT-6.2-Astra) -> Optional Carbon 4 (High) 2nd-Opinion `/10` Audit -> Mandatory Independent Neon 4 (XHigh) `>= 9/10` Sign-Off -> Verify & Wide Visual Proof -> Next Wave**.
- **`wind_down` (`WIND DOWN`)**: Let currently active bees finish cleanly, start ZERO new
  workers, waves, or builds, clean up heavy background agent processes (and close open
  dev playtest windows if requested/gaming), and halt completely at `0 working`.
- **`end_now` (`END NOW`)**: Immediately halt all work. Active worker PID trees are
  terminated via `taskkill /PID <pid> /T /F` (plus log-filename command-line fallback),
  all `working` and `queued` bees are marked `stopped`, and no further steps may run.

## 3. Strict `SAVE` Lock (Zero Exceptions)

- **NEVER** spawn a worker on, route to, or switch to any provider marked **`SAVE`** in
  `~/.gemini/config/usage_state.json` — **even under `FULL TILT`** when all `BURN`/`NORMAL`
  providers reach `100%`.
- Providers at `>= 98%` weekly or 5h limit are automatically skipped by `usage_budget.mjs`.
- If no eligible `BURN`/`NORMAL` provider remains, pause cleanly and report to the user.

## 4. Hive Model Policy & Fast-Oversight Escalation Gate

- **Orchestrator / Queen Bee**: **Gemini 4 Neon (`gemini`, XHigh)** leads orchestration,
  world architecture, independent code + screenshot review, and final `>= 9/10` sign-off (Fable is unavailable on this account and stays locked `SAVE`).
- **Fast Sol Self-Loop (`<= 5` Tries) -> Automatic Astra Escalation**:
  - **GPT-6.2-Sol (`codex`)** runs via `run_bee.mjs` with built-in fast self-review looping up to **5 tries** (`--max-sol-tries 5 --target-score 9`) until Sol itself honestly grades the slice **9–10/10**.
  - **Strict Fast Oversight**: Because Sol works super fast, **Neon MUST stay right on top of Sol's cycles** via live HiveMind telemetry and never let unreviewed Sol output pile up.
  - **5-Try Automatic Escalation to Astra**: If Sol tries **5 times** and STILL cannot even get itself to **9/10**, HiveMind (`run_bee.mjs`) **automatically delegates/escalates** the task to **GPT-6.2-Astra (`gpt-6.2-astra`, effort `high`)** with Sol's attempt history.
- **Secondary Skeptical Reviewer — Gemini 4 Carbon (`gemini-4-carbon-high`)**:
  - **Carbon 4 (High)** may be invoked as an independent read-only second-opinion reviewer (`hive_cli.mjs carbon-review --id <id> --score <0-10>`) to double-check Sol/Astra work and flag subtle visual, geometry, or gameplay regressions.
- **Mandatory External Game Benchmarks (NEVER Grade Against Our Own Drafts!)**:
  - Every `0–10` score (Sol, Astra, Carbon, Neon) MUST be anchored directly against **real shipped reference games**: **Neversoft *Tony Hawk's Underground (THUG)* / *THPS*** for skate lines, rails, gaps, ramps, and world flow, and ***Schedule I*** for tactile stations, street UI, audio ambience, and interactive props. Self-comparing against our own earlier drafts is banned.
- **Mandatory Independent Neon 4 (XHigh) `>= 9/10` Final Gate (ZERO Blind Trust!)**:
  - Sol/Astra self-scores of 9–10/10 are treated as **biased toward shipping fast**.
  - Nothing ships until **Gemini 4 Neon (XHigh)** independently audits the diff AND wide aerial + street-level + live playability proof screenshots via `read_file` and records `hive_cli.mjs neon-review --id <id> --score <9-10> --verdict approve`. Anything Neon grades `< 9/10` bounces immediately back into rework.
- **Opus 5.5 (`claude`) — FINAL REVIEW ONLY**: User has limited Claude 5h quota — **NEVER** assign Opus 5.5
  to coding/building worker tasks; reserve Opus 5.5 **exclusively** for final-stage read-only reviews (`/council` / final sign-off) once its 5h window has headroom!
- Always pipe Claude Code reviewers (`claude.exe -p --verbose --output-format stream-json`)
  through `claude_stream_tap.mjs` so live weekly & 5h `rate_limit_event` bars stay exact.

## 5. Mandatory Queen Auto-Rework Loop (Under `FULL TILT`)

- At the end of every wave under `FULL TILT`, run a read-only **Queen Bee** review pass
  (`role: "queen"`).
- Any failures, partial implementations, visual defects, or deeper polish gaps flagged by
  Queen Bee **automatically become the next rework wave**.
- Repeat worker rework -> Queen Bee sign-off until Queen Bee signs off **100% clean** or
  all `BURN`/`NORMAL` quota reaches `100%`.

## 6. User-Only Control Boundary

- **ONLY the user** may change provider priorities (`BURN` / `NORMAL` / `SAVE`), free-reset
  toggles, or Hive protocol switches (`FULL TILT` / `WIND DOWN` / `END NOW`). Agents must
  NEVER flip a `SAVE` lock to `BURN`/`NORMAL` or override `wind_down`/`end_now` on their own.
