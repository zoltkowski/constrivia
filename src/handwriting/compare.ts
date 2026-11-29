import type { Comparison, InkPoint } from './types';

export function compareInk(paths: InkPoint[][]): Promise<Comparison> {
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
