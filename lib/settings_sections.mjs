export const DEFAULT_SETTINGS_SECTION_ORDER = Object.freeze([
  "pipeline",
  "council",
  "guardrails",
  "layout",
  "appearance",
]);

export const DEFAULT_SETTINGS_CARD_WIDTHS = Object.freeze({
  pipeline: "full",
  council: "half",
  guardrails: "half",
  layout: "half",
  appearance: "half",
});

export const VALID_SETTINGS_CARD_WIDTHS = Object.freeze(["full", "half"]);

const LEGACY_SECTION_ALIASES = Object.freeze({
  benchmarks: "pipeline",
  "quality-gates": "pipeline",
});

export function normalizeSettingsSectionOrder(order) {
  const saved = Array.isArray(order) ? order : [];
  const mapped = saved
    .map((id) => LEGACY_SECTION_ALIASES[id] || id)
    .filter((id) => DEFAULT_SETTINGS_SECTION_ORDER.includes(id));
  // Keep known sections in the saved order and append newly introduced sections.
  return [...new Set([...mapped, ...DEFAULT_SETTINGS_SECTION_ORDER])];
}

export function normalizeSettingsCardWidths(widths) {
  const out = { ...DEFAULT_SETTINGS_CARD_WIDTHS };
  if (!widths || typeof widths !== "object" || Array.isArray(widths)) {
    return out;
  }
  for (const id of DEFAULT_SETTINGS_SECTION_ORDER) {
    const val = widths[id];
    if (val === "full" || val === "half") {
      out[id] = val;
    }
  }
  return out;
}
