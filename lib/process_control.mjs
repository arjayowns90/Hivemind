import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

export const validPid = (pid) => Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff;

export function isPidAlive(pid) {
  if (!validPid(pid)) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    // Access denied is not evidence of death.
    return err.code !== 'ESRCH';
  }
  // A synchronous caller may itself be the parent that still needs to reap
  // this child. kill(pid, 0) also succeeds for a POSIX zombie.
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return stat[stat.lastIndexOf(')') + 2] !== 'Z';
    }
    if (process.platform === 'darwin') {
      return !execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], {
        encoding: 'utf8', timeout: 500, stdio: ['ignore', 'pipe', 'ignore'],
      }).trim().startsWith('Z');
    }
  } catch { /* keep the conservative result of the signal probe */ }
  return true;
}

// Worker runners start detached process groups on POSIX. Fall back to a
// single tracked PID for legacy workers that are not group leaders.
export function terminateWorker(pid) {
  if (!isPidAlive(pid)) return true;
  if (pid === 1 || pid === process.pid || pid === process.ppid) return false;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true, timeout: 4000,
      });
    } catch {
      try { process.kill(pid, 'SIGTERM'); } catch { /* verify below */ }
    }
  } else {
    try { process.kill(-pid, 'SIGKILL'); }
    catch { try { process.kill(pid, 'SIGKILL'); } catch { /* verify below */ } }
  }
  const until = Date.now() + 500;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  while (isPidAlive(pid)) {
    if (Date.now() >= until) return false;
    Atomics.wait(wait, 0, 0, 10);
  }
  return true;
}
