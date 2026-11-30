const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const { createServer } = await import('vite');
  const server = await createServer({ optimizeDeps:{entries:['index.html'],include:['onnxruntime-web/wasm']}, server: { host: '127.0.0.1', port: 0 } });
  await new Promise((resolve,reject)=>{
    server.httpServer.once('error',reject);
    server.httpServer.listen(0,'127.0.0.1',resolve);
  });
  let browser;
  try {
    browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : undefined,headless:true,timeout:30000});
    const page = await browser.newPage({viewport:{width:1200,height:850},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='warning')console.warn(message.text());});
    await page.route('**/src/main.ts*',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:await response.text()+`
window.__ocrTest={state:()=>({runtime,selection:[...multiSelectedInkStrokes],busy:recognizingInk}), save:serializeCurrentDocument};`});
    });
    const vision = { input_modalities: ['text', 'image'], output_modalities: ['text'] };
    const defaultModel = 'google/gemini-2.5-flash';
    const customModel = 'test/vision';
    await page.route('https://openrouter.ai/api/v1/models', route => route.fulfill({ json: { data: [
      { id: 'test/text', architecture: { input_modalities: ['text'], output_modalities: ['text'] } },
      { id: 'test/image', architecture: { input_modalities: ['image'], output_modalities: ['image'] } },
      { id: defaultModel, architecture: vision },
      { id: customModel, architecture: vision, pricing: { prompt: '0.0000004', completion: '0.0000016' } },
    ] } }));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`,{waitUntil:'networkidle'});
    await page.waitForFunction(()=>window.__ocrTest);
    console.log('OCR page ready');
    if(await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    if (!await page.locator('#settingsBtn').isVisible()) await page.locator('#zoomMenu').click();
    await page.locator('#settingsBtn').click();
    const modelSelect = page.locator('#openRouterOcrModel');
    await modelSelect.locator('option').filter({ hasText: customModel }).waitFor({ state: 'attached' });
    assert.deepEqual(await modelSelect.locator('option').evaluateAll(options => options.map(option => option.value)), [defaultModel, customModel]);
    assert.equal(await modelSelect.inputValue(), defaultModel);
    assert.match(await modelSelect.locator('option').last().textContent(), /\$0\.4 \/ \$1\.6/);
    await modelSelect.selectOption(customModel);
    await page.locator('#settingsCloseBtn').click();
    const state = () => page.evaluate(() => window.__ocrTest.state());
    const line = async points => {
      await page.mouse.move(...points[0]); await page.mouse.down();
      for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 8 });
      await page.mouse.up();
    };
    let onlineRequests = 0;
    let offlineRequests = 0;
    let onlineWorks = true;
    let paddleWorks = true;
    await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
      onlineRequests++;
      const request = route.request();
      assert.equal(request.headers().authorization, 'Bearer ocr-test-key');
      assert.equal(request.postDataJSON().model, customModel);
      assert.match(request.postDataJSON().messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
      if (!onlineWorks) return route.fulfill({ status: 503 });
      await route.fulfill({ json: { choices: [{ message: { content: '<vec>AB</vec> = {x_{1}}/{2}\n∡ABC = α' } }] } });
    });
    await page.route('**/ocr/paddle-v1/latin_dict.txt', route => {
      offlineRequests++;
      return paddleWorks ? route.continue() : route.fulfill({ status: 503 });
    });
    await page.locator('#modeHandwriting').click();
    await line([[300,340],[320,300],[340,340]]);
    await line([[308,324],[332,324]]);
    await line([[480,300],[450,300],[450,340],[480,340]]);
    const original = (await state()).runtime.inkStrokes;
    assert.equal(Object.keys(original).length, 3);

    const selectInk = async () => {
      await page.locator('#modeMove').click();
      await page.locator('#modeMultiselect').click();
      await line([[270,275],[510,365]]);
      assert.equal((await state()).selection.length, 3);
    };
    const convert = async () => {
      await selectInk();
      if (!await page.locator('#recognizeInkBtn').isVisible()) await page.locator('#styleMenu').click();
      await page.locator('#recognizeInkBtn').click();
      await page.waitForFunction(() => !window.__ocrTest.state().busy, {}, { timeout: 90000 });
      const { runtime } = await state();
      assert.deepEqual(runtime.inkStrokes, {});
      const labels = Object.values(runtime.labels);
      assert.equal(labels.length, 1);
      return labels[0];
    };
    const undo = async () => {
      await page.locator('#undo').click();
      const { runtime } = await state();
      assert.deepEqual(runtime.inkStrokes, original);
      assert.deepEqual(runtime.labels, {});
    };
    const setKey = value => page.locator('#openRouterOcrKey').evaluate((input, value) => { input.value = value; }, value);
    await setKey('ocr-test-key');
    const online = await convert();
    assert.equal(online.text, 'AB = {x_{1}}/{2}\n∡ABC = α');
    assert.deepEqual(online.textStyles, [{ start: 0, end: 2, vector: true }]);
    assert.equal(onlineRequests, 1);
    assert.equal(offlineRequests, 0, 'Online success skips offline OCR');
    assert.ok(!await page.evaluate(() => JSON.stringify(window.__ocrTest.save()).includes('ocr-test-key')));
    await undo();
    await page.locator('#redo').click();
    const redone = (await state()).runtime;
    assert.deepEqual(Object.values(redone.labels), [online]);
    assert.deepEqual(redone.inkStrokes, {});
    assert.equal(onlineRequests, 1, 'Redo reuses the saved label');
    await undo();

    onlineWorks = false;
    const fallback = await convert();
    assert.equal(onlineRequests, 2);
    assert.equal(offlineRequests, 1);
    await undo();

    await setKey('');
    const offline = await convert();
    assert.equal(offline.text, fallback.text);
    assert.equal(onlineRequests, 2, 'An empty key skips online OCR');
    assert.equal(offlineRequests, 2);
    await undo();

    paddleWorks = false;
    const glyph = await convert();
    assert.ok(glyph.text.trim());
    assert.equal(offlineRequests, 3);
    await undo();

    const toggle = (id, checked) => page.locator(id).evaluate((input, checked) => {
      input.checked = checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, checked);
    await setKey('ocr-test-key');
    await selectInk();
    await toggle('#localOcrToggle', false);
    if (!await page.locator('#recognizeInkBtn').isVisible()) await page.locator('#styleMenu').click();
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__ocrTest.state().busy);
    assert.equal(onlineRequests, 3);
    assert.equal(offlineRequests, 3, 'Online-only mode never uses local OCR');
    assert.deepEqual((await state()).runtime.inkStrokes, original);
    await toggle('#onlineOcrToggle', false);
    await page.locator('#recognizeInkBtn').waitFor({ state: 'hidden' });
    await toggle('#localOcrToggle', true);
    await page.locator('#recognizeInkBtn').waitFor({ state: 'visible' });
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(() => !window.__ocrTest.state().busy);
    assert.equal(onlineRequests, 3, 'Local-only mode ignores the entered API key');
    assert.equal(offlineRequests, 4);
    await undo();
    assert.deepEqual(errors, []);
    console.log('Online priority, offline fallbacks, formatted replacement and atomic undo/redo passed');
  } finally { await browser?.close(); await server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
