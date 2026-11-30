import { postprocess } from './pipeline';
import { recognizeOpenRouter, OPENROUTER_MODEL } from './openrouter';

async function imageCanvas(file: Blob) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { bitmap.close(); }
}

async function recognizeLocal(canvas: HTMLCanvasElement) {
  const { recognizePaddleRaster } = await import('./paddle');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const rows = new Uint8Array(height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (pixels[i] * .299 + pixels[i + 1] * .587 + pixels[i + 2] * .114 < 190) { rows[y] = 1; break; }
  }
  const bands: { top: number; bottom: number }[] = [];
  for (let y = 0; y < height; y++) if (rows[y]) {
    const last = bands[bands.length - 1];
    if (last && y - last.bottom <= 4) last.bottom = y;
    else bands.push({ top: y, bottom: y });
  }
  const lines: string[] = [];
  for (const band of bands) {
    const h = band.bottom - band.top + 1;
    if (h < 2) continue;
    let left = width, right = -1;
    for (let y = band.top; y <= band.bottom; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i] * .299 + pixels[i + 1] * .587 + pixels[i + 2] * .114 < 190) {
        left = Math.min(left, x); right = Math.max(right, x);
      }
    }
    const lineWidth = right - left + 1;
    const scaledWidth = Math.min(4096, Math.max(64, Math.round(lineWidth * 40 / h) + 16));
    const line = document.createElement('canvas');
    line.width = scaledWidth; line.height = 48;
    const lineCtx = line.getContext('2d')!;
    lineCtx.fillStyle = 'white'; lineCtx.fillRect(0, 0, line.width, line.height);
    lineCtx.drawImage(canvas, left, band.top, lineWidth, h, 8, 4, scaledWidth - 16, 40);
    const rgba = lineCtx.getImageData(0, 0, line.width, line.height).data;
    const plane = line.width * line.height, data = new Float32Array(plane * 3);
    for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) data[c * plane + i] = rgba[i * 4 + c] / 127.5 - 1;
    lines.push(await recognizePaddleRaster({ data, width: line.width, height: line.height }));
  }
  return postprocess([{ id: 'paddle', name: 'PaddleOCR Latin (offline)', lines }])[0];
}

export async function recognizeImage(file: Blob, key?: string, model = OPENROUTER_MODEL, useOffline = true) {
  const canvas = await imageCanvas(file);
  if (key) {
    try {
      const text = await recognizeOpenRouter(canvas.toDataURL('image/png'), key, AbortSignal.timeout(60000), model);
      const result = postprocess([{ id: 'openrouter', name: model, lines: text.split('\n') }])[0];
      if (result) return result;
    } catch (error) { console.warn('Online image recognition failed', error); }
  }
  if (useOffline) return recognizeLocal(canvas);
}
