// Test of src/live.js: the focus score and the blur tracker, with synthetic images.
import { focus, blurTracker } from '../src/live.js';
let bad = 0; const check = (name, ok, got) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}: ${JSON.stringify(got)}`); if (!ok) bad++; };
const W = 96, H = 64;
// a random texture, then a box blur of radius r (r = 0: sharp)
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const tex = Float32Array.from({ length: W * H }, () => 255 * rnd());
function blur(src, r) {
  if (!r) return src; const o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(H - 1, Math.max(0, y + dy)); s += src[yy * W + xx]; c++; } o[y * W + x] = s / c; }
  return o;
}
const sc = [0, 1, 2, 3].map(r => focus(blur(tex, r), W, H));
check('score falls with blur', sc[0] > sc[1] && sc[1] > sc[2] && sc[2] > sc[3], sc.map(v => +v.toFixed(1)));
// 1. All sharp: no warning.
let t = blurTracker(), on = 0; for (let i = 0; i < 60; i++) on += t.push(sc[0] * (0.9 + 0.2 * rnd()));
check('sharp video: no warning', on === 0, { on });
// 2. Sharp, then 8 blurred samples (radius 2), then sharp: the warning starts and stops.
t = blurTracker(); const st = [];
for (let i = 0; i < 20; i++) st.push(t.push(sc[0] * (0.9 + 0.2 * rnd())));
for (let i = 0; i < 8; i++) st.push(t.push(sc[2]));
for (let i = 0; i < 10; i++) st.push(t.push(sc[0]));
check('blur warning starts', st.slice(20, 28).filter(Boolean).length >= 6, st.map(Number).join(''));
check('blur warning stops', st.slice(-5).every(v => !v), st.slice(-5).map(Number).join(''));
// 3. One blurred sample alone does not start the warning.
t = blurTracker(); on = 0; for (let i = 0; i < 30; i++) on += t.push(i === 20 ? sc[3] : sc[0]);
check('one blurred sample: no warning', on === 0, { on });
// 4. The scene changes slowly to fewer details (score halves over 40 samples): no warning.
t = blurTracker(); on = 0; for (let i = 0; i < 60; i++) on += t.push(sc[0] * Math.max(0.5, 1 - i / 80));
check('slow scene change: no warning', on === 0, { on });
if (bad) { console.log(`${bad} failed`); process.exit(1); } else console.log('all passed');
