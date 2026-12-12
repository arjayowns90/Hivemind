// On-demand composer shared by both layouts.
export const DISPATCH_EFFORTS = [['low', 'Low'], ['med', 'Med'], ['high', 'High'], ['extra', 'Extra']];

export function renderQuickDispatch({ providers, draft, status, queuedCount, busy, orchestrationMode, esc, renderCustomDropdown, modelDotColor }) {
  const live = (providers || []).filter((p) => p.installed !== false && p.available !== false && p.ready !== false);
  const sel = live.find((p) => p.id === draft.model);
  const router = orchestrationMode === 'swarm' ? 'Coordinator' : 'Queen';
  const autoLabel = `Auto (${router} routes)`;
  const options = [{ value: 'auto', label: autoLabel, sub: `Let the ${router} pick the worker`, dotColor: '#8a8f98', badge: '', badgeCls: '', locked: false, disabled: false, selected: !sel }]
    .concat(live.map((p) => ({
      value: p.id, label: p.name, sub: p.priority === 'SAVE' ? 'Save-locked' : p.modelLabel,
      dotColor: modelDotColor(p.name, p.vendor || p.id), badge: '', badgeCls: '',
      locked: p.priority === 'SAVE', disabled: p.priority === 'SAVE', selected: draft.model === p.id,
    })));
  const picker = renderCustomDropdown({
    id: 'qd-model', className: 'is-stage-model', label: sel ? sel.name : autoLabel,
    dotColor: sel ? modelDotColor(sel.name, sel.vendor || sel.id) : '#8a8f98', subTag: '',
    disabled: busy, ariaLabel: 'Worker model', onSelectAction: 'change-role', extraData: { roleKey: 'qd-model' }, options,
  });
  const pills = DISPATCH_EFFORTS.map(([v, l]) => `
    <button type="button" class="hm-qd-pill ${draft.effort === v ? 'is-on' : ''}" data-action="qd-effort" data-effort="${v}"
            aria-pressed="${draft.effort === v ? 'true' : 'false'}">${l}</button>`).join('');
  const empty = !String(draft.prompt || '').trim();
  return `
        <section id="quick-dispatch" class="hm-quick-dispatch" aria-label="Quick Dispatch">
          <label class="hm-qd-label" for="qd-prompt">Task</label>
          <input id="qd-prompt" class="hm-qd-input" type="text" maxlength="8000" autocomplete="off"
                 placeholder="Describe a task for a worker..." value="${esc(draft.prompt || '')}" aria-label="Task prompt">
          ${picker}
          <div class="hm-qd-pills" role="group" aria-label="Effort">${pills}</div>
          <button type="button" class="hm-qd-btn" data-action="qd-queue" title="Queue for coordinator pickup" ${busy || empty ? 'disabled' : ''}>Queue</button>
          <button type="button" class="hm-qd-btn is-primary" data-action="qd-send" title="Queue in send mode for coordinator pickup" ${busy || empty ? 'disabled' : ''}>Queue (Send)</button>
          <span class="hm-qd-status" role="status">${esc(status || (queuedCount ? `${queuedCount} queued` : ''))}</span>
          <button type="button" data-action="toggle-dispatch" class="hm-qd-dismiss" title="Close (Esc)" aria-label="Close Quick Dispatch">×</button>
        </section>`;
}
