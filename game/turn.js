/* Who has the controls: the hand or the swing. Never both, so nothing done with a hand can hit a ball, and nothing in a swing can press a button.
     hand    after a swing is finished, and at the start. The swing reader sleeps. One hand raised and held for a moment becomes the pointer
     swing   both hands together, low and still at the ball for half a second wakes the swing reader. It goes back to sleep once the swing is over
   Plain maths, no page access. body is the swing reader (golfswing.js) */
const RAISE = .5, STANCE = .5;
export class Turn {
  constructor() { this.reset(); }
  reset() { this.mode = 'hand'; this.point = false; this.k = 0; this.side = 0; this.up = this.from = this.ok = null; this.low = false; this.since = -9; this.missed = 0; }
  /* call after body.push() with the same picture. Returns 'raise', 'swing' or 'rest' when the controls change hands */
  push(t, lm, body) {
    const s = body.last; if (!lm || !s || s.t !== t) { this.ok = null; if ((this.missed += 1) > 4) { this.up = null; this.k = 0; } return ''; } this.missed = 0;
    const S = body.state, v = i => lm[i].visibility ?? 1, held = body.isLow(s) && s.gap < .85; this.low = held;
    /* the swing is over: the reader rests until the player is back at the ball. Practice swings follow on from each other */
    if (this.mode === 'swing' && S === 'idle' && body.firedAt > this.since && !body.learn) { this.rest(body, t); return 'rest'; }
    if (this.point) return '';
    /* one hand at chest height or higher, the other well down. In a swing both hands go up together */
    const side = s.r > s.l ? 1 : -1, hi = Math.max(s.l, s.r), lo = Math.min(s.l, s.r), w = lm[side > 0 ? 16 : 15], one = hi > -.3 && lo < -.5 && hi - lo > .6 && s.gap > .75 && v(side > 0 ? 16 : 15) > .4 && S !== 'down' && S !== 'impact' && S !== 'through';
    if (one) {
      const far = this.from ? Math.hypot((w.x - this.from.x) * 1.6, w.y - this.from.y) / s.T : 9; if (this.up === null || side !== this.side || far > .45) { this.up = t; this.from = { x: w.x, y: w.y }; } this.side = side; this.seen = t;
      this.k = Math.min(1, (t - this.up) / RAISE); if (this.k >= 1) { this.rest(body, t); this.point = true; this.k = 0; this.up = this.from = null; return 'raise'; }
    } else if (this.up !== null && t - this.seen > .2) { this.up = this.from = null; this.k = 0; }
    if (this.mode === 'hand') { if (held && body.placed && this.up === null) { this.ok ??= t; if (t - this.ok >= STANCE) { this.mode = 'swing'; this.since = body.firedAt; this.ok = null; body.wake(t); return 'swing'; } } else this.ok = null; }
    return '';
  }
  rest(body, t) { this.naps = (this.naps || 0) + 1; this.mode = 'hand'; this.ok = null; this.since = t; body.sleep(); }
  /* the raised hand went down again */
  lowered() { this.point = false; this.up = this.from = this.ok = null; this.k = 0; }
}
