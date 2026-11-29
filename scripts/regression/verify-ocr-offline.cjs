const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run against the production bundle: neither the Vite dev worker nor mocked
// network responses exercise the service worker's offline asset graph.
(async () => {
  const { preview } = await import('vite');
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
    const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await context.newPage();
    page.on('pageerror', error => console.error(error.message));
    page.on('response', response => { if (response.status() >= 400) console.error(response.status(), response.url()); });
    page.on('console', message => {
      if (['warning', 'error'].includes(message.type())) console.log(message.text());
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, { }, { timeout: 90000 });
    await context.setOffline(true);
    await page.reload();
    if (await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    await page.locator('#modeHandwriting').click();
    for (const path of [[[300, 330], [314, 296], [328, 330]], [[306, 317], [322, 317]]]) {
      await page.mouse.move(...path[0]);
      await page.mouse.down();
      for (const p of path.slice(1)) await page.mouse.move(...p, { steps: 5 });
      await page.mouse.up();
    }
    await page.locator('#modeMultiselect').click();
    await page.mouse.move(275, 270);
    await page.mouse.down();
    await page.mouse.move(355, 350, { steps: 8 });
    await page.mouse.up();
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => /(?:etykiety|labels): 2\./i.test(document.querySelector('#hintBar').textContent),
      {}, { timeout: 60000 });
    assert.equal(await page.locator('#recognizeInkBtn').isDisabled(), false);
    console.log('Both handwriting engines produced a label after an offline reload.');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
