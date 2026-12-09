export const DEFAULT_SETTINGS_SECTION_ORDER = Object.freeze([
  "pipeline",
  "benchmarks",
  "quality-gates",
  "council",
  "guardrails",
  "project-trust",
  "layout",
  "appearance",
]);

export function normalizeSettingsSectionOrder(order) {
  const saved = Array.isArray(order) ? order : [];
  // Keep known sections in the saved order and append newly introduced sections.
  return [...new Set([
    ...saved.filter((id) => DEFAULT_SETTINGS_SECTION_ORDER.includes(id)),
    ...DEFAULT_SETTINGS_SECTION_ORDER,
  ])];
}
