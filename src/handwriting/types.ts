export type InkPoint = { x: number; y: number };
export type PreparedLine = { strokes: InkPoint[][]; width: number; height: number };

export interface OcrEngine {
  id: string;
  name: string;
  recognize(line: PreparedLine): Promise<string>;
}

export type Reading = { id: string; name: string; lines: string[] };
export type Comparison = { readings: Reading[]; failed: string[] };
