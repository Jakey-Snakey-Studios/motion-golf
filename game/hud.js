/* Every flat screen in Motion Golf: loading, title menu, play screen, pause, clubs, settings, how to play, credits, camera problems,
   and the pictures shown on the screens inside the room. Distances come in as metres and speeds as mph; this file turns them into words. */

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = v => v !== null && v !== '' && Number.isFinite(+v) ? +v : null;
const YD = 1.0936133, FT = 3.2808399, NONE = '-';
export const COLORS = { ink: '#08221c', cream: '#faf0da', amber: '#ffb040', dim: '#8aaa96', brass: '#be8a3c', tile: '#0e3a2e', key: '#104234', ember: '#c43e1e', ring: '#285c42', old: '#46785c' };
export const DEFAULTS = { music: .6, sfx: .8, hand: 'right', units: 'yd', aim: true, replay: true };

/* ---------- numbers into words ---------- */
export const toUnits = (metres, units) => units === 'm' ? metres : metres * YD;
export function distance(metres, units) { const v = num(metres); return { value: v === null ? NONE : String(Math.max(0, Math.round(toUnits(v, units)))), unit: v === null ? '' : units === 'm' ? 'm' : 'yd' }; }
export function height(metres, units) { const v = num(metres); return { value: v === null ? NONE : String(Math.max(0, Math.round(units === 'm' ? v : v * FT))), unit: v === null ? '' : units === 'm' ? 'm' : 'ft' }; }

/* one plain shape for a shot, whatever mix of strike() and simulate() results it arrives as */
export function readShot(data, club = '', clubs = []) {
  const d = { ...data?.swing, ...data?.strike, ...data?.flight, ...data }, id = typeof d.club === 'string' ? d.club : d.club?.id ?? club;
  return { club: id, name: clubs.find(c => c.id === id)?.name ?? d.club?.name ?? d.name ?? '', carry: num(d.carry), total: num(d.total), apex: num(d.apex), curve: num(d.curve), offline: num(d.offline), ballSpeed: num(d.ballSpeed), clubSpeed: num(d.clubSpeed), launch: num(d.launch) ?? num(d.vla), tempo: num(d.tempo), est: Array.isArray(d.est) ? d.est : Array.isArray(d.estimated) && d.estimated.length ? [...d.estimated, 'curve'] : d.source === 'cam' ? GUESS : [], line: thin(d) };
}
/* what a webcam can only estimate, unless the shot brings its own list. The curve comes from the swing path, so it always counts */
const GUESS = ['clubSpeed', 'ballSpeed', 'launch', 'curve', 'tempo'];
/* about 48 points of the flight: [distance down the range, metres right, metres above the ball's start] */
function thin(d) {
  if (Array.isArray(d.line)) return d.line;
  const p = d.path; if (!p || typeof p === 'number' || !p.length) return made(d);
  const n = Math.min(num(d.n) ?? Infinity, Math.floor(p.length / 4)); if (n < 2) return made(d);
  const out = [], step = Math.max(1, (n - 1) / 47), at = i => { const k = Math.min(n - 1, Math.round(i)) * 4; return [p[3] - p[k + 3], p[k + 1] - p[1], p[k + 2] - p[2]]; };
  for (let i = 0; i < n - 1; i += step) out.push(at(i)); out.push(at(n - 1)); return out;
}
/* no recorded path: a plain arc through the numbers we do have */
function made(d) {
  const far = num(d.total) ?? num(d.carry); if (far === null) return [];
  const off = num(d.offline) ?? 0, top = num(d.apex) ?? 0, land = num(d.carry) ?? far, out = [];
  for (let i = 0; i <= 24; i++) { const k = i / 24, x = far * k, j = land > 0 ? Math.min(1, x / land) : 1; out.push([x, off * k ** 1.7, top * 4 * j * (1 - j)]); } return out;
}

/* the eight numbers on the shot card. est marks what a webcam can only estimate */
export function stats(shot, units) {
  const s = shot, est = k => s.est.includes(k), one = (v, unit, dp = 0) => v === null ? { value: NONE, unit: '' } : { value: v.toFixed(dp), unit };
  const bend = s.curve === null ? null : Math.round(Math.abs(toUnits(s.curve, units)));
  const curve = bend === null ? { value: NONE, unit: '' } : bend < 1 ? { value: 'Straight', unit: '' } : { value: String(bend), unit: `${units === 'm' ? 'm' : 'yd'} ${s.curve > 0 ? 'Right' : 'Left'}` };
  return [
    { key: 'carry', label: 'Carry', ...distance(s.carry, units) }, { key: 'total', label: 'Total', ...distance(s.total, units) },
    { key: 'ball', label: 'Ball Speed', ...one(s.ballSpeed, 'mph'), est: est('ballSpeed') }, { key: 'clubSpeed', label: 'Club Speed', ...one(s.clubSpeed, 'mph'), est: est('clubSpeed') },
    { key: 'launch', label: 'Launch', ...one(s.launch, '\u00b0', 1), est: est('launch') }, { key: 'apex', label: 'Apex', ...height(s.apex, units) },
    { key: 'curve', label: 'Curve', ...curve, est: est('curve') }, { key: 'tempo', label: 'Tempo', ...one(s.tempo, ': 1', 1), est: est('tempo') },
  ];
}

