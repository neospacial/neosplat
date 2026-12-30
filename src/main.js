import { createSession, solveTierOpts, extractSharpFrames } from '../vendor/splatjs/src/index.js';
import { coverage } from './cover.js';
import { focus, gray, blurTracker } from './live.js';
import { makeZip, readZip } from './project.js';
const V = __VERSION__, $ = id => document.getElementById(id), P = new URLSearchParams(location.search);
const num = (k, d) => P.has(k) && +P.get(k) > 0 ? +P.get(k) : d;
const Q = {
  // Preview: measured on the phone (v0.1.5 log, 80 frames): training 58% of the time, frame comparison 15%, solve 17%.
  // Thus fewer frames and steps, the 'walk' pair graph, no second SIFT pass and one final solve trial.
  fast: { px: 640, steps: 3000, more: 3000, tier: 'quick', sh: 0, splats: 150000, frames: 60, sfm: { graph: 'walk', siftRescue: false, finalTrials: 1 }, text: 'Preview: a fast splat on the phone. Use it to check the video.' },
  // PC: accuracy first, time is not important. The Standard solver, up to 300 sharp frames, 1280 px images (300 x 1280 x 720 x 4 bytes = 1.1 GB of training images on the GPU) and 30,000 steps.
  // The PC also solves the lens center and the rolling shutter (v0.5, tools/ba_errors.mjs).
  pc: { px: 1280, steps: 30000, more: 10000, tier: 'standard', sh: 3, splats: 1000000, frames: 300, sfm: { refinePP: true, ppSigma: 0.005, refineRS: true }, text: 'PC: the accurate splat, from all videos. Use a computer with a good GPU. It can take 30 minutes or more.' }
};
let vids = [], q = Q[P.get('q')] ? P.get('q') : matchMedia('(pointer: coarse)').matches ? 'fast' : 'pc', S = null, run = null, wake = null, nextId = 1, cov = null, lastGap = '';
const say = (a, b = '') => { $('st').textContent = a; $('sub').textContent = b; };
const bar = f => { $('bar').style.width = Math.round(100 * Math.min(1, Math.max(0, f || 0))) + '%'; };
const n0 = x => Math.round(x).toLocaleString('en-US'), clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const log = m => { console.log(m); if (!P.has('log')) return; const L = $('log'); L.hidden = false; L.textContent = (L.textContent + '\n' + m).split('\n').slice(-2000).join('\n').trim(); L.scrollTop = 1e9; };
const stamp = () => { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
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
    if (v.rec) { const sv = document.createElement('button'); sv.textContent = '↓'; sv.setAttribute('aria-label', 'Save ' + v.name); sv.onclick = () => { save(v.file, `neosplat-v${V}-${v.stamp}-video${v.id}.${/webm/.test(v.file.type) ? 'webm' : 'mp4'}`); v.saved = true; }; d.append(m, t, sv); }
    const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + v.name);
    x.onclick = () => { URL.revokeObjectURL(v.url); vids = vids.filter(o => o !== v); paint(); };
    if (!v.rec) d.append(m, t); d.append(x); L.append(d);
  }
  $('hint').hidden = !lastGap || !vids.length; $('hint').textContent = lastGap;
  $('saveProj').hidden = !vids.length;
  $('go').disabled = !vids.length || !navigator.gpu;
  for (const b of $('q').children) b.setAttribute('aria-pressed', b.dataset.q === q);
  $('qt').textContent = Q[q].text;
}
function add(file, name, rec) { vids.push({ file, name: name || file.name || 'Video ' + nextId, url: URL.createObjectURL(file), id: nextId++, rec: !!rec, stamp: stamp() }); fail(); paint(); }
$('file').onchange = async e => {
  const list = [...e.target.files]; e.target.value = '';
  for (const f of list) {
    if (!/\.zip$/i.test(f.name) && !/zip/.test(f.type)) { add(f); continue; }
    try { await openProject(f); } catch (x) { fail(`"${f.name}" cannot be opened. ${x.message}`); }
  }
};
/* ---------- project file ---------- */
// One ZIP file with all videos and project.json. The phone saves it, and the PC opens it with "Add files".
const ext = f => (/\.(mp4|mov|m4v|webm|mkv)$/i.exec(f.name || '') || [, /webm/.test(f.type) ? 'webm' : 'mp4'])[1].toLowerCase();
async function openProject(f) {
  const files = await readZip(f), j = files.find(x => x.name === 'project.json');
  let meta = {}; try { meta = j ? JSON.parse(await j.blob.text()) : {}; } catch { /* no project data: use the file names */ }
  const names = {}; for (const v of meta.videos || []) names[v.file] = v.name;
  const vs = files.filter(x => /\.(mp4|mov|m4v|webm|mkv)$/i.test(x.name));
  if (!vs.length) throw new Error('It has no video.');
  for (const x of vs) add(new File([x.blob], x.name.split('/').pop(), { type: /\.webm$/i.test(x.name) ? 'video/webm' : 'video/mp4' }), names[x.name]);
  if (meta.gaps) lastGap = meta.gaps;
  log(`project: ${vs.length} videos from "${f.name}"` + (meta.version ? `, made with v${meta.version}` : '')); paint();
}
$('saveProj').onclick = async () => {
  const b = $('saveProj'); if (b.disabled) return; b.disabled = true;
  try {
    const list = vids.map((v, i) => ({ v, file: `video${i + 1}.${ext(v.file)}` }));
    const meta = { app: 'neosplat', version: V, saved: new Date().toISOString(), gaps: lastGap, videos: list.map(({ v, file }) => ({ file, name: v.name, recorded: v.rec, size: v.file.size })) };
    const zip = await makeZip([{ name: 'project.json', blob: new Blob([JSON.stringify(meta, null, 1)]) }, ...list.map(({ v, file }) => ({ name: file, blob: v.file }))], (d, t) => { b.textContent = `Saving ${Math.round(100 * d / t)}%`; });
    save(zip, `neosplat-v${V}-${stamp()}-project.zip`); for (const v of vids) v.saved = true;
  } catch (e) { fail('The project was not saved. ' + e.message); }
  b.disabled = false; b.textContent = 'Save project';
};
$('q').onclick = e => { if (e.target.dataset.q) { q = e.target.dataset.q; paint(); } };

