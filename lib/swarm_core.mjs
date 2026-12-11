import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  getAttemptTrailsPath,
  getProtocolReadPath,
  getProtocolWritePath,
  getSwarmStateReadPath,
  getSwarmStateWritePath,
  readJsonSafe,
  writeJsonAtomic,
} from './paths.mjs';
import { getProjectsSnapshot, parsePlanWave, readProjectPlanWave, saveBenchmarks } from './project_store.mjs';
import { activeWorkflowProjectId, atomicWriteJson, buildUsageSnapshot, loadActiveRolesConfig, providerQuotaBlock, readUsageState, syncPipelineConfigs } from './usage_core.mjs';

export const DEFAULT_SWARM_STATE_PATH = path.join(os.homedir(), '.gemini', 'config', 'hivemind', 'cli_swarm_state.json');
export const VALID_PROTOCOLS = new Set(['full_send', 'full_tilt', 'normal', 'wind_down', 'end_now']);
export const SWARM_PROTOCOLS = ['full_send', 'full_tilt', 'normal', 'wind_down', 'end_now'];
export const RUN_PROTOCOLS = ['full_send', 'full_tilt', 'normal'];
export const VALID_BEE_STATUSES = new Set(['working', 'queued', 'done', 'failed', 'stopped']);
export const PIPELINE_STAGE_KEYS = ['fastBuilder', 'autoEscalation', 'secondOpinion', 'queenSignOff'];
export const BRAIN_DIR = process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), '.gemini', 'antigravity', 'brain');

export function normalizeProtocol(proto) {
  const p = String(proto || '').toLowerCase().trim();
  if (p === 'full_tilt' || p === 'full_send') return 'full_send';
  if (p === 'normal') return 'normal';
  if (p === 'wind_down') return 'wind_down';
  if (p === 'end_now') return 'end_now';
  return 'full_send';
}

export function isRunProtocol(proto) {
  const norm = normalizeProtocol(proto);
  return norm === 'full_send' || norm === 'normal';
}

export function resolveSwarmDispatch(projectId, {
  state = readSwarmState(),
  usage = buildUsageSnapshot(Date.now(), { projectId, writeDefaults: false }),
} = {}) {
  const { swarmConfig: config, swarmRoles } = usage.rolesConfig;
  const queen = config.queen || usage.workflow.roles.queen;
  const coordinator = config.coordinator || queen;
  const protocol = state.protocol;
  const maxParallelWorkers = !isRunProtocol(protocol) ? 0 : protocol === 'normal' ? 1 : config.maxParallelWorkers;
  const working = (project) => (project?.bees || []).filter((bee) => bee.status === 'working' && bee.role !== 'queen').length;
  const activeWorkers = protocol === 'normal'
    ? Object.values(state.projects).reduce((total, project) => total + working(project), 0)
    : working(state.projects[projectId]);
  const checkModel = (id) => {
    const provider = usage.providers.find((entry) => entry.id === id);
    const reason = !provider ? 'MODEL_UNAVAILABLE'
      : provider.priority === 'SAVE' ? 'SAVE_LOCKED'
      : provider.installed === false ? 'CLI_NOT_INSTALLED'
      : providerQuotaBlock(provider, { hardCapPct: swarmRoles.hardQuotaCapPct, reservePct: Infinity, nowMs: usage.nowMs })?.reason ?? null;
    return { provider: id, ready: reason === null, reason };
  };
  return {
    ...config,
    protocol,
    configuredMaxParallelWorkers: config.maxParallelWorkers,
    maxParallelWorkers,
    availableWorkerSlots: Math.max(0, maxParallelWorkers - activeWorkers),
    coordinator: checkModel(coordinator),
    defaultWorker: config.worker || usage.workflow.roles.worker,
    worker: usage.routes.worker,
    verifier: config.autoReview ? usage.routes.review : null,
    queen: checkModel(queen),
    targetQualityScore: usage.workflow.targetQualityScore,
  };
}

export function getSwarmStatePath() {
  return getSwarmStateReadPath();
}

export function getSwarmStateWriteFilePath() {
  return getSwarmStateWritePath();
}

function readProtocolOverlay() {
  const j = readJsonSafe(getProtocolReadPath(), null);
  if (!j || typeof j !== 'object' || !VALID_PROTOCOLS.has(String(j.protocol || '').toLowerCase())) {
    return null;
  }
  const protocol = normalizeProtocol(j.protocol);
  const rawLast = String(j.lastRunProtocol || '').toLowerCase();
  const lastRunProtocol = VALID_PROTOCOLS.has(rawLast) && isRunProtocol(rawLast)
    ? normalizeProtocol(rawLast)
    : (isRunProtocol(protocol) ? protocol : 'full_send');
  return {
    protocol,
    lastRunProtocol,
    protocolUpdatedAt: j.protocolUpdatedAt || null,
    protocolReason: typeof j.protocolReason === 'string' ? j.protocolReason : '',
  };
}

function writeProtocolFile(proto) {
  const payload = {
    protocol: normalizeProtocol(proto.protocol),
    lastRunProtocol: isRunProtocol(proto.lastRunProtocol) ? normalizeProtocol(proto.lastRunProtocol) : 'full_send',
    protocolUpdatedAt: proto.protocolUpdatedAt || new Date().toISOString(),
    protocolReason: proto.protocolReason || '',
  };
  writeJsonAtomic(getProtocolWritePath(), payload);
  return payload;
}

const BRAIN_CACHE_TTL_MS = 15_000;
const brainScanCache = new Map();

export function detectActiveChatHive(brainDir = BRAIN_DIR) {
  if (process.env.HIVEMIND_TEST === '1' && brainDir === BRAIN_DIR) {
    return { enabled: false, conversationId: null };
  }
  const now = Date.now();
  const hit = brainScanCache.get(brainDir);
  if (hit && now - hit.at < BRAIN_CACHE_TTL_MS) {
    return hit.value;
  }
  const cacheAndReturn = (value) => {
    brainScanCache.set(brainDir, { at: now, value });
    return value;
  };
  try {
    const entries = fs.readdirSync(brainDir, { withFileTypes: true });
    const candidates = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const tPath = path.join(brainDir, ent.name, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const st = fs.statSync(tPath);
        candidates.push({ id: ent.name, dir: path.join(brainDir, ent.name), tPath, mtimeMs: st.mtimeMs });
      } catch { /* ignore */ }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const buf = Buffer.alloc(320);
    for (const c of candidates) {
      let head = '';
      try {
        const fd = fs.openSync(c.tPath, 'r');
        try {
          const n = fs.readSync(fd, buf, 0, buf.length, 0);
          head = buf.toString('utf8', 0, n);
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        continue;
      }
      if (!head.includes('"USER_EXPLICIT"')) continue;
      const swarmPath = path.join(c.dir, '.system_generated', 'swarm', 'swarm.json');
      return cacheAndReturn({ enabled: fs.existsSync(swarmPath), conversationId: c.id });
    }
    return cacheAndReturn({ enabled: false, conversationId: null });
  } catch {
    return cacheAndReturn({ enabled: false, conversationId: null });
  }
}

function slugifyProjectId(name) {
  const base = String(name || 'workspace')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'workspace';
}

function normalizeCanonicalPath(dir) {
  if (!dir || typeof dir !== 'string') return '';
  try {
    const resolved = path.resolve(dir.trim());
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  } catch {
    return '';
  }
}

function getExcludedDirSet() {
  const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  return new Set([
    normalizeCanonicalPath(pluginDir),
    normalizeCanonicalPath(os.homedir()),
    normalizeCanonicalPath(os.tmpdir()),
    normalizeCanonicalPath(path.join(os.homedir(), '.gemini')),
    normalizeCanonicalPath(path.join(os.homedir(), '.gemini', 'config')),
  ].filter(Boolean));
}

function isHardDeniedPath(dir) {
  const norm = normalizeCanonicalPath(dir);
  if (!norm) return true;
  const sl = norm.replace(/\\/g, '/');
  if (/(?:^|\/)(?:\.gemini|\.claude|\.codex|node_modules)(?:\/|$)/i.test(sl)) return true;
  if (/\/antigravity\/brain(?:\/|$)/i.test(sl)) return true;
  if (/(?:^|\/)(?:scratch)(?:\/|$)/i.test(sl)) return true;
  const base = path.basename(dir).toLowerCase();
  if (['hivemind', '.gemini', 'scratch', 'temp', 'tmp', 'appdata', 'local', 'roaming', 'node_modules'].includes(base)) return true;
  return false;
}

function isTempOrSystemContainerPath(dir) {
  const sl = normalizeCanonicalPath(dir).replace(/\\/g, '/');
  return /(?:^|\/)(?:appdata|localsettings|windows|program files|programdata)(?:\/|$)/i.test(sl) ||
    /(?:^|\/)(?:temp|tmp)(?:\/|$)/i.test(sl);
}

function isExcludedWorkspaceDir(dir, excluded) {
  const norm = normalizeCanonicalPath(dir);
  if (!norm) return true;
  if (excluded.has(norm)) return true;
  const parsed = path.parse(dir);
  if (norm === normalizeCanonicalPath(parsed.root)) return true;
  if (isHardDeniedPath(dir)) return true;
  return false;
}

function isPoisonedProjectEntry(pid, proj) {
  const idLow = String(pid || '').toLowerCase();
  const nameLow = String(proj?.name || '').toLowerCase();
  if (['scratch', 'temp', 'tmp', 'hivemind', '.gemini', 'appdata', 'node_modules'].includes(idLow)) return true;
  if (['scratch', 'temp', 'tmp', 'hivemind', '.gemini', 'appdata', 'node_modules'].includes(nameLow)) return true;
  if (proj?.path && isHardDeniedPath(proj.path)) return true;
  if (proj?.path && isTempOrSystemContainerPath(proj.path) && !hasWorkspaceRootMarker(proj.path)) return true;
  return false;
}

function hasWorkspaceRootMarker(dir) {
  try {
    if (fs.existsSync(path.join(dir, 'ProjectSettings', 'ProjectSettings.asset'))) return true;
    if (fs.existsSync(path.join(dir, '.git'))) return true;
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (String(pkg?.name || '').toLowerCase() !== 'hivemind') return true;
      } catch {
        return true;
      }
    }
    if (fs.existsSync(path.join(dir, 'Cargo.toml'))) return true;
    if (fs.existsSync(path.join(dir, 'pyproject.toml'))) return true;
    if (fs.existsSync(path.join(dir, 'go.mod'))) return true;
    if (fs.existsSync(path.join(dir, 'hive.md'))) return true;
  } catch { /* ignore */ }
  return false;
}

