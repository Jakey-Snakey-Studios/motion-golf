/*
  Motion Golf: golf ball flight, bounce and roll. Pure maths, no three.js.

  FLIGHT
  Drag and lift depend on spin ratio S = (surface speed of the spin) / (air speed), as measured in
    P.W. Bearman and J.K. Harvey, "Golf Ball Aerodynamics", Aeronautical Quarterly 27 (1976), 112-122
    B. Lyu, J. Kensrud, L. Smith, T. Tosaya, "Aerodynamics of Golf Balls in Still Air", Proceedings 2(6) (2018), 238
      https://www.mdpi.com/2504-3900/2/6/238 (13 production balls, 18 to 91 m/s; lift curves over with spin,
      drag of a non-spinning ball about 0.2 at Re 1e5 and about 0.5 at Re 5e4; spin decay of 4% a second).
  The saturating curve shapes and their starting values come from divotmaker/dimple docs/AERO.md
    (https://github.com/divotmaker/dimple, MIT or Apache-2.0). The constants in AERO below are our own fit to the
    Trackman PGA Tour averages in tests/flight.mjs: carry, apex and landing angle, held close to those values.

  GROUND
  A ball hitting turf bounces as if off a plane tilted back towards it, and loses more speed the harder it lands:
    A.R. Penner, "The run of a golf ball", Canadian Journal of Physics 80 (2002) (tilted plane, restitution curve)
    Tilt angle as in dimple docs/AERO.md, there fitted to S. Biber et al., Sports Engineering 26:50 (2023).
  Friction then acts on the real contact point, spin included, which is why a wedge checks up and a driver runs.

  Axes: +x right, +y up, -z down the range. Metres, seconds, radians inside; degrees and rpm at the door.
*/
import { surface, surfaceY, NETS, EDGE_Z, FLOOR_Y, G0 } from './ground.js';

export const BALL = { mass: .04593, radius: .021335 };
export const MPH = .44704;
export const YARD = .9144;

const R = BALL.radius, GRAV = 9.81;
/* 25 C at sea level, the air Trackman normalises to */
const RHO = 1.184;
const K = .5 * RHO * Math.PI * R * R / BALL.mass;
const RPM = Math.PI / 30, DEG = Math.PI / 180;
const RE = 2 * R / 1.562e-5;

export const AERO = {
  cd0: .1202, cdSpin: 2.09, cdSat: .1295, cdRe: -.0474,
  clMax: .3678, clScale: .1583, clRe: -.0271,
  decay: .04,
};

/* rest: restitution scale, mu: sliding friction, tilt: how much the surface gives, roll: rolling resistance, plow: 1/s */
export const GROUND = {
  turf: { rest: 1, mu: .24, tilt: 1.05, roll: .0955, plow: .36 },
  target: { rest: 1, mu: .3, tilt: 1.1, roll: .085, plow: .36 },
  floor: { rest: 1.15, mu: .35, tilt: 0, roll: .07, plow: .15 },
  /* long grass beyond the nets and behind the building, where nobody sees the ball: it just stops */
  rough: { rest: .3, mu: .5, tilt: 1, roll: .9, plow: 3 },
};

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const num = (v, d) => Number.isFinite(v) ? v : d;
/* outside anything the player can see */
const wild = b => b[0] > 66 || b[0] < -66 || b[2] < -245 || b[2] > 8;

/* Drag and lift at an air speed (m/s) and spin (rad/s). */
export function coefficients(speed, spin, out = {}) {
  const v = speed > .01 ? speed : .01, S = Math.min(spin * R / v, 3), re = clamp(v * RE / 1.5e5 - 1, -.6, .6);
  /* below about Re 8e4 the dimples stop working and drag climbs towards 0.5 */
  const slow = 1 / (1 + Math.exp((v * RE - 6.2e4) / 7e3));
  const a = AERO;
  const cd = a.cd0 + a.cdSpin * S / (1 + S / a.cdSat) + a.cdRe * re;
  out.cd = cd + Math.max(0, .5 - cd) * slow;
  out.cl = a.clMax * (1 - Math.exp(-S / a.clScale)) * (1 + a.clRe * re);
  return out;
}

