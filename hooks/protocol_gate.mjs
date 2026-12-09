#!/usr/bin/env node
// Antigravity hard lifecycle gate for Hivemind protocols (WIND DOWN / END NOW).
// Mechanically enforces pause/stop controls at PreToolUse, PreInvocation, and PostInvocation
// so no model, subagent, or Swarm worker can ignore WIND DOWN or END NOW.
// Zero external dependencies. Cross-platform (Windows/macOS/Linux). Fast (<25ms). Never throws.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function resolveConfigDir() {
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return path.resolve(process.env.HIVEMIND_CONFIG_DIR.trim());
  }
  return path.join(os.homedir(), ".gemini", "config", "hivemind");
}

export function resolveSwarmStatePath() {
  if (process.env.HIVEMIND_SWARM_STATE_PATH) return path.resolve(process.env.HIVEMIND_SWARM_STATE_PATH);
  if (process.env.CLI_SWARM_STATE) return path.resolve(process.env.CLI_SWARM_STATE);
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return path.join(path.resolve(process.env.HIVEMIND_CONFIG_DIR.trim()), "cli_swarm_state.json");
  }
  const base = path.join(os.homedir(), ".gemini", "config");
  const primary = path.join(base, "hivemind", "cli_swarm_state.json");
  if (fs.existsSync(primary)) return primary;
  const legacyA = path.join(base, "ai-usage-budget", "cli_swarm_state.json");
  if (fs.existsSync(legacyA)) return legacyA;
  const legacyB = path.join(base, "cli_swarm_state.json");
  if (fs.existsSync(legacyB)) return legacyB;
  return primary;
}

export function resolveProtocolPath() {
  const explicitSwarm = process.env.HIVEMIND_SWARM_STATE_PATH || process.env.CLI_SWARM_STATE;
  if (explicitSwarm) {
    return path.join(path.dirname(path.resolve(explicitSwarm)), "protocol.json");
  }
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return path.join(path.resolve(process.env.HIVEMIND_CONFIG_DIR.trim()), "protocol.json");
  }
  const base = path.join(os.homedir(), ".gemini", "config");
  const primary = path.join(base, "hivemind", "protocol.json");
  if (fs.existsSync(primary)) return primary;
  const legacyA = path.join(base, "ai-usage-budget", "protocol.json");
  if (fs.existsSync(legacyA)) return legacyA;
  return primary;
}

function resolveAuditPath() {
  if (process.env.PROTOCOL_GATE_AUDIT_PATH) return path.resolve(process.env.PROTOCOL_GATE_AUDIT_PATH);
  return path.join(resolveConfigDir(), "protocol_gate_last.json");
}

function resolveReminderStatePath() {
  return path.join(resolveConfigDir(), "hivemind-protocol-gate-reminded.json");
}

const READ_ONLY_TOOLS = new Set([
  "read_file",
  "view_file",
  "view_file_outline",
  "view_code_item",
  "find_by_name",
  "grep_search",
  "list_dir",
  "list_resources",
  "read_resource",
  "list_plugin_accounts",
  "search_marketplace",
  "read_board",
  "swarm_wait",
  "update_focus",
  "update_steps",
  "ask_question",
  "hivemind_status",
  "hivemind_panel",
  "usage_status",
  "usage_panel",
  "usage_swarm_snapshot",
]);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function readJsonProtocolFile(filePath) {
  for (let i = 0; i < 4; i++) {
    try {
      const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
      const j = JSON.parse(raw);
      const protocol = typeof j.protocol === "string" ? j.protocol : "full_tilt";
      const updatedMs = j.protocolUpdatedAt ? Date.parse(j.protocolUpdatedAt) : NaN;
      return {
        ok: true,
        protocol,
        protocolUpdatedAt: j.protocolUpdatedAt || null,
        protocolUpdatedMs: Number.isFinite(updatedMs) ? updatedMs : null,
        protocolReason: j.protocolReason || "",
      };
    } catch (e) {
      if (e?.code === "ENOENT") return null;
      if (i < 3) sleepSync(25);
    }
  }
  return null;
}

