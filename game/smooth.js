/* The swing for the eye. The camera sees the player 10 to 30 times a second; the screen draws 100 times or more.
   This fills in the moments between: it carries the hands on at the speed they were going, and eases onto each new picture.
   The follow through runs on its own clock. angle: degrees of the arms from the ball, minus = going back, up to 130 past it */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LATE = .055;
export class SwingView {
  constructor() { this.reset(); }
  reset() { this.x = this.v = this.goal = this.rate = this.age = 0; this.t = null; this.gap = .05; this.phase = 'idle'; this.k = 0; this.x0 = 0; this.tt = 0; this.back = true; this.top = 0; this.end = 130; }
  /* body: the swing reader. Call once per drawn frame */
  update(dt, body) {
    const s = body.state, hit = s === 'impact' || s === 'through', t = body.last?.t ?? null, live = s === 'address' || s === 'back' || s === 'top' || s === 'down' && !body.wait;
    if (hit) {
      if (this.phase !== 'through') { this.phase = 'through'; this.tt = 0; this.x0 = Math.min(0, this.x); /* a short swing has a short finish */ this.end = 60 + 70 * clamp(-this.top / 150, 0, 1); this.k = clamp(Math.max(700, this.v) / (this.end - this.x0), 6.5, 13); }
      this.tt += dt; const e = Math.exp(-this.tt * this.k); this.x = this.end - (this.end - this.x0) * e; this.v = (this.end - this.x0) * e * this.k; this.t = t; this.goal = this.rate = 0; this.back = false; return this.pose;
    }
    if (t !== this.t) {
      /* the player's own full swing (from the practice swings) is a full swing on screen. A small rest zone keeps a player who stands still from shaking the club */
      const full = Math.max(clamp((body.own?.turn ?? 130) * 1.25 / 130, .6, 1.6), body.w ? (body.w.top - body.base) * .97 : 0);
      const up = live ? clamp(((body.h - body.base) / full - .06) / .9, 0, 1) : 0, a = -160 * Math.acos(1 - 2 * up) / Math.PI, gap = this.t === null ? .05 : clamp(t - this.t, .012, .2);
      this.rate = live && this.live ? clamp((a - this.goal) / gap, -900, 2200) : 0; this.goal = a; this.gap = gap; this.t = t; this.age = 0;
    } else this.age += dt;
    this.live = live; if (!live) { this.goal = this.rate = 0; }
    /* the speed is trusted for about one picture, then it fades */
    const g = Math.min(this.gap, .1), on = this.age < g ? this.age : g + (1 - Math.exp(-(this.age - g) / .04)) * .02, fall = live && this.rate > 120, /* on the way down the picture is already old when it arrives: draw where the hands are by now */ aim = clamp(this.goal + this.rate * (fall ? on + LATE : on * .85), -160, 0);
    const w = s === 'down' || fall ? 44 : live ? 26 : this.x > 0 ? 7 : 12, n = Math.max(1, Math.ceil(dt / .004)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (aim - this.x) - 2 * w * this.v) * h; this.x += this.v * h; }
    if (s === 'down' || fall && this.v > 60) this.back = false; else if (s === 'back' && this.v < 0) this.back = true; else if (Math.abs(this.x) < 2) this.back = true;
    if (s === 'address') this.top = 0; this.top = Math.min(this.top, this.x);
    this.phase = this.x > 1 ? 'after' : this.x < -.5 ? this.back ? 'back' : 'down' : 'idle'; return this.pose;
  }
  /* for club.js: the same shape as the reader's own pose */
  get pose() { const x = this.x, p = x > 0 && this.phase !== 'idle' ? 'through' : this.phase === 'through' ? 'down' : this.phase; return { phase: p, angle: x, k: p === 'through' ? clamp(x / 130, 0, 1) : clamp(-x / 160, 0, 1), smooth: true }; }
}
