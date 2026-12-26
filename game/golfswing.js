/* Reads a golf swing from body tracking (MediaPipe Pose), with the player facing the camera or side-on to it.
   Plain maths, no page access. Tested in tests/swing.mjs with made-up golfers from tests/fakeplayer.mjs.

   How it works: when the hands are together, low and still, the reader notes where the shoulders and hands are and
   builds a frame from them: T points at the target (the lead shoulder), A points from the shoulders to the hands.
   From then on the swing is one number, the angle of the hands around the shoulders: 0 at address, negative going
   back, 0 again at the ball. It fires once, by itself, as the hands come through the bottom at speed.
   Standing close (about 1.2 m, waist up) the hands at the ball are below the picture, and the tracker only guesses where they
   are. Those guesses are never used: the frame comes from the shoulders alone ("near"), the swing starts when the hands
   come into view on the way back, and it lands on time after they leave the picture on the way down.
   The tracker's depth is not to be trusted (measured with the real tracker, tests/tracked.json): it puts the hidden hand up to
   .9 m from the other, runs backwards side-on, and swaps the shoulders. So the hands' distance is taken from the picture,
   a player seen from the front is taken to face the screen, and side-on the angle comes from the height of the hands.
   The camera can't see the club, so speed, tempo and path are estimates made from the hands, and face is always null.

   Swing: { power, path, face: null, tempo, back and down (seconds), source: 'cam', t (time of impact), speed (hands, m/s), turn (degrees taken back),
            view: 'front' | 'side', sure: 0..1 (how much of the fast part was really seen) } */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), DEG = 180 / Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const median = a => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
/* the rules, in metres, seconds and degrees */
const R = {
  still: .4, apart: .3, low: .27, reach: .36, wobble: .075,
  back: 42, wide: .42, slowest: 2.3, through: .25, downMin: .09, downMax: .8, backMin: .2, backMax: 4,
  impact: 5, lost: .45, finish: .9, usual: { front: 4.6, side: 5, near: 5 },
  nearBack: 70, gone: .3,
};
/* The top and the start are flat and noisy, so they are worked out from two marks each, as shares of the full turn:
   the top from 90% and 50% on the way down, the start from a line through the way back,
   carried on to START of the turn beyond address. SHY is how far the hands' line at the
   ball reads to the right because the lead shoulder is still turning, in degrees. DRIFT: metres in .2 s that still count as
   standing still. All set from the made-up golfers in tests/ */
const DRIFT = .02, TOP = .75, START = { front: .35, side: .42 }, SHY = { front: 3.8, side: 4.1 };

export class GolfSwing {
  constructor({ hand = 'right', onState, onSwing } = {}) {
    this.hand = hand; this.onState = onState; this.onSwing = onSwing;
    this.known = { front: [], side: [], near: [] };
    this.reset();
  }
  reset() {
    this.buf = []; this.body = []; this.pre = []; this.f = this.sw = this.last = null;
    this.firedAt = this.wrong = this.no = this.sayT = -9; this.say = ''; this.finish = this.phi = 0; this.view = 'front';
    this.set('idle');
  }
  set(s) { if (s === this.state) return; this.state = s; this.onState?.(s); }

  /* ---- what the player's own full swing looks like ---- */
  usual(view = this.view) {
    const full = this.fulls(this.known[view]), n = full.length * 1.5;
    return (R.usual[view] + median(full) * n) / (1 + n);
  }
  /* a full swing is a long one, for this player: someone with a low ceiling still has a full swing */
  fulls(a) { const far = clamp(.8 * Math.max(0, ...a.map(s => s.turn)), 80, 105); return a.filter(s => s.turn >= far).map(s => s.speed); }
  /* every body and camera angle reads a little to one side. A quarter of the player's usual reading is taken off, 5 degrees at most:
     that cancels a crooked view, and somebody who really swings across the ball still sees it */
  habit(view) { const a = this.known[view].map(s => s.line), n = a.length; return n ? clamp(median(a) / 4 * n / (n + 4), -5, 5) : 0; }
  toJSON() { return { v: 2, front: this.known.front, side: this.known.side, near: this.known.near }; }
  calibrate(j) {
    /* version 1 learned from hands that were only guessed */
    if (j?.v === 1) j = null;
    for (const v of ['front', 'side', 'near']) this.known[v] = (Array.isArray(j?.[v]) ? j[v] : [])
      .filter(s => s && s.speed > 1 && s.speed < 25 && s.turn > 0 && s.turn < 260).map(s => ({ speed: +s.speed, turn: +s.turn, line: clamp(+s.line || 0, -20, 20) })).slice(-16);
    return this;
  }