export function readProtocolState(statePath = null) {
  if (statePath) {
    const dirProto = path.join(path.dirname(statePath), "protocol.json");
    if (path.basename(statePath) !== "protocol.json") {
      const p = readJsonProtocolFile(dirProto);
      if (p) return p;
    }
    const s = readJsonProtocolFile(statePath);
    return s || { ok: false, protocol: "full_tilt", protocolUpdatedAt: null, protocolUpdatedMs: null, protocolReason: "" };
  }
  const proto = readJsonProtocolFile(resolveProtocolPath());
  if (proto) return proto;
  const fallback = readJsonProtocolFile(resolveSwarmStatePath());
  return fallback || { ok: false, protocol: "full_tilt", protocolUpdatedAt: null, protocolUpdatedMs: null, protocolReason: "" };
}

/**
 * Tail-scan Antigravity transcript.jsonl to find the latest real USER_EXPLICIT USER_INPUT timestamp (ms).
 * Returns null for subagents/Swarm workers (whose transcripts start with SYSTEM and lack USER_EXPLICIT).
 */
export function readLastExplicitUserMsgMs(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== "string") return null;
  let fd;
  try {
    const st = fs.statSync(transcriptPath);
    if (!st.size) return null;
    fd = fs.openSync(transcriptPath, "r");
    const windows = [512 * 1024, 2 * 1024 * 1024, 6 * 1024 * 1024];
    for (const win of windows) {
      const len = Math.min(st.size, win);
      const start = st.size - len;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      const text = buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      const firstIdx = start > 0 ? 1 : 0;
      for (let i = lines.length - 1; i >= firstIdx; i--) {
        const line = lines[i];
        if (!line || !line.includes('"USER_EXPLICIT"') || !line.includes('"USER_INPUT"')) continue;
        try {
          const obj = JSON.parse(line);
          if (obj?.source === "USER_EXPLICIT" && obj?.type === "USER_INPUT" && obj?.created_at) {
            const ms = Date.parse(obj.created_at);
            if (Number.isFinite(ms)) return ms;
          }
        } catch {
          // ignore malformed line
        }
      }
      if (start === 0) break;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

// Reject any shell chaining, pipes, backgrounding, subshells, braces, redirection, or comments while paused.
const FORBIDDEN_SHELL_META_RE = /&&|\|\||\||&|`|\$\(|\{|\}|>|(?:^|\s)#/;

const ANCHORED_HIVE_READ_RE = /^(?:node(?:\.exe)?\s+)?(?:"[^"`&|;<>]*hive_cli\.mjs"|'[^'`&|;<>]*hive_cli\.mjs'|[^\s"'`&|;<>]*hive_cli\.mjs)\s+(protocol|status|upsert|check)(?:\s+.*)?$/i;
const ANCHORED_USAGE_READ_RE = /^(?:node(?:\.exe)?\s+)?(?:"[^"`&|;<>]*usage_budget\.mjs"|'[^'`&|;<>]*usage_budget\.mjs'|[^\s"'`&|;<>]*usage_budget\.mjs)\s+(status|route|pick|summary)(?:\s+.*)?$/i;
const ANCHORED_PROC_INSPECT_OR_KILL_RE = /^(Stop-Process|taskkill(?:\.exe)?|Get-Process|Get-CimInstance\s+Win32_Process|kill|pkill|pgrep|ps)(?:\s+.*)?$/i;

function hasForbiddenShellMeta(seg) {
  return FORBIDDEN_SHELL_META_RE.test(seg);
}

function isSetProtocolToRunMode(cmd) {
  const s = String(cmd || "");
  if (!/\bhive_cli\.mjs["']?\s+set-protocol\b/i.test(s)) return false;
  // Deny switching to full_tilt, full_send, or normal (or any unverified/ambiguous mode while paused)
  const hasPausedArg = /(?:--mode(?:=|\s+)|--protocol(?:=|\s+)|\bset-protocol\s+)["']?(wind_down|end_now)\b/i.test(s);
  const hasRunArg = /(?:--mode(?:=|\s+)|--protocol(?:=|\s+)|\bset-protocol\s+)["']?(full_tilt|full_send|normal)\b/i.test(s);
  if (hasPausedArg && !hasRunArg) {
    return false;
  }
  return true;
}

function isSafeCleanupOrStatusCommand(cmd) {
  const s = String(cmd || "").trim();
  if (!s) return false;
  const segments = s.split(/[;\r\n]+/).map((p) => p.trim()).filter(Boolean);
  if (!segments.length) return false;
  for (const seg of segments) {
    if (hasForbiddenShellMeta(seg)) return false;
    const isHiveReadOrUpsert = ANCHORED_HIVE_READ_RE.test(seg)
      && !/\bset-protocol\b/i.test(seg)
      && !/\b(headless-sync|refresh-usage|headless-login)\b/i.test(seg);
    const isUsageRead = ANCHORED_USAGE_READ_RE.test(seg);
    const isProcessCleanup = ANCHORED_PROC_INSPECT_OR_KILL_RE.test(seg)
      && !/\b(Start-Process|spawn\(|execFile|chromium\.launch|puppeteer\.launch)\b/i.test(seg);
    if (!isHiveReadOrUpsert && !isUsageRead && !isProcessCleanup) {
      return false;
    }
  }
  return true;
}

function isProcessInspectOrKillOnly(cmd) {
  const s = String(cmd || "").trim();
  if (!s) return false;
  const segments = s.split(/[;\r\n]+/).map((p) => p.trim()).filter(Boolean);
  if (!segments.length) return false;
  for (const seg of segments) {
    if (hasForbiddenShellMeta(seg)) return false;
    if (!ANCHORED_PROC_INSPECT_OR_KILL_RE.test(seg)) return false;
    if (/\b(Start-Process|spawn\(|execFile|chromium\.launch|puppeteer\.launch)\b/i.test(seg)) return false;
  }
  return true;
}

function detectHeavyLaunch(cmd) {
  const s = String(cmd || "");
  if (!s || isProcessInspectOrKillOnly(s)) return null;
  if (/\bhive_cli\.mjs["']?\s+(headless-sync|refresh-usage|headless-login)\b/i.test(s)) {
    return { kind: "browser", label: "Hivemind headless usage sync" };
  }
  if (/\b(chrome(\.exe)?|chromium|msedge(\.exe)?|playwright|puppeteer|startChrome|headless_reader\.mjs)\b|--headless/i.test(s)) {
    return { kind: "browser", label: "headless browser run" };
  }
  if (/\b(UnrealEditor(\.exe)?|Build\.bat|RunUAT(\.bat)?)\b/i.test(s)) {
    return { kind: "engine_build", label: "heavy engine build or test run" };
  }
  if (/\bblender(\.exe)?\b/i.test(s)) {
    return { kind: "blender", label: "Blender job" };
  }
  if (/\b(claude(\.exe)?|codex(\.exe)?|run_claude_worker\.mjs|run_codex_worker\.mjs|run_bee\.mjs)\b/i.test(s)) {
    return { kind: "cli_worker", label: "external AI CLI worker" };
  }
  return null;
}

function userExplicitlyRequested(lastUserInput, kind) {
  const u = String(lastUserInput || "").toLowerCase();
  if (!u) return false;
  if (kind === "browser") return /\b(chrome|chromium|browser|playwright|screenshot|e2e|open .*page|visit|url)\b/i.test(u);
  if (kind === "engine_build") return /\b(unreal|ue5|build|compile|cook|package|selftest)\b/i.test(u);
  if (kind === "blender") return /\b(blender|render|mesh|fbx|glb)\b/i.test(u);
  if (kind === "cli_worker") return /(^|\s)\/[oafq]\b|\b(claude|codex|queen|fable|opus|astra|council)\b/i.test(u);
  if (kind === "subagent") return /(^|\s)\/[gn]\b|\b(subagent|swarm|council|browser|image|generate.*image)\b/i.test(u);
  return false;
}

function normalizeToolName(name) {
  return String(name || "").trim().toLowerCase().replace(/^cortex_step_type_/, "");
}

function isAlwaysAllowedTool(toolName, args) {
  const n = normalizeToolName(toolName);
  if (READ_ONLY_TOOLS.has(n)) return true;
  if (/^app_[a-z0-9_]+$/.test(n)) return true;
  if (/^(mcp_)?hivemind[_-]app_[a-z0-9_]+$/.test(n)) return true;
  if (/^(mcp_)?hivemind[_-]hivemind[_-](status|panel)$/.test(n)) return true;
  if (/^(mcp_)?hivemind[_-]usage_swarm_snapshot$/.test(n)) return true;
  if (/^(mcp_)?ai[-_]usage[-_]budget[_-]usage[_-](status|panel|swarm_snapshot)$/.test(n)) return true;
  if (n === "call_mcp_tool") {
    const tn = String(args?.ToolName || args?.toolName || "").toLowerCase();
    if (tn.startsWith("app_") || ["hivemind_status", "hivemind_panel", "usage_status", "usage_panel", "usage_swarm_snapshot"].includes(tn)) {
      return true;
    }
  }
  if (n === "manage_task") {
    const act = String(args?.Action || args?.action || "").toLowerCase();
    return act === "list" || act === "status" || act === "kill";
  }
  if (n === "manage_subagents") {
    const act = String(args?.Action || args?.action || "").toLowerCase();
    return act === "list" || act === "kill" || act === "kill_all";
  }
  if (n === "swarm") {
    const act = String(args?.action || args?.Action || "").toLowerCase();
    return act === "status" || act === "models" || act === "kill";
  }
  return false;
}

function shouldInjectReminderOnce(conversationId, key) {
  try {
    const remPath = resolveReminderStatePath();
    let data = {};
    if (fs.existsSync(remPath)) {
      data = JSON.parse(fs.readFileSync(remPath, "utf8")) || {};
    }
    const id = conversationId || "default";
    if (data[id] === key) return false;
    data[id] = key;
    fs.mkdirSync(path.dirname(remPath), { recursive: true });
    fs.writeFileSync(remPath, JSON.stringify(data), "utf8");
    return true;
  } catch {
    return false;
  }
}

function writeAudit(entry) {
  try {
    const auditPath = resolveAuditPath();
    fs.mkdirSync(path.dirname(auditPath), { recursive: true });
    fs.writeFileSync(auditPath, JSON.stringify({ ...entry, firedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  } catch {
    // non-fatal
  }
}

/**
 * Pure policy evaluator — testable directly in unit tests without spawning processes.
 */
export function evaluateHook(payload, { state, lastUserMsgMs, skipReminderCache = false } = {}) {
  const event = String(payload?.hookEventName || "");
  const st = state || readProtocolState();
  const proto = st.protocol || "full_tilt";

  // Fast path: FULL TILT or NORMAL -> pass through (never emit "decision": "allow" so host permission prompts stay intact).
  if (proto !== "wind_down" && proto !== "end_now") {
    return {};
  }

  const label = proto === "end_now" ? "END NOW" : "WIND DOWN";
  const protoMs = st.protocolUpdatedMs;
  const userMs = lastUserMsgMs !== undefined ? lastUserMsgMs : readLastExplicitUserMsgMs(payload?.transcriptPath);
  const userSpokeAfterPause = Number.isFinite(userMs) && (!Number.isFinite(protoMs) || userMs > protoMs);

  // ---------- PreInvocation / PostInvocation ----------
  if (event === "PreInvocation" || event === "PostInvocation") {
    if (!userSpokeAfterPause) {
      const icon = proto === "end_now" ? "🛑" : "⏸️";
      const msg = proto === "end_now"
        ? `${icon} Hivemind END NOW is active — execution halted immediately. No further commands, edits, or workers will run until you click START WORK or send a new message.`
        : `${icon} Hivemind WIND DOWN is active — paused. No new commands, edits, or workers will start until you click START WORK or send a new message.`;
      return {
        terminationBehavior: "terminate",
        injectSteps: [{ errorMessage: { userMessage: msg } }],
      };
    }
    if (event === "PreInvocation") {
      const invNum = Number(payload?.invocationNum ?? 0);
      const remKey = `${proto}:${st.protocolUpdatedAt || ""}:${userMs}`;
      const emit = invNum <= 1 && (skipReminderCache || shouldInjectReminderOnce(payload?.conversationId, remKey));
      if (emit) {
        return {
          injectSteps: [{
            systemMessage: {
              systemMessage: `⚠️ HIVEMIND PROTOCOL IS ${label} (paused at ${st.protocolUpdatedAt || "now"}). Handle ONLY the user's explicit latest chat message, then STOP immediately. Do NOT resume planned waves or spawn autonomous workers/subagents.`,
            },
          }],
        };
      }
    }
    return {};
  }

  // ---------- PreToolUse ----------
  if (event === "PreToolUse") {
    const toolName = normalizeToolName(payload?.toolCall?.name);
    const args = payload?.toolCall?.args || {};

    if (isAlwaysAllowedTool(toolName, args)) {
      return {};
    }

    const cmd = String(args?.CommandLine || args?.commandLine || args?.command || "");
    const isRunCmd = toolName === "run_command" || toolName === "run_shell_command" || toolName === "bash";

    // Agents may NEVER un-pause Hivemind back to full_tilt or normal via CLI while paused.
    if (isRunCmd && isSetProtocolToRunMode(cmd)) {
      return {
        decision: "deny",
        reason: `HARD BLOCKED by Hivemind ${label}: agents cannot run hive_cli.mjs set-protocol to full_tilt or normal while paused. Only the user can resume via START WORK.`,
      };
    }

    if (!userSpokeAfterPause) {
      if (isRunCmd && isSafeCleanupOrStatusCommand(cmd)) {
        return {};
      }
      return {
        decision: "deny",
        reason: `HARD BLOCKED by Hivemind ${label} (activated at ${st.protocolUpdatedAt || "unknown"}). Work is paused — do not run commands, edits, or spawn workers until START WORK is clicked or the user sends a new message.`,
      };
    }

    if (toolName === "run_workflow") {
      return {
        decision: "deny",
        reason: `HARD BLOCKED by Hivemind ${label}: multi-agent workflows cannot launch while paused.`,
      };
    }
    if (toolName === "swarm") {
      return {
        decision: "deny",
        reason: `HARD BLOCKED by Hivemind ${label}: cannot spawn or alter Swarm workers while paused.`,
      };
    }
    if (toolName === "invoke_subagent") {
      if (proto === "end_now" || !userExplicitlyRequested(payload?.lastUserInput, "subagent")) {
        return {
          decision: "deny",
          reason: `HARD BLOCKED by Hivemind ${label}: cannot spawn subagents while paused unless explicitly requested.`,
        };
      }
    }
    if (isRunCmd) {
      const heavy = detectHeavyLaunch(cmd);
      if (heavy && (proto === "end_now" || !userExplicitlyRequested(payload?.lastUserInput, heavy.kind))) {
        return {
          decision: "deny",
          reason: `HARD BLOCKED by Hivemind ${label}: refusing unrequested ${heavy.label} while paused. Wait for START WORK or explicit user confirmation.`,
        };
      }
    }
    return {};
  }

  return {};
}

async function main() {
  let raw = "";
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch {
    raw = "";
  }
  let payload = {};
  try {
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }
  const state = readProtocolState();
  const res = evaluateHook(payload, { state });
  if (res.decision === "deny" || res.terminationBehavior === "terminate") {
    writeAudit({
      event: payload?.hookEventName || "unknown",
      tool: payload?.toolCall?.name || null,
      protocol: state.protocol,
      protocolUpdatedAt: state.protocolUpdatedAt,
      decision: res.decision || res.terminationBehavior,
      reason: res.reason || res.injectSteps?.[0]?.errorMessage?.userMessage || null,
    });
  }
  process.stdout.write(JSON.stringify(res) + "\n");
}

function isSameEntrypoint(argv1, metaUrl) {
  if (!argv1) return false;
  const selfPath = fileURLToPath(metaUrl);
  try {
    const a = fs.realpathSync(argv1);
    const b = fs.realpathSync(selfPath);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    const a = path.resolve(argv1);
    const b = path.resolve(selfPath);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  }
}

if (isSameEntrypoint(process.argv[1], import.meta.url)) {
  main().catch(() => {
    process.stdout.write("{}\n");
  });
}
