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
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`,{waitUntil:'networkidle'});
    await page.waitForFunction(()=>window.__ocrTest);
    console.log('OCR page ready');
    if(await page.locator('#swDismissBtn').isVisible()) await page.locator('#swDismissBtn').click();
    const state=()=>page.evaluate(()=>window.__ocrTest.state());
    const line=async points=>{
      await page.mouse.move(...points[0]); await page.mouse.down();
      for(const point of points.slice(1)) await page.mouse.move(...point,{steps:8});
      await page.mouse.up();
    };
    await page.locator('#modeHandwriting').click();
    await line([[300,340],[320,300],[340,340]]);
    await line([[308,324],[332,324]]);
    await line([[480,300],[450,300],[450,340],[480,340]]);
    const original=(await state()).runtime.inkStrokes;
    assert.equal(Object.keys(original).length,3);
    await page.locator('#modeMultiselect').click();
    await line([[270,275],[510,365]]);
    assert.equal((await state()).selection.length,3,'The actual multiselect rectangle selects separated ink groups');
    console.log('Separated strokes selected through the UI');
    if(!await page.locator('#recognizeInkBtn').isVisible()) await page.locator('#styleMenu').click();
    await page.locator('#recognizeInkBtn').click();
    console.log('Recognition started');
    await page.waitForFunction(()=>!window.__ocrTest.state().busy,{},{timeout:90000});
    let s=await state();
    let labels=Object.values(s.runtime.labels);
    assert.equal(labels.length,2,`Both engines should add readings: ${JSON.stringify(labels)}`);
    assert.ok(labels.some(label=>label.text.startsWith('Offline geometry glyphs\n')),'Geometry reading identifies its engine');
    assert.ok(labels.some(label=>label.text.startsWith('PaddleOCR Latin (offline)\n')),'Paddle reading identifies its engine');
    assert.deepEqual(s.runtime.inkStrokes,original,'OCR preserves every source stroke');
    const results=JSON.stringify(labels);
    await page.locator('#undo').click();
    s=await state();
    assert.equal(Object.keys(s.runtime.labels).length,0,'One undo removes the entire comparison');
    assert.deepEqual(s.runtime.inkStrokes,original);
    await page.locator('#redo').click();
    s=await state();
    assert.equal(JSON.stringify(Object.values(s.runtime.labels)),results,'One redo restores both labels');
    assert.deepEqual(s.runtime.inkStrokes,original);
    console.log('Real ink multiselect, both offline engine labels, source preservation and atomic undo/redo passed');
    await page.locator('#undo').click();
    await page.locator('#modeMove').click();
    await page.locator('#modeMultiselect').click();
    await line([[270,275],[510,345]]);
    assert.equal((await state()).selection.length,3);
    await page.locator('#openRouterOcrKey').evaluate(input => { input.value = 'ocr-test-key'; });
    let requests = 0;
    await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
      requests++;
      const request = route.request();
      assert.equal(request.headers().authorization, 'Bearer ocr-test-key');
      const content = request.postDataJSON().messages[0].content;
      assert.match(content.find(part => part.type === 'image_url').image_url.url, /^data:image\/png;base64,/);
      await route.fulfill({ json: { choices: [{ message: { content: '∠ABC = α' } }] } });
    });
    await page.route('**/ocr/paddle-v1/latin_dict.txt',route=>route.fulfill({status:503,body:'deliberate regression-test failure'}));
    if(!await page.locator('#recognizeInkBtn').isVisible()) await page.locator('#styleMenu').click();
    await page.locator('#recognizeInkBtn').click();
    await page.waitForFunction(()=>!window.__ocrTest.state().busy,{},{timeout:90000});
    s=await state(); labels=Object.values(s.runtime.labels);
    assert.equal(requests,1);
    assert.equal(labels.length,2,'Local and remote readings survive a Paddle failure');
    assert.ok(labels.some(label=>label.text.startsWith('Offline geometry glyphs\n')));
    assert.ok(labels.some(label=>label.text.endsWith('\n∠ABC = α')));
    assert.ok(!await page.evaluate(()=>JSON.stringify(window.__ocrTest.save()).includes('ocr-test-key')));
    assert.match(await page.locator('#hintBar').textContent(),/PaddleOCR Latin/,'The missing engine is reported to the user');
    assert.deepEqual(s.runtime.inkStrokes,original);
    assert.equal(await page.locator('#recognizeInkBtn').isEnabled(),true,'The button recovers after an engine failure');
    console.log('Model failure reporting and independent fallback passed');
    assert.deepEqual(errors,[]);
  } finally { await browser?.close(); await server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