  /* ---- for the drawn club ----
     k runs 0..1 inside each phase: back 0 address to 1 top, down 0 top to 1 ball, through 0 ball to 1 finish.
     angle is the hands' angle from address in degrees, negative on the way back */
  get pose() {
    const s = this.state, phase = s === 'top' ? 'back' : s === 'impact' ? 'through' : s === 'address' ? 'idle' : s;
    const turn = this.sw ? Math.max(30, -this.sw.min) : 120;
    const k = phase === 'back' ? clamp(-this.phi / 150, 0, 1) : phase === 'down' ? clamp(1 + this.phi / turn, 0, 1) : phase === 'through' ? this.finish : 0;
    return { phase, k, angle: phase === 'idle' ? 0 : this.phi, ready: s === 'address', view: this.view };
  }
  get hint() { return this.say; }
  /* a sentence stays up for half a second at least, so it never flickers */
  tell(s, t) { if (s === this.say || s && this.say && t - this.sayT < .5) return; this.say = s; this.sayT = t; }

  /* one camera picture. Send { t } alone when nobody was found: it lets a swing finish on time when the tracker blinks */
  push(sample) {
    const t = sample?.t; if (!(t >= 0)) return;
    /* a camera that was unplugged and came back starts its clock again */
    if (this.last && t < this.last.t - .5) this.reset();
    if (this.last && t <= this.last.t) return;
    const s = this.read(sample); if (!s) return this.blind(t);
    if (this.last && this.state !== 'idle' && t - this.last.t > (this.state === 'down' || this.state === 'top' ? .6 : R.lost)) this.drop();
    /* the body jumped sideways between two pictures: that is somebody else, not this swing */
    if (this.last && this.sw && this.state !== 'impact' && this.state !== 'through' && Math.hypot(s.cx - this.last.cx, s.cy - this.last.cy) > .09 + .4 * (s.t - this.last.t)) this.drop();
    this.last = s; this.steady(s);
    if (!s.hand) { this.unseen(s); return this.advise(s, sample); }
    /* a hand that drifted or waggled a little and then stopped is simply at address again */
    if (this.state === 'idle' || this.state === 'address' || this.state !== 'through' && this.state !== 'impact' && this.phi > (this.view === 'side' ? -45 : -32)) this.settle(s); else this.buf = [];
    if (this.f && this.state !== 'idle') this.follow(s);
    this.advise(s, sample);
  }
  /* landmarks to the few numbers the swing needs */
  read({ t, wl, lm }) {
    if (!wl || !lm || !wl[16] || !lm[16]) return null;
    /* a wrist outside the picture is a guess, however sure the tracker says it is */
    const inside = i => lm[i].y < ((lm[i].visibility ?? 1) < .5 ? .94 : .99) && lm[i].y > -.12 && lm[i].x > -.08 && lm[i].x < 1.08, il = inside(15), ir = inside(16);
    const vis = i => (i === 15 && !il || i === 16 && !ir) ? 0 : lm[i].visibility ?? 1, P = i => [wl[i].x, -wl[i].y, wl[i].z];
    const a = P(11), b = P(12), l = P(15), r = P(16); if (![...a, ...b, ...l, ...r].every(Number.isFinite)) return null;
    /* both hands hold one club, so the hand that is seen better counts for more */
    const kl = il || !ir ? vis(15) ** 2 + .02 : 0, kr = ir || !il ? vis(16) ** 2 + .02 : 0, h = [0, 1, 2].map(i => (l[i] * kl + r[i] * kr) / (kl + kr) - (a[i] + b[i]) / 2);
    const line = [a[0] - b[0], a[2] - b[2]], two = il && ir && Math.min(vis(15), vis(16)) > .4;
    return {
      t, h, line, hand: il || ir, pair: il && ir, close: !!lm[24] && Math.min(lm[23].y, lm[24].y) > .97, two, apart: two ? Math.hypot(l[0] - r[0], l[1] - r[1]) : .12,
      both: Math.min(vis(15), vis(16)), seen: Math.max(vis(15), vis(16)), sh: Math.min(vis(11), vis(12)), cx: (lm[11].x + lm[12].x) / 2, cy: (lm[11].y + lm[12].y) / 2,
    };
  }

