// Synchronous, re-entrant transactions for the synchronous JSON stores.
// Never await inside a transaction. A protocol transition publishes its
// signal before locking the board. Board updates may take the attempts or
// usage locks, then roles. Queue and project registry updates stand alone.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { isPidAlive, validPid } from './process_control.mjs';

const held = new Map();
const wait = new Int32Array(new SharedArrayBuffer(4));
const lockPath = (file) => `${path.resolve(file)}.lock`;
const sharingViolation = (err) => process.platform === 'win32' &&
  ['EPERM', 'EACCES', 'EBUSY'].includes(err.code);

function inspect(lock) {
  let fd;
  try {
    fd = fs.openSync(lock, 'r');
    const raw = fs.readFileSync(fd, 'utf8');
    let pid;
    try { pid = JSON.parse(raw)?.pid; } catch { /* owner may still be writing */ }
    return { raw, pid, stat: fs.fstatSync(fd) };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function sameOwner(lock, owner) {
  const current = inspect(lock);
  return current && current.raw === owner.raw && current.stat.dev === owner.stat.dev &&
    current.stat.ino === owner.stat.ino && current.stat.mtimeMs === owner.stat.mtimeMs &&
    current.stat.birthtimeMs === owner.stat.birthtimeMs;
}

function recover(lock, owner, token, staleMs) {
  if (!owner) return;
  // Never evict a live PID based on age. Give a partially written record
  // a grace period in case its creator was descheduled just after O_EXCL.
  if (validPid(owner.pid) ? isPidAlive(owner.pid) : Date.now() - owner.stat.mtimeMs < staleMs) return;
  const dir = path.dirname(lock);
  const prefix = `${path.basename(lock)}.recover-`;
  const name = `${prefix}${process.pid}-${token}`;
  const intent = path.join(dir, name);
  fs.writeFileSync(intent, '', { flag: 'wx', mode: 0o600 });
  try {
    // Publish before checking competitors. A second recoverer must not
    // unlink a replacement lock between the ownership check and unlink.
    for (const other of fs.readdirSync(dir)) {
      if (!other.startsWith(prefix) || other === name) continue;
      const pid = Number(other.slice(prefix.length).split('-')[0]);
      if (!validPid(pid)) continue;
      if (isPidAlive(pid)) return;
      fs.rmSync(path.join(dir, other), { force: true });
    }
    if (sameOwner(lock, owner)) fs.unlinkSync(lock);
  } finally {
    fs.rmSync(intent, { force: true });
  }
}

// Called again immediately before rename so a displaced writer cannot
// publish a stale snapshot or delete a successor's lock.
export function assertStateLock(file) {
  const lock = lockPath(file);
  const owner = held.get(lock);
  if (owner && !sameOwner(lock, owner)) throw new Error(`${owner.label} lock expired. Retry the command.`);
}

export function withStateLock(file, change, {
  timeoutMs = 20_000, staleMs = 15_000, label = path.basename(file),
} = {}) {
  const lock = lockPath(file);
  if (held.has(lock)) return change();
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const token = randomBytes(12).toString('hex');
  const raw = JSON.stringify({ pid: process.pid, token, createdAt: Date.now() });
  const deadline = performance.now() + timeoutMs;
  let backoff = 2;
  for (;;) {
    try {
      // 'wx' = O_WRONLY | O_CREAT | O_EXCL on both Windows and POSIX.
      fs.writeFileSync(lock, raw, { flag: 'wx', mode: 0o600 });
      break;
    } catch (err) {
      // Windows can keep a just-unlinked file delete-pending until the
      // last inspector closes its handle. Retry both create and inspection
      // without inferring anything about the lock owner from a sharing error.
      if (err.code === 'EEXIST') {
        try {
          recover(lock, inspect(lock), token, staleMs);
        } catch (inspectionError) {
          if (!sharingViolation(inspectionError)) throw inspectionError;
        }
      } else if (!sharingViolation(err) || err.syscall !== 'open') throw err;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new Error(`${label} is busy. Retry the command.`);
      Atomics.wait(wait, 0, 0, Math.min(remaining, randomInt(1, backoff + 1)));
      backoff = Math.min(100, backoff * 2);
    }
  }
  const owner = { raw, stat: fs.statSync(lock), label };
  held.set(lock, owner);
  try {
    return change();
  } finally {
    held.delete(lock);
    if (sameOwner(lock, owner)) fs.unlinkSync(lock);
  }
}

// Resolve paths on each call, including for per-session config overrides.
export const stateTransaction = (getPath) => (fn) =>
  (...args) => withStateLock(getPath(), () => fn(...args));
