// Test of src/cover.js with synthetic cameras on a circle around the origin.
import { coverage } from '../src/cover.js';
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// a camera at position p that looks at the origin, world up +z, image y down
function look(p) {
  const z = unit(p.map(v => -v)), x = unit(cross(z, [0, 0, 1])), y = cross(z, x);
  const R = [...x, ...y, ...z], t = [0, 1, 2].map(i => -(R[i * 3] * p[0] + R[i * 3 + 1] * p[1] + R[i * 3 + 2] * p[2]));
  return { R, t };
}
const ring = (a0, a1, n, el, r = 2) => Array.from({ length: n }, (_, i) => { const a = (a0 + (a1 - a0) * i / Math.max(1, n - 1)) * Math.PI / 180, e = el * Math.PI / 180; return look([r * Math.cos(e) * Math.cos(a), r * Math.cos(e) * Math.sin(a), r * Math.sin(e)]); });
const pts = Array.from({ length: 101 }, (_, i) => [Math.sin(i) * .3, Math.cos(i * 1.3) * .3, Math.sin(i * 2.1) * .2]);
let bad = 0; const check = (name, ok, got) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}: ${JSON.stringify(got)}`); if (!ok) bad++; };
// 1. A full circle at 30 degrees: all 8 sides, no top, one height.
let c = coverage(ring(0, 350, 36, 30), pts);
check('full circle', c.sides.every(n => n > 0) && c.gaps.join() === 'top' && !c.heights && Math.abs(c.elev[0] - 30) <= 3, { sides: c.sides, gaps: c.gaps, elev: c.elev });
// 2. Half circle: the camera moves to its right. Front, right and back must have frames; left must not.
const half = ring(0, 180, 20, 30);
c = coverage(half, pts);
const has = s => c.sides[['front', 'front right', 'right', 'back right', 'back', 'back left', 'left', 'front left'].indexOf(s)] > 0;
check('half circle to the right', has('front') && has('right') && has('back') && !has('left') && c.gaps.includes('left') && c.gaps.includes('front left'), c.gaps);
// 3. The same half circle in the other direction: then left has frames.
c = coverage(ring(0, -180, 20, 30), pts);
check('half circle to the left', c.gaps.includes('right') && !c.gaps.includes('left'), c.gaps);
// 4. Two heights and a top view.
c = coverage([...ring(0, 350, 36, 10), ...ring(0, 350, 12, 45), ...ring(0, 300, 6, 75)], pts);
check('two heights and top', c.gaps.length === 0 && c.heights && c.top === 6, { gaps: c.gaps, elev: c.elev, top: c.top });
// 5. Object not at the origin: the result must be the same.
const sh = [5, -3, 1], move = ({ R, t }) => ({ R, t: [0, 1, 2].map(i => t[i] - (R[i * 3] * sh[0] + R[i * 3 + 1] * sh[1] + R[i * 3 + 2] * sh[2])) });
c = coverage(half.map(move), pts.map(p => p.map((v, i) => v + sh[i])));
check('moved object', c.gaps.includes('left') && !c.gaps.includes('right'), c.gaps);
// 6. Full circle, but most points are on a wall far behind the object on one side (a room with much texture).
//    The median of the points is then far from the object. The center must come from the camera view directions.
const wall = Array.from({ length: 400 }, (_, i) => [-6 + 0.01 * (i % 20), (i / 20 - 10) * 0.3, (i % 7) * 0.2]);
c = coverage(ring(0, 350, 36, 30), [...pts, ...wall]);
check('full circle, far wall', c.sides.every(n => n > 0), { sides: c.sides, center: c.center.map(v => +v.toFixed(2)) });
// 7. A forward capture (cameras on a line, all look the same direction): the view directions do not cross, so the
//    point median is used. One side only.
const line = Array.from({ length: 20 }, (_, i) => look([2, -1 + i * 0.1, 0.3]).R).map((R, i) => { const p = [2, -1 + i * 0.1, 0.3], d = [-1, 0, 0]; const z = d, x = [0, -1, 0], y = [0, 0, -1]; const RR = [...x, ...y, ...z]; return { R: RR, t: [0, 1, 2].map(k => -(RR[k * 3] * p[0] + RR[k * 3 + 1] * p[1] + RR[k * 3 + 2] * p[2])) }; });
c = coverage(line, pts);
check('forward capture', c.sides.filter(n => n > 0).length <= 2 && Number.isFinite(c.center[0]), { sides: c.sides, center: c.center.map(v => +v.toFixed(2)) });
if (bad) { console.log(`${bad} failed`); process.exit(1); } else console.log('all passed');
