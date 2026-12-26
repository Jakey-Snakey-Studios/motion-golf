/*
  Motion Golf: the shape of the range, for the ball and for anything that has to stand on it.
  Metres. +x right, +y up, -z down the range. d = -z = distance down the range.
  Every number here matches design/range.py. Change both or neither.
*/

export const G0 = -5.6;
/* the open front of the building, and the tee floor behind it */
export const EDGE_Z = -2.1;
export const FLOOR_Y = 0;

const TARGET_ROWS = [
  [-13, 46, 5.5, [1, .2, .06], 'Red'],
  [11, 68, 6.5, [1, .72, .1], 'Amber'],
  [-25, 95, 8, [.1, .85, .3], 'Green'],
  [5, 116, 9, [.12, .5, 1], 'Blue'],
  [32, 138, 9, [1, .2, .06], 'Far Red'],
  [-14, 165, 11, [.8, .2, 1], 'Violet'],
  [18, 205, 13, [1, .95, .85], 'White'],
];

/* The bare field, without the dishes. */
export function height(x, z) {
  const d = -z;
  const far = d > 190 ? (d - 190) / 70 : 0;
  const ax = x < 0 ? -x : x;
  const side = ax > 58 ? (ax - 58) / 26 : 0;
  return G0 + .55 * Math.sin(x * .045 + 1) * Math.sin(d * .03) + .9 * far * far + 1.6 * side * side;
}

/* Upward unit normal of the bare field, from the exact slopes. */
export function normal(x, z) {
  const d = -z;
  const far = d > 190 ? (d - 190) / 70 : 0;
  const ax = x < 0 ? -x : x;
  const side = ax > 58 ? (ax - 58) / 26 : 0;
  const hx = .55 * .045 * Math.cos(x * .045 + 1) * Math.sin(d * .03) + (x < 0 ? -1 : 1) * 3.2 * side / 26;
  const hd = .55 * .03 * Math.sin(x * .045 + 1) * Math.cos(d * .03) + 1.8 * far / 70;
  const k = 1 / Math.sqrt(1 + hx * hx + hd * hd);
  return [-hx * k, k, hd * k];
}

/*
  Targets are raised dishes. y is the field height under the middle, top is the flat surface the ball lands on
  (0.42 m up in the model: the base sits 0.12 m proud and the dish 0.3 m above that).
*/
export const DISH = { top: .42, foot: -.13, lip: .37, inner: .97, outer: 1.07 };
export const TARGETS = TARGET_ROWS.map(([x, d, r, color, name]) => {
  const y = height(x, -d);
  return { x, d, r, color, name, z: -d, y, top: y + DISH.top };
});

/* Lit tubes at r * .97 * (1, .66, .33). They stand a little proud, so a slow ball stays in its ring. */
const RINGS = [1, .66, .33];

function dishHeight(t, rho) {
  const edge = t.r * DISH.inner;
  let y;
  if (rho <= edge) y = t.top;
  else if (rho <= t.r) y = t.top + (DISH.lip - DISH.top) * (rho - edge) / (t.r - edge);
  else y = t.y + DISH.lip + (DISH.foot - DISH.lip) * (rho - t.r) / (t.r * (DISH.outer - 1));
  const tube = .055 + t.r * .009;
  const half = tube * 2;
  for (let i = 0; i < 3; i++) {
    const q = Math.abs(rho - edge * RINGS[i]);
    if (q < half) {
      const c = Math.cos(q / half * Math.PI / 2);
      const lift = t.top + (tube + .03) * c * c;
      if (lift > y) y = lift;
    }
  }
  return y;
}

/* Which dish, if any, holds this spot (its sloping skirt included). -1 when none. */
export function targetAt(x, z) {
  for (let i = 0; i < TARGETS.length; i++) {
    const t = TARGETS[i], a = x - t.x, b = z - t.z, q = t.r * DISH.outer;
    if (a * a + b * b < q * q) return i;
  }
  return -1;
}

/* Height of whatever the ball would touch: floor, dish or turf. */
export function surfaceY(x, z) {
  if (z > EDGE_Z) return FLOOR_Y;
  const h = height(x, z), i = targetAt(x, z);
  if (i < 0) return h;
  const t = TARGETS[i];
  const y = dishHeight(t, Math.sqrt((x - t.x) * (x - t.x) + (z - t.z) * (z - t.z)));
  return y > h ? y : h;
}

/*
  { y, n, kind, target }. The sloping skirt outside a dish counts as turf: only a ball on the dish itself scores.
*/
export function surface(x, z) {
  if (z > EDGE_Z) return { y: FLOOR_Y, n: [0, 1, 0], kind: 'floor', target: -1 };
  const h = height(x, z), i = targetAt(x, z);
  if (i < 0) return { y: h, n: normal(x, z), kind: 'turf', target: -1 };
  const t = TARGETS[i], a = x - t.x, b = z - t.z, rho = Math.sqrt(a * a + b * b), y = dishHeight(t, rho);
  if (y < h) return { y: h, n: normal(x, z), kind: 'turf', target: -1 };
  const e = .004, s = (dishHeight(t, rho + e) - dishHeight(t, Math.max(0, rho - e))) / (rho < e ? rho + e : 2 * e);
  const k = 1 / Math.sqrt(1 + s * s), u = rho > 1e-6 ? s * k / rho : 0;
  const on = rho <= t.r;
  return { y, n: [-a * u, k, -b * u], kind: on ? 'target' : 'turf', target: on ? i : -1 };
}

/*
  Nets as upright panels between two points on the plan. bottom and top are world heights.
  The last two close the narrow gap between the side nets and the end net, so no ball slips out of the corner.
*/
const net = (id, x0, d0, x1, d1, top) => ({ id, x0, d0, x1, d1, z0: -d0, z1: -d1, bottom: G0 - 1, top });
export const NETS = [
  net('left', -52.7, 14, -63.6, 234, G0 + 33),
  net('right', 52.7, 14, 63.6, 234, G0 + 33),
  net('end', -62, 240, 62, 240, G0 + 34),
  net('corner', -63.6, 234, -62, 240, G0 + 33),
  net('corner', 63.6, 234, 62, 240, G0 + 33),
];
