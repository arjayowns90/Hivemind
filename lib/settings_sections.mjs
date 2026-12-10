export const DEFAULT_SETTINGS_SECTION_ORDER = Object.freeze([
  "appearance",
  "layout",
  "guardrails",
  "council",
]);

export const DEFAULT_SETTINGS_CARD_WIDTHS = Object.freeze({
  council: "half",
  guardrails: "half",
  layout: "half",
  appearance: "half",
});

export const VALID_SETTINGS_CARD_WIDTHS = Object.freeze(["full", "half"]);

export function normalizeSettingsSectionOrder(order) {
  const saved = Array.isArray(order) ? order : [];
  const mapped = saved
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
