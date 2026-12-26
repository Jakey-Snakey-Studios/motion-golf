/*
  Motion Golf: all sound. Real recordings only (assets/snd, sources in assets/snd/SOURCES.md).
  Effects are decoded once into buffers so a strike starts on the frame that asks for it; music streams from an element.

  unlock()                 call from a click or key press. Safe to call again. Returns a promise that resolves when effects are decoded.
  setVol({ music, sfx })   0..1 each.
  strikeSound(club, quality, speed)
                           club: an entry of CLUBS or its id. quality: shot.contact ('pure'|'good'|'thin'|'heavy') is best;
                           shot.quality (0..1) also works. speed: club head mph (shot.clubSpeed), or a 0..1.15 power.
  whoosh(power)            0..1.15. Call at the top of the downswing.
  landSound(kind, distance)
                           kind: 'turf'|'bounce'|'roll'|'stop'|'net'|'target'|'floor' (flight.js event types). distance in metres.
  teeUp()                  the tray gives a ball, then it is set on the tee.
  ui(name)                 'hover'|'press'|'back'|'confirm'.
  music(k)                 index into MUSIC, a MUSIC id, or null / false to stop. music() plays the current or first track.
  place('range' | null)    the evening ambience bed.
  neighbour()              starts the players in other bays hitting at irregular times. neighbour(false) stops them.
  duck(k)                  music and bed level multiplier, 1 = normal.
  pauseAll(true | false)
*/

export const MUSIC = [
  { id: 'backbay', file: 'music_backbay', title: 'Backbay Lounge', author: 'Kevin MacLeod', style: 'Jazz Lounge' },
  { id: 'antigua', file: 'music_antigua', title: 'Bossa Antigua', author: 'Kevin MacLeod', style: 'Bossa Nova' },
  { id: 'airport', file: 'music_airport', title: 'Airport Lounge', author: 'Kevin MacLeod', style: 'Easy Lounge' },
  { id: 'lobby', file: 'music_lobby', title: 'Lobby Time', author: 'Kevin MacLeod', style: 'Vibraphone Jazz' },
  { id: 'george', file: 'music_george', title: 'George Street Shuffle', author: 'Kevin MacLeod', style: 'Light Swing' },
  { id: 'smooth', file: 'music_smooth', title: 'Smooth Lovin', author: 'Kevin MacLeod', style: 'Slow Soul' },
];

const seq = (n, k) => Array.from({ length: k }, (_, i) => n + (i + 1));
export const SETS = {
  driver: seq('driver', 5), iron: seq('iron', 5), wedge: seq('wedge', 3), thin: seq('thin', 2), fat: seq('fat', 2),
  whoosh: seq('whoosh', 4), turf: seq('turf', 4), floor: seq('floor', 2), net: seq('net', 3), cup: seq('cup', 2),
  tee: seq('tee', 2), tray: seq('tray', 2), chime: ['chime'], hover: ['hover'], press: ['press'], back: ['back'], confirm: ['confirm'],
};
/* the bed: the file is [1 s of the loop's end][the loop][1 s of its start], so the seam cannot click whatever the decoder pads */
export const BED = { file: 'range', loopStart: 1, loopLength: 90 };

const BASE = new URL('../assets/snd/', import.meta.url).href;
const B = {};
let ac = null, sfxBus, musBus, bedBus, send, echo, el = null, ready = null;
let want = { music: null, place: null, near: false }, track = -1, level = { music: .5, sfx: .9 }, ducked = 1, resting = false, bed = null, timer = 0;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

/* never the same recording twice in a row */
const last = {};
export function pick(set) {
  const a = SETS[set];
  let n;
  do n = a[Math.floor(Math.random() * a.length)]; while (a.length > 1 && last[set] === n);
  return last[set] = n;
}

