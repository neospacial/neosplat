// Phase v0.5 test: how much a wrong lens center and a rolling shutter damage the solver result,
// and how much the corrections (refinePP, refineRS) recover. Synthetic data only.
// The camera moves on a smooth path for 30 s (1.5 turns around the object, from 10 to 60 degrees
// up, with a small hand movement). 60 frames, 0.5 s apart. Image 1920 x 1440, f = 1280 px.
// Rolling shutter: each row has its own time, s = tau * (v - cy) / cy. The pose at that time comes
// from the same path, so the shift follows the real motion.
// Done criterion of the phase: each corrected case within 10% of the ideal median point error.
import { bundleAdjust } from '../vendor/splatjs/src/sfm/ba.js';
let z = 7; const rnd = () => (z = (z * 16807) % 2147483647) / 2147483647, ga = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const nrm = v => { const n = Math.hypot(...v); return v.map(x => x / n); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const F = 1280, CX = 960, CY = 720, T = 30, M = 60;
function rot(ax, a) { const c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, w] = ax; return [c + x * x * k, x * y * k - w * s, x * w * k + y * s, y * x * k + w * s, c + y * y * k, y * w * k - x * s, w * x * k - y * s, w * y * k + x * s, c + w * w * k]; }
const mul = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]));
/** camera pose at time t (seconds): x_cam = R x + t */
function pose(t) {
  const a = 3 * Math.PI * t / T, e = (10 + 50 * t / T) * Math.PI / 180, r = 0.6 + 0.03 * Math.sin(t * 0.9);
  const C = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)].map(v => v * r), f = nrm(C.map(v => -v)), x = nrm(cr(f, [0, 0, 1])), y = cr(f, x);
  // hand movement: 3 degrees at 0.3 Hz around the image x axis, 2 degrees at 0.45 Hz around the image y axis
  const H = mul(rot([1, 0, 0], 0.052 * Math.sin(2 * Math.PI * 0.3 * t)), rot([0, 1, 0], 0.035 * Math.sin(2 * Math.PI * 0.45 * t + 1)));
  const R = mul(H, [...x, ...y, ...f]);
  return { R, t: [0, 1, 2].map(k => -(R[k * 3] * C[0] + R[k * 3 + 1] * C[1] + R[k * 3 + 2] * C[2])) };
}
const proj = (c, p) => { const q = [0, 1, 2].map(k => c.R[k * 3] * p[0] + c.R[k * 3 + 1] * p[1] + c.R[k * 3 + 2] * p[2] + c.t[k]); return [F * q[0] / q[2] + CX, F * q[1] / q[2] + CY, q[2]]; };
// shake: a random rotation for each frame (degrees), constant during the frame. The motion model cannot follow it.
function make({ off = [0, 0], tau = 0, shake = 0 } = {}) {
  z = 7; const times = Array.from({ length: M }, (_, i) => i * T / M), jit = times.map(() => mul(rot([1, 0, 0], shake * Math.PI / 180 * ga()), rot([0, 1, 0], shake * Math.PI / 180 * ga())));
  const at = (i, t) => { const p = pose(t), R = mul(jit[i], p.R), C = [0, 1, 2].map(k => -(p.R[k] * p.t[0] + p.R[3 + k] * p.t[1] + p.R[6 + k] * p.t[2])); return { R, t: [0, 1, 2].map(k => -(R[k * 3] * C[0] + R[k * 3 + 1] * C[1] + R[k * 3 + 2] * C[2])) }; };
  const cams = times.map((t, i) => at(i, t)), pts = [], obs = [];
  for (let j = 0; j < 3000; j++) { const d = nrm([ga(), ga(), ga()]), s = .12 + .1 * rnd(); pts.push(d.map(v => v * s)); }
  for (let j = 0; j < pts.length; j++) for (let i = 0; i < M; i++) {
    if (rnd() > .08) continue;
    let [u, v] = proj(cams[i], pts[j]);
    if (tau) for (let k = 0; k < 4; k++) [u, v] = proj(at(i, times[i] + tau * (v - CY) / CY), pts[j]);
    obs.push({ ci: i, pi: j, u: u + off[0] + ga() * .3, v: v + off[1] + ga() * .3 });
  }
  const C = cams.map((c, i) => ({ R: [...c.R], t: c.t.map(v => v + (i ? ga() * .003 : 0)) })), P = pts.map(p => p.map(v => v + ga() * .003));
  return { C, P, pts, obs, times };
}
// median point error after a similarity alignment to the true points (mm)
function err(P, G) {
  P = P.map(p => [...p]);
  for (let it = 0; it < 6; it++) {
    const n = P.length, a = [0, 1, 2].map(k => P.reduce((s, p) => s + p[k], 0) / n), b = [0, 1, 2].map(k => G.reduce((s, p) => s + p[k], 0) / n);
    let num = 0, den = 0, w = [0, 0, 0];
    P.forEach((p, i) => { const x = p.map((v, k) => v - a[k]), y = G[i].map((v, k) => v - b[k]); num += x[0] * y[0] + x[1] * y[1] + x[2] * y[2]; den += x[0] ** 2 + x[1] ** 2 + x[2] ** 2; const c = cr(x, y); w = w.map((v, k) => v + c[k]); });
    const sc = num / den; w = w.map(v => v / (den * 2 / 3)); P = P.map(p => { const x = p.map((v, k) => v - a[k]), c = cr(w, x); return x.map((v, k) => sc * (v + c[k]) + b[k]); });
  }
  const e = P.map((p, i) => Math.hypot(...p.map((v, k) => v - G[i][k])) * 1000).sort((x, y) => x - y);
  return e[e.length >> 1];
}
async function go(name, data, opts = {}) {
  const q = make(data), t0 = performance.now();
  const r = await bundleAdjust({ cams: q.C, points: q.P, obs: q.obs, f: 1290, cx: CX, cy: CY, camTime: q.times }, { maxIters: 30, ...opts });
  const e = err(q.P, q.pts), extra = (opts.refinePP ? ` cx ${(r.cx - CX).toFixed(1)} cy ${(r.cy - CY).toFixed(1)} px` : '') + (opts.refineRS ? ` rs ${(r.rs * 1000).toFixed(1)} ms` : '');
  console.log(name.padEnd(44), `${((performance.now() - t0) / 1000).toFixed(1)} s, rms ${r.rmsAfter.toFixed(3)} px, point err median ${e.toFixed(3)} mm${extra}`);
  return e;
}
const OFF = [8, -6], TAU = 0.012, PP = { refinePP: true, ppSigma: 0.005 * 2 * CX }, both = { ...PP, refineRS: true }; // the limit of the app: 0.5 % of the width
const ideal = await go('ideal', {});
const res = [
  ['lens center 10 px off', await go('lens center 10 px off', { off: OFF }), false],
  ['  corrected (refinePP)', await go('  corrected (refinePP)', { off: OFF }, PP), true],
  [`rolling shutter ${TAU * 1000} ms`, await go(`rolling shutter ${TAU * 1000} ms (true value)`, { tau: TAU }), false],
  ['  corrected (refineRS)', await go('  corrected (refineRS)', { tau: TAU }, { refineRS: true }), true],
  ['both errors', await go('both errors', { off: OFF, tau: TAU }), false],
  ['  both corrections', await go('  both corrections', { off: OFF, tau: TAU }, both), true],
  ['ideal with both corrections', await go('ideal with both corrections', {}, both), true],
];
// random shake: the reference is the same data without the correction
const sh = await go('shake 0.5 deg + rolling shutter', { tau: TAU, shake: 0.5 }), shc = await go('  corrected (refineRS)', { tau: TAU, shake: 0.5 }, { refineRS: true });
let bad = 0;
console.log('');
for (const [n, e, need] of res) {
  const r = e / ideal, ok = !need || r <= 1.1; if (!ok) bad++;
  console.log(`${need ? (ok ? 'PASS' : 'FAIL') : '    '}  ${n.trim().padEnd(30)} ${(100 * (r - 1)).toFixed(0).padStart(4)}% against ideal`);
}
{ const r = shc / sh, ok = r <= 1.1; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  shake: correction against none   ${(100 * (r - 1)).toFixed(0).padStart(4)}%`); }
if (bad) { console.log(`${bad} corrected cases are not within 10% of the ideal case`); process.exit(1); }
