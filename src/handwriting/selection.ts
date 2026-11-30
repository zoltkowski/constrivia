import type { InkStrokeRuntime } from '../core/runtimeTypes';
import type { InkPoint } from './types';

// Snapshot the selected paths in document order (selection order can be arbitrary).
export function extractInk(strokes: Record<string, InkStrokeRuntime>, ids: Set<string>) {
  const paths: InkPoint[][] = [];
  let left = Infinity, top = Infinity, bottom = -Infinity;
  let color = '';
  for (const stroke of Object.values(strokes)) {
    if (!ids.has(stroke.id)) continue;
    const path = stroke.points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map(({ x, y }) => ({ x, y }));
    if (!path.length) continue;
    for (const p of path) {
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      bottom = Math.max(bottom, p.y);
    }
    paths.push(path);
    if (!color) color = stroke.color;
  }
  return paths.length ? { paths, left, top, bottom, color } : null;
}
