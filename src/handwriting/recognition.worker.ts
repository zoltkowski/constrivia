import { recognizeLines } from './pipeline';
import { glyphEngine } from './glyph';
import { paddleEngine } from './paddle';
import { prepareLines } from './preprocess';
import type { InkPoint } from './types';

self.onmessage = async (event: MessageEvent<InkPoint[][]>) => {
  const lines = prepareLines(event.data);
  self.postMessage(await recognizeLines(lines, [glyphEngine, paddleEngine]));
};
