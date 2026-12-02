export const LABEL_FONT_FAMILIES = ['system', 'caveat', 'kalam', 'stix'] as const;
export type LabelFontFamily = typeof LABEL_FONT_FAMILIES[number];
export const isLabelFontFamily = (value: unknown): value is LabelFontFamily =>
  typeof value === 'string' && (LABEL_FONT_FAMILIES as readonly string[]).includes(value);
const preference = 'geometry.defaultLabelFontFamily';
let defaultFamily: LabelFontFamily = (() => {
  try { const value = localStorage.getItem(preference); return isLabelFontFamily(value) ? value : 'system'; }
  catch { return 'system'; }
})();
export function getDefaultLabelFontFamily(): LabelFontFamily { return defaultFamily; }
export function setDefaultLabelFontFamily(value: LabelFontFamily): void {
  defaultFamily = isLabelFontFamily(value) ? value : 'system';
  try { localStorage.setItem(preference, defaultFamily); } catch { /* optional preference */ }
}
export const LABEL_FONT_STACKS: Record<LabelFontFamily, string> = {
  system: 'sans-serif',
  caveat: '"Constrivia Caveat", "Constrivia Noto Sans", "Constrivia Noto Sans Math", sans-serif',
  kalam: '"Constrivia Kalam", "Constrivia Noto Sans", "Constrivia Noto Sans Math", sans-serif',
  stix: '"Constrivia STIX Two Text", "Constrivia STIX Two Math", "Constrivia Noto Sans", "Constrivia Noto Sans Math", sans-serif',
};
export function labelFontStack(value?: LabelFontFamily): string {
  return LABEL_FONT_STACKS[isLabelFontFamily(value) ? value : defaultFamily];
}
