// Only numeric samples have a length. A reset inferred from a timestamp
// is an estimate until the next reading from the provider.
export function quotaReading(provider, window = 'weekly') {
  const pct = provider?.[window + 'Pct'];
  const kind = provider?.telemetry?.[window];
  if (!Number.isFinite(pct) || kind === 'unknown') return { source: 'unknown', width: null, text: 'N/A' };
  const source = kind === 'estimated' ? kind : 'measured';
  return { source, width: Math.max(0, Math.min(100, pct)), text: Math.round(pct) + '%' + (source === 'estimated' ? ' est.' : '') };
}

export function completionReading(done, total) {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0 || done < 0 || done > total) return null;
  return done * 100 / total;
}

export function renderSystemMetrics(metrics, esc, compact = false) {
  const { cpu, ram, gpu } = metrics || {};
  const device = gpu?.name ? esc(gpu.name) : '';
  const number = value => value.toFixed(1).replace(/\.0$/, '');
  const row = (label, sample) => {
    const measured = sample?.source === 'measured' && Number.isFinite(sample.pct);
    const pct = measured ? Math.max(0, Math.min(100, sample.pct)) : null;
    const level = pct >= 90 ? 'critical' : pct >= 78 ? 'warning' : 'normal';
    const capacity = measured && Number.isFinite(sample.usedGB) && Number.isFinite(sample.totalGB)
      ? number(sample.usedGB) + ' / ' + number(sample.totalGB) + ' GB' : '';
    return `<div class="hm-metric" data-level="${level}" data-source="${measured ? 'measured' : 'unknown'}"${capacity ? ` title="${capacity}"` : ''}>
      <div class="hm-metric-label"><span>${label}</span><small>${capacity}</small><b>${measured ? Math.round(pct) + '%' : 'N/A'}</b></div>
      ${measured ? `<div class="hm-metric-track" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></div>` : ''}
    </div>`;
  };
  return `<section class="hm-system-metrics${compact ? ' is-compact' : ''}" aria-label="System Metrics">
    <h3>System Metrics</h3>
    ${row('CPU', cpu)}${row('RAM', ram)}${row('VRAM', gpu)}
    ${device ? `<div class="hm-metric-device"><span title="${device}">${device}</span>${Number.isFinite(gpu.utilizationPct) ? '<b>GPU ' + Math.round(gpu.utilizationPct) + '%</b>' : ''}</div>` : ''}
  </section>`;
}
