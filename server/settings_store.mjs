// Persistent settings store for Hivemind v1.0:
//   - ui_prefs.json     (all independent UI controls, schemaVersion: 1, zero presets)
//   - roles_config.json (High Council, Quick Decision, Swarm roles, reserve/cap sliders, pipeline)
import { getUiPrefsPath, getRolesConfigPath, readJsonSafe, writeJsonAtomic } from "./paths.mjs";

export const THEMES = ["default", "dark", "light", "warm", "ide"];

export const UI_PREF_ENUMS = {
  theme: THEMES,
  cardStyle: ["flat", "soft", "framed"],
  radius: ["sharp", "medium", "rounded"],
  density: ["compact", "balanced", "spacious"],
  typography: ["mono", "sans"],
  labels: ["default", "studio"],
  layoutWidth: ["side", "full"],
  navStyle: ["single", "sidebar"],
  projectSwitcher: ["top", "sidebar"],
  usageLayout: ["stacked", "minimal", "rail", "page"],
  waveHeader: ["box", "kpi"],
  workerBoard: ["cards", "table"],
  inspectorMode: ["inline", "drawer"],
};

export const UI_PREF_BOOLEANS = ["seasonFlair", "animatedBees"];

export const DEFAULT_UI_PREFS = Object.freeze({
  schemaVersion: 1,
  theme: "default",
  accent: "#eab308",
  cardStyle: "soft",
  radius: "medium",
  density: "compact",
  typography: "mono",
  labels: "default",
  seasonFlair: false,
  animatedBees: true,
  layoutWidth: "side",
  navStyle: "single",
  projectSwitcher: "top",
  usageLayout: "stacked",
  waveHeader: "box",
  workerBoard: "cards",
  inspectorMode: "inline",
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function validateUiPrefsPatch(patch, { strict = true } = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("uiPrefs patch must be a plain object");
  }
  if ("preset" in patch || "presets" in patch) {
    throw new Error("Presets are not supported in uiPrefs; update individual controls directly.");
  }
  const clean = {};
  for (const [key, val] of Object.entries(patch)) {
    if (key === "schemaVersion") continue;
    if (key === "accent") {
      if (typeof val === "string" && HEX_COLOR_RE.test(val.trim())) {
        clean.accent = val.trim().toLowerCase();
      } else if (strict) {
        throw new Error(`Invalid accent color '${val}' (expected #rrggbb hex)`);
      }
      continue;
    }
    if (key in UI_PREF_ENUMS) {
      const allowed = UI_PREF_ENUMS[key];
      if (typeof val === "string" && allowed.includes(val)) {
        clean[key] = val;
      } else if (strict) {
        throw new Error(`Invalid uiPrefs.${key} '${val}' (expected ${allowed.join("|")})`);
      }
      continue;
    }
    if (UI_PREF_BOOLEANS.includes(key)) {
      if (typeof val === "boolean") {
        clean[key] = val;
      } else if (strict) {
        throw new Error(`Invalid uiPrefs.${key} '${val}' (expected boolean)`);
      }
      continue;
    }
    if (strict) {
      throw new Error(`Unknown uiPrefs key '${key}'`);
    }
  }
  return clean;
}

export function loadUiPrefs() {
  const saved = readJsonSafe(getUiPrefsPath(), null);
  if (!saved || typeof saved !== "object") {
    return { ...DEFAULT_UI_PREFS };
  }
  const safeSaved = { ...saved };
  delete safeSaved.preset;
  delete safeSaved.presets;
  const clean = validateUiPrefsPatch(safeSaved, { strict: false });
  return { ...DEFAULT_UI_PREFS, ...clean, schemaVersion: 1 };
}

export function patchUiPrefs(patch) {
  const clean = validateUiPrefsPatch(patch, { strict: true });
  const current = loadUiPrefs();
  const next = { ...current, ...clean, schemaVersion: 1 };
  writeJsonAtomic(getUiPrefsPath(), next);
  return next;
}

// ---------- Roles & Pipeline Config ----------

export const DEFAULT_ROLES_CONFIG = Object.freeze({
  schemaVersion: 1,
  highCouncil: Object.freeze({
    lead: "fable-5.2-high",
    pushbackA: "gpt-6.2-astra-high",
    pushbackB: "gemini-4-neon-high",
  }),
  quickDecision: Object.freeze({
    claudeSeat: "claude-sonnet-5.5-medium",
    codexSeat: "gpt-6.2-sol-medium",
    geminiSeat: "gemini-4-hydrogen-medium",
  }),
  swarmRoles: Object.freeze({
    queenBee: "fable-5.2-high",
    actingQueenFallback: "gpt-6.2-astra-high",
    defaultWorkerEffort: "medium",
    codexLightning: "queen_decides",
    claudeQueenReservePct: 85,
    hardQuotaCapPct: 98,
    autoResetWakeup: true,
  }),
  pipeline: Object.freeze({
    fastBuilder: true,
    autoEscalation: true,
    secondOpinion: false,
    queenSignOff: true,
    maxSelfLoopTries: 3,
    targetQualityScore: 9.0,
  }),
});

const EFFORT_ENUM = ["low", "medium", "high", "xhigh"];
const LIGHTNING_ENUM = ["off", "queen_decides", "burn_only"];
const MODEL_ID_RE = /^[a-zA-Z0-9._:/ -]{2,80}$/;

function validateModelString(section, key, val, strict) {
  if (typeof val === "string" && MODEL_ID_RE.test(val.trim())) return val.trim();
  if (strict) throw new Error(`Invalid ${section}.${key} '${val}'`);
  return undefined;
}

function validateNumberRange(section, key, val, min, max, { integer = false, strict = true } = {}) {
  const n = Number(val);
  const ok = Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n));
  if (ok) return integer ? Math.trunc(n) : Math.round(n * 10) / 10;
  if (strict) throw new Error(`Invalid ${section}.${key} '${val}' (expected ${integer ? "integer" : "number"} in ${min}..${max})`);
  return undefined;
}

