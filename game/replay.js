/* Rebuilds a swing after it is over, from every camera picture before and after the hit. Nothing has to be guessed ahead, unlike the live view.
   The hands' height is turned into an angle round the shoulders. Before the ball it is minus, after it plus, so the whole swing is one smooth line through zero, and the crossing is the hit.
   Plain maths, no page access. Times are estimates as good as the camera's pictures. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
/* a curve through the points that never overshoots them */
export function curve(p) {
  const n = p.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) { if (!i || i === n - 1) { m.push(0); continue; } const a = d[i - 1], b = d[i]; if (a * b <= 0) { m.push(0); continue; } const h0 = p[i][0] - p[i - 1][0], h1 = p[i + 1][0] - p[i][0], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m.push((w1 + w2) / (w1 / a + w2 / b)); }
  return t => { if (t <= p[0][0]) return p[0][1]; if (t >= p[n - 1][0]) return p[n - 1][1]; let i = 0; while (t > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], s = (t - p[i][0]) / h, s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * m[i] + (3 * s2 - 2 * s3) * p[i + 1][1] + (s3 - s2) * h * m[i + 1]; };
}
/* a: [{ t, h }] the tracker's pictures. hit: about when the ball went (seconds). full: hand height of this player's own full swing. Returns null when there is too little to go on */
export function rebuild(a, hit, full = 1.25) {
  a = a.filter(q => q.t > hit - 4 && q.t < hit + 1.5).map(q => ({ t: q.t, h: q.h })); if (a.length < 9 || a[a.length - 1].t < hit + .25) return null;
  /* one picture that disagrees with both its neighbours, while they agree with each other, is a tracking slip */
  for (let i = 1; i < a.length - 1; i++) { const p = a[i - 1], q = a[i], n = a[i + 1], mid = p.h + (n.h - p.h) * (q.t - p.t) / (n.t - p.t); if (Math.abs(p.h - n.h) < .18 && Math.abs(q.h - mid) > .4 && Math.abs(q.t - hit) > .12) q.h = mid; }
  const near = a.filter(q => q.t > hit - .3 && q.t < hit + .22); if (!near.length) return null; const low = near.reduce((x, y) => y.h < x.h ? y : x), before = a.filter(q => q.t < low.t && q.t > low.t - 1.1); if (!before.length) return null;
  const top = before.reduce((x, y) => y.h > x.h ? y : x), ti = a.indexOf(top), li = a.indexOf(low); let si = ti; const line = low.h + (top.h - low.h) * .12; while (si > 0 && a[si - 1].t > top.t - 3 && a[si].h > line) si--;
  const rest = a.slice(Math.max(0, si - 8), si + 1), ground = Math.min(low.h, median(rest.map(q => q.h))), H = top.h - ground; if (H < .3 || li - ti < 1) return null;
  const big = Math.max(clamp(full, .6, 1.6), H * .97), bend = (h, F) => Math.acos(1 - 2 * clamp((h - ground) / F, 0, 1)) / Math.PI, after = a.slice(li).filter(q => q.t < low.t + 1.1), fin = after.reduce((x, y) => y.h > x.h ? y : x, low), fi = a.indexOf(fin);
  /* which side of the ball is the lowest picture on? The smoother line is the true one */
  const make = k => { const p = []; for (let i = Math.max(0, si - 1); i <= Math.max(fi, li + 1) && i < a.length; i++) p.push([a[i].t, i < k ? -160 * bend(a[i].h, big) : 130 * bend(a[i].h, big * 1.12)]); return p; };
  const rough = p => { let s = 0; for (let i = 1; i < p.length - 1; i++) if (Math.abs(p[i][0] - low.t) < .3) { const v0 = (p[i][1] - p[i - 1][1]) / (p[i][0] - p[i - 1][0]), v1 = (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]); s += (v1 - v0) ** 2; } return s; };
  const A = make(li), B = make(li + 1), P = rough(A) <= rough(B) ? A : B; if (P.length < 6) return null;
  /* slow parts are calmed; the fast ones are left alone. The hands only go down on the way down, and only up after it */
  const Q = P.map((q, i) => { if (!i || i === P.length - 1) return [...q]; const l = P[i - 1], r = P[i + 1], v = Math.abs((r[1] - l[1]) / (r[0] - l[0])); return [q[0], v < 160 ? (l[1] + 2 * q[1] + r[1]) / 4 : q[1]]; });
  Q[0][1] = 0; let best = Q.reduce((x, y) => y[1] < x[1] ? y : x), bi = Q.indexOf(best); for (let i = bi + 1; i < Q.length; i++) Q[i][1] = Math.max(Q[i][1], Q[i - 1][1]);
  const f = curve(Q), t0 = Q[0][0], t1 = Q[Q.length - 1][0]; let zero = low.t; for (let t = best[0]; t < t1; t += .002) if (f(t) >= 0) { zero = t; break; }
  /* the set-off: a line through the early part of the way up, carried back to the ball */
  const cross = v => { for (let t = t0; t < best[0]; t += .005) if (f(t) <= v) return t; return best[0]; }, s1 = cross(best[1] * .35), s2 = cross(best[1] * .7), start = clamp(s1 - (s2 - s1), t0, s1);
  /* a pause at the top is no part of the way down: hands that speed up evenly have done a fifth of the way after .447 of the time */
  let t8 = zero; for (let t = zero; t > best[0]; t -= .002) if (f(t) <= best[1] * .8) { t8 = t; break; } const down = clamp((zero - t8) / .553, .12, zero - best[0]), back = zero - down - start; if (down < .08 || back < .1) return null;
  return { at: f, from: Math.max(t0, start - .15), top: zero - down, hit: zero, to: t1, back, down, tempo: clamp(back / down, .5, 9), turn: best[1], finish: Q[Q.length - 1][1], pictures: a.filter(q => q.t > zero - down && q.t <= zero + .02).length };
}
