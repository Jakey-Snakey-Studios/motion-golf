/* Reads a golf swing from body tracking (MediaPipe Pose), side-on or facing the camera, right- or left-handed.
   Plain maths, no page access. Built from footage of real golfers.

   One signal does the work: how high the hands are in the picture, measured from the shoulders in torso lengths.
     about -1.2 at the ball, +.3 at the top, back to -1.2 about a quarter of a second later, then up again.
   It looks the same from the side and from the front, needs no depth, and still works when the hands drop out of the
   bottom of the picture: out of the bottom simply means low. The swing fires as the hands come back down to the ball.
   Speed and tempo are estimates. The camera can't see the club, so face is null and path is 0.

   Swing: { power, path: 0, face: null, tempo, back and down (seconds), source: 'cam', t (time of impact), speed (m/s, estimate),
            turn (height of the backswing as degrees, 150 = full), view: 'front' | 'side', sure: 0..1 } */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
/* torso lengths and seconds */
const R = {
  low: -.42, ready: .3, rise: .5, apart: .8, fall: 3, dip: .6, end: 1.6, gentle: 1.4, rise2: .55, rise2In: .6, downMax: .75, backMin: .16, backMax: 5, lost: .5, finish: .9, again: .9,
  torso: .5, usual: 3.6, full: 1.25,
};

export class GolfSwing {
  constructor({ hand = 'right', onState, onSwing } = {}) { this.hand = hand; this.onState = onState; this.onSwing = onSwing; this.known = []; this.reset(); }
  reset() { this.a = []; this.T = 0; this.Ts = []; this.w = this.last = this.wait = null; this.base = -1.2; this.h = -1.2; this.lowAt = null; this.firedAt = this.sayT = this.no = -9; this.say = ''; this.finish = 0; this.view = 'front'; this.set('idle'); }
  set(s) { if (s === this.state) return; this.state = s; this.onState?.(s); }

  /* what a full swing of this player reads as. Starts from real golfers' footage, then follows the player */
  usual() { const f = this.known.filter(s => s.turn > 100).map(s => s.speed), n = f.length * 1.5; return (R.usual + median(f) * n) / (1 + n); }
  toJSON() { return { v: 3, known: this.known }; }
  calibrate(j) { this.known = (j?.v === 3 && Array.isArray(j.known) ? j.known : []).filter(s => s && s.speed > .5 && s.speed < 20 && s.turn > 0 && s.turn < 260).map(s => ({ speed: +s.speed, turn: +s.turn })).slice(-16); return this; }

  /* for the drawn club: k runs 0..1 inside each phase, angle in degrees from address, negative on the way back */
  get pose() {
    const s = this.state, phase = s === 'top' ? 'back' : s === 'impact' ? 'through' : s === 'address' ? 'idle' : s, up = clamp((this.h - this.base) / 1.6, 0, 1), bend = Math.acos(1 - 2 * clamp(up, 0, 1)) / Math.PI;
    const top = this.w ? Math.max(.2, clamp((this.w.top - this.base) / 1.6, 0, 1)) : 1;
    return { phase, k: phase === 'back' ? up : phase === 'down' ? clamp(1 - up / top, 0, 1) : phase === 'through' ? this.finish : 0, angle: phase === 'idle' ? 0 : phase === 'through' ? 130 * this.finish : -160 * bend, ready: s === 'address', view: this.view };
  }
  get hint() { return this.say; }
  tell(s, t) { if (s === this.say || s && this.say && t - this.sayT < .5) return; this.say = s; this.sayT = t; }