  /* ---- address ---- */
  settle(s) {
    const B = this.buf; B.push(s); while (B.length > 2 && B[1].t <= s.t - R.still) B.shift();
    const n = B.length; if (n < 5 || s.t - B[0].t < R.still * .93) return;
    const ok = B.filter(q => q.apart < R.apart && q.h[1] < -R.low && Math.hypot(...q.h) > R.reach && q.seen > .35).length;
    /* the spread ignores the odd wild point */
    const spread = f => { const a = B.map(f).sort((p, q) => p - q), cut = n > 9 ? 1 : 0; return a[n - 1 - cut] - a[cut]; };
    const still = spread(q => q.h[0]) < R.wobble && spread(q => q.h[1]) < R.wobble && spread(q => q.h[2]) < R.wobble * 2.4 && spread(q => q.cx) < .035 && spread(q => q.cy) < .035;
    /* side-on, a slow start back is mostly depth and hides in the noise: a steady drift is not standing still */
    const half = n >> 1, drift = Math.max(...[0, 1, 2].map(i => Math.abs(median(B.slice(half).map(q => q.h[i])) - median(B.slice(0, half).map(q => q.h[i])))));
    if (ok >= n * .85 && still && drift < DRIFT && this.ahead(B)) { this.frame(B); this.set('address'); }
  }
  /* the shoulders alone, still for a moment: enough to start from when the hands are out of sight, or never quite stop moving */
  steady(s) {
    const B = this.body; B.push(s); while (B.length > 2 && B[1].t <= s.t - .8) B.shift();
    if (this.state !== 'idle' || s.t - this.firedAt < R.finish) return;
    const N = B.filter(q => q.t > s.t - .45), out = N.filter(q => !q.pair).length, fine = q => q.close && !(q.hand && q.h[1] > -R.low) || !q.pair && !(q.hand && q.h[1] > -R.low) || q.apart < R.apart && q.h[1] < -R.low, wide = (A, f) => { const a = A.map(f).sort((p, q) => p - q), c = Math.floor(a.length / 8); return a[a.length - 1 - c] - a[c]; };
    const calm = A => A.length >= 4 && s.t - A[0].t > .33 && wide(A, q => q.cx) < .05 && wide(A, q => q.cy) < .05 && A.every(q => q.sh > .4) && A.filter(fine).length >= A.length * .85;
    if ((out >= N.length * .25 || s.close) && calm(N)) { this.frame(N, true); this.set('address'); }
    else if (s.t - B[0].t > .7 && calm(B) && this.ahead(B)) { this.frame(B, out > 0); this.set('address'); }
  }
  /* side-on, arms hanging at the sides look like two hands on a club: at the ball the hands are in front of the body */
  ahead(B) { const m = f => median(B.map(f)); return m(q => Math.abs(q.line[1])) <= m(q => Math.abs(q.line[0])) || Math.abs(m(q => q.h[0])) > .07; }
  /* a person is there but their hands are out of the picture */
  unseen(s) {
    const w = this.sw, t = s.t; this.buf = [];
    if (this.state === 'impact' || this.state === 'through') { if (t - this.firedAt > .03) this.set('through'); this.finish = Math.max(this.finish, clamp((t - this.firedAt) / R.finish, 0, 1)); if (t - this.firedAt > R.finish) this.drop(); return; }
    if (this.state === 'address') { this.phi = 0; if (Math.abs(s.cx - this.f.cx) > .1) this.drop(); return; }
    if (!w) return;
    const q = w.a[w.a.length - 1], gap = t - q.t;
    /* the first picture without them: on the way down they must have gone out about where they came in, which gives their speed even when the camera is slow */
    if (w.out === undefined) { const door = clamp(w.a[0].phi, -75, -25); w.out = Math.max(w.v, q.phi < door && gap < .2 ? (door - q.phi) / Math.max(.02, gap) : 0); w.fast = w.min < -R.nearBack && w.out > 260 && (q.phi > w.min + 8 || gap < .2); }
    if (w.fast && this.state !== 'down') this.set('down');
    if (w.fast) { const phi = q.phi + w.out * gap; this.phi = Math.min(phi, R.impact); if (phi >= R.impact) this.arrive(this.guess(q, w.out, t), t); }
    else if (gap > (w.min < -100 ? .6 : R.gone)) { this.sw = null; this.pre = []; this.phi = 0; this.set('address'); }
  }
  frame(B, near = false) {
    const avg = f => B.reduce((a, q) => a + f(q), 0) / B.length;
    let x = median(B.map(q => Math.abs(q.line[0]))), z = median(B.map(q => q.line[1])); const wide = median(B.map(q => Math.abs(q.line[1])));
    if (wide > x) { x = median(B.map(q => q.line[0])); z = Math.sign(z || 1) * wide; }
    if (this.hand === 'left') { x = -x; z = -z; }
    /* depth is the camera's weak side, and people mostly stand square to it: lean the line half way to square */
    const raw = Math.atan2(z, x), sq = Math.round(raw / (Math.PI / 2)) * Math.PI / 2, yaw = sq + (raw - sq) * .5;
    const T = [Math.cos(yaw), 0, Math.sin(yaw)], F = this.hand === 'left' ? [-T[2], 0, T[0]] : [T[2], 0, -T[0]];
    this.view = Math.abs(Math.sin(sq)) > .5 ? 'side' : 'front';
    const h = near ? [F[0] * .2, -.5, F[2] * .2] : [0, 1, 2].map(i => median(B.map(q => q.h[i]))), f = clamp(dot(h, F), 0, .45), u = Math.min(-.2, h[1]), L = Math.hypot(f, u);
    /* A is straight down and a little forward; along the target line the hands may start a touch off centre */
    this.f = { T, F, A: [F[0] * f / L, u / L, F[2] * f / L], L: Math.max(.42, L), off: clamp(dot(h, T), -.15, .15), tilt: f / u, cx: avg(q => q.cx), near, low: near ? .5 : clamp(-median(B.map(q => q.h[1])), .36, .75) };
    this.sw = null; this.phi = 0;
  }

