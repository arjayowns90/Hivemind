import { SEAT_DEFAULTS } from "./provider_catalog.mjs";
import { CODEX_SPEED_TIERS, normalizeSwarmRolePrefs, PROVIDER_EFFORTS } from './swarm_role_prefs.mjs';
// Persistent settings store for HiveMind v1.1:
//   - ui_prefs.json     (Gen 2 defaults, Gen 1 preset, granular independent toggles, schemaVersion: 2)
//   - roles_config.json (High Council, Quick Decision, Swarm roles, reserve/cap sliders, pipeline)
import { stateTransaction as prefsTransaction } from "./state_lock.mjs";
import { stateTransaction, readStore, writeStore } from "./state_db.mjs";
import { getUiPrefsPath, getRolesConfigPath, readStateJson, writeJsonAtomic } from "./paths.mjs";
import {
  DEFAULT_SETTINGS_SECTION_ORDER,
  DEFAULT_SETTINGS_CARD_WIDTHS,
  VALID_SETTINGS_CARD_WIDTHS,
  normalizeSettingsSectionOrder,
  normalizeSettingsCardWidths,
} from "./settings_sections.mjs";

export const UI_PREF_ENUMS = {
  layoutProfile: ["gen2", "gen1", "custom"],
  themeMode: ["system", "dark", "light"],
  palette: ["amber", "cyan", "emerald", "amethyst", "sakura", "sandstone"],
  usageDisplay: ["rail", "stacked", "minimal"],
  workerBoardStyle: ["table", "cards"],
  protocolBarStyle: ["studio", "classic"],
  density: ["compact", "balanced", "spacious"],
  typography: ["sans", "mono"],
  radius: ["sharp", "medium", "rounded"],
  seasonalMode: ["auto", "winter", "christmas", "spring", "summer", "halloween", "autumn", "off"],
};

export const UI_PREF_BOOLEANS = [
  "showLeftSidebar",
  "showShortcutBar",
  "queenHoloCard",
  "floatingQueenOrb",
  "scrimDiorama",
  "scrimCritters",
  "dotWaveTransitions",
  "railBees",
  "honeycombGraph",
  "animatedBees",
  "seasonFlairHeader",
];

export const GEN2_DEFAULTS = Object.freeze({
  schemaVersion: 2,
  layoutProfile: "gen2",
  themeMode: "system",
  palette: "sandstone",
  showLeftSidebar: true,
  usageDisplay: "rail",
  workerBoardStyle: "table",
  protocolBarStyle: "studio",
  showShortcutBar: false,
  density: "balanced",
  typography: "sans",
  radius: "medium",
  queenHoloCard: true,
  floatingQueenOrb: false,
  scrimDiorama: true,
  scrimCritters: true,
  seasonalMode: "auto",
  dotWaveTransitions: true,
  railBees: true,
  honeycombGraph: true,
  animatedBees: true,
  seasonFlairHeader: false,
});

export const GEN1_PRESET = Object.freeze({
  schemaVersion: 2,
  layoutProfile: "gen1",
  themeMode: "dark",
  palette: "sandstone",
  showLeftSidebar: false,
  usageDisplay: "stacked",
  workerBoardStyle: "cards",
  protocolBarStyle: "classic",
  showShortcutBar: true,
  density: "compact",
  typography: "mono",
  radius: "medium",
  queenHoloCard: true,
  floatingQueenOrb: false,
  scrimDiorama: true,
  scrimCritters: true,
  seasonalMode: "auto",
  dotWaveTransitions: true,
  railBees: true,
  honeycombGraph: true,
  animatedBees: true,
  seasonFlairHeader: false,
});

export const DEFAULT_UI_PREFS = Object.freeze({
  ...GEN2_DEFAULTS,
  settingsSectionOrder: DEFAULT_SETTINGS_SECTION_ORDER,
  settingsCardWidths: DEFAULT_SETTINGS_CARD_WIDTHS,
});

const PROFILE_COMPARE_KEYS = Object.keys(GEN2_DEFAULTS).filter(
  (k) => k !== "schemaVersion" && k !== "layoutProfile",
);