function get(name) {
  if (B[name]) return Promise.resolve(B[name]);
  return fetch(`${BASE}${name}.mp3`)
    .then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
    .then(a => ac.decodeAudioData(a))
    .then(b => B[name] = b)
    .catch(e => { console.error('sound', name, e); return null; });
}

export function unlock() {
  if (ac) { dropStale(); if (!resting) { ac.resume(); if (want.music !== null && el && el.paused) el.play().catch(() => {}); } return ready; }
  ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)({ latencyHint: 'interactive' });
  /* a click while everything is paused must not start the bed: pauseAll(false) wakes it */
  if (resting) ac.suspend(); else ac.resume();
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -5; lim.knee.value = 3; lim.ratio.value = 12; lim.attack.value = .002; lim.release.value = .16;
  lim.connect(ac.destination);
  sfxBus = ac.createGain(); sfxBus.connect(lim);
  musBus = ac.createGain(); musBus.connect(lim);
  bedBus = ac.createGain(); bedBus.connect(sfxBus);
  /* the bay: a concrete floor above and a back wall, so a short slap on near sounds */
  send = ac.createGain(); echo = ac.createConvolver();
  const wet = ac.createGain(); wet.gain.value = .16;
  echo.buffer = room(.5);
  send.connect(echo); echo.connect(wet); wet.connect(sfxBus);
  applyVol(0);
  ready = Promise.all([...new Set(Object.values(SETS).flat())].map(get)).then(() => {});
  if (globalThis.Audio) {
    el = new Audio();
    el.loop = true; el.preload = 'auto';
    ac.createMediaElementSource(el).connect(musBus);
  }
  if (want.music !== null) startMusic(want.music);
  if (want.place) startPlace(want.place);
  if (want.near) schedule();
  return ready;
}

/* the room's response: decaying filtered noise, used only to colour the recordings */
function room(sec) {
  const n = Math.floor(sec * ac.sampleRate), buf = ac.createBuffer(2, n, ac.sampleRate), gap = Math.floor(.009 * ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      y += (Math.random() * 2 - 1 - y) * (.6 - .45 * t);
      d[i] = i < gap ? 0 : y * Math.pow(1 - t, 3.2);
    }
  }
  return buf;
}

function applyVol(ease = .08) {
  if (!ac) return;
  const set = (node, v, tau) => tau ? node.gain.setTargetAtTime(v, ac.currentTime, tau) : node.gain.value = v;
  set(sfxBus, level.sfx, ease);
  set(musBus, level.music * .7 * ducked, ease && ease * 2);
  set(bedBus, ducked, ease && ease * 2);
}
export function setVol(v = {}) {
  if (Number.isFinite(v.music)) level.music = clamp(v.music, 0, 1);
  if (Number.isFinite(v.sfx)) level.sfx = clamp(v.sfx, 0, 1);
  applyVol();
}
export function duck(k = 1) { ducked = clamp(Number.isFinite(k) ? k : 1, 0, 1); applyVol(); }

/* Before the browser lets sound start (a hover comes before the first click) the clock stands still, and every shot asked for
   would wait and then play at the same instant. Shots that have waited longer than a moment are dropped before waking. */
const asleep = () => !!ac.state && ac.state !== 'running';
let waiting = [];
function dropStale() {
  if (!asleep()) { waiting = []; return; }
  const now = performance.now();
  waiting = waiting.filter(w => { if (now - w.at < 250) return true; w.out.disconnect(); return false; });
}

/* one shot of a buffer. o: vol, rate, pan, delay (s), low (Hz), wet (send to the bay echo) */
function shot(name, o = {}) {
  if (!ac || resting || !B[name]) return null;
  const s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = B[name]; s.playbackRate.value = o.rate ?? 1; g.gain.value = o.vol ?? 1;
  let q = s;
  if (o.low) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.low; q.connect(f); q = f; }
  q.connect(g);
  let out = g;
  if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1); g.connect(p); out = p; }
  out.connect(sfxBus);
  if (o.wet) out.connect(send);
  s.start(ac.currentTime + (o.delay || 0));
  dropStale();
  if (asleep()) waiting.push({ out, at: performance.now() });
  return s;
}