  /* ---- the swing itself ---- */
  follow(s) {
    const f = this.f, w = this.sw, q = w?.a[w.a.length - 1], x = dot(s.h, f.T) - f.off, y = dot(s.h, f.A);
    let phi = Math.atan2(x, y) * DEG; const tall = this.view === 'side';
    if (tall) phi = this.state === 'impact' || this.state === 'through' ? Math.acos(clamp(-s.h[1] / f.low, -1, 1)) * DEG : -Math.acos(clamp(-s.h[1] / f.low + .03, -1, 1)) * DEG;
    /* keep the angle continuous, also across lost pictures */
    if (q && !tall) { const guess = q.phi + clamp(w.v * (s.t - q.t), -120, 200); while (phi - guess > 180) phi -= 360; while (phi - guess < -180) phi += 360; }
    const p = tall ? { t: s.t, phi, x: f.L * Math.sin(phi / DEG), y: f.L * Math.cos(phi / DEG), l: f.L * Math.sin(phi / DEG), f: dot(s.h, f.F), u: s.h[1], r: f.L } : { t: s.t, phi, x, y, l: x, f: dot(s.h, f.F), u: s.h[1], r: Math.hypot(x, y) }; Object.assign(p, { pair: s.two, apart: s.apart, both: s.two ? s.both : 0 });
    this.phi = phi; if (w) w.out = undefined;
    if (this.state === 'address') {
      this.pre.push(p); while (this.pre[0].t < s.t - .7) this.pre.shift();
      if (Math.abs(s.cx - f.cx) > .13) this.drop();
      else if (phi < (tall ? -32 : -15)) { if (s.t - this.no < .8) return; this.sw = { a: this.pre, min: phi, minT: s.t, v: 0 }; this.pre = []; this.set('back'); }
      else if (phi > 60 && p.apart < R.apart) { this.wrong = s.t; this.drop(); }
      return;
    }
    if (this.state === 'impact' || this.state === 'through') {
      if (s.t - this.firedAt > .03) this.set('through');
      this.finish = Math.max(this.finish, clamp(phi / 130, 0, 1), clamp((s.t - this.firedAt) / R.finish, 0, 1));
      if (s.t - this.firedAt > R.finish) this.drop();
      return;
    }
    const a = w.a; a.push(p);
    /* speed of the angle over the last 60 ms or so */
    let i = a.length - 2; while (i > 0 && s.t - a[i].t < .055) i--;
    w.v = i >= 0 ? (phi - a[i].phi) / (s.t - a[i].t) : 0;
    if (phi < w.min) { w.min = phi; w.minT = s.t; if (this.state !== 'back') this.set('back'); }
    /* two hands that really come apart end the swing; one blurred picture does not */
    const late = a.filter(o => o.t > s.t - .4 && o.both > .45);
    if (late.length >= 5 && median(late.map(o => o.apart)) > .5 || s.t - a[0].t > R.backMax + 1) return this.drop();
    if (this.state !== 'down' && w.min > -(tall ? 60 : R.back) && phi > (tall ? -25 : -9) && w.v > 0) { this.sw = null; this.pre = [p]; this.set('address'); return; }
    if (this.state === 'back' && (Math.abs(w.v) < 40 && phi < -35 || phi > w.min + 7)) this.set('top');
    if (this.state === 'top' && phi > w.min + 12 && w.v > 110) this.set('down');
    /* side-on the angle can't be read near the ball: carry on at the same speed for the last bit */
    if (tall) { if (phi > -38 && w.v > 0) this.arrive(this.guess(p, Math.max(w.v, 60), s.t + (R.impact - phi) / Math.max(w.v, 60)), s.t); }
    else if (phi >= R.impact - Math.max(0, w.v) * .004) this.arrive(p, s.t);
  }
  /* nobody in the picture: if the hands were on their way down, the swing still lands when it should */
  blind(t) {
    const w = this.sw, q = w?.a[w.a.length - 1], gone = this.last ? t - this.last.t : 9;
    if (this.state === 'down' && q.phi > -100 && w.v > 250 && q.phi + w.v * (t - q.t) >= R.impact) this.arrive(this.guess(q, w.v, t), t);
    else if (gone > .6 && this.state !== 'idle') this.drop();
    if (this.state === 'idle' && gone > .6) this.tell('Stand Where The Camera Can See You', t);
  }
  /* where the hands must be by now, carrying on round at the same speed */
  guess(q, v, t) { const phi = q.phi + v * (t - q.t), r = this.f.L; return { ...q, t, phi, r, x: r * Math.sin(phi / DEG), y: r * Math.cos(phi / DEG), ghost: true }; }
  drop() { this.sw = this.f = null; this.buf = []; this.pre = []; this.finish = this.phi = 0; this.set('idle'); }

