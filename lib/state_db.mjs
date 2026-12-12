// Synchronous transactions only. A nested board/attempt or usage/roles update
// shares the same SQLite connection and COMMIT. Close at the outer boundary so
// switching config roots never leaves Windows holding an old WAL open.
import { jsonStageBaseline, stageDocument, stageInput, stageOutput } from './stage_schema.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withStateLock, assertStateLock } from './state_lock.mjs';
import { getConfigDir, resolveReadPath, readStateJson, writeJsonAtomic, writeTextAtomic } from './paths.mjs';

let DatabaseSync;
try {
  ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite'));
} catch (err) {
  if (err.code !== 'ERR_UNKNOWN_BUILTIN_MODULE' && err.code !== 'MODULE_NOT_FOUND') throw err;
}

export const sqliteAvailable = !!DatabaseSync;
export const stateDbPath = (dir = getConfigDir()) => path.join(dir, 'hivemind_state.sqlite');
const useSqlite = () => sqliteAvailable && process.env.HIVEMIND_STATE_BACKEND !== 'json';
const active = new Map();
const dbFor = file => stateDbPath(path.dirname(path.resolve(file)));
const keyFor = file => path.basename(file, '.json');

function openDatabase(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    db.exec(`CREATE TABLE IF NOT EXISTS state (
      store TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK (revision > 0),
      payload TEXT NOT NULL CHECK(json_valid(payload)), mirror_stamp TEXT
    ) STRICT`);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

// The first transition from rollback journal to WAL can return SQLITE_BUSY
// immediately even with busy_timeout set. Retry only opening the connection,
// never a mutation callback that may have external side effects.
function open(file) {
  const deadline = performance.now() + 5000;
  for (let wait = 4; ; wait = Math.min(wait * 2, 100)) {
    try { return openDatabase(file); } catch (err) {
      if ((err.errcode & 255) !== 5 || performance.now() >= deadline) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait + Math.random() * wait);
    }
  }
}

const corrupt = err => [11, 26].includes(err.errcode & 255); // SQLITE_CORRUPT / NOTADB
function connect(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (process.platform !== 'win32') fs.closeSync(fs.openSync(file, 'a', 0o600));
  try { return open(file); } catch (err) {
    if (!corrupt(err)) throw err; // busy, readonly and I/O errors must never reset state
  }
  return withStateLock(file, () => {
    try { return open(file); } catch (err) { if (!corrupt(err)) throw err; }
    const destination = file + '.corrupt.' + Date.now();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, destination + suffix);
    }
    console.error('[HiveMind] Quarantined damaged SQLite store at ' + destination);
    return open(file);
  });
}

function stamp(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? [stat.ino, stat.mtimeNs, stat.size].join('/') : null;
}

function transaction(file, change, lockOptions) {
  const filename = dbFor(file);
  if (active.has(filename)) {
    const apply = () => change(active.get(filename));
    return lockOptions ? withStateLock(file, apply, lockOptions) : apply();
  }
  const db = connect(filename);
  const tx = { db, originals: new Map(), pending: new Set(), firstWrites: new Set() };
  try {
    db.exec('BEGIN IMMEDIATE');
    active.set(filename, tx);
    const apply = () => {
      const result = change(tx);
      if (result?.then) throw new TypeError('State transactions must be synchronous');
      // Publish the final version of each mirror only after the whole change
      // succeeds. A thrown callback or terminated worker leaves no partial files.
      for (const dest of tx.pending) {
        const row = rowFor(db, dest);
        publish(tx, dest, JSON.parse(row.payload), row.revision);
      }
      db.exec('COMMIT');
      return result;
    };
    return lockOptions ? withStateLock(file, apply, lockOptions) : apply();
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* BEGIN may have failed */ }
    // Restore only mirrors we published. A displaced owner may not overwrite
    // a successor. A crash before COMMIT is also fenced by _hiveRevision.
    for (const [dest, { previous, published }] of tx.originals) {
      if (!published || stamp(dest) !== published) continue;
      withStateLock(dest, () => {
        if (stamp(dest) !== published) return;
        if (previous === null) fs.unlinkSync(dest);
        else writeTextAtomic(dest, previous);
      });
    }
    throw err;
  } finally {
    for (const [dest, { journal }] of tx.originals) {
      if (!journal) continue;
      try {
        if (stamp(dest + '.pending') === journal) fs.unlinkSync(dest + '.pending');
      } catch { /* A committed row always takes precedence over an old journal. */ }
    }
    active.delete(filename);
    db.close();
  }
}

// Retain the JSON lock at publication for older coordinators. Always obtain
// SQLite first, including when a mutation reaches a second store.
export function withStateTransaction(file, change, options) {
  if (!useSqlite()) return withStateLock(file, change, options);
  return transaction(file, () => change(), options ?? {});
}

export const stateTransaction = getPath => fn =>
  (...args) => withStateTransaction(getPath(), () => fn(...args));

const rowFor = (db, file) => db.prepare('SELECT * FROM state WHERE store=?').get(keyFor(file));

function save(db, file, value, mirrorStamp, revision = 1) {
  return db.prepare(`INSERT INTO state (store,revision,payload,mirror_stamp) VALUES (?,?,?,?)
    ON CONFLICT(store) DO UPDATE SET revision=state.revision+1,
    payload=excluded.payload, mirror_stamp=excluded.mirror_stamp RETURNING revision`)
    .get(keyFor(file), revision, JSON.stringify(value), mirrorStamp).revision;
}