/* ---------- camera problems, in plain English ---------- */
const PROBLEMS = {
  NotAllowedError: ['The Camera Is Blocked', 'Click the camera icon in the address bar, choose Allow, then try again.'],
  NotFoundError: ['No Camera Found', 'Plug in a webcam, then try again.'],
  NotReadableError: ['The Camera Is Busy', 'Another app is using the camera. Close that app, then try again.'],
  OverconstrainedError: ['This Camera Will Not Work', 'The camera cannot give a picture the game can use. Try a different webcam.'],
  Insecure: ['The Camera Is Not Available', 'The browser only allows the camera on a secure page. Open the game from its normal link, or play with the mouse.'],
  Lost: ['The Camera Stopped', 'The picture from the webcam has stopped. Check that it is still plugged in, then try again.'],
};
const SAME = { PermissionDeniedError: 'NotAllowedError', SecurityError: 'NotAllowedError', DevicesNotFoundError: 'NotFoundError', TrackStartError: 'NotReadableError', AbortError: 'NotReadableError', ConstraintNotSatisfiedError: 'OverconstrainedError' };
export function cameraProblem(err) {
  const name = typeof err === 'string' ? err : err?.name, noCam = name === 'TypeError' && typeof navigator !== 'undefined' && !navigator.mediaDevices?.getUserMedia;
  const p = PROBLEMS[noCam ? 'Insecure' : SAME[name] ?? name] ?? ['Swing Tracking Did Not Start', 'The game could not follow your movement. Try again, or play with the mouse.'];
  return { title: p[0], text: p[1] };
}