export function inspectWorkspaceDir(startDir, { requireRootMarker = false } = {}) {
  if (!startDir || typeof startDir !== 'string' || !startDir.trim()) return null;
  const excluded = getExcludedDirSet();
  let cur;
  try {
    cur = path.resolve(startDir.trim());
    if (fs.existsSync(cur) && fs.statSync(cur).isFile()) {
      cur = path.dirname(cur);
    }
  } catch {
    return null;
  }
  if (isExcludedWorkspaceDir(cur, excluded)) return null;

  let rootDir = null;
  let probe = cur;
  for (let depth = 0; depth < 8; depth++) {
    if (isExcludedWorkspaceDir(probe, excluded)) break;
    if (hasWorkspaceRootMarker(probe)) {
      rootDir = probe;
      break;
    }
    const parent = path.dirname(probe);
    if (!parent || parent === probe) break;
    probe = parent;
  }

  if (!rootDir) {
    if (requireRootMarker || isTempOrSystemContainerPath(cur)) return null;
    rootDir = cur;
  }

  if (isExcludedWorkspaceDir(rootDir, excluded)) return null;
  const folder = path.basename(rootDir);
  if (!folder) return null;

  let friendlyName = folder;
  try {
    const projectSettingsAsset = path.join(rootDir, 'ProjectSettings', 'ProjectSettings.asset');
    if (fs.existsSync(projectSettingsAsset)) {
      const text = fs.readFileSync(projectSettingsAsset, 'utf8');
      const m = text.match(/^\s*productName:\s*(.+?)\s*$/m);
      if (m && m[1]) {
        const candidate = m[1].replace(/^['"]|['"]$/g, '').trim();
        if (candidate) friendlyName = candidate;
      }
    } else {
      const pkgPath = path.join(rootDir, 'package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const candidate = String(pkg?.displayName || pkg?.name || '').trim();
        if (candidate && candidate.toLowerCase() !== 'hivemind') friendlyName = candidate;
      } else {
        const cargoPath = path.join(rootDir, 'Cargo.toml');
        if (fs.existsSync(cargoPath)) {
          const text = fs.readFileSync(cargoPath, 'utf8');
          const m = text.match(/\[package\][\s\S]*?^\s*name\s*=\s*["']([^"']+)["']/m);
          if (m && m[1]) friendlyName = m[1].trim();
        } else {
          const pyPath = path.join(rootDir, 'pyproject.toml');
          if (fs.existsSync(pyPath)) {
            const text = fs.readFileSync(pyPath, 'utf8');
            const m = text.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
            if (m && m[1]) friendlyName = m[1].trim();
          }
        }
      }
    }
  } catch { /* ignore unreadable metadata */ }

  return {
    id: slugifyProjectId(friendlyName || folder),
    name: friendlyName || folder,
    folder,
    path: rootDir,
  };
}

function inferWorkspaceFromBees(bees) {
  if (!Array.isArray(bees) || bees.length === 0) return null;
  const seenDirs = new Set();
  for (const b of bees) {
    const candidates = [
      b?.workspaceDir,
      b?.cwd,
      b?.log ? path.dirname(b.log) : null,
      ...(Array.isArray(b?.proofImages) ? b.proofImages.map((p) => path.dirname(p)) : []),
    ].filter((c) => typeof c === 'string' && c.trim().length > 0);
    for (const dir of candidates) {
      const norm = normalizeCanonicalPath(dir);
      if (!norm || seenDirs.has(norm)) continue;
      seenDirs.add(norm);
      const detected = inspectWorkspaceDir(dir, { requireRootMarker: true });
      if (detected) return detected;
    }
  }
  return null;
}

export function detectWorkspaceProject(cwd = process.cwd()) {
  if (process.env.HIVEMIND_PROJECT_NAME) {
    const name = String(process.env.HIVEMIND_PROJECT_NAME).trim();
    const rawPath = process.env.HIVEMIND_WORKSPACE_DIR || process.env.ANTIGRAVITY_WORKSPACE || cwd || '';
    const folder = rawPath ? path.basename(path.resolve(rawPath)) : '';
    if (name && !isHardDeniedPath(rawPath || name)) return { id: slugifyProjectId(name), name, folder, path: rawPath };
  }

  const candidates = [
    process.env.HIVEMIND_WORKSPACE_DIR,
    process.env.ANTIGRAVITY_WORKSPACE,
    process.env.ANTIGRAVITY_WORKSPACE_DIR,
    cwd,
    process.env.INIT_CWD,
  ];
  for (const dir of candidates) {
    const info = inspectWorkspaceDir(dir);
    if (info) return info;
  }

  return { id: 'workspace', name: 'Workspace', folder: '', path: '' };
}

function defaultProjectSlice(name = 'Workspace', projectPath = '', now = new Date().toISOString(), folder = '') {
  return {
    id: slugifyProjectId(name),
    name,
    folder: folder || (projectPath ? path.basename(path.resolve(projectPath)) : ''),
    path: projectPath,
    benchmarks: '',
    createdAt: now,
    lastActiveAt: now,
    lastUsedAt: now,
    header: {
      title: `${name} — Active Workspace`,
      subtitle: 'Multi-Model Parallel Swarm',
      badge: 'Standby',
    },
    pipeline: {
      stage: 'build',
      autoChain: true,
      activeSkill: 'full-send',
      round: 1,
      note: 'Build & Fast Self-Loop (<=5 tries to >=9/10; >5 => Escalate) -> Independent Review >=9/10 -> Verify & Ship',
    },
    council: {
      round: 0,
      status: 'standby',
      delegates: [],
      blockers: 0,
      shoulds: 0,
      nits: 0,
      updatedAt: null,
    },
    solLoop: {
      round: 0,
      maxRounds: 5,
      targetScore: 9,
      escalateTo: 'gpt-6.2-astra',
      activeRunner: 'gpt-6.2-sol',
      solScore: null,
      carbonScore: null,
      neonScore: null,
      neonSignoff: 'pending',
      escalatedToAstra: false,
      status: 'standby',
      openFindings: 0,
      summary: 'Fast self-loop (<=5 tries to >=9/10; >5 => escalate) -> Review Council score -> independent >=9/10 sign-off.',
      updatedAt: null,
    },
    queenLastSummary: 'Ready for wave sign-off.',
    queenLastReviewedAt: null,
    bees: [],
    updatedAt: now,
  };
}

function syncActiveProjectIntoMap(state, { touchActivity = true } = {}) {
  const pid = state.activeProjectId || 'workspace';
  if (!state.projects || typeof state.projects !== 'object') state.projects = {};
  const existing = state.projects[pid] || defaultProjectSlice(pid, '', state.updatedAt);
  const prevLastActive = existing.lastActiveAt || existing.createdAt || existing.lastUsedAt || existing.updatedAt || state.updatedAt;
  state.projects[pid] = {
    ...existing,
    id: pid,
    name: existing.name || pid,
    folder: existing.folder || (existing.path ? path.basename(path.resolve(existing.path)) : ''),
    path: existing.path || '',
    benchmarks: typeof existing.benchmarks === 'string' ? existing.benchmarks : '',
    lastActiveAt: touchActivity ? state.updatedAt : prevLastActive,
    lastUsedAt: existing.lastUsedAt || prevLastActive,
    header: state.header,
    pipeline: state.pipeline,
    council: state.council,
    solLoop: state.solLoop,
    queenLastSummary: state.queenLastSummary,
    queenLastReviewedAt: state.queenLastReviewedAt,
    bees: Array.isArray(state.bees) ? state.bees : [],
    updatedAt: touchActivity ? state.updatedAt : (existing.updatedAt || prevLastActive),
  };
}

export function defaultSwarmState() {
  const now = new Date().toISOString();
  const detected = detectWorkspaceProject();
  const slice = defaultProjectSlice(detected.name, detected.path, now);
  return {
    version: 4,
    protocol: 'full_send',
    lastRunProtocol: 'full_send',
    protocolUpdatedAt: now,
    protocolReason: '',
    activeProjectId: slice.id,
    projects: { [slice.id]: slice },
    header: slice.header,
    pipeline: slice.pipeline,
    council: slice.council,
    solLoop: slice.solLoop,
    queenLastSummary: slice.queenLastSummary,
    queenLastReviewedAt: slice.queenLastReviewedAt,
    bees: slice.bees,
    updatedAt: now,
  };
}

function applyProtocolOverlayToState(merged) {
  const overlay = readProtocolOverlay();
  if (overlay) {
    merged.protocol = overlay.protocol;
    merged.lastRunProtocol = overlay.lastRunProtocol;
    merged.protocolUpdatedAt = overlay.protocolUpdatedAt || merged.protocolUpdatedAt;
    merged.protocolReason = overlay.protocolReason ?? merged.protocolReason ?? '';
  } else {
    merged.protocol = normalizeProtocol(merged.protocol);
    merged.lastRunProtocol = isRunProtocol(merged.lastRunProtocol)
      ? normalizeProtocol(merged.lastRunProtocol)
      : (isRunProtocol(merged.protocol) ? merged.protocol : 'full_send');
    merged.protocolReason = typeof merged.protocolReason === 'string' ? merged.protocolReason : '';
  }
  return merged;
}

export function readSwarmState({ writeDefaults = true } = {}) {
  const readPath = getSwarmStatePath();
  const writePath = getSwarmStateWriteFilePath();
  const def = defaultSwarmState();
  try {
    if (fs.existsSync(readPath)) {
      const parsed = JSON.parse(fs.readFileSync(readPath, 'utf8').replace(/^\uFEFF/, ''));
      const activeId = (typeof parsed.activeProjectId === 'string' && parsed.activeProjectId.trim())
        ? parsed.activeProjectId.trim()
        : def.activeProjectId;

      const projects = {};
      if (parsed.projects && typeof parsed.projects === 'object') {
        for (const [id, proj] of Object.entries(parsed.projects)) {
          if (!proj || typeof proj !== 'object') continue;
          const baseSlice = defaultProjectSlice(proj.name || id, proj.path || '');
          const stableActiveAt = proj.lastActiveAt || proj.createdAt || proj.lastUsedAt || proj.updatedAt || baseSlice.lastActiveAt;
          projects[id] = {
            ...baseSlice,
            ...proj,
            id,
            name: String(proj.name || id),
            path: String(proj.path || ''),
            lastActiveAt: stableActiveAt,
            header: { ...baseSlice.header, ...(proj.header || {}) },
            pipeline: { ...baseSlice.pipeline, ...(proj.pipeline || {}) },
            council: {
              ...baseSlice.council,
              ...(proj.council || {}),
              delegates: Array.isArray(proj.council?.delegates) && proj.council.delegates.length > 0
                ? proj.council.delegates
                : baseSlice.council.delegates,
            },
            solLoop: { ...baseSlice.solLoop, ...(proj.solLoop || {}) },
            bees: Array.isArray(proj.bees) ? proj.bees : [],
          };
        }
      }

      const resolvedActiveId = projects[activeId] ? activeId : (Object.keys(projects)[0] || def.activeProjectId);
      const baseForActive = projects[resolvedActiveId] || def.projects[def.activeProjectId];

      const merged = {
        ...def,
        ...parsed,
        version: def.version,
        protocol: normalizeProtocol(parsed.protocol),
        activeProjectId: resolvedActiveId,
        projects,
        header: { ...baseForActive.header, ...(parsed.header || {}) },
        pipeline: { ...baseForActive.pipeline, ...(parsed.pipeline || {}) },
        council: {
          ...baseForActive.council,
          ...(parsed.council || {}),
          delegates: Array.isArray(parsed.council?.delegates) && parsed.council.delegates.length > 0
            ? parsed.council.delegates
            : baseForActive.council.delegates,
        },
        solLoop: { ...baseForActive.solLoop, ...(parsed.solLoop || {}) },
        queenLastSummary: parsed.queenLastSummary !== undefined ? parsed.queenLastSummary : baseForActive.queenLastSummary,
        queenLastReviewedAt: parsed.queenLastReviewedAt !== undefined ? parsed.queenLastReviewedAt : baseForActive.queenLastReviewedAt,
        bees: Array.isArray(parsed.bees) ? parsed.bees : baseForActive.bees,
      };
      if (!merged.projects[resolvedActiveId]) {
        merged.projects[resolvedActiveId] = { ...baseForActive, id: resolvedActiveId };
      }
      syncActiveProjectIntoMap(merged, { touchActivity: false });

      const mergeSliceIntoTarget = (srcProj, dstProj) => {
        const dstHadBees = Array.isArray(dstProj.bees) && dstProj.bees.length > 0;
        dstProj.bees = Array.isArray(dstProj.bees) ? dstProj.bees : [];
        const existingBeeIds = new Set(dstProj.bees.map((b) => b.id));
        for (const b of (srcProj.bees || [])) {
          if (b && b.id && !existingBeeIds.has(b.id)) {
            dstProj.bees.push(b);
            existingBeeIds.add(b.id);
          }
        }
        if (Array.isArray(srcProj.boardMessages) && srcProj.boardMessages.length > 0) {
          dstProj.boardMessages = Array.isArray(dstProj.boardMessages) ? dstProj.boardMessages : [];
          const seenMsg = new Set(dstProj.boardMessages.map((m) => `${m?.seq || ''}:${m?.text || ''}`));
          for (const m of srcProj.boardMessages) {
            const k = `${m?.seq || ''}:${m?.text || ''}`;
            if (m && !seenMsg.has(k)) {
              dstProj.boardMessages.push(m);
              seenMsg.add(k);
            }
          }
        }
        if (!dstHadBees && Array.isArray(srcProj.bees) && srcProj.bees.length > 0) {
          if (srcProj.header?.title && !/^(?:Scratch|Workspace)\b/i.test(srcProj.header.title)) {
            dstProj.header = { ...dstProj.header, ...srcProj.header };
          }
          if (srcProj.pipeline) dstProj.pipeline = { ...dstProj.pipeline, ...srcProj.pipeline };
          if (srcProj.council) dstProj.council = { ...dstProj.council, ...srcProj.council };
          if (srcProj.solLoop) dstProj.solLoop = { ...dstProj.solLoop, ...srcProj.solLoop };
          if (srcProj.queenLastSummary && srcProj.queenLastSummary !== 'Ready for wave sign-off.') {
            dstProj.queenLastSummary = srcProj.queenLastSummary;
          }
          if (srcProj.queenLastReviewedAt) dstProj.queenLastReviewedAt = srcProj.queenLastReviewedAt;
        }
        const srcTs = Date.parse(srcProj.lastActiveAt || srcProj.updatedAt || srcProj.createdAt || 0) || 0;
        const dstTs = Date.parse(dstProj.lastActiveAt || dstProj.updatedAt || dstProj.createdAt || 0) || 0;
        if (srcTs > dstTs) dstProj.lastActiveAt = new Date(srcTs).toISOString();
      };

      let migratedPoisoned = false;
      for (const [pid, proj] of Object.entries({ ...merged.projects })) {
        if (!proj) continue;
        const poisoned = isPoisonedProjectEntry(pid, proj);
        const needsInfer = poisoned || (!proj.path && (pid === 'workspace' || proj.name === 'Workspace'));
        if (!needsInfer) continue;

        const hasBees = Array.isArray(proj.bees) && proj.bees.length > 0;
        if (poisoned && !hasBees) {
          delete merged.projects[pid];
          migratedPoisoned = true;
          continue;
        }

        const inferred = inferWorkspaceFromBees(proj.bees) ||
          inspectWorkspaceDir(process.env.ANTIGRAVITY_WORKSPACE || process.env.HIVEMIND_WORKSPACE_DIR || '');
        if (inferred) {
          const normTarget = normalizeCanonicalPath(inferred.path);
          const dupEntry = Object.entries(merged.projects).find(
            ([otherId, other]) => otherId !== pid && !isPoisonedProjectEntry(otherId, other) &&
              (normalizeCanonicalPath(other?.path) === normTarget || otherId === inferred.id),
          );
          if (dupEntry) {
            const [dupId, dupProj] = dupEntry;
            mergeSliceIntoTarget(proj, dupProj);
            delete merged.projects[pid];
            if (merged.activeProjectId === pid) merged.activeProjectId = dupId;
            migratedPoisoned = true;
          } else {
            const targetId = merged.projects[inferred.id] && inferred.id !== pid ? pid : inferred.id;
            const upgraded = {
              ...proj,
              id: targetId,
              name: inferred.name,
              folder: inferred.folder,
              path: inferred.path,
            };
            if (targetId !== pid) {
              delete merged.projects[pid];
              merged.projects[targetId] = upgraded;
              if (merged.activeProjectId === pid) merged.activeProjectId = targetId;
            } else {
              merged.projects[pid] = upgraded;
            }
            if (poisoned) migratedPoisoned = true;
          }
        } else if (poisoned) {
          const realEntries = Object.entries(merged.projects)
            .filter(([otherId, other]) => otherId !== pid && other && !isPoisonedProjectEntry(otherId, other));
          const preferredReal = realEntries.find(([otherId]) => otherId === merged.activeProjectId) ||
            realEntries.find(([, other]) => Boolean(other.path)) ||
            realEntries[0];
          if (preferredReal) {
            const [realId, realProj] = preferredReal;
            mergeSliceIntoTarget(proj, realProj);
            delete merged.projects[pid];
            if (merged.activeProjectId === pid) merged.activeProjectId = realId;
          } else {
            const neutral = { ...proj, id: 'workspace', name: 'Workspace', folder: '', path: '' };
            delete merged.projects[pid];
            merged.projects.workspace = neutral;
            if (merged.activeProjectId === pid) merged.activeProjectId = 'workspace';
          }
          migratedPoisoned = true;
        }
      }

      if (!merged.projects[merged.activeProjectId]) {
        const nextId = Object.keys(merged.projects)[0] || 'workspace';
        merged.activeProjectId = nextId;
      }
      const activeSlice = merged.projects[merged.activeProjectId];
      if (activeSlice) {
        merged.header = activeSlice.header;
        merged.pipeline = activeSlice.pipeline;
        merged.council = activeSlice.council;
        merged.solLoop = activeSlice.solLoop;
        merged.queenLastSummary = activeSlice.queenLastSummary;
        merged.queenLastReviewedAt = activeSlice.queenLastReviewedAt;
        merged.bees = Array.isArray(activeSlice.bees) ? activeSlice.bees : [];
      }

      // Authoritatively overlay dedicated protocol.json so concurrent worker upserts NEVER revert end_now / wind_down
      applyProtocolOverlayToState(merged);

      if (migratedPoisoned && writeDefaults) {
        try { atomicWriteJson(writePath, merged); } catch { /* read-only fallback */ }
      }
      return merged;
    }
  } catch {
    // rewrite clean default (preserving protocol.json overlay!)
  }
  applyProtocolOverlayToState(def);
  return writeDefaults ? atomicWriteJson(writePath, def) : def;
}

export function writeSwarmState(state, { touchActivity = true } = {}) {
  const previousProjectId = activeWorkflowProjectId();
  state.updatedAt = new Date().toISOString();
  syncActiveProjectIntoMap(state, { touchActivity });
  // Never overwrite protocol.json from worker state updates; always keep protocol overlay authoritative
  applyProtocolOverlayToState(state);
  const saved = atomicWriteJson(getSwarmStateWriteFilePath(), state);
  if (state.activeProjectId !== previousProjectId) syncPipelineConfigs();
  return saved;
}

export function switchProject(projectId) {
  const id = String(projectId || '').trim();
  const state = readSwarmState();
  if (!state.projects[id]) {
    throw new Error(`Unknown project "${id}". Valid: ${Object.keys(state.projects).join(', ')}`);
  }
  syncActiveProjectIntoMap(state, { touchActivity: false });
  const target = state.projects[id];
  state.activeProjectId = id;
  state.header = target.header;
  state.pipeline = target.pipeline;
  state.council = target.council;
  state.solLoop = target.solLoop;
  state.queenLastSummary = target.queenLastSummary;
  state.queenLastReviewedAt = target.queenLastReviewedAt;
  state.bees = Array.isArray(target.bees) ? target.bees : [];
  return writeSwarmState(state, { touchActivity: false });
}

export function registerWorkspaceProject(cwdOrDir = null, { activate = true } = {}) {
  const candidates = [
    cwdOrDir,
    process.env.HIVEMIND_WORKSPACE_DIR,
    process.env.ANTIGRAVITY_WORKSPACE,
    process.env.ANTIGRAVITY_WORKSPACE_DIR,
    process.cwd(),
    process.env.INIT_CWD,
  ];
  let detected = null;
  for (const c of candidates) {
    const info = inspectWorkspaceDir(c);
    if (info) {
      detected = info;
      break;
    }
  }
  if (!detected) return null;

  const state = readSwarmState();
  syncActiveProjectIntoMap(state, { touchActivity: false });
  const now = new Date().toISOString();
  const targetNorm = normalizeCanonicalPath(detected.path);

  let matchedId = Object.keys(state.projects).find(
    (pid) => normalizeCanonicalPath(state.projects[pid]?.path) === targetNorm,
  );

  if (!matchedId && state.projects.workspace && !state.projects.workspace.path) {
    const ws = state.projects.workspace;
    const beesCount = Array.isArray(ws.bees) ? ws.bees.length : 0;
    const inferredWs = inferWorkspaceFromBees(ws.bees);
    const sameAsWs = inferredWs && normalizeCanonicalPath(inferredWs.path) === targetNorm;
    if (beesCount === 0 || sameAsWs) {
      const nextId = state.projects[detected.id] ? 'workspace' : detected.id;
      const upgraded = {
        ...ws,
        id: nextId,
        name: detected.name,
        folder: detected.folder,
        path: detected.path,
        lastUsedAt: now,
      };
      if (beesCount === 0 && upgraded.header?.title === 'Workspace — Active Workspace') {
        upgraded.header = { ...upgraded.header, title: `${detected.name} — Active Workspace` };
      }
      if (nextId !== 'workspace') {
        delete state.projects.workspace;
        state.projects[nextId] = upgraded;
        if (state.activeProjectId === 'workspace') state.activeProjectId = nextId;
      } else {
        state.projects.workspace = upgraded;
      }
      matchedId = nextId;
    }
  }

  let created = false;
  if (matchedId) {
    const existing = state.projects[matchedId];
    existing.name = detected.name || existing.name;
    existing.folder = detected.folder || existing.folder;
    existing.path = detected.path || existing.path;
    if (!existing.lastActiveAt) existing.lastActiveAt = existing.createdAt || existing.lastUsedAt || existing.updatedAt || now;
  } else {
    let id = detected.id;
    let suffix = 2;
    while (state.projects[id]) {
      id = `${detected.id}-${suffix++}`;
    }
    const slice = defaultProjectSlice(detected.name, detected.path, now, detected.folder);
    slice.id = id;
    state.projects[id] = slice;
    matchedId = id;
    created = true;
  }

  if (activate && state.activeProjectId !== matchedId) {
    const target = state.projects[matchedId];
    state.activeProjectId = matchedId;
    state.header = target.header;
    state.pipeline = target.pipeline;
    state.council = target.council;
    state.solLoop = target.solLoop;
    state.queenLastSummary = target.queenLastSummary;
    state.queenLastReviewedAt = target.queenLastReviewedAt;
    state.bees = Array.isArray(target.bees) ? target.bees : [];
  } else if (state.activeProjectId === matchedId) {
    const target = state.projects[matchedId];
    state.header = target.header;
  }

  writeSwarmState(state, { touchActivity: created });
  return { project: state.projects[matchedId], created, activated: state.activeProjectId === matchedId, state };
}

export function addProject({ name, path: projectPath = '' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Project name is required.');
  const state = readSwarmState();
  syncActiveProjectIntoMap(state);

  let id = slugifyProjectId(cleanName);
  let suffix = 2;
  while (state.projects[id]) {
    id = `${slugifyProjectId(cleanName)}-${suffix++}`;
  }
  const now = new Date().toISOString();
  const slice = defaultProjectSlice(cleanName, String(projectPath || '').trim(), now);
  slice.id = id;
  state.projects[id] = slice;
  state.activeProjectId = id;
  state.header = slice.header;
  state.pipeline = slice.pipeline;
  state.council = slice.council;
  state.solLoop = slice.solLoop;
  state.queenLastSummary = slice.queenLastSummary;
  state.queenLastReviewedAt = slice.queenLastReviewedAt;
  state.bees = slice.bees;
  writeSwarmState(state);
  return { project: slice, state };
}

export function setProjectBenchmarks(projectId, benchmarks, { persistHive = false } = {}) {
  const state = readSwarmState();
  const id = projectId || state.activeProjectId;
  if (!Object.hasOwn(state.projects, id)) throw new Error(`Unknown project "${id}".`);
  const project = state.projects[id];
  const folder = project.path || '';
  if (persistHive && folder) saveBenchmarks(folder, benchmarks);
  project.benchmarks = String(benchmarks ?? '').trim();
  writeSwarmState(state, { touchActivity: false });
  return { projectId: id, benchmarks: project.benchmarks, path: folder, state };
}

export function setSwarmHeader({ title, subtitle, badge }) {
  const state = readSwarmState();
  if (title !== undefined) state.header.title = String(title);
  if (subtitle !== undefined) state.header.subtitle = String(subtitle);
  if (badge !== undefined) state.header.badge = String(badge);
  return writeSwarmState(state);
}

export function updatePipelineStage(patch) {
  const state = readSwarmState();
  state.pipeline = { ...state.pipeline, ...patch };
  return writeSwarmState(state);
}

export function updateCouncilState(patch) {
  const state = readSwarmState();
  const now = new Date().toISOString();
  state.council = { ...state.council, ...patch, updatedAt: now };
  return writeSwarmState(state);
}

function projectStateSlice(state, projectId) {
  if (!projectId || projectId === state.activeProjectId) return state;
  if (!Object.hasOwn(state.projects, projectId)) throw new Error('Worker project no longer exists');
  return state.projects[projectId];
}

export function updateSolLoopState(patch, projectId) {
  const state = readSwarmState();
  const project = projectStateSlice(state, projectId);
  const now = new Date().toISOString();
  project.solLoop = { ...project.solLoop, ...patch, updatedAt: now };
  if (project !== state) project.lastActiveAt = now;
  return writeSwarmState(state, { touchActivity: project === state });
}

function inferCouncilProviderFromModel(modelId) {
  const low = String(modelId || '').toLowerCase().trim();
  if (!low) return '';
  if (low === 'gemini_carbon' || low.includes('carbon')) return 'gemini_carbon';
  if (low === 'gemini' || low.includes('neon') || low.includes('gemini')) return 'gemini';
  if (low === 'fable' || low.includes('fable')) return 'fable';
  if (low === 'gclaude' || low.includes('google claude')) return 'gclaude';
  if (low === 'claude' || low.includes('opus') || low.includes('sonnet') || low.includes('claude')) return 'claude';
  if (low === 'codex_sol' || low.includes('sol')) return 'codex_sol';
  if (low === 'codex' || low.includes('astra') || low.includes('codex') || low.includes('gpt')) return 'codex';
  return '';
}

function inferCouncilNameFromModel(modelId, provider) {
  const raw = String(modelId || '').trim();
  const low = raw.toLowerCase();
  const pLow = String(provider || '').toLowerCase();
  const isSlug = !raw || /^[a-z0-9._:-]+$/.test(raw);
  if (low === 'gemini_carbon' || (pLow === 'gemini_carbon' && isSlug)) return 'Gemini 4 Carbon';
  if (low === 'gemini' || (pLow === 'gemini' && isSlug)) return 'Gemini 4 Neon';
  if (low === 'claude' || (pLow === 'claude' && isSlug)) return 'Claude Opus 5.5';
  if (low === 'codex' || (pLow === 'codex' && isSlug)) return 'GPT-6.2-Astra';
  if (low === 'codex_sol' || (pLow === 'codex_sol' && isSlug)) return 'GPT-6.2-Sol';
  if (low === 'fable' || (pLow === 'fable' && isSlug)) return 'Fable 5.2';
  if (low === 'gclaude' || (pLow === 'gclaude' && isSlug)) return 'Google Claude';
  return raw || provider || 'Reviewer';
}

function normalizeCouncilVerdict(rawVerdict, score) {
  const v = String(rawVerdict || '').toLowerCase().trim();
  if (v === 'approve' || v === 'approved') return 'approved';
  if (v === 'pass' || v === 'passed' || v === 'clear' || v === 'cleared') return 'pass';
  if (['rework', 'reject', 'rejected', 'deny', 'denied', 'bounce', 'fail', 'failed'].includes(v)) return 'rework';
  if (v === 'unscored' || v === 'not_reviewed') return 'unscored';
  if (v === 'pending') return 'pending';
  if (Number.isFinite(score)) return score >= 9 ? 'approved' : 'rework';
  return 'pending';
}

function normalizeCouncilReviewEntry(entry, fallbackTs = null) {
  if (!entry || typeof entry !== 'object') return null;
  const rawModel = String(entry.model || entry.modelId || entry.provider || entry.name || '').trim();
  const provider = String(entry.provider || inferCouncilProviderFromModel(rawModel) || '').trim();
  const model = rawModel || provider;
  if (!model && !entry.name) return null;
  const name = String(entry.name || inferCouncilNameFromModel(model, provider)).trim();
  const rawScore = entry.score !== undefined && entry.score !== null && entry.score !== '' ? Number(entry.score) : null;
  const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 10 ? Math.round(rawScore * 10) / 10 : null;
  const verdict = normalizeCouncilVerdict(entry.verdict || entry.status, score);
  const summary = String(entry.summary || entry.note || '').trim();
  let blockers = [];
  if (Array.isArray(entry.blockers)) {
    blockers = entry.blockers.map((b) => String(b || '').trim()).filter(Boolean);
  } else if (typeof entry.blockers === 'string' && entry.blockers.trim()) {
    blockers = entry.blockers.split(/[;\n]+/).map((b) => b.trim()).filter(Boolean);
  } else if (Number.isFinite(Number(entry.blockers)) && Number(entry.blockers) > 0) {
    blockers = [`${Math.trunc(Number(entry.blockers))} blocker(s)`];
  }
  const ts = entry.ts || entry.at || entry.updatedAt || fallbackTs || new Date().toISOString();
  return { model, provider, name, score, verdict, summary, blockers, ts };
}

function mergeCouncilReviewsList(baseList, incomingList, fallbackTs = null) {
  const out = [];
  const upsertOne = (raw) => {
    const norm = normalizeCouncilReviewEntry(raw, fallbackTs);
    if (!norm) return;
    const idx = out.findIndex((x) =>
      (norm.provider && x.provider && x.provider.toLowerCase() === norm.provider.toLowerCase()) ||
      (norm.model && x.model && x.model.toLowerCase() === norm.model.toLowerCase()) ||
      (norm.name && x.name && x.name.toLowerCase() === norm.name.toLowerCase()),
    );
    if (idx >= 0) {
      out[idx] = {
        ...out[idx],
        ...norm,
        score: norm.score !== null ? norm.score : out[idx].score,
        summary: norm.summary || out[idx].summary,
        blockers: norm.blockers.length > 0 ? norm.blockers : out[idx].blockers,
      };
    } else {
      out.push(norm);
    }
  };
  if (Array.isArray(baseList)) baseList.forEach(upsertOne);
  if (Array.isArray(incomingList)) incomingList.forEach(upsertOne);
  return out;
}

export function computeCouncilAvgScore(reviews, fallbackCarbonScore = null) {
  const scores = (Array.isArray(reviews) ? reviews : [])
    .map((r) => (r && r.score !== null && r.score !== undefined ? Number(r.score) : NaN))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
  if (scores.length > 0) {
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    return Math.round(avg * 10) / 10;
  }
  if (fallbackCarbonScore !== null && fallbackCarbonScore !== undefined) {
    const fb = Number(fallbackCarbonScore);
    if (Number.isFinite(fb) && fb >= 0 && fb <= 10) return Math.round(fb * 10) / 10;
  }
  return null;
}

function normalizeLegacyCouncilReviews(rawReviews, { carbonScore = null, summary = '', audit = null, ts = null } = {}) {
  let list = mergeCouncilReviewsList([], rawReviews, ts);
  if (list.length === 0 && audit && typeof audit === 'object' && (audit.model || (audit.score !== undefined && audit.score !== null) || audit.summary)) {
    const entry = normalizeCouncilReviewEntry({
      model: audit.model || 'gemini-4-carbon',
      provider: audit.provider || inferCouncilProviderFromModel(audit.model || 'gemini-4-carbon'),
      name: audit.name,
      score: audit.score,
      verdict: audit.verdict || audit.status,
      summary: audit.summary,
      blockers: audit.blockers,
      ts: audit.ts || ts,
    }, ts);
    if (entry) list = [entry];
  }
  if (list.length === 0 && carbonScore !== null && carbonScore !== undefined && Number.isFinite(Number(carbonScore))) {
    const cleanCarbonNote = /^CARBON 2ND-OPINION\b/i.test(String(summary || ''))
      ? String(summary).replace(/^CARBON 2ND-OPINION\s*\([^)]*\)\s*:?\s*/i, '').trim()
      : '';
    const entry = normalizeCouncilReviewEntry({
      model: 'gemini-4-carbon',
      provider: 'gemini_carbon',
      name: 'Gemini 4 Carbon',
      score: Number(carbonScore),
      summary: cleanCarbonNote,
      ts,
    }, ts);
    if (entry) list = [entry];
  }
  return list;
}

export function isQueenBee(bee) {
  if (!bee) return false;
  if (String(bee.role || '').toLowerCase() === 'queen') return true;
  const id = String(bee.id || '').toLowerCase();
  return id.startsWith('queen');
}

export function upsertBee(patch, projectId) {
  if (!patch || !patch.id) {
    throw new Error('upsertBee requires an id');
  }
  const state = readSwarmState();
  const project = projectStateSlice(state, projectId);
  const now = new Date().toISOString();
  const idx = project.bees.findIndex((b) => b.id === patch.id);
  const existing = idx >= 0 ? project.bees[idx] : null;

  const rawStatus = patch.status === 'finished' ? 'done' : patch.status;
  const status = VALID_BEE_STATUSES.has(rawStatus)
    ? rawStatus
    : (existing?.status || 'working');

  const isTerminal = status === 'done' || status === 'failed' || status === 'stopped';
  const titleVal = patch.title !== undefined
    ? String(patch.title)
    : (patch.name !== undefined ? String(patch.name) : (existing?.title || String(patch.id)));

  const nextSummary = patch.summary !== undefined ? String(patch.summary) : (existing?.summary || '');
  const rawSolScore = patch.solScore !== undefined
    ? patch.solScore
    : (patch.iteratorScore !== undefined ? patch.iteratorScore : existing?.solScore);
  const parsedSolScore = rawSolScore != null && rawSolScore !== '' && Number.isFinite(Number(rawSolScore))
    ? Math.round(Number(rawSolScore) * 10) / 10
    : null;
  const rawCarbonScore = patch.carbonScore !== undefined
    ? (patch.carbonScore === null ? null : Number(patch.carbonScore))
    : (existing?.carbonScore ?? null);
  const baseReviews = Array.isArray(existing?.councilReviews) ? existing.councilReviews : [];
  let nextCouncilReviews = Array.isArray(patch.councilReviews)
    ? mergeCouncilReviewsList([], patch.councilReviews, now)
    : (patch.councilReview && typeof patch.councilReview === 'object'
      ? mergeCouncilReviewsList(baseReviews, [patch.councilReview], now)
      : mergeCouncilReviewsList([], baseReviews, existing?.updatedAt || now));
  nextCouncilReviews = normalizeLegacyCouncilReviews(nextCouncilReviews, {
    carbonScore: rawCarbonScore,
    summary: nextSummary,
    ts: now,
  });
  const councilAvgScore = computeCouncilAvgScore(nextCouncilReviews, rawCarbonScore);
  const effectiveCarbonScore = Number.isFinite(rawCarbonScore) ? rawCarbonScore : councilAvgScore;
  const runner = patch.runner ?? existing?.runner;
  const exitCode = patch.exitCode ?? (isTerminal ? existing?.exitCode : null);

  const merged = {
    id: String(patch.id),
    title: titleVal,
    name: titleVal,
    model: patch.model !== undefined ? String(patch.model) : (existing?.model || 'Opus 5.5'),
    ...(runner != null ? { runner: String(runner) } : {}),
    provider: patch.provider !== undefined ? String(patch.provider) : (existing?.provider || 'claude'),
    role: patch.role !== undefined ? String(patch.role) : (existing?.role || (isQueenBee(patch) ? 'queen' : 'worker')),
    effort: patch.effort !== undefined ? String(patch.effort) : (existing?.effort || null),
    status,
    ...(Number.isInteger(exitCode) ? { exitCode } : {}),
    pid: patch.pid !== undefined ? (patch.pid === null ? null : Number(patch.pid)) : (existing?.pid ?? null),
    log: patch.log !== undefined ? (patch.log || null) : (existing?.log || null),
    summary: nextSummary,
    score: patch.score !== undefined ? (patch.score === null ? null : Number(patch.score)) : (existing?.score ?? null),
    solScore: parsedSolScore,
    carbonScore: effectiveCarbonScore,
    councilReviews: nextCouncilReviews,
    councilAvgScore,
    neonScore: patch.neonScore !== undefined ? (patch.neonScore === null ? null : Number(patch.neonScore)) : (existing?.neonScore ?? null),
    neonVerdict: patch.neonVerdict !== undefined ? (patch.neonVerdict || null) : (existing?.neonVerdict ?? null),
    solAttempts: patch.solAttempts !== undefined ? Number(patch.solAttempts) : (existing?.solAttempts ?? 0),
    maxSolAttempts: patch.maxSolAttempts !== undefined ? Number(patch.maxSolAttempts) : (existing?.maxSolAttempts ?? 5),
    escalationAttempts: patch.escalationAttempts !== undefined ? Number(patch.escalationAttempts) : (existing?.escalationAttempts ?? 0),
    maxEscalationAttempts: patch.maxEscalationAttempts !== undefined ? Number(patch.maxEscalationAttempts) : (existing?.maxEscalationAttempts ?? 3),
    escalatedToAstra: patch.escalatedToAstra !== undefined ? Boolean(patch.escalatedToAstra) : Boolean(existing?.escalatedToAstra),
    needsNeonReview: patch.needsNeonReview !== undefined ? Boolean(patch.needsNeonReview) : Boolean(existing?.needsNeonReview),
    proofImages: Array.isArray(patch.proofImages)
      ? patch.proofImages.map((s) => String(s).trim()).filter(Boolean)
      : (Array.isArray(existing?.proofImages) ? existing.proofImages : []),
    round: patch.round !== undefined ? Number(patch.round) : (existing?.round ?? 1),
    maxRounds: patch.maxRounds !== undefined ? Number(patch.maxRounds) : (existing?.maxRounds ?? 5),
    iterateRequested: patch.iterateRequested !== undefined ? Boolean(patch.iterateRequested) : Boolean(existing?.iterateRequested),
    iterationProvider: patch.iterationProvider ?? existing?.iterationProvider ?? null,
    iterationModel: patch.iterationModel ?? existing?.iterationModel ?? null,
    iterationNote: patch.iterationNote !== undefined ? String(patch.iterationNote) : (existing?.iterationNote || ''),
    iterationRequestedAt: patch.iterationRequestedAt !== undefined ? patch.iterationRequestedAt : (existing?.iterationRequestedAt || null),
    archivedFailure: patch.archivedFailure !== undefined ? Boolean(patch.archivedFailure) : Boolean(existing?.archivedFailure),
    startedAt: patch.startedAt || (status === 'working' && existing && existing.status !== 'working' ? now : existing?.startedAt) || now,
    endedAt: isTerminal ? (patch.endedAt || existing?.endedAt || now) : null,
    updatedAt: now,
  };

  if (idx >= 0) {
    project.bees[idx] = merged;
  } else {
    project.bees.unshift(merged);
  }

  if (isQueenBee(merged) && merged.summary) {
    project.queenLastSummary = merged.summary;
    project.queenLastReviewedAt = now;
  }

  if (project !== state) project.lastActiveAt = now;
  return writeSwarmState(state, { touchActivity: project === state });
}

export function removeBee(id) {
  const state = readSwarmState();
  const before = state.bees.length;
  state.bees = state.bees.filter((b) => b.id !== id);
  writeSwarmState(state);
  return { removed: before - state.bees.length, state };
}

export function clearFailedBees() {
  const state = readSwarmState();
  const now = new Date().toISOString();
  let cleared = 0;
  for (const bee of state.bees) {
    if (bee.status === 'failed') {
      bee.status = 'done';
      bee.archivedFailure = true;
      bee.endedAt = bee.endedAt || now;
      bee.updatedAt = now;
      if (!bee.summary) bee.summary = 'Cleared failure';
      cleared += 1;
    }
  }
  writeSwarmState(state);
  return { cleared, state };
}

let cachedLivePids = null;
let cachedLivePidsAt = 0;

function getLiveProcessPidSet() {
  const now = Date.now();
  if (cachedLivePids && now - cachedLivePidsAt < 2500) {
    return cachedLivePids;
  }
  const pids = new Set();
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 2500,
      });
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^"[^"]*","(\d+)"/);
        if (m) pids.add(Number(m[1]));
      }
      cachedLivePids = pids;
      cachedLivePidsAt = now;
      return pids;
    } catch {
      return null;
    }
  }
  return null;
}