  /* the hands are back at the bottom: a real swing, or just hands coming down? */
  arrive(p, now) {
    const w = this.sw, L = this.f.L, a = w.a, lo = Math.max(0, a.findIndex(o => o.t === w.minT)), min = w.min; if (p.ghost) a.push(p);
    /* the moment the angle passes a mark, between pictures: the last time before the ball, because the top wobbles */
    const at = (i, mark) => a[i - 1].t + (a[i].t - a[i - 1].t) * (mark - a[i - 1].phi) / (a[i].phi - a[i - 1].phi);
    const after = mark => { for (let i = a.length - 1; i > lo; i--) if (a[i - 1].phi < mark && a[i].phi >= mark) return at(i, mark); return null; };
    const hit = after(Math.min(R.impact, p.phi)) ?? p.t, D = a.slice(lo), speed = this.speed(D, hit), end = this.pace(D, hit - .07, hit);
    const d1 = after(min * .9), d2 = after(min * .5), top = d1 === null || d2 === null ? a[lo].t : clamp(d1 - (d2 - d1) * TOP, a[0].t, hit - .05);
    const start = this.start(a, lo, min);
    /* a start that can't be read must not cost the player the swing: then the time the hands were seen going back is used */
    const down = hit - top, seenBack = top - a[0].t, line0 = top - start, back = line0 > R.backMin && line0 < R.backMax ? line0 : seenBack, held = a.filter(o => o.both > .4 && !o.ghost), two = a.filter(o => o.pair && !o.ghost);
    /* turning the body with clasped hands looks like a short, slow swing with bent arms: a short swing has to be crisp, one under 66 degrees quick as well, and nobody swings back faster than down */
    const crisp = -min / 65 + speed / 2.6 + Math.min(0, p.r / L - .9) * 2;
    /* close up, both hands must have been seen going back together: one hand pointing is no swing */
    const club = this.view === 'side' ? speed > 3 && (min < -75 || min < -55 && speed > 3.6 && two.length > 3) : !this.f.near || two.length >= Math.min(3, a.length * .4) && median(two.map(o => o.apart)) < .33;
    const real = club && min < -(this.f.near ? R.nearBack : R.back) && (p.ghost || p.phi > 40 || crisp > 2.05 && (min < -66 || speed > 3.6) && back > down) && D.some(o => o.x < -R.wide * L) && speed > R.slowest && end > R.through * speed && down > (this.view === 'side' ? .06 : R.downMin) && down < R.downMax
      && back > R.backMin && back < R.backMax && seenBack > .12 && (held.length < 3 || median(held.map(o => o.apart)) < .33) && (p.ghost || p.r > .5 * L || p.phi > 40);
    /* a waggle, or a backswing that was called off: carry on from address */
    if (!real) { if (min < -75) this.no = now; this.sw = null; this.pre = []; this.set('address'); return; }
    const view = this.f.near ? 'near' : this.view, line = this.path(D), seen = D.filter(o => o.phi > -100 && !o.ghost).length;
    /* path: the real tracker reads up to 15 degrees either way for a dead straight swing, so the webcam never claims one; line is the raw reading, for the tests.
       A long swing is never a dribble: speed that low means blurred pictures */
    const swing = { power: clamp(speed / this.usual(view), min < -80 ? .5 : .05, 1.15), path: 0, line: clamp(line - this.habit(view), -15, 15), face: null, tempo: clamp(back / down, .5, 9), back, down, source: 'cam', t: hit, speed, turn: -min, view, sure: clamp(seen / 5, 0, 1) };
    /* a swing with half its fast part missing teaches nothing about the player's speed */
    if (seen >= 3 && !p.ghost) { const K = this.known[view]; K.push({ speed: +speed.toFixed(2), turn: Math.round(-min), line: +line.toFixed(1) }); if (K.length > 16) K.shift(); }
    this.firedAt = now; this.finish = 0; this.set('impact'); this.onSwing?.(swing);
  }
  /* the way back is slow and full of noise: a straight line through its middle part, carried back to where the hands set off */
  start(a, lo, min) {
    let i = lo; while (i > 0 && a[i].phi < min * .15) i--;
    const P = []; for (let j = i; j <= lo && a[j].phi > min * .75; j++) if (a[j].phi < min * .1) P.push(a[j]);
    if (P.length < 3) return a[i].t;
    const n = P.length, mt = P.reduce((s, o) => s + o.t, 0) / n, mp = P.reduce((s, o) => s + o.phi, 0) / n; let pp = 0, tp = 0; for (const o of P) { pp += (o.phi - mp) ** 2; tp += (o.phi - mp) * (o.t - mt); }
    const b = Math.min(0, tp / pp); return Math.max(a[0].t - .3, mt + b * (-START[this.view] * min - mp));
  }
  at(a, t) {
    let i = 1; while (i < a.length - 1 && a[i].t < t) i++;
    const p = a[i - 1], q = a[i]; if (!q) return p;
    const k = clamp((t - p.t) / (q.t - p.t), 0, 1); return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, phi: p.phi + (q.phi - p.phi) * k };
  }
  /* metres a second between two moments, along the arc */
  pace(a, t0, t1) {
    if (a.length < 2) return 0;
    const p = this.at(a, t0), q = this.at(a, t1), g = Math.min(2.6, Math.abs(q.phi - p.phi) / DEG);
    return Math.hypot(q.x - p.x, q.y - p.y) * (g > .05 ? g / 2 / Math.sin(g / 2) : 1) / Math.max(.02, t1 - t0);
  }
  /* fastest 80 ms of the downswing. A fixed length of time, so 25 and 60 pictures a second agree */
  speed(D, hit) {
    const all = [], from = Math.max(D[0].t, hit - .45); for (let t = from; t + .08 <= hit + .001; t += .01) all.push(this.pace(D, t, t + .08));
    return all.length ? median(all.sort((p, q) => q - p).slice(0, 5)) : this.pace(D, from, hit);
  }
  /* which way the hands travel over the ground at the bottom. The downswing lies close to a tilted plane, so fit that plane to
     all of it (forward = a + b * along + c * up) and read b: far steadier than the two or three pictures nearest the ball */
  path(D) {
    const P = D.filter(o => o.phi > -105 && o.phi < 60 && !o.ghost); if (P.length < 3) return 0;
    const n = P.length, m = k => P.reduce((s, o) => s + o[k], 0) / n, ml = m('l'), mu = m('u'), mf = m('f'), c0 = this.f.tilt;
    let ll = .012, uu = .05, lu = 0, lf = 0, uf = 0;
    for (const o of P) { const l = o.l - ml, u = o.u - mu, f = o.f - mf - c0 * u; ll += l * l; uu += u * u; lu += l * u; lf += l * f; uf += u * f; }
    return clamp(Math.atan((lf * uu - uf * lu) / (ll * uu - lu * lu)) * DEG * (this.view === 'side' ? 1 : 1.2) - SHY[this.view], -20, 20);
  }

  /* ---- one plain sentence for the player ---- */
  advise(s, { lm }) {
    const t = s.t;
    if (this.state !== 'idle' || t - this.firedAt < 1.6) return this.tell('', t);
    if (t - this.wrong < 4) return this.tell('Swinging The Other Way? Change Hands In Settings', t);
    if (s.sh < .4 && s.seen < .4) return this.tell('Stand Where The Camera Can See You', t);
    if (Math.abs(lm[11].x - lm[12].x) > .5 || lm[0].y < -.03) return this.tell('Step Back A Little', t);
    /* the picture is not mirrored: the left of the picture is the player's right when facing it */
    if (s.cx < .2) return this.tell(this.view === 'side' ? 'Move To The Middle' : 'Move To Your Left', t);
    if (s.cx > .8) return this.tell(this.view === 'side' ? 'Move To The Middle' : 'Move To Your Right', t);
    if (s.pair && s.apart >= R.apart) return this.tell('Bring Your Hands Together', t);
    if (s.hand && s.h[1] > -R.low) return this.tell('Lower Your Hands To The Ball', t);
    this.tell('Hold Still For A Moment', t);
  }
}
