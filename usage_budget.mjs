#!/usr/bin/env node
import {
  buildUsageSnapshot,
  routeRole,
  setProviderPriority,
  setProviderResetUsed,
  setQueenProvider,
} from './lib/usage_core.mjs';

const args = process.argv.slice(2);
const cmd = (args[0] || 'status').toLowerCase();

function usageExit(code = 1) {
  console.error([
    'Usage: node usage_budget.mjs <command> [args]',
    '  route <worker|head|queen|review> [--json]',
    '  status [--json]',
    '  set <gemini|gemini_carbon|codex|codex_sol|claude|gclaude|fable> <BURN|NORMAL|SAVE>',
    '  set-queen <provider>',
    '  reset-used <provider> <on|off>',
  ].join('\n'));
  process.exit(code);
}

try {
  const asJson = args.includes('--json');

  if (cmd === 'route') {
    const role = args[1] || 'worker';
    const r = routeRole(role);
    if (asJson) {
      console.log(JSON.stringify(r, null, 2));
    } else if (r.ok) {
      const wk = typeof r.weeklyPct === 'number' ? `${r.weeklyPct.toFixed(1)}%` : 'switch-only';
      const h5 = typeof r.fiveHourPct === 'number' ? `${r.fiveHourPct.toFixed(1)}%` : 'n/a';
      console.log(`ROUTE[${r.role}] => ${r.provider} (${r.modelLabel}, effort=${r.effort}, priority=${r.priority}, wk=${wk}, 5h=${h5})`);
      if (r.alternatives.length > 0) console.log(`  alternatives: ${r.alternatives.join(', ')}`);
      if (r.skipped.length > 0) console.log(`  skipped: ${r.skipped.map((s) => `${s.id}:${s.reason}`).join(' | ')}`);
    } else {
      console.log(`ROUTE[${r.role}] => BLOCKED: ${r.reason}`);
      if (r.skipped.length > 0) console.log(`  skipped: ${r.skipped.map((s) => `${s.id}:${s.reason}`).join(' | ')}`);
      process.exit(2);
    }
    process.exit(0);
  }

  if (cmd === 'status' || cmd === 'json') {
    const snap = buildUsageSnapshot();
    if (asJson || cmd === 'json') {
      console.log(JSON.stringify(snap, null, 2));
    } else {
      console.log(`HiveMind AI Usage | Pace ${snap.pace.pacePct.toFixed(2)}% (${snap.pace.elapsedDays}d/7d · ${snap.pace.ratePctPerHour}%/h)`);
      for (const p of snap.providers) {
        const bars = p.switchOnly
          ? 'switch-only'
          : `wk=${typeof p.weeklyPct === 'number' ? `${p.weeklyPct.toFixed(1)}%` : 'n/a'} 5h=${typeof p.fiveHourPct === 'number' ? `${p.fiveHourPct.toFixed(1)}%` : 'n/a'}`;
        console.log(`  ${p.id.padEnd(8)} [${p.priority.padEnd(6)}] ${p.name.padEnd(14)} ${bars}${p.resetUsed ? ' (reset-used)' : ''}`);
      }
      console.log(`Routes: worker=${snap.routes.worker.provider || 'BLOCKED'} | head=${snap.routes.head.provider || 'BLOCKED'} | review=${snap.routes.review.provider || 'BLOCKED'}`);
    }
    process.exit(0);
  }

  if (cmd === 'set') {
    const providerId = args[1];
    const prio = String(args[2] || '').toUpperCase();
    if (!providerId || !prio) usageExit(1);
    setProviderPriority(providerId, prio);
    console.log(`Set ${providerId} => ${prio}`);
    process.exit(0);
  }

  if (cmd === 'set-queen') {
    const providerId = args[1];
    if (!providerId) usageExit(1);
    const st = setQueenProvider(providerId);
    console.log(`Set Queen Bee => ${st.queenProvider} (${st.queenModel})`);
    process.exit(0);
  }

  if (cmd === 'reset-used') {
    const providerId = args[1];
    const flag = String(args[2] || '').toLowerCase();
    if (!providerId || !['on', 'off', 'true', 'false', '1', '0'].includes(flag)) usageExit(1);
    const val = flag === 'on' || flag === 'true' || flag === '1';
    setProviderResetUsed(providerId, val);
    console.log(`Set ${providerId}.resetUsed => ${val}`);
    process.exit(0);
  }

  usageExit(1);
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
