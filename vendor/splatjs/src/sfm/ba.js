// ba.js — sparse bundle adjustment: Levenberg-Marquardt with Schur
// complement, robust (Huber) loss, shared focal + radial distortion (k1, k2).
//
// This is the piece that separates a drifting chain reconstruction from a
// COLMAP-grade one: the alternating pose-refine/retriangulate pass is
// coordinate descent and cannot remove smooth global trajectory bends; a
// joint solve over all cameras, points and intrinsics can.
//
// Projection model (pixels, principal point fixed at cx/cy):
//   p_c = R p + t;  x' = X/Z, y' = Y/Z;  r2 = x'^2 + y'^2
//   D = 1 + k1 r2 + k2 r2^2
//   u = f x' D + cx,  v = f y' D + cy
//
// State: per-camera se(3) increments (camera 0 fixed as gauge anchor),
// 3D points, and globals [log f, k1, k2].

import { rodrigues, m3mul } from './geometry.js';

/** Dense Cholesky solve (SPD, factors in place); returns x or null. */
function cholSolve(L, g, n) {
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = L[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (s <= 0) return null;
        L[i * n + i] = Math.sqrt(s);
      } else {
        L[i * n + j] = s / L[j * n + j];
      }
    }
  }
  const x = Float64Array.from(g);
  for (let i = 0; i < n; i++) {
    let s = x[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k];
    x[i] = s / L[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

/**
 * problem: {
 *   cams:   [{R: 9-array, t: 3-array}],   // modified in place; cams[0] fixed
 *   points: [[x,y,z], ...],               // modified in place
 *   obs:    [{ci, pi, u, v}],             // pixel measurements
 *   f, cx, cy                             // shared intrinsics; f refined
 * }
 * opts: { maxIters, huberPx, refineDistortion, refineF, refineAspect, log }
 * returns { fScale, f, k1, k2, aspect, rmsBefore, rmsAfter, iters }
 *
 * neosplat change (v0.5): two optional global corrections.
 *  opts.refinePP: solve the lens center (cx, cy) with a weak limit near the
 *    image center (opts.ppCenter, default the given cx, cy; opts.ppSigma px,
 *    default 2% of the image width). Returns cx, cy.
 *  opts.refineRS: solve one rolling-shutter readout time (s, seconds from the
 *    image center row to the bottom row = rs * (v - cy0) / cy0) from the camera
 *    motion. Needs problem.camTime (seconds) and optional problem.camSeq (video
 *    id). The motion of a camera (rotation rate and velocity) comes from its
 *    neighbor frames in the same video, at the current poses. The point in the
 *    camera at row time s: p_c(s) = p_c + s (w x p_c - R vel). Returns rs.
 */
// async since 2026-08-26: opts.yieldFn (phones) lets the UI breathe between
// LM iterations — one synchronous BA over a 50-camera set is a multi-second
// main-thread freeze on a phone. Without yieldFn the loop never awaits and
// the only cost is promise wrapping.
export async function bundleAdjust(problem, opts = {}) {
  const { cams, points, obs } = problem;
  // cx0, cy0: the image center (the prior of the lens center and the row-time origin); cx, cy start at the given values
  const cx0 = opts.ppCenter ? opts.ppCenter[0] : problem.cx, cy0 = opts.ppCenter ? opts.ppCenter[1] : problem.cy;
  let cx = problem.cx, cy = problem.cy, rs = opts.rsStart ?? 0;
  const ppSig = opts.ppSigma ?? 0.04 * cx0, rsSig = opts.rsSigma ?? 0.05;
  const maxIters = opts.maxIters ?? 25;
  const huber = opts.huberPx ?? 1.5;
  const doK = opts.refineDistortion ?? true;
  const doF = opts.refineF ?? true;
  const doA = opts.refineAspect ?? false; // fy = f * aspect (non-square pixels)
  const doPP = opts.refinePP ?? false;
  const doRS = !!(opts.refineRS && problem.camTime);
  const log = opts.log || (() => {});

  const nc = cams.length;
  const np = points.length;
  const K = obs.length;

  // Camera rigs (problem.camRig[ci] = { id, Rf } or null): every member of a
  // rig shares ONE 6-DOF block — there is no per-face pose. A rig
  // perturbation (dw, dt) enters a member camera as (Rf dw, Rf dt), so the
  // member's jacobian is right-transformed by Rf and accumulated into the
  // rig's block. The block containing cams[0] is the gauge anchor (fixed).
  const camRig = problem.camRig || null;
  const baseOfCam = new Int32Array(nc);
  const rigStates = new Map();      // id -> { base, R, t, members }
  let nCamParams = 0;
  {
    const blockOfCam = new Int32Array(nc);
    const rigBlock = new Map();
    let nb = 0;
    for (let ci = 0; ci < nc; ci++) {
      const rg = camRig && camRig[ci];
      if (rg) {
        if (!rigBlock.has(rg.id)) rigBlock.set(rg.id, nb++);
        blockOfCam[ci] = rigBlock.get(rg.id);
      } else blockOfCam[ci] = nb++;
    }
    const anchorBlock = blockOfCam[0];
    const baseOfBlock = new Int32Array(nb);
    for (let b = 0; b < nb; b++) {
      baseOfBlock[b] = b === anchorBlock ? -1 : nCamParams;
      if (b !== anchorBlock) nCamParams += 6;
    }
    for (let ci = 0; ci < nc; ci++) baseOfCam[ci] = baseOfBlock[blockOfCam[ci]];
    if (camRig) {
      for (let ci = 0; ci < nc; ci++) {
        const rg = camRig[ci];
        if (!rg) continue;
        if (!rigStates.has(rg.id)) {
          rigStates.set(rg.id, { base: baseOfBlock[blockOfCam[ci]], R: null, t: null, members: [] });
        }
        rigStates.get(rg.id).members.push(ci);
      }
      // entry rigidification: the incoming faces may have drifted apart a
      // hair (refine passes are per-camera) — derive the rig pose as the
      // members' mean and rewrite them EXACTLY rigid before optimizing
      for (const st of rigStates.values()) {
        const Rs = [0, 0, 0, 0, 0, 0, 0, 0, 0], ts = [0, 0, 0];
        for (const ci of st.members) {
          const Rf = camRig[ci].Rf, R = cams[ci].R, t = cams[ci].t;
          for (let a = 0; a < 3; a++) {
            for (let b = 0; b < 3; b++)
              Rs[a * 3 + b] += Rf[a] * R[b] + Rf[3 + a] * R[3 + b] + Rf[6 + a] * R[6 + b];
            ts[a] += Rf[a] * t[0] + Rf[3 + a] * t[1] + Rf[6 + a] * t[2];
          }
        }
        const m = st.members.length;
        const r0 = [Rs[0] / m, Rs[1] / m, Rs[2] / m];
        const n0 = Math.hypot(...r0); r0[0] /= n0; r0[1] /= n0; r0[2] /= n0;
        const r1 = [Rs[3] / m, Rs[4] / m, Rs[5] / m];
        const d01 = r1[0] * r0[0] + r1[1] * r0[1] + r1[2] * r0[2];
        r1[0] -= d01 * r0[0]; r1[1] -= d01 * r0[1]; r1[2] -= d01 * r0[2];
        const n1 = Math.hypot(...r1); r1[0] /= n1; r1[1] /= n1; r1[2] /= n1;
        const r2 = [
          r0[1] * r1[2] - r0[2] * r1[1],
          r0[2] * r1[0] - r0[0] * r1[2],
          r0[0] * r1[1] - r0[1] * r1[0],
        ];
        st.R = [...r0, ...r1, ...r2];
        st.t = [ts[0] / m, ts[1] / m, ts[2] / m];
        writeRig(st);
      }
    }
  }
  function writeRig(st) {
    for (const ci of st.members) {
      const Rf = camRig[ci].Rf;
      cams[ci].R = Array.from(m3mul(Rf, st.R));
      cams[ci].t = [
        Rf[0] * st.t[0] + Rf[1] * st.t[1] + Rf[2] * st.t[2],
        Rf[3] * st.t[0] + Rf[4] * st.t[1] + Rf[5] * st.t[2],
        Rf[6] * st.t[0] + Rf[7] * st.t[1] + Rf[8] * st.t[2],
      ];
    }
  }

  const NG = 7;                     // logf, k1, k2, log-aspect, cx, cy, rolling shutter
  const N = nCamParams + NG;
  const camBase = (ci) => baseOfCam[ci];

  let f = problem.f;
  let k1 = 0, k2 = 0, aspect = 1;

  const ptObs = Array.from({ length: np }, () => []);
  for (let o = 0; o < K; o++) ptObs[obs[o].pi].push(o);

  // camera motion for the rolling shutter: mw[ci] = rotation rate (camera frame,
  // rad/s), mv[ci] = R * velocity of the camera center (camera frame, units/s)
  const mw = new Float64Array(nc * 3), mv = new Float64Array(nc * 3);
  const nbr = doRS ? motionNeighbors(problem.camTime, problem.camSeq, nc, opts.rsMaxDt ?? 1.5) : null;
  const motion = () => {
    if (!doRS) return;
    for (let ci = 0; ci < nc; ci++) {
      const [a, b] = nbr[ci];
      if (a < 0) { mw.fill(0, ci * 3, ci * 3 + 3); mv.fill(0, ci * 3, ci * 3 + 3); continue; }
      const dt = problem.camTime[b] - problem.camTime[a], Ra = cams[a].R, Rb = cams[b].R, R = cams[ci].R;
      // Rb Ra^T = exp([w dt])
      const M = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i * 3 + j] = Rb[i * 3] * Ra[j * 3] + Rb[i * 3 + 1] * Ra[j * 3 + 1] + Rb[i * 3 + 2] * Ra[j * 3 + 2];
      const w = rotLog(M), Ca = center(cams[a]), Cb = center(cams[b]), vel = [(Cb[0] - Ca[0]) / dt, (Cb[1] - Ca[1]) / dt, (Cb[2] - Ca[2]) / dt];
      for (let k = 0; k < 3; k++) { mw[ci * 3 + k] = w[k] / dt; mv[ci * 3 + k] = R[k * 3] * vel[0] + R[k * 3 + 1] * vel[1] + R[k * 3 + 2] * vel[2]; }
    }
  };
  const project = (R, t, p, fv, k1v, k2v, av, ob) => {
    let x = R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0];
    let y = R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1];
    let z = R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2];
    let rsd = null;
    if (doRS && ob) {
      // dp_c/drs at this row: r * (w x p_c - R vel), r = (v - cy0) / cy0
      const r = (ob.v - cy0) / cy0, c = ob.ci * 3, w0 = mw[c], w1 = mw[c + 1], w2 = mw[c + 2];
      rsd = [r * (w1 * z - w2 * y - mv[c]), r * (w2 * x - w0 * z - mv[c + 1]), r * (w0 * y - w1 * x - mv[c + 2])];
      x += rs * rsd[0]; y += rs * rsd[1]; z += rs * rsd[2];
    }
    if (z <= 1e-6) return null;
    const xp = x / z, yp = y / z;
    const r2 = xp * xp + yp * yp;
    const D = 1 + k1v * r2 + k2v * r2 * r2;
    return { x, y, z, xp, yp, r2, D, rsd, u: fv * xp * D + cx, v: fv * av * yp * D + cy };
  };
  const priorCost = () => (doPP ? 0.5 * ((cx - cx0) ** 2 + (cy - cy0) ** 2) / (ppSig * ppSig) : 0) + (doRS ? 0.5 * rs * rs / (rsSig * rsSig) : 0);

  const evalCostRms = (fv, k1v, k2v, av) => {
    motion();
    let cost = priorCost(), s = 0, c = 0;
    for (let o = 0; o < K; o++) {
      const ob = obs[o];
      const pr = project(cams[ob.ci].R, cams[ob.ci].t, points[ob.pi], fv, k1v, k2v, av, ob);
      if (!pr) { cost += huber * 10; continue; }
      const ru = pr.u - ob.u, rv = pr.v - ob.v;
      const e = Math.sqrt(ru * ru + rv * rv);
      cost += e <= huber ? 0.5 * e * e : huber * (e - 0.5 * huber);
      s += ru * ru + rv * rv; c++;
    }
    return { cost, rms: Math.sqrt(s / Math.max(1, c)) };
  };

  const before = evalCostRms(f, k1, k2, aspect);
  let cost = before.cost;
  let lambda = 1e-3;
  let iters = 0;

  // per-observation scaled jacobian storage
  const Jp = new Float64Array(K * 6);   // 2x3
  const Jc = new Float64Array(K * 12);  // 2x6 (zero for cam 0)
  const Jg = new Float64Array(K * 2 * NG);   // 2xNG
  const Rres = new Float64Array(K * 2);
  const valid = new Uint8Array(K);

  const H = new Float64Array(N * N);
  const g = new Float64Array(N);
  const Vinv = new Float64Array(np * 9);
  const gpAll = new Float64Array(np * 3);

  for (let iter = 0; iter < maxIters; iter++) {
    if (opts.yieldFn && iter > 0) await opts.yieldFn();
    iters = iter + 1;
    H.fill(0); g.fill(0);
    motion();

    // ---- build per-obs jacobians ----
    for (let o = 0; o < K; o++) {
      const ob = obs[o];
      const cam = cams[ob.ci];
      const pr = project(cam.R, cam.t, points[ob.pi], f, k1, k2, aspect, ob);
      if (!pr) { valid[o] = 0; continue; }
      valid[o] = 1;
      const ru = pr.u - ob.u, rv = pr.v - ob.v;
      const e = Math.sqrt(ru * ru + rv * rv);
      const sw = Math.sqrt(e <= huber ? 1 : huber / e);

      const kp = k1 + 2 * k2 * pr.r2;
      const d00 = pr.D + 2 * pr.xp * pr.xp * kp;
      const d01 = 2 * pr.xp * pr.yp * kp;
      const d11 = pr.D + 2 * pr.yp * pr.yp * kp;
      const iz = 1 / pr.z;
      const fy = f * aspect;
      // Jproj = f * Ddist * d(x',y')/dp_c   (2x3); v-row uses fy
      const a00 = f * d00 * iz, a01 = f * d01 * iz, a02 = -f * (d00 * pr.xp + d01 * pr.yp) * iz;
      const a10 = fy * d01 * iz, a11 = fy * d11 * iz, a12 = -fy * (d01 * pr.xp + d11 * pr.yp) * iz;

      // Jp = Jproj * R
      const R = cam.R;
      for (let c = 0; c < 3; c++) {
        Jp[o * 6 + c] = sw * (a00 * R[c] + a01 * R[3 + c] + a02 * R[6 + c]);
        Jp[o * 6 + 3 + c] = sw * (a10 * R[c] + a11 * R[3 + c] + a12 * R[6 + c]);
      }
      // Jc = [Jproj * (-[p_c - t]x) | Jproj]
      if (baseOfCam[ob.ci] >= 0) {
        // (with a rolling shutter, p_c here includes the row shift: a small error in the jacobian only)
        const px = pr.x - cam.t[0], py = pr.y - cam.t[1], pz = pr.z - cam.t[2];
        // dp_c/dw = -[p]x with p = R*point = p_c - t:
        // (-skew(p)) columns: col0 = (0, -pz, py); col1 = (pz, 0, -px); col2 = (-py, px, 0)
        Jc[o * 12 + 0] = sw * (-a01 * pz + a02 * py);
        Jc[o * 12 + 1] = sw * (a00 * pz - a02 * px);
        Jc[o * 12 + 2] = sw * (-a00 * py + a01 * px);
        Jc[o * 12 + 3] = sw * a00;
        Jc[o * 12 + 4] = sw * a01;
        Jc[o * 12 + 5] = sw * a02;
        Jc[o * 12 + 6] = sw * (-a11 * pz + a12 * py);
        Jc[o * 12 + 7] = sw * (a10 * pz - a12 * px);
        Jc[o * 12 + 8] = sw * (-a10 * py + a11 * px);
        Jc[o * 12 + 9] = sw * a10;
        Jc[o * 12 + 10] = sw * a11;
        Jc[o * 12 + 11] = sw * a12;
        // rig member: the block's parameters live in the RIG frame — a rig
        // perturbation d enters this camera as Rf*d, so each jacobian row
        // (a 1x3 row vector per 3-col group) is right-multiplied by Rf
        if (camRig && camRig[ob.ci]) {
          const Rf = camRig[ob.ci].Rf;
          for (const rb of [0, 3, 6, 9]) {
            const j0 = Jc[o * 12 + rb], j1 = Jc[o * 12 + rb + 1], j2 = Jc[o * 12 + rb + 2];
            Jc[o * 12 + rb] = j0 * Rf[0] + j1 * Rf[3] + j2 * Rf[6];
            Jc[o * 12 + rb + 1] = j0 * Rf[1] + j1 * Rf[4] + j2 * Rf[7];
            Jc[o * 12 + rb + 2] = j0 * Rf[2] + j1 * Rf[5] + j2 * Rf[8];
          }
        }
      } else {
        for (let k = 0; k < 12; k++) Jc[o * 12 + k] = 0;
      }
      // globals: [logf, k1, k2, log-aspect, cx, cy, rs]
      const xd = pr.xp * pr.D, yd = pr.yp * pr.D, ju = o * 2 * NG, jv = ju + NG;
      Jg[ju + 0] = doF ? sw * f * xd : 0;
      Jg[ju + 1] = doK ? sw * f * pr.xp * pr.r2 : 0;
      Jg[ju + 2] = doK ? sw * f * pr.xp * pr.r2 * pr.r2 : 0;
      Jg[ju + 3] = 0;                                     // du/dloga = 0
      Jg[ju + 4] = doPP ? sw : 0;                         // du/dcx
      Jg[ju + 5] = 0;
      Jg[jv + 0] = doF ? sw * fy * yd : 0;
      Jg[jv + 1] = doK ? sw * fy * pr.yp * pr.r2 : 0;
      Jg[jv + 2] = doK ? sw * fy * pr.yp * pr.r2 * pr.r2 : 0;
      Jg[jv + 3] = doA ? sw * fy * yd : 0;                // dv/dloga = v - cy
      Jg[jv + 4] = 0;
      Jg[jv + 5] = doPP ? sw : 0;                         // dv/dcy
      if (pr.rsd) {
        const d = pr.rsd;
        Jg[ju + 6] = sw * (a00 * d[0] + a01 * d[1] + a02 * d[2]);
        Jg[jv + 6] = sw * (a10 * d[0] + a11 * d[1] + a12 * d[2]);
      } else { Jg[ju + 6] = 0; Jg[jv + 6] = 0; }
      Rres[o * 2] = sw * ru;
      Rres[o * 2 + 1] = sw * rv;
    }

    // ---- per-point V, gp; H,g direct terms + Schur folds ----
    for (let j = 0; j < np; j++) {
      const list = ptObs[j];
      if (!list.length) continue;
      const V = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const gp = [0, 0, 0];
      let any = false;
      for (const o of list) {
        if (!valid[o]) continue;
        any = true;
        const r0 = Rres[o * 2], r1 = Rres[o * 2 + 1];
        for (let a = 0; a < 3; a++) {
          gp[a] += Jp[o * 6 + a] * r0 + Jp[o * 6 + 3 + a] * r1;
          for (let b = 0; b < 3; b++)
            V[a * 3 + b] += Jp[o * 6 + a] * Jp[o * 6 + b] + Jp[o * 6 + 3 + a] * Jp[o * 6 + 3 + b];
        }
      }
      if (!any) { Vinv.fill(0, j * 9, j * 9 + 9); continue; }
      for (let a = 0; a < 3; a++) V[a * 3 + a] *= (1 + lambda);
      const det =
        V[0] * (V[4] * V[8] - V[5] * V[7]) -
        V[1] * (V[3] * V[8] - V[5] * V[6]) +
        V[2] * (V[3] * V[7] - V[4] * V[6]);
      if (Math.abs(det) < 1e-20) { Vinv.fill(0, j * 9, j * 9 + 9); continue; }
      const id = 1 / det;
      const Vi = Vinv.subarray(j * 9, j * 9 + 9);
      Vi[0] = (V[4] * V[8] - V[5] * V[7]) * id;
      Vi[1] = (V[2] * V[7] - V[1] * V[8]) * id;
      Vi[2] = (V[1] * V[5] - V[2] * V[4]) * id;
      Vi[3] = (V[5] * V[6] - V[3] * V[8]) * id;
      Vi[4] = (V[0] * V[8] - V[2] * V[6]) * id;
      Vi[5] = (V[2] * V[3] - V[0] * V[5]) * id;
      Vi[6] = (V[3] * V[7] - V[4] * V[6]) * id;
      Vi[7] = (V[1] * V[6] - V[0] * V[7]) * id;
      Vi[8] = (V[0] * V[4] - V[1] * V[3]) * id;
      gpAll[j * 3] = gp[0]; gpAll[j * 3 + 1] = gp[1]; gpAll[j * 3 + 2] = gp[2];

      // W blocks per valid obs: Wc = Jc^T Jp (6x3), Wg = Jg^T Jp (4x3)
      const vlist = list.filter((o) => valid[o]);
      const Wc = [], Wg = [];
      for (const o of vlist) {
        const wc = new Float64Array(18);
        for (let a = 0; a < 6; a++)
          for (let b = 0; b < 3; b++)
            wc[a * 3 + b] = Jc[o * 12 + a] * Jp[o * 6 + b] + Jc[o * 12 + 6 + a] * Jp[o * 6 + 3 + b];
        Wc.push(wc);
        const wg = new Float64Array(NG * 3);
        for (let a = 0; a < NG; a++)
          for (let b = 0; b < 3; b++)
            wg[a * 3 + b] = Jg[o * 2 * NG + a] * Jp[o * 6 + b] + Jg[o * 2 * NG + NG + a] * Jp[o * 6 + 3 + b];
        Wg.push(wg);
      }

      // direct H/g contributions
      for (let ii = 0; ii < vlist.length; ii++) {
        const o = vlist[ii];
        const ob = obs[o];
        const r0 = Rres[o * 2], r1 = Rres[o * 2 + 1];
        if (camBase(ob.ci) >= 0) {
          const base = camBase(ob.ci);
          for (let a = 0; a < 6; a++) {
            g[base + a] += Jc[o * 12 + a] * r0 + Jc[o * 12 + 6 + a] * r1;
            for (let b = 0; b < 6; b++)
              H[(base + a) * N + base + b] += Jc[o * 12 + a] * Jc[o * 12 + b] + Jc[o * 12 + 6 + a] * Jc[o * 12 + 6 + b];
            for (let b = 0; b < NG; b++) {
              const vAB = Jc[o * 12 + a] * Jg[o * 2 * NG + b] + Jc[o * 12 + 6 + a] * Jg[o * 2 * NG + NG + b];
              H[(base + a) * N + nCamParams + b] += vAB;
              H[(nCamParams + b) * N + base + a] += vAB;
            }
          }
        }
        for (let a = 0; a < NG; a++) {
          const ga = Jg[o * 2 * NG + a], gb = Jg[o * 2 * NG + NG + a];
          if (!ga && !gb) continue;
          g[nCamParams + a] += ga * r0 + gb * r1;
          for (let b = 0; b < NG; b++)
            H[(nCamParams + a) * N + nCamParams + b] += ga * Jg[o * 2 * NG + b] + gb * Jg[o * 2 * NG + NG + b];
        }
      }

      // Schur folds
      const ViGp = [
        Vi[0] * gp[0] + Vi[1] * gp[1] + Vi[2] * gp[2],
        Vi[3] * gp[0] + Vi[4] * gp[1] + Vi[5] * gp[2],
        Vi[6] * gp[0] + Vi[7] * gp[1] + Vi[8] * gp[2],
      ];
      const foldG = (W, nA, base) => {
        for (let a = 0; a < nA; a++)
          g[base + a] -= W[a * 3] * ViGp[0] + W[a * 3 + 1] * ViGp[1] + W[a * 3 + 2] * ViGp[2];
      };
      const foldH = (Wa, nA, baseA, Wb, nB, baseB) => {
        for (let a = 0; a < nA; a++) {
          const w0 = Wa[a * 3], w1 = Wa[a * 3 + 1], w2 = Wa[a * 3 + 2];
          const x0 = w0 * Vi[0] + w1 * Vi[3] + w2 * Vi[6];
          const x1 = w0 * Vi[1] + w1 * Vi[4] + w2 * Vi[7];
          const x2 = w0 * Vi[2] + w1 * Vi[5] + w2 * Vi[8];
          for (let b = 0; b < nB; b++)
            H[(baseA + a) * N + baseB + b] -= x0 * Wb[b * 3] + x1 * Wb[b * 3 + 1] + x2 * Wb[b * 3 + 2];
        }
      };
      for (let ii = 0; ii < vlist.length; ii++) {
        const ci = obs[vlist[ii]].ci;
        const bi2 = camBase(ci);
        if (bi2 >= 0) foldG(Wc[ii], 6, bi2);
        foldG(Wg[ii], NG, nCamParams);
        for (let jj = 0; jj < vlist.length; jj++) {
          const cj = obs[vlist[jj]].ci;
          const bj2 = camBase(cj);
          if (bi2 >= 0 && bj2 >= 0) foldH(Wc[ii], 6, bi2, Wc[jj], 6, bj2);
          if (bi2 >= 0) foldH(Wc[ii], 6, bi2, Wg[jj], NG, nCamParams);
          if (bj2 >= 0) foldH(Wg[ii], NG, nCamParams, Wc[jj], 6, bj2);
          foldH(Wg[ii], NG, nCamParams, Wg[jj], NG, nCamParams);
        }
      }
    }

    // weak priors: the lens center near the given center, the readout time near 0
    if (doPP) {
      const w = 1 / (ppSig * ppSig), a = nCamParams + 4, b = nCamParams + 5;
      H[a * N + a] += w; H[b * N + b] += w; g[a] += (cx - cx0) * w; g[b] += (cy - cy0) * w;
    }
    if (doRS) { const w = 1 / (rsSig * rsSig), a = nCamParams + 6; H[a * N + a] += w; g[a] += rs * w; }
    // damping + solve
    for (let a = 0; a < N; a++) H[a * N + a] = H[a * N + a] * (1 + lambda) + 1e-9;
    const negg = new Float64Array(N);
    for (let a = 0; a < N; a++) negg[a] = -g[a];
    const delta = cholSolve(Float64Array.from(H), negg, N);
    if (!delta) { lambda *= 10; if (lambda > 1e8) break; continue; }

    // ---- tentative update ----
    const oldCams = cams.map((c) => ({ R: Array.from(c.R), t: c.t.slice() }));
    const oldPts = points.map((p) => p.slice());
    const oldF = f, oldK1 = k1, oldK2 = k2, oldAspect = aspect, oldCx = cx, oldCy = cy, oldRs = rs;
    const oldRigs = [...rigStates.values()].map((st) => ({ st, R: st.R.slice(), t: st.t.slice() }));

    for (let ci = 0; ci < nc; ci++) {
      if (camRig && camRig[ci]) continue;       // rig members follow their rig
      const base = camBase(ci);
      if (base < 0) continue;
      cams[ci].R = Array.from(m3mul(rodrigues([delta[base], delta[base + 1], delta[base + 2]]), cams[ci].R));
      cams[ci].t = [
        cams[ci].t[0] + delta[base + 3],
        cams[ci].t[1] + delta[base + 4],
        cams[ci].t[2] + delta[base + 5],
      ];
    }
    for (const st of rigStates.values()) {
      if (st.base < 0) continue;
      st.R = Array.from(m3mul(rodrigues([delta[st.base], delta[st.base + 1], delta[st.base + 2]]), st.R));
      st.t = [st.t[0] + delta[st.base + 3], st.t[1] + delta[st.base + 4], st.t[2] + delta[st.base + 5]];
      writeRig(st);
    }
    if (doF) f = f * Math.exp(delta[nCamParams]);
    if (doK) { k1 += delta[nCamParams + 1]; k2 += delta[nCamParams + 2]; }
    if (doA) aspect = aspect * Math.exp(delta[nCamParams + 3]);
    if (doPP) { cx += delta[nCamParams + 4]; cy += delta[nCamParams + 5]; }
    if (doRS) rs = Math.max(-0.1, Math.min(0.1, rs + delta[nCamParams + 6]));

    // back-substitute points: dp = -Vinv (gp + W^T dc)  where
    // (W^T dc)_b = sum_obs Jp_b . (Jc dc + Jg dg)   (residual-space form)
    for (let j = 0; j < np; j++) {
      const list = ptObs[j];
      if (!list.length) continue;
      const Vi = Vinv.subarray(j * 9, j * 9 + 9);
      let r0 = gpAll[j * 3], r1 = gpAll[j * 3 + 1], r2 = gpAll[j * 3 + 2];
      for (const o of list) {
        if (!valid[o]) continue;
        const ob = obs[o];
        let q0 = 0, q1 = 0;
        if (camBase(ob.ci) >= 0) {
          const base = camBase(ob.ci);
          for (let a = 0; a < 6; a++) {
            q0 += Jc[o * 12 + a] * delta[base + a];
            q1 += Jc[o * 12 + 6 + a] * delta[base + a];
          }
        }
        for (let a = 0; a < NG; a++) {
          q0 += Jg[o * 2 * NG + a] * delta[nCamParams + a];
          q1 += Jg[o * 2 * NG + NG + a] * delta[nCamParams + a];
        }
        r0 += Jp[o * 6] * q0 + Jp[o * 6 + 3] * q1;
        r1 += Jp[o * 6 + 1] * q0 + Jp[o * 6 + 4] * q1;
        r2 += Jp[o * 6 + 2] * q0 + Jp[o * 6 + 5] * q1;
      }
      points[j][0] -= Vi[0] * r0 + Vi[1] * r1 + Vi[2] * r2;
      points[j][1] -= Vi[3] * r0 + Vi[4] * r1 + Vi[5] * r2;
      points[j][2] -= Vi[6] * r0 + Vi[7] * r1 + Vi[8] * r2;
    }

    const now = evalCostRms(f, k1, k2, aspect);
    if (now.cost < cost) {
      const rel = 1 - now.cost / cost;
      cost = now.cost;
      lambda = Math.max(1e-9, lambda / 3);
      log(`  BA iter ${iters}: rms ${now.rms.toFixed(3)}px`);
      if (rel < 1e-5) break;
    } else {
      for (let ci = 0; ci < nc; ci++) { cams[ci].R = oldCams[ci].R; cams[ci].t = oldCams[ci].t; }
      for (let j = 0; j < np; j++) points[j] = oldPts[j];
      for (const o of oldRigs) { o.st.R = o.R; o.st.t = o.t; }
      f = oldF; k1 = oldK1; k2 = oldK2; aspect = oldAspect; cx = oldCx; cy = oldCy; rs = oldRs;
      lambda *= 10;
      if (lambda > 1e8) break;
    }
  }

  const after = evalCostRms(f, k1, k2, aspect);
  return { fScale: f / problem.f, f, k1, k2, aspect, cx, cy, rs, rmsBefore: before.rms, rmsAfter: after.rms, iters };
}