function validateBool(section, key, val, strict) {
  if (typeof val === "boolean") return val;
  if (strict) throw new Error(`Invalid ${section}.${key} '${val}' (expected boolean)`);
  return undefined;
}

function validateEnum(section, key, val, allowed, strict) {
  if (typeof val === "string" && allowed.includes(val)) return val;
  if (strict) throw new Error(`Invalid ${section}.${key} '${val}' (expected ${allowed.join("|")})`);
  return undefined;
}

function validateRolesPatch(patch, { strict = true } = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("rolesConfig patch must be a plain object");
  }
  const out = {};

  for (const [section, body] of Object.entries(patch)) {
    if (section === "schemaVersion") continue;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      if (strict) throw new Error(`Invalid rolesConfig.${section} (expected object)`);
      continue;
    }

    if (section === "highCouncil") {
      const sub = {};
      for (const [k, v] of Object.entries(body)) {
        if (!["lead", "pushbackA", "pushbackB"].includes(k)) {
          if (strict) throw new Error(`Unknown rolesConfig.highCouncil.${k}`);
          continue;
        }
        const ok = validateModelString(section, k, v, strict);
        if (ok !== undefined) sub[k] = ok;
      }
      if (Object.keys(sub).length) out.highCouncil = sub;
      continue;
    }

    if (section === "quickDecision") {
      const sub = {};
      for (const [k, v] of Object.entries(body)) {
        if (!["claudeSeat", "codexSeat", "geminiSeat"].includes(k)) {
          if (strict) throw new Error(`Unknown rolesConfig.quickDecision.${k}`);
          continue;
        }
        const ok = validateModelString(section, k, v, strict);
        if (ok !== undefined) sub[k] = ok;
      }
      if (Object.keys(sub).length) out.quickDecision = sub;
      continue;
    }

    if (section === "swarmRoles") {
      const sub = {};
      for (const [k, v] of Object.entries(body)) {
        if (k === "queenBee" || k === "actingQueenFallback") {
          const ok = validateModelString(section, k, v, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "defaultWorkerEffort") {
          const ok = validateEnum(section, k, v, EFFORT_ENUM, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "codexLightning") {
          const ok = validateEnum(section, k, v, LIGHTNING_ENUM, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "claudeQueenReservePct") {
          const ok = validateNumberRange(section, k, v, 50, 95, { integer: true, strict });
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "hardQuotaCapPct") {
          const ok = validateNumberRange(section, k, v, 85, 100, { integer: true, strict });
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "autoResetWakeup") {
          const ok = validateBool(section, k, v, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (strict) {
          throw new Error(`Unknown rolesConfig.swarmRoles.${k}`);
        }
      }
      if (Object.keys(sub).length) out.swarmRoles = sub;
      continue;
    }

    if (section === "pipeline") {
      const sub = {};
      for (const [k, v] of Object.entries(body)) {
        if (["fastBuilder", "autoEscalation", "secondOpinion", "queenSignOff"].includes(k)) {
          const ok = validateBool(section, k, v, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "maxSelfLoopTries") {
          const ok = validateNumberRange(section, k, v, 1, 10, { integer: true, strict });
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "targetQualityScore") {
          const ok = validateNumberRange(section, k, v, 5.0, 10.0, { integer: false, strict });
          if (ok !== undefined) sub[k] = ok;
        } else if (strict) {
          throw new Error(`Unknown rolesConfig.pipeline.${k}`);
        }
      }
      if (Object.keys(sub).length) out.pipeline = sub;
      continue;
    }

    if (strict) throw new Error(`Unknown rolesConfig section '${section}'`);
  }

  return out;
}

export function loadRolesConfig() {
  const saved = readJsonSafe(getRolesConfigPath(), null);
  const base = {
    schemaVersion: 1,
    highCouncil: { ...DEFAULT_ROLES_CONFIG.highCouncil },
    quickDecision: { ...DEFAULT_ROLES_CONFIG.quickDecision },
    swarmRoles: { ...DEFAULT_ROLES_CONFIG.swarmRoles },
    pipeline: { ...DEFAULT_ROLES_CONFIG.pipeline },
  };
  if (!saved || typeof saved !== "object") return base;
  const clean = validateRolesPatch(saved, { strict: false });
  return {
    schemaVersion: 1,
    highCouncil: { ...base.highCouncil, ...(clean.highCouncil || {}) },
    quickDecision: { ...base.quickDecision, ...(clean.quickDecision || {}) },
    swarmRoles: { ...base.swarmRoles, ...(clean.swarmRoles || {}) },
    pipeline: { ...base.pipeline, ...(clean.pipeline || {}) },
  };
}

export function patchRolesConfig(patch) {
  const clean = validateRolesPatch(patch, { strict: true });
  const current = loadRolesConfig();
  const next = {
    schemaVersion: 1,
    highCouncil: { ...current.highCouncil, ...(clean.highCouncil || {}) },
    quickDecision: { ...current.quickDecision, ...(clean.quickDecision || {}) },
    swarmRoles: { ...current.swarmRoles, ...(clean.swarmRoles || {}) },
    pipeline: { ...current.pipeline, ...(clean.pipeline || {}) },
  };
  writeJsonAtomic(getRolesConfigPath(), next);
  return next;
}