/* ---------- camera ---------- */
let cs = null, rec = null, tick = 0, arming = false; const cv = $('cam').querySelector('video');
const wait = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('time')), ms))]);
const caps = t => { try { return t.getCapabilities ? t.getCapabilities() : {}; } catch { return {}; } };
const autoFocus = t => { const f = caps(t).focusMode; return Array.isArray(f) && f.includes('continuous'); };
const camErr = m => { closeCam(); fail(m); };
// Lock only the focus. On some phones a manual exposure makes the video very dark, and the white balance lock has no effect.
async function lock(t) {
  const c = caps(t), s = t.getSettings();
  if (!Array.isArray(c.focusMode) || !c.focusMode.includes('manual') || !(s.focusDistance > 0) || !(s.focusDistance < 100)) return false;
  try { await wait(t.applyConstraints({ advanced: [{ focusMode: 'manual', focusDistance: s.focusDistance }] }), 1500); return true; } catch { return false; }
}
const ask = v => navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }, ...v } });
// Use the main rear lens. Some phones give the ultra-wide lens first. It has a fixed focus and more distortion.
async function openRear() {
  let st = await ask({ facingMode: { ideal: 'environment' } });
  if (autoFocus(st.getVideoTracks()[0])) return st;
  const now = st.getVideoTracks()[0].getSettings().deviceId;
  const rear = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId !== now && /back|rear|environment/i.test(d.label));
  for (const d of rear) {
    st.getTracks().forEach(t => t.stop());
    try { const s2 = await ask({ deviceId: { exact: d.deviceId } }); if (autoFocus(s2.getVideoTracks()[0])) return s2; s2.getTracks().forEach(t => t.stop()); } catch { /* try the next lens */ }
    st = null;
  }
  return st || ask({ facingMode: { ideal: 'environment' } });
}
$('openCam').onclick = async () => {
  fail(); if (cs || arming) return;
  arming = true; $('openCam').disabled = true;
  try {
    if (!navigator.mediaDevices) throw new Error('This page must be on an HTTPS address to use the camera.');
    cs = await openRear();
  } catch (e) { return fail(e.name === 'NotAllowedError' ? 'The camera permission is off. Open the site settings in the browser and permit the camera.' : e.name === 'NotReadableError' ? 'The camera is in use. Close the other apps and tabs that use the camera.' : 'The camera did not open. ' + e.message); }
  finally { arming = false; $('openCam').disabled = false; }
  cv.srcObject = cs; $('cam').hidden = false; $('home').hidden = true; $('lock').textContent = 'Ready'; $('time').textContent = '0:00';
  try { await cv.play(); } catch (e) { console.warn(e); }
  cs.getVideoTracks()[0].onended = () => { if (cs) camErr('The camera stopped.'); };
};
const closeCam = () => { clearInterval(tick); $('lock').classList.remove('warn'); if (cs) cs.getTracks().forEach(t => { t.onended = null; t.stop(); }); cs = rec = null; cv.srcObject = null; $('rec').classList.remove('on'); $('cam').hidden = true; $('home').hidden = false; paint(); };
$('camX').onclick = () => { if (rec) { rec.drop = true; rec.stop(); } else closeCam(); };
function recorder(stream) {
  const types = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].filter(m => MediaRecorder.isTypeSupported(m));
  for (const o of [...types.map(m => ({ mimeType: m, videoBitsPerSecond: 24e6 })), { videoBitsPerSecond: 24e6 }, {}]) {
    try { const R = new MediaRecorder(stream, o); R.start(1000); return R; } catch (e) { console.warn(o, e); }
  }
  throw new Error('This browser cannot record video. Record with the camera app, then use Add files.');
}
$('rec').onclick = async () => {
  if (arming || !cs) return;
  if (rec) return rec.stop();
  arming = true; const stream = cs; $('lock').textContent = '';
  try {
    const f = await lock(stream.getVideoTracks()[0]); if (cs !== stream) return;
    const parts = [], R = rec = recorder(stream);
    $('lock').textContent = f ? 'Focus locked' : 'Auto focus';
    R.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    R.onerror = e => { R.drop = true; camErr('Recording stopped. ' + ((e.error && e.error.message) || '')); };
    R.onstop = () => { const keep = !R.drop && parts.length; closeCam(); if (keep) add(new Blob(parts, { type: R.mimeType || 'video/mp4' }), 'Video ' + nextId, true); };
    $('rec').classList.add('on'); const t0 = performance.now(), sharp = blurTracker(), was = $('lock').textContent;
    const cnv = document.createElement('canvas'), g = cnv.getContext('2d', { willReadFrequently: true });
    R.addEventListener('stop', () => log(`recording: ${clock((performance.now() - t0) / 1000)}, blurred ${Math.round(100 * sharp.blurred)}% of the time`));
    tick = setInterval(() => {
      $('time').textContent = clock((performance.now() - t0) / 1000);
      // Blur check on a small copy of the live image, 4 times each second.
      const vw = cv.videoWidth, vh = cv.videoHeight; if (!vw || !vh) return;
      const w = 128, h = Math.max(8, Math.round(128 * vh / vw)); if (cnv.width !== w || cnv.height !== h) { cnv.width = w; cnv.height = h; }
      try { g.drawImage(cv, 0, 0, w, h); const b = sharp.push(focus(gray(g.getImageData(0, 0, w, h).data, w * h), w, h)); $('lock').textContent = b ? 'Slower' : was; $('lock').classList.toggle('warn', b); } catch { /* no frame yet */ }
    }, 250);
  } catch (e) { rec = null; camErr(e.message || String(e)); }
  finally { arming = false; }
};

