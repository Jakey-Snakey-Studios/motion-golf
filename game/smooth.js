/* The swing for the eye. The camera sees the player 10 to 30 times a second; the screen draws 100 times or more.
   A golf swing is one motion, so it is drawn as one:
     follow   the club goes back with the hands. Small slips in the tracking never bring it forward
     forward  the hands have turned over at the top: from here the only thing that can come is the forward swing. It sets off from the angle the club has reached
              and only ever speeds up until the ball. Later pictures and the hit itself change when it lands, never which way it goes
     through  carries on past the ball at the same speed and slows into the finish
   angle: degrees of the arms from the ball, minus = going back, up to 130 past it */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SPAN = .055;
export class SwingView {
  constructor() { this.took = []; this.seen = []; this.reset(); }
  reset() { this.x = this.v = this.acc = 0; this.mode = 'follow'; this.t = null; this.h = null; this.goal = this.rate = this.age = 0; this.gap = .05; this.peak = this.low = null; this.el = this.tt = 0; this.end = 130; this.fired = false; this.was = ''; this.crossed = false; this.seen.length = 0; this.fell = null; }
  /* hand height to arm angle. The player's own full swing (from the practice swings) is a full swing on screen; a small rest zone keeps a player who stands still from shaking the club */
  angle(h, body, H) { const full = Math.max(clamp((body.own?.turn ?? 130) * 1.25 / 130, .6, 1.6), H * .97); return -160 * Math.acos(1 - 2 * clamp(((h - body.base) / full - .06) / .9, 0, 1)) / Math.PI; }
  /* how long the hit usually takes to be noticed after the turn, for this player and this camera */
  get usual() { const a = [...this.took].sort((p, q) => p - q); return a.length ? clamp(a[Math.floor((a.length - 1) * .8)], .22, .38) + .025 : .29; }
  go() { this.mode = 'forward'; this.el = 0; this.fired = false; this.acc = 0; this.from = Math.min(this.x, -1); this.plan = this.usual; }
  /* body: the swing reader. Call once per drawn frame */
  update(dt, body) {
    const s = body.state, hit = s === 'impact' || s === 'through', struck = hit && !(this.was === 'impact' || this.was === 'through'), t = body.last?.t ?? null; this.was = s; this.crossed = false;
    if (t !== this.t) this.look(t, body, s, hit);
    if (struck) {
      if (this.mode === 'follow') this.go(); else if (this.mode === 'forward') { this.took.push(this.el); if (this.took.length > 5) this.took.shift(); }
      this.fired = true; this.since = 0; /* never a rushed swing, even when the camera missed the way down: the ball can wait */ this.due = Math.max(clamp(-this.x / 1050, .02, .12), Math.min(.19, .2 * clamp(-this.x / 90, 0, 1) - this.el));
    }
    const n = Math.max(1, Math.ceil(dt / .004)), d = dt / n; for (let i = 0; i < n; i++) this[this.mode](d, hit); return this.pose;
  }
  /* a new camera picture */
  look(t, body, s, hit) {
    const h = body.h, gap = this.t === null ? .05 : clamp(t - this.t, .012, .2);
    /* how fast the hands go, over the last .06 s and never from one picture to the next: a fast camera takes such small steps that the shake of the tracking looks like speed */
    const q = this.seen; if (q.length && (t <= q[q.length - 1].t || t - q[q.length - 1].t > .3)) q.length = 0; q.push({ t, h }); while (q.length > 2 && q[1].t <= t - SPAN) q.shift(); const v = q.length > 1 ? (h - q[0].h) / clamp(t - q[0].t, .012, .3) : 0; this.t = t; this.h = h; this.gap = gap; this.age = 0;
    if (hit) { this.peak = null; this.goal = this.rate = 0; return; }
    const live = s === 'address' || s === 'back' || s === 'top' || s === 'down';
    if (this.mode === 'forward') {
      /* the hands stopped half way down, or went back up: it was no swing after all */
      const H = this.peak - body.base; if (!this.fired && this.x < -12 && this.el > .05 && (h > this.peak - .02 || v > -.5 && h > body.base + H * .5)) { this.mode = 'follow'; this.peak = h; this.goal = live ? this.angle(h, body, H) : 0; this.rate = 0; } return;
    }
    if (!live) { this.goal = this.rate = 0; this.peak = null; return; }
    if (s === 'address' || this.peak === null || h > this.peak) this.peak = h; const H = this.peak - body.base, drop = this.peak - h;
    /* one falling picture settles it after a proper backswing; after a small one it takes two, or hands that are only being lowered would swing the club */
    if (v >= -1.3) this.fell = null; else this.fell ??= t; const big = H > .66 * clamp((body.own?.turn ?? 110) * 1.25 / 130, .6, 1.6);
    if (this.mode === 'follow' && H > .42 && this.x < -18 && drop > Math.max(.12, H * .14) && this.fell !== null && (big || t - this.fell >= SPAN - .01) && this.held(body, t)) return this.go();
    /* a small drop is the tracker, not the player. Hands that are slowly lowered take the club with them */
    if (s !== 'address' && drop < Math.max(.15, H * .24)) { const a = this.angle(this.peak, body, H); this.rate = a < this.goal ? (a - this.goal) / gap : 0; this.goal = a; }
    else { this.goal = this.angle(h, body, H); this.rate = 0; }
  }
  /* a club is held with both hands close together, taken back in one go, by somebody who stays about as tall */
  held(body, t) { const w = body.w; if (!w) return true; const a = w.a.filter(o => o.h > body.base + (w.top - body.base) * .5), g = a.map(o => o.gap).sort((p, q) => p - q), y = w.a.map(o => o.sy); return t - w.from < 2.8 && (!g.length || g[g.length >> 1] < .75) && (Math.max(...y) - Math.min(...y)) / body.T < .5; }
  follow(d) {
    this.age += d; const on = Math.min(this.age, this.gap, .1), aim = clamp(this.goal + clamp(this.rate, -650, 0) * on * .8, -160, 0), w = this.x > 0 ? 7 : this.goal < -1 ? 19 : 12;
    this.v += (w * w * (aim - this.x) - 2 * w * this.v) * d; this.x += this.v * d;
  }
  forward(d) {
    this.el += d; if (this.fired) this.since += d;
    /* an even push that lands on the ball in the time this player usually takes, or in a moment once the hit is known. Worked out afresh each step, and never a brake */
    const left = this.fired ? this.due - this.since : this.plan - this.el, x = this.x, v = this.v;
    if (left > (this.fired ? .012 : .05)) { const want = clamp(2 * (-x - v * left) / (left * left), 1200, 30000); this.acc += (want - this.acc) * (1 - Math.exp(-d * (this.fired ? 200 : 90))); }
    this.v = Math.min(1500, v + this.acc * d); this.x += this.v * d;
    if (this.x >= 0) { this.mode = 'through'; this.crossed = true; this.tt = 0; this.end = 60 + 70 * clamp(-this.from / 150, 0, 1); this.x0 = this.x; this.k = Math.max(420, this.v) / (this.end - this.x0); }
  }
  through(d, hit) {
    this.tt += d; const e = Math.exp(-this.tt * this.k); this.x = this.end - (this.end - this.x0) * e; this.v = (this.end - this.x0) * e * this.k;
    if (!hit && this.tt > .6) { this.mode = 'follow'; this.v = 0; this.peak = null; }
  }
  /* for club.js: the same shape as the reader's own pose */
  get pose() { const x = this.x, p = x > .5 ? 'through' : this.mode === 'forward' ? 'down' : x < -.5 ? 'back' : 'idle'; return { phase: p, angle: x, k: p === 'through' ? clamp(x / 130, 0, 1) : clamp(-x / 160, 0, 1), smooth: true }; }
}
