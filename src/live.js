// Live blur check while recording. It uses only the camera image (no motion sensors).
// The score is the focus score of vendor/splatjs/src/io/video.js (Laplacian variance and Sobel energy),
// on a small gray copy of the frame. A score has no fixed scale (it changes with the scene),
// so the check compares each score with the recent sharp scores of the same recording.

/** Focus score of a gray image (values 0..255). */
export function focus(g, w, h) {
  let lsum = 0, lsq = 0, ten = 0; const n = (w - 2) * (h - 2);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      lsum += lap; lsq += lap * lap;
      const gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]);
      const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]);
      ten += gx * gx + gy * gy;
    }
  }
  const m = lsum / n;
  return Math.expm1(0.5 * Math.log1p(Math.max(0, lsq / n - m * m)) + 0.5 * Math.log1p(ten / n));
}

/** Gray copy of RGBA pixels. */
export function gray(rgba, n) {
  const g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

/**
 * Blur tracker. push(score) returns true while the video is blurred.
 * The reference is the 80th percentile of the last `keep` scores. A score below `ratio` x the
 * reference is blurred. The warning starts after `on` blurred scores in sequence, and stops
 * after `off` sharp scores in sequence, so that it does not flash.
 */
export function blurTracker({ keep = 40, ratio = 0.55, on = 2, off = 3, warm = 6 } = {}) {
  const hist = []; let bad = 0, good = 0, state = false, n = 0, blurred = 0;
  return {
    push(s) {
      n++;
      const ref = hist.length ? [...hist].sort((a, b) => a - b)[Math.floor(0.8 * (hist.length - 1))] : s;
      hist.push(s); if (hist.length > keep) hist.shift();
      const low = hist.length > warm && s < ratio * ref;
      if (low) { bad++; good = 0; } else { good++; bad = 0; }
      if (!state && bad >= on) state = true;
      if (state && good >= off) state = false;
      if (state) blurred++;
      return state;
    },
    /** fraction of the samples with the warning on */
    get blurred() { return n ? blurred / n : 0; },
  };
}