/* ---------- make the splat ---------- */
const STOP = new Error('stopped');
$('go').onclick = async () => {
  fail(); const me = run = { ac: new AbortController(), t0: performance.now() }, step = me.step = n => { const t = performance.now(); if (me.sn) log(`step: ${me.sn}, ${((t - me.st) / 1000).toFixed(1)} s`); me.sn = n; me.st = t; }, o = Q[q], ok = () => { if (run !== me) throw STOP; };
  $('home').hidden = true; $('work').hidden = false; $('acts').hidden = true; $('barw').hidden = false; $('info').hidden = true; $('view').style.visibility = 'hidden'; $('pause').hidden = false; $('more').hidden = true; bar(0);
  hold();
  try {
    const sets = [], each = Math.max(24, Math.floor(num('frames', o.frames) / vids.length)), list = [...vids];
    for (let i = 0; i < list.length; i++) {
      const v = list[i], head = list.length > 1 ? `1 of 4. Read video ${i + 1} of ${list.length}` : '1 of 4. Read the video';
      say(head); bar(0); step(head);
      if (!v.frames || v.cap !== each) {
        let r; try { r = await extractSharpFrames(v.file, { maxFrames: each, onProgress: e => { if (run === me) { bar((e.stage === 'scan' ? 0 : .6) + (e.stage === 'scan' ? .6 : .4) * e.done / e.total); $('sub').textContent = e.stage === 'scan' ? 'Find the sharp frames' : 'Save the sharp frames'; } } }); } catch (e) { ok(); console.warn(e); throw new Error(`"${v.name}" cannot be read. Use an MP4 or WebM video.`); }
        ok(); v.frames = r.frames; v.cap = each; v.size = [r.videoW, r.videoH];
      }
      ok(); v.note = `${v.frames.length} sharp frames`; sets.push(v);
    }
    const a = sets[0], bad = sets.find(v => v.size[0] !== a.size[0] || v.size[1] !== a.size[1]);
    if (bad) throw new Error(`"${bad.name}" is ${bad.size.join(' × ')}, but "${a.name}" is ${a.size.join(' × ')}. Use videos with the same size, direction and lens.`);
    const files = sets.flatMap(v => v.frames.map(f => ({ source: f.source, name: `v${v.id}_${f.name}` }))), frameTime = {};
    for (const v of sets) for (const f of v.frames) frameTime[`v${v.id}_${f.name}`] = { t: f.t, seq: v.id };
    if (files.length < 8) throw new Error('The video is too short. Record 20 seconds or more.');
    const steps = num('steps', o.steps), vw = Math.min(1280, Math.ceil(Math.max(innerWidth, innerHeight) * Math.min(devicePixelRatio, 1.5)));
    if (S) { S.dispose(); S = null; }
    const s = S = createSession({
      maxIters: steps, initTarget: Math.min(60000, num('splats', o.splats) / 2), evalHoldEvery: 1000, nearCull: P.has('near') ? +P.get('near') : 0.25, maxViewW: vw, maxViewH: vw, lowMem: true, gpuChunkMs: 150,
      sfm: { ...solveTierOpts(o.tier), ...(o.sfm || {}), frameTime, workers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)), uiYield: true, pairMinInliers: 100, pairMinInliersAdj: 15 },
      frames: { featMaxDim: 960, trainMaxDim: num('px', o.px) }, trainer: { shDeg: o.sh, maxSplats: num('splats', o.splats), capMult: 8 }
    });
    if (P.has('log')) s.on('log', log);
    const T = { decode: ['2 of 4. Prepare the frames', 'Frame'], features: ['2 of 4. Find details', 'Frame'], matching: ['3 of 4. Compare the frames', 'Pair'], register: ['3 of 4. Find the camera positions', 'Camera'], focal: ['3 of 4. Find the lens data', 'Try'], ba: ['3 of 4. Correct the camera positions', 'Step'], pass: ['3 of 4. Correct the camera positions', 'Pass'] };
    s.on('stage', e => { if (run !== me || !T[e.stage]) return; const t = T[e.stage], k = /^(register|focal|ba|pass)$/.test(e.stage) ? '3 of 4. Solve the cameras' : t[0]; if (k !== me.sn) step(k); say(t[0], e.total > 1 ? `${t[1]} ${n0(e.done)} of ${n0(e.total)}` : ''); bar(e.total ? e.done / e.total : 0); });
    say('2 of 4. Prepare the frames'); bar(0); step('2 of 4. Prepare the frames');
    await s.load(files); ok();
    let rc; try { rc = await s.solve({ signal: me.ac.signal }); } catch (e) { ok(); throw new Error('The app could not find the camera positions. Move slowly, go sideways, and keep details in view. (' + e.message + ')'); }
    ok(); me.t1 = performance.now();
    const used = new Set(rc.cams.map(c => s.frames[c.imgIdx].name.split('_')[0])), lost = sets.filter(v => !used.has('v' + v.id));
    me.note = `${rc.cams.length} of ${files.length} frames used` + (lost.length ? `. Not connected: ${lost.map(v => v.name).join(', ')}` : '');
    if (rc.cams.length < 5 || rc.points.length < 50) throw new Error('Only ' + rc.cams.length + ' frames connect. Move more slowly and keep the same object in view.');
    say('4 of 4. Start the training'); bar(0); step('4 of 4. Start the training');
    let li = 0, lt = performance.now();
    s.on('metrics', m => {
      if (run !== me) return; const t = performance.now(), v = (m.iter - li) / Math.max(1, t - lt) * 1000;
      // The library value is wrong after a pause, so measure the speed here.
      if (me.fresh) { me.ips = 0; me.fresh = false; } else if (m.iter > li) me.ips = me.ips ? me.ips * .6 + v * .4 : v;
      li = m.iter; lt = t; m.itersPerSec = me.ips < 10 ? +(me.ips || 0).toFixed(1) : Math.round(me.ips || 0); me.m = m; status();
    });
    s.on('event', e => { if (run === me && e.kind === 'train-complete') { status(true); release(); } if (run === me && /lost/.test(e.kind || '')) end(new Error('The GPU stopped. Use Preview, and close other apps.')); });
    await s.seed(); ok();
    cov = coverage(s.trainer.camMeta, s.recon.points.map(p => p.X));
    log(`coverage: sides ${cov.sides.join(' ')} (front first, to the right), top ${cov.top}, height ${cov.elev[0]} to ${cov.elev[1]} deg, center from the ${cov.center.from === 'views' ? 'camera views' : 'point median'}, gaps: ${cov.gaps.join(', ') || 'none'}`);
    guide(cov);
    view(s); $('view').style.visibility = ''; $('acts').hidden = false; $('info').hidden = false; $('info').textContent = me.note;
    me.t2 = performance.now(); step('4 of 4. Train'); s.start(); status();
  } catch (e) { if (e !== STOP && run === me) end(e); }
};
function status(done) {
  const m = run.m || { iter: 0 }, max = S.opts.maxIters, left = m.itersPerSec ? (max - m.iter) / m.itersPerSec : 0; run.done = done;
  const score = m.psnrHold ? `, score ${m.psnrHold.toFixed(1)} dB` : '';
  if (done) {
    const t = performance.now(), r = run, sec = (t - r.t2) / 1000;
    say('Splat complete', `${n0(S.trainer.iter)} steps, ${n0(S.trainer.n)} splats${score}, ${clock((t - r.t0) / 1000)}`);
    if (r.t2 && !r.timed) { r.timed = true; r.step('end'); log(`time: total ${clock((t - r.t0) / 1000)}, frames and solve ${clock((r.t1 - r.t0) / 1000)}, training ${clock(sec)}, ${(S.trainer.iter / sec).toFixed(1)} steps each second (pauses included)`); }
  }
  else say(S.training ? '4 of 4. Train' : 'Training paused', `Step ${n0(m.iter)} of ${n0(max)}` + (S.training && left ? `, ${m.itersPerSec} each second, ${clock(left)} left` : '') + score);
  bar(m.iter / max); $('barw').hidden = !!done; $('pause').hidden = !!done; $('more').hidden = !done; $('pause').textContent = S.training ? 'Pause' : 'Continue';
}
function end(e) { leave(); fail(e.message || String(e)); console.error(e); }
function leave() { cov = null; $('ring').hidden = $('dots').hidden = $('gap').hidden = true; if (run) run.ac.abort(); run = null; release(); if (S) { try { S.dispose(); } catch { /* already stopped */ } S = null; } $('work').hidden = true; $('home').hidden = false; paint(); }
$('back').onclick = () => { if (S && S.trainer && !(run && run.saved) && !confirm('Go back? The splat is not saved.')) return; leave(); };
$('pause').onclick = () => { if (S.training) { S.pause(); release(); } else { run.fresh = true; S.start(); hold(); } status(); };
$('more').onclick = () => { run.saved = false; run.fresh = true; S.continueFor(num('steps', Q[q].more)); hold(); status(); };
$('saveLog').hidden = !P.has('log');
$('saveLog').onclick = () => save(new Blob([`neosplat v${V}\n${navigator.userAgent}\n${$('log').textContent}\n`], { type: 'text/plain' }), `neosplat-v${V}-${stamp()}-log.txt`);
$('ply').onclick = async () => {
  const b = $('ply'), was = S.training; b.disabled = true; b.textContent = 'Saving';
  try {
    S.pause(); await S.cullNearCameras(); save(await S.exportPlyBlob(), `neosplat-v${V}-${stamp()}.ply`); run.saved = true;
  } catch (e) { $('sub').textContent = 'The file was not saved. ' + e.message; }
  if (was) { run.fresh = true; S.start(); } b.disabled = false; b.textContent = 'Save PLY';
};
// A hidden page runs slowly (the browser throttles it) and loses the screen wake lock. Log it, and take the lock again.
document.addEventListener('visibilitychange', () => { if (!run) return; log(`page ${document.hidden ? 'hidden' : 'visible'} at ${clock((performance.now() - run.t0) / 1000)}`); if (!document.hidden && (!S || S.training || !run.t2)) hold(); });
async function hold() { try { if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* not available */ } }
function release() { if (wake) wake.release().catch(() => {}); wake = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S && S.training) hold(); });

