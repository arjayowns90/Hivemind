// Step 1.1 Scout / Reader row for Pipeline Workflow settings (Gen 2 modal; Gen 1 uses the same project-settings modal).
export function renderScoutStep({ wf, providers, buildModelOptions, renderCustomDropdown, renderInfoTip, modelDotColor, busy, esc }) {
  const scout = wf.scout || { model: 'off', verbatimCitations: true, summaryCache: true };
  const isOff = !scout.model || scout.model === 'off';
  const prov = providers.find((p) => p.id === scout.model);
  const offOption = {
    value: 'off', label: 'Off', sub: 'Iterator reads files directly', dotColor: '#8a8f98',
    badge: '', badgeCls: '', locked: false, disabled: false, selected: isOff,
  };
  const options = [offOption, ...buildModelOptions(isOff ? null : scout.model, false)];
  const label = isOff ? 'Off' : (prov?.name || scout.model);
  const tog = (field, on, text, tip) => `
    <button type="button" class="hm-scout-toggle ${on ? 'is-on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}"
            data-action="toggle-scout" data-field="${field}" ${busy || isOff ? 'disabled' : ''} title="${esc(tip)}">
      <span class="hm-scout-knob" aria-hidden="true"></span><span>${esc(text)}</span>
    </button>`;
  return `
          <!-- Step 1.1: Scout / Reader (Optional) -->
          <div class="hm-wf-row hm-wf-scout ${isOff ? 'is-off' : ''}">
            <div class="hm-wf-left">
              <span class="hm-wf-step-num hm-wf-step-sub">1.1</span>
              <div class="hm-wf-copy">
                <div class="hm-wf-title-row">
                  <span class="hm-wf-title">Scout / Reader Sub-Agent</span>
                  ${renderInfoTip('Step 1.1 · Scout / Reader (Optional)', 'A cheap model (or a local Ollama / LM Studio model) pre-reads files after a mechanical keyword filter and hands the Iterator a short digest. Every quoted line must carry a verbatim file:line citation that is re-checked against disk; anything that does not match is rejected and the Iterator reads the file itself.')}
                </div>
                <div class="hm-wf-desc">Cheap pre-read with verified file:line citations before the Iterator</div>
              </div>
            </div>
            <div class="hm-wf-controls">
              ${renderCustomDropdown({
                id: 'role-scout',
                className: 'is-stage-model',
                label,
                dotColor: isOff ? '#8a8f98' : modelDotColor(prov?.name || scout.model, prov?.vendor || scout.model),
                subTag: isOff ? '' : 'Scout',
                disabled: busy,
                ariaLabel: 'Model for Scout / Reader',
                onSelectAction: 'change-role',
                extraData: { roleKey: 'scout' },
                options,
              })}
              <div class="hm-scout-toggles">
                ${tog('verbatimCitations', scout.verbatimCitations !== false, 'Verbatim line citations', 'Reject any scout line that is not an exact file:line quote')}
                ${tog('summaryCache', scout.summaryCache !== false, 'Summary cache', 'Reuse our own digests keyed by file hash + query (no provider-side tricks)')}
              </div>
            </div>
          </div>`;
}