/* ---------- moving around menus ---------- */
/* the nearest box in one direction. from and boxes are { x, y, w, h }, dir is [dx, dy]. Returns an index or -1 */
export function nearest(from, boxes, dir) {
  const mid = b => [b.x + b.w / 2, b.y + b.h / 2], o = mid(from); let best = Infinity, hit = -1;
  boxes.forEach((b, i) => {
    const m = mid(b), dx = m[0] - o[0], dy = m[1] - o[1], along = dx * dir[0] + dy * dir[1]; if (along < 4) return;
    /* boxes that share the row or column count as straight ahead */
    const lap = dir[0] ? Math.min(from.y + from.h, b.y + b.h) - Math.max(from.y, b.y) : Math.min(from.x + from.w, b.x + b.w) - Math.max(from.x, b.x);
    const side = Math.abs(dir[0] ? dy : dx) * (lap > 0 ? .3 : 2.4) + (lap > 0 ? 0 : 40), cost = along + side; if (cost < best) { best = cost; hit = i; }
  });
  return hit;
}
/* gamepad buttons and stick into menu moves. t is seconds; a held direction repeats after a pause */
export class PadNav {
  constructor() { this.held = new Set(); this.dir = ''; this.next = 0; }
  push(pad, t) {
    const out = [], down = i => !!(pad.buttons[i]?.pressed ?? pad.buttons[i]), names = { 0: 'ok', 1: 'back', 3: 'clubs', 4: 'prev', 5: 'next', 9: 'start' };
    for (const i in names) { if (down(i)) { if (!this.held.has(i)) { this.held.add(i); out.push(names[i]); } } else this.held.delete(i); }
    const x = pad.axes?.[0] ?? 0, y = pad.axes?.[1] ?? 0, big = Math.max(Math.abs(x), Math.abs(y)) > (this.dir ? .4 : .6);
    const dir = down(12) ? 'up' : down(13) ? 'down' : down(14) ? 'left' : down(15) ? 'right' : big ? Math.abs(x) > Math.abs(y) ? x < 0 ? 'left' : 'right' : y < 0 ? 'up' : 'down' : '';
    if (dir !== this.dir) { this.dir = dir; if (dir) { out.push(dir); this.next = t + .42; } } else if (dir && t >= this.next) { out.push(dir); this.next = t + .14; }
    return out;
  }
}
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/* ---------- how to play ---------- */
/* small line drawings: c circle, l line, b box (x, y, w, h, corner), t letters. a = amber */
export const ART = {
  back: [['b', 26, 40, 12, 66, 4], ['l', 32, 106, 32, 134], ['l', 16, 134, 48, 134], ['c', 32, 28, 6, 'a'], ['c', 196, 26, 12], ['l', 196, 38, 196, 88], ['l', 196, 88, 182, 134], ['l', 196, 88, 210, 134], ['l', 196, 50, 180, 82], ['l', 196, 50, 212, 82], ['l', 66, 112, 160, 112, 'a'], ['l', 78, 102, 66, 112, 78, 122, 'a'], ['l', 148, 102, 160, 112, 148, 122, 'a']],
  set: [['c', 120, 22, 12], ['l', 120, 34, 120, 80], ['l', 120, 80, 98, 134], ['l', 120, 80, 142, 134], ['l', 119, 98, 100, 46, 140, 46, 121, 98], ['c', 120, 100, 7, 'a'], ['l', 60, 134, 180, 134]],
  swing: [['c', 120, 32, 12], ['l', 120, 44, 120, 88], ['l', 120, 88, 98, 134], ['l', 120, 88, 142, 134], ['l', 104, 54, 136, 54], ['l', 104, 54, 170, 28], ['l', 136, 54, 170, 28], ['c', 173, 26, 7, 'a'], ['l', 196, 44, 190, 74, 172, 100, 146, 116, 120, 121, 94, 116, 68, 100, 50, 74, 44, 44, 'a'], ['l', 33, 57, 44, 44, 57, 55, 'a']],
  hands: [['c', 120, 46, 12], ['l', 120, 58, 120, 100], ['l', 120, 100, 104, 138], ['l', 120, 100, 136, 138], ['l', 120, 66, 140, 66, 156, 42, 146, 14], ['l', 120, 66, 100, 66, 84, 42, 94, 14], ['c', 94, 12, 7, 'a'], ['c', 146, 12, 7, 'a']],
  pull: [['b', 70, 26, 62, 100, 30], ['l', 101, 26, 101, 66], ['l', 70, 66, 132, 66], ['b', 81, 41, 11, 17, 5, 'a'], ['l', 172, 30, 172, 122, 'a'], ['l', 158, 106, 172, 122, 186, 106, 'a']],
  push: [['b', 70, 40, 62, 100, 30], ['l', 101, 40, 101, 80], ['l', 70, 80, 132, 80], ['l', 50, 26, 152, 26], ['l', 172, 138, 172, 36, 'a'], ['l', 158, 52, 172, 36, 186, 52, 'a'], ['c', 172, 14, 8]],
  aim: [['b', 89, 40, 62, 100, 30], ['l', 120, 40, 120, 80], ['l', 89, 80, 151, 80], ['l', 74, 90, 30, 58, 'a'], ['l', 50, 56, 30, 58, 37, 77, 'a'], ['l', 166, 90, 210, 58, 'a'], ['l', 190, 56, 210, 58, 203, 77, 'a'], ['l', 120, 30, 120, 8, 'a'], ['l', 111, 17, 120, 8, 129, 17, 'a']],
  keys: [['b', 20, 20, 54, 50, 10], ['b', 93, 20, 54, 50, 10], ['b', 166, 20, 54, 50, 10], ['b', 78, 86, 84, 50, 10, 'a'], ['t', 47, 55, 'Q'], ['t', 120, 55, 'C'], ['t', 193, 55, 'E'], ['t', 120, 121, 'Esc']],
};
const STEPS = {
  cam: [
    ['back', 'Step Back', 'Stand about 2 metres from the camera, side-on or facing it. It needs to see your head and shoulders.'],
    ['set', 'Set Up', 'Leave the club in the bag. Hold your empty hands together, low and still, as if you had one.'],
    ['swing', 'Swing', 'Swing back, then through. The ball goes by itself at the bottom of your swing.'],
    ['hands', 'Raise A Hand', 'Hold up one hand for a pointer. Close it to click, or hold still. Aim, change club, then lower it. Both hands up pauses.'],
  ],
  mouse: [
    ['pull', 'Take It Back', 'Hold the left button and pull the mouse toward you.'],
    ['push', 'Swing Through', 'Push the mouse forward, past where you started. A faster push hits the ball further.'],
    ['aim', 'Shape It', 'Push straight for a straight shot. Drift to one side and the ball goes that way.'],
    ['keys', 'Change Club', 'Press C to choose a club, or Q and E to step through the bag. Esc pauses.'],
  ],
};
export const HOW = STEPS;
const NOTES = { cam: 'Clear some space first. Speed and tempo are estimates, and webcam shots start straight. The video stays on this computer and is never shown or saved.', mouse: 'With a controller: the shoulder buttons change club, and Start pauses.' };
const NS = 'http://www.w3.org/2000/svg';
function drawing(name) {
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 240 150'); svg.setAttribute('aria-hidden', 'true');
  for (const [k, ...v] of ART[name]) {
    const hot = v[v.length - 1] === 'a', ink = hot ? COLORS.amber : COLORS.cream; if (hot) v.pop();
    const e = document.createElementNS(NS, { c: 'circle', l: 'polyline', b: 'rect', t: 'text' }[k]), set = o => { for (const n in o) e.setAttribute(n, o[n]); };
    if (k === 't') { set({ x: v[0], y: v[1], fill: ink, 'text-anchor': 'middle', 'font-size': 26 }); e.textContent = v[2]; }
    else { set({ fill: 'none', stroke: ink, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); set(k === 'c' ? { cx: v[0], cy: v[1], r: v[2], fill: hot ? ink : 'none' } : k === 'b' ? { x: v[0], y: v[1], width: v[2], height: v[3], rx: v[4] } : { points: v.join(' ') }); }
    svg.append(e);
  }
  return svg;
}

/* ---------- the screens ---------- */
const PANELS = ['pause', 'clubs', 'set', 'how', 'cred', 'oops'], NAMES = { settings: 'set', credits: 'cred', camera: 'oops' }, KEY = 'motion-golf-settings';
function storage() { try { return globalThis.localStorage ?? null; } catch { return null; } }
function make(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
function text(id, t) { const e = $(id); if (e.textContent !== t) e.textContent = t; }

export function createHud({ clubs = [], club, settings, credits = [], store = storage(), onClub = () => {}, onPlay = () => {}, onPause = () => {}, onSetting = () => {}, onMenu = () => {}, onUi = () => {}, onPractice = () => {} } = {}) {
  let saved = {}; try { saved = JSON.parse(store?.getItem(KEY)) || {}; } catch { /* a damaged save just means the defaults */ }
  const cfg = clean({ ...DEFAULTS, ...settings, ...saved }), shots = [], timers = {};
  let base = 'load', mode = '', paused = false, current = clubs.find(c => c.id === club) ?? clubs.find(c => /7.?iron/i.test(c.name)) ?? clubs[0] ?? null, tab = 'cam', ask = 0, wanted = '', retry = null, shownK = 0, flying = false, askedFull = false, failed = false, had = false;
  const open = () => PANELS.filter(id => $(id).open).pop() ?? null, last = () => shots[shots.length - 1] ?? null;
  const mine = id => shots.filter(s => s.club === (id ?? current?.id));

  /* ---- settings ---- */
  function clean(s) { const v = (x, d) => num(x) === null ? d : Math.round(clamp(+x, 0, 1) * 10) / 10; return { music: v(s.music, DEFAULTS.music), sfx: v(s.sfx, DEFAULTS.sfx), hand: s.hand === 'left' ? 'left' : 'right', units: s.units === 'm' ? 'm' : 'yd', aim: s.aim !== false, replay: s.replay !== false }; }
  function paint() {
    $('vMusic').value = cfg.music; $('vSfx').value = cfg.sfx;
    for (const [id, on] of [['sHand', cfg.hand], ['sUnits', cfg.units], ['sAim', cfg.aim ? 'on' : 'off'], ['sReplay', cfg.replay ? 'on' : 'off'], ['hTabs', tab]]) for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.k === on));
  }
  function setting(key, value) {
    const next = clean({ ...cfg, [key]: value })[key]; if (next === cfg[key]) return paint(); cfg[key] = next;
    try { store?.setItem(KEY, JSON.stringify(cfg)); } catch { /* private windows cannot save, the setting still works now */ }
    paint(); if (key === 'units') { chip(); card(); map(); liveKeys = ''; } onSetting(key, next);
  }

  /* ---- opening and closing ---- */
  function mark() { document.body.dataset.screen = base; if (open()) document.body.dataset.open = open(); else delete document.body.dataset.open; }
  function setPaused(v) { if (v === paused) return; paused = v; onPause(v); }
  function lift(id, focus) { const d = $(id); if (id === 'pause') $('pTry').hidden = mode !== 'cam'; if (!d.open) d.showModal(); mark(); ($(focus) ?? d.querySelector('.go') ?? d.querySelector('button'))?.focus({ preventScroll: true }); }
  function shut(id) { const d = $(id); if (d.open) d.close(); after(id); }
  /* runs once a panel is gone, however it was closed */
  function after(id) {
    mark(); if (open()) return;
    if (id === 'oops' && base === 'play' && paused) return lift('pause', 'pGo');
    if (base === 'play') { setPaused(false); document.activeElement?.blur?.(); }
  }
  function closeAll() { for (const id of [...PANELS].reverse()) if ($(id).open) $(id).close(); }
  /* a panel opened straight from play (the club picker) gives way, so there is never one panel hiding behind another */
  function pause() { if (base !== 'play') return; if (!$('pause').open && open() !== 'oops') { closeAll(); lift('pause', 'pGo'); } setPaused(true); }
  function show(name) {
    name = NAMES[name] ?? name;
    if (name === 'pause') return pause(); if (name === 'set') return lift('set', 'sNo'); if (name === 'cred') return lift('cred', 'rNo'); if (name === 'how') return how(); if (name === 'clubs') return pick();
    if (!['load', 'menu', 'play'].includes(name)) throw new Error(`hud.show: no screen called ${name}`);
    closeAll(); base = name; if (name === 'play' && wanted) mode = wanted; if (name === 'load') { clearLoad(); shownK = 0; bar(0); }
    $('load').classList.toggle('off', name !== 'load'); $('menu').hidden = name !== 'menu'; $('hud').hidden = name !== 'play'; idle(); mark(); setPaused(false);
    if (name === 'menu') { live(null); $('goCam').focus({ preventScroll: true }); } else document.activeElement?.blur?.();
    if (name === 'play') map();
  }
  /* a webcam still starting up belongs to the play the player just left */
  function toMenu() { ask++; show('menu'); mode = wanted = ''; onMenu(); }

  /* ---- loading ---- */
  function bar(k) { $('loadBar').querySelector('i').style.width = `${Math.round(k * 1000) / 10}%`; $('loadBar').setAttribute('aria-valuenow', String(Math.round(k * 100))); }
  function clearLoad() { failed = false; $('load').classList.remove('bad'); $('again').hidden = true; }
  function progress(k, words) { if (failed) return; shownK = Math.max(shownK, clamp(num(k) ?? 0, 0, 1)); bar(shownK); if (words) text('loadT', words); }
  function fail(words) { failed = true; closeAll(); base = 'load'; $('load').classList.remove('off'); $('load').classList.add('bad'); $('menu').hidden = $('hud').hidden = true; text('loadT', words || 'Something went wrong. Try again to reload the range.'); $('again').hidden = false; mark(); $('again').focus(); }

  /* ---- starting to play ---- */
  /* the button keeps the focus while the webcam starts: truly disabling it would drop the focus onto the mouse button */
  function idle() { $('goCam').setAttribute('aria-disabled', 'false'); text('goSay', 'Stand back and swing. No club needed.'); }
  async function start(kind) {
    if (kind === 'cam' && $('goCam').getAttribute('aria-disabled') === 'true') return;
    const me = ++ask; wanted = kind; if (kind === 'cam') { $('goCam').setAttribute('aria-disabled', 'true'); text('goSay', 'Starting The Webcam'); } else idle();
    try {
      const ok = await onPlay(kind, words => { if (me === ask && kind === 'cam') text('goSay', words); });
      if (me !== ask) return; idle(); if (ok === false) { wanted = ''; return; } mode = kind; if (base !== 'play') show('play'); else live(null);
    } catch (e) { if (me !== ask) return; wanted = ''; idle(); if (kind === 'cam') return camera(e); console.error(e); fail(); }
  }
  function camera(err, again) {
    const p = cameraProblem(err); text('eT', p.title); text('eD', p.text); retry = again ?? (() => start('cam')); if (base === 'play') setPaused(true); lift('oops', 'eGo');
  }

  /* ---- clubs ---- */
  const about = c => { const d = num(c?.carryYd); return !(d > 0) ? '' : `Carries ${cfg.units === 'm' ? Math.round(d / YD) + ' m' : Math.round(d) + ' yd'}`; };
  function chip() { if (!current) return; text('cClub', current.name); text('cCarry', about(current)); }
  function setClub(id, tell) { const c = clubs.find(q => q.id === id); if (!c || c === current) return; current = c; chip(); map(); if (tell) onClub(c.id); }
  function step(n) { if (!clubs.length || flying) return; setClub(clubs[clamp(clubs.indexOf(current) + n, 0, clubs.length - 1)].id, true); onUi('hover'); }
  function pick() {
    if (flying && !paused) return; const box = $('kList'), sets = [['Woods And Hybrids', /driver|wood|hybrid/i], ['Irons', /iron/i], ['Wedges', /./]], used = new Set(); box.replaceChildren();
    sets.forEach(([title, re], i) => {
      const row = clubs.filter(c => !used.has(c.id) && re.test(c.name)); if (!row.length) return; const s = make('section'), d = make('div'); d.id = `kRow${i}`;
      for (const c of row) { used.add(c.id); const b = make('button', c.name); b.dataset.k = c.id; b.setAttribute('aria-pressed', String(c === current)); b.append(make('span', about(c))); d.append(b); } s.append(make('h3', title), d); box.append(s);
    });
    lift('clubs'); box.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
  }

  /* ---- the play screen ---- */
  let liveKeys = '', hintKey = ''; const cells = {};
  /* one fixed cell per letter: the font has no equal-width figures, so plain text would shake while it counts */
  function count(id, t) { const c = cells[id] ||= []; if (c.length !== t.length) { cells[id] = [...t].map(q => make('u', q)); $(id).replaceChildren(...cells[id]); } else c.forEach((u, i) => { if (u.textContent !== t[i]) u.textContent = t[i]; }); }
  function land() { flying = false; $('live').hidden = true; liveKeys = ''; }
  function live(v) {
    if (!v) { if (flying) { land(); $('card').hidden = !had; map(); } return; }
    if (!flying) { flying = true; had = !$('card').hidden; $('live').hidden = false; $('card').hidden = $('map').hidden = true; }
    const d = distance(v.distance, cfg.units), h = height(v.height, cfg.units), k = `${d.value}|${h.value}`; if (k === liveKeys) return; liveKeys = k;
    count('lD', d.value); text('lDu', d.unit); count('lH', h.value); text('lHu', h.unit);
  }
  function shot(data) { const s = readShot(data, current?.id, clubs); shots.push(s); while (mine(s.club).length > 12) shots.splice(shots.findIndex(q => q.club === s.club), 1); land(); card(); $('card').hidden = false; map(); return s; }
  function card() {
    const s = last(); if (!s) return; text('cName', s.name); const g = $('cGrid'); g.replaceChildren();
    for (const q of stats(s, cfg.units)) { const d = make('div'), dt = make('dt', q.label), dd = make('dd', q.value); d.dataset.k = q.key; if (q.est) dt.append(make('i', 'Est.')); if (q.unit) dd.append(make('i', q.unit)); d.append(dt, dd); g.append(d); }
    text('cNote', s.est.length ? 'Est. = Estimated From Your Webcam' : ''); $('cNote').hidden = !s.est.length;
  }
  function map() {
    const list = mine(), box = $('map'); box.hidden = !list.length || flying; if (box.hidden) return;
    const carry = list.map(s => s.carry).filter(v => v !== null), a = carry.length ? distance(carry.reduce((x, y) => x + y, 0) / carry.length, cfg.units) : null; text('mapF', a ? `Average Carry ${a.value} ${a.unit}` : '');
    const c = $('mapC'), r = c.getBoundingClientRect(), k = Math.min(2, globalThis.devicePixelRatio || 1), w = Math.round((r.width || 354) * k), h = Math.round((r.height || 400) * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d'); if (ctx) drawMap(ctx, w, h, list, { units: cfg.units });
  }
  function hint(t = '', tone = '') { const k = `${tone}|${t}`; if (k === hintKey) return; hintKey = k; text('hint', t || ''); $('hint').hidden = !t; $('hint').classList.toggle('warn', tone === 'warn'); }

  /* ---- how to play and credits ---- */
  function steps() {
    const box = $('hSteps'); box.replaceChildren(); for (const [art, title, words] of STEPS[tab]) { const li = make('li'); li.append(drawing(art), make('h3', title), make('p', words)); box.append(li); }
    text('hNote', NOTES[tab]); text('hGo', tab === 'cam' ? 'Play With Webcam' : 'Play With Mouse'); $('hGo').hidden = base !== 'menu'; paint();
  }
  function how(which) { tab = which ?? (base === 'play' && mode ? mode : tab); steps(); lift('how', base === 'menu' ? 'hGo' : 'hNo'); }
  /* groups: [{ title, items: [text or { name, by, licence, url, note }] }] */
  function setCredits(groups) {
    const box = $('rList'); box.replaceChildren();
    for (const g of groups?.length ? groups : [{ title: 'Motion Golf', items: ['A Jakey Snakey Studios game.'] }]) {
      if (g.title) box.append(make('h3', g.title));
      for (const it of g.items ?? []) {
        if (typeof it === 'string') { box.append(make('p', it)); continue; } const p = make('p'), safe = /^https?:\/\//i.test(it.url ?? '');
        if (safe) { const a = make('a', it.name); a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); } else p.append(make('span', it.name ?? ''));
        p.append(make('span', [it.by && ` by ${it.by}`, it.licence && `, ${it.licence}`, it.note && `. ${it.note}`].filter(Boolean).join(''))); box.append(p);
      }
    }
  }
  const scroll = n => { const b = $('rList'); b.scrollTop += n * (b.clientHeight || 500) * .7; };

  /* ---- full screen. Escape leaves it without telling the page, so play pauses then too ---- */
  async function full() {
    askedFull = true; try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { askedFull = false; for (const b of document.querySelectorAll('.full')) b.textContent = 'Click With Mouse'; clearTimeout(timers.full); timers.full = setTimeout(fullWords, 2500); }
  }
  function fullWords() { for (const b of document.querySelectorAll('.full')) b.textContent = document.fullscreenElement ? 'Exit Full Screen' : 'Full Screen'; }
  document.addEventListener('fullscreenchange', () => { fullWords(); if (!document.fullscreenElement && !askedFull) pause(); askedFull = false; });

  /* ---- keyboard and gamepad ---- */
  const root = () => { const id = open(); return id ? $(id) : base === 'menu' ? $('menu') : base === 'load' && !$('again').hidden ? $('load') : null; };
  const boxOf = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const keys = on => document.body.classList.toggle('keys', on);
  function move(name) {
    const r = root(), v = DIRS[name]; if (!r) return false; const at = document.activeElement;
    if (at?.type === 'range' && v[0]) { nudge(at.id === 'vMusic' ? 'music' : 'sfx', v[0]); return true; }
    if (r.id === 'cred' && v[1]) { scroll(v[1] * .3); return true; }
    const all = [...r.querySelectorAll('button,input')].filter(q => !q.disabled && q.getBoundingClientRect().width > 0); let to = null;
    if (!all.includes(at)) to = r.querySelector('[aria-pressed=true]') ?? r.querySelector('.go') ?? all[0]; else { const rest = all.filter(q => q !== at), i = nearest(boxOf(at), rest.map(boxOf), v); to = rest[i] ?? null; }
    if (to) { to.focus(); to.scrollIntoView?.({ block: 'nearest' }); onUi('hover'); } return true;
  }
  function back() { const id = open(); if (id) { onUi('back'); shut(id); } }
  function command(c) {
    if (DIRS[c]) return move(c); if (c === 'back') return back(); if (c === 'ok') { const r = root(), at = document.activeElement; if (!r) return; if (r.contains(at) && at !== r) at.click(); else move('down'); return; }
    if (c === 'start') { if (open() === 'pause') back(); else if (!open()) pause(); return; } if (base !== 'play' || open()) return; if (c === 'clubs') pick(); else if (c === 'prev') step(-1); else if (c === 'next') step(1);
  }
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
    if (dir) { if (root()) { keys(true); if (move(dir)) e.preventDefault(); } return; }
    if (e.repeat || base !== 'play' || open()) return; const c = { Escape: 'start', KeyC: 'clubs', KeyQ: 'prev', KeyE: 'next' }[e.code]; if (c) { e.preventDefault(); command(c); }
  });
  document.addEventListener('pointerdown', () => keys(false));
  const pads = new Map(); let looping = false;
  function poll(now) {
    const list = [...(navigator.getGamepads?.() ?? [])].filter(p => p?.connected); if (!list.length) { looping = false; pads.clear(); return; }
    requestAnimationFrame(poll); for (const p of list) { if (!pads.has(p.index)) pads.set(p.index, new PadNav()); const got = pads.get(p.index).push(p, now / 1000); if (got.length && document.hasFocus?.() !== false) { keys(true); got.forEach(command); } }
  }
  const wake = () => { if (!looping && typeof requestAnimationFrame === 'function') { looping = true; requestAnimationFrame(poll); } };
  globalThis.addEventListener?.('gamepadconnected', wake); globalThis.addEventListener?.('resize', () => { if (base === 'play') map(); });

  /* ---- buttons ---- */
  const nudge = (key, n) => setting(key, cfg[key] + n * .1);
  const on = (id, fn, sound = 'press') => { $(id).addEventListener('click', () => { if (sound) onUi(sound); fn(); }); }, choose = (id, fn) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) { onUi('press'); fn(b.dataset.k); } });
  on('goCam', () => start('cam'), 'confirm'); on('goMouse', () => start('mouse'), 'confirm'); on('bHow', () => how()); on('bSet', () => show('set')); on('bCred', () => show('cred'));
  for (const b of document.querySelectorAll('.full')) b.addEventListener('click', () => { onUi('press'); full(); });
  on('pGo', () => shut('pause')); on('pClub', pick); on('pTry', () => { shut('pause'); onPractice(); }); on('pHow', () => how()); on('pSet', () => show('set')); on('pMenu', toMenu); on('bPause', pause);
  on('cPrev', () => { step(-1); document.activeElement?.blur?.(); }, ''); on('cNext', () => { step(1); document.activeElement?.blur?.(); }, ''); on('cOpen', pick);
  choose('kList', id => { setClub(id, true); if (paused) { $('clubs').close(); shut('pause'); } else shut('clubs'); }); on('kNo', () => shut('clubs'), 'back');
  on('musicDown', () => nudge('music', -1)); on('musicUp', () => nudge('music', 1)); on('sfxDown', () => nudge('sfx', -1)); on('sfxUp', () => nudge('sfx', 1));
  $('vMusic').addEventListener('input', () => setting('music', $('vMusic').value)); $('vSfx').addEventListener('input', () => setting('sfx', $('vSfx').value));
  choose('sHand', k => setting('hand', k)); choose('sUnits', k => setting('units', k)); choose('sAim', k => setting('aim', k === 'on')); choose('sReplay', k => setting('replay', k === 'on')); on('sNo', () => shut('set'), 'back');
  choose('hTabs', k => { tab = k; steps(); }); on('hNo', () => shut('how'), 'back'); on('hGo', () => { shut('how'); start(tab); });
  on('rNo', () => shut('cred'), 'back'); on('rUp', () => scroll(-1)); on('rDown', () => scroll(1));
  on('eGo', () => { $('oops').close(); mark(); retry?.(); }); on('eMouse', () => { closeAll(); mark(); setPaused(false); start('mouse'); }); on('eNo', () => shut('oops'), 'back');
  for (const id of PANELS) { $(id).addEventListener('cancel', e => { e.preventDefault(); if (open() === id) { onUi('back'); shut(id); } }); $(id).addEventListener('close', () => after(id)); }

  clearLoad(); progress(globalThis.bootBar?.() ?? 0); setCredits(credits); paint(); chip(); idle(); fullWords(); mark();
  /* a gamepad already in use before this page was ready does not announce itself again */
  wake();
  return {
    show, shot, live, hint, progress, fail, camera, pause, resume: () => { if (paused) { closeAll(); after('pause'); } }, credits: setCredits, root,
    club: id => setClub(id, false), card: v => { $('card').hidden = !v || !last(); }, history: id => id ? mine(id) : [...shots],
    /* load the lettering before drawing on a canvas, or the first picture uses the wrong font */
    fonts: () => document.fonts ? Promise.all(['40px Righteous', '40px Limelight'].map(f => document.fonts.load(f))) : Promise.resolve(),
    handsSkip: ['bFull', 'sFull'],
    get screen() { return open() ?? base; }, get busy() { return base !== 'play' || paused || !!open(); }, get paused() { return paused; }, get mode() { return mode; }, get last() { return last(); }, get current() { return current?.id ?? ''; }, get settings() { return { ...cfg }; },
  };
}