/* ---------- capture guide ---------- */
// The ring shows the 8 sides around the object, seen from above. Yellow: the side has frames. The dot in the center: frames from above.
// The mark at the bottom is the start of the video (the front).
function guide(c) {
  $('ring').hidden = $('dots').hidden = false; ring(c);
  const sides = c.gaps.filter(x => x !== 'top'), top = c.gaps.includes('top');
  let t = sides.length >= 5 ? 'Most sides have no frames. Go all around the object.' + (top ? ' Also film from above.' : '')
    : sides.length ? `No frames from the ${sides.join(', ')}${top ? ' and top' : ''}.` : top ? 'No frames from the top.' : 'All sides have frames.';
  if (!c.heights && !top) t += ' Record also from higher or lower.';
  if (c.gaps.length || !c.heights) t += ' Then tap Back, add the video and make the splat again.';
  $('gap').textContent = t; $('gap').hidden = false;
  lastGap = c.gaps.length || !c.heights ? 'Last preview: ' + t.split(' Then')[0] : '';
}
function ring(c) {
  const R = $('ring'), k = Math.min(devicePixelRatio, 2), n = 88; R.width = R.height = n * k;
  const g = R.getContext('2d'), m = n * k / 2, ro = m - 4 * k, ri = m * .5, max = Math.max(1, ...c.sides);
  g.clearRect(0, 0, n * k, n * k);
  for (let i = 0; i < 8; i++) {
    // side i is at i x 45 degrees to the right of the front. Front at the bottom (toward the user), right side at the right.
    // canvas angle (y down): front at the bottom (90 degrees), right side at 0 degrees
    const a = Math.PI / 2 - i * Math.PI / 4, a0 = a - Math.PI / 8 + .04, a1 = a + Math.PI / 8 - .04;
    g.beginPath(); g.arc(m, m, ro, a0, a1); g.arc(m, m, ri, a1, a0, true); g.closePath();
    g.fillStyle = c.sides[i] ? `rgba(255,214,10,${.45 + .55 * c.sides[i] / max})` : '#3a3a3c'; g.fill();
  }
  g.beginPath(); g.arc(m, m, ri - 6 * k, 0, 7); g.fillStyle = c.top ? '#ffd60a' : '#3a3a3c'; g.fill();
  g.beginPath(); g.moveTo(m, n * k); g.lineTo(m - 4 * k, n * k - 5 * k); g.lineTo(m + 4 * k, n * k - 5 * k); g.fillStyle = '#fff'; g.fill();
}
// The browser clears a 2D canvas when the GPU process restarts. Draw it again.
$('ring').addEventListener('contextrestored', () => { if (cov) ring(cov); });
$('dots').addEventListener('contextrestored', () => draw());

