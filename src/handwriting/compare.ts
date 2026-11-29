import type { Comparison, InkPoint } from './types';
import { recognizeOpenRouter, OPENROUTER_MODEL } from './openrouter';

function compareOffline(paths: InkPoint[][]): Promise<Comparison> {
  const worker = new Worker(new URL('./recognition.worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<Comparison>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = worker.onmessageerror = () => {
      worker.terminate();
      reject(new Error('Handwriting worker failed'));
    };
    worker.postMessage(paths);
  });
}

async function compareOnline(paths: InkPoint[][], key: string): Promise<Comparison> {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const stroke of paths) for (const p of stroke) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const scale = Math.min(3, 2000 / Math.max(1, right - left, bottom - top));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((right - left) * scale) + 24;
  canvas.height = Math.ceil((bottom - top) * scale) + 24;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, 1.6 * scale);
  ctx.fillStyle = 'black';
  for (const stroke of paths) {
    ctx.beginPath();
    for (const p of stroke) ctx.lineTo(12 + (p.x - left) * scale, 12 + (p.y - top) * scale);
    ctx.stroke();
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(12 + (stroke[0].x - left) * scale, 12 + (stroke[0].y - top) * scale, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const text = await recognizeOpenRouter(canvas.toDataURL('image/png'), key, AbortSignal.timeout(60000));
  return { readings: [{ id: 'openrouter', name: OPENROUTER_MODEL, lines: text.split('\n') }], failed: [] };
}

export async function compareInk(paths: InkPoint[][], key?: string): Promise<Comparison> {
  if (!key) return compareOffline(paths);
  const [offline, online] = await Promise.allSettled([compareOffline(paths), compareOnline(paths, key)]);
  const result: Comparison = offline.status === 'fulfilled' ? offline.value : { readings: [], failed: ['Offline OCR'] };
  if (online.status === 'fulfilled') result.readings.push(...online.value.readings);
  else result.failed.push(online.reason instanceof Error ? online.reason.message : 'OpenRouter');
  return result;
}
