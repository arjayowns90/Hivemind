# Step 1.1 Scout / Reader benchmark

Generated 2026-12-11T00:20:08.841Z by `node benchmarks/scout_benchmark.mjs` (Node v24.18.0).

| Task | Files | Direct tok (in) | Scout tok (in to frontier) | Saved | Direct ms | Scout ms | Citations | Verbatim accuracy | Needle recall (scout / direct) | Tamper caught |
|---|---|---|---|---|---|---|---|---|---|---|
| T1 code: where is maxEscalationTries clamped & persisted | 4 | 125506 | 3064 | 97.6% | 2.08 | 8.28 | 154 | 100.0% | 2/2 / 2/2 | yes |
| T2 code: which MCP tool persists roles_config.json | 4 | 26356 | 850 | 96.8% | 0.46 | 1.47 | 49 | 100.0% | 2/2 / 2/2 | yes |
| T3 doc: what does /hive do when invoked with no task | 4 | 5824 | 3420 | 41.3% | 0.28 | 0.95 | 129 | 100.0% | 1/1 / 1/1 | yes |
| **Total** | | **157686** | **7334** | **95.3%** | | | 332 | | | |

## Method and honest caveats
- Tokens = `ceil(chars/4)` estimates; no provider tokenizer or CLI token counter was available offline. Treat as +/-20%.
- **Direct** = the frontier model reads every candidate file in full (output tokens equal in both arms, so omitted).
- **Scout** = mechanical keyword pre-filter (+/-2 line windows, max 12 windows/file) rendering `file:line: <verbatim line>`; every cited line is re-checked against disk (`verifyCitations`). 100% accuracy here is by construction for the mechanical digest; the guardrail matters when a scout MODEL rewrites the digest: any line that is not verbatim is rejected (column "Tamper caught" proves a fabricated line is detected).
- **No LLM was called** (no Ollama/LM Studio present; no scout-model tokens or latency measured). A real scout model adds its own input (~= Scout tok) and a small output on a cheaper tier; savings on the frontier model are the "Saved" column, net cost depends on the scout tier price. Latency columns are local CPU only, not model latency.
- Recall is a keyword needle check, not a semantic answer-quality grade. Where scout recall < direct recall the pre-filter missed context and the pipeline falls back to the direct read.
- The summary/prefix cache is keyed on sha256(query + file bytes), so edits invalidate it; savings from it are not counted above.
