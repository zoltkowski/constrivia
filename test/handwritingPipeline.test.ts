import { describe, expect, it } from 'vitest';
import { extractInk } from '../src/handwriting/selection';
import { prepareLines } from '../src/handwriting/preprocess';
import { postprocess, recognizeLines } from '../src/handwriting/pipeline';

describe('handwriting comparison', () => {
  it('extracts only selected ink in document order without sharing point objects', () => {
    const make = (id: string, x: number) => ({ id, color: 'black', baseWidth: 2, points: [{ x, y: 15, pressure: 1, time: 0 }] });
    const ink = { a: make('a', 6), b: make('b', 0), c: make('c', 9) };
    const selection = extractInk(ink, new Set(['c', 'a']))!;
    expect(selection.paths.map(p => p[0].x)).toEqual([6, 9]);
    expect(selection.left).toBe(6);
    selection.paths[0][0].x = 1;
    expect(ink.a.points[0].x).toBe(6);
  });

  it('orders separate lines and keeps horizontal strokes in an equals sign together', () => {
    const paths = [30, 0, 3].map(y => [{ x: 5, y }, { x: 15, y }]);
    const lines = prepareLines(paths);
    expect(lines.map(l => l.strokes.length)).toEqual([2, 1]);
    expect(lines[0].strokes[0][0]).toEqual({ x: 0, y: 0 });
  });

  it('separates wide cursive lines written in single strokes', () => {
    const lines = [0, 30].map(y => [{ x: 0, y }, { x: 50, y: y + 15 }, { x: 100, y }]);
    expect(prepareLines(lines)).toHaveLength(2);
  });

  it('preserves model and line boundaries, even when another engine has no result', async () => {
    const lines = prepareLines([0, 100].map(y => [{ x: 2, y }, { x: 3, y: y + 10 }]));
    const comparison = await recognizeLines(lines, [
      { id: 'empty', name: 'Empty', recognize: async () => '' },
      { id: 'text', name: 'Text', recognize: async () => ' a\u0328 ' },
    ]);
    expect(comparison.failed).toEqual(['Empty']);
    expect(postprocess(comparison.readings)).toEqual([{ engine: 'Text', text: 'ą\ną' }]);
  });
});
