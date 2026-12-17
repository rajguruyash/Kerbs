export type Pt = [number, number];
const f = (n: number) => Number(n.toFixed(1));

/** Catmull-Rom spline through the points, as cubic Beziers. `closed` joins the last point back to the first. */
export function smooth(pts: Pt[], closed = false, tension = 0.5): string {
  const n = pts.length;
  const at = (i: number) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1: Pt = [p1[0] + ((p2[0] - p0[0]) * tension) / 3 * 2 / 2, p1[1] + ((p2[1] - p0[1]) * tension) / 3 * 2 / 2];
    const c2: Pt = [p2[0] - ((p3[0] - p1[0]) * tension) / 3 * 2 / 2, p2[1] - ((p3[1] - p1[1]) * tension) / 3 * 2 / 2];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return closed ? d + ' Z' : d;
}

/** A shape symmetric about the horizontal axis: give the upper half from the left tip to the right tip. */
export function mirrorY(top: Pt[]): Pt[] {
  const bottom = top.slice(1, -1).reverse().map(([x, y]) => [x, -y] as Pt);
  return [...top, ...bottom];
}

export const scaleAbout = (pts: Pt[], sx: number, sy: number, cx = 0, cy = 0): Pt[] => pts.map(([x, y]) => [cx + (x - cx) * sx, cy + (y - cy) * sy]);

/** Point along a quadratic curve. */
export const qpt = (a: Pt, c: Pt, b: Pt, t: number): Pt => [
  (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
  (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1],
];
export const qtan = (a: Pt, c: Pt, b: Pt, t: number): Pt => {
  const dx = 2 * (1 - t) * (c[0] - a[0]) + 2 * t * (b[0] - c[0]);
  const dy = 2 * (1 - t) * (c[1] - a[1]) + 2 * t * (b[1] - c[1]);
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
};
export const n1 = f;