const C = {};
const A = new Float64Array(3);
function accel(vx, vy, vz, y, w, wind) {
  let ax = vx, az = vz;
  if (wind) {
    /* the wind given is the wind 10 m above the field; it is lighter near the grass */
    const k = Math.pow(clamp((y - G0) / 10, .05, 6), 1 / 7);
    ax -= wind[0] * k; az -= wind[1] * k;
  }
  const s = Math.sqrt(ax * ax + vy * vy + az * az), spin = w[3];
  A[0] = 0; A[1] = -GRAV; A[2] = 0;
  if (s < 1e-6) return;
  coefficients(s, spin, C);
  const d = K * C.cd * s;
  A[0] -= d * ax; A[1] -= d * vy; A[2] -= d * az;
  if (spin > .01) {
    const l = K * C.cl * s / spin;
    A[0] += l * (w[1] * az - w[2] * vy);
    A[1] += l * (w[2] * ax - w[0] * az);
    A[2] += l * (w[0] * vy - w[1] * ax);
  }
}

/* One RK4 step of free flight. b = [x,y,z,vx,vy,vz], w = spin [wx,wy,wz,|w|]. Writes into o. */
function fly(b, w, wind, h, o) {
  const x = b[0], y = b[1], z = b[2], vx = b[3], vy = b[4], vz = b[5], q = h / 2;
  accel(vx, vy, vz, y, w, wind);
  const a1 = A[0], b1 = A[1], c1 = A[2];
  const v2x = vx + q * a1, v2y = vy + q * b1, v2z = vz + q * c1;
  accel(v2x, v2y, v2z, y + q * vy, w, wind);
  const a2 = A[0], b2 = A[1], c2 = A[2];
  const v3x = vx + q * a2, v3y = vy + q * b2, v3z = vz + q * c2;
  accel(v3x, v3y, v3z, y + q * v2y, w, wind);
  const a3 = A[0], b3 = A[1], c3 = A[2];
  const v4x = vx + h * a3, v4y = vy + h * b3, v4z = vz + h * c3;
  accel(v4x, v4y, v4z, y + h * v3y, w, wind);
  const s = h / 6;
  o[0] = x + s * (vx + 2 * v2x + 2 * v3x + v4x);
  o[1] = y + s * (vy + 2 * v2y + 2 * v3y + v4y);
  o[2] = z + s * (vz + 2 * v2z + 2 * v3z + v4z);
  o[3] = vx + s * (a1 + 2 * a2 + 2 * a3 + A[0]);
  o[4] = vy + s * (b1 + 2 * b2 + 2 * b3 + A[1]);
  o[5] = vz + s * (c1 + 2 * c2 + 2 * c3 + A[2]);
}

function fade(w, h) {
  const k = Math.exp(-AERO.decay * h);
  w[0] *= k; w[1] *= k; w[2] *= k; w[3] *= k;
}
const spinSize = w => { w[3] = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]); };

/* Penner's restitution of turf against the speed into it. */
const restitution = v => v < 20 ? .51 - .0375 * v + .000903 * v * v : .12;

