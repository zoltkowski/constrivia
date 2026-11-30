const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    const page = await browser.newPage({ viewport: { width: 1200, height: 850 }, serviceWorkers: 'block' });
    page.on('pageerror', error => console.error('pageerror:', error));
    await page.route('**/src/main.ts*', async route => { const response = await route.fetch(); await route.fulfill({ response, body: await response.text() + '\nwindow.__imageTest={state:()=>({runtime,busy:recognizingInk,clipboardImage,stroke:THEME.defaultStroke})};' }); });
    let requests = 0;
    await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
      requests++;
      assert.match(route.request().postDataJSON().messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
      await route.fulfill({ json: { choices: [{ message: { content: 'Treść zadania\n<vec>AB</vec> = 2' } }] } });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { waitUntil: 'networkidle' });
    if (await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    await page.locator('#openRouterOcrKey').evaluate(input => { input.value = 'test-key'; });
    const paste = () => page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 80;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 400, 80); ctx.fillStyle = 'black'; ctx.font = '32px Arial'; ctx.fillText('Hello world', 10, 50);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      const data = new DataTransfer(); data.items.add(new File([blob], 'text.png', { type: 'image/png' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'OCR button should be visible before pasting');
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: async () => {
        const canvas = document.createElement('canvas'); canvas.width = 100; canvas.height = 40;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 100, 40); ctx.fillStyle = 'black'; ctx.fillText('Test', 5, 20);
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        return [{ types: ['image/png'], getType: async () => blob }];
      } });
    });
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__imageTest.state().busy && Object.keys(window.__imageTest.state().runtime.labels).length === 1, null, { timeout: 30000 });
    let label = Object.values((await page.evaluate(() => window.__imageTest.state())).runtime.labels)[0];
    assert.equal(label.text, 'Treść zadania\nAB = 2');
    assert.equal(requests, 1);
    assert.equal(label.color, (await page.evaluate(() => window.__imageTest.state())).stroke, 'OCR label uses the visible theme color');
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'OCR hides after successful recognition');
    await page.locator('#undo').click();
    assert.equal(Object.keys((await page.evaluate(() => window.__imageTest.state())).runtime.labels).length, 0);
    await page.locator('#onlineOcrToggle').evaluate(input => { input.checked = false; input.dispatchEvent(new Event('change')); });
    await paste();
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'Pasting a new image reveals OCR');
    assert.equal(requests, 1, 'Pasting does not start recognition before a click');
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__imageTest.state().busy, null, { timeout: 90000 });
    label = Object.values((await page.evaluate(() => window.__imageTest.state())).runtime.labels)[0];
    assert.ok(label && /hello/i.test(label.text), `Local OCR did not recognize text: ${label?.text}`);
    assert.equal(requests, 1);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    await paste();
    await page.evaluate(() => { window.__clearedClipboard = false; Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.__clearedClipboard = text === ''; } }); });
    await page.locator('#dismissClipboardOcrBtn').click();
    assert.equal(await page.evaluate(() => window.__clearedClipboard), true, 'Dismiss clears the system clipboard');
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    assert.equal((await page.evaluate(() => window.__imageTest.state())).clipboardImage, null);
    await page.evaluate(() => {
      Object.defineProperty(navigator.permissions, 'query', { configurable: true, value: async () => ({ state: 'granted' }) });
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(() => window.__imageTest.state().clipboardImage !== null);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'A new clipboard image reveals OCR on returning to the page');
    await page.locator('#dismissClipboardOcrBtn').click();
    await page.locator('#localOcrToggle').evaluate(input => { input.checked = false; input.dispatchEvent(new Event('change')); });
    await paste();
    assert.equal(requests, 1);
    assert.equal(Object.keys((await page.evaluate(() => window.__imageTest.state())).runtime.labels).length, 1);
    console.log('Clipboard image OCR: button, theme color, local, online, undo and dismissal passed');
  } finally { await browser?.close(); await server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
