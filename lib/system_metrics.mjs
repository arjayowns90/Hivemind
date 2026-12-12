import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
export const METRICS_TTL_MS = 4500;
const unknown = () => ({ source: 'unknown', pct: null });

function memory(used, total, unitsPerGB) {
  if (!Number.isFinite(total) || !Number.isFinite(used) || total <= 0 || used < 0 || used > total) return unknown();
  return { source: 'measured', usedGB: used / unitsPerGB, totalGB: total / unitsPerGB, pct: used * 100 / total };
}

function cpuTimes(cpus) {
  return cpus.reduce((sum, { times }) => ({
    total: sum.total + Object.values(times).reduce((a, b) => a + b, 0),
    idle: sum.idle + times.idle, cores: sum.cores + 1,
  }), { total: 0, idle: 0, cores: 0 });
}

export function cpuDelta(previous, current) {
  if (!previous || !current || previous.cores !== current.cores) return unknown();
  const total = current.total - previous.total;
  const idle = current.idle - previous.idle;
  if (!Number.isFinite(total) || !Number.isFinite(idle) || total <= 0 || idle < 0 || idle > total) return unknown();
  return { source: 'measured', pct: 100 * (total - idle) / total };
}

export function parseNvidiaSmi(output) {
  const gpus = [];
  for (const line of String(output ?? '').split(/\r?\n/)) {
    // Split from the right. Quoted device names can themselves contain commas.
    const fields = line.split(',').map(x => x.trim());
    if (fields.length < 4) continue;
    const [used, total, utilization] = fields.splice(-3).map(x => x ? Number(x) : NaN);
    const name = fields.join(', ').replace(/^"|"$/g, '').trim();
    const vram = memory(used, total, 1024);
    if (!name || vram.source === 'unknown') continue;
    gpus.push({ name, ...vram, utilizationPct: utilization >= 0 && utilization <= 100 ? utilization : null });
  }
  return gpus;
}

async function queryGpus() {
  const { stdout } = await run('nvidia-smi', [
    '--query-gpu=name,memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits',
  ], { windowsHide: true, timeout: 1500, maxBuffer: 64 * 1024 });
  return stdout;
}

export function createMetricsSampler({ system = os, query = queryGpus, now = Date.now, wait = delay } = {}) {
  let previous, cached, pending;
  async function sample() {
    const devices = Promise.resolve().then(query).then(parseNvidiaSmi).catch(() => []);
    let cpu = unknown(), ram = unknown();
    try {
      if (!previous) {
        previous = cpuTimes(system.cpus());
        await wait(120);
      }
      const current = cpuTimes(system.cpus());
      cpu = cpuDelta(previous, current);
      previous = current;
    } catch { previous = null; }
    try {
      const total = system.totalmem();
      ram = memory(total - system.freemem(), total, 1024 ** 3);
    } catch { /* unsupported OS */ }
    const gpus = await devices;
    // The most saturated device is the useful one in a narrow sidebar.
    const gpu = gpus.reduce((best, item) => item.pct > (best?.pct ?? -1) ? item : best, null);
    cached = { sampledAt: now(), cpu, ram, gpu: gpu ?? unknown(), gpus };
    return cached;
  }
  return () => {
    if (cached && now() - cached.sampledAt < METRICS_TTL_MS) return Promise.resolve(cached);
    return pending ??= sample().finally(() => { pending = null; });
  };
}

export const getSystemMetrics = createMetricsSampler();
