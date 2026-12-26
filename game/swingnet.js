/* A small network that watches the last two seconds of body tracking and says how sure it is that a golf swing has just met the ball (0..1).
   Learned from footage of real golfers, and of people doing 14 other sports. Plain maths, no page access.
   The sums are the same as in design/learn/model.py: change both or neither. */
const HZ = 30, N = 60, F = 22, C = 24, IDX = [0, 11, 12, 13, 14, 15, 16, 23, 24], SIZES = [F * C * 5, C, C * C * 5, C, C * C * 3, C, C * 5 * 24, 24, 24, 1];
const median = a => { const s = Float64Array.from(a).sort(), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2; };
const unpack = ([scale, b64]) => { const raw = atob(b64), b = new Uint8Array(raw.length); for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i); const v = new DataView(b.buffer); let at = 0; return SIZES.map((n, k) => { const o = new Float32Array(n); for (let i = 0; i < n; i++, at += 2) o[i] = v.getInt16(at, true) * scale[k]; return o; }); };
/* x is [channel][step] laid end to end */
function conv(x, cin, n, w, b, cout, k, stride) { const m = Math.floor((n - k) / stride) + 1, y = new Float32Array(cout * m); for (let o = 0; o < cout; o++) for (let i = 0; i < m; i++) { let s = b[o]; for (let c = 0; c < cin; c++) for (let j = 0, p = (o * cin + c) * k, q = c * n + i * stride; j < k; j++) s += w[p + j] * x[q + j]; y[o * m + i] = s > 0 ? s : 0; } return y; }

export class SwingNet {
  constructor(weights) { this.nets = weights.map(unpack); this.reset(); }
  reset() { this.q = []; this.p = 0; }
  /* one camera picture: seconds, landmarks (x, y 0..1), and how wide the picture is for its height. Returns the certainty. look = false: only remember it */
  push(t, lm, asp = 16 / 9, look = true) {
    const q = this.q; q.push({ t, v: IDX.map(i => [lm[i].x, lm[i].y, lm[i].visibility ?? 1]) }); while (q[0].t <= t - 2.6) q.shift(); if (!look || q.length < 4 || t - q[0].t < .35) return this.p = 0;
    const x = this.features(t, asp); let s = 0; for (const w of this.nets) s += this.run(x, w); return this.p = s / this.nets.length;
  }
  features(now, asp) {
    const q = this.q, P = new Float64Array(N * 27), x = new Float32Array(F * N); let j = 1;
    for (let i = 0; i < N; i++) { const g = now - (N - 1 - i) / HZ; while (j < q.length - 1 && q[j].t < g) j++; const a = q[j - 1], b = q[j], k = Math.max(0, Math.min(1, (g - a.t) / (b.t - a.t))); for (let m = 0; m < 9; m++) for (let c = 0; c < 3; c++) { let v = a.v[m][c] + (b.v[m][c] - a.v[m][c]) * k; if (c === 1) v = Math.min(v, 1.02); if (c === 0) v *= asp; P[i * 27 + m * 3 + c] = v; } }
    const sx = [], sy = [], span = []; for (let i = 0; i < N; i++) { const at = i * 27, X = (P[at + 3] + P[at + 6]) / 2, Y = (P[at + 4] + P[at + 7]) / 2; sx.push(X); sy.push(Y); span.push(Math.hypot((P[at + 21] + P[at + 24]) / 2 - X, (P[at + 22] + P[at + 25]) / 2 - Y)); }
    const T = Math.max(median(span), .04), mx = median(sx), my = median(sy), put = (c, i, v) => { x[c * N + i] = Math.max(-4, Math.min(4, v)); };
    for (let i = 0; i < N; i++) { const at = i * 27; for (let m = 0; m < 9; m++) { put(m * 2, i, (P[at + m * 3] - sx[i]) / T); put(m * 2 + 1, i, (P[at + m * 3 + 1] - sy[i]) / T); } put(18, i, (sx[i] - mx) / T); put(19, i, (sy[i] - my) / T); put(20, i, P[at + 17]); put(21, i, P[at + 20]); }
    return x;
  }
  run(x, [aw, ab, bw, bb, cw, cb, dw, db, ow, ob]) {
    let y = conv(x, F, N, aw, ab, C, 5, 2); y = conv(y, C, 28, bw, bb, C, 5, 2); y = conv(y, C, 12, cw, cb, C, 3, 2); let s = ob[0];
    for (let o = 0; o < 24; o++) { let v = db[o]; for (let i = 0; i < y.length; i++) v += dw[o * y.length + i] * y[i]; if (v > 0) s += ow[o] * v; } return 1 / (1 + Math.exp(-s));
  }
}
