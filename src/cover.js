// Capture coverage: which directions around the object have frames.
// The input is the solved cameras ({ R, t }, x_cam = R x + t) and the solved points.
// "Up" is the mean camera up direction. The front is the direction of the first camera.
// "Right" is the right side of the first camera image.

export const SIDES = ['front', 'front right', 'right', 'back right', 'back', 'back left', 'left', 'front left'];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const unit = a => scl(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const camCenter = ({ R, t }) => [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]));

/**
 * @param {{R:number[], t:number[]}[]} cams  solved cameras, in video order
 * @param {number[][]} points  solved 3D points (only the median is used)
 * @returns {{ center, up, sides: number[], top: number, elev: number[], gaps: string[], heights: boolean, pos: number[][] }}
 *   sides: frames in each of the 8 sides (45 degrees each). top: frames higher than 60 degrees.
 *   elev: the lowest and highest camera angle above the object, in degrees.
 *   gaps: the names of the sides with no frames, and 'top' if no frame looks down from above.
 *   heights: true if the cameras are at different heights (a spread of 20 degrees or more).
 */
export function coverage(cams, points) {
  const med = k => { const a = points.map(p => p[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
  const center = [med(0), med(1), med(2)];
  let up = [0, 0, 0]; for (const c of cams) up = sub(up, [c.R[3], c.R[4], c.R[5]]); up = unit(up);
  const pos = cams.map(camCenter), dir = pos.map(p => unit(sub(p, center)));
  const flat = d => sub(d, scl(up, dot(d, up)));
  const front = unit(flat(dir[0]));
  let right = unit(cross(up, front));
  if (dot(right, [cams[0].R[0], cams[0].R[1], cams[0].R[2]]) < 0) right = scl(right, -1);
  const sides = new Array(8).fill(0); let top = 0, lo = 90, hi = -90;
  for (const d of dir) {
    const e = Math.asin(Math.max(-1, Math.min(1, dot(d, up)))) * 180 / Math.PI;
    lo = Math.min(lo, e); hi = Math.max(hi, e);
    if (e > 60) { top++; continue; }
    const f = flat(d), a = Math.atan2(dot(f, right), dot(f, front)) * 180 / Math.PI;
    sides[((Math.round(a / 45) % 8) + 8) % 8]++;
  }
  const gaps = SIDES.filter((_, i) => !sides[i]);
  if (!top) gaps.push('top');
  return { center, up, front, right, sides, top, elev: [Math.round(lo), Math.round(hi)], gaps, heights: hi - lo >= 20, pos };
}