export function reconcileDeadBees(state = null) {
  const st = state || readSwarmState();
  const workingWithPid = st.bees.filter((b) => b.status === 'working' && Number.isInteger(b.pid) && b.pid > 0);
  if (workingWithPid.length === 0) return { reconciled: 0, state: st };

  const livePids = getLiveProcessPidSet();
  if (!livePids || livePids.size === 0) return { reconciled: 0, state: st };

  const now = new Date().toISOString();
  let reconciled = 0;
  for (const b of workingWithPid) {
    const ageMs = b.startedAt ? (Date.now() - Date.parse(b.startedAt)) : 10000;
    if (ageMs < 4000) continue;
    if (!livePids.has(b.pid)) {
      b.status = 'stopped';
      b.endedAt = b.endedAt || now;
      b.updatedAt = now;
      if (!b.summary || b.summary.startsWith('Running ')) {
        b.summary = `Process exited (PID ${b.pid} ended)`;
      }
      reconciled += 1;
    }
  }
  if (reconciled > 0) {
    writeSwarmState(st);
  }
  return { reconciled, state: st };
}

export function pruneStaleBees() {
  const state = readSwarmState();
  const before = state.bees.length;
  state.bees = state.bees.filter((b) => b.status === 'working' || b.status === 'queued' || b.status === 'done');
  writeSwarmState(state);
  return { pruned: before - state.bees.length, state };
}

