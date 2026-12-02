const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const out = path.resolve(__dirname, '../../output/playwright/label-styles');
fs.mkdirSync(out, { recursive: true });
const results = { checks: [], errors: [] };
function check(name, passed, data) {
  results.checks.push({ name, passed: !!passed, data });
  if (!passed) throw Error(name + ': ' + JSON.stringify(data));
}
(async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 5217, strictPort: true } });
  await server.listen();
  let browser, page;
  try {
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined), headless: true });
    page = await browser.newPage({ viewport: { width: 1100, height: 850 }, hasTouch: true, serviceWorkers: 'block' });
    page.on('pageerror', error => results.errors.push(error.message));
    await page.route('**/src/main.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `
        window.__labels = {
          load: applyPersistedDocument, save: serializeCurrentDocument,
          select: value => { selectLabel(value); if (value) openStyleMenu(); },
          importConfig: importButtonConfiguration,
          state: () => ({ runtime, historyIndex }),
          hit: findLabelAt, dimensions: label => getLabelScreenDimensions(ctx, label, labelFontSizePx),
          fontSizePx: labelFontSizePx, defaultFontSize: getLabelFontDefault,
          copy: () => {
            const buffer = createConstructionClipboard(runtime, {labels: ['f']});
            return pasteConstructionClipboard(runtime, buffer, 30);
          }
        };` });
    });
    await page.goto('http://127.0.0.1:5217/', { waitUntil: 'networkidle' });
    if (await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    const label = () => ({ text: 'AB + C_1 = √{A/B}\nD', color: '#000000', fontSize: 0, offset: { x: 15, y: -25 } });
    await page.evaluate(document => window.__labels.load(document), { version: 3, model: {
      points: [
        { id: 'p', x: 440, y: 400, label: label() },
        { id: 'q', x: 640, y: 400 }, { id: 'r', x: 440, y: 220 },
      ],
      lines: [{ id: 'l', points: ['p', 'q'], label: label() }],
      angles: [{ id: 'a', vertex: 'p', point1: 'q', point2: 'r', label: label() }],
      labels: [{ id: 'f', ...label(), pos: { x: 460, y: 540 } }],
    } });
    const input = page.locator('#labelText');
    const selectText = async (start, end) => {
      await input.focus();
      await input.evaluate((el, range) => { el.setSelectionRange(...range); el.dispatchEvent(new Event('select')); }, [start, end]);
    };
    const state = () => page.evaluate(() => window.__labels.state());
    const read = async (kind, id) => {
      const s = await state();
      return kind === 'free' ? s.runtime.labels[id] : s.runtime[{ point: 'points', line: 'lines', angle: 'angles' }[kind]][id].label;
    };
    let fragmentColor;
    let fragmentSize;
    for (const [kind, id] of [['point', 'p'], ['line', 'l'], ['angle', 'a'], ['free', 'f']]) {
      await page.evaluate(value => window.__labels.select(value), { kind, id });
      await selectText(0, 2);
      await page.locator('#labelInlineBold').click();
      await page.locator('#labelInlineItalic').click();
      const swatch = page.locator('#styleColorRow .color-btn[data-slot="1"]');
      fragmentColor = await swatch.getAttribute('data-color');
      await swatch.click();
      fragmentSize = Number.parseFloat(await page.locator('#labelFontSizeValue').textContent()) + 1;
      await page.locator('#labelFontIncrease').click();
      const styled = await read(kind, id);
      check(kind + ': combines all four styles on the selected fragment',
        JSON.stringify(styled.textStyles) === JSON.stringify([{ start: 0, end: 2, bold: true, italic: true, color: fragmentColor, fontSize: fragmentSize }]), styled);
      check(kind + ': keeps the original math source editable', styled.text === label().text);
      const dimensions = await page.evaluate(label => window.__labels.dimensions(label), styled);
      check(kind + ': bounds account for larger text', dimensions.lineHeights[0] >= fragmentSize * 1.2, dimensions);
    }
    const styledFree = await read('free', 'f');
    await page.locator('#undo').click();
    check('Undo restores the previous fragment size', (await read('free', 'f')).textStyles[0].fontSize === undefined);
    await page.locator('#redo').click();
    check('Redo restores the fragment formatting', JSON.stringify((await read('free', 'f')).textStyles) === JSON.stringify(styledFree.textStyles));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    await selectText(0, 2);
    await input.press('Control+b');
    check('Ctrl+B removes only bold', (await read('free', 'f')).textStyles[0].bold === undefined && (await read('free', 'f')).textStyles[0].italic);
    await input.press('Control+b');
    const vector = page.locator('#labelInlineVector');
    const fragmentDimensions = label => page.evaluate(
      label => window.__labels.dimensions({ ...label, text: label.text.slice(0, 2) }), label);
    const plainDimensions = await fragmentDimensions(styledFree);
    await vector.click();
    const vectorLabel = await read('free', 'f');
    const vectorDimensions = await fragmentDimensions(vectorLabel);
    check('Vector formatting applies to the selected fragment and reserves height',
      vectorLabel.textStyles[0].vector && vectorLabel.textStyles[0].end === 2 &&
      vectorDimensions.lineHeights[0] > plainDimensions.lineHeights[0] &&
      vectorDimensions.width === plainDimensions.width, vectorLabel);
    const vectorSnapshot = await page.evaluate(() => JSON.parse(JSON.stringify(window.__labels.save())));
    await page.evaluate(doc => window.__labels.load(doc), vectorSnapshot);
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    await selectText(0, 2);
    check('Reload restores the vector formatting button state', await vector.getAttribute('aria-pressed') === 'true');
    await vector.click();
    check('Toggling the vector off preserves the other styles',
      JSON.stringify((await read('free', 'f')).textStyles) === JSON.stringify(styledFree.textStyles));
    await selectText(0, 1);
    await page.locator('#labelInlineClear').click();
    check('Clear formatting affects only the selected character', JSON.stringify((await read('free', 'f')).textStyles) === JSON.stringify([{ start: 1, end: 2, bold: true, italic: true, color: fragmentColor, fontSize: fragmentSize }]));
    await selectText(1, 2);
    await input.press('ArrowRight');
    await input.press('x');
    const edited = await read('free', 'f');
    check('Typing extends the preceding style without changing math', edited.text.startsWith('ABx + C_1') && edited.textStyles[0].end === 3, edited);
    await selectText(0, 0);
    await page.locator('#labelInlineBold').click();
    check('A caret alone applies bold to the whole label', (await read('free', 'f')).textStyles.every(style => style.bold) &&
      (await read('free', 'f')).textStyles.at(-1).end === edited.text.length);
    await page.locator('#undo').click();
    const snapshot = await page.evaluate(() => JSON.parse(JSON.stringify(window.__labels.save())));
    await page.evaluate(doc => window.__labels.load(doc), snapshot);
    const roundtrip = await read('free', 'f');
    check('Native serialization and reload preserve styles', JSON.stringify(roundtrip.textStyles) === JSON.stringify(edited.textStyles));
    await page.evaluate(() => window.__labels.copy());
    const copied = Object.values((await state()).runtime.labels).find(l => l.id !== 'f');
    check('Copy preserves fragment styles', JSON.stringify(copied?.textStyles) === JSON.stringify(roundtrip.textStyles), copied);
    // Verify that the extra width is selectable on canvas, using a simple large free label.
    await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [{ id: 'large', text: 'MMMM', pos: { x: 100, y: 500 }, textStyles: [{ start: 0, end: 4, fontSize: 48, bold: true }] }] } }));
    const hit = await page.evaluate(() => window.__labels.hit({ x: 230, y: 500 }));
    check('Hit testing includes the styled width', hit?.id === 'large', hit);
    await page.screenshot({ path: path.join(out, 'styled-canvas.png') });
    await page.evaluate(doc => window.__labels.load(doc), snapshot);
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    await page.setViewportSize({ width: 390, height: 844 });
    await selectText(1, 3);
    await page.locator('#labelInlineItalic').tap();
    check('Touch formatting preserves the selected fragment', !(await read('free', 'f')).textStyles[0].italic);
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    const languageSelect = page.locator('#languageSelectProminent');
    const changeLanguage = async language => {
      await page.locator('#zoomMenu').click();
      await page.locator('#settingsBtn').click();
      await languageSelect.selectOption(language);
      await page.locator('#settingsCloseBtn').click();
    };
    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    await languageSelect.selectOption('en');
    check('Language selector has an English accessible name', await languageSelect.getAttribute('aria-label') === 'Language');
    await page.locator('#settingsCloseBtn').click();
    await page.locator('#labelAlignToggle').click();
    let alignmentLabel = await page.locator('#labelAlignToggle').evaluate(button => ({ title: button.title, aria: button.getAttribute('aria-label') }));
    check('Label alignment keeps English title and accessible name after interaction', /^Label alignment: (left|center)$/.test(alignmentLabel.title) && alignmentLabel.aria === alignmentLabel.title, alignmentLabel);
    const measurementsLabel = await page.locator('#showMeasurementsBtn').evaluate(button => ({ title: button.title, aria: button.getAttribute('aria-label') }));
    check('Measurement visibility control keeps its English label', /^(Show|Hide) measurements$/.test(measurementsLabel.title) && measurementsLabel.aria === measurementsLabel.title, measurementsLabel);
    await changeLanguage('pl');
    await page.locator('#labelAlignToggle').click();
    alignmentLabel = await page.locator('#labelAlignToggle').evaluate(button => ({ title: button.title, aria: button.getAttribute('aria-label') }));
    check('Label alignment switches back to Polish after interaction', /^Wyrównanie etykiety: do (lewej|środka)$/.test(alignmentLabel.title) && alignmentLabel.aria === alignmentLabel.title, alignmentLabel);
    await changeLanguage('en');
    await page.locator('#labelAlignToggle').click();
    alignmentLabel = await page.locator('#labelAlignToggle').evaluate(button => ({ title: button.title, aria: button.getAttribute('aria-label') }));
    check('Label alignment remains English after switching languages again', /^Label alignment: (left|center)$/.test(alignmentLabel.title) && alignmentLabel.aria === alignmentLabel.title, alignmentLabel);
    const formatRow = page.locator('#labelFontRow');
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const buttons = await formatRow.locator('button').evaluateAll(buttons => buttons.map(button => {
        const { left, right, top, height } = button.getBoundingClientRect();
        return { left, right, centerY: top + height / 2 };
      }));
      check('All formatting buttons fit on one row at ' + width + 'px', buttons.every(button =>
        button.left >= 0 && button.right <= width && Math.abs(button.centerY - buttons[0].centerY) <= 2), buttons);
    }
    check('Vector button displays a square and an arrow',
      await vector.locator('svg rect').count() === 1 && await vector.locator('svg path').count() === 1);
    const plusStroke = await page.locator('#labelFontIncrease .icon').evaluate(icon => getComputedStyle(icon).stroke);
    for (const alignment of ['left', 'center']) {
      const button = page.locator('#labelAlignToggle');
      if (!(await button.getAttribute('title')).endsWith(alignment)) await button.click();
      const stroke = await button.locator('svg path').evaluate(path => getComputedStyle(path).stroke);
      check('Alignment icon uses the toolbar color in ' + alignment + ' mode', stroke === plusStroke, stroke);
    }
    await page.screenshot({ path: path.join(out, 'mobile-formatting.png') });
    for (const mobile of [false, true]) {
      await page.setViewportSize({ width: mobile ? 390 : 1100, height: 850 });
      await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [
        { id: 'f', text: 'ABC', pos: { x: 400, y: 400 } }
      ] } }));
      await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
      if (!await page.locator('#labelGreekRow').isVisible()) await page.locator('#labelGreekToggle').click();
      const greek = page.locator('#labelGreekRow [data-letter="α"]');
      const perpendicular = page.locator('#labelGreekRow [data-letter="⟂"]');
      await selectText(1, 2);
      if (mobile) await greek.tap();
      else await greek.click();
      check('Greek letter replaces the selection (' + (mobile ? 'touch' : 'mouse') + ')',
        (await read('free', 'f')).text === 'AαC');
      await perpendicular.focus();
      await perpendicular.press('Enter');
      check('Keyboard activation inserts a symbol after returning focus to the editor',
        (await read('free', 'f')).text === 'Aα⟂C' &&
        await input.evaluate(el => el.selectionStart === 3 && document.activeElement === el));
      for (const [id, symbol] of [['labelSubscriptBtn', '_{}'], ['labelSuperscriptBtn', '^{}']]) {
        const name = (mobile ? 'Touch' : 'Mouse') + ' ' + id;
        await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [
          { id: 'f', text: 'AB', pos: { x: 400, y: 400 }, textStyles: [{ start: 0, end: 2, bold: true }] }
        ] } }));
        await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
        if (!await page.locator('#labelGreekRow').isVisible()) await page.locator('#labelGreekToggle').click();
        check(name + ': displays the script symbol', await page.locator('#' + id).textContent() === (symbol[0] === '_' ? 'x₁' : 'x²'));
        const insert = async () => {
          if (mobile) await page.locator('#' + id).tap();
          else await page.locator('#' + id).click();
        };
        await selectText(1, 1);
        await insert();
        check(name + ': inserts the script template at the caret', (await read('free', 'f')).text === 'A' + symbol + 'B');
        const caret = await input.evaluate(el => [el.selectionStart, el.selectionEnd, document.activeElement === el]);
        check(name + ': focuses the cursor inside braces', JSON.stringify(caret) === JSON.stringify([3, 3, true]), caret);
        await input.press('7');
        check(name + ': subsequent typing stays inside braces', (await read('free', 'f')).text === 'A' + symbol.slice(0, 2) + '7}B');
        check(name + ': inherits inline formatting', (await read('free', 'f')).textStyles[0].end === 6);
        await page.locator('#undo').click();
        check(name + ': undo removes the typed index only', (await read('free', 'f')).text === 'A' + symbol + 'B');
        await page.locator('#redo').click();
        check(name + ': redo restores the index', (await read('free', 'f')).text === 'A' + symbol.slice(0, 2) + '7}B');
        await selectText(1, 5);
        await insert();
        check(name + ': wraps selected text and places the caret after the index', (await read('free', 'f')).text === 'A' + symbol.slice(0, 2) + symbol.slice(0, 2) + '7}}B' &&
          await input.evaluate(el => el.selectionStart === 8 && el.selectionEnd === 8));
      }
      for (const [id, prefix, suffix] of [
        ['labelSubscriptBtn', '_{', '}'], ['labelSuperscriptBtn', '^{', '}'], ['labelFractionBtn', '{', '}/{}']
      ]) {
        await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [
          { id: 'f', text: 'ABCD', pos: { x: 400, y: 400 }, textStyles: [{ start: 1, end: 2, bold: true }, { start: 2, end: 3, italic: true }] }
        ] } }));
        await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
        if (!await page.locator('#labelGreekRow').isVisible()) await page.locator('#labelGreekToggle').click();
        await selectText(1, 3);
        if (mobile) await page.locator('#' + id).tap(); else await page.locator('#' + id).click();
        const wrapped = await read('free', 'f');
        check(id + ': preserves the selection and surrounding text (' + (mobile ? 'touch' : 'mouse') + ')', wrapped.text === 'A' + prefix + 'BC' + suffix + 'D', wrapped);
        const offset = 1 + prefix.length;
        check(id + ': preserves distinct styles inside the wrapped selection',
          wrapped.textStyles.some(range => range.start <= offset && range.end > offset && range.bold) &&
          wrapped.textStyles.some(range => range.start <= offset + 1 && range.end > offset + 1 && range.italic), wrapped.textStyles);
        const expectedCaret = id === 'labelFractionBtn' ? 7 : 6;
        check(id + ': positions the caret after the index or inside the denominator', await input.evaluate((el, caret) => el.selectionStart === caret && el.selectionEnd === caret && document.activeElement === el, expectedCaret));
        await page.locator('#undo').click();
        check(id + ': undo restores the original text and formatting', (await read('free', 'f')).text === 'ABCD' &&
          JSON.stringify((await read('free', 'f')).textStyles) === JSON.stringify([{ start: 1, end: 2, bold: true }, { start: 2, end: 3, italic: true }]));
      }
      await selectText(2, 2);
      if (mobile) await page.locator('#labelFractionBtn').tap(); else await page.locator('#labelFractionBtn').click();
      check('Fraction inserts an empty template and puts the caret in its numerator (' + (mobile ? 'touch' : 'mouse') + ')',
        (await read('free', 'f')).text === 'AB{}/{}CD' && await input.evaluate(el => el.selectionStart === 3 && el.selectionEnd === 3 && document.activeElement === el));
      await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [{ id: 'f', text: 'α', pos: { x: 400, y: 400 } }] } }));
      await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
      if (!await page.locator('#labelGreekRow').isVisible()) await page.locator('#labelGreekToggle').click();
      await selectText(0, 0);
      const supplement = page.locator('#labelSupplementBtn');
      if (mobile) await supplement.tap(); else await supplement.click();
      check('Supplement button inserts 180°− before a label and leaves the caret after it (' + (mobile ? 'touch' : 'mouse') + ')',
        (await read('free', 'f')).text === '180°−α' && await input.evaluate(el => el.selectionStart === 5 && el.selectionEnd === 5 && document.activeElement === el));
      await page.locator('#undo').click();
      check('Undo removes the supplement template', (await read('free', 'f')).text === 'α');
    }
    await page.screenshot({ path: path.join(out, 'mobile-script-palette.png') });
    await page.setViewportSize({ width: 1100, height: 850 });
    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    const autoSymbols = page.locator('#autoLabelSymbolsToggle');
    check('Automatic symbol palette is initially disabled', !(await autoSymbols.isChecked()));
    await autoSymbols.check();
    await page.locator('#settingsCloseBtn').click();
    await page.evaluate(() => window.__labels.select(null));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    check('The palette opens when editing a label with the setting enabled', await page.locator('#labelGreekRow').isVisible());
    await page.locator('#labelGreekToggle').click();
    check('The palette can still be closed manually', !(await page.locator('#labelGreekRow').isVisible()));
    await input.focus();
    await input.press('End');
    await input.press('x');
    check('Editing does not reopen a manually closed palette', !(await page.locator('#labelGreekRow').isVisible()));
    await page.evaluate(() => window.__labels.select(null));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    check('The palette opens again for a new editing session', await page.locator('#labelGreekRow').isVisible());
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#zoomMenu').click(); await page.locator('#settingsBtn').click();
    check('The setting persists after reload', await autoSymbols.isChecked());
    await page.locator('#settingsCloseBtn').click();
    await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [{ id: 'f', text: 'test', pos: { x: 400, y: 400 } }] } }));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    check('The persisted setting opens the palette after reload', await page.locator('#labelGreekRow').isVisible());
    check('Configuration import accepts the setting', await page.evaluate(() => window.__labels.importConfig(JSON.stringify({ autoLabelSymbols: false }))));
    check('Configuration import updates local storage', await page.evaluate(() => localStorage.getItem('geometry.autoLabelSymbols') === 'false'));
    await page.evaluate(() => window.__labels.select(null));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    check('The palette stays closed in a new session after disabling the option', !(await page.locator('#labelGreekRow').isVisible()));

    await page.setViewportSize({ width: 1100, height: 850 });
    const defaultFont = page.locator('#defaultLabelFontFamily');
    const font = page.locator('#labelFontFamily');
    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    await defaultFont.selectOption('caveat');
    await page.locator('#settingsCloseBtn').click();
    await page.evaluate(() => window.__labels.load({ version: 3, model: { labels: [{
      id: 'f', text: 'Zażółć gęślą jaźń. α + β = 90°; ∡ABC; AB ⟂ CD; k ∥ l',
      pos: { x: 200, y: 380 }, textStyles: [{ start: 0, end: 6, bold: true }],
    }] } }));
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    await selectText(0, 0);
    check('An old label inherits the selected global font', await font.inputValue() === 'inherit' && (await read('free', 'f')).fontFamily === undefined);
    await page.evaluate(() => document.fonts.ready);
    const inheritedWidths = await page.evaluate(async () => {
      const { runtime } = window.__labels.state();
      const label = { ...runtime.labels.f, text: 'MMMMmmmm', textStyles: undefined };
      return [window.__labels.dimensions(label).width, window.__labels.dimensions({ ...label, fontFamily: 'system' }).width];
    });
    check('The global handwriting font affects canvas measurement', Math.abs(inheritedWidths[0] - inheritedWidths[1]) > 1, inheritedWidths);

    await font.selectOption('stix');
    check('At the caret, the font applies to the whole label', (await read('free', 'f')).fontFamily === 'stix');
    await selectText(0, 6);
    await font.selectOption('kalam');
    let fontLabel = await read('free', 'f');
    check('Font selection changes only the chosen range and preserves other styles', fontLabel.fontFamily === 'stix' &&
      fontLabel.textStyles.some(range => range.start === 0 && range.end === 6 && range.bold && range.fontFamily === 'kalam'), fontLabel);
    check('Changing the font preserves the text selection', await input.evaluate(el => el.selectionStart === 0 && el.selectionEnd === 6));
    await page.locator('#undo').click();
    check('Undo removes the selected-range font', !(await read('free', 'f')).textStyles.some(range => range.fontFamily));
    await page.locator('#redo').click();
    check('Redo restores the selected-range font', (await read('free', 'f')).textStyles.some(range => range.fontFamily === 'kalam'));
    const fontsSnapshot = await page.evaluate(() => JSON.parse(JSON.stringify(window.__labels.save())));
    await page.evaluate(doc => { window.__labels.load(doc); window.__labels.copy(); }, fontsSnapshot);
    fontLabel = await read('free', 'f');
    const fontCopy = Object.values((await state()).runtime.labels).find(label => label.id !== 'f');
    check('Saving and copying preserve whole and fragment fonts', fontLabel.fontFamily === 'stix' &&
      fontLabel.textStyles.some(range => range.fontFamily === 'kalam') && fontCopy?.fontFamily === fontLabel.fontFamily &&
      JSON.stringify(fontCopy?.textStyles) === JSON.stringify(fontLabel.textStyles), fontCopy);
    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f' }));
    await selectText(0, 0);
    await font.selectOption('inherit');
    fontLabel = await read('free', 'f');
    check('Restoring inheritance clears only font overrides', fontLabel.fontFamily === undefined &&
      fontLabel.textStyles.some(range => range.bold) && !fontLabel.textStyles.some(range => range.fontFamily), fontLabel);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    check('The global font persists across reload', await defaultFont.inputValue() === 'caveat');

    // Appearance preview uses the global label font and smooth default size slider shifts all labels.
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#tabBtnAppearance').click();
    const preview = page.locator('#previewCanvas');
    const previewCaveat = await preview.evaluate(canvas => canvas.toDataURL());
    await page.locator('#tabBtnGeneral').click();
    await defaultFont.selectOption('system');
    await page.locator('#tabBtnAppearance').click();
    await page.evaluate(() => document.fonts.ready);
    const previewSystem = await preview.evaluate(canvas => canvas.toDataURL());
    check('Appearance preview renders labels with the global label font', previewCaveat !== previewSystem);

    const fontRange = page.locator('#themeFontSizeRange');
    const fontRangeAttrs = await fontRange.evaluate(el => ({ min: el.min, max: el.max, step: el.step }));
    check('Appearance font size slider has expected range attributes',
      fontRangeAttrs.min === '8' && fontRangeAttrs.max === '48' && fontRangeAttrs.step === '1', fontRangeAttrs);
    await fontRange.evaluate(el => { el.value = '18'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    check('Appearance font size slider updates readout smoothly', await page.locator('#themeFontSizeValue').textContent() === '18 px');
    const previewSize18 = await preview.evaluate(canvas => canvas.toDataURL());
    check('Appearance font size slider updates preview canvas immediately', previewSize18 !== previewSystem);
    await page.locator('#resetThemeDefaults').click();
    check('Reset theme defaults restores 14 px font size',
      await page.locator('#themeFontSizeValue').textContent() === '14 px' && await fontRange.inputValue() === '14');
    await page.locator('#settingsCloseBtn').click();

    await page.evaluate(() => window.__labels.load({ version: 3, model: {
      points: [{ id: 'p', x: 300, y: 300, label: { text: 'P', fontSize: -2 } }],
      labels: [
        { id: 'f0', text: 'Default', pos: { x: 400, y: 300 }, fontSize: 0 },
        { id: 'f4', text: 'Large', pos: { x: 400, y: 380 }, fontSize: 4, textStyles: [{ start: 0, end: 2, fontSize: 18 }] },
      ],
    } }));
    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    await page.locator('#tabBtnAppearance').click();
    await fontRange.evaluate(el => {
      el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      el.value = '48';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.value = '20';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('pointerup', { bubbles: true }));
    });
    check('Dragging default font size slider to 48 and back to 20 updates theme display',
      await page.locator('#themeFontSizeValue').textContent() === '20 px');
    const shiftedSizes = await page.evaluate(() => {
      const { runtime } = window.__labels.state();
      return {
        def: window.__labels.defaultFontSize(),
        p: window.__labels.fontSizePx(runtime.points.p.label.fontSize),
        f0: window.__labels.fontSizePx(runtime.labels.f0.fontSize),
        f4: window.__labels.fontSizePx(runtime.labels.f4.fontSize),
        inline: runtime.labels.f4.textStyles[0].fontSize,
      };
    });
    check('Changing default font size from 14 to 20 shifts all existing and inline labels by +6 without clamp drift',
      shiftedSizes.def === 20 && shiftedSizes.p === 18 && shiftedSizes.f0 === 20 && shiftedSizes.f4 === 24 && shiftedSizes.inline === 24,
      shiftedSizes);
    await page.locator('#settingsCloseBtn').click();

    await page.evaluate(() => window.__labels.select({ kind: 'free', id: 'f0' }));
    check('Selecting an existing default label displays the new 20 px size', await page.locator('#labelFontSizeValue').textContent() === '20 px');
    await page.evaluate(() => window.__labels.select(null));
    await page.locator('#modeLabel').click();
    await page.mouse.click(220, 220);
    const createdSize = await page.evaluate(() => {
      const labels = Object.values(window.__labels.state().runtime.labels);
      const created = labels[labels.length - 1];
      return { delta: created.fontSize, px: window.__labels.fontSizePx(created.fontSize) };
    });
    check('A newly created label uses the updated 20 px default size', createdSize.delta === 0 && createdSize.px === 20, createdSize);

    await page.reload({ waitUntil: 'networkidle' });
    check('Updated 20 px default font size persists across reload', await page.evaluate(() => window.__labels.defaultFontSize() === 20));
    await page.locator('#modeLabel').click();
    await page.mouse.click(220, 220);
    const reloadedCreatedPx = await page.evaluate(() => {
      const labels = Object.values(window.__labels.state().runtime.labels);
      return window.__labels.fontSizePx(labels[labels.length - 1].fontSize);
    });
    check('A newly created label after reload uses the persisted 20 px default size', reloadedCreatedPx === 20, reloadedCreatedPx);

    await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    await page.locator('#tabBtnAppearance').click();
    await page.locator('#resetThemeDefaults').click();
    const restoredSizes = await page.evaluate(() => {
      const labels = Object.values(window.__labels.state().runtime.labels);
      return {
        def: window.__labels.defaultFontSize(),
        createdPx: window.__labels.fontSizePx(labels[labels.length - 1].fontSize),
        text: document.getElementById('themeFontSizeValue')?.textContent,
        range: (document.getElementById('themeFontSizeRange'))?.value,
      };
    });
    check('Resetting theme defaults shifts labels back to 14 px',
      restoredSizes.def === 14 && restoredSizes.createdPx === 14 && restoredSizes.text === '14 px' && restoredSizes.range === '14',
      restoredSizes);
    check('No browser exceptions', results.errors.length === 0, results.errors);
  } catch (error) {
    results.errors.push(error.stack || String(error));
    process.exitCode = 1;
    await page?.screenshot({ path: path.join(out, 'error.png') }).catch(() => {});
  } finally {
    await browser?.close();
    await server.close();
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  }
  console.log(JSON.stringify({ checks: results.checks.length, passed: results.checks.filter(c => c.passed).length, errors: results.errors }));
  if (results.errors.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
