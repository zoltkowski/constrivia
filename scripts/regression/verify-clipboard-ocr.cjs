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
    await page.route('**/src/main.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + '\nwindow.__imageTest={state:()=>({runtime,busy:recognizingInk,clipboardImage,stroke:THEME.defaultStroke})};' });
    });
    let requests = 0;
    await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
      requests++;
      assert.match(route.request().postDataJSON().messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
      await route.fulfill({ json: { choices: [{ message: { content: 'Treść zadania\n<vec>AB</vec> = 2' } }] } });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`, { waitUntil: 'networkidle' });
    if (await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    await page.locator('#openRouterOcrKey').evaluate(input => { input.value = 'test-key'; });

    const setMockClipboard = (kind, text = 'Test') => page.evaluate(({ kind, text }) => {
      window.__mockClipboardKind = kind;
      window.__mockClipboardText = text;
      Object.defineProperty(navigator.permissions, 'query', {
        configurable: true,
        value: async () => ({ state: 'granted', addEventListener() {} }),
      });
      Object.defineProperty(navigator.clipboard, 'read', {
        configurable: true,
        value: async () => {
          if (window.__mockClipboardKind !== 'image') {
            return [{ types: ['text/plain'], getType: async () => new Blob([window.__mockClipboardText || ''], { type: 'text/plain' }) }];
          }
          const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 80;
          const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 400, 80); ctx.fillStyle = 'black'; ctx.font = '32px Arial'; ctx.fillText(window.__mockClipboardText, 10, 50);
          const blob = await new Promise(resolve => canvas.toBlob(resolve));
          return [{ types: ['image/png'], getType: async () => blob }];
        },
      });
    }, { kind, text });

    const focusWindow = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

    const pasteImage = (text = 'Hello world') => page.evaluate(async text => {
      const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 80;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 400, 80); ctx.fillStyle = 'black'; ctx.font = '32px Arial'; ctx.fillText(text, 10, 50);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      const data = new DataTransfer(); data.items.add(new File([blob], 'text.png', { type: 'image/png' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);

    // 1. Initial load without clipboard image / permission: both buttons hidden.
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'OCR button must stay hidden without a clipboard image');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false, 'Dismiss OCR button must stay hidden without a clipboard image');

    // 2. Granted clipboard-read with only text in clipboard -> both buttons stay hidden.
    await setMockClipboard('text', 'plain');
    await focusWindow();
    await page.waitForTimeout(50);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'Text-only clipboard keeps OCR button hidden');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false, 'Text-only clipboard keeps dismiss button hidden');

    // 3. Granted clipboard-read with image -> both buttons appear; online OCR runs and hides them; focus with same image keeps them hidden; Undo removes label.
    await setMockClipboard('image', 'Test');
    await focusWindow();
    await page.waitForFunction(() => window.__imageTest.state().clipboardImage !== null);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'Clipboard image reveals OCR button');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), true, 'Clipboard image reveals dismiss button');
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__imageTest.state().busy && Object.keys(window.__imageTest.state().runtime.labels).length === 1, null, { timeout: 30000 });
    let label = Object.values((await page.evaluate(() => window.__imageTest.state())).runtime.labels)[0];
    assert.equal(label.text, 'Treść zadania\nAB = 2');
    assert.equal(requests, 1);
    assert.equal(label.color, (await page.evaluate(() => window.__imageTest.state())).stroke, 'OCR label uses the visible theme color');
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'OCR hides after successful recognition');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false, 'Dismiss hides after successful recognition');
    await focusWindow();
    await page.waitForTimeout(50);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'Already-recognized image stays hidden on focus');
    await page.locator('#undo').click();
    assert.equal(Object.keys((await page.evaluate(() => window.__imageTest.state())).runtime.labels).length, 0);

    // 4. Online OCR off + paste image -> buttons appear without auto-running OCR; local OCR recognizes text and hides buttons.
    await page.locator('#onlineOcrToggle').evaluate(input => { input.checked = false; input.dispatchEvent(new Event('change')); });
    await setMockClipboard('text', '');
    await pasteImage('Hello world');
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'Pasting a new image reveals OCR');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), true, 'Pasting a new image reveals dismiss');
    assert.equal(requests, 1, 'Pasting does not start recognition before a click');
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__imageTest.state().busy, null, { timeout: 90000 });
    label = Object.values((await page.evaluate(() => window.__imageTest.state())).runtime.labels)[0];
    assert.ok(label && /hello/i.test(label.text), `Local OCR did not recognize text: ${label?.text}`);
    assert.equal(requests, 1);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false);

    // 5. Paste image + writeText clears mocked clipboard -> click dismiss clears clipboard and keeps buttons hidden.
    await pasteImage('Hello world');
    await page.evaluate(() => {
      window.__clearedClipboard = false;
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: async text => {
          window.__clearedClipboard = text === '';
          if (text === '') {
            window.__mockClipboardKind = 'text';
            window.__mockClipboardText = '';
          }
        },
      });
    });
    await page.locator('#dismissClipboardOcrBtn').click();
    await page.waitForFunction(() => window.__clearedClipboard === true);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false);
    assert.equal((await page.evaluate(() => window.__imageTest.state())).clipboardImage, null);
    await focusWindow();
    await page.waitForTimeout(50);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'Cleared clipboard keeps OCR hidden on focus');

    // 6. Stuck clipboard edge case: writeText resolves without clearing image -> dismiss keeps image hidden across focus.
    await setMockClipboard('image', 'Hello world');
    await focusWindow();
    await page.waitForFunction(() => window.__imageTest.state().clipboardImage !== null);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true);
    await page.evaluate(() => {
      window.__stuckWriteCalled = false;
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: async () => { window.__stuckWriteCalled = true; },
      });
    });
    await page.locator('#dismissClipboardOcrBtn').click();
    await page.waitForFunction(() => window.__stuckWriteCalled === true);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    await focusWindow();
    await page.waitForTimeout(50);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'Dismissed image does not reappear when system clipboard retains it');

    // 7. Different image reveals buttons again, and replacing with text hides them.
    await setMockClipboard('image', 'Test');
    await focusWindow();
    await page.waitForFunction(() => window.__imageTest.state().clipboardImage !== null);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), true, 'A new clipboard image reveals OCR on returning to the page');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), true);
    await setMockClipboard('text', 'replaced');
    await focusWindow();
    await page.waitForFunction(() => window.__imageTest.state().clipboardImage === null);
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false, 'Replacing clipboard image with text hides OCR');
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false, 'Replacing clipboard image with text hides dismiss');

    // 8. Both OCR toggles off -> paste leaves buttons hidden and runs no OCR.
    await page.locator('#localOcrToggle').evaluate(input => { input.checked = false; input.dispatchEvent(new Event('change')); });
    await pasteImage('Hello world');
    assert.equal(await page.locator('#recognizeInkBtn').isVisible(), false);
    assert.equal(await page.locator('#dismissClipboardOcrBtn').isVisible(), false);
    assert.equal(requests, 1);
    assert.equal(Object.keys((await page.evaluate(() => window.__imageTest.state())).runtime.labels).length, 1);
    console.log('Clipboard image OCR: visibility, theme color, local, online, undo and dismissal passed');
  } finally { await browser?.close(); await server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