export function recordCarbonReview({ id, score, summary }) {
  if (!id) throw new Error('recordCarbonReview requires an id');
  const numScore = Number(score);
  if (Number.isNaN(numScore) || numScore < 0 || numScore > 10) {
    throw new Error(`Invalid Carbon review score "${score}". Expected 0..10.`);
  }
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);

  bee.carbonScore = numScore;
  bee.councilReviews = mergeCouncilReviewsList(bee.councilReviews || [], [{
    model: 'gemini-4-carbon',
    provider: 'gemini_carbon',
    name: 'Gemini 4 Carbon',
    score: numScore,
    verdict: numScore >= 9 ? 'approved' : 'rework',
    summary: summary || '',
    blockers: [],
    ts: now,
  }], now);
  bee.councilAvgScore = computeCouncilAvgScore(bee.councilReviews, numScore);
  bee.needsNeonReview = true;
  bee.updatedAt = now;
  const tag = `CARBON 2ND-OPINION (${numScore}/10)`;
  bee.summary = summary ? `${tag}: ${summary}` : tag;

  state.solLoop = {
    ...state.solLoop,
    carbonScore: numScore,
    summary: bee.summary,
    updatedAt: now,
  };
  writeSwarmState(state);
  return { bee, state };
}

export function recordNeonReview({ id, score, verdict, summary }) {
  if (!id) throw new Error('recordNeonReview requires an id');
  const numScore = Number(score);
  if (Number.isNaN(numScore) || numScore < 0 || numScore > 10) {
    throw new Error(`Invalid Neon review score "${score}". Expected 0..10.`);
  }
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);

  const approved = verdict
    ? String(verdict).toLowerCase() === 'approve' && numScore >= 9
    : numScore >= 9;

  bee.neonScore = numScore;
  bee.neonVerdict = approved ? 'approve' : 'deny';
  bee.score = numScore;
  bee.needsNeonReview = !approved;
  bee.status = approved ? 'done' : 'queued';
  bee.endedAt = approved ? (bee.endedAt || now) : null;
  bee.updatedAt = now;
  const tag = approved ? `NEON APPROVED (${numScore}/10)` : `NEON REJECTED (${numScore}/10 — rework required)`;
  bee.summary = summary ? `${tag}: ${summary}` : tag;

  state.solLoop = {
    ...state.solLoop,
    neonScore: numScore,
    neonSignoff: approved ? 'approved' : 'rejected',
    status: approved ? 'approved' : 'rework',
    summary: bee.summary,
    updatedAt: now,
  };
  state.queenLastSummary = bee.summary;
  state.queenLastReviewedAt = now;

  writeSwarmState(state);
  return { bee, approved, state };
}