// neosplat change: helpers for the rolling-shutter motion.
const center = ({ R, t }) => [0, 1, 2].map((i) => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]));
/** Axis-angle vector of a rotation matrix. */
function rotLog(M) {
  const c = Math.max(-1, Math.min(1, (M[0] + M[4] + M[8] - 1) / 2)), a = Math.acos(c);
  const v = [M[7] - M[5], M[2] - M[6], M[3] - M[1]];
  const k = a < 1e-6 ? 0.5 : a / (2 * Math.sin(a));
  return [v[0] * k, v[1] * k, v[2] * k];
}
/** For each camera, the two neighbor frames of the same video for the motion
 *  ([prev, next], or the camera itself on one side; [-1, -1] if it has none). */
export function motionNeighbors(time, seq, nc, maxDt) {
  const out = Array.from({ length: nc }, () => [-1, -1]);
  const groups = new Map();
  for (let i = 0; i < nc; i++) { const k = seq ? seq[i] : 0; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  for (const list of groups.values()) {
    list.sort((a, b) => time[a] - time[b]);
    for (let j = 0; j < list.length; j++) {
      const i = list[j], p = j > 0 && time[i] - time[list[j - 1]] <= maxDt ? list[j - 1] : -1, n = j + 1 < list.length && time[list[j + 1]] - time[i] <= maxDt ? list[j + 1] : -1;
      if (p >= 0 && n >= 0) out[i] = [p, n]; else if (p >= 0) out[i] = [p, i]; else if (n >= 0) out[i] = [i, n];
    }
  }
  return out;
}