  /* one camera picture. Send { t } alone when nobody was found */
  push(sample) {
    const t = sample?.t; if (!(t >= 0)) return;
    if (this.last && t < this.last.t - .5) this.reset();
    if (this.last && t <= this.last.t) return;
    const s = this.read(sample); if (!s) return this.blind(t);
    const p = this.last; this.last = s; this.a.push(s); while (this.a[0].t < t - 6) this.a.shift();
    /* somebody else stepped in, or the player walked: start again */
    if (p && this.state !== 'through' && this.state !== 'impact' && Math.abs(s.cx - p.cx) > (.6 + 3 * (t - p.t)) * s.T * s.wide) this.drop();
    this.h = s.h; this.step(s, t); this.advise(s, sample.lm);
  }
  read({ t, lm }) {
    if (!lm || !lm[24]) return null; const v = i => lm[i].visibility ?? 1, sy = (lm[11].y + lm[12].y) / 2, cx = (lm[11].x + lm[12].x) / 2; if (![sy, cx, lm[15].y, lm[16].y, lm[23].y].every(Number.isFinite)) return null;
    /* the torso: the middle of the last two seconds. Hips below the picture are a fair guess, so they count for less than ones that are seen */
    const hy = (lm[23].y + lm[24].y) / 2, span = Math.hypot(hy - sy, ((lm[23].x + lm[24].x) / 2 - cx) * 1.6), seen = hy < .98 && Math.min(v(23), v(24)) > .3;
    if (span > .05) { this.Ts.push({ t, span, seen }); while (this.Ts[0].t < t - 2) this.Ts.shift(); } const good = this.Ts.filter(q => q.seen), use = good.length >= 4 ? good : this.Ts; if (!use.length) return null; this.T = median(use.map(q => q.span));
    const T = this.T, up = i => (sy - Math.min(lm[i].y, 1.02)) / T, l = up(15), r = up(16), kl = v(15) ** 2 + .05, kr = v(16) ** 2 + .05;
    /* both hands hold one club. Where they disagree a lot, believe the one that is seen better */
    const gap = Math.hypot((lm[15].x - lm[16].x) * 1.6, lm[15].y - lm[16].y) / T, h = Math.abs(l - r) > .6 && Math.max(kl, kr) > 2 * Math.min(kl, kr) ? (kl > kr ? l : r) : (l * kl + r * kr) / (kl + kr);
    const out = lm[15].y > .985 && lm[16].y > .985; return { t, h, l, r, gap, cx, sy, T, wide: .6, out, floor: (sy - 1) / T, vis: Math.max(v(15), v(16)), both: Math.min(v(15), v(16)), sh: Math.min(v(11), v(12)), width: Math.abs(lm[11].x - lm[12].x) * 1.78 / T, nose: lm[0].y };
  }
  /* the hands are low: at the ball, or below the picture */
  isLow(s) { return s.h < R.low || s.out && s.h < -.35; }

  step(s, t) {
    const S = this.state;
    if (S === 'impact' || S === 'through') { if (t - this.firedAt > .03) this.set('through'); this.finish = clamp((t - this.firedAt) / R.finish, 0, 1); if (this.finish >= 1) this.drop(); return; }
    if (this.wait) {
      /* a gentle swing looks like simply lowering the hands, until it carries on up the other side */
      const q = this.wait; q.low = Math.min(q.low, s.h); if (s.h > q.low + R.rise2) { this.wait = null; return this.fire(t, q.swing, q.known); }
      if (t - q.t > R.rise2In) { this.wait = null; this.lowAt = t - R.ready; this.set('idle'); } return;
    }
    if (S === 'idle') {
      if (!this.isLow(s)) { this.lowAt = null; return; } this.lowAt ??= t; if (t - this.lowAt < R.ready || t - this.no < .3) return;
      this.set('address');
    }
    if (this.state === 'address') {
      const q = this.a.filter(o => o.t > t - .5 && this.isLow(o)); if (q.length > 2) { const b = median(q.map(o => o.h)); this.base = b; this.view = median(q.map(o => o.width)) > .5 ? 'front' : 'side'; }
      if (s.h > Math.max(this.base + .28, -.6)) { this.w = { from: t, top: s.h, topT: t, a: this.a.filter(o => o.t > t - .6) }; this.set('back'); }
      return;
    }
    const w = this.w; w.a.push(s); if (t - w.from > R.backMax) return this.drop();
    if (s.h > w.top) { w.top = s.h; w.topT = t; if (S !== 'back') this.set('back'); }
    const p = w.a[w.a.length - 2], v = (s.h - p.h) / (t - p.t); if (S === 'back' && (v < .8 && w.top > this.base + R.rise)) this.set('top');
    if (this.state === 'top' && s.h < w.top - .22 && v < -1.5) this.set('down');
    /* the hit. Real hands seldom come all the way back down to where they started: they bottom out a little higher and go straight up again.
       So it is the first of: back at the start line; about to be there; or the fast drop has ended after covering half the height */
    const H = w.top - this.base, line = this.base + .22 * H, soon = s.h + v * Math.min(.034, (t - p.t) * .9);
    if (s.h <= line || s.out && v < 0) return this.arrive(t, s.out ? t : Math.min(t + .02, this.when(p, s, line) + .02));
    if (this.state !== 'down') return; if (soon <= line && v < -2) return this.arrive(t, t + clamp((line - s.h) / v, 0, .034) + .02);
    if (w.top - Math.min(p.h, s.h) > H * .5 && v > -.6) return this.arrive(t, p.t);
  }
  when(p, s, y) { return s.h === p.h ? s.t : p.t + (s.t - p.t) * clamp((y - p.h) / (s.h - p.h), 0, 1); }

