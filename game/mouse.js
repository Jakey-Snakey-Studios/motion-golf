/* The mouse swing. Hold the button, pull the mouse back, push it forward through the spot where the button went down.
   Speed through the ball is power, the line of the push is the path, where it crosses the start line is the face,
   and back time against forward time is the tempo. The ball goes by itself on the start line: no need to let go.
   Pixels and seconds in, no page access. Everything is measured between crossing points worked out from the times, in
   window heights, so 60, 125 or 1000 events a second and any window size read the same. Tested in tests/mouse.mjs.

   Swing: { power, path, face, tempo, source: 'mouse', t (time it crossed the ball), speed (window heights a second), length (pull, window heights) }
   path and face: degrees, + = right for a right-hander (in to out). With hand 'left' both are mirrored, so + is still in to out. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), DEG = 180 / Math.PI;
/* TINY: shortest pull that counts, in window heights. LATE: a push whose last stretch takes longer than this is the club being put back down.
   PART: the share of the pull, before the ball, where speed and line are read. FLICK: seconds that share takes in a normal full swing */
const TINY = .055, LATE = .55, PART = .65, FLICK = .085, FOLLOW = .55, CALM = .6;
/* SMALL: in a window shorter than this many pixels, distances count as if it were this tall, or a shaky hand would be a swing */
const SMALL = 480;

export class MouseSwing {
  constructor({ onState, onSwing, hand = 'right', height = 0 } = {}) {
    this.onState = onState; this.onSwing = onSwing; this.hand = hand; this.height = height;
    this.ref = this.n = this.soft = this.base = 0; this.far = .3; this.state = 'idle'; this.clear();
  }
  /* call when the window changes size; without it the window's own height is used */
  resize(height) { this.height = height; }
  get H() { return Math.max(SMALL, this.height || globalThis.innerHeight || 1080); }
  clear() { this.held = false; this.a = []; this.top = this.low = this.topI = 0; }
  set(s) { if (s === this.state) return; this.state = s; this.onState?.(s); }
  toJSON() { return { v: 1, ref: this.ref, n: this.n, far: this.far, base: this.base }; }
  /* a hand moves the mouse just as far whatever the window size, so what is known in window heights is worked out again when the height changes.
     Real screen pixels, so page zoom changes nothing */
  fit() {
    const now = this.scale * (globalThis.devicePixelRatio || 1);
    if (this.base && this.base !== now) { this.ref *= this.base / now; this.far *= this.base / now; }
    this.base = now;
  }
  calibrate(j) {
    if (j && j.ref > .02 && j.ref < 200) { this.ref = +j.ref; this.n = clamp(Math.round(+j.n) || 1, 1, 99); this.far = clamp(+j.far || .3, .02, 3); this.base = j.base > 99 && j.base < 2e4 ? +j.base : 0; }
    return this;
  }

  down(x, y, t) {
    /* pressed while still held: the page never heard the button come up, so start afresh */
    if (![x, y, t].every(Number.isFinite)) return;
    this.clear(); this.held = true; this.scale = this.H; this.fit(); this.again(x, y, t);
  }
  move(x, y, t) {
    if (!this.held || this.state === 'through' || ![x, y, t].every(Number.isFinite)) return;
    const a = this.a, last = a[a.length - 1], p = { t, x: (x - this.x0) / this.scale, b: (y - this.y0) / this.scale };
    /* two events in the same instant: keep the newer place */
    if (t <= last.t) { p.t = last.t; if (a.length < 2) return; a[a.length - 1] = p; } else a.push(p);
    const i = a.length - 1, step = Math.max(.012, this.top * .1);
    if (this.state === 'address') {
      /* moving forward before any pull just moves the ball's spot */
      if (p.b < 0) return this.again(x, y, p.t);
      if (p.b > this.top) { this.top = p.b; this.topI = i; }
      if (this.top > .02) this.set('back');
    } else {
      if (this.state === 'back') { if (p.b >= this.top) { this.top = p.b; this.topI = i; } else if (p.b < this.top - step) { this.low = p.b; this.set('down'); } }
      /* a second pull on the way down starts the push again from there */
      else if (p.b < this.low) this.low = p.b; else if (p.b > this.low + step) { this.top = p.b; this.topI = i; this.set('back'); }
      if (p.b <= 0) return this.hit(x, y, p.t);
    }
    /* holding the button for minutes must not pile up points */
    if (a.length > 6000) { a.splice(1, 2000); this.topI = Math.max(1, this.topI - 2000); }
  }
  up() { this.held = false; if (this.state !== 'through') { this.clear(); this.set('idle'); } }
  cancel() { this.clear(); this.set('idle'); }
  tick(t) { this.now = t; if (this.state === 'through' && t - this.t1 > FOLLOW) this.cancel(); }
  /* at address with the button down */
  again(x, y, t) { this.x0 = x; this.y0 = y; this.a = [{ t, x: 0, b: 0 }]; this.top = this.low = this.topI = 0; this.set('address'); }