export function requestBeeIterate(id, extraRounds = 3, { provider, model, note } = {}) {
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = findBeeAnywhere(state, id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);
  const requestedModel = model?.trim();
  let target;
  if (provider || requestedModel) {
    const providers = Object.values(readUsageState().providers);
    const matchesModel = (p) => [p.name, p.modelId, p.modelLabel].some(
      (name) => name?.toLowerCase() === requestedModel?.toLowerCase(),
    );
    target = provider ? providers.find((p) => p.id === provider) : providers.find(matchesModel);
    if (!target) throw new Error('Unknown iteration provider or model.');
    if (target.priority === 'SAVE') {
      throw new Error(`Provider "${target.name}" is Save-locked. Unlock it in Models & quota before iterating.`);
    }
    if (requestedModel && !matchesModel(target)) {
      throw new Error(`Model "${requestedModel}" does not match provider "${target.name}".`);
    }
  }
  const curMax = Number(bee.maxRounds || 3);
  bee.maxRounds = curMax + Math.max(1, Number(extraRounds || 3));
  bee.iterateRequested = true;
  bee.iterationProvider = target?.id ?? null;
  bee.iterationModel = target ? requestedModel || target.name : null;
  if (note !== undefined) bee.iterationNote = note.trim();
  bee.iterationRequestedAt = now;
  bee.status = 'queued';
  bee.endedAt = null;
  bee.updatedAt = now;
  bee.summary = `Iterate (+${extraRounds} rounds) requested — queued for autonomous Queen Bee polish pass (max ${bee.maxRounds} rounds).`;
  writeSwarmState(state);
  return { bee, state };
}

