import type { OcrEngine, PreparedLine } from './types';

type Point = { x: number; y: number };
type Strokes = Point[][];
// Small, explicit vector alphabet: this engine runs without fonts, canvas, downloads,
// or a trained model. Recognition is approximate, especially for cursive letters.
const paths: Record<string, string> = {
  A:'0,10 5,0 10,10;2,6 8,6', B:'0,10 0,0 6,0 9,2 6,5 0,5;6,5 10,7 8,10 0,10',
  C:'10,1 7,0 2,1 0,5 2,9 7,10 10,9', D:'0,10 0,0 5,0 9,3 10,6 8,9 5,10 0,10',
  E:'10,0 0,0 0,10 10,10;0,5 8,5', F:'10,0 0,0 0,10;0,5 8,5',
  G:'10,2 7,0 2,1 0,5 2,9 7,10 10,8 10,5 6,5', H:'0,0 0,10;10,0 10,10;0,5 10,5',
  I:'0,0 10,0;5,0 5,10;0,10 10,10', J:'10,0 10,8 7,10 3,10 0,7',
  K:'0,0 0,10;10,0 0,5 10,10', L:'0,0 0,10 10,10', M:'0,10 0,0 5,6 10,0 10,10',
  N:'0,10 0,0 10,10 10,0', O:'5,0 1,1 0,5 1,9 5,10 9,9 10,5 9,1 5,0',
  P:'0,10 0,0 7,0 10,2 9,4 6,5 0,5', Q:'5,0 1,1 0,5 1,9 5,10 9,9 10,5 9,1 5,0;6,7 11,11',
  R:'0,10 0,0 7,0 10,2 9,4 6,5 0,5;5,5 10,10', S:'10,1 7,0 2,0 0,2 2,4 8,6 10,8 8,10 3,10 0,9',
  T:'0,0 10,0;5,0 5,10', U:'0,0 0,7 2,10 7,10 10,7 10,0', V:'0,0 5,10 10,0',
  W:'0,0 2,10 5,4 8,10 10,0', X:'0,0 10,10;10,0 0,10', Y:'0,0 5,5 10,0;5,5 5,10', Z:'0,0 10,0 0,10 10,10',
  '0':'5,0 1,1 0,5 1,9 5,10 9,9 10,5 9,1 5,0', '1':'2,2 5,0 5,10',
  '2':'0,2 2,0 7,0 10,2 9,4 0,10 10,10', '3':'0,0 7,0 10,2 7,5 3,5;7,5 10,7 8,10 0,10',
  '4':'8,10 8,0 0,7 10,7', '5':'10,0 0,0 0,5 7,5 10,7 8,10 0,10',
  '6':'9,0 4,0 0,5 0,8 3,10 8,10 10,7 8,5 1,5', '7':'0,0 10,0 3,10',
  '8':'5,5 1,3 2,0 8,0 10,3 5,5 0,7 2,10 8,10 10,7 5,5', '9':'9,5 2,5 0,3 2,0 8,0 10,3 10,7 6,10 1,10',
  '+':'0,5 10,5;5,0 5,10', '-':'0,5 10,5', '=':'0,3 10,3;0,7 10,7',
  '∠':'10,0 0,10 12,10', '∢':'10,0 0,10 12,10;5,5 7,6 8,8 8,10',
  '⟂':'5,0 5,10;0,10 10,10', '∥':'2,0 2,10;8,0 8,10', '∦':'2,0 2,10;8,0 8,10;0,2 10,8',
  '∈':'10,0 4,0 0,3 0,7 4,10 10,10;0,5 8,5', '∩':'0,10 0,4 2,1 5,0 8,1 10,4 10,10',
  '∪':'0,0 0,6 2,9 5,10 8,9 10,6 10,0', '△':'0,10 5,0 10,10 0,10',
  '∼':'0,6 2,4 4,4 7,6 9,6 11,4', '√':'0,6 3,10 6,0 12,0',
  '⇒':'0,3 12,3;0,7 12,7;8,0 13,5 8,10', '⇐':'12,3 0,3;12,7 0,7;5,0 0,5 5,10',
  '⇔':'0,3 12,3;0,7 12,7;8,0 13,5 8,10;5,0 0,5 5,10', '°':'3,0 0,1 0,4 3,5 5,4 5,1 3,0',
  'α':'8,3 5,1 1,3 0,7 2,9 5,8 8,2 8,8 10,9', 'β':'0,13 0,3 2,0 5,0 7,2 5,5 1,5 6,5 8,8 6,10 1,10',
  'γ':'0,2 3,3 6,10 6,13;10,1 6,10', 'δ':'8,1 3,0 3,2 8,6 8,9 5,10 1,9 0,6 2,4 5,4',
  'ε':'9,1 5,0 1,1 0,3 3,5 7,5;3,5 0,7 1,9 5,10 9,9', 'ζ':'0,0 9,0 2,7 2,9 8,10 7,13',
  'η':'0,2 0,10;0,5 3,2 6,2 8,4 8,13', 'θ':'5,0 1,1 0,5 1,9 5,10 9,9 10,5 9,1 5,0;0,5 10,5',
  'λ':'1,0 4,1 10,10;5,3 0,10', 'μ':'0,2 0,13;0,7 2,10 5,9 7,2 7,9 10,10',
  'ξ':'0,0 8,0 3,3 1,4 7,5 1,7 1,9 8,10 7,13', 'π':'0,2 10,2;2,2 2,10;8,2 8,10',
  'σ':'10,2 4,2 1,3 0,6 2,9 6,10 9,8 9,5 6,2', 'τ':'0,2 10,2;5,2 5,8 7,10',
  'φ':'5,0 5,13;5,3 1,3 0,6 2,9 7,9 10,6 9,3 5,3', 'χ':'0,1 10,11;9,1 0,11',
  'ψ':'0,2 1,7 5,9 9,7 10,2;5,0 5,13', 'Γ':'0,10 0,0 10,0',
  'Θ':'5,0 1,1 0,5 1,9 5,10 9,9 10,5 9,1 5,0;2,5 8,5',
  'Π':'0,10 0,0 10,0 10,10', 'Σ':'10,0 0,0 5,5 0,10 10,10',
  'Φ':'5,0 5,12;5,2 1,2 0,6 2,10 8,10 10,6 9,2 5,2',
  'Ψ':'0,0 0,5 2,7 8,7 10,5 10,0;5,0 5,12', 'Ω':'0,10 3,10 1,7 0,4 2,1 5,0 8,1 10,4 9,7 7,10 10,10',
  a:'8,3 5,2 1,3 0,6 1,9 5,10 8,8 8,2 8,10', b:'0,0 0,10 0,5 3,3 7,3 9,6 8,9 4,10 0,8',
  c:'9,3 5,2 1,4 0,7 2,10 6,10 9,9', d:'9,0 9,10 9,5 6,3 2,3 0,6 1,9 5,10 9,8',
  e:'0,6 9,6 8,3 5,2 1,4 0,7 2,10 7,10 9,9', f:'3,10 3,2 5,0 8,0;0,4 7,4',
  g:'9,3 5,2 1,3 0,6 2,9 6,9 9,6 9,12 6,14 1,13', h:'0,0 0,10;0,6 3,3 6,3 8,5 8,10',
  i:'3,4 3,10;3,0 3,0', j:'6,4 6,12 4,14 1,13;6,0 6,0', k:'0,0 0,10;8,3 0,7 8,10',
  l:'3,0 3,9 5,10', m:'0,10 0,3 3,3 5,5 5,10;5,5 7,3 9,3 11,5 11,10',
  n:'0,10 0,3 0,6 3,3 6,3 8,5 8,10', o:'5,2 1,3 0,6 1,9 5,10 9,9 10,6 9,3 5,2',
  p:'0,14 0,3 0,5 3,3 6,3 9,5 9,8 6,10 3,10 0,8', q:'9,14 9,3 9,5 6,3 3,3 0,5 0,8 3,10 6,10 9,8',
  r:'0,10 0,3 0,6 3,3 6,3', s:'9,3 5,2 1,3 1,5 7,7 9,9 6,10 2,10 0,9',
  t:'4,0 4,8 6,10 9,9;0,3 8,3', u:'0,3 0,8 2,10 5,10 8,7 8,3 8,10',
  v:'0,3 5,10 10,3', w:'0,3 2,10 5,5 8,10 10,3', x:'0,3 9,10;9,3 0,10',
  y:'0,3 4,10 8,3 5,12 2,14 0,13', z:'0,3 9,3 0,10 9,10',
};

