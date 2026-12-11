// Step 1.1 Scout / Reader helpers: mechanical pre-filter + verbatim file:line citation verification.
// Pure, dependency-free, no network. A scout MODEL (Haiku/Flash/local/...) may rewrite the digest, but every
// quoted line it returns must pass verifyCitations() or it is rejected (Verbatim Line-Citation Guardrail).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const estimateTokens = (text) => Math.ceil(String(text || '').length / 4);

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'is', 'are', 'and', 'or', 'for', 'where', 'what', 'how', 'which', 'does', 'do', 'with', 'on', 'it', 'that', 'this']);

function isWithinRoot(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function* workspaceFiles(files, root) {
  const resolvedRoot = path.resolve(root);
  let realRoot;
  for (const file of files) {
    const abs = path.resolve(resolvedRoot, file);
    if (!isWithinRoot(resolvedRoot, abs)) continue;
    try {
      realRoot ??= fs.realpathSync(resolvedRoot);
      const realFile = fs.realpathSync(abs);
      if (isWithinRoot(realRoot, realFile)) yield { abs, realFile };
    } catch { /* Missing or inaccessible file. */ }
  }
}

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
export function prefilterFiles(files, keywords, { root = process.cwd(), context = 2, maxWindowsPerFile = 12 } = {}) {
  const kws = keywords.map((k) => ({ k: k.toLowerCase(), w: /[_.]|[a-z][A-Z]/.test(k) ? 3 : 1 })); // identifiers outrank prose words
  const results = [];
  for (const { abs: file, realFile } of workspaceFiles(files, root)) {
    let lines;
    try { lines = fs.readFileSync(realFile, 'utf8').split(/\r?\n/); } catch { continue; }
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
  const resolvedRoot = path.resolve(root);
  const digest = String(digestText || '');
  const cache = new Map();
  const bad = [];
  let total = 0;
  let ok = 0;
  let realRoot;
  for (const raw of digest.split('\n')) {
    const m = CITE_RE.exec(raw.replace(/\r$/, ''));
    if (!m) continue;
    total++;
    const [, file, lineStr, text] = m;
    const abs = path.resolve(resolvedRoot, file);
    if (!cache.has(abs)) {
      let entry = { expected: '<outside-root>' };
      if (isWithinRoot(resolvedRoot, abs)) {
        try {
          realRoot ??= fs.realpathSync(resolvedRoot);
          const realFile = fs.realpathSync(abs);
          if (isWithinRoot(realRoot, realFile)) entry = { lines: fs.readFileSync(realFile, 'utf8').split(/\r?\n/) };
        } catch { entry = { expected: '<missing>' }; }
      }
      cache.set(abs, entry);
    }
    const { lines, expected = '<missing>' } = cache.get(abs);
    const actual = lines?.[Number(lineStr) - 1];
    if (actual !== undefined && actual === text) ok++;
    else bad.push({ citation: `${file}:${lineStr}`, expected: actual ?? expected, got: text });
  }
  if (total === 0 && digest.trim().length > 0) {
    return {
      total: 0, verified: 0, accuracy: 0,
      mismatches: [{ citation: '<none>', expected: 'file:line: verbatim', got: 'no recognizable citations in digest' }],
    };
  }
  return { total, verified: ok, accuracy: total ? ok / total : 1, mismatches: bad };
}

// Reuse digests only for the same inputs, root, and rendering options.
export function digestCacheKey(files, query, opts = {}) {
  const root = path.resolve(opts.root || process.cwd());
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify([
    2, String(query), root, Number(opts.context ?? 2), Boolean(opts.citations !== false),
  ]));
  for (const { abs, realFile } of workspaceFiles(files, root)) {
    h.update(JSON.stringify(abs));
    try { h.update(crypto.createHash('sha256').update(fs.readFileSync(realFile)).digest()); } catch { h.update('<missing>'); }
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
  const key = cacheDir ? digestCacheKey(files, query, { root, context, citations }) : null;
  if (key) {
    const hit = readDigestCache(cacheDir, key);
    if (hit) {
      const verification = citations ? verifyCitations(hit.digest, { root }) : null;
      if (!verification || verification.accuracy === 1) return { ...hit, verification, cached: true };
    }
  }
  const filtered = prefilterFiles(files, extractKeywords(query), { root, context });
  const digest = renderDigest(filtered, { root });
  const verification = citations ? verifyCitations(digest, { root }) : null;
  const res = { digest, tokens: estimateTokens(digest), verification, files: filtered.map((f) => f.file), cached: false };
  if (key && (!verification || verification.accuracy === 1)) writeDigestCache(cacheDir, key, res);
  return res;
}