export function retryBee(id) {
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);
  bee.status = 'queued';
  bee.archivedFailure = false;
  bee.endedAt = null;
  bee.updatedAt = now;
  bee.summary = 'Retry requested by user — queued for autonomous re-run.';
  writeSwarmState(state);
  return { bee, state };
}

export function stopSingleBee(id) {
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);
  let killed = false;
  if (Number.isInteger(bee.pid) && bee.pid > 0) {
    if (process.platform === 'win32') {
      killed = stopTrackedPidWindows(bee.pid);
    } else {
      try { process.kill(-bee.pid, 'SIGTERM'); killed = true; }
      catch { try { process.kill(bee.pid, 'SIGTERM'); killed = true; } catch { /* exited */ } }
    }
  }
  bee.status = 'stopped';
  bee.endedAt = now;
  bee.updatedAt = now;
  bee.summary = bee.summary ? `${bee.summary} [Stopped by user]` : 'Stopped by user override';
  writeSwarmState(state);
  return { bee, killed, state };
}

function killPidTreeWindows(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function stopTrackedPidWindows(pid) {
  if (killPidTreeWindows(pid)) return true;
  if (pid === process.pid) return false;
  // Restricted Windows sessions can deny taskkill's process enumeration.
  try {
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

function findPidsByLogBasenamesWindows(basenames) {
  const clean = [...new Set(basenames.filter((b) => b && b.length >= 6))];
  if (clean.length === 0 || process.platform !== 'win32') return [];
  try {
    const escaped = clean.map((s) => s.replace(/'/g, "''"));
    const cond = escaped.map((s) => `$_.CommandLine -like '*${s}*'`).join(' -or ');
    const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -and (${cond}) } | Select-Object -ExpandProperty ProcessId`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 5000,
    });
    return out
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0 && n !== process.pid);
  } catch {
    return [];
  }
}

export function setSwarmProtocol(protocol, reason = '', { killProcesses = true } = {}) {
  const raw = String(protocol || '').toLowerCase().trim();
  if (!VALID_PROTOCOLS.has(raw)) {
    throw new Error(`Invalid protocol "${protocol}". Expected full_send (full_tilt), normal, wind_down, or end_now.`);
  }
  const norm = normalizeProtocol(raw);
  const state = readSwarmState();
  const now = new Date().toISOString();
  const nextLastRun = isRunProtocol(norm) ? norm : (state.lastRunProtocol || 'full_send');

  // Persist protocol.json IMMEDIATELY for atomic concurrency isolation across hooks & workers
  writeProtocolFile({
    protocol: norm,
    lastRunProtocol: nextLastRun,
    protocolUpdatedAt: now,
    protocolReason: String(reason || ''),
  });

  state.protocol = norm;
  state.lastRunProtocol = nextLastRun;
  state.protocolUpdatedAt = now;
  state.protocolReason = String(reason || '');
  if (norm === 'full_send') state.pipeline.activeSkill = 'full-send';
  else if (norm === 'normal') state.pipeline.activeSkill = 'normal';
  else if (norm === 'wind_down') state.pipeline.activeSkill = 'wind-down';
  else if (norm === 'end_now') state.pipeline.activeSkill = 'end-now';

  const killedPids = [];
  const stoppedIds = [];

  if (norm === 'end_now') {
    const logBasenames = [];
    const activePids = new Set();

    for (const bee of state.bees) {
      if (bee.status === 'working' || bee.status === 'queued') {
        if (Number.isInteger(bee.pid) && bee.pid > 0) {
          activePids.add(bee.pid);
        }
        if (bee.log) {
          logBasenames.push(path.basename(bee.log));
        }
        bee.status = 'stopped';
        bee.endedAt = now;
        bee.updatedAt = now;
        bee.summary = bee.summary ? `${bee.summary} [END NOW]` : 'Stopped immediately by END NOW protocol';
        stoppedIds.push(bee.id);
      }
    }

    if (killProcesses) {
      for (const pid of activePids) {
        if (process.platform === 'win32') {
          if (stopTrackedPidWindows(pid)) killedPids.push(pid);
        } else {
          try {
            process.kill(-pid, 'SIGTERM');
            killedPids.push(pid);
          } catch {
            try { process.kill(pid, 'SIGTERM'); killedPids.push(pid); } catch { /* exited */ }
          }
        }
      }

      const fallbackPids = findPidsByLogBasenamesWindows(logBasenames);
      for (const pid of fallbackPids) {
        if (!activePids.has(pid) && killPidTreeWindows(pid)) {
          killedPids.push(pid);
        }
      }
    }
  }

  const finalReason = String(reason || '') || (norm === 'end_now'
    ? `END NOW triggered (${stoppedIds.length} task${stoppedIds.length === 1 ? '' : 's'} stopped${killedPids.length ? `, ${killedPids.length} process tree${killedPids.length === 1 ? '' : 's'} killed` : ''})`
    : '');
  state.protocolReason = finalReason;
  writeProtocolFile({
    protocol: norm,
    lastRunProtocol: nextLastRun,
    protocolUpdatedAt: now,
    protocolReason: finalReason,
  });

  writeSwarmState(state);
  return { protocol: norm, lastRunProtocol: nextLastRun, killedPids, stoppedIds, state };
}

// ---------- Attempt Trails Store (attempt_trails.json) ----------

function readAttemptTrailsRaw() {
  const j = readJsonSafe(getAttemptTrailsPath(), null);
  if (!j || typeof j !== 'object' || !j.trails || typeof j.trails !== 'object') {
    return { schemaVersion: 1, trails: {} };
  }
  return { schemaVersion: 1, trails: { ...j.trails } };
}

function findBeeAnywhere(state, workerId) {
  let bee = (state.bees || []).find((b) => b.id === workerId) || null;
  if (!bee && state.projects) {
    for (const proj of Object.values(state.projects)) {
      const hit = (proj?.bees || []).find((b) => b.id === workerId);
      if (hit) { bee = hit; break; }
    }
  }
  return bee;
}

function defaultTrailForWorker(worker) {
  const status = worker?.status || 'pending';
  const isFinished = status === 'done';
  const fastStatus = status === 'working' ? 'running' : status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'pending';
  const stages = [
    { key: 'fastBuilder', id: 'fastBuilder', label: 'Fast Builder', status: fastStatus, model: worker?.model || null, score: null },
    { key: 'autoEscalation', id: 'autoEscalation', label: 'Auto-Escalation', status: 'pending', model: null, score: null },
    { key: 'secondOpinion', id: 'secondOpinion', label: 'Review Council', status: 'pending', model: null, score: null },
    { key: 'queenSignOff', id: 'queenSignOff', label: 'Queen Sign-Off', status: 'pending', model: null, score: null },
  ];
  return {
    status: 'pending',
    score: null,
    stages,
    verdict: null,
    audit: null,
    attempts: worker
      ? [
          {
            attempt: 1,
            status,
            model: worker.model || '',
            score: null,
            startedAt: worker.startedAt || null,
            endedAt: worker.endedAt || null,
            note: worker.summary || '',
          },
        ]
      : [],
    completion: {
      completed: isFinished,
      summary: worker?.summary || '',
      updatedAt: worker?.endedAt || worker?.startedAt || null,
    },
  };
}

export function getAttemptTrail(workerId) {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const store = readAttemptTrailsRaw();
  const s = readSwarmState();
  const worker = findBeeAnywhere(s, workerId);
  const stored = store.trails[workerId] || null;
  const fallback = defaultTrailForWorker(worker);

  const verdict = stored?.verdict && typeof stored.verdict === 'object' ? stored.verdict : null;
  const audit = stored?.audit && typeof stored.audit === 'object' ? stored.audit : null;
  const rawCouncil = mergeCouncilReviewsList(
    worker?.councilReviews || [],
    stored?.councilReviews || [],
    stored?.updatedAt || worker?.updatedAt || null,
  );
  const councilReviews = normalizeLegacyCouncilReviews(rawCouncil, {
    carbonScore: worker?.carbonScore ?? null,
    summary: worker?.summary || '',
    audit,
    ts: stored?.updatedAt || worker?.updatedAt || null,
  });
  const councilAvgScore = computeCouncilAvgScore(councilReviews, worker?.carbonScore ?? audit?.score ?? null);
  const solScore = Number.isFinite(stored?.solScore)
    ? stored.solScore
    : (Number.isFinite(worker?.solScore) ? worker.solScore : null);

  if (!stored) {
    return { ok: true, workerId, ...fallback, councilReviews, councilAvgScore, solScore };
  }

  return {
    ok: true,
    workerId,
    status: verdict?.status || fallback.status,
    score: verdict?.score ?? null,
    solScore,
    stages: Array.isArray(stored.stages) ? stored.stages : fallback.stages,
    verdict,
    audit,
    councilReviews,
    councilAvgScore,
    attempts: Array.isArray(stored.attempts) ? stored.attempts : fallback.attempts,
    completion: { ...fallback.completion, ...(stored.completion || {}) },
  };
}

export function upsertAttempt(workerId, data = {}) {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const now = new Date().toISOString();
  const store = readAttemptTrailsRaw();
  const prev = store.trails[workerId] || {};
  const next = { ...prev };

  if (Array.isArray(data.stages)) next.stages = data.stages;
  if (data.verdict && typeof data.verdict === 'object') next.verdict = { ...(prev.verdict || {}), ...data.verdict };
  if (data.audit && typeof data.audit === 'object') next.audit = { ...(prev.audit || {}), ...data.audit };
  if (data.completion && typeof data.completion === 'object') next.completion = { ...(prev.completion || {}), ...data.completion };

  const incomingSol = data.solScore !== undefined ? data.solScore : data.iteratorScore;
  if (incomingSol !== undefined && incomingSol !== null && Number.isFinite(Number(incomingSol))) {
    next.solScore = Math.round(Number(incomingSol) * 10) / 10;
  }

  let councilReviews = mergeCouncilReviewsList([], prev.councilReviews || [], prev.updatedAt || now);
  if (Array.isArray(data.councilReviews)) {
    councilReviews = mergeCouncilReviewsList([], data.councilReviews, now);
  }
  if (data.councilReview && typeof data.councilReview === 'object') {
    councilReviews = mergeCouncilReviewsList(councilReviews, [data.councilReview], now);
  }
  if (councilReviews.length === 0 && next.audit) {
    councilReviews = normalizeLegacyCouncilReviews([], { audit: next.audit, ts: now });
  }
  if (councilReviews.length > 0) {
    next.councilReviews = councilReviews;
    next.councilAvgScore = computeCouncilAvgScore(councilReviews, next.audit?.score ?? null);
  }

  if (Array.isArray(data.attempts)) {
    next.attempts = data.attempts;
  } else if (data.attempt && typeof data.attempt === 'object') {
    const list = Array.isArray(prev.attempts) ? [...prev.attempts] : [];
    list.push({
      attempt: list.length + 1,
      at: now,
      ...data.attempt,
    });
    next.attempts = list;
  }

  next.updatedAt = now;
  store.trails[workerId] = next;
  writeJsonAtomic(getAttemptTrailsPath(), store);

  // Mirror structured scores & per-seat council reviews onto matching worker in cli_swarm_state.json
  const hasBeeSync = councilReviews.length > 0 ||
    Number.isFinite(next.solScore) ||
    Number.isFinite(Number(data.verdict?.score));
  if (hasBeeSync) {
    const state = readSwarmState();
    const bee = findBeeAnywhere(state, workerId);
    if (bee) {
      if (councilReviews.length > 0) {
        bee.councilReviews = mergeCouncilReviewsList(bee.councilReviews || [], councilReviews, now);
        bee.councilAvgScore = computeCouncilAvgScore(bee.councilReviews, bee.carbonScore);
        if (bee.councilAvgScore !== null) bee.carbonScore = bee.councilAvgScore;
      }
      if (Number.isFinite(next.solScore)) {
        bee.solScore = next.solScore;
      }
      if (data.verdict && data.verdict.score !== undefined && data.verdict.score !== null && Number.isFinite(Number(data.verdict.score))) {
        const vScore = Math.round(Number(data.verdict.score) * 10) / 10;
        bee.neonScore = vScore;
        bee.score = vScore;
        const vStatus = String(data.verdict.status || '').toLowerCase();
        if (vStatus === 'approved' || vStatus === 'approve') bee.neonVerdict = 'approve';
        else if (['rework', 'rejected', 'denied', 'deny'].includes(vStatus)) bee.neonVerdict = 'deny';
      }
      bee.updatedAt = now;
      writeSwarmState(state, { touchActivity: false });
    }
  }

  return getAttemptTrail(workerId);
}

export function queueWorkerIteration(workerId, note = '') {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const queuedAt = new Date().toISOString();
  const cleanNote = String(note || '').trim();
  upsertAttempt(workerId, {
    attempt: {
      status: 'queued',
      note: cleanNote || 'User requested another iteration',
      queuedAt,
    },
    verdict: {
      status: 'rework_requested',
      summary: cleanNote || 'Iteration requested from HiveMind panel',
    },
  });

  const state = readSwarmState();
  const bee = findBeeAnywhere(state, workerId);
  if (bee) {
    bee.iterationNote = cleanNote || 'Iteration requested';
    bee.iterationRequestedAt = queuedAt;
    bee.iterateRequested = true;
    writeSwarmState(state);
  }

  return {
    ok: true,
    workerId,
    queuedAt,
    message: cleanNote
      ? `Queued iteration for ${workerId}: ${cleanNote}`
      : `Queued iteration for ${workerId}.`,
  };
}

// ---------- Log Tailing ----------

function parseActivityLine(rawLine) {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
        for (const blk of obj.message.content) {
          if (blk.type === 'tool_use') {
            const target = blk.input?.file_path || blk.input?.path || blk.input?.command || '';
            return `tool: ${blk.name}${target ? ` (${String(target).slice(0, 72)})` : ''}`;
          }
          if (blk.type === 'text' && blk.text) {
            return String(blk.text).replace(/\s+/g, ' ').trim().slice(0, 140);
          }
        }
      }
      if (obj.type === 'result' && obj.result) {
        return `result: ${String(obj.result).replace(/\s+/g, ' ').trim().slice(0, 140)}`;
      }
      if (obj.type === 'rate_limit_event') {
        return 'rate_limit_event synced';
      }
      if (obj.type === 'item.completed' || obj.type === 'item.started') {
        const txt = obj.item?.text || obj.item?.command || obj.item?.type;
        if (txt) return String(txt).replace(/\s+/g, ' ').trim().slice(0, 140);
      }
      if (obj.message && typeof obj.message === 'string') {
        return obj.message.replace(/\s+/g, ' ').trim().slice(0, 140);
      }
      if (obj.summary && typeof obj.summary === 'string') {
        return obj.summary.replace(/\s+/g, ' ').trim().slice(0, 140);
      }
      return null;
    } catch {
      return trimmed.slice(0, 140);
    }
  }
  return trimmed.slice(0, 140);
}

export function tailWorkerLog(logPath, maxLines = 40, maxBytes = 32768) {
  if (!logPath || typeof logPath !== 'string') {
    return { exists: false, ageSec: null, latestLine: null, lines: [] };
  }
  let fd = null;
  try {
    if (!fs.existsSync(logPath)) {
      return { exists: false, ageSec: null, latestLine: null, lines: [] };
    }
    const st = fs.statSync(logPath);
    const ageSec = Math.max(0, Math.floor((Date.now() - st.mtimeMs) / 1000));
    fd = fs.openSync(logPath, 'r');
    const len = Math.min(st.size, maxBytes);
    const start = Math.max(0, st.size - len);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    const text = buf.toString('utf8');
    const rawLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const parsed = [];
    for (let i = Math.max(0, rawLines.length - maxLines * 2); i < rawLines.length; i++) {
      const p = parseActivityLine(rawLines[i]);
      if (p) parsed.push(p);
    }
    const clipped = parsed.slice(-maxLines);
    return {
      exists: true,
      ageSec,
      latestLine: clipped.length > 0 ? clipped[clipped.length - 1] : null,
      lines: clipped,
    };
  } catch {
    return { exists: false, ageSec: null, latestLine: null, lines: [] };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function resolveWaveForActiveProject(activeProjectPath = null, projectsStoreSnap = null) {
  if (process.env.HIVEMIND_PLANNED_PATH) {
    try {
      const p = path.resolve(process.env.HIVEMIND_PLANNED_PATH);
      const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
      return { ...parsePlanWave(raw), path: p };
    } catch (e) {
      return { ok: false, error: e.message, path: process.env.HIVEMIND_PLANNED_PATH, header: null, title: null, done: 0, total: 0, openTasks: 0 };
    }
  }
  const candidatePath = activeProjectPath || projectsStoreSnap?.active?.path || null;
  if (candidatePath && fs.existsSync(candidatePath)) {
    return readProjectPlanWave(candidatePath);
  }
  return { ok: false, error: 'No active project plan', path: null, header: null, title: null, done: 0, total: 0, openTasks: 0 };
}

function enrichProjectBees(rawBees, header, nowMs, projectMeta = null, trailsByWorker = null) {
  const bees = Array.isArray(rawBees) ? rawBees : [];
  const targetScore = readUsageState(projectMeta?.id).workflow.targetQualityScore;
  const parseBeeRound = (b) =>
    Number(b.id?.match(/^r(\d+)(?=$|[-_a-z])/i)?.[1]) ||
    Number(b.title?.match(/^(?:round\s+|r)(\d+)\b/i)?.[1]) || 0;
  const headerRoundMatch = String(header?.title || '').match(/^(?:round\s+|r)(\d+)\b/i);
  const latestRound = Math.max(Number(headerRoundMatch?.[1]) || 0, ...bees.map(parseBeeRound));
  const latestRoundStarts = latestRound > 0
    ? bees
      .filter((b) => parseBeeRound(b) === latestRound && b.startedAt)
      .map((b) => Date.parse(b.startedAt))
      .filter((ms) => Number.isFinite(ms) && ms > 0)
    : [];
  const latestRoundStartMs = latestRoundStarts.length > 0 ? Math.min(...latestRoundStarts) : 0;

  return bees.map((b) => {
    const startMs = b.startedAt ? Date.parse(b.startedAt) : nowMs;
    const endMs = b.endedAt ? Date.parse(b.endedAt) : nowMs;
    const elapsedSec = Math.max(0, Math.floor(((b.status === 'working' ? nowMs : endMs) - startMs) / 1000));
    const logInfo = tailWorkerLog(b.log, 16, 32768);
    const trail = trailsByWorker?.[b.id] || null;
    const mergedReviews = normalizeLegacyCouncilReviews(
      mergeCouncilReviewsList(b.councilReviews || [], trail?.councilReviews || [], trail?.updatedAt || b.updatedAt || null),
      {
        carbonScore: b.carbonScore ?? null,
        summary: b.summary || '',
        audit: trail?.audit || null,
        ts: trail?.updatedAt || b.updatedAt || b.endedAt || null,
      },
    );
    const councilAvgScore = computeCouncilAvgScore(mergedReviews, b.carbonScore ?? trail?.audit?.score ?? null);
    const effectiveSolScore = Number.isFinite(b.solScore)
      ? b.solScore
      : (Number.isFinite(trail?.solScore) ? trail.solScore : null);
    const verdict = trail?.verdict || b.verdict || null;
    const trailScore = verdict?.score == null || verdict.score === '' ? NaN : Number(verdict.score);
    const effectiveNeonScore = Number.isFinite(b.neonScore)
      ? b.neonScore
      : (Number.isFinite(trailScore) ? Math.round(trailScore * 10) / 10 : null);
    const beeRound = parseBeeRound(b);
    const vRaw = String(b.neonVerdict || verdict?.status || '').trim().toLowerCase();
    const explicitlyApproved = vRaw === 'approve' || vRaw === 'approved';
    const supersededShipped = /\bsuperseded\b.*\bshipped\b/i.test(b.summary || '');
    const finishedBeforeLatestRound = latestRoundStartMs > 0 && beeRound === 0 && endMs > 0 && endMs < latestRoundStartMs;
    const isOlderRoundDone = b.status === 'done' && !b.archivedFailure &&
      ((beeRound > 0 && latestRound > 0 && beeRound < latestRound) || finishedBeforeLatestRound);
    const isRejected = !supersededShipped && (
      ['bounce', 'reject', 'rejected', 'deny', 'denied', 'rework'].includes(vRaw) ||
      /^NEON REJECTED\b/i.test(b.summary || '') ||
      (!explicitlyApproved && Number.isFinite(effectiveNeonScore) && effectiveNeonScore < targetScore)
    );
    const historicalShipped = isOlderRoundDone && supersededShipped;
    const effectiveNeedsReview = Boolean(b.needsNeonReview) && !isOlderRoundDone;

    let queenStatus = 'pending';
    if (isRejected || b.status === 'failed') {
      queenStatus = 'denied';
    } else if (explicitlyApproved || (Number.isFinite(effectiveNeonScore) && effectiveNeonScore >= targetScore) || supersededShipped) {
      queenStatus = 'approved';
    } else if (effectiveNeedsReview) {
      queenStatus = 'reviewing';
    } else if (b.status === 'stopped') {
      queenStatus = 'stopped';
    } else if (b.status === 'done' && !b.archivedFailure && !Number.isFinite(effectiveNeonScore)) {
      queenStatus = 'unscored';
    }

    return {
      ...b,
      solScore: effectiveSolScore,
      neonScore: effectiveNeonScore,
      carbonScore: Number.isFinite(b.carbonScore) ? b.carbonScore : councilAvgScore,
      councilReviews: mergedReviews,
      councilAvgScore,
      verdict,
      attempts: Array.isArray(trail?.attempts) ? trail.attempts : (b.attempts || []),
      projectId: projectMeta?.id || b.projectId || null,
      projectName: projectMeta?.name || b.projectName || null,
      isQueen: isQueenBee(b),
      elapsedSec,
      historicalShipped,
      needsNeonReview: effectiveNeedsReview,
      queenStatus,
      logExists: logInfo.exists,
      logAgeSec: logInfo.ageSec,
      latestActivity: logInfo.latestLine || b.summary || '',
      recentLines: logInfo.lines,
    };
  });
}

export function buildSwarmSnapshot(options = {}) {
  const { state } = reconcileDeadBees(readSwarmState());
  const trailsByWorker = readAttemptTrailsRaw().trails || {};
  const nowMs = Date.now();
  const activeProjObj = state.projects?.[state.activeProjectId] || null;
  const { orchestrationMode, swarmConfig } = loadActiveRolesConfig(state.activeProjectId, options.rolesConfig, {});
  const boardMessages = activeProjObj?.boardMessages ?? state.boardMessages;
  const enriched = enrichProjectBees(
    state.bees,
    state.header,
    nowMs,
    activeProjObj ? { id: activeProjObj.id, name: activeProjObj.name } : null,
    trailsByWorker,
  );

  const activeQueen = enriched.find((b) => b.isQueen && b.status === 'working') || null;
  const lastFinishedQueen = enriched.find((b) => b.isQueen && b.status !== 'working') || null;
  const queen = activeQueen
    ? { active: true, bee: activeQueen }
    : {
        active: false,
        bee: lastFinishedQueen,
        lastSummary: lastFinishedQueen?.summary || state.queenLastSummary || 'Standby — waiting for wave sign-off.',
        lastReviewedAt: lastFinishedQueen?.endedAt || state.queenLastReviewedAt,
      };

  const working = enriched.filter((b) => b.status === 'working' && (!activeQueen || b.id !== activeQueen.id));
  const failedQueued = enriched.filter((b) => b.status === 'failed' || b.status === 'queued');
  const finished = enriched.filter((b) => b.status === 'done' || b.status === 'stopped');

  const totalWorkingCount = working.length + (activeQueen ? 1 : 0);
  const doneCount = finished.filter((b) => b.status === 'done').length;
  const totalCount = enriched.length;

  const rawProjectEntries = Object.values(state.projects || {});
  const hasRealProjects = rawProjectEntries.some((p) => Boolean(p.path) || (Array.isArray(p.bees) && p.bees.length > 0));
  const visibleProjects = rawProjectEntries
    .filter((p) => !hasRealProjects || p.id === state.activeProjectId || Boolean(p.path) || (Array.isArray(p.bees) && p.bees.length > 0));

  const enrichedByProject = new Map();
  for (const p of visibleProjects) {
    if (p.id === state.activeProjectId) {
      enrichedByProject.set(p.id, enriched);
    } else {
      enrichedByProject.set(p.id, enrichProjectBees(p.bees, p.header, nowMs, { id: p.id, name: p.name || p.id }, trailsByWorker));
    }
  }

  const projects = visibleProjects
    .map((p) => {
      const pEnriched = enrichedByProject.get(p.id) || [];
      const nonQueen = pEnriched.filter((b) => !b.isQueen);
      const folder = p.folder || (p.path ? path.basename(p.path) : '');
      const reviewingCount = nonQueen.filter((b) => b.needsNeonReview).length;
      const activeWorkers = nonQueen.filter((b) => b.status === 'working').length;
      const issuesCount = nonQueen.filter((b) => b.status === 'failed' || b.status === 'stopped').length;
      let latestBeeMs = 0;
      for (const b of pEnriched) {
        const ts = Date.parse(b.updatedAt || b.endedAt || b.startedAt || 0) || 0;
        if (ts > latestBeeMs) latestBeeMs = ts;
      }
      const storedActiveMs = Date.parse(p.lastActiveAt || p.createdAt || p.lastUsedAt || p.updatedAt || 0) || 0;
      const effectiveActiveMs = Math.max(storedActiveMs, latestBeeMs);
      const lastActiveAt = effectiveActiveMs > 0 ? new Date(effectiveActiveMs).toISOString() : (p.lastActiveAt || p.createdAt || null);
      return {
        id: p.id,
        name: p.name || p.id,
        folder,
        path: p.path || '',
        benchmarks: typeof p.benchmarks === 'string' ? p.benchmarks : '',
        totalWorkers: nonQueen.length,
        doneWorkers: nonQueen.filter((b) => b.status === 'done').length,
        activeWorkers,
        queuedWorkers: nonQueen.filter((b) => b.status === 'queued').length,
        failedWorkers: nonQueen.filter((b) => b.status === 'failed').length,
        reviewingCount,
        issuesCount,
        lastActiveAt,
        lastUsedAt: lastActiveAt,
      };
    })
    .sort((a, b) => {
      const ta = a.lastActiveAt ? Date.parse(a.lastActiveAt) : 0;
      const tb = b.lastActiveAt ? Date.parse(b.lastActiveAt) : 0;
      if (tb !== ta) return tb - ta;
      return String(a.id).localeCompare(String(b.id));
    });

  const globalAllBees = [];
  for (const p of projects) {
    const list = enrichedByProject.get(p.id) || [];
    for (const b of list) globalAllBees.push(b);
  }
  const sortNewest = (a, b) => {
    const ta = Date.parse(a.updatedAt || a.endedAt || a.startedAt || 0) || 0;
    const tb = Date.parse(b.updatedAt || b.endedAt || b.startedAt || 0) || 0;
    return tb - ta;
  };
  const globalActiveQueen = globalAllBees.find((b) => b.isQueen && b.status === 'working') || activeQueen;
  const globalWorking = globalAllBees.filter((b) => b.status === 'working' && (!globalActiveQueen || b.id !== globalActiveQueen.id)).sort(sortNewest);
  const globalFailedQueued = globalAllBees.filter((b) => b.status === 'failed' || b.status === 'queued').sort(sortNewest);
  const globalFinished = globalAllBees.filter((b) => b.status === 'done' || b.status === 'stopped').sort(sortNewest);
  const globalCounts = {
    total: globalAllBees.length,
    working: globalWorking.length + (globalActiveQueen ? 1 : 0),
    failed: globalFailedQueued.filter((b) => b.status === 'failed').length,
    queued: globalFailedQueued.filter((b) => b.status === 'queued').length,
    finished: globalFinished.filter((b) => b.status === 'done').length,
    stopped: globalFinished.filter((b) => b.status === 'stopped').length,
    awaitingNeonReview: globalAllBees.filter((b) => b.needsNeonReview).length,
    projectCount: projects.length,
  };

  const activeProject = projects.find((p) => p.id === state.activeProjectId) || projects[0] || null;
  const projectsStoreSnap = options.projectsStore || (process.env.HIVEMIND_SWARM_STATE_PATH && !process.env.HIVEMIND_CONFIG_DIR ? null : getProjectsSnapshot());
  const wave = resolveWaveForActiveProject(activeProject?.path || null, projectsStoreSnap);

  return {
    activeProjectId: state.activeProjectId,
    activeProjectBenchmarks: activeProject?.benchmarks || '',
    projects,
    global: {
      counts: globalCounts,
      working: globalWorking,
      failedQueued: globalFailedQueued,
      finished: globalFinished,
    },
    protocol: normalizeProtocol(state.protocol),
    lastRunProtocol: state.lastRunProtocol || 'full_send',
    protocolUpdatedAt: state.protocolUpdatedAt,
    protocolReason: state.protocolReason || '',
    wave,
    planned: wave,
    hive: detectActiveChatHive(),
    header: state.header,
    pipeline: state.pipeline,
    council: state.council,
    solLoop: state.solLoop,
    queen,
    counts: {
      total: totalCount,
      working: totalWorkingCount,
      failed: failedQueued.filter((b) => b.status === 'failed').length,
      queued: failedQueued.filter((b) => b.status === 'queued').length,
      finished: doneCount,
      stopped: finished.filter((b) => b.status === 'stopped').length,
      awaitingNeonReview: enriched.filter((b) => b.needsNeonReview).length,
    },
    working,
    failedQueued,
    finished,
    boardMessages: (orchestrationMode !== 'swarm' || swarmConfig.sharedBoard) && Array.isArray(boardMessages) ? boardMessages.slice(-200) : [],
    updatedAt: state.updatedAt,
    polledAt: new Date(nowMs).toISOString(),
  };
}