function publish(tx, file, value, revision) {
  withStateLock(file, () => {
    assertStateLock(file);
    if (!tx.originals.has(file)) {
      const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
      const original = { previous };
      tx.originals.set(file, original);
      // No committed SQL row exists to fence an interrupted first publication.
      // Retain its before-image until COMMIT, including on first-use migration.
      if (tx.firstWrites.has(file)) {
        writeJsonAtomic(file + '.pending', { previous, revision });
        original.journal = stamp(file + '.pending');
      }
    }
    writeJsonAtomic(file, { ...stageDocument(value, stageOutput), _hiveRevision: revision });
    const published = stamp(file);
    tx.originals.get(file).published = published;
    tx.db.prepare('UPDATE state SET mirror_stamp=? WHERE store=?').run(published, keyFor(file));
  });
}

export function writeStore(file, data) {
  const value = stageDocument(data, stageInput);
  if (!useSqlite()) return withStateLock(file, () => writeJsonAtomic(file, {
    ...stageDocument(value, stageOutput), ...jsonStageBaseline(value),
  }));
  return transaction(file, tx => {
    if (!rowFor(tx.db, file)) tx.firstWrites.add(file);
    const revision = save(tx.db, file, value, null);
    tx.pending.add(file);
    return revision;
  });
}

function lookup(db, file) {
  const row = rowFor(db, file);
  if (!row) return null;
  const current = stamp(file);
  if (current && current !== row.mirror_stamp) return null;
  return row;
}

// Import a legacy file once. Unchanged reads use SQLite, including after a
// mirror is removed. Recognize direct edits to a current JSON mirror, while
// never letting an older revision or a read-only legacy directory win.
export function readStore(source, fallback = null, file = source) {
  if (source === file && path.dirname(file) === getConfigDir() && !fs.existsSync(source)) {
    source = resolveReadPath(path.basename(file));
  }
  if (!useSqlite()) {
    const raw = readStateJson(source, null, file);
    if (!raw) return fallback;
    const { _hiveStageBase, ...payload } = raw;
    const value = stageDocument(payload, stageInput, _hiveStageBase);
    if (source === file && _hiveStageBase &&
        JSON.stringify(jsonStageBaseline(value)._hiveStageBase) !== JSON.stringify(_hiveStageBase)) {
      // Repair the untouched half of a dual-format edit before another
      // client reads it. Recheck under the lock to avoid losing newer edits.
      return withStateLock(file, () => {
        const latest = readStateJson(file);
        if (!latest) return fallback;
        const { _hiveStageBase: baseline, ...body } = latest;
        const reconciled = stageDocument(body, stageInput, baseline);
        writeStore(file, reconciled);
        return reconciled;
      });
    }
    return value;
  }
  const filename = dbFor(file);
  const tx = active.get(filename);
  if (!tx && !fs.existsSync(filename) && !fs.existsSync(source)) return fallback;
  const db = tx?.db ?? connect(filename);
  try {
    const row = tx?.pending.has(file) ? rowFor(db, file) : lookup(db, file);
    if (row) return JSON.parse(row.payload);
    if (!fs.existsSync(source)) return fallback;
  } finally { if (!tx) db.close(); }
  return transaction(file, current => {
    const row = rowFor(current.db, file);
    let signature = stamp(file);
    if (row && (!signature || signature === row.mirror_stamp || source !== file)) return JSON.parse(row.payload);
    let raw = readStateJson(source, null, file);
    if (!row && source === file && raw?._hiveRevision && fs.existsSync(file + '.pending')) {
      const journal = readStateJson(file + '.pending');
      if (journal?.revision === raw._hiveRevision) {
        withStateLock(file, () => {
          if (journal.previous === null) fs.unlinkSync(file);
          else writeTextAtomic(file, journal.previous);
          fs.unlinkSync(file + '.pending');
        });
        raw = readStateJson(file);
        signature = stamp(file);
      }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      if (!row) return fallback;
      const value = JSON.parse(row.payload);
      if (!stamp(file)) publish(current, file, value, row.revision);
      return value;
    }
    const { _hiveRevision: revision, _hiveStageBase, ...payload } = raw;
    const committed = row && JSON.parse(row.payload);
    if (row && revision != null && revision !== row.revision) {
      publish(current, file, committed, row.revision);
      return committed;
    }
    const value = stageDocument(payload, stageInput, _hiveStageBase ?? committed);
    if (row && JSON.stringify(value) === row.payload) {
      current.db.prepare('UPDATE state SET mirror_stamp=? WHERE store=?').run(signature, keyFor(file));
      return committed;
    }
    if (!row) current.firstWrites.add(file);
    save(current.db, file, value, signature, Number.isSafeInteger(revision) && revision > 0 ? revision : 1);
    if (row && source === file && revision != null) current.pending.add(file);
    return value;
  });
}

export function stateRevision(file) {
  if (!useSqlite() || !fs.existsSync(dbFor(file))) return null;
  const tx = active.get(dbFor(file));
  const db = tx?.db ?? connect(dbFor(file));
  try { return rowFor(db, file)?.revision ?? 0; }
  finally { if (!tx) db.close(); }
}
