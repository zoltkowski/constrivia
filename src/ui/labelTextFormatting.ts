import type { Label, LabelTextStyle } from '../core/runtimeTypes';
import { isLabelFontFamily, labelFontStack, type LabelFontFamily } from '../core/labelFonts';
import { applyLabelTextStyle, editLabelTextStyles, labelTextStyleAt, wrapLabelTextStyles } from './labelTextStyles';

export function initLabelTextFormatting(deps: {
  input: HTMLTextAreaElement;
  getLabel: () => Label | null;
  setLabel: (label: Label) => void;
  fontSize: (delta?: number) => number;
  onChange: () => void;
  onSelectionChange: () => void;
}) {
  const { input } = deps;
  const bold = document.getElementById('labelInlineBold') as HTMLButtonElement;
  const italic = document.getElementById('labelInlineItalic') as HTMLButtonElement;
  const vector = document.getElementById('labelInlineVector') as HTMLButtonElement;
  const clear = document.getElementById('labelInlineClear') as HTMLButtonElement;
  const family = document.getElementById('labelFontFamily') as HTMLSelectElement;
  const toggles = [[bold, 'bold'], [italic, 'italic'], [vector, 'vector']] as const;

  let beforeEdit: { start: number; end: number; wrappedOffset?: number } | undefined;
  const selection = () => ({ start: input.selectionStart, end: input.selectionEnd });
  const scope = (label: Label) => {
    const { start, end } = selection();
    return end > start ? { start, end } : { start: 0, end: label.text.length };
  };
  const stylesInScope = (label: Label) => {
    const { start, end } = scope(label);
    return Array.from({ length: end - start }, (_, i) => labelTextStyleAt(label.textStyles, start + i));
  };
  const refresh = () => {
    const label = deps.getLabel();
    const styles = label ? stylesInScope(label) : [];
    const enabled = styles.length > 0;
    family.disabled = !label;
    if (label) {
      input.style.fontFamily = labelFontStack(label.fontFamily);
      const values = input.selectionStart === input.selectionEnd ? [isLabelFontFamily(label.fontFamily) ? label.fontFamily : undefined] : styles.map(style => style.fontFamily);
      const first = values[0];
      family.value = values.every(value => value === first) ? (first ?? 'inherit') : 'mixed';
    }
    clear.disabled = !label || input.selectionStart === input.selectionEnd;
    for (const [button, key] of toggles) {
      button.disabled = !enabled;
      const active = enabled && styles.every(style => style[key]);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  };
  const apply = (patch: LabelTextStyle | null) => {
    const label = deps.getLabel();
    if (!label) return;
    const { start, end } = scope(label);
    const whole = input.selectionStart === input.selectionEnd;
    const next = { ...label };
    let rangePatch = patch;
    if (whole && patch?.color !== undefined) {
      next.color = patch.color;
      rangePatch = { color: undefined };
    }
    if (whole && patch?.fontSize !== undefined) {
      next.fontSize = patch.fontSize - deps.fontSize(0);
      rangePatch = { fontSize: undefined };
    }
    if (whole && patch && 'fontFamily' in patch) {
      next.fontFamily = patch.fontFamily;
      rangePatch = { fontFamily: undefined };
    }
    const textStyles = applyLabelTextStyle(label.text, label.textStyles, start, end, rangePatch);
    next.textStyles = textStyles.length ? textStyles : undefined;
    if (JSON.stringify(next) !== JSON.stringify(label)) {
      deps.setLabel(next);
      deps.onChange();
    }
    refresh();
  };
  const toggle = (key: typeof toggles[number][1]) => {
    const label = deps.getLabel();
    const active = label && stylesInScope(label).every(style => style[key]);
    apply({ [key]: !active });
  };
  // Native select popovers move focus away from the editor, especially on touch.
  // Capture before the popover opens and restore the exact selection and scroll.
  let savedSelection: { start: number; end: number; direction: 'forward' | 'backward' | 'none'; top: number; left: number } | undefined;
  const rememberSelection = () => {
    savedSelection = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection ?? 'none', top: input.scrollTop, left: input.scrollLeft };
  };
  family.addEventListener('pointerdown', rememberSelection);
  family.addEventListener('focus', () => { if (!savedSelection) rememberSelection(); });
  family.addEventListener('change', () => {
    const value = family.value;
    if (!['inherit', 'system', 'caveat', 'kalam', 'stix'].includes(value)) return;
    const saved = savedSelection;
    if (saved) input.setSelectionRange(saved.start, saved.end, saved.direction);
    apply({ fontFamily: value === 'inherit' ? undefined : value as LabelFontFamily });
    input.focus({ preventScroll: true });
    if (saved) { input.setSelectionRange(saved.start, saved.end, saved.direction); input.scrollTop = saved.top; input.scrollLeft = saved.left; }
    savedSelection = undefined;
    refresh();
  });
  family.addEventListener('blur', () => { savedSelection = undefined; });
  for (const [button, key] of toggles) {
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', () => toggle(key));
  }
  clear.addEventListener('pointerdown', event => event.preventDefault());
  clear.addEventListener('click', () => apply(null));
  input.addEventListener('beforeinput', event => {
    beforeEdit = selection();
    beforeEdit.wrappedOffset = (event as InputEvent & { wrappedSelectionOffset?: number }).wrappedSelectionOffset;
    if (beforeEdit.start !== beforeEdit.end) return;
    if (event.inputType === 'deleteContentBackward' && beforeEdit.start > 0) {
      beforeEdit.start -= /[\uDC00-\uDFFF]/.test(input.value[beforeEdit.start - 1]) ? 2 : 1;
    } else if (event.inputType === 'deleteContentForward' && beforeEdit.end < input.value.length) {
      beforeEdit.end += String.fromCodePoint(input.value.codePointAt(beforeEdit.end)!).length;
    }
  });
  input.addEventListener('input', () => {
    const label = deps.getLabel();
    if (label && input.value !== label.text) {
      const textStyles = beforeEdit?.wrappedOffset !== undefined
        ? wrapLabelTextStyles(label.text, input.value, label.textStyles, beforeEdit, beforeEdit.wrappedOffset)
        : editLabelTextStyles(label.text, input.value, label.textStyles, beforeEdit);
      deps.setLabel({ ...label, text: input.value, textStyles: textStyles.length ? textStyles : undefined });
      deps.onChange();
    }
    beforeEdit = undefined;
    refresh();
  });
  ['select', 'keyup', 'pointerup', 'focus'].forEach(event => input.addEventListener(event, () => { refresh(); deps.onSelectionChange(); }));
  input.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['b', 'i'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      event.stopPropagation();
      toggle(event.key.toLowerCase() === 'b' ? 'bold' : 'italic');
    }
  });
  refresh();
  const size = () => {
    const label = deps.getLabel();
    if (!label) return null;
    const base = deps.fontSize(label.fontSize);
    if (input.selectionStart === input.selectionEnd) return base;
    return labelTextStyleAt(label.textStyles, input.selectionStart).fontSize ?? base;
  };
  const selectedColor = () => {
    if (input.selectionStart === input.selectionEnd) return undefined;
    return labelTextStyleAt(deps.getLabel()?.textStyles, input.selectionStart).color;
  };
  return { refresh, size, apply, selectedColor };
}
