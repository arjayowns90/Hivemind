import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execCliSync, findClaudeBinary } from './platform_probe.mjs';
import { CODEX_SPEED_TIERS, PROVIDER_EFFORTS } from './swarm_role_prefs.mjs';

let cached;

export function readCliCapabilities({ codexHome, claudeHelp } = {}) {
  let models = [];
  try {
    const data = JSON.parse(fs.readFileSync(path.join(codexHome, 'models_cache.json'), 'utf8'));
    if (Array.isArray(data?.models)) models = data.models;
  } catch { /* Missing or unreadable cache */ }

  const effortIds = new Set();
  const speedIds = new Set(['default']);
  let hasServiceTiers = false;
  for (const model of models) {
    if (Array.isArray(model?.supported_reasoning_levels)) {
      for (const level of model.supported_reasoning_levels) effortIds.add(level?.effort);
    }
    if (Array.isArray(model?.service_tiers)) {
      hasServiceTiers = true;
      for (const tier of model.service_tiers) speedIds.add(typeof tier === 'string' ? tier : tier?.id);
    }
  }
  const codexEfforts = PROVIDER_EFFORTS.codex.filter((effort) => effortIds.has(effort));
  const option = String(claudeHelp ?? '').match(/^\s*--effort\s+<[^>]+>([^\n]*(?:\n[ \t]+(?![ \t]*-)[^\n]+)*)/m)?.[1] ?? '';
  const list = option.match(/\(([\w, |]+)\)/g)?.flatMap((group) => group.slice(1, -1).split(/[, |]+/)) ?? [];
  const claudeEfforts = PROVIDER_EFFORTS.claude.filter((effort) => list.includes(effort));
  return {
    codex: {
      efforts: codexEfforts.length ? codexEfforts : PROVIDER_EFFORTS.codex,
      speedTiers: hasServiceTiers ? CODEX_SPEED_TIERS.filter((tier) => speedIds.has(tier)) : CODEX_SPEED_TIERS,
      source: codexEfforts.length ? 'models-cache' : 'fallback',
      speedSource: hasServiceTiers ? 'models-cache' : 'fallback',
    },
    claude: {
      efforts: claudeEfforts.length ? claudeEfforts : PROVIDER_EFFORTS.claude,
      source: claudeEfforts.length ? 'cli-help' : 'fallback',
    },
    gemini: { efforts: PROVIDER_EFFORTS.gemini, source: 'swarm' },
  };
}

export function probeCliCapabilities() {
  if (cached) return cached;
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  let claudeHelp = '';
  try {
    const executable = findClaudeBinary();
    if (executable) {
      claudeHelp = execCliSync(executable, ['--help'], {
        encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
      });
    }
  } catch { /* Use the supported fallback tiers when help is unavailable */ }
  cached = readCliCapabilities({ codexHome, claudeHelp });
  return cached;
}
