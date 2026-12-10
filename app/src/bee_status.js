export function getProjectStatus(project, protocol) {
  if (['end_now', 'stopped', 'halted'].includes(protocol)) return 'attention';
  if (protocol === 'wind_down') return 'paused';
  if ((project.activeWorkers ?? project.working ?? 0) > 0) return 'active';
  if ((project.queuedWorkers ?? project.queued ?? 0) > 0) return 'queued';
  if ((project.failedWorkers ?? project.failed ?? project.issuesCount ?? 0) > 0) return 'attention';
  return 'idle';
}

export function recordedScore(...values) {
  for (const value of values) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) continue;
    const score = Number(value);
    if (Number.isFinite(score) && score >= 0 && score <= 10) return score;
  }
  return null;
}

export function getBeeScore(bee) {
  const attempts = Array.isArray(bee.attempts) ? bee.attempts : [];
  const attemptScores = [];
  for (let i = attempts.length - 1; i >= 0; i--) {
    const attempt = attempts[i];
    attemptScores.push(attempt?.verdict?.score, attempt?.score, attempt?.selfScore);
  }
  return recordedScore(bee.verdict?.score, bee.score, bee.councilAverage, bee.councilAvgScore, bee.neonScore, ...attemptScores, bee.solScore);
}

const EFFORT_DISPLAY = {
  low: 'Low',
  med: 'Medium',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  extra: 'XHigh',
  max: 'Max',
  ultra: 'Ultra',
};

export function formatModelDisplayName(model, provider) {
  const raw = String(model || '').replace(/\s*\(Escalated\)\s*$/i, '').trim();
  if (!raw) {
    if (provider === 'codex') return 'GPT-6.2-Astra';
    if (provider === 'codex_sol') return 'GPT-6.2-Sol';
    if (provider === 'claude') return 'Claude Opus 5.5';
    if (provider === 'gemini_carbon') return 'Gemini 4 Carbon';
    if (provider === 'fable') return 'Claude Fable';
    if (provider === 'gclaude') return 'Google Claude';
    return 'Gemini 4 Neon';
  }
  const low = raw.toLowerCase();
  const isRawSlug = !/\s/.test(raw) && /^[a-z0-9._:-]+$/.test(raw);

  // Extract optional trailing effort suffix from raw CLI slugs (e.g. gemini-4-neon-xhigh, gpt-6.2-sol-ultra).
  let base = low;
  let effortSuffix = '';
  if (isRawSlug) {
    const mEff = base.match(/[-:](low|medium|med|high|xhigh|extra|max|ultra)$/);
    if (mEff) {
      effortSuffix = EFFORT_DISPLAY[mEff[1]] || '';
      base = base.slice(0, -mEff[0].length);
    }
  }

  let formatted = null;
  if (/^gpt[-_]?(\d+(?:\.\d+)?)(?:[-_]([a-z0-9]+))?$/.test(base)) {
    const m = base.match(/^gpt[-_]?(\d+(?:\.\d+)?)(?:[-_]([a-z0-9]+))?$/);
    const ver = m[1];
    const family = m[2] ? `-${m[2].charAt(0).toUpperCase()}${m[2].slice(1)}` : '';
    formatted = `GPT-${ver}${family}`;
  } else if (/^claude[-_](opus|sonnet|haiku|fable)(?:[-_](\d+)[.-](\d+))?$/.test(base)) {
    const m = base.match(/^claude[-_](opus|sonnet|haiku|fable)(?:[-_](\d+)[.-](\d+))?$/);
    const fam = m[1].charAt(0).toUpperCase() + m[1].slice(1);
    const ver = m[2] && m[3] ? ` ${m[2]}.${m[3]}` : '';
    formatted = `Claude ${fam}${ver}`;
  } else if (/^fable(?:[-_](\d+)[.-](\d+))?$/.test(base)) {
    const m = base.match(/^fable(?:[-_](\d+)[.-](\d+))?$/);
    formatted = m[1] && m[2] ? `Claude Fable ${m[1]}.${m[2]}` : 'Claude Fable';
  } else if (/^gemini[-_](\d+(?:\.\d+)?)[-_](neon|carbon|hydrogen|pro|flash|ultra)$/.test(base)) {
    const m = base.match(/^gemini[-_](\d+(?:\.\d+)?)[-_](neon|carbon|hydrogen|pro|flash|ultra)$/);
    const tier = m[2].charAt(0).toUpperCase() + m[2].slice(1);
    formatted = `Gemini ${m[1]} ${tier}`;
  }

  if (formatted) {
    return effortSuffix ? `${formatted} (${effortSuffix})` : formatted;
  }
  return raw;
}