function matchesProfile(prefs, template) {
  for (const k of PROFILE_COMPARE_KEYS) {
    if (prefs[k] !== template[k]) return false;
  }
  return true;
}

function resolveLayoutProfile(prefs) {
  if (matchesProfile(prefs, GEN2_DEFAULTS)) return "gen2";
  if (matchesProfile(prefs, GEN1_PRESET)) return "gen1";
  return "custom";
}

function validateUiPrefsPatch(patch, { strict = true } = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("uiPrefs patch must be a plain object");
  }
  const clean = {};
  for (const [key, val] of Object.entries(patch)) {
    if (key === "schemaVersion") continue;
    if (key === "settingsSectionOrder") {
      if (strict && (
        !Array.isArray(val) ||
        new Set(val).size !== val.length ||
        !Array.from(val).every((id) => id === "council" || id === "guardrails" || DEFAULT_SETTINGS_SECTION_ORDER.includes(id))
      )) {
        throw new Error("Invalid uiPrefs.settingsSectionOrder (expected an array of unique Settings section IDs)");
      }
      clean[key] = normalizeSettingsSectionOrder(val);
      continue;
    }
    if (key === "settingsCardWidths") {
      if (!val || typeof val !== "object" || Array.isArray(val)) {
        if (strict) {
          throw new Error("Invalid uiPrefs.settingsCardWidths (expected an object mapping Settings section IDs to 'full'|'half')");
        }
        clean[key] = normalizeSettingsCardWidths(null);
        continue;
      }
      const entries = Object.entries(val);
      if (entries.length === 0) {
        clean[key] = { ...DEFAULT_SETTINGS_CARD_WIDTHS };
        clean._resetSettingsCardWidths = true;
        continue;
      }
      const partial = {};
      for (const [secId, widthVal] of entries) {
        if (secId === "council" || secId === "guardrails") continue;
        if (!DEFAULT_SETTINGS_SECTION_ORDER.includes(secId)) {
          if (strict) {
            throw new Error(`Invalid uiPrefs.settingsCardWidths key '${secId}'`);
          }
          continue;
        }
        if (typeof widthVal !== "string" || !VALID_SETTINGS_CARD_WIDTHS.includes(widthVal)) {
          if (strict) {
            throw new Error(`Invalid uiPrefs.settingsCardWidths.${secId} '${widthVal}' (expected full|half)`);
          }
          continue;
        }
        partial[secId] = widthVal;
      }
      clean[key] = partial;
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
  const saved = readStateJson(getUiPrefsPath(), null);
  if (!saved || typeof saved !== "object") {
    return {
      ...DEFAULT_UI_PREFS,
      settingsCardWidths: { ...DEFAULT_SETTINGS_CARD_WIDTHS },
    };
  }
  const clean = validateUiPrefsPatch(saved, { strict: false });
  const { _resetSettingsCardWidths, ...restClean } = clean;
  const merged = {
    ...DEFAULT_UI_PREFS,
    ...restClean,
    settingsCardWidths: normalizeSettingsCardWidths(restClean.settingsCardWidths),
    schemaVersion: 2,
  };
  merged.layoutProfile = resolveLayoutProfile(merged);
  return merged;
}

export const patchUiPrefs = prefsTransaction(getUiPrefsPath)((patch) => {
  const clean = validateUiPrefsPatch(patch, { strict: true });
  const { _resetSettingsCardWidths, ...restClean } = clean;
  const current = loadUiPrefs();
  const nextWidths = _resetSettingsCardWidths
    ? { ...DEFAULT_SETTINGS_CARD_WIDTHS }
    : (restClean.settingsCardWidths
      ? normalizeSettingsCardWidths({ ...(current.settingsCardWidths || {}), ...restClean.settingsCardWidths })
      : normalizeSettingsCardWidths(current.settingsCardWidths));
  const next = { ...current, ...restClean, settingsCardWidths: nextWidths, schemaVersion: 2 };
  next.layoutProfile = resolveLayoutProfile(next);
  writeJsonAtomic(getUiPrefsPath(), next);
  return next;
});

export const applyUiProfile = prefsTransaction(getUiPrefsPath)((profile) => {
  const key = String(profile || "").toLowerCase().trim();
  if (key !== "gen1" && key !== "gen2") {
    throw new Error(`Invalid UI profile '${profile}' (expected 'gen1' or 'gen2')`);
  }
  const cur = loadUiPrefs();
  const next = {
    ...(key === "gen1" ? GEN1_PRESET : GEN2_DEFAULTS),
    settingsSectionOrder: cur.settingsSectionOrder,
    settingsCardWidths: normalizeSettingsCardWidths(cur.settingsCardWidths),
    schemaVersion: 2,
  };
  writeJsonAtomic(getUiPrefsPath(), next);
  return next;
});

// ---------- Roles & Pipeline Config ----------

export const DEFAULT_ROLES_CONFIG = Object.freeze({
  schemaVersion: 1,
  highCouncil: Object.freeze({
    lead: SEAT_DEFAULTS.lead,
    pushbackA: SEAT_DEFAULTS.pushbackA,
    pushbackB: SEAT_DEFAULTS.pushbackB,
  }),
  quickDecision: Object.freeze({
    enabled: false,
    claudeSeat: SEAT_DEFAULTS.claudeSeat,
    codexSeat: SEAT_DEFAULTS.codexSeat,
    geminiSeat: SEAT_DEFAULTS.geminiSeat,
  }),
  swarmRoles: Object.freeze({
    queenBee: SEAT_DEFAULTS.lead,
    actingQueenFallback: SEAT_DEFAULTS.pushbackA,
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
    maxEscalationTries: 3,
    targetQualityScore: 9.0,
    // Step 1.1 Scout mirror (canonical copy lives in usage_state.json workflow.scout; see lib/config_sync.mjs)
    scoutModel: "off",
    scoutCitations: true,
    scoutCache: true,
  }),
});

const EFFORT_ENUM = PROVIDER_EFFORTS.codex;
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

export function normalizeQuickDecisionPatch(body, { strict = true } = {}) {
  const sub = {};
  for (const [key, value] of Object.entries(body || {})) {
    let normalized;
    if (key === "enabled") {
      normalized = validateBool("quickDecision", key, value, strict);
    } else if (["claudeSeat", "codexSeat", "geminiSeat"].includes(key)) {
      normalized = validateModelString("quickDecision", key, value, strict);
    } else if (strict) {
      throw new Error(`Unknown rolesConfig.quickDecision.${key}`);
    }
    if (normalized !== undefined) sub[key] = normalized;
  }
  return sub;
}

function validateEnum(section, key, val, allowed, strict) {
  if (typeof val === "string" && allowed.includes(val)) return val;
  if (strict) throw new Error(`Invalid ${section}.${key} '${val}' (expected ${allowed.join("|")})`);
  return undefined;
}

function validateRolesPatch(patch, { strict = true, capabilities } = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("rolesConfig patch must be a plain object");
  }
  const out = {};

  for (const [section, body] of Object.entries(patch)) {
    if (section === "schemaVersion") continue;
    if (section === "orchestrationMode") {
      out.orchestrationMode = body === "swarm" ? "swarm" : "pipeline";
      continue;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      if (strict) throw new Error(`Invalid rolesConfig.${section} (expected object)`);
      continue;
    }

    if (section === "highCouncil") {
      const sub = {};
      for (const [k, v] of Object.entries(body)) {
        if (k === "members") {
          if (Array.isArray(v)) {
            const cleanMembers = [];
            const seen = new Set();
            for (const item of v) {
              const ok = validateModelString(section, "members", item, strict);
              if (ok !== undefined && !seen.has(ok)) {
                seen.add(ok);
                cleanMembers.push(ok);
              }
            }
            if (cleanMembers.length > 0) sub.members = cleanMembers.slice(0, 20);
            else if (strict) throw new Error("Invalid highCouncil.members (expected non-empty array of model IDs)");
          } else if (strict) {
            throw new Error("Invalid highCouncil.members (expected array)");
          }
          continue;
        }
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
      const sub = normalizeQuickDecisionPatch(body, { strict });
      if (Object.keys(sub).length) out.quickDecision = sub;
      continue;
    }

    if (section === "swarmConfig") {
      const sub = {};
      for (const [key, value] of Object.entries(body)) {
        let normalized;
        if (["coordinator", "worker", "queen"].includes(key)) {
          normalized = value === null ? null : validateModelString(section, key, value, strict);
        } else if (key === "maxParallelWorkers") {
          normalized = validateNumberRange(section, key, value, 1, 8, { integer: true, strict });
        } else if (["sharedBoard", "autoReview"].includes(key)) {
          normalized = validateBool(section, key, value, strict);
        } else if (strict) {
          throw new Error(`Unknown rolesConfig.swarmConfig.${key}`);
        }
        if (normalized !== undefined) sub[key] = normalized;
      }
      if (Object.keys(sub).length) out.swarmConfig = sub;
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
        } else if (k === "providerEfforts") {
          if (!v || typeof v !== "object" || Array.isArray(v)) {
            if (strict) throw new Error("rolesConfig.swarmRoles.providerEfforts must be an object");
            continue;
          }
          const efforts = {};
          for (const [provider, effort] of Object.entries(v)) {
            if (!Object.hasOwn(PROVIDER_EFFORTS, provider)) {
              if (strict) throw new Error("Unknown effort provider: " + provider);
              continue;
            }
            const tiers = capabilities?.[provider]?.efforts || PROVIDER_EFFORTS[provider];
            const ok = validateEnum("swarmRoles.providerEfforts", provider, effort, tiers, strict);
            if (ok !== undefined) efforts[provider] = ok;
          }
          if (Object.keys(efforts).length) sub.providerEfforts = efforts;
        } else if (k === "codexSpeedTier") {
          const ok = validateEnum(section, k, v, capabilities?.codex?.speedTiers || CODEX_SPEED_TIERS, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "codexLightning") {
          const ok = validateEnum(section, k, v, LIGHTNING_ENUM, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "queenReservePct" || k === "claudeQueenReservePct") {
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
        if (k === "stages") {
          if (v && ["builder", "escalator", "approver"].every(slot => typeof v[slot] === "string") &&
              Array.isArray(v.reviewCouncil) && v.reviewCouncil.every(id => typeof id === "string")) {
            sub.stages = { builder: v.builder, escalator: v.escalator, reviewCouncil: [...v.reviewCouncil], approver: v.approver };
          } else if (strict) throw new Error("Invalid workflow stage assignments");
        } else if (["fastBuilder", "autoEscalation", "secondOpinion", "queenSignOff"].includes(k)) {
          const ok = validateBool(section, k, v, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (["maxSelfLoopTries", "maxEscalationTries"].includes(k)) {
          const ok = validateNumberRange(section, k, v, 1, 50, { integer: true, strict });
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "scoutModel") {
          const lowered = typeof v === "string" ? v.trim().toLowerCase() : "";
          const ok = lowered === "off" ? "off" : validateModelString(section, k, v, strict);
          if (ok !== undefined) sub[k] = ok;
        } else if (k === "scoutCitations" || k === "scoutCache") {
          const ok = validateBool(section, k, v, strict);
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

export function loadRolesConfig(filePath = getRolesConfigPath()) {
  const saved = readStore(filePath, null);
  const base = {
    schemaVersion: 1,
    highCouncil: { ...DEFAULT_ROLES_CONFIG.highCouncil },
    quickDecision: { ...DEFAULT_ROLES_CONFIG.quickDecision },
    swarmRoles: normalizeSwarmRolePrefs(DEFAULT_ROLES_CONFIG.swarmRoles),
    pipeline: { ...DEFAULT_ROLES_CONFIG.pipeline },
    projectOverrides: {},
  };
  if (!saved || typeof saved !== "object") return base;
  const clean = validateRolesPatch(saved, { strict: false });
  const overrides = Object.fromEntries(Object.entries(saved.projectOverrides || {}).flatMap(([id, value]) => {
    if (!isProjectId(id) || !value || typeof value !== "object") return [];
    const override = validateRolesPatch(Object.fromEntries(
      ["swarmRoles", "quickDecision", "orchestrationMode", "swarmConfig"]
        .filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]),
    ), { strict: false });
    return Object.keys(override).length ? [[id, override]] : [];
  }));
  return {
    schemaVersion: 1,
    highCouncil: { ...base.highCouncil, ...(clean.highCouncil || {}) },
    quickDecision: { ...base.quickDecision, ...(clean.quickDecision || {}) },
    swarmRoles: normalizeSwarmRolePrefs(DEFAULT_ROLES_CONFIG.swarmRoles, clean.swarmRoles),
    pipeline: { ...base.pipeline, ...(clean.pipeline || {}) },
    projectOverrides: overrides,
  };
}

function isProjectId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]*$/i.test(value) && !Object.hasOwn(Object.prototype, value);
}

export function resolveProjectRolesConfig(config, projectId, capabilities) {
  const overrides = config.projectOverrides || {};
  const project = Object.hasOwn(overrides, projectId) ? overrides[projectId] : {};
  const inherited = normalizeSwarmRolePrefs(config.swarmRoles, {}, capabilities);
  return {
    ...config,
    orchestrationMode: project.orchestrationMode === "swarm" ? "swarm" : "pipeline",
    swarmConfig: {
      coordinator: null, worker: null, queen: null,
      maxParallelWorkers: 4, sharedBoard: true, autoReview: true,
      ...project.swarmConfig,
    },
    swarmRoles: normalizeSwarmRolePrefs(inherited, project.swarmRoles, capabilities),
    quickDecision: { ...config.quickDecision, ...project.quickDecision },
  };
}

export const patchRolesConfig = stateTransaction(getRolesConfigPath)((patch, { projectId, resetSwarmRoles = false, capabilities } = {}) => {
  const clean = validateRolesPatch(patch, { strict: true, capabilities });
  const current = loadRolesConfig();
  if (projectId != null) {
    if (!isProjectId(projectId)) throw new Error("Invalid rolesConfig project ID");
    if (Object.keys(clean).some((key) => !["swarmRoles", "quickDecision", "orchestrationMode", "swarmConfig"].includes(key))) {
      throw new Error("Unsupported project role override");
    }
    const override = { ...current.projectOverrides[projectId] };
    if (resetSwarmRoles) delete override.swarmRoles;
    if (clean.swarmRoles) {
      const previous = override.swarmRoles || {};
      const updates = { ...clean.swarmRoles };
      const swarmRoles = { ...previous, ...updates };
      if (updates.providerEfforts) swarmRoles.providerEfforts = { ...previous.providerEfforts, ...updates.providerEfforts };
      if (updates.codexLightning != null && updates.codexSpeedTier == null) delete swarmRoles.codexSpeedTier;
      if (updates.codexSpeedTier != null && updates.codexLightning == null) {
        swarmRoles.codexLightning = updates.codexSpeedTier === "default" ? "off" : "queen_decides";
      }
      if (updates.queenReservePct != null || updates.claudeQueenReservePct != null) {
        swarmRoles.queenReservePct = swarmRoles.claudeQueenReservePct = updates.queenReservePct ?? updates.claudeQueenReservePct;
      }
      override.swarmRoles = swarmRoles;
    }
    if (clean.quickDecision) override.quickDecision = { ...override.quickDecision, ...clean.quickDecision };
    if (clean.orchestrationMode) override.orchestrationMode = clean.orchestrationMode;
    if (clean.swarmConfig) override.swarmConfig = { ...override.swarmConfig, ...clean.swarmConfig };
    if (Object.keys(override).length) current.projectOverrides[projectId] = override;
    else delete current.projectOverrides[projectId];
    writeStore(getRolesConfigPath(), current);
    return current;
  }
  if (resetSwarmRoles) throw new Error("A project ID is required to reset project guardrails");
  if (clean.orchestrationMode || clean.swarmConfig) throw new Error("A project ID is required to set workflow mode or Swarm configuration");
  const next = {
    ...current,
    highCouncil: { ...current.highCouncil, ...(clean.highCouncil || {}) },
    quickDecision: { ...current.quickDecision, ...(clean.quickDecision || {}) },
    swarmRoles: normalizeSwarmRolePrefs(current.swarmRoles, clean.swarmRoles),
    pipeline: { ...current.pipeline, ...(clean.pipeline || {}) },
  };
  writeStore(getRolesConfigPath(), next);
  return next;
});
