import { recognizeLines } from './pipeline';
import { glyphEngine } from './glyph';
import { paddleEngine } from './paddle';
import { prepareLines } from './preprocess';
import type { InkPoint } from './types';

self.onmessage = async (event: MessageEvent<InkPoint[][]>) => {
  const lines = prepareLines(event.data);
  const paddle = await recognizeLines(lines, [paddleEngine]);
  self.postMessage(paddle.readings.length ? paddle : await recognizeLines(lines, [glyphEngine]));
};
