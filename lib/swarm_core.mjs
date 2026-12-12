import { exposeBoard, stageInput, stageOutput, legacySnapshot } from './stage_schema.mjs';
import { findProvider } from './provider_catalog.mjs';
import { detectProject } from './project_detectors.mjs';
import { stateTransaction, withStateTransaction, readStore, writeStore } from './state_db.mjs';
import { stateTransaction as lockTransition } from './state_lock.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { isPidAlive, terminateWorker } from './process_control.mjs';
import {
  getAttemptTrailsPath,
  getProtocolReadPath,
  getProtocolWritePath,
  getSwarmStateReadPath,
  getSwarmStateWritePath,
} from './paths.mjs';
import { getProjectsSnapshot, parsePlanWave, readProjectPlanWave, saveBenchmarks } from './project_store.mjs';
import { stageAssignments, activeWorkflowProjectId, atomicWriteJson, buildUsageSnapshot, loadActiveRolesConfig, providerQuotaBlock, readUsageState, syncPipelineConfigs } from './usage_core.mjs';

export const DEFAULT_SWARM_STATE_PATH = path.join(os.homedir(), '.gemini', 'config', 'hivemind', 'cli_swarm_state.json');
export const VALID_PROTOCOLS = new Set(['full_send', 'full_tilt', 'normal', 'wind_down', 'end_now']);
export const SWARM_PROTOCOLS = ['full_send', 'full_tilt', 'normal', 'wind_down', 'end_now'];
export const RUN_PROTOCOLS = ['full_send', 'full_tilt', 'normal'];
export const VALID_BEE_STATUSES = new Set(['working', 'queued', 'done', 'failed', 'stopped', 'stale', 'lost', 'cancelling', 'kill_failed']);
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
  state = reconcileDeadBees().state,
  usage = buildUsageSnapshot(Date.now(), { projectId, writeDefaults: false }),
} = {}) {
  const { swarmConfig: config, swarmRoles } = usage.rolesConfig;
  const queen = config.queen || usage.workflow.stages.approver;
  const coordinator = config.coordinator || queen;
  const protocol = state.protocol;
  const maxParallelWorkers = !isRunProtocol(protocol) ? 0 : protocol === 'normal' ? 1 : config.maxParallelWorkers;
  const activeWorkers = projectWorkerCount(state, projectId);
  const checkModel = (id) => {
    const provider = usage.providers.find((entry) => entry.id === id);
    const reason = !provider ? 'MODEL_UNAVAILABLE'
      : provider.priority === 'SAVE' ? 'SAVE_LOCKED'
      : provider.installed === false || provider.available === false || provider.ready === false ? 'CLI_NOT_INSTALLED'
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
    defaultWorker: config.worker || usage.workflow.stages.builder,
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
  const j = readStore(getProtocolReadPath(), null, getProtocolWritePath());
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
    lastEndNowId: j.lastEndNowId || null,
    protocolUpdatedAt: j.protocolUpdatedAt || null,
    protocolReason: typeof j.protocolReason === 'string' ? j.protocolReason : '',
  };
}