/* Bounce b, w off a surface with normal n made of material g. */
function bounce(b, w, n, g) {
  const vn = b[3] * n[0] + b[4] * n[1] + b[5] * n[2];
  if (vn >= 0) return;
  const tx = b[3] - vn * n[0], ty = b[4] - vn * n[1], tz = b[5] - vn * n[2];
  const vt = Math.hypot(tx, ty, tz);
  let nx = n[0], ny = n[1], nz = n[2];
  if (vt > 1e-6 && g.tilt > 0) {
    const land = Math.atan2(-vn, vt) / (20 * DEG), steep = 1 - Math.exp(-land * land * land);
    const beta = Math.min(g.tilt * Math.atan(vt / 50 * steep), Math.atan2(vt, -vn));
    const c = Math.cos(beta), s = Math.sin(beta) / vt;
    nx = nx * c - tx * s; ny = ny * c - ty * s; nz = nz * c - tz * s;
  }
  const into = -(b[3] * nx + b[4] * ny + b[5] * nz);
  if (into <= 0) return;
  const jn = (1 + Math.min(.8, restitution(into) * g.rest)) * into;
  /* slip of the contact point: v + w x (-R n), without the part along n */
  let ux = b[3] + into * nx - R * (w[1] * nz - w[2] * ny);
  let uy = b[4] + into * ny - R * (w[2] * nx - w[0] * nz);
  let uz = b[5] + into * nz - R * (w[0] * ny - w[1] * nx);
  const slip = Math.sqrt(ux * ux + uy * uy + uz * uz);
  /* solid sphere: friction needs 2/7 of the slip to grip, and can give no more than mu times the hit */
  const jt = Math.min(slip * 2 / 7, g.mu * jn), f = slip > 1e-9 ? -jt / slip : 0;
  ux *= f; uy *= f; uz *= f;
  b[3] += jn * nx + ux; b[4] += jn * ny + uy; b[5] += jn * nz + uz;
  /* spin change = (-R n) x J / (2/5 R^2) */
  const i = -2.5 / R;
  w[0] += i * (ny * uz - nz * uy); w[1] += i * (nz * ux - nx * uz); w[2] += i * (nx * uy - ny * ux);
  /* turf scrubs the spin about the upright axis */
  const p = .4 * (w[0] * n[0] + w[1] * n[1] + w[2] * n[2]);
  w[0] -= p * n[0]; w[1] -= p * n[1]; w[2] -= p * n[2];
  spinSize(w);
}

/* Where the segment a -> b first crosses a net: { k, x, y, z, nx, nz } (normal facing the ball) or null. */
function hitNet(a, b) {
  let best = null;
  for (let i = 0; i < NETS.length; i++) {
    const N = NETS[i], ex = N.x1 - N.x0, ez = N.z1 - N.z0;
    const sa = (a[0] - N.x0) * ez - (a[2] - N.z0) * ex, sb = (b[0] - N.x0) * ez - (b[2] - N.z0) * ex;
    if ((sa > 0) === (sb > 0)) continue;
    const k = sa / (sa - sb), x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k;
    const L = ex * ex + ez * ez, u = ((x - N.x0) * ex + (z - N.z0) * ez) / L;
    if (u < 0 || u > 1 || y < N.bottom || y > N.top || (best && best.k <= k)) continue;
    const m = (sa > 0 ? 1 : -1) / Math.sqrt(L);
    best = { k, x, y, z, nx: ez * m, nz: -ex * m };
  }
  return best;
}

/* The rest of a flight over endless flat ground at launch height: what a launch monitor would report. */
function flatCarry(b0, w0, wind, h, yRef) {
  const w = w0.slice();
  let b = b0.slice(), o = new Float64Array(6), t = 0;
  while (t < 30) {
    fly(b, w, wind, h, o); fade(w, h); t += h;
    if (o[1] <= yRef && o[4] < 0) {
      const k = clamp((b[1] - yRef) / (b[1] - o[1] || 1), 0, 1), m = i => b[i] + (o[i] - b[i]) * k;
      return { x: m(0), z: m(2), t: t - h + h * k, vx: m(3), vy: m(4), vz: m(5) };
    }
    const s = b; b = o; o = s;
  }
  return { x: b[0], z: b[2], t, vx: b[3], vy: b[4], vz: b[5] };
}