  arrive(now, hit) {
    const w = this.w, a = w.a, H = w.top - this.base, at = k => { const y = this.base + H * k; for (let i = a.length - 1; i > 0; i--) if (a[i - 1].h >= y && a[i].h < y) return this.when(a[i - 1], a[i], y); return null; };
    /* the fast middle of the way down gives the speed: from 80% to 30% of the height */
    const t8 = at(.8) ?? w.topT, t3 = at(.3) ?? hit, fall = Math.min(14, H * .5 / Math.max(.03, t3 - t8)), top = clamp(t8 - (t3 - t8) * .8, w.from, hit - .05), down = hit - top;
    const upper = a.filter(o => o.t > w.from && o.h > this.base + H * .55 && o.t < t3), gaps = upper.filter(o => o.both > .3).map(o => o.gap).sort((p, q) => p - q), gap = gaps.length ? gaps[Math.floor(gaps.length * .3)] : 0, other = median(upper.map(o => Math.min(o.l, o.r))), start = this.start(a, H, top), back = Math.max(.1, top - start);
    /* a swing turns round the shoulders: they hardly drop. Bending down or squatting is no swing. And the hands are still quick just before the ball */
    const ys = a.filter(o => o.t > w.from - .1).map(o => o.sy), dip = (Math.max(...ys) - Math.min(...ys)) / this.T, t5 = at(.5), end = t5 === null || t5 >= t3 ? 9 : H * .2 / (t3 - t5);
    const quick = end > R.end && fall > R.fall, swing = dip < R.dip && H > R.rise && fall > R.gentle && down < R.downMax && top - w.from + .1 > R.backMin && gap < R.apart && other > this.base + H * .35;
    this.w = null; if (!swing) { this.why = { dip, end, H, fall, down, back: top - w.from, gap, other: other - this.base }; /* a waggle: still at the ball */ if (H <= R.rise) { this.set('address'); return; } this.no = now; this.lowAt = now; this.set('idle'); return; }
    const speed = fall * R.torso, turn = clamp(H / R.full * 130, 20, 170), gap2 = median(a.slice(1).map((o, i) => o.t - a[i].t)), /* never past the distance printed for the club: the camera can't measure the extra */ raw = clamp(speed / this.usual(), .1, 1),
      /* a slow camera sees three or four pictures of the way down, so its speed jumps about: lean half on how far the hands went */
      power = gap2 > .05 ? clamp(raw * .5 + clamp(turn / 100, .3, 1) * .5, .1, 1) : raw;
    const known = upper.length >= 2 && { speed: +speed.toFixed(2), turn: Math.round(turn) }, out = { power, path: 0, face: null, tempo: clamp(back / down, .5, 9), back, down, source: 'cam', t: hit, speed, turn, view: this.view, sure: clamp(upper.length / 6, 0, 1) };
    if (quick) this.fire(now, out, known); else this.wait = { t: now, low: a[a.length - 1].h, swing: out, known };
  }
  fire(now, swing, known) {
    if (known) { this.known.push(known); if (this.known.length > 16) this.known.shift(); }
    this.firedAt = now; this.finish = 0; this.set('impact');
    this.onSwing?.(swing);
  }
  /* when the hands set off: a line through the way up, carried back to the ball */
  start(a, H, top) { let t1 = null, t2 = null; for (let i = 1; i < a.length && a[i].t <= top; i++) { const c = k => a[i - 1].h < this.base + H * k && a[i].h >= this.base + H * k; if (c(.2)) t1 = this.when(a[i - 1], a[i], this.base + H * .2); if (c(.6)) t2 = this.when(a[i - 1], a[i], this.base + H * .6); } return t1 === null || t2 === null || t2 <= t1 ? a[0].t : t1 - (t2 - t1) * .75; }

  /* nobody found: a swing on its way down still lands on time, anything else is let go after a moment */
  blind(t) {
    const gone = this.last ? t - this.last.t : 9, w = this.w;
    if (this.state === 'impact' || this.state === 'through') { this.finish = clamp((t - this.firedAt) / R.finish, 0, 1); if (this.finish >= 1) this.drop(); return; }
    if (this.state === 'down' && w && w.a.length > 2) { const q = w.a[w.a.length - 1], p = w.a[w.a.length - 2], v = (q.h - p.h) / (q.t - p.t); if (v < -2 && q.h + v * (t - q.t) <= this.base + .1) { const hit = q.t + (this.base + .1 - q.h) / v; w.a.push({ ...q, t, h: this.base }); return this.arrive(t, hit); } }
    if (gone > R.lost && this.state !== 'idle') this.drop(); if (this.state === 'idle' && gone > .6) this.tell('Stand Where The Camera Can See You', t);
  }
  drop() { this.w = this.wait = null; this.lowAt = null; this.finish = 0; this.set('idle'); }

  /* one plain sentence for the player */
  advise(s, lm) {
    const t = s.t; if (this.state !== 'idle' || t - this.firedAt < 1.6) return this.tell('', t);
    if (s.sh < .3) return this.tell('Stand Where The Camera Can See You', t); if (s.nose < -.03 || s.T > .75) return this.tell('Step Back A Little', t);
    if (s.cx < .1 || s.cx > .9) return this.tell('Move To The Middle', t); if (!this.isLow(s)) return this.tell('Lower Your Hands To The Ball', t); this.tell('Hold Still For A Moment', t);
  }
}
