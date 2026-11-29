import type { InkPoint, PreparedLine } from './types';

// Find bands separated by vertical whitespace. Small gaps keep accents,
// degree signs and dots with their line. Preserve pen order inside each band.
export function prepareLines(paths: InkPoint[][]): PreparedLine[] {
  const boxes = paths.flatMap((points, order) => {
    if (!points.length) return [];
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    for (const p of points) {
      top = Math.min(top, p.y);
      bottom = Math.max(bottom, p.y);
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
    }
    return [{ points, order, top, bottom, left, right }];
  }).sort((a, b) => a.top - b.top);
  const heights = boxes.map(b => b.bottom - b.top).filter(h => h > 0).sort((a, b) => a - b);
  const widths = boxes.map(b => b.right - b.left).sort((a, b) => a - b);
  // An equals sign can consist entirely of zero-height strokes.
  const gap = Math.max(heights[Math.floor(heights.length / 2)] ?? 0,
    widths[Math.floor(widths.length / 2)] ?? 0) * 0.35;
  const bands: { bottom: number; boxes: typeof boxes }[] = [];
  for (const box of boxes) {
    const last = bands[bands.length - 1];
    if (!last || box.top > last.bottom + gap) bands.push({ bottom: box.bottom, boxes: [box] });
    else {
      last.bottom = Math.max(last.bottom, box.bottom);
      last.boxes.push(box);
    }
  }
  return bands.map(band => {
    const top = band.boxes[0].top;
    const left = band.boxes.reduce((n, b) => Math.min(n, b.left), Infinity);
    const right = band.boxes.reduce((n, b) => Math.max(n, b.right), -Infinity);
    const height = band.bottom - top;
    const width = right - left;
    const scale = 40 / Math.max(height || width, width / 100, 0.001);
    const strokes = band.boxes.sort((a, b) => a.order - b.order)
      .map(b => b.points.map(p => ({ x: (p.x - left) * scale, y: (p.y - top) * scale })));
    return { strokes, width: Math.max(1, Math.ceil((right - left) * scale)), height: Math.max(1, Math.ceil(height * scale)) };
  });
}
