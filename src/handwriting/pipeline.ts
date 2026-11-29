import type { Comparison, OcrEngine, PreparedLine, Reading } from './types';

export async function recognizeLines(lines: PreparedLine[], engines: readonly OcrEngine[]): Promise<Comparison> {
  const readings: Reading[] = [];
  const failed: string[] = [];
  for (const engine of engines) {
    try {
      const text: string[] = [];
      for (const line of lines) text.push(await engine.recognize(line));
      if (text.some(s => s.trim())) readings.push({ id: engine.id, name: engine.name, lines: text });
      else failed.push(engine.name);
    } catch (error) {
      console.warn('Handwriting recognition failed', engine.id, error);
      failed.push(engine.name);
    }
  }
  return { readings, failed };
}

// All independent readings reach this stage together so a future combiner can
// use the original per-line alternatives without coupling engines to the UI.
export function postprocess(readings: Reading[]) {
  return readings.map(r => ({
    engine: r.name,
    text: r.lines.map(s => s.normalize('NFC').trim()).join('\n').trim(),
  })).filter(r => r.text);
}
