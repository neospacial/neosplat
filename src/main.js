import { createSession, solveTierOpts, extractSharpFrames } from '../vendor/splatjs/src/index.js';
const V = __VERSION__, $ = id => document.getElementById(id), P = new URLSearchParams(location.search);
const num = (k, d) => P.has(k) && +P.get(k) > 0 ? +P.get(k) : d;
const Q = {
  fast: { px: 640, steps: 8000, more: 5000, tier: 'quick', sh: 0, splats: 150000, frames: 100, text: 'Fast uses 640 px images and 8,000 steps.' },
  fine: { px: 960, steps: 15000, more: 10000, tier: 'standard', sh: 1, splats: 300000, frames: 140, text: 'Accurate uses 960 px images and 15,000 steps. It takes more time.' }
};
let vids = [], q = 'fast', S = null, run = null, wake = null, nextId = 1;
const say = (a, b = '') => { $('st').textContent = a; $('sub').textContent = b; };
const bar = f => { $('bar').style.width = Math.round(100 * Math.min(1, Math.max(0, f || 0))) + '%'; };
const n0 = x => Math.round(x).toLocaleString('en-US'), clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const fail = m => { $('err').hidden = !m; $('err').textContent = m || ''; };

/* ---------- home ---------- */
function paint() {
  const L = $('list'); L.textContent = '';
  if (!vids.length) {
    const d = document.createElement('div'); d.className = 'empty';
    const b = document.createElement('b'); b.textContent = 'Record a video or add a file.';
    const p = document.createElement('p'); p.textContent = 'Move slowly around the object for 20 to 60 seconds. Go near it for detail. You can add more videos of the same object.';
    d.append(b, p); L.append(d);
  }
  for (const v of vids) {
    const d = document.createElement('div'); d.className = 'vid';
    const m = document.createElement('video'); m.muted = true; m.playsInline = true; m.preload = 'metadata'; m.src = v.url + '#t=0.1';
    const t = document.createElement('div'), b = document.createElement('b'), s = document.createElement('small'); b.textContent = v.name; s.textContent = v.note || (v.file.size / 1e6).toFixed(1) + ' MB'; t.append(b, s);
    const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + v.name);
    x.onclick = () => { URL.revokeObjectURL(v.url); vids = vids.filter(o => o !== v); paint(); };
    d.append(m, t, x); L.append(d);
  }
  $('go').disabled = !vids.length || !navigator.gpu;
  for (const b of $('q').children) b.setAttribute('aria-pressed', b.dataset.q === q);
  $('qt').textContent = Q[q].text;
}
function add(file, name) { vids.push({ file, name: name || file.name || 'Video ' + nextId, url: URL.createObjectURL(file), id: nextId++ }); fail(); paint(); }
$('file').onchange = e => { for (const f of e.target.files) add(f); e.target.value = ''; };
$('q').onclick = e => { if (e.target.dataset.q) { q = e.target.dataset.q; paint(); } };

/* ---------- camera ---------- */
let cs = null, rec = null, tick = 0; const cv = $('cam').querySelector('video');
async function lock(t) {
  const c = t.getCapabilities ? t.getCapabilities() : {}, s = t.getSettings(); let n = 0;
  for (const [mode, val] of [['exposureMode', 'exposureTime'], ['whiteBalanceMode', 'colorTemperature'], ['focusMode', 'focusDistance']]) {
    if (!Array.isArray(c[mode]) || !c[mode].includes('manual')) continue;
    const o = { [mode]: 'manual' }; if (c[val] && s[val]) o[val] = s[val]; if (mode === 'exposureMode' && c.iso && s.iso) o.iso = s.iso;
    if (mode === 'focusMode' && !s.focusDistance) continue;
    try { await t.applyConstraints({ advanced: [o] }); if (mode !== 'focusMode') n++; } catch { /* the camera keeps automatic control */ }
  }
  return n;
}
$('openCam').onclick = async () => {
  fail();
  try {
    if (!navigator.mediaDevices) throw new Error('This page must be on an HTTPS address to use the camera.');
    cs = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
  } catch (e) { return fail(e.name === 'NotAllowedError' ? 'The camera permission is off. Open the site settings in the browser and permit the camera.' : 'The camera did not open. ' + e.message); }
  cv.srcObject = cs; $('cam').hidden = false; $('home').hidden = true; $('lock').textContent = 'Ready'; $('time').textContent = '0:00';
};
const closeCam = () => { clearInterval(tick); if (cs) cs.getTracks().forEach(t => t.stop()); cs = rec = null; cv.srcObject = null; $('rec').classList.remove('on'); $('cam').hidden = true; $('home').hidden = false; paint(); };
$('camX').onclick = () => { if (rec) { rec.drop = true; rec.stop(); } else closeCam(); };
let arming = false;
$('rec').onclick = async () => {
  if (arming) return;
  if (rec) return rec.stop();
  arming = true; const stream = cs; $('lock').textContent = 'Locking exposure';
  const n = await lock(stream.getVideoTracks()[0]); arming = false; if (cs !== stream) return;
  $('lock').textContent = n >= 2 ? 'Exposure locked' : 'Automatic exposure';
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
  const parts = [], R = rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 24e6 });
  R.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  R.onerror = e => { fail('Recording stopped. ' + ((e.error && e.error.message) || '')); R.drop = true; closeCam(); };
  R.onstop = () => { const keep = !R.drop && parts.length; closeCam(); if (keep) add(new Blob(parts, { type: R.mimeType || 'video/mp4' }), 'Video ' + nextId); };
  R.start(1000); $('rec').classList.add('on'); const t0 = performance.now();
  tick = setInterval(() => { $('time').textContent = clock((performance.now() - t0) / 1000); }, 250);
};