/* ---------- pictures drawn on a canvas ---------- */
const font = px => `${px}px Righteous, "Segoe UI", sans-serif`;
function fit(ctx, words, px, max) { ctx.font = font(px); const w = ctx.measureText(words).width; if (w <= max) return px; px = Math.floor(px * max / w); ctx.font = font(px); return px; }
function box(ctx, x, y, w, h, r, fill, line, wide = 3) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); if (line) { ctx.strokeStyle = line; ctx.lineWidth = wide; ctx.stroke(); } }
/* fills the canvas with the screen's green, then centres a W by H picture in it */
function screen(ctx, w, h, W, H) { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#08221c'); g.addColorStop(1, '#0e3624'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); const k = Math.min(w / W, h / H); ctx.translate((w - W * k) / 2, (h - H * k) / 2); ctx.scale(k, k); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineCap = ctx.lineJoin = 'round'; }
function trace(ctx, pts, color, wide) { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.strokeStyle = color; ctx.lineWidth = wide; ctx.stroke(); }
function dot(ctx, x, y, r, color) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
const STEP = [5, 10, 20, 30, 40, 50, 60, 80, 100];
const reach = s => s.line.reduce((m, p) => Math.max(m, p[0]), 0);

/* the big screens in the lounge, 1600 x 920: the last shot from behind, with the shots before it */
export function drawTv(ctx, w, h, shot, history = [], { units = 'yd' } = {}) {
  ctx.save(); screen(ctx, w, h, 1600, 920);
  const now = shot ? readShot(shot) : null, old = (history ?? []).filter(s => s && s !== shot).slice(-5).map(s => readShot(s)), far = toUnits(Math.max(0, ...[now, ...old].filter(Boolean).map(reach)), units);
  const step = !now && !old.length ? 50 : STEP.find(s => s * 6 >= far) ?? 100, cx = 640, by = 800, px = 90 / step, wide = v => 430 - 38 * v / step;
  for (let i = 0; i < 7; i++) { const y = by - 90 * i, s = 430 - 38 * i; ctx.beginPath(); ctx.ellipse(cx, y, s, 22, 0, 0, Math.PI * 2); ctx.strokeStyle = COLORS.ring; ctx.lineWidth = 3; ctx.stroke(); if (i) { ctx.font = font(30); ctx.fillStyle = COLORS.dim; ctx.fillText(String(i * step), cx + s + 14, y + 10); } }
  /* sideways is drawn at twice the scale of distance, so a small curve can be seen across the room */
  const place = p => { const d = toUnits(p[0], units), s = wide(d); return [cx + clamp(toUnits(p[1], units) * px * 2 * s / 430, -s, s), Math.max(190, by - d * px - toUnits(p[2], units) * px)]; };
  for (const s of old) { const q = s.line.map(place); if (q.length > 1) { trace(ctx, q, COLORS.old, 4); dot(ctx, ...q[q.length - 1], 9, COLORS.old); } }
  if (now?.line.length > 1) { const q = now.line.map(place); ctx.save(); ctx.shadowColor = COLORS.amber; ctx.shadowBlur = 24; trace(ctx, q, COLORS.amber, 8); ctx.restore(); dot(ctx, ...q[q.length - 1], 11, COLORS.amber); }
  ctx.fillStyle = COLORS.cream; ctx.font = font(66); ctx.fillText('Last Shot', 60, 106); ctx.fillStyle = COLORS.amber; ctx.font = font(40); ctx.fillText(now ? now.name || '' : 'Hit A Ball To Begin', 62, 162);
  const all = stats(now ?? readShot({}), units);
  ['carry', 'ball', 'launch', 'tempo'].forEach((key, i) => {
    const q = all.find(s => s.key === key), y = 60 + i * 205; box(ctx, 1150, y, 390, 180, 22, COLORS.tile, COLORS.brass); ctx.font = font(34); ctx.fillStyle = COLORS.dim; ctx.fillText(q.label, 1180, y + 50);
    if (q.est) { ctx.fillStyle = COLORS.amber; ctx.textAlign = 'right'; ctx.fillText('Est.', 1512, y + 50); ctx.textAlign = 'left'; }
    ctx.fillStyle = COLORS.cream; ctx.font = font(92); ctx.fillText(q.value, 1180, y + 146); const x = 1192 + ctx.measureText(q.value).width; ctx.fillStyle = COLORS.amber; ctx.font = font(38); ctx.fillText(q.unit, x, y + 146);
  });
  ctx.restore();
}

/* the touch screen beside the tee, 1000 x 700. Shows six clubs and always includes the one in hand.
   Returns the buttons as { id, x, y, w, h } in canvas pixels; the last one is 'next' */
const SIX = [/driver/i, /3.?wood/i, /5.?iron/i, /7.?iron/i, /9.?iron/i, /pitching|wedge/i];
export function consoleClubs(clubs, id) {
  if (clubs.length <= 6) return [...clubs]; const six = SIX.map(re => clubs.find(c => re.test(c.name))).filter((c, i, a) => c && a.indexOf(c) === i); for (const c of clubs) if (six.length < 6 && !six.includes(c)) six.push(c);
  const at = clubs.findIndex(c => c.id === id); if (at >= 0 && !six.includes(clubs[at])) { let best = 0; six.forEach((c, i) => { if (Math.abs(clubs.indexOf(c) - at) < Math.abs(clubs.indexOf(six[best]) - at)) best = i; }); six[best] = clubs[at]; }
  return six.sort((a, b) => clubs.indexOf(a) - clubs.indexOf(b));
}
export function drawConsole(ctx, w, h, { clubs = [], club = '', button = 'Next Ball' } = {}) {
  ctx.save(); screen(ctx, w, h, 1000, 700); const k = Math.min(w / 1000, h / 700), ox = (w - 1000 * k) / 2, oy = (h - 700 * k) / 2, hits = [], hit = (id, x, y, a, b) => hits.push({ id, x: ox + x * k, y: oy + y * k, w: a * k, h: b * k });
  ctx.fillStyle = COLORS.cream; ctx.font = font(62); ctx.fillText('Choose A Club', 50, 98); ctx.textAlign = 'center';
  consoleClubs(clubs, club).forEach((c, i) => {
    const x = 50 + (i % 3) * 305, y = 150 + Math.floor(i / 3) * 195, on = c.id === club; box(ctx, x, y, 285, 170, 24, on ? COLORS.amber : COLORS.key, COLORS.brass, 4); hit(c.id, x, y, 285, 170); ctx.fillStyle = on ? '#18221c' : COLORS.cream;
    ctx.font = font(52); const words = ctx.measureText(c.name).width > 250 ? c.name.split(' ') : [c.name]; if (words.length > 1) { const px = Math.min(...words.map(t => fit(ctx, t, 48, 250))); ctx.font = font(px); words.forEach((t, j) => ctx.fillText(t, x + 142, y + 102 + (j - (words.length - 1) / 2) * 56)); } else ctx.fillText(c.name, x + 142, y + 104);
  });
  box(ctx, 50, 560, 895, 100, 24, COLORS.ember); hit('next', 50, 560, 895, 100); ctx.fillStyle = COLORS.cream; fit(ctx, button, 54, 840); ctx.fillText(button, 497, 629); ctx.restore(); return hits;
}

/* the small map of recent shots, seen from above */
export function drawMap(ctx, w, h, history = [], { units = 'yd' } = {}) {
  ctx.save(); ctx.clearRect(0, 0, w, h); const k = Math.min(w / 354, h / 400), W = w / k, H = h / k; ctx.scale(k, k); ctx.lineCap = ctx.lineJoin = 'round';
  const list = history.filter(Boolean).map(s => readShot(s)).filter(s => s.line.length > 1), far = Math.max(1, ...list.map(s => toUnits(reach(s), units))), wide = Math.max(1, ...list.flatMap(s => s.line.map(p => Math.abs(toUnits(p[1], units)))));
  const step = STEP.find(s => s * 4 >= far) ?? 100, rows = Math.max(1, Math.ceil(far / step)), base = H - 14, cx = (W - 54) / 2, up = (H - 40) / (rows * step), side = Math.min(up, (cx - 10) / wide);
  for (let i = 1; i <= rows; i++) { const y = base - i * step * up; ctx.beginPath(); ctx.moveTo(4, y); ctx.lineTo(W - 62, y); ctx.strokeStyle = COLORS.ring; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#a3c0ae'; ctx.font = font(26); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(String(i * step), W - 2, y); }
  list.forEach((s, i) => { const on = i === list.length - 1, q = s.line.map(p => [cx + toUnits(p[1], units) * side, base - toUnits(p[0], units) * up]), c = on ? COLORS.amber : '#79a78c'; trace(ctx, q, c, on ? 5 : 2.5); dot(ctx, ...q[q.length - 1], on ? 8 : 5.5, c); });
  dot(ctx, cx, base, 6, COLORS.cream); ctx.restore();
}
