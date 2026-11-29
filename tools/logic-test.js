// Logic smoke test: eval the page's compiled JS with stubs, then exercise
// the pure layout/geometry functions (relax, reflow, routing, snapping).
const fs = require('fs');
const Babel = require(require('path').join(process.env.TEMP, 'babelcheck', 'lib', 'babel.min.js'));
const html = fs.readFileSync('D:/ccfb/runs/45112/workspace/index.html', 'utf8');
const src = Babel.transform(html.match(/<script type="text\/babel"[^>]*>([\s\S]*?)<\/script>/)[1], { presets: ['react'] }).code;

// --- stubs ---
global.React = { useState: () => { }, useRef: () => ({ current: null }), useEffect: () => { }, createElement: () => { } };
global.ReactDOM = { createRoot: () => ({ render: () => { } }) };
global.document = {
  createElement: () => ({ getContext: () => ({ measureText: t => ({ width: String(t).length * 10 }), set font(v) { } }), }),
  getElementById: () => null,
};
global.window = { addEventListener: () => { } };
global.localStorage = { getItem: () => null, setItem: () => { } };

const testHook = ';globalThis.__t = {sampleProject, withRelaxedLabels, reflowFonts, measureLabel, routeLeader, nearestOnPoly, compass, dirVec};';
eval(src.replace(/ReactDOM\.createRoot[\s\S]*$/, testHook));
const T = globalThis.__t;
const assert = (c, msg) => { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok:', msg); };

// 1. sample project + relaxation separates overlapping labels
let p = T.sampleProject();
assert(p.layers.length === 4, 'sample has 4 layers');
p.layers[1].label.pos = { x: 1420, y: 770 }; // force ② onto ③
const q = T.withRelaxedLabels(p, null);
const r2 = q.layers[1].label.pos, r3 = q.layers[2].label.pos;
const m2 = T.measureLabel(q.layers[1]), m3 = T.measureLabel(q.layers[2]);
const overlap = Math.abs(r2.x - r3.x) < (m2.w + m3.w) / 2 && Math.abs(r2.y - r3.y) < (m2.h + m3.h) / 2;
assert(!overlap, 'overlapping labels are separated by relax');

// 2. pinned label stays, others yield
const before = { ...q.layers[2].label.pos };
const moved = { ...q.layers[0].label.pos, x: q.layers[0].label.pos.x + 5 };
const p2 = JSON.parse(JSON.stringify(q));
p2.layers[0].label.pos = moved;
const q2 = T.withRelaxedLabels(p2, p2.layers[0].id);
assert(Math.abs(q2.layers[0].label.pos.x - moved.x) < 1e-6, 'dragged (pinned) label keeps its position');

// 3. font reflow: bigger font on ③ scales others by weight ratio
const p3 = JSON.parse(JSON.stringify(q));
p3.layers[2].label.fontSize = 32;
const q3 = T.reflowFonts(p3, p3.layers[2].id);
assert(q3.layers[2].label.fontSize === 32, 'anchor label keeps requested size');
const ratio = q3.layers[0].label.fontSize / q3.layers[2].label.fontSize;
const expect = (0.9 / 1.2);
assert(Math.abs(ratio - expect) < 0.06, `sizes follow layer weights (ratio ${ratio.toFixed(2)} ≈ ${expect})`);

// 4. leader endpoint snaps onto layer boundary
const lay = q.layers[2];
const a = T.nearestOnPoly(lay.points, lay.label.pos);
let onEdge = false;
for (let i = 0; i < lay.points.length; i++) {
  const A = lay.points[i], B = lay.points[(i + 1) % lay.points.length];
  const cross = (B[0] - A[0]) * (a.y - A[1]) - (B[1] - A[1]) * (a.x - A[0]);
  const dot = (a.x - A[0]) * (a.x - B[0]) + (a.y - A[1]) * (a.y - B[1]);
  if (Math.abs(cross) < 1 && dot <= 1) { onEdge = true; break; }
}
assert(onEdge, 'leader anchor lies on layer boundary');

// 5. route avoids obstacle rect
const route = T.routeLeader({ x: 0, y: 0, w: 40, h: 20 }, { x: 200, y: 10 }, [{ x: 80, y: -30, w: 40, h: 80 }]);
let hits = 0;
for (let i = 0; i + 3 < route.length * 2; i++) { }
// count segment-rect crossings manually
const ob = { x: 80, y: -30, w: 40, h: 80 };
const ptIn = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
for (let i = 0; i < route.length - 1; i++) {
  const s = route[i], e = route[i + 1];
  // sample 50 points along segment
  for (let k = 0; k <= 50; k++) {
    const px = s.x + (e.x - s.x) * k / 50, py = s.y + (e.y - s.y) * k / 50;
    if (ptIn({ x: px, y: py }, ob)) { hits++; break; }
  }
}
assert(hits === 0, 'leader route avoids obstacle label rect');

// 6. compass + attitude
assert(T.compass(135) === '东南', '135° reads as 东南 (example annotation)');
const v = T.dirVec(135);
assert(v.x > 0 && v.y > 0, 'SE dip arrow points down-right on canvas');

console.log(process.exitCode ? 'SOME TESTS FAILED' : 'ALL LOGIC TESTS PASSED');
