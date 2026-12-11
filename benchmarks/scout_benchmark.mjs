#!/usr/bin/env node
// Reproducible benchmark: Direct Frontier full-file read vs Step 1.1 Scout (mechanical pre-filter + verbatim citations).
// Run: node benchmarks/scout_benchmark.mjs   (writes benchmarks/scout_benchmark.md)
// Honesty notes: tokens are ESTIMATES (chars/4). No LLM is invoked: the scout digest is the mechanical extractive
// pre-filter only, so these numbers are the deterministic floor of what a scout model would be handed. A scout
// MODEL would add its own (small, cheaper-tier) input/output tokens on top; those are NOT measured here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScoutDigest, estimateTokens, verifyCitations } from '../lib/scout_core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => path.join(root, ...p);

// Each task has "needles": ground-truth `file:line` facts that MUST appear in the answer context.
const TASKS = [
  {
    name: 'T1 code: where is maxEscalationTries clamped & persisted',
    query: 'maxEscalationTries clamp persisted workflow',
    files: ['lib/usage_core.mjs', 'lib/settings_store.mjs', 'server.mjs', 'app/src/panel.js'],
    needles: [/Math\.min\(50, Math\.max\(1, n\)\)/, /maxEscalationTries/],
  },
  {
    name: 'T2 code: which MCP tool persists roles_config.json',
    query: 'app_set_roles_config roles_config.json patchRolesConfig',
    files: ['server.mjs', 'lib/settings_store.mjs', 'lib/paths.mjs', 'hive_cli.mjs'],
    needles: [/app_set_roles_config/, /getRolesConfigPath/],
  },
  {
    name: 'T3 doc: what does /hive do when invoked with no task',
    query: 'hive no task spawn workers activate swarm',
    files: ['skills/hive/SKILL.md', 'skills/hivemind/SKILL.md', 'rules/AGENTS.md', 'README.md'],
    needles: [/do \*\*not\*\* spawn workers/i],
  },
];

const rows = [];
for (const t of TASKS) {
  const abs = t.files.map((f) => P(f));
  // (i) Direct frontier: whole files in context.
  let t0 = process.hrtime.bigint();
  const full = abs.map((f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).join('\n');
  const directMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const directTok = estimateTokens(full);
  // (ii) Scout: mechanical pre-filter + citation verify.
  t0 = process.hrtime.bigint();
  const s = buildScoutDigest({ files: abs, query: t.query, root });
  const scoutMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const recall = t.needles.filter((n) => n.test(s.digest)).length;
  const directRecall = t.needles.filter((n) => n.test(full)).length;
  // Adversarial check: tamper one cited line and confirm the guardrail rejects it.
  const tampered = s.digest.replace(/^([^:\n]+:\d+: )(.+)$/m, '$1$2 // FABRICATED');
  const tamper = verifyCitations(tampered, { root });
  rows.push({
    name: t.name, files: t.files.length, directTok, scoutTok: s.tokens,
    savedPct: (100 * (1 - s.tokens / directTok)).toFixed(1),
    directMs: directMs.toFixed(2), scoutMs: scoutMs.toFixed(2),
    cites: s.verification.total, acc: (100 * s.verification.accuracy).toFixed(1),
    recall: `${recall}/${t.needles.length}`, directRecall: `${directRecall}/${t.needles.length}`,
    tamperCaught: tamper.mismatches.length > 0,
  });
}

const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
const md = [
  '# Step 1.1 Scout / Reader benchmark',
  '',
  `Generated ${new Date().toISOString()} by \`node benchmarks/scout_benchmark.mjs\` (Node ${process.version}).`,
  '',
  '| Task | Files | Direct tok (in) | Scout tok (in to frontier) | Saved | Direct ms | Scout ms | Citations | Verbatim accuracy | Needle recall (scout / direct) | Tamper caught |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.name} | ${r.files} | ${r.directTok} | ${r.scoutTok} | ${r.savedPct}% | ${r.directMs} | ${r.scoutMs} | ${r.cites} | ${r.acc}% | ${r.recall} / ${r.directRecall} | ${r.tamperCaught ? 'yes' : 'NO'} |`),
  `| **Total** | | **${sum('directTok')}** | **${sum('scoutTok')}** | **${(100 * (1 - sum('scoutTok') / sum('directTok'))).toFixed(1)}%** | | | ${sum('cites')} | | | |`,
  '',
  '## Method and honest caveats',
  '- Tokens = `ceil(chars/4)` estimates with LF line endings for reproducible counts across checkouts. Treat as +/-20%.',
  '- **Direct** = the frontier model reads every candidate file in full (output tokens equal in both arms, so omitted).',
  '- **Scout** = mechanical keyword pre-filter (+/-2 line windows, max 12 windows/file) rendering `file:line: <verbatim line>`; every cited line is re-checked against disk (`verifyCitations`). 100% accuracy here is by construction for the mechanical digest; the guardrail matters when a scout MODEL rewrites the digest: any line that is not verbatim is rejected (column "Tamper caught" proves a fabricated line is detected).',
  '- **No LLM was called** (no Ollama/LM Studio present; no scout-model tokens or latency measured). A real scout model adds its own input (~= Scout tok) and a small output on a cheaper tier; savings on the frontier model are the "Saved" column, net cost depends on the scout tier price. Latency columns are local CPU only, not model latency.',
  '- Recall is a keyword needle check, not a semantic answer-quality grade. Where scout recall < direct recall the pre-filter missed context and the pipeline falls back to the direct read.',
  '- The summary/prefix cache key includes file paths and bytes, query, root, context width, and citation mode. Cache savings are excluded above.',
  '',
];
fs.writeFileSync(P('benchmarks', 'scout_benchmark.md'), md.join('\n'));
console.log(md.join('\n'));