function bounds(strokes: Strokes) {
  const box = { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity };
  for (const stroke of strokes) for (const point of stroke) {
    box.x = Math.min(box.x, point.x);
    box.y = Math.min(box.y, point.y);
    box.right = Math.max(box.right, point.x);
    box.bottom = Math.max(box.bottom, point.y);
  }
  return box;
}
function cloud(strokes: Strokes) {
  const b = bounds(strokes), w = b.right - b.x, h = b.bottom - b.y, scale = Math.max(w, h, .01);
  const points: Point[] = [];
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.length; i++) {
      const a = stroke[Math.max(0, i - 1)], z = stroke[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(z.x-a.x, z.y-a.y) / scale * 32));
      for (let j = 1; j <= steps; j++) points.push({ x: (a.x+(z.x-a.x)*j/steps-b.x-w/2)/scale, y: (a.y+(z.y-a.y)*j/steps-b.y-h/2)/scale });
    }
  }
  // Bound the nearest-neighbour work even for high-frequency pen input.
  const sampled = points.length > 96
    ? Array.from({length:96},(_,i)=>points[Math.floor(i*(points.length-1)/95)]) : points;
  return { points: sampled, ratio: w / Math.max(h, .01) };
}
function parse(path: string): Strokes {
  return path.split(';').map(s => s.split(' ').map(p => { const [x,y] = p.split(',').map(Number); return {x,y}; }));
}
const templates = Object.entries(paths).map(([text, path]) => ({text, ...cloud(parse(path))}));
function distance(a: Point[], b: Point[]) {
  return a.reduce((sum,p) => sum + Math.min(...b.map(q => Math.hypot(p.x-q.x,p.y-q.y))),0)/a.length;
}
function recognizeGlyph(strokes: Strokes) {
  if (strokes.length === 2 && strokes.every(s => {
    const b = bounds([s]); return b.bottom-b.y > 3 && b.right-b.x < (b.bottom-b.y)*.12;
  })) return '∥';
  const c = cloud(strokes);
  let best = '', score = Infinity;
  for (const t of templates) {
    const d = (distance(c.points,t.points)+distance(t.points,c.points))/2
      + .025*Math.abs(Math.log((c.ratio+.1)/(t.ratio+.1)));
    if (d < score) { score = d; best = t.text; }
  }
  // A rejection is preferable to silently assigning a label to arbitrary scribble.
  return score < .19 ? best : '?';
}

