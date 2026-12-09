// Cross-platform config path resolver for HiveMind v1.1.
// Primary config dir: HIVEMIND_CONFIG_DIR or ~/.gemini/config/hivemind/
// Read-only legacy fallback (only when HIVEMIND_CONFIG_DIR is unset):
//   ~/.gemini/config/ai-usage-budget/ and ~/.gemini/config/
// NEVER writes to legacy directories.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function getConfigDir() {
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return path.resolve(process.env.HIVEMIND_CONFIG_DIR.trim());
  }
  return path.join(os.homedir(), ".gemini", "config", "hivemind");
}

export function getLegacyConfigDirs() {
  if (process.env.HIVEMIND_CONFIG_DIR && process.env.HIVEMIND_CONFIG_DIR.trim()) {
    return [];
  }
  const base = path.join(os.homedir(), ".gemini", "config");
  return [path.join(base, "ai-usage-budget"), base];
}

export function getWritePath(filename) {
  return path.join(getConfigDir(), filename);
}

export function resolveReadPath(filename, { legacyNames = [filename], legacyDirs = null } = {}) {
  const primary = getWritePath(filename);
  try {
    if (fs.existsSync(primary)) return primary;
  } catch { /* ignore */ }

  const dirs = Array.isArray(legacyDirs) ? legacyDirs : getLegacyConfigDirs();
  for (const dir of dirs) {
    for (const name of legacyNames) {
      const candidate = path.join(dir, name);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch { /* ignore */ }
    }
  }
  return primary;
}

export function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function writeTextAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const rand = Math.random().toString(36).slice(2, 7);
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  fs.writeFileSync(tmp, String(text), "utf8");
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, filePath);
      return filePath;
    } catch (e) {
      if (i >= 15 || !["EPERM", "EBUSY", "EACCES"].includes(e?.code)) {
        try {
          fs.copyFileSync(tmp, filePath);
          fs.unlinkSync(tmp);
          return filePath;
        } catch {
          try { fs.unlinkSync(tmp); } catch { /* ignore */ }
          throw e;
        }
      }
      sleepSync(35);
    }
  }
}

export function writeJsonAtomic(filePath, data) {
  return writeTextAtomic(filePath, JSON.stringify(data, null, 2) + "\n");
}

// Specific config paths (honoring both Gerbzz HIVEMIND_*_PATH overrides and Rob HIVEMIND_CONFIG_DIR)
export const getStateReadPath = () =>
  process.env.HIVEMIND_USAGE_STATE_PATH
    ? path.resolve(process.env.HIVEMIND_USAGE_STATE_PATH)
    : resolveReadPath("usage_state.json", { legacyNames: ["usage_state.json", "state.json"] });

export const getStateWritePath = () =>
  process.env.HIVEMIND_USAGE_STATE_PATH
    ? path.resolve(process.env.HIVEMIND_USAGE_STATE_PATH)
    : getWritePath("usage_state.json");

export const getSwarmStateReadPath = () => {
  const explicit = process.env.HIVEMIND_SWARM_STATE_PATH || process.env.CLI_SWARM_STATE;
  return explicit ? path.resolve(explicit) : resolveReadPath("cli_swarm_state.json");
};

export const getSwarmStateWritePath = () => {
  const explicit = process.env.HIVEMIND_SWARM_STATE_PATH || process.env.CLI_SWARM_STATE;
  return explicit ? path.resolve(explicit) : getWritePath("cli_swarm_state.json");
};

export const getProtocolReadPath = () => {
  const explicit = process.env.HIVEMIND_SWARM_STATE_PATH || process.env.CLI_SWARM_STATE;
  return explicit
    ? path.join(path.dirname(path.resolve(explicit)), "protocol.json")
    : resolveReadPath("protocol.json");
};

export const getProtocolWritePath = () => {
  const explicit = process.env.HIVEMIND_SWARM_STATE_PATH || process.env.CLI_SWARM_STATE;
  return explicit
    ? path.join(path.dirname(path.resolve(explicit)), "protocol.json")
    : getWritePath("protocol.json");
};

export const getUiPrefsPath = () => getWritePath("ui_prefs.json");
export const getRolesConfigPath = () => getWritePath("roles_config.json");
export const getProjectsPath = () => getWritePath("projects.json");
export const getProjectsRegistryPath = getProjectsPath;
export const getAttemptTrailsPath = () => getWritePath("attempt_trails.json");

export const getBrowserUsageReadPath = () =>
  process.env.HIVEMIND_BROWSER_USAGE_PATH
    ? path.resolve(process.env.HIVEMIND_BROWSER_USAGE_PATH)
    : resolveReadPath("hivemind_browser_usage.json");
export const getBrowserUsageWritePath = () =>
  process.env.HIVEMIND_BROWSER_USAGE_PATH
    ? path.resolve(process.env.HIVEMIND_BROWSER_USAGE_PATH)
    : getWritePath("hivemind_browser_usage.json");
export const getBrowserUsagePath = getBrowserUsageReadPath;

export const getClaudeRlReadPath = () =>
  process.env.HIVEMIND_CLAUDE_LIMITS_PATH
    ? path.resolve(process.env.HIVEMIND_CLAUDE_LIMITS_PATH)
    : resolveReadPath("claude_rate_limits.json");
export const getClaudeRlWritePath = () =>
  process.env.HIVEMIND_CLAUDE_LIMITS_PATH
    ? path.resolve(process.env.HIVEMIND_CLAUDE_LIMITS_PATH)
    : getWritePath("claude_rate_limits.json");

export const getFableRlReadPath = () => resolveReadPath("fable_rate_limits.json");
export const getFableRlWritePath = () => getWritePath("fable_rate_limits.json");

export const getCodexRlReadPath = () => resolveReadPath("codex_rate_limits.json");
export const getCodexRlWritePath = () => getWritePath("codex_rate_limits.json");

export const getCliProbeStatePath = () =>
  process.env.HIVEMIND_CLI_PROBE_STATE ? path.resolve(process.env.HIVEMIND_CLI_PROBE_STATE) : getWritePath("cli_probe_state.json");

export const getProtocolGateAuditPath = () =>
  process.env.PROTOCOL_GATE_AUDIT_PATH ? path.resolve(process.env.PROTOCOL_GATE_AUDIT_PATH) : getWritePath("protocol_gate_last.json");

export const getHeadlessProfileDir = () => {
  const configDir = getConfigDir();
  if (process.env.HIVEMIND_HEADLESS_PROFILE) {
    const raw = path.resolve(process.env.HIVEMIND_HEADLESS_PROFILE);
    const rel = path.relative(configDir, raw);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`Refusing headless profile outside ${configDir}: ${raw}`);
    }
    return raw;
  }
  return path.join(configDir, "hivemind-headless-profile");
};

export const getHeadlessLockPath = () => getWritePath("hivemind-headless.lock");
