import { isDeepStrictEqual } from 'node:util';

// Legacy spellings are accepted at input and projected onto public results
// and JSON mirrors only. The SQLite document and decision logic use roles.
const aliases = {
  solScore: 'builderScore', solAttempts: 'builderAttempts', maxSolAttempts: 'maxBuilderAttempts',
  escalatedToAstra: 'escalated', carbonScore: 'reviewScore', neonScore: 'approvalScore',
  neonVerdict: 'approvalVerdict', neonSignoff: 'approvalStatus', needsNeonReview: 'awaitingApproval',
  awaitingNeonReview: 'awaitingApproval', solLoop: 'builderLoop',
};

export function stageInput(raw, previous) {
  const entry = { ...raw };
  for (const [old, key] of Object.entries(aliases)) {
    // When an old client edits a dual-format mirror, the unchanged canonical
    // copy must not hide its edit. Prefer canonical data on a conflict.
    const aliasEdited = previous && entry[key] === previous[key] && entry[old] !== previous[key];
    if (entry[old] !== undefined && (entry[key] === undefined || aliasEdited)) entry[key] = entry[old];
    delete entry[old];
  }
  if (entry.status === 'escalated_astra') entry.status = 'escalated';
  if (entry.status === 'awaiting_neon') entry.status = 'awaiting_approval';
  if (typeof entry.summary === 'string') {
    entry.summary = entry.summary.replace(/^NEON (APPROVED|REJECTED)\b/i, 'FINAL $1')
      .replace(/^CARBON 2ND-OPINION\b/i, 'COUNCIL REVIEW');
  }
  return entry;
}

export function stageOutput(entry) {
  const out = { ...entry };
  for (const [old, key] of Object.entries(aliases)) {
    if (!Object.hasOwn(entry, key)) continue;
    if (old === 'awaitingNeonReview' ? typeof entry[key] !== 'number' : old === 'needsNeonReview' && typeof entry[key] === 'number') continue;
    out[old] = entry[key];
  }
  return out;
}

const roleAssignments = {
  worker: 'builder', escalation: 'escalator', councilReviewers: 'reviewCouncil', queen: 'approver',
};

// Without a database, retain just the prior assignments in the JSON mirror
// so either generation of settings editor can change its own fields.
export function jsonStageBaseline(state) {
  if (!state?.workflow) return {};
  const slots = wf => ({ stages: Object.fromEntries(Object.values(roleAssignments)
    .map(key => [key, wf?.stages?.[key]])) });
  return { _hiveStageBase: {
    workflow: slots(state.workflow),
    projectWorkflows: Object.fromEntries(Object.entries(state.projectWorkflows || {}).map(([id, wf]) => [id, slots(wf)])),
  } };
}

// Resolve edits made through either settings API against the last committed
// copy. The canonical assignment wins when both clients edited a slot.
function reconcileWorkflow(workflow, previous) {
  if (!workflow?.roles || !workflow.stages || !previous?.stages) return;
  for (const [role, slot] of Object.entries(roleAssignments)) {
    const old = previous.stages[slot];
    const legacy = workflow.roles[role];
    if (legacy !== undefined && isDeepStrictEqual(workflow.stages[slot], old) && !isDeepStrictEqual(legacy, old)) {
      workflow.stages[slot] = legacy;
    }
    if (workflow.stages[slot] !== undefined) workflow.roles[role] = workflow.stages[slot];
  }
}

export function stageDocument(data, convert, previous) {
  if (!data || typeof data !== 'object') return data;
  if (data.workflow && previous && convert === stageInput) {
    reconcileWorkflow(data.workflow, previous.workflow);
    for (const [id, workflow] of Object.entries(data.projectWorkflows || {})) {
      reconcileWorkflow(workflow, previous.projectWorkflows?.[id]);
    }
  }
  if (data.trails) return { ...data, trails: Object.fromEntries(Object.entries(data.trails).map(([id, trail]) => [id, convert(trail, previous?.trails?.[id])])) };
  if (!data.projects && !data.bees) return data;
  const slice = (raw, before) => {
    const item = convert(raw, before);
    if (convert === stageInput && raw.solLoop && before?.builderLoop &&
        isDeepStrictEqual(item.builderLoop, stageOutput(before.builderLoop))) item.builderLoop = raw.solLoop;
    if (item.builderLoop) item.builderLoop = convert(item.builderLoop, before?.builderLoop);
    if (convert === stageOutput && item.builderLoop) item.solLoop = item.builderLoop;
    if (Array.isArray(item.bees)) {
      const prior = new Map((before?.bees || []).map(bee => [bee.id, bee]));
      item.bees = item.bees.map(bee => convert(bee, prior.get(bee.id)));
    }
    return item;
  };
  const out = slice(data, previous);
  if (data.projects) out.projects = Object.fromEntries(Object.entries(data.projects).map(([id, p]) => [id, slice(p, previous?.projects?.[id])]));
  return out;
}

export function legacySnapshot(snapshot) {
  const project = value => ({
    ...value, counts: stageOutput(value.counts),
    working: value.working.map(stageOutput), failedQueued: value.failedQueued.map(stageOutput),
    finished: value.finished.map(stageOutput),
  });
  return stageOutput({ ...project(snapshot), global: project(snapshot.global),
    queen: { ...snapshot.queen, bee: snapshot.queen.bee && stageOutput(snapshot.queen.bee) },
    builderLoop: stageOutput(snapshot.builderLoop) });
}

export function normalizeStageFlags(flags) {
  const map = {
    'sol-score': 'builder-score', 'sol-attempts': 'builder-attempts', 'max-sol-attempts': 'max-builder-attempts',
    'carbon-score': 'review-score', 'neon-score': 'approval-score', 'neon-signoff': 'approval-status', 'neon-verdict': 'approval-verdict',
    'escalated-astra': 'escalated', 'needs-neon-review': 'awaiting-approval',
    'astra-model': 'escalator-model', 'astra-effort': 'escalator-effort', 'max-sol-tries': 'max-builder-tries',
    'sol-loop': 'builder-loop', 'no-sol-loop': 'no-builder-loop',
  };
  for (const [old, key] of Object.entries(map)) {
    if (Object.hasOwn(flags, old)) flags[key] ??= flags[old];
  }
  return flags;
}

export function normalizeStageCommand(command) {
  const map = { 'sol-loop': 'builder-loop', 'neon-review': 'approval-review', 'carbon-review': 'council-review' };
  return Object.hasOwn(map, command) ? map[command] : command;
}

// Direct JavaScript callers can still read or assign an old property without
// introducing two independently mutable scores into the board.
export function exposeBoard(board) {
  const expose = entry => {
    if (!entry) return;
    for (const [old, key] of Object.entries(aliases)) {
      if (old === 'awaitingNeonReview' || !Object.hasOwn(entry, key) || Object.hasOwn(entry, old)) continue;
      Object.defineProperty(entry, old, { configurable: true,
        get() { return this[key]; }, set(value) { this[key] = value; } });
    }
  };
  for (const slice of [board, ...Object.values(board.projects || {})]) {
    expose(slice);
    expose(slice.builderLoop);
    for (const bee of slice.bees || []) expose(bee);
  }
  return board;
}
