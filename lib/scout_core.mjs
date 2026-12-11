// Step 1.1 Scout / Reader helpers: mechanical pre-filter + verbatim file:line citation verification.
// Pure, dependency-free, no network. A scout MODEL (Haiku/Flash/local/...) may rewrite the digest, but every
// quoted line it returns must pass verifyCitations() or it is rejected (Verbatim Line-Citation Guardrail).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const estimateTokens = (text) => Math.ceil(String(text || '').length / 4);

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'is', 'are', 'and', 'or', 'for', 'where', 'what', 'how', 'which', 'does', 'do', 'with', 'on', 'it', 'that', 'this']);

export function extractKeywords(query) {
  const out = new Set();
  for (const tok of String(query || '').split(/[^A-Za-z0-9_.$-]+/)) {
    const t = tok.trim();
    if (t.length < 3 || STOP.has(t.toLowerCase())) continue;
    out.add(t);
  }
  return [...out];
}

/** Mechanical pre-filter: keyword-matching line windows with exact 1-based line numbers. No model involved. */
export function prefilterFiles(files, keywords, { context = 2, maxWindowsPerFile = 12 } = {}) {
  const kws = keywords.map((k) => ({ k: k.toLowerCase(), w: /[_.]|[a-z][A-Z]/.test(k) ? 3 : 1 })); // identifiers outrank prose words
  const results = [];
  for (const file of files) {
    let lines;
    try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { continue; }
    const hits = [];
    lines.forEach((ln, i) => {
      const low = ln.toLowerCase();
      const score = kws.reduce((n, { k, w }) => n + (low.includes(k) ? w : 0), 0);
      if (score > 0) hits.push({ line: i + 1, score });
    });
    hits.sort((a, b) => b.score - a.score || a.line - b.line);
    const picked = hits.slice(0, maxWindowsPerFile).sort((a, b) => a.line - b.line);
    const windows = [];
    for (const h of picked) {
      const start = Math.max(1, h.line - context);
      const end = Math.min(lines.length, h.line + context);
      const last = windows[windows.length - 1];
      if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
      else windows.push({ start, end });
    }
    if (windows.length) results.push({ file, totalLines: lines.length, windows, lines });
  }
  return results;
}

/** Render a digest in which every excerpt line is `file:line: verbatim text`. */
export function renderDigest(filtered, { root = process.cwd() } = {}) {
  const out = [];
  for (const r of filtered) {
    const rel = path.relative(root, r.file).replace(/\\/g, '/');
    for (const w of r.windows) {
      for (let n = w.start; n <= w.end; n++) out.push(`${rel}:${n}: ${r.lines[n - 1]}`);
      out.push('--');
    }
  }
  return out.join('\n');
}

const CITE_RE = /^([^\s:][^:]*?):(\d+): ?(.*)$/;

/** Verify every `file:line: text` citation against disk. Returns accuracy + the mismatches. */
export function verifyCitations(digestText, { root = process.cwd() } = {}) {
  const cache = new Map();
  let total = 0; let ok = 0; const bad = [];
  for (const raw of String(digestText || '').split('\n')) {
    const m = CITE_RE.exec(raw.replace(/\r$/, ''));
    if (!m) continue;
    total++;
    const [, file, lineStr, text] = m;
    const abs = path.resolve(root, file);
    if (!cache.has(abs)) {
      try { cache.set(abs, fs.readFileSync(abs, 'utf8').split(/\r?\n/)); } catch { cache.set(abs, null); }
    }
    const lines = cache.get(abs);
    const actual = lines ? lines[Number(lineStr) - 1] : undefined;
    if (actual !== undefined && actual === text) ok++;
    else bad.push({ citation: `${file}:${lineStr}`, expected: actual ?? '<missing>', got: text });
  }
  return { total, verified: ok, accuracy: total ? ok / total : 1, mismatches: bad };
}

// Safe summary / prefix reuse cache: keyed by sha256(file content hash + query). Plain on-disk reuse of OUR OWN digests only.
export function digestCacheKey(files, query) {
  const h = crypto.createHash('sha256');
  h.update(String(query));
  for (const f of [...files].sort()) {
    h.update(f);
    try { h.update(fs.readFileSync(f)); } catch { h.update('<missing>'); }
  }
  return h.digest('hex').slice(0, 32);
}

export function readDigestCache(cacheDir, key) {
  try { return JSON.parse(fs.readFileSync(path.join(cacheDir, `${key}.json`), 'utf8')); } catch { return null; }
}

export function writeDigestCache(cacheDir, key, payload) {
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, `${key}.json`), JSON.stringify(payload));
}

/** Build a scout pre-digest (mechanical). Used by run-pipeline and the benchmark. */
export function buildScoutDigest({ files, query, root = process.cwd(), citations = true, cacheDir = null, context = 2 }) {
  const key = cacheDir ? digestCacheKey(files, query) : null;
  if (key) {
    const hit = readDigestCache(cacheDir, key);
    if (hit) return { ...hit, cached: true };
  }
  const filtered = prefilterFiles(files, extractKeywords(query), { context });
  const digest = renderDigest(filtered, { root });
  const verification = citations ? verifyCitations(digest, { root }) : null;
  const res = { digest, tokens: estimateTokens(digest), verification, files: filtered.map((f) => f.file), cached: false };
  if (key && (!verification || verification.accuracy === 1)) writeDigestCache(cacheDir, key, res);
  return res;
}
