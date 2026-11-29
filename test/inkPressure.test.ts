import { describe, expect, it } from 'vitest';
import { renderInkStroke } from '../src/canvas/renderer';

describe('ink pressure rendering', () => {
  const points = [0.1, 0.3, 0.9].map((pressure, x) => ({ x, y: x, pressure, time: x }));
  function widths(pressureEnabled?: boolean) {
    const result: number[] = [];
    const context = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() { result.push(this.lineWidth); }, lineWidth: 0 };
    renderInkStroke({ color: '#123456', baseWidth: 5, points, pressureEnabled }, context as unknown as CanvasRenderingContext2D, w => w * 2);
    return result;
  }
  it('uses pressure for legacy strokes and enabled strokes', () => {
    expect(widths()).toEqual([2, 6]);
    expect(widths(true)).toEqual([2, 6]);
  });
  it('renders uniform thickness while retaining original samples', () => {
    expect(widths(false)).toEqual([10, 10]);
    expect(points.map(point => point.pressure)).toEqual([0.1, 0.3, 0.9]);
  });
});