/* ---------- the swing ---------- */
export function family(club) {
  const id = String((club && typeof club === 'object' ? club.id : club) ?? '7i').toLowerCase();
  if (id === 'dr' || /^\dw$/.test(id) || /driver|wood/.test(id)) return 'driver';
  if (/^(pw|gw|sw|lw|aw)$/.test(id) || /wedge/.test(id)) return 'wedge';
  return 'iron';
}
function powerOf(club, speed) {
  if (!Number.isFinite(speed)) return 1;
  if (speed <= 1.5) return clamp(speed, 0, 1.15);
  return clamp(speed / ((club && club.speed) || 90), 0, 1.15);
}
/* which recordings a contact uses. A bare number cannot say thin from heavy, so a poor one is either */
export function contactSet(club, quality) {
  const c = quality && typeof quality === 'object' ? quality.contact : quality;
  if (c === 'thin') return 'thin';
  if (c === 'heavy' || c === 'fat') return 'fat';
  if (typeof c === 'number' && c < .45) return Math.random() < .5 ? 'thin' : 'fat';
  return family(club);
}
export function strikeSound(club, quality = 'pure', speed) {
  if (!ac) return null;
  const p = powerOf(club, speed), set = contactSet(club, quality);
  const q = typeof quality === 'number' ? quality : quality === 'good' ? .82 : 1;
  /* a soft swing is quieter and duller, a flush one is full and bright */
  const vol = clamp(.14 + .86 * Math.pow(p, 1.5), .1, 1.05);
  const low = p < .75 ? 2500 + 15000 * p * p : q < .7 && set !== 'thin' ? 7000 : 0;
  const rate = rnd(.975, 1.025) * (.96 + .04 * Math.min(1, p)) * (family(club) === 'iron' && set === 'iron' ? ironPitch(club) : 1);
  return shot(pick(set), { vol, rate, low, wet: true });
}
/* short irons ring a little higher than long ones */
function ironPitch(club) {
  const loft = club && club.loft;
  return Number.isFinite(loft) ? clamp(1 + (loft - 31) * .0025, .97, 1.035) : 1;
}
export function whoosh(power = 1) {
  if (!ac) return null;
  const p = clamp(Number.isFinite(power) ? power : 1, 0, 1.15);
  if (p < .12) return null;
  return shot(pick('whoosh'), { vol: .1 + .5 * p * p, rate: (.82 + .22 * p) * rnd(.96, 1.04) });
}

/* ---------- the ball coming down ---------- */
/* what distance does to a sound: later, quieter, duller */
export function far(distance) {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0);
  return { delay: d / 343, vol: 1 / (1 + d / 45), low: d < 8 ? 0 : clamp(16000 / (1 + d / 40), 1100, 14000) };
}
export function landSound(kind = 'turf', distance = 0) {
  if (!ac) return null;
  const f = far(distance), rate = rnd(.94, 1.06), o = { delay: f.delay, low: f.low, rate };
  if (kind === 'net') return shot(pick('net'), { ...o, vol: .9 * Math.max(.18, f.vol) });
  if (kind === 'floor') return shot(pick('floor'), { ...o, vol: .7 * f.vol });
  if (kind === 'target') {
    shot(pick('cup'), { ...o, vol: Math.max(.3, f.vol) });
    /* the confirmation is for the player, so it does not fade with distance */
    return shot('chime', { vol: .55, delay: f.delay + .09 });
  }
  if (kind === 'roll' || kind === 'stop') {
    if (distance > 60) return null;
    return shot(pick('turf'), { ...o, vol: .18 * f.vol, rate: rate * 1.15 });
  }
  return shot(pick('turf'), { ...o, vol: .9 * Math.max(.12, f.vol) });
}
export function teeUp() {
  if (!ac) return;
  shot(pick('tray'), { vol: .45, rate: rnd(.96, 1.04), wet: true });
  shot(pick('tee'), { vol: .55, rate: rnd(.95, 1.05), delay: .75 });
}