function writeProtocolFile(proto) {
  const payload = {
    protocol: normalizeProtocol(proto.protocol),
    lastRunProtocol: isRunProtocol(proto.lastRunProtocol) ? normalizeProtocol(proto.lastRunProtocol) : 'full_send',
    lastEndNowId: proto.lastEndNowId || null,
    protocolUpdatedAt: proto.protocolUpdatedAt || new Date().toISOString(),
    protocolReason: proto.protocolReason || '',
  };
  writeStore(getProtocolWritePath(), payload);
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
  // A private temporary root can itself be nested under a tool directory.
  // Apply exclusions below that root as well as to ordinary absolute paths.
  const relative = path.relative(os.tmpdir(), dir);
  const withinTemp = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  const sl = (withinTemp ? relative : norm).replace(/\\/g, '/');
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

const hasWorkspaceRootMarker = dir => !!detectProject(dir);

export function inspectWorkspaceDir(startDir, { requireRootMarker = false, detectors } = {}) {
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
  let project;
  let probe = cur;
  for (let depth = 0; depth < 8; depth++) {
    if (isExcludedWorkspaceDir(probe, excluded)) break;
    project = detectProject(probe, detectors);
    if (project) {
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

  const friendlyName = project?.name || folder;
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
    builderLoop: {
      round: 0,
      maxRounds: 5,
      targetScore: 9,
      escalateTo: null,
      activeRunner: null,
      builderScore: null,
      reviewScore: null,
      approvalScore: null,
      approvalStatus: 'pending',
      escalated: false,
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
    builderLoop: state.builderLoop,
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
    builderLoop: slice.builderLoop,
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
    merged.lastEndNowId = overlay.lastEndNowId;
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

const swarmTransaction = stateTransaction(getSwarmStateWritePath);

export function readSwarmState({ writeDefaults = true } = {}) {
  return exposeBoard(writeDefaults
    ? withStateTransaction(getSwarmStateWritePath(), () => loadSwarmState(true))
    : loadSwarmState(false));
}

function loadSwarmState(writeDefaults) {
  const readPath = getSwarmStatePath();
  const writePath = getSwarmStateWriteFilePath();
  const def = defaultSwarmState();
  {
    const parsed = readStore(readPath, null, writePath);
    if (parsed && typeof parsed === 'object') {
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
            builderLoop: { ...baseSlice.builderLoop, ...(proj.builderLoop || {}) },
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
        builderLoop: { ...baseForActive.builderLoop, ...(parsed.builderLoop || {}) },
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
          if (srcProj.builderLoop) dstProj.builderLoop = { ...dstProj.builderLoop, ...srcProj.builderLoop };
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
        merged.builderLoop = activeSlice.builderLoop;
        merged.queenLastSummary = activeSlice.queenLastSummary;
        merged.queenLastReviewedAt = activeSlice.queenLastReviewedAt;
        merged.bees = Array.isArray(activeSlice.bees) ? activeSlice.bees : [];
      }

      // Authoritatively overlay dedicated protocol.json so concurrent worker upserts NEVER revert end_now / wind_down
      applyProtocolOverlayToState(merged);

      if (migratedPoisoned && writeDefaults) {
        atomicWriteJson(writePath, merged);
      }
      return merged;
    }
  }
  applyProtocolOverlayToState(def);
  return writeDefaults ? atomicWriteJson(writePath, def) : def;
}

export const writeSwarmState = swarmTransaction((state, { touchActivity = true } = {}) => {
  const previousProjectId = activeWorkflowProjectId();
  state.updatedAt = new Date().toISOString();
  syncActiveProjectIntoMap(state, { touchActivity });
  // Never overwrite protocol.json from worker state updates; always keep protocol overlay authoritative
  applyProtocolOverlayToState(state);
  const saved = atomicWriteJson(getSwarmStateWriteFilePath(), state);
  if (state.activeProjectId !== previousProjectId) syncPipelineConfigs();
  return exposeBoard(saved);
});

export const switchProject = swarmTransaction((projectId) => {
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
  state.builderLoop = target.builderLoop;
  state.queenLastSummary = target.queenLastSummary;
  state.queenLastReviewedAt = target.queenLastReviewedAt;
  state.bees = Array.isArray(target.bees) ? target.bees : [];
  return writeSwarmState(state, { touchActivity: false });
});

export const registerWorkspaceProject = swarmTransaction((cwdOrDir = null, { activate = true } = {}) => {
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
    state.builderLoop = target.builderLoop;
    state.queenLastSummary = target.queenLastSummary;
    state.queenLastReviewedAt = target.queenLastReviewedAt;
    state.bees = Array.isArray(target.bees) ? target.bees : [];
  } else if (state.activeProjectId === matchedId) {
    const target = state.projects[matchedId];
    state.header = target.header;
  }

  writeSwarmState(state, { touchActivity: created });
  return { project: state.projects[matchedId], created, activated: state.activeProjectId === matchedId, state };
});

export const addProject = swarmTransaction(({ name, path: projectPath = '' }) => {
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
  state.builderLoop = slice.builderLoop;
  state.queenLastSummary = slice.queenLastSummary;
  state.queenLastReviewedAt = slice.queenLastReviewedAt;
  state.bees = slice.bees;
  writeSwarmState(state);
  return { project: slice, state };
});

export const setProjectBenchmarks = swarmTransaction((projectId, benchmarks, { persistHive = false } = {}) => {
  const state = readSwarmState();
  const id = projectId || state.activeProjectId;
  if (!Object.hasOwn(state.projects, id)) throw new Error(`Unknown project "${id}".`);
  const project = state.projects[id];
  const folder = project.path || '';
  if (persistHive && folder) saveBenchmarks(folder, benchmarks);
  project.benchmarks = String(benchmarks ?? '').trim();
  writeSwarmState(state, { touchActivity: false });
  return { projectId: id, benchmarks: project.benchmarks, path: folder, state };
});

export const setSwarmHeader = swarmTransaction(({ title, subtitle, badge }) => {
  const state = readSwarmState();
  if (title !== undefined) state.header.title = String(title);
  if (subtitle !== undefined) state.header.subtitle = String(subtitle);
  if (badge !== undefined) state.header.badge = String(badge);
  return writeSwarmState(state);
});

export const updatePipelineStage = swarmTransaction((patch) => {
  const state = readSwarmState();
  state.pipeline = { ...state.pipeline, ...patch };
  return writeSwarmState(state);
});

export const updateCouncilState = swarmTransaction((patch) => {
  const state = readSwarmState();
  const now = new Date().toISOString();
  state.council = { ...state.council, ...patch, updatedAt: now };
  return writeSwarmState(state);
});

function projectStateSlice(state, projectId) {
  if (!projectId || projectId === state.activeProjectId) return state;
  if (!Object.hasOwn(state.projects, projectId)) throw new Error('Worker project no longer exists');
  return state.projects[projectId];
}

export const updateBuilderLoopState = swarmTransaction((patch, projectId) => {
  const state = readSwarmState();
  const project = projectStateSlice(state, projectId);
  const now = new Date().toISOString();
  if (state.protocol === 'end_now') return state;
  project.builderLoop = { ...project.builderLoop, ...stageInput(patch), updatedAt: now };
  if (project !== state) project.lastActiveAt = now;
  return writeSwarmState(state, { touchActivity: project === state });
});

function identifyReview(entry, providers) {
  const identity = entry?.provider || entry?.model || entry?.modelId || entry?.name;
  const match = findProvider(providers, identity);
  return match ? { ...entry, provider: match.id, name: entry.name || match.name, model: entry.model || match.modelId } : entry;
}

function approvalRequested(verdict) {
  return ['approve', 'approved', 'pass', 'passed', 'clear', 'cleared'].includes(String(verdict || '').trim().toLowerCase());
}

function approvalAllowed(score, target, forceOverride) {
  return Number.isFinite(score) && score >= 0 && score <= 10 && (score >= target || forceOverride === true);
}

function requireApprovalScore(score, target, forceOverride) {
  if (!approvalAllowed(score, target, forceOverride)) {
    throw new Error('Approval requires a score of at least ' + target + '/10 (targetQualityScore) or an explicit forceOverride.');
  }
}

function targetForWorker(state, worker) {
  const project = worker && Object.values(state.projects).find((p) => p.bees.includes(worker));
  return readUsageState(project?.id || state.activeProjectId, { writeDefaults: false }).workflow.targetQualityScore;
}

function visibleVerdict(verdict, target) {
  if (!verdict || typeof verdict !== 'object') return null;
  return approvalRequested(verdict.status) && !approvalAllowed(verdict.score, target, verdict.forceOverride)
    ? { ...verdict, status: 'rework' } : verdict;
}

function normalizeCouncilVerdict(rawVerdict, score, target, forceOverride) {
  const v = String(rawVerdict || '').toLowerCase().trim();
  if (approvalRequested(v) && !approvalAllowed(score, target, forceOverride)) return 'rework';
  if (v === 'approve' || v === 'approved') return 'approved';
  if (v === 'pass' || v === 'passed' || v === 'clear' || v === 'cleared') return 'pass';
  if (['rework', 'reject', 'rejected', 'deny', 'denied', 'bounce', 'fail', 'failed'].includes(v)) return 'rework';
  if (v === 'unscored' || v === 'not_reviewed') return 'unscored';
  if (v === 'pending') return 'pending';
  if (Number.isFinite(score)) return score >= target ? 'approved' : 'rework';
  return 'pending';
}

function normalizeCouncilReviewEntry(entry, fallbackTs, target) {
  if (!entry || typeof entry !== 'object') return null;
  const rawModel = String(entry.model || entry.modelId || entry.provider || entry.name || '').trim();
  const provider = String(entry.provider || '').trim();
  const model = rawModel || provider;
  if (!model && !entry.name) return null;
  const name = String(entry.name || model || provider || 'Reviewer').trim();
  const rawScore = entry.score !== undefined && entry.score !== null && entry.score !== '' ? Number(entry.score) : null;
  const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 10 ? Math.round(rawScore * 10) / 10 : null;
  const verdict = normalizeCouncilVerdict(entry.verdict || entry.status, rawScore, target, entry.forceOverride);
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
  return { model, provider, name, score, verdict, summary, blockers, ts, ...(entry.forceOverride === true ? { forceOverride: true } : {}) };
}

function mergeCouncilReviewsList(baseList, incomingList, fallbackTs, target) {
  const out = [];
  const upsertOne = (raw) => {
    const norm = normalizeCouncilReviewEntry(raw, fallbackTs, target);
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

export function computeCouncilAvgScore(reviews, fallbackReviewScore = null) {
  const scores = (Array.isArray(reviews) ? reviews : [])
    .map((r) => (r && r.score !== null && r.score !== undefined ? Number(r.score) : NaN))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
  if (scores.length > 0) {
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    return Math.round(avg * 10) / 10;
  }
  if (fallbackReviewScore !== null && fallbackReviewScore !== undefined) {
    const fb = Number(fallbackReviewScore);
    if (Number.isFinite(fb) && fb >= 0 && fb <= 10) return Math.round(fb * 10) / 10;
  }
  return null;
}

function normalizeLegacyCouncilReviews(rawReviews, target, { reviewScore = null, summary = '', audit = null, ts = null } = {}) {
  let list = mergeCouncilReviewsList([], rawReviews, ts, target);
  if (list.length === 0 && audit && typeof audit === 'object' && (audit.model || (audit.score !== undefined && audit.score !== null) || audit.summary)) {
    const entry = normalizeCouncilReviewEntry({
      model: audit.model || audit.provider || 'Reviewer',
      provider: audit.provider,
      name: audit.name,
      score: audit.score,
      verdict: audit.verdict || audit.status,
      summary: audit.summary,
      blockers: audit.blockers,
      ts: audit.ts || ts,
    }, ts, target);
    if (entry) list = [entry];
  }
  if (list.length === 0 && reviewScore !== null && reviewScore !== undefined && Number.isFinite(Number(reviewScore))) {
    const cleanReviewNote = /^COUNCIL REVIEW\b/i.test(String(summary || ''))
      ? String(summary).replace(/^COUNCIL REVIEW\s*\([^)]*\)\s*:?\s*/i, '').trim()
      : '';
    const entry = normalizeCouncilReviewEntry({
      model: 'Reviewer',
      score: Number(reviewScore),
      summary: cleanReviewNote,
      ts,
    }, ts, target);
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

export const upsertBee = swarmTransaction((patch, projectId) => {
  if (!patch || !patch.id) {
    throw new Error('upsertBee requires an id');
  }
  patch = stageInput(patch);
  const state = readSwarmState();
  const project = projectStateSlice(state, projectId);
  const now = new Date().toISOString();
  const idx = project.bees.findIndex((b) => b.id === patch.id);
  const existing = idx >= 0 ? project.bees[idx] : null;

  // A user retry explicitly requeues cancelled IDs. Late runner callbacks cannot.
  if (isCancelled(existing) || (state.protocol === 'end_now' &&
      (patch.status !== 'stopped' || isPidAlive(existing?.pid)))) return state;

  const rawStatus = patch.status === 'finished' ? 'done' : patch.status;
  const renewed = existing?.status === 'stale' && patch.lastHeartbeatAt != null;
  const status = VALID_BEE_STATUSES.has(rawStatus)
    ? rawStatus
    : (renewed ? 'working' : existing?.status || 'working');
  const newRun = status === 'working' && (!existing || !isRunning(existing));
  const pid = patch.pid !== undefined ? (patch.pid === null ? null : Number(patch.pid))
    : newRun ? null : existing?.pid ?? null;

  const isTerminal = status === 'lost' || status === 'done' || status === 'failed' || status === 'stopped';
  const titleVal = patch.title !== undefined
    ? String(patch.title)
    : (patch.name !== undefined ? String(patch.name) : (existing?.title || String(patch.id)));

  const nextSummary = patch.summary !== undefined ? String(patch.summary) : (existing?.summary || '');
  const rawBuilderScore = patch.builderScore !== undefined
    ? patch.builderScore
    : (patch.iteratorScore !== undefined ? patch.iteratorScore : existing?.builderScore);
  const parsedBuilderScore = rawBuilderScore != null && rawBuilderScore !== '' && Number.isFinite(Number(rawBuilderScore))
    ? Math.round(Number(rawBuilderScore) * 10) / 10
    : null;
  const rawReviewScore = patch.reviewScore !== undefined
    ? (patch.reviewScore === null ? null : Number(patch.reviewScore))
    : (existing?.reviewScore ?? null);
  const { workflow, providers } = readUsageState(projectId || state.activeProjectId, { writeDefaults: false });
  const target = workflow.targetQualityScore;
  const stages = patch.stages ?? existing?.stages ?? stageAssignments(workflow);
  const selected = providers[patch.provider ?? existing?.provider ?? (isQueenBee(patch) ? stages.approver : stages.builder)];
  const approvalScore = patch.approvalScore === undefined ? existing?.approvalScore ?? null : patch.approvalScore;
  const approvalVerdict = patch.approvalVerdict === undefined ? existing?.approvalVerdict ?? null : patch.approvalVerdict;
  const forceOverride = patch.approvalVerdict === undefined && patch.approvalScore === undefined
    ? existing?.forceOverride === true : patch.forceOverride === true;
  if (approvalRequested(approvalVerdict) && (patch.approvalVerdict !== undefined || patch.approvalScore !== undefined)) {
    requireApprovalScore(approvalScore, target, forceOverride);
  }
  const baseReviews = Array.isArray(existing?.councilReviews) ? existing.councilReviews : [];
  let nextCouncilReviews = Array.isArray(patch.councilReviews)
    ? mergeCouncilReviewsList([], patch.councilReviews.map(r => identifyReview(r, providers)), now, target)
    : (patch.councilReview && typeof patch.councilReview === 'object'
      ? mergeCouncilReviewsList(baseReviews, [identifyReview(patch.councilReview, providers)], now, target)
      : mergeCouncilReviewsList([], baseReviews, existing?.updatedAt || now, target));
  nextCouncilReviews = normalizeLegacyCouncilReviews(nextCouncilReviews, target, {
    reviewScore: rawReviewScore,
    summary: nextSummary,
    ts: now,
  });
  const councilAvgScore = computeCouncilAvgScore(nextCouncilReviews, rawReviewScore);
  const effectiveReviewScore = Number.isFinite(rawReviewScore) ? rawReviewScore : councilAvgScore;
  const runner = patch.runner ?? existing?.runner;
  const exitCode = patch.exitCode ?? (isTerminal ? existing?.exitCode : null);

  const merged = {
    id: String(patch.id),
    title: titleVal,
    name: titleVal,
    model: patch.model !== undefined ? String(patch.model) : (existing?.model || selected?.name || patch.provider || 'Worker'),
    ...(runner != null ? { runner: String(runner) } : {}),
    provider: patch.provider !== undefined ? String(patch.provider) : (existing?.provider || selected?.id || ''),
    role: patch.role !== undefined ? String(patch.role) : (existing?.role || (isQueenBee(patch) ? 'queen' : 'worker')),
    effort: patch.effort !== undefined ? String(patch.effort) : (existing?.effort || null),
    status,
    ...(Number.isInteger(exitCode) ? { exitCode } : {}),
    pid,
    log: patch.log !== undefined ? (patch.log || null) : (existing?.log || null),
    summary: nextSummary,
    score: patch.score !== undefined ? (patch.score === null ? null : Number(patch.score)) : (existing?.score ?? null),
    stages,
    builderScore: parsedBuilderScore,
    escalatorScore: patch.escalatorScore !== undefined ? patch.escalatorScore : existing?.escalatorScore ?? null,
    reviewScore: effectiveReviewScore,
    councilReviews: nextCouncilReviews,
    councilAvgScore,
    approvalScore, approvalVerdict, forceOverride,
    builderAttempts: patch.builderAttempts !== undefined ? Number(patch.builderAttempts) : (existing?.builderAttempts ?? 0),
    maxBuilderAttempts: patch.maxBuilderAttempts !== undefined ? Number(patch.maxBuilderAttempts) : (existing?.maxBuilderAttempts ?? workflow.maxSelfLoopTries),
    escalationAttempts: patch.escalationAttempts !== undefined ? Number(patch.escalationAttempts) : (existing?.escalationAttempts ?? 0),
    maxEscalationAttempts: patch.maxEscalationAttempts !== undefined ? Number(patch.maxEscalationAttempts) : (existing?.maxEscalationAttempts ?? workflow.maxEscalationTries),
    escalated: patch.escalated !== undefined ? Boolean(patch.escalated) : Boolean(existing?.escalated),
    awaitingApproval: patch.awaitingApproval !== undefined ? Boolean(patch.awaitingApproval) : Boolean(existing?.awaitingApproval),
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
    lastHeartbeatAt: status === 'working'
      ? (patch.lastHeartbeatAt ?? (!existing ? patch.startedAt : null) ?? now)
      : (existing?.lastHeartbeatAt ?? null),
    startedAt: patch.startedAt || (newRun ? now : existing?.startedAt) || now,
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
});

export const removeBee = swarmTransaction((id) => {
  const state = readSwarmState();
  const before = state.bees.length;
  state.bees = state.bees.filter((b) => b.id !== id);
  writeSwarmState(state);
  return { removed: before - state.bees.length, state };
});

export const clearFailedBees = swarmTransaction(() => {
  const state = readSwarmState();
  const now = new Date().toISOString();
  let cleared = 0;
  for (const bee of state.bees) {
    if (bee.status === 'failed' && !bee.archivedFailure) {
      bee.archivedFailure = true;
      bee.awaitingApproval = false;
      bee.endedAt = bee.endedAt || now;
      bee.updatedAt = now;
      if (!bee.summary) bee.summary = 'Cleared failure';
      cleared += 1;
    }
  }
  writeSwarmState(state);
  return { cleared, state };
});

export function heartbeatTimeoutMs() {
  const ms = Number(process.env.HIVEMIND_HEARTBEAT_TIMEOUT_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : 120_000;
}

const isRunning = (bee) => bee.status === 'working' || bee.status === 'stale';
const isCancelling = (bee) => bee.status === 'cancelling' || bee.status === 'kill_failed';
const isCancelled = (bee) => bee && (bee.status === 'stopped' || isCancelling(bee));
const needsAttention = (bee) => (bee.status === 'failed' && !bee.archivedFailure) ||
  bee.status === 'queued' || bee.status === 'lost' || isCancelling(bee);
const isHistory = (bee) => bee.status === 'done' || bee.status === 'stopped' ||
  (bee.status === 'failed' && bee.archivedFailure);

function leaseStatus(bee, nowMs, timeoutMs) {
  if (isPidAlive(bee.pid)) return 'working';
  let last = [bee.lastHeartbeatAt, bee.updatedAt, bee.startedAt]
    .map((time) => typeof time === 'number' ? time : Date.parse(time))
    .find(Number.isFinite) ?? 0;
  if (bee.log) {
    try { last = Math.max(last, fs.statSync(bee.log).mtimeMs); } catch { /* no progress */ }
  }
  const age = nowMs - last;
  return age >= timeoutMs ? 'lost' : age >= timeoutMs / 2 ? 'stale' : 'working';
}

export function projectWorkerCount(state, projectId, launchingId) {
  const project = state.projects[projectId ?? state.activeProjectId];
  const now = Date.now();
  const timeout = heartbeatTimeoutMs();
  return (project?.bees || []).filter((bee) => {
    if (isQueenBee(bee)) return false;
    if (isCancelling(bee)) return isPidAlive(bee.pid);
    if (!isRunning(bee)) return false;
    // A coordinator may have already reserved this worker's slot, or a
    // previous self-loop pass may have just exited under the same ID.
    if (bee.id === launchingId) return isPidAlive(bee.pid);
    return leaseStatus(bee, now, timeout) !== 'lost';
  }).length;
}

// Supplied snapshots (including dry runs) are evaluated in memory only.
// Persisted sweeps always read the latest board while holding its lock.
export function reconcileDeadBees(state = null, { nowMs = Date.now(), timeoutMs = heartbeatTimeoutMs() } = {}) {
  if (!state) {
    return withStateTransaction(getSwarmStateWritePath(), () => {
      const result = reconcileDeadBees(readSwarmState(), { nowMs, timeoutMs });
      if (result.reconciled) writeSwarmState(result.state, { touchActivity: false });
      return result;
    });
  }
  const now = new Date(nowMs).toISOString();
  let reconciled = 0;
  for (const project of Object.values(state.projects || { active: state })) {
    for (const bee of project.bees || []) {
      let status;
      if (isCancelling(bee)) {
        if (isPidAlive(bee.pid)) continue;
        status = 'stopped';
      } else if (isRunning(bee)) {
        status = leaseStatus(bee, nowMs, timeoutMs);
      } else continue;
      if (status === bee.status) continue;
      // Do not refresh the legacy timestamp fallback when marking a lease stale.
      bee.lastHeartbeatAt ??= bee.updatedAt || bee.startedAt || new Date(0).toISOString();
      bee.status = status;
      bee.updatedAt = now;
      if (status === 'lost' || status === 'stopped') {
        bee.endedAt = now;
        bee.awaitingApproval = false;
        if (status === 'lost') bee.summary = 'Worker lost: heartbeat lease expired without a live PID or log progress.';
      }
      reconciled++;
    }
  }
  return { reconciled, state };
}

export const pruneStaleBees = swarmTransaction(() => {
  const state = readSwarmState();
  const before = state.bees.length;
  state.bees = state.bees.filter((b) => b.status !== 'stopped' && b.status !== 'lost');
  writeSwarmState(state);
  return { pruned: before - state.bees.length, state };
});

export const recordCouncilReview = swarmTransaction(({ id, score, summary, provider }) => {
  if (!id) throw new Error('recordCouncilReview requires an id');
  const numScore = Number(score);
  if (Number.isNaN(numScore) || numScore < 0 || numScore > 10) {
    throw new Error(`Invalid council review score "${score}". Expected 0..10.`);
  }
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);

  if (isCancelled(bee) || state.protocol === 'end_now') throw new Error('Worker cancelled.');
  const target = targetForWorker(state, bee);
  const { workflow, providers } = readUsageState(state.activeProjectId, { writeDefaults: false });
  const seat = provider ?? bee.stages?.reviewCouncil?.[0] ?? workflow.stages.reviewCouncil[0];
  const reviewer = Object.hasOwn(providers, seat) && providers[seat];
  if (!reviewer) throw new Error('Unknown reviewer ' + seat);
  bee.reviewScore = numScore;
  bee.councilReviews = mergeCouncilReviewsList(bee.councilReviews || [], [{
    model: reviewer.modelId || seat, provider: seat, name: reviewer.name,
    score: numScore,
    verdict: numScore >= target ? 'approved' : 'rework',
    summary: summary || '',
    blockers: [],
    ts: now,
  }], now, target);
  bee.councilAvgScore = computeCouncilAvgScore(bee.councilReviews, numScore);
  bee.awaitingApproval = true;
  bee.updatedAt = now;
  const tag = `COUNCIL REVIEW (${numScore}/10)`;
  bee.summary = summary ? `${tag}: ${summary}` : tag;

  state.builderLoop = {
    ...state.builderLoop,
    reviewScore: numScore,
    summary: bee.summary,
    updatedAt: now,
  };
  writeSwarmState(state);
  return { bee, state };
});

export const recordApproval = swarmTransaction(({ id, score, verdict, summary, forceOverride = false }) => {
  if (!id) throw new Error('recordApproval requires an id');
  const numScore = Number(score);
  if (score == null || score === '' || !Number.isFinite(numScore) || numScore < 0 || numScore > 10) {
    throw new Error(`Invalid approval score "${score}". Expected 0..10.`);
  }
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);

  if (isCancelled(bee) || bee.status === 'failed' || state.protocol === 'end_now') {
    throw new Error('Retry this worker before reviewing a cancelled or failed attempt.');
  }
  const target = targetForWorker(state, bee);
  const approved = (!verdict || approvalRequested(verdict)) && approvalAllowed(numScore, target, forceOverride);
  bee.forceOverride = approved && forceOverride === true;
  bee.approvalScore = numScore;
  bee.approvalVerdict = approved ? 'approve' : 'deny';
  bee.score = numScore;
  bee.awaitingApproval = !approved;
  bee.status = approved ? 'done' : 'queued';
  bee.endedAt = approved ? (bee.endedAt || now) : null;
  bee.updatedAt = now;
  const tag = approved ? `FINAL APPROVED (${numScore}/10)` : `FINAL REJECTED (${numScore}/10 — rework required)`;
  bee.summary = summary ? `${tag}: ${summary}` : tag;

  state.builderLoop = {
    ...state.builderLoop,
    approvalScore: numScore,
    approvalStatus: approved ? 'approved' : 'rejected',
    status: approved ? 'approved' : 'rework',
    summary: bee.summary,
    updatedAt: now,
  };
  state.queenLastSummary = bee.summary;
  state.queenLastReviewedAt = now;

  writeSwarmState(state);
  return { bee, approved, state };
});

function prepareRetry(state, bee) {
  if (state.protocol === 'end_now' || isCancelling(bee)) throw new Error('Worker cancelled by END NOW or stop request.');
  if (!isRunning(bee)) bee.pid = null;
  delete bee.cancelRequestedAt;
}

export const requestBeeIterate = swarmTransaction((id, extraRounds = 3, { provider, model, note } = {}) => {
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
  prepareRetry(state, bee);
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
});

export const retryBee = swarmTransaction((id) => {
  const state = readSwarmState();
  const now = new Date().toISOString();
  const bee = state.bees.find((b) => b.id === id);
  if (!bee) throw new Error(`Unknown bee: ${id}`);
  prepareRetry(state, bee);
  bee.status = 'queued';
  bee.archivedFailure = false;
  bee.endedAt = null;
  bee.updatedAt = now;
  bee.summary = 'Retry requested by user — queued for autonomous re-run.';
  writeSwarmState(state);
  return { bee, state };
});

function markCancellation(bee, now) {
  bee.cancelRequestedAt = now;
  bee.updatedAt = now;
  bee.awaitingApproval = false;
  bee.iterateRequested = false;
  bee.status = 'cancelling';
  bee.endedAt = null;
}

// Only signal explicitly tracked PIDs. A log basename in another process's
// command line is not proof of worker ownership.
function finishCancellation(bee, killProcesses, killed, reason) {
  const alive = isPidAlive(bee.pid);
  if (alive && killProcesses && terminateWorker(bee.pid)) killed.add(bee.pid);
  const stopped = !isPidAlive(bee.pid);
  bee.status = stopped ? 'stopped' : killProcesses ? 'kill_failed' : 'cancelling';
  bee.updatedAt = new Date().toISOString();
  bee.endedAt = stopped ? bee.updatedAt : null;
  bee.summary = stopped ? reason : reason + ' - PID ' + bee.pid + ' is still alive (' + bee.status + ')';
}

// Commit the cancellation fence before waiting on the OS. A crash or a
// blocked process must leave a visible, retryable cancellation request.
const requestCancellation = swarmTransaction((id, now) => {
  const state = readSwarmState();
  const bee = state.bees.find(b => b.id === id);
  if (!bee) throw new Error('Unknown bee: ' + id);
  if (!isRunning(bee) && !isCancelling(bee) && bee.status !== 'queued') return { bee, state, killed: false };
  markCancellation(bee, now);
  writeSwarmState(state);
  return null;
});

const completeCancellation = swarmTransaction((id, now) => {
  const state = readSwarmState();
  const bee = state.bees.find(b => b.id === id);
  if (!bee) throw new Error('Unknown bee: ' + id);
  const killed = new Set();
  if (bee.status === 'cancelling' && bee.cancelRequestedAt === now) {
    finishCancellation(bee, true, killed, 'Stopped by user');
    writeSwarmState(state);
  }
  return { bee, killed: killed.has(bee.pid), state };
});

export function stopSingleBee(id) {
  const now = new Date().toISOString();
  return requestCancellation(id, now) ?? completeCancellation(id, now);
}

// Serialize protocol switches separately. The cancellation signal must be
// visible even when a worker is still committing a board update.
const protocolTransition = lockTransition(() => getProtocolWritePath() + '.transition');
export const setSwarmProtocol = protocolTransition((protocol, reason = '', { killProcesses = true } = {}) => {
  const raw = String(protocol || '').toLowerCase().trim();
  if (!VALID_PROTOCOLS.has(raw)) {
    throw new Error('Invalid protocol "' + protocol + '". Expected full_send (full_tilt), normal, wind_down, or end_now.');
  }
  const norm = normalizeProtocol(raw);
  const now = new Date().toISOString();
  // Publish the stop before walking projects, waiting for PIDs, or repairing
  // the board. Keep its ID on resume so a short END NOW cannot be missed.
  const overlay = withStateTransaction(getProtocolWritePath(), () => {
    const prev = readProtocolOverlay() || readStore(getSwarmStatePath(), {}, getSwarmStateWritePath()) || {};
    return writeProtocolFile({
      protocol: norm,
      lastRunProtocol: isRunProtocol(norm) ? norm : prev.lastRunProtocol,
      protocolUpdatedAt: now,
      protocolReason: String(reason || ''),
      lastEndNowId: norm === 'end_now' ? randomUUID() : prev.lastEndNowId,
    });
  });
  if (norm === 'end_now') requestBoardCancellation(now);
  return applyProtocolToBoard(overlay, killProcesses);
});

const requestBoardCancellation = swarmTransaction(now => {
  const state = readSwarmState();
  for (const project of Object.values(state.projects)) {
    for (const bee of project.bees || []) {
      if (isRunning(bee) || isCancelling(bee) || bee.status === 'queued') markCancellation(bee, now);
    }
    if (project.builderLoop?.status === 'running') project.builderLoop.status = 'stopped';
  }
  writeSwarmState(state, { touchActivity: false });
});

const applyProtocolToBoard = swarmTransaction((overlay, killProcesses) => {
  const { protocol: norm, protocolUpdatedAt: now } = overlay;
  const state = readSwarmState();
  state.pipeline.activeSkill = norm.replace('_', '-');
  const killed = new Set();
  const stoppedIds = [], cancellingIds = [], killFailedIds = [];
  if (norm === 'end_now') {
    const pending = Object.values(state.projects).flatMap(project => project.bees || [])
      .filter(bee => bee.status === 'cancelling' && bee.cancelRequestedAt === now);
    for (const bee of pending) {
      finishCancellation(bee, killProcesses, killed, 'END NOW requested');
      if (bee.status === 'stopped') stoppedIds.push(bee.id);
      else if (bee.status === 'kill_failed') killFailedIds.push(bee.id);
      else cancellingIds.push(bee.id);
    }
    if (!overlay.protocolReason) {
      overlay.protocolReason = 'END NOW: ' + stoppedIds.length + ' stopped, ' +
        cancellingIds.length + ' cancelling, ' + killFailedIds.length + ' kill_failed';
      withStateTransaction(getProtocolWritePath(), () => writeProtocolFile(overlay));
    }
  }
  writeSwarmState(state, { touchActivity: false });
  return { protocol: norm, lastRunProtocol: overlay.lastRunProtocol, killedPids: [...killed],
    stoppedIds, cancellingIds, killFailedIds, state };
});

// ---------- Attempt Trails Store (attempt_trails.json) ----------

function readAttemptTrailsRaw() {
  const j = readStore(getAttemptTrailsPath(), null);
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
  const trail = readAttemptTrail(workerId);
  return stageOutput({ ...trail, reviewScore: trail.councilAvgScore,
    approvalScore: trail.verdict?.score ?? null, approvalVerdict: trail.verdict?.status ?? null });
}

function readAttemptTrail(workerId) {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const store = readAttemptTrailsRaw();
  const s = readSwarmState();
  const worker = findBeeAnywhere(s, workerId);
  const target = targetForWorker(s, worker);
  const stored = store.trails[workerId] || null;
  const fallback = defaultTrailForWorker(worker);

  const verdict = visibleVerdict(stored?.verdict, target);
  const audit = stored?.audit && typeof stored.audit === 'object' ? stored.audit : null;
  const rawCouncil = mergeCouncilReviewsList(
    worker?.councilReviews || [],
    stored?.councilReviews || [],
    stored?.updatedAt || worker?.updatedAt || null, target,
  );
  const councilReviews = normalizeLegacyCouncilReviews(rawCouncil, target, {
    reviewScore: worker?.reviewScore ?? null,
    summary: worker?.summary || '',
    audit,
    ts: stored?.updatedAt || worker?.updatedAt || null,
  });
  const councilAvgScore = computeCouncilAvgScore(councilReviews, worker?.reviewScore ?? audit?.score ?? null);
  const builderScore = Number.isFinite(stored?.builderScore)
    ? stored.builderScore
    : (Number.isFinite(worker?.builderScore) ? worker.builderScore : null);

  if (!stored) {
    return { ok: true, workerId, ...fallback, councilReviews, councilAvgScore, builderScore };
  }

  return {
    ok: true,
    workerId,
    status: verdict?.status || fallback.status,
    score: verdict?.score ?? null,
    builderScore,
    stages: Array.isArray(stored.stages) ? stored.stages : fallback.stages,
    verdict,
    audit,
    councilReviews,
    councilAvgScore,
    attempts: Array.isArray(stored.attempts) ? stored.attempts : fallback.attempts,
    completion: { ...fallback.completion, ...(stored.completion || {}) },
  };
}

const attemptTransaction = stateTransaction(getAttemptTrailsPath);
export const upsertAttempt = swarmTransaction(attemptTransaction((workerId, data = {}) => {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const now = new Date().toISOString();
  const store = readAttemptTrailsRaw();
  const state = readSwarmState();
  const bee = findBeeAnywhere(state, workerId);
  if (isCancelled(bee) || state.protocol === 'end_now') return getAttemptTrail(workerId);
  const target = targetForWorker(state, bee);
  data = stageInput(data);
  const { providers } = readUsageState(state.activeProjectId, { writeDefaults: false });
  const prev = store.trails[workerId] || {};
  const next = { ...prev };

  if (Array.isArray(data.stages)) next.stages = data.stages;
  if (data.approvalScore !== undefined || data.approvalVerdict !== undefined) {
    data.verdict = { ...data.verdict,
      ...(data.approvalScore !== undefined ? { score: data.approvalScore } : {}),
      ...(data.approvalVerdict !== undefined ? { status: data.approvalVerdict } : {}) };
  }
  if (data.verdict && typeof data.verdict === 'object') {
    next.verdict = { ...(prev.verdict || {}), ...data.verdict };
    const newDecision = data.verdict.score !== undefined || data.verdict.status !== undefined;
    if (newDecision) next.verdict.forceOverride = data.forceOverride === true || data.verdict.forceOverride === true;
    if (approvalRequested(next.verdict.status)) {
      requireApprovalScore(next.verdict.score, target, next.verdict.forceOverride);
    }
  }
  if (data.audit && typeof data.audit === 'object') next.audit = { ...(prev.audit || {}), ...data.audit };
  if (data.completion && typeof data.completion === 'object') next.completion = { ...(prev.completion || {}), ...data.completion };

  const incomingBuilder = data.builderScore !== undefined ? data.builderScore : data.iteratorScore;
  if (incomingBuilder !== undefined && incomingBuilder !== null && Number.isFinite(Number(incomingBuilder))) {
    next.builderScore = Math.round(Number(incomingBuilder) * 10) / 10;
  }

  let councilReviews = mergeCouncilReviewsList([], prev.councilReviews || [], prev.updatedAt || now, target);
  if (Number.isFinite(data.reviewScore)) {
    data.councilReview = { provider: bee?.stages?.reviewCouncil?.[0], score: data.reviewScore, ...data.councilReview };
  }
  if (Array.isArray(data.councilReviews)) {
    councilReviews = mergeCouncilReviewsList([], data.councilReviews.map(r => identifyReview(r, providers)), now, target);
  }
  if (data.councilReview && typeof data.councilReview === 'object') {
    councilReviews = mergeCouncilReviewsList(councilReviews, [identifyReview(data.councilReview, providers)], now, target);
  }
  if (councilReviews.length === 0 && next.audit) {
    councilReviews = normalizeLegacyCouncilReviews([], target, { audit: next.audit, ts: now });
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
  writeStore(getAttemptTrailsPath(), store);

  // Mirror structured scores & per-seat council reviews onto matching worker in cli_swarm_state.json
  const hasBeeSync = councilReviews.length > 0 ||
    Number.isFinite(next.builderScore) ||
    Number.isFinite(Number(data.verdict?.score));
  if (hasBeeSync && bee) {
    if (councilReviews.length > 0) {
      bee.councilReviews = mergeCouncilReviewsList(bee.councilReviews || [], councilReviews, now, target);
      bee.councilAvgScore = computeCouncilAvgScore(bee.councilReviews, bee.reviewScore);
      if (bee.councilAvgScore !== null) bee.reviewScore = bee.councilAvgScore;
    }
    if (Number.isFinite(next.builderScore)) {
      bee.builderScore = next.builderScore;
    }
    if (data.verdict && data.verdict.score !== undefined && data.verdict.score !== null && Number.isFinite(Number(data.verdict.score))) {
      const vScore = Number(data.verdict.score);
      bee.forceOverride = next.verdict.forceOverride === true;
      bee.approvalScore = vScore;
      bee.score = vScore;
      const vStatus = String(next.verdict.status || '').toLowerCase();
      if (approvalRequested(vStatus)) { bee.approvalVerdict = 'approve'; bee.awaitingApproval = false; }
      else if (['rework', 'rejected', 'denied', 'deny'].includes(vStatus)) bee.approvalVerdict = 'deny';
    }
    bee.updatedAt = now;
    writeSwarmState(state, { touchActivity: false });
  }

  return getAttemptTrail(workerId);
}));

export const queueWorkerIteration = swarmTransaction((workerId, note = '') => {
  if (!workerId || typeof workerId !== 'string') {
    throw new Error('workerId is required');
  }
  const board = readSwarmState();
  if (board.protocol === 'end_now' || isCancelled(findBeeAnywhere(board, workerId))) throw new Error('Worker cancelled.');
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
});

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
  const { workflow } = readUsageState(projectMeta?.id, { writeDefaults: false });
  const targetScore = workflow.targetQualityScore;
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
    const elapsedSec = Math.max(0, Math.floor(((isRunning(b) ? nowMs : endMs) - startMs) / 1000));
    const logInfo = tailWorkerLog(b.log, 16, 32768);
    const trail = trailsByWorker?.[b.id] || null;
    const mergedReviews = normalizeLegacyCouncilReviews(
      mergeCouncilReviewsList(b.councilReviews || [], trail?.councilReviews || [], trail?.updatedAt || b.updatedAt || null, targetScore),
      targetScore,
      {
        reviewScore: b.reviewScore ?? null,
        summary: b.summary || '',
        audit: trail?.audit || null,
        ts: trail?.updatedAt || b.updatedAt || b.endedAt || null,
      },
    );
    const councilAvgScore = computeCouncilAvgScore(mergedReviews, b.reviewScore ?? trail?.audit?.score ?? null);
    const effectiveBuilderScore = Number.isFinite(b.builderScore)
      ? b.builderScore
      : (Number.isFinite(trail?.builderScore) ? trail.builderScore : null);
    const verdict = visibleVerdict(trail?.verdict || b.verdict, targetScore);
    const trailScore = verdict?.score == null || verdict.score === '' ? NaN : Number(verdict.score);
    const effectiveApprovalScore = Number.isFinite(b.approvalScore)
      ? b.approvalScore
      : (Number.isFinite(trailScore) ? trailScore : null);
    const beeRound = parseBeeRound(b);
    const vRaw = String(b.approvalVerdict || verdict?.status || '').trim().toLowerCase();
    const explicitlyApproved = approvalRequested(vRaw) &&
      approvalAllowed(effectiveApprovalScore, targetScore, b.approvalVerdict ? b.forceOverride : verdict?.forceOverride);
    const supersededShipped = /\bsuperseded\b.*\bshipped\b/i.test(b.summary || '');
    const finishedBeforeLatestRound = latestRoundStartMs > 0 && beeRound === 0 && endMs > 0 && endMs < latestRoundStartMs;
    const isOlderRoundDone = b.status === 'done' && !b.archivedFailure &&
      ((beeRound > 0 && latestRound > 0 && beeRound < latestRound) || finishedBeforeLatestRound);
    const isRejected = (approvalRequested(vRaw) && !explicitlyApproved) || (
      ['bounce', 'reject', 'rejected', 'deny', 'denied', 'rework'].includes(vRaw) ||
      (!explicitlyApproved && /^FINAL REJECTED\b/i.test(b.summary || '')) ||
      (!explicitlyApproved && Number.isFinite(effectiveApprovalScore) && effectiveApprovalScore < targetScore)
    );
    const historicalShipped = isOlderRoundDone && supersededShipped && !isRejected;
    const effectiveNeedsReview = Boolean(b.awaitingApproval) && !isOlderRoundDone;

    let queenStatus = 'pending';
    if (isCancelled(b) || b.status === 'lost') {
      queenStatus = 'stopped';
    } else if (isRejected || b.status === 'failed') {
      queenStatus = 'denied';
    } else if (explicitlyApproved || approvalAllowed(effectiveApprovalScore, targetScore) || historicalShipped) {
      queenStatus = 'approved';
    } else if (effectiveNeedsReview) {
      queenStatus = 'reviewing';
    } else if (b.status === 'done' && !b.archivedFailure && !Number.isFinite(effectiveApprovalScore)) {
      queenStatus = 'unscored';
    }

    return {
      ...b,
      stages: b.stages ?? stageAssignments(workflow),
      builderScore: effectiveBuilderScore,
      approvalScore: effectiveApprovalScore,
      reviewScore: Number.isFinite(b.reviewScore) ? b.reviewScore : councilAvgScore,
      councilReviews: mergedReviews,
      councilAvgScore,
      verdict,
      attempts: Array.isArray(trail?.attempts) ? trail.attempts : (b.attempts || []),
      projectId: projectMeta?.id || b.projectId || null,
      projectName: projectMeta?.name || b.projectName || null,
      isQueen: isQueenBee(b),
      elapsedSec,
      historicalShipped,
      awaitingApproval: effectiveNeedsReview,
      queenStatus,
      logExists: logInfo.exists,
      logAgeSec: logInfo.ageSec,
      latestActivity: logInfo.latestLine || b.summary || '',
      recentLines: logInfo.lines,
    };
  });
}

export function buildSwarmSnapshot(options = {}) {
  const { state } = reconcileDeadBees();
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

  const activeQueen = enriched.find((b) => b.isQueen && isRunning(b)) || null;
  const lastFinishedQueen = enriched.find((b) => b.isQueen && !isRunning(b)) || null;
  const queen = activeQueen
    ? { active: true, bee: activeQueen }
    : {
        active: false,
        bee: lastFinishedQueen,
        lastSummary: lastFinishedQueen?.summary || state.queenLastSummary || 'Standby — waiting for wave sign-off.',
        lastReviewedAt: lastFinishedQueen?.endedAt || state.queenLastReviewedAt,
      };

  const working = enriched.filter((b) => isRunning(b) && (!activeQueen || b.id !== activeQueen.id));
  const failedQueued = enriched.filter(needsAttention);
  const finished = enriched.filter(isHistory);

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
      const reviewingCount = nonQueen.filter((b) => b.awaitingApproval).length;
      const activeWorkers = nonQueen.filter((b) => isRunning(b)).length;
      const issuesCount = nonQueen.filter((b) => (needsAttention(b) && b.status !== 'queued') || b.status === 'stopped').length;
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
        failedWorkers: nonQueen.filter((b) => (b.status === 'failed' && !b.archivedFailure) || b.status === 'lost' || b.status === 'kill_failed').length,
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
  const globalActiveQueen = globalAllBees.find((b) => b.isQueen && isRunning(b)) || activeQueen;
  const globalWorking = globalAllBees.filter((b) => isRunning(b) && (!globalActiveQueen || b.id !== globalActiveQueen.id)).sort(sortNewest);
  const globalFailedQueued = globalAllBees.filter(needsAttention).sort(sortNewest);
  const globalFinished = globalAllBees.filter(isHistory).sort(sortNewest);
  const lifecycleCounts = (list) => Object.fromEntries(['stale', 'lost', 'cancelling', 'kill_failed'].map(
    (status) => [status, list.filter((b) => b.status === status).length],
  ));
  const globalCounts = {
    ...lifecycleCounts(globalAllBees),
    total: globalAllBees.length,
    working: globalWorking.length + (globalActiveQueen ? 1 : 0),
    failed: globalFailedQueued.filter((b) => b.status === 'failed').length,
    queued: globalFailedQueued.filter((b) => b.status === 'queued').length,
    finished: globalFinished.filter((b) => b.status === 'done').length,
    stopped: globalFinished.filter((b) => b.status === 'stopped').length,
    awaitingApproval: globalAllBees.filter((b) => b.awaitingApproval).length,
    projectCount: projects.length,
  };

  const activeProject = projects.find((p) => p.id === state.activeProjectId) || projects[0] || null;
  const projectsStoreSnap = options.projectsStore || (process.env.HIVEMIND_SWARM_STATE_PATH && !process.env.HIVEMIND_CONFIG_DIR ? null : getProjectsSnapshot());
  const wave = resolveWaveForActiveProject(activeProject?.path || null, projectsStoreSnap);

  return legacySnapshot({
    stages: stageAssignments(readUsageState(state.activeProjectId, { writeDefaults: false }).workflow),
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
    builderLoop: state.builderLoop,
    queen,
    counts: {
      ...lifecycleCounts(enriched),
      total: totalCount,
      working: totalWorkingCount,
      failed: failedQueued.filter((b) => b.status === 'failed').length,
      queued: failedQueued.filter((b) => b.status === 'queued').length,
      finished: doneCount,
      stopped: finished.filter((b) => b.status === 'stopped').length,
      awaitingApproval: enriched.filter((b) => b.awaitingApproval).length,
    },
    working,
    failedQueued,
    finished,
    boardMessages: (orchestrationMode !== 'swarm' || swarmConfig.sharedBoard) && Array.isArray(boardMessages) ? boardMessages.slice(-200) : [],
    updatedAt: state.updatedAt,
    polledAt: new Date(nowMs).toISOString(),
  });
}

// Named exports remain available to older plugin scripts.
export { updateBuilderLoopState as updateSolLoopState, recordCouncilReview as recordCarbonReview, recordApproval as recordNeonReview };