  /* when and where the pull passes b, between two events: the last time on the way down, or the first time on the way back */
  cross(b, from, to, back) {
    const a = this.a, on = i => { const p = a[i - 1], q = a[i], k = (b - p.b) / (q.b - p.b); return { t: p.t + (q.t - p.t) * k, x: p.x + (q.x - p.x) * k }; };
    if (back) { for (let i = from + 1; i <= to; i++) if (a[i - 1].b < b && a[i].b >= b) return on(i); }
    else for (let i = to; i > from; i--) if (a[i - 1].b > b && a[i].b <= b) return on(i);
    return null;
  }
  hit(x, y, t) {
    const a = this.a, B = this.top, end = a.length - 1, line = this.cross(0, this.topI, end), from = this.cross(B * PART, this.topI, end), dt = line && from ? line.t - from.t : 9;
    if (B < TINY || dt > LATE) return this.again(x, y, t);
    const speed = B * PART / Math.max(.004, dt), out = this.hand === 'left' ? -1 : 1;
    const slope = Math.atan((line.x - from.x) / (B * PART)) * DEG, miss = Math.atan(line.x / B) * DEG;
    const path = clamp(slope * CALM, -15, 15) * out, face = clamp((slope + miss) / 2 * CALM, -15, 15) * out;
    /* the pause at the top belongs to the backswing, as in golf */
    const go = this.cross(B * .93, this.topI, end) || a[this.topI], start = this.start(B), tempo = clamp((go.t - start.t) / Math.max(.01, line.t - go.t), .3, 12);
    const power = clamp(speed / this.usual(B), .05, 1.15); this.learn(speed, B);
    this.t1 = line.t; this.now = t; this.set('through');
    this.onSwing?.({ power, path, face, tempo, source: 'mouse', t: line.t, speed, length: B });
  }
  /* when the pull began: as it passes 7% of its length, or later if the hand first rested a little way back (a quarter second in one spot) */
  start(B) {
    const a = this.a, s = this.cross(B * .07, 0, this.topI, true) || a[0]; let i = this.topI, j = i;
    while (i > 0 && a[i].b > B * .4) i--;
    for (; i > 0 && a[i].t > s.t; i--) {
      j = Math.min(j, i); while (j > 0 && a[j].t > a[i].t - .25) j--;
      /* no events means no movement: the hand stayed where the last one left it */
      if (Math.abs(a[i].b - a[j].b) < B * .04) return a[i];
    }
    return s;
  }
  /* before the first swing nothing is known about this mouse, so go by how long the push took, whatever distance it covered */
  usual(B) { return this.ref || B * PART / FLICK; }
  /* the player's own full speed: found in the first few swings, then followed slowly. Gentle shots on purpose don't lower it,
     and one wild flick can't raise it far */
  learn(v, B) {
    const r = this.usual(B); this.n++; v = Math.min(v, 1.6 * (this.n <= 4 ? Math.max(r, B * PART / FLICK) : r));
    if (this.n <= 4) this.ref = r + (v - r) * (v > r ? .7 : .35);
    else if (v > r * .8) { this.ref = r + (v - r) * .2; this.soft = 0; }
    else if (++this.soft > 9) this.ref = r + (v - r) * .12;
    this.far += (Math.max(.12, B) - this.far) * .2;
  }
  /* k runs 0..1 inside each phase: back 0 address to 1 top, down 0 top to 1 ball, through 0 ball to 1 finish. angle: degrees, negative going back */
  get pose() {
    const s = this.state, b = this.a.length ? this.a[this.a.length - 1].b : 0, full = this.far * 1.05;
    if (s === 'back') { const k = clamp(b / full, 0, 1); return { phase: 'back', k, angle: -150 * k, ready: true }; }
    if (s === 'down') { const k = clamp(1 - b / this.top, 0, 1); return { phase: 'down', k, angle: -150 * clamp(this.top / full, 0, 1) * (1 - k), ready: true }; }
    if (s === 'through') { const q = clamp((this.now - this.t1) / FOLLOW, 0, 1), k = 1 - (1 - q) ** 2; return { phase: 'through', k, angle: 140 * k, ready: false }; }
    return { phase: 'idle', k: 0, angle: 0, ready: s === 'address' };
  }
}
