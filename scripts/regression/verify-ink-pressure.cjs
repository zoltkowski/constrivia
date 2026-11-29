const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 5279, strictPort: true } });
  await server.listen(); let browser;
  try {
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' });
    await page.route('**/src/main.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `
window.__pressure = { state: () => ({defaultInkPressureEnabled,inkPressureEnabled,ink:Object.values(runtime.inkStrokes)}), save:serializeCurrentDocument, load:applyPersistedDocument,
draw: () => { const event=(x,pressure)=>new PointerEvent('pointerdown',{pointerId:42,pointerType:'pen',clientX:x,clientY:400,pressure}); beginInkStroke(event(300,.2)); appendInkStrokePoint(event(310,.8)); endInkStroke(42); },
select: () => { selectedInkStrokeId=Object.keys(runtime.inkStrokes).at(-1); updateStyleMenuValues(); }};` });
    });
    await page.goto('http://127.0.0.1:5279/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__pressure);
    const state = () => page.evaluate(() => window.__pressure.state());
    assert.equal((await state()).inkPressureEnabled, true);
    await page.locator('#defaultInkPressure').evaluate(input => { input.checked=false; input.dispatchEvent(new Event('change')); });
    await page.evaluate(() => window.__pressure.draw());
    assert.equal((await state()).ink.at(-1).pressureEnabled, false);
    assert.deepEqual((await state()).ink.at(-1).points.map(p=>Math.round(p.pressure*10)/10), [.2,.8]);
    const saved = await page.evaluate(() => window.__pressure.save());
    await page.evaluate(doc => window.__pressure.load(doc), saved);
    assert.equal((await state()).ink.at(-1).pressureEnabled, false, 'Saved pressure flag survives round trip');
    await page.evaluate(() => window.__pressure.select());
    await page.locator('#styleInkPressure').evaluate(input => { input.checked=true; input.dispatchEvent(new Event('change')); });
    assert.equal((await state()).ink.at(-1).pressureEnabled, true);
    assert.equal((await state()).inkPressureEnabled, false, 'Selection styling leaves future strokes unchanged');
    await page.reload({ waitUntil:'networkidle' }); await page.waitForFunction(() => window.__pressure);
    assert.equal((await state()).inkPressureEnabled, false, 'Default survives reload');
    await page.locator('#styleInkPressure').evaluate(input => { input.checked=true; input.dispatchEvent(new Event('change')); });
    assert.equal((await state()).inkPressureEnabled, true);
    assert.equal((await state()).defaultInkPressureEnabled, false, 'Temporary override leaves saved default unchanged');
    await page.reload({ waitUntil:'networkidle' }); await page.waitForFunction(() => window.__pressure);
    assert.equal((await state()).inkPressureEnabled, false, 'Temporary override resets on reload');
    console.log('Ink pressure defaults, samples, selection style, persistence and temporary override passed');
  } finally { await browser?.close(); await server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