/* ---------- make the splat ---------- */
const STOP = new Error('stopped');
$('go').onclick = async () => {
  fail(); const me = run = { ac: new AbortController() }, o = Q[q], ok = () => { if (run !== me) throw STOP; };
  $('home').hidden = true; $('work').hidden = false; $('acts').hidden = true; $('barw').hidden = false; $('info').hidden = true; $('view').style.visibility = 'hidden'; $('pause').hidden = false; $('more').hidden = true; bar(0);
  hold();
  try {
    const sets = [], each = Math.max(24, Math.floor(num('frames', o.frames) / vids.length)), list = [...vids];
    for (let i = 0; i < list.length; i++) {
      const v = list[i], head = list.length > 1 ? `1 of 4. Read video ${i + 1} of ${list.length}` : '1 of 4. Read the video';
      say(head); bar(0);
      if (!v.frames || v.cap !== each) {
        let r; try { r = await extractSharpFrames(v.file, { maxFrames: each, onProgress: e => { if (run === me) { bar((e.stage === 'scan' ? 0 : .6) + (e.stage === 'scan' ? .6 : .4) * e.done / e.total); $('sub').textContent = e.stage === 'scan' ? 'Find the sharp frames' : 'Save the sharp frames'; } } }); } catch (e) { ok(); console.warn(e); throw new Error(`"${v.name}" cannot be read. Use an MP4 or WebM video.`); }
        ok(); v.frames = r.frames; v.cap = each; v.size = [r.videoW, r.videoH];
      }
      ok(); v.note = `${v.frames.length} sharp frames`; sets.push(v);
    }
    const a = sets[0], bad = sets.find(v => v.size[0] !== a.size[0] || v.size[1] !== a.size[1]);
    if (bad) throw new Error(`"${bad.name}" is ${bad.size.join(' × ')}, but "${a.name}" is ${a.size.join(' × ')}. Use videos with the same size, direction and lens.`);
    const files = sets.flatMap(v => v.frames.map(f => ({ source: f.source, name: `v${v.id}_${f.name}` })));
    if (files.length < 8) throw new Error('The video is too short. Record 20 seconds or more.');
    const steps = num('steps', o.steps), vw = Math.min(1280, Math.ceil(Math.max(innerWidth, innerHeight) * Math.min(devicePixelRatio, 1.5)));
    if (S) { S.dispose(); S = null; }
    const s = S = createSession({
      maxIters: steps, initTarget: Math.min(60000, num('splats', o.splats) / 2), evalHoldEvery: 1000, maxViewW: vw, maxViewH: vw, lowMem: true, gpuChunkMs: 150,
      sfm: { ...solveTierOpts(o.tier), workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), uiYield: true, pairMinInliers: 100, pairMinInliersAdj: 15 },
      frames: { featMaxDim: 960, trainMaxDim: num('px', o.px) }, trainer: { shDeg: o.sh, maxSplats: num('splats', o.splats), capMult: 8 }
    });
    if (P.has('log')) s.on('log', m => console.log(m));
    const T = { decode: ['2 of 4. Prepare the frames', 'Frame'], features: ['2 of 4. Find details', 'Frame'], matching: ['3 of 4. Compare the frames', 'Pair'], register: ['3 of 4. Find the camera positions', 'Camera'], focal: ['3 of 4. Find the lens data', 'Try'], ba: ['3 of 4. Correct the camera positions', 'Step'], pass: ['3 of 4. Correct the camera positions', 'Pass'] };
    s.on('stage', e => { if (run !== me || !T[e.stage]) return; const t = T[e.stage]; say(t[0], e.total > 1 ? `${t[1]} ${n0(e.done)} of ${n0(e.total)}` : ''); bar(e.total ? e.done / e.total : 0); });
    say('2 of 4. Prepare the frames'); bar(0);
    await s.load(files); ok();
    let rc; try { rc = await s.solve({ signal: me.ac.signal }); } catch (e) { ok(); throw new Error('The app could not find the camera positions. Move slowly, go sideways, and keep details in view. (' + e.message + ')'); }
    ok();
    const used = new Set(rc.cams.map(c => s.frames[c.imgIdx].name.split('_')[0])), lost = sets.filter(v => !used.has('v' + v.id));
    me.note = `${rc.cams.length} of ${files.length} frames used` + (lost.length ? `. Not connected: ${lost.map(v => v.name).join(', ')}` : '');
    if (rc.cams.length < 5 || rc.points.length < 50) throw new Error('Only ' + rc.cams.length + ' frames connect. Move more slowly and keep the same object in view.');
    say('4 of 4. Start the training'); bar(0);
    let li = 0, lt = performance.now();
    s.on('metrics', m => {
      if (run !== me) return; const t = performance.now(), v = (m.iter - li) / Math.max(1, t - lt) * 1000;
      // The library value is wrong after a pause, so measure the speed here.
      if (me.fresh) { me.ips = 0; me.fresh = false; } else if (m.iter > li) me.ips = me.ips ? me.ips * .6 + v * .4 : v;
      li = m.iter; lt = t; m.itersPerSec = me.ips < 10 ? +(me.ips || 0).toFixed(1) : Math.round(me.ips || 0); me.m = m; status();
    });
    s.on('event', e => { if (run === me && e.kind === 'train-complete') { status(true); release(); } if (run === me && /lost/.test(e.kind || '')) end(new Error('The GPU stopped. Use Fast, and close other apps.')); });
    await s.seed(); ok();
    view(s); $('view').style.visibility = ''; $('acts').hidden = false; $('info').hidden = false; $('info').textContent = me.note;
    s.start(); status();
  } catch (e) { if (e !== STOP && run === me) end(e); }
};
function status(done) {
  const m = run.m || { iter: 0 }, max = S.opts.maxIters, left = m.itersPerSec ? (max - m.iter) / m.itersPerSec : 0; run.done = done;
  const score = m.psnrHold ? `, score ${m.psnrHold.toFixed(1)} dB` : '';
  if (done) say('Splat complete', `${n0(S.trainer.iter)} steps, ${n0(S.trainer.n)} splats${score}`);
  else say(S.training ? '4 of 4. Train' : 'Training paused', `Step ${n0(m.iter)} of ${n0(max)}` + (S.training && left ? `, ${m.itersPerSec} each second, ${clock(left)} left` : '') + score);
  bar(m.iter / max); $('barw').hidden = !!done; $('pause').hidden = !!done; $('more').hidden = !done; $('pause').textContent = S.training ? 'Pause' : 'Continue';
}
function end(e) { leave(); fail(e.message || String(e)); console.error(e); }
function leave() { if (run) run.ac.abort(); run = null; release(); if (S) { try { S.dispose(); } catch { /* already stopped */ } S = null; } $('work').hidden = true; $('home').hidden = false; paint(); }
$('back').onclick = () => { if (S && S.trainer && !(run && run.saved) && !confirm('Go back? The splat is not saved.')) return; leave(); };
$('pause').onclick = () => { if (S.training) { S.pause(); release(); } else { run.fresh = true; S.start(); hold(); } status(); };
$('more').onclick = () => { run.saved = false; run.fresh = true; S.continueFor(num('steps', Q[q].more)); hold(); status(); };
$('ply').onclick = async () => {
  const b = $('ply'), was = S.training; b.disabled = true; b.textContent = 'Saving';
  try {
    S.pause(); const f = await S.exportPlyBlob(), d = new Date(), p = x => String(x).padStart(2, '0'), a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = `neosplat-v${V}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.ply`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); run.saved = true;
  } catch (e) { $('sub').textContent = 'The file was not saved. ' + e.message; }
  if (was) { run.fresh = true; S.start(); } b.disabled = false; b.textContent = 'Save PLY';
};
async function hold() { try { if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* not available */ } }
function release() { if (wake) wake.release().catch(() => {}); wake = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S && S.training) hold(); });