/* ---------- menus ---------- */
export function ui(name = 'press') {
  if (!ac) return null;
  const n = { hover: 'hover', move: 'hover', press: 'press', click: 'press', back: 'back', confirm: 'confirm' }[name] || 'press';
  return shot(n, { vol: n === 'hover' ? .25 : .5 });
}

/* ---------- music ---------- */
export function trackIndex(k) {
  if (k === undefined) return track < 0 ? 0 : track;
  if (k === null || k === false) return -1;
  if (typeof k === 'number') return ((Math.round(k) % MUSIC.length) + MUSIC.length) % MUSIC.length;
  const i = MUSIC.findIndex(m => m.id === k || m.file === k || m.title === k);
  return i < 0 ? 0 : i;
}
export function music(k) {
  const i = trackIndex(k);
  want.music = i < 0 ? null : i;
  if (!el) { if (i >= 0) track = i; return i < 0 ? null : MUSIC[i]; }
  if (i < 0) { el.pause(); return null; }
  startMusic(i);
  return MUSIC[i];
}
function startMusic(i) {
  if (!el) return;
  if (track !== i || !el.src) { el.src = `${BASE}${MUSIC[i].file}.mp3`; track = i; }
  if (!resting) el.play().catch(() => {});
}

/* ---------- the range around you ---------- */
export function place(name) {
  const p = name || null;
  if (want.place === p && (bed || !ac || !p)) return;
  want.place = p;
  if (!ac) return;
  if (bed) {
    const old = bed;
    old.g.gain.setTargetAtTime(0, ac.currentTime, .4);
    old.s.stop(ac.currentTime + 2);
    bed = null;
  }
  if (p) startPlace(p);
}
let loading = null;
function startPlace(p) {
  if (loading === p) return;
  loading = p;
  get(BED.file).then(buf => {
    loading = null;
    if (!buf || bed || want.place !== p) return;
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = buf; s.loop = true; s.loopStart = BED.loopStart; s.loopEnd = BED.loopStart + BED.loopLength;
    g.gain.value = 0;
    s.connect(g); g.connect(bedBus);
    s.start(0, BED.loopStart + Math.random() * (BED.loopLength - 1));
    g.gain.setTargetAtTime(.9, ac.currentTime, .9);
    bed = { s, g };
  });
}

/* a player in another bay: somewhere to the left or right, some way off */
export function distantHit() {
  if (!ac || asleep()) return null;
  const set = pick2(), d = rnd(9, 42), side = Math.random() < .5 ? -1 : 1, f = far(d);
  return shot(pick(set), { vol: .5 * f.vol, delay: f.delay, low: clamp(9000 - d * 150, 1800, 8000), pan: side * rnd(.35, .9), rate: rnd(.93, 1.05), wet: true });
}
function pick2() { const r = Math.random(); return r < .5 ? 'iron' : r < .8 ? 'driver' : 'wedge'; }
export function nextGap() { return rnd(3.5, 13); }
function schedule() {
  if (timer) return;
  timer = setTimeout(() => { timer = 0; if (!want.near) return; if (!resting) distantHit(); schedule(); }, nextGap() * 1000);
}
export function neighbour(on = true) {
  want.near = !!on;
  if (!on) { clearTimeout(timer); timer = 0; return; }
  if (ac) schedule();
}

export function pauseAll(p) {
  resting = !!p;
  if (!ac) return;
  /* sounds already under way when the pause came carry on after it */
  waiting = [];
  if (resting) { ac.suspend(); if (el) el.pause(); }
  else { ac.resume(); if (el && want.music !== null) el.play().catch(() => {}); }
}
