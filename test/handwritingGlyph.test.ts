import { describe, expect, it } from 'vitest';
import { glyphEngine } from '../src/handwriting/glyph';

function ink(paths: string, offset = 0) {
  return paths.split(';').map(s => s.split(' ').map(p => {
    const [x,y] = p.split(',').map(Number); return {x:x*3+offset,y:y*3};
  }));
}
const a = '0,10 5,0 10,10;2,6 8,6';
const b = '0,10 0,0 6,0 9,2 6,5 0,5;6,5 10,7 8,10 0,10';
const c = '10,1 7,0 2,1 0,5 2,9 7,10 10,9';
describe('offline glyph recognizer', () => {
  it('recognizes multiple strokes per label and late crossbars', async () => {
    const strokes = [...ink(a), ...ink(b,39), ...ink(c,78)];
    const crossbar = strokes.splice(1,1)[0]; strokes.push(crossbar);
    expect(await glyphEngine.recognize({strokes,width:110,height:40})).toBe('ABC');
  });
  it('recognizes geometry notation followed by point labels', async () => {
    expect(await glyphEngine.recognize({strokes:[...ink('10,0 0,10 12,10'), ...ink(a,45), ...ink(b,84), ...ink(c,123)],width:155,height:40})).toBe('∠ABC');
  });
  it('distinguishes the angle arc and ignores stroke direction', async () => {
    const strokes = ink('10,0 0,10 12,10;5,5 7,6 8,8 8,10').map(s=>s.reverse()).reverse();
    expect(await glyphEngine.recognize({strokes,width:40,height:40})).toBe('∢');
  });
  it('groups separated parallel bars as one mathematical symbol', async () => {
    expect(await glyphEngine.recognize({strokes:ink('2,0 2,10;6,0 6,10'),width:30,height:40})).toBe('∥');
  });
  it('is independent of translation and scale', async () => {
    const strokes=ink(a).map(s=>s.map(p=>({x:p.x*2+100,y:p.y*2+200})));
    expect(await glyphEngine.recognize({strokes,width:200,height:80})).toBe('A');
  });
  it('accepts empty and non-finite input without throwing', async () => {
    expect(await glyphEngine.recognize({strokes:[[],[{x:NaN,y:0}]],width:0,height:0})).toBe('');
  });
});