/* ---------- 3D view ---------- */
let C = null;
const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
const ap = (R, v) => [0, 1, 2].map(i => R[i * 3] * v[0] + R[i * 3 + 1] * v[1] + R[i * 3 + 2] * v[2]);
function turn(u, a) { const c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = u; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; }
function view(s) {
  const c = s.trainer.camMeta[0], med = k => { const a = s.recon.points.map(p => p.X[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
  let up = [0, 0, 0]; for (const m of s.trainer.camMeta) up = up.map((v, i) => v - m.R[3 + i]); const n = Math.hypot(...up) || 1;
  C = { R: [...c.R], t: [...c.t], at: [med(0), med(1), med(2)], up: up.map(v => v / n), f: c.f / Math.min(c.w, c.h) };
  s.view.attach($('view')); size();
}
function size() {
  if (!C || !S || !S.trainer) return; const k = Math.min(devicePixelRatio, 1.5, S.opts.maxViewW / Math.max(innerWidth, innerHeight)), w = $('view');
  w.width = Math.max(2, Math.floor(innerWidth * k)); w.height = Math.max(2, Math.floor(innerHeight * k)); draw();
}
function draw() { if (C && S && S.trainer) { const w = $('view').width, h = $('view').height; S.view.setCamera({ R: C.R, t: C.t, f: C.f * Math.min(w, h), cx: w / 2, cy: h * .45, w, h }); } }
addEventListener('resize', size);
const pt = new Map(), vw = $('view');
// Rotate the camera around the target: x_cam = R (x - at) + p, where p is the target in camera space.
function orbit(dx, dy) { const p = ap(C.R, C.at).map((v, i) => v + C.t[i]); C.R = mul(turn([1, 0, 0], dy * .006), mul(C.R, turn(C.up, dx * .006))); const q = ap(C.R, C.at); C.t = p.map((v, i) => v - q[i]); }
function depth() { return Math.max(.01, ap(C.R, C.at)[2] + C.t[2]); }
function zoom(k) { const d = depth(); C.t[2] += d * (1 / Math.min(4, Math.max(.25, k)) - 1); }
function pan(dx, dy) { const s = depth() / (C.f * Math.min(innerWidth, innerHeight)), d = [dx * s, dy * s, 0]; C.t = C.t.map((v, i) => v + d[i]); const b = [0, 1, 2].map(i => C.R[i] * d[0] + C.R[3 + i] * d[1]); C.at = C.at.map((v, i) => v - b[i]); }
vw.addEventListener('pointerdown', e => { vw.setPointerCapture(e.pointerId); pt.set(e.pointerId, [e.clientX, e.clientY]); });
vw.addEventListener('pointermove', e => {
  const o = pt.get(e.pointerId); if (!o || !C) return; const nw = [e.clientX, e.clientY], dx = nw[0] - o[0], dy = nw[1] - o[1];
  if (pt.size === 1) (e.shiftKey || e.buttons & 2) ? pan(dx, dy) : orbit(dx, dy);
  else if (pt.size === 2) { const z = [...pt].find(([k]) => k !== e.pointerId)[1], a = Math.hypot(o[0] - z[0], o[1] - z[1]), b = Math.hypot(nw[0] - z[0], nw[1] - z[1]); if (a > 10 && b > 10) zoom(b / a); pan(dx / 2, dy / 2); }
  pt.set(e.pointerId, nw); draw();
});
for (const k of ['pointerup', 'pointercancel']) vw.addEventListener(k, e => pt.delete(e.pointerId));
vw.addEventListener('wheel', e => { e.preventDefault(); if (C) { zoom(Math.exp(-e.deltaY * .001)); draw(); } }, { passive: false });
vw.addEventListener('contextmenu', e => e.preventDefault());

if (!navigator.gpu) { $('warn').hidden = false; $('warn').textContent = window.isSecureContext ? 'This browser has no WebGPU, so it cannot train a splat. Use the current version of Chrome.' : 'This page is not secure. Open it from an HTTPS address.'; }
if (P.has('log')) window.__ns = { get S() { return S; }, get C() { return C; } };
paint();
