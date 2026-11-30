import * as ort from 'onnxruntime-web/wasm';
import type { OcrEngine, PreparedLine } from './types';

// All resources are served by the application, including the WASM loader. No CDN.
const ASSETS = '/ocr/paddle-v1/';
let resources: Promise<{ session: ort.InferenceSession; alphabet: string[] }> | undefined;

function loadResources() {
  if (!resources) {
    resources = (async () => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmPaths = ASSETS;
      const dictionary = await fetch(`${ASSETS}latin_dict.txt`);
      if (!dictionary.ok) throw new Error('Nie udało się wczytać słownika PaddleOCR.');
      const alphabet = ['', ...(await dictionary.text()).replace(/\r/g, '').trimEnd().split('\n'), ' '];
      const session = await ort.InferenceSession.create(`${ASSETS}latin-rec.onnx`, {
        executionProviders: ['wasm'], graphOptimizationLevel: 'all',
      });
      return { session, alphabet };
    })().catch((error) => { resources = undefined; throw error; });
  }
  return resources;
}

/** Paddle's RGB CHW normalization; rasterization also works inside a Worker. */
export function rasterizePaddleLine(line: PreparedLine) {
  const height = 48;
  const scale = 40 / Math.max(40, line.height);
  const top = (height - line.height * scale) / 2;
  const maxInkWidth = 4096 - 16;
  if (line.width * scale > maxInkWidth) throw new Error('Wiersz jest zbyt długi. Rozpoznaj go w krótszych fragmentach.');
  const scaleX = Math.min(scale * 1.35, line.width > 0 ? maxInkWidth / line.width : Infinity);
  const width = Math.min(4096, Math.max(64, Math.ceil(line.width * scaleX + 16)));
  const plane = new Float32Array(width * height).fill(1);
  const radius = Math.max(0.8, scale * 0.95);
  const dot = (x: number, y: number) => {
    for (let py = Math.max(0, Math.floor(y - radius - 1)); py <= Math.min(height - 1, Math.ceil(y + radius + 1)); py++) {
      for (let px = Math.max(0, Math.floor(x - radius - 1)); px <= Math.min(width - 1, Math.ceil(x + radius + 1)); px++) {
        const coverage = Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(px - x, py - y)));
        const index = py * width + px;
        plane[index] = Math.min(plane[index], 1 - 2 * coverage);
      }
    }
  };
  for (const stroke of line.strokes) {
    for (let i = 0; i < stroke.length; i++) {
      const a = stroke[Math.max(0, i - 1)], b = stroke[i];
      const steps = Math.max(1, Math.ceil(Math.hypot((b.x - a.x) * scaleX, (b.y - a.y) * scale) * 2));
      for (let step = 0; step <= steps; step++) dot(8 + (a.x + (b.x - a.x) * step / steps) * scaleX, top + (a.y + (b.y - a.y) * step / steps) * scale);
    }
  }
  const data = new Float32Array(plane.length * 3);
  for (let channel = 0; channel < 3; channel++) data.set(plane, channel * plane.length);
  return { data, width, height };
}

export const paddleEngine: OcrEngine = {
  id: 'paddle', name: 'PaddleOCR Latin (offline)',
  async recognize(line) {
    if (!line.strokes.some((stroke) => stroke.length)) return '';
    return recognizePaddleRaster(rasterizePaddleLine(line));
  },
};

export async function recognizePaddleRaster({ data, width, height }: { data: Float32Array; width: number; height: number }) {
    const { session, alphabet } = await loadResources();
    const input = new ort.Tensor('float32', data, [1, 3, height, width]);
    let outputs: Record<string, ort.Tensor> | undefined;
    try {
      outputs = await session.run({ [session.inputNames[0]]: input });
      const output = outputs[session.outputNames[0]];
      const classes = output.dims[output.dims.length - 1];
      if (classes !== alphabet.length) throw new Error('Niezgodny model i słownik PaddleOCR.');
      let previous = -1, text = '';
      for (let offset = 0; offset < output.data.length; offset += classes) {
        let best = 0;
        for (let c = 1; c < classes; c++) if (Number(output.data[offset + c]) > Number(output.data[offset + best])) best = c;
        if (best !== 0 && best !== previous) text += alphabet[best];
        previous = best;
      }
      return text.trim();
    } finally {
      input.dispose();
      if (outputs) for (const output of Object.values(outputs)) output.dispose();
    }
}