/* ---------- 3D view ---------- */
let C = null;
const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
const ap = (R, v) => [0, 1, 2].map(i => R[i * 3] * v[0] + R[i * 3 + 1] * v[1] + R[i * 3 + 2] * v[2]);
function turn(u, a) { const c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = u; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; }
function view(s) {
  const c = s.trainer.camMeta[0], med = k => { const a = s.recon.points.map(p => p.X[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
  let up = [0, 0, 0]; for (const m of s.trainer.camMeta) up = up.map((v, i) => v - m.R[3 + i]); const n = Math.hypot(...up) || 1;
  // rotate around the object center of the capture guide (see src/cover.js), else around the point median
  C = { R: [...c.R], t: [...c.t], at: cov ? [...cov.center] : [med(0), med(1), med(2)], up: up.map(v => v / n), f: c.f / Math.min(c.w, c.h) };
  s.view.attach($('view')); size();
}
function size() {
  if (!C || !S || !S.trainer) return; const k = Math.min(devicePixelRatio, 1.5, S.opts.maxViewW / Math.max(innerWidth, innerHeight)), w = $('view');
  w.width = Math.max(2, Math.floor(innerWidth * k)); w.height = Math.max(2, Math.floor(innerHeight * k)); draw();
}
function draw() { if (C && S && S.trainer) { const w = $('view').width, h = $('view').height; S.view.setCamera({ R: C.R, t: C.t, f: C.f * Math.min(w, h), cx: w / 2, cy: h * .45, w, h }); dots(w, h); } }
// The camera positions of the frames, as small yellow dots on the 3D view.
function dots(w, h) {
  const c = $('dots'); if (!cov) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'), f = C.f * Math.min(w, h), r = Math.max(2, Math.min(w, h) / 160); g.clearRect(0, 0, w, h); g.fillStyle = '#ffd60a';
  for (const p of cov.pos) { const x = ap(C.R, p).map((v, i) => v + C.t[i]); if (x[2] < .01) continue; g.beginPath(); g.arc(f * x[0] / x[2] + w / 2, f * x[1] / x[2] + h * .45, r, 0, 7); g.fill(); }
}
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