/*
  Hit a ball. Extra fields beyond PLAN.md: landAngle (degrees, at the flat carry), carryTime, carrySide (metres right
  of target at the flat carry), startSpeed, target (index of the dish it rests on, or -1); land also has speed and angle.
  `flat: true` swaps the range for level turf 0.1 m below the ball and no nets (used by the tests); `dt` sets the step.
  apex is measured from the launch height, as launch monitors do. offline is where the ball rests, + = right.
*/
export function simulate(opt = {}) {
  const speed = clamp(num(opt.speed, 0), 0, 130), vla = clamp(num(opt.vla, 0), -20, 89) * DEG, hla = clamp(num(opt.hla, 0), -180, 180) * DEG;
  const back = clamp(num(opt.back, 0), -20000, 20000) * RPM, side = clamp(num(opt.side, 0), -20000, 20000) * RPM;
  const from = opt.from || [0, .1, -.15], flat = !!opt.flat;
  const x0 = num(from[0], 0), y0 = num(from[1], .1), z0 = num(from[2], -.15);
  const wx = clamp(num(opt.wind && opt.wind.x, 0), -40, 40), wz = clamp(num(opt.wind && opt.wind.z, 0), -40, 40);
  const wind = wx || wz ? [wx, wz] : null;
  const H = clamp(num(opt.dt, 1 / 240), 1 / 4000, 1 / 60);
  const sh = Math.sin(hla), ch = Math.cos(hla), sv = Math.sin(vla), cv = Math.cos(vla);

  let b = Float64Array.of(x0, y0, z0, speed * cv * sh, speed * sv, -speed * cv * ch);
  let o = new Float64Array(6);
  /* backspin turns about the axis to the player's right; sidespin about the axis square to that and to the flight */
  const w = Float64Array.of(back * ch + side * sv * sh, -side * cv, back * sh - side * sv * ch, 0);
  spinSize(w);

  const flatY = y0 - .1 - R;
  const flatGround = { y: flatY, n: [0, 1, 0], kind: 'turf', target: -1 };
  const ground = flat ? () => flatGround : surface;
  const groundY = flat ? () => flatY : surfaceY;

  const path = [0, x0, y0, z0], events = [];
  let t = 0, saved = 0, apex = 0, land = null, carry = null, lastTarget = -1, rolling = false, still = 0, s = null;
  const save = () => { if (t > saved) { path.push(t, b[0], b[1], b[2]); saved = t; } };
  const event = (type, v, target = -1) => { events.push({ t, type, x: b[0], y: b[1], z: b[2], speed: v, target }); };
  const pace = () => Math.sqrt(b[3] * b[3] + b[4] * b[4] + b[5] * b[5]);
  const report = c => {
    /* a ball that never rises above launch height has no carry, however far below the tee it lands */
    if (!(apex > 0)) c = { ...c, x: x0, z: z0, t: 0 };
    const dx = c.x - x0, dz = c.z - z0;
    carry = {
      dist: Math.hypot(dx, dz), side: dx, time: c.t, curve: dx * ch + dz * sh,
      angle: Math.atan2(-c.vy, Math.hypot(c.vx, c.vz)) / DEG,
    };
  };
  /* a net cuts the flight short, so work out the carry it would have had */
  const wouldCarry = () => {
    if (carry) return;
    const c = flatCarry(b, w, wind, H, y0);
    c.t += t; report(c);
  };
  const touch = (q, v) => {
    if (q.target >= 0 && q.target !== lastTarget) event('target', v, q.target);
    lastTarget = q.target;
  };

  while (t < 60) {
    if (!rolling) {
      const near = b[1] - (b[2] > EDGE_Z - 1 ? FLOOR_Y : G0) < 3.5;
      let h = near ? H / 2 : H, hit = 0, net = null;
      fly(b, w, wind, h, o);
      if ((near || flat || o[1] < 3 || wild(o)) && o[1] <= groundY(o[0], o[2]) + R) hit = 1;
      if (!flat) {
        /* only a ball coming back from the field can meet the face of the building */
        if (o[2] > EDGE_Z && b[2] <= EDGE_Z && b[1] < FLOOR_Y) hit = 3;
      }
      if (hit === 1 && b[1] <= groundY(b[0], b[2]) + R) {
        /* already touching and on its way up: let it leave, sliding over any slope that rises faster than it does */
        const q = ground(b[0], b[2]).n;
        if (b[3] * q[0] + b[4] * q[1] + b[5] * q[2] > 1e-6) { o[1] = Math.max(o[1], groundY(o[0], o[2]) + R + 1e-6); hit = 0; }
      }
      if (hit === 1) {
        /* find the moment of contact, so the bounce does not depend on the step */
        let lo = 0, hi = b[1] <= groundY(b[0], b[2]) + R ? 0 : h;
        for (let i = 0; i < 16 && hi > 0; i++) {
          const m = (lo + hi) / 2;
          fly(b, w, wind, m, o);
          if (o[1] <= groundY(o[0], o[2]) + R) hi = m; else lo = m;
        }
        h = hi;
        if (h > 0) fly(b, w, wind, h, o); else o.set(b);
      } else if (hit) {
        h *= clamp((EDGE_Z - b[2]) / (o[2] - b[2] || 1), 0, 1);
        fly(b, w, wind, h, o);
      }
      /* looked for after the ground is found: a ball landing just past the foot of a net still has to get through it */
      if (!flat && hit !== 3 && o[2] < -13 && (net = hitNet(b, o))) {
        hit = 2; h *= net.k;
        fly(b, w, wind, h, o);
        /* rest it against its own side of the net: the path curves, so stopping on the line could leave it beyond */
        o[0] = net.x + net.nx * R; o[1] = net.y; o[2] = net.z + net.nz * R;
      }
      if (!carry && b[1] > y0 && o[1] <= y0 && o[4] < 0) {
        const k = (b[1] - y0) / (b[1] - o[1]), m = i => b[i] + (o[i] - b[i]) * k;
        report({ x: m(0), z: m(2), t: t + h * k, vx: m(3), vy: m(4), vz: m(5) });
      }
      const u = b; b = o; o = u;
      fade(w, h); t += h;
      if (b[1] - y0 > apex) apex = b[1] - y0;
      if (!hit) { if (t - saved >= 1 / 60 - 1e-9) save(); continue; }
      const v = pace();
      if (hit === 2) {
        wouldCarry(); save(); event('net', v);
        /* a slack net swallows nearly everything and the ball drops down it */
        const vn = b[3] * net.nx + b[5] * net.nz;
        b[3] = (b[3] - vn * net.nx) * .08 - vn * .1 * net.nx; b[5] = (b[5] - vn * net.nz) * .08 - vn * .1 * net.nz; b[4] *= .35;
        w[0] *= .2; w[1] *= .2; w[2] *= .2; w[3] *= .2;
        continue;
      }
      if (hit === 3) {
        b[2] = EDGE_Z - .001; save(); event('bounce', v);
        b[5] = -Math.abs(b[5]) * .45; b[3] *= .8; b[4] *= .8;
        continue;
      }
      /* the ground */
      s = ground(b[0], b[2]);
      b[1] = s.y + R;
      if (!carry) report({ x: b[0], z: b[2], t, vx: b[3], vy: b[4], vz: b[5] });
      if (!land && s.kind !== 'floor') land = { t, x: b[0], y: b[1], z: b[2], speed: v, angle: Math.atan2(-b[4], Math.hypot(b[3], b[5])) / DEG };
      const vn = -(b[3] * s.n[0] + b[4] * s.n[1] + b[5] * s.n[2]);
      save();
      if (vn > .12) event('bounce', v, s.target);
      touch(s, v);
      bounce(b, w, s.n, !flat && wild(b) ? GROUND.rough : GROUND[s.kind]);
      const up = b[3] * s.n[0] + b[4] * s.n[1] + b[5] * s.n[2];
      /* a hop under about 5 mm is not worth drawing: from here it rolls */
      if (up < .32) {
        b[3] -= up * s.n[0]; b[4] -= up * s.n[1]; b[5] -= up * s.n[2];
        rolling = true; still = 0;
        event('roll', pace(), s.target);
      }
      continue;
    }

    /* on the ground: skidding until the spin matches, then rolling to a stop */
    const h = H / 2, g = !flat && wild(b) ? GROUND.rough : GROUND[s.kind], n = s.n, press = GRAV * n[1];
    const ax = press * n[0], ay = press * n[1] - GRAV, az = press * n[2], v = pace();
    let ux = b[3] - R * (w[1] * n[2] - w[2] * n[1]), uy = b[4] - R * (w[2] * n[0] - w[0] * n[2]), uz = b[5] - R * (w[0] * n[1] - w[1] * n[0]);
    const slip = Math.sqrt(ux * ux + uy * uy + uz * uz), grip = g.mu * press * h, skid = slip * 2 / 7 > grip;
    /* friction pulls the contact point to a standstill: 2/7 of the slip changes the ball's speed, the rest its spin */
    const j = slip > 1e-9 ? -Math.min(slip * 2 / 7, grip) / slip : 0, i = -2.5 / R;
    ux *= j; uy *= j; uz *= j;
    w[0] += i * (n[1] * uz - n[2] * uy); w[1] += i * (n[2] * ux - n[0] * uz); w[2] += i * (n[0] * uy - n[1] * ux);
    b[3] += ux + ax * h; b[4] += uy + ay * h; b[5] += uz + az * h;
    const hold = g.roll * press, v1 = pace(), brake = (hold + g.plow * v1) * h;
    if (v1 <= brake && !skid && ax * ax + ay * ay + az * az <= hold * hold) break;
    const k = v1 > brake ? 1 - brake / v1 : 0;
    b[3] *= k; b[4] *= k; b[5] *= k;
    if (!skid) { w[0] *= k; w[1] *= k; w[2] *= k; }
    const spun = Math.exp(-2 * h) - 1, wn = (w[0] * n[0] + w[1] * n[1] + w[2] * n[2]) * spun;
    w[0] += wn * n[0]; w[1] += wn * n[1]; w[2] += wn * n[2];
    spinSize(w);
    o[0] = b[0] + b[3] * h; o[1] = b[1] + b[4] * h; o[2] = b[2] + b[5] * h;
    t += h;
    if (!flat) {
      const net = o[2] < -13 ? hitNet(b, o) : null;
      if (net) {
        event('net', v);
        const vn = b[3] * net.nx + b[5] * net.nz;
        b[3] = (b[3] - vn * net.nx) * .5 - vn * .1 * net.nx; b[5] = (b[5] - vn * net.nz) * .5 - vn * .1 * net.nz;
        w[0] *= .1; w[1] *= .1; w[2] *= .1; w[3] *= .1;
        continue;
      }
      if (o[2] > EDGE_Z && b[2] <= EDGE_Z && b[1] < FLOOR_Y) {
        b[5] = -Math.abs(b[5]) * .4; w[0] *= -.4; w[2] *= .4;
        continue;
      }
    }
    b[0] = o[0]; b[1] = o[1]; b[2] = o[2];
    const q = ground(b[0], b[2]), gap = b[1] - q.y - R;
    s = q;
    if (gap > .002) {
      /* over an edge, or off the top of a ring */
      rolling = false;
    } else {
      b[1] = q.y + R;
      const into = b[3] * q.n[0] + b[4] * q.n[1] + b[5] * q.n[2];
      b[3] -= into * q.n[0]; b[4] -= into * q.n[1]; b[5] -= into * q.n[2];
      touch(s, v);
      /* a ball rocking in a hollow has stopped as far as anyone can see */
      still = v < .05 ? still + h : 0;
      if (still > .5) break;
    }
    if (t - saved >= 1 / 60 - 1e-9) save();
  }
  save();
  /* a ball that never left the tee floor lands where it stops */
  if (!land) land = { t, x: b[0], y: b[1], z: b[2], speed: 0, angle: 0 };
  if (!carry) report({ x: b[0], z: b[2], t, vx: 0, vy: 0, vz: 0 });
  const target = s ? s.target : -1;
  event('stop', 0, target);
  return {
    path: Float32Array.from(path), n: path.length / 4, land, events,
    carry: carry.dist, total: Math.hypot(b[0] - x0, b[2] - z0), offline: b[0] - x0, apex, time: t, curve: carry.curve,
    landAngle: carry.angle, carryTime: carry.time, carrySide: carry.side, startSpeed: speed, target,
  };
}

/* Ball position at time t, clamped to both ends. Pass `out` to avoid making a new array every frame. */
export function at(shot, t, out = [0, 0, 0]) {
  const p = shot.path, last = shot.n - 1;
  let lo = 0, hi = last;
  if (!(t > p[0])) hi = 0;
  else if (t >= p[last * 4]) lo = last;
  else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m * 4] <= t) lo = m; else hi = m; }
  const a = lo * 4, c = hi * 4, w = p[c] - p[a], k = w > 1e-9 ? (t - p[a]) / w : 0;
  out[0] = p[a + 1] + (p[c + 1] - p[a + 1]) * k;
  out[1] = p[a + 2] + (p[c + 2] - p[a + 2]) * k;
  out[2] = p[a + 3] + (p[c + 3] - p[a + 3]) * k;
  return out;
}