export const glyphEngine: OcrEngine = {
  id: 'glyph', name: 'Offline geometry glyphs',
  async recognize(line: PreparedLine): Promise<string> {
    const strokes = line.strokes.map(s => s.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))).filter(s => s.length);
    if (!strokes.length) return '';
    // Spatial grouping makes crossbars, dots and late-added strokes independent
    // of pen order. A small overlap tolerance preserves adjacent point labels.
    const ordered = strokes.map(s => ({s,b:bounds([s])})).sort((a,b) => a.b.x-b.b.x);
    const groups: { strokes: Strokes; right: number; left: number }[] = [];
    const tolerance = Math.max(.5, Math.min(line.height,40)*.025);
    for (const item of ordered) {
      const previous = groups[groups.length-1];
      const previousBox = previous && bounds(previous.strokes);
      const parallelBars = previousBox && previous.strokes.length === 1
        && previousBox.right-previousBox.x < 2 && item.b.right-item.b.x < 2
        && Math.min(previousBox.bottom-previousBox.y,item.b.bottom-item.b.y) > line.height*.4
        && item.b.x-previous.right < line.height*.4;
      if (previous && (item.b.x <= previous.right+tolerance || parallelBars)) {
        previous.strokes.push(item.s); previous.right = Math.max(previous.right,item.b.right);
      } else groups.push({strokes:[item.s],left:item.b.x,right:item.b.right});
    }
    return groups.map((g,i) => (i && g.left-groups[i-1].right > Math.max(8,line.height*.45) ? ' ' : '')+recognizeGlyph(g.strokes)).join('');
  },
};
