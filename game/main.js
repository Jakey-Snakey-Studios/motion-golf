/* Motion Golf, the driving range. Joins the parts: room, outfield, club, swing readers, ball flight, sound and screens. */
import * as THREE from 'three';
import * as A from './audio.js';
import { CLUBS, clubById } from './clubs.js';
import { strike } from './shot.js';
import { simulate, at } from './flight.js';
import { TARGETS } from './ground.js';
import { MouseSwing } from './mouse.js';
import { GolfSwing } from './golfswing.js';
import { SwingView } from './smooth.js';
import { rebuild } from './replay.js';
import { SwingNet } from './swingnet.js';
import WEIGHTS from './swingnet.weights.js';
import { createHud, drawConsole, drawTv } from './hud.js';
import { createStage } from './stage.js';
import { loadOutfield, createOutfield } from './outfield.js';
import { createClub } from './club.js';
import { createHands } from './hands.js';
import { openWebcam } from './webcam.js';
import { CREDITS } from './credits.js';

const Q = new URLSearchParams(location.search), TEST = Q.has('test'), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), $ = id => document.getElementById(id);
/* the new corner golfer is on trial: add ?golfer to the address */
const GOLFER = Q.has('golfer');
const BALL = [0, .1, -.15], EYE = V(-.35, 1.7, 2.3), PITCH = -.2, FOV = 58, LOOK_MAX = .9;

/* ---------- the picture ---------- */
const R = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(FOV, 16 / 9, .05, 1200);
R.info.autoReset = false;
let S = null, out = null, club = null, W = 0, H = 0;
function size() {
  W = innerWidth; H = innerHeight; R.setPixelRatio(Math.min(devicePixelRatio || 1, Math.max(1, 1920 / W))); R.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); mouse.resize(H);
  const b = R.getDrawingBufferSize(new THREE.Vector2()); S?.setSize(b.x, b.y);
}
addEventListener('resize', size);

/* ---------- state ---------- */
const G = { phase: 'load', club: '7i', t: 0, shot: null, wait: 0, next: 0, seed: 0 }, look = { yaw: 0, pitch: PITCH, wy: 0, wp: PITCH, drag: null, back: false }, history = [];
const saved = (() => { try { return JSON.parse(localStorage.getItem('motion-golf-swing')) || {}; } catch { return {}; } })();
const keep = () => { try { localStorage.setItem('motion-golf-swing', JSON.stringify({ mouse: mouse.toJSON(), cam: body.toJSON() })); } catch { /* private window: nothing to keep */ } };
/* face down the range again, the short way round, however many times the player has turned */
const home = () => { look.wy = Math.round(look.wy / 6.283185) * 6.283185; look.wp = PITCH; };
const rightHanded = () => hud.settings.hand !== 'left';

/* ---------- swings ---------- */
const mouse = new MouseSwing({ onState: s => swingState(s, 'mouse'), onSwing: s => swung(s) }).calibrate(saved.mouse);
const flow = new SwingView(), net = new SwingNet(WEIGHTS), body = new GolfSwing({ net, onState: s => swingState(s, 'cam'), onSwing: s => swung(s) }).calibrate(saved.cam);
function swingState(s, from) {
  if (G.phase !== 'ready' || hud.busy || hud.mode !== from) return;
  if (s === 'address' || s === 'back') home();
  if (s === 'down') A.whoosh(clamp((from === 'mouse' ? mouse.top / Math.max(.05, mouse.far) : -body.pose.angle / 110) || .8, .2, 1));
}
function swung(s) {
  if (hud.busy || hud.mode !== s.source) return;
  if (s.practice) { A.ui('confirm'); return; }
  /* the hit is known a moment before the drawn club gets there: the ball waits for the club, so it is one swing, one hit */
  if (s.source === 'cam') { due = { s, wait: .24 }; return; } launch(s);
}
let due = null;
function launch(s) {
  /* a webcam player who swings again while the last ball is still out gets a new one at once: its numbers are kept, and no swing is ever ignored */
  if (s.source === 'cam' && (G.phase === 'done' || G.phase === 'fly' && G.t > .8)) { if (G.phase === 'fly') finish(); teeUp(true); }
  if (G.phase !== 'ready') return;
  const c = clubById(G.club), hit = strike(c, { ...s, hand: hud.settings.hand }), fl = simulate({ speed: hit.speed, vla: hit.vla, hla: hit.hla, back: hit.back, side: hit.side, from: BALL });
  A.strikeSound(c, hit, hit.clubSpeed); A.duck(.55); keep();
  G.shot = { swing: s, strike: hit, flight: fl, club: c.id }; G.t = 0; G.next = 0; G.clip = null; G.phase = 'fly'; G.endAt = Math.max(1.2, Math.min(fl.time, fl.land.t + 3.2)); follow.on = false; hud.hint('');
  S.ball.visible = S.blob.visible = false; G.away = false; out.ball.place(...BALL); out.tracer.start([1, .45, .12]); out.tracer.push(...BALL);
}
function finish() {
  again(); /* the rebuilt swing knows its tempo better than the live one did */
  const s = G.shot, rec = hud.shot({ swing: s.swing, strike: s.strike, flight: s.flight, club: s.club }); history.push(rec); if (history.length > 12) history.shift();
  out.tracer.end(); A.duck(1); G.phase = 'done'; G.wait = replay.s ? replay.long + 1.2 : 1.7; tv(rec);
  const T = TARGETS[s.flight.target]; hud.hint(T ? `${T.name} Target` : ''); shown = '';
}
/* ---------- the swing replay: on trial with the corner golfer ---------- */
const replay = { s: null, t: 0, long: 0, last: 0, hold: 0 }, box = document.createElement('section'); box.id = 'replay'; box.className = 'panel'; box.hidden = true; box.setAttribute('aria-label', 'Swing Replay');
box.innerHTML = '<h3>Swing Replay</h3><div></div><dl><div><dt>Backswing</dt><dd></dd></div><div><dt>Downswing</dt><dd></dd></div><div><dt>Tempo</dt><dd></dd></div></dl>'; document.body.append(box); const stage3 = box.children[1], says = box.querySelectorAll('dd'), SLOW = .34;
function again() {
  replay.s = null; const s = G.shot?.swing; if (!GOLFER || !s || s.source !== 'cam' || hud.settings.replay === false) return; const r = rebuild(G.clip ?? body.a, s.t, clamp((body.own?.turn ?? 130) * 1.25 / 130, .6, 1.6)); if (!r) return;
  s.back = r.back; s.down = r.down; s.tempo = G.shot.strike.tempo = r.tempo; replay.s = r; replay.t = replay.last = r.from; replay.hold = 0; replay.left = false; replay.long = (r.to - r.from) / SLOW + .9; mini?.clear(); [`${r.back.toFixed(2)} s`, `${r.down.toFixed(2)} s`, `${r.tempo.toFixed(1)} : 1`].forEach((t, i) => { says[i].textContent = t; });
}
function playback(dt) {
  const r = replay.s, on = !!r && G.phase === 'done' && hud.mode === 'cam' && hud.screen === 'play' && !hud.busy; if (box.hidden === on) box.hidden = !on; if (!on) return;
  /* taking a fresh stance or starting back: the player wants the next one, so the replay steps aside. Someone who never left the ball gets to see it all */
  if (body.state !== 'address') replay.left = true; replay.hold = body.state === 'address' && replay.left ? replay.hold + dt : 0; if (replay.hold > .6 || body.state === 'back' && flow.x < -25) { box.hidden = true; teeUp(); return; }
  replay.t = Math.min(r.to, replay.t + dt * SLOW); while (replay.last < replay.t) { replay.last = Math.min(replay.t, replay.last + .002); const x = r.at(replay.last); mini.pose({ angle: x, phase: replay.last < r.top ? 'back' : x < 0 ? 'down' : 'through' }, .0167); mini.mark(replay.last >= r.top); }
  const x = r.at(replay.t); mini.show(stage3, { angle: x, phase: replay.t < r.top ? 'back' : x < 0 ? 'down' : 'through' }, .05, rightHanded());
}
function teeUp(quiet) {
  G.phase = 'ready'; G.shot = null; replay.s = null; G.away = false; follow.on = false; S.ball.position.set(...BALL); S.ball.visible = S.blob.visible = true; S.blob.position.set(BALL[0], S.matY + .002, BALL[2]); S.blob.scale.set(.07, 1, .07); out.ball.hide(); if (!quiet) A.teeUp(); hud.hint(''); shown = '';
}

/* ---------- screens and settings ---------- */
let plays = 0, want = '', shown = '', tvS = null, conS = null, hits = [];
const hud = createHud({
  clubs: CLUBS, club: '7i', credits: CREDITS,
  onClub: id => { G.club = id; club?.use(id); consoleDraw(); },
  onPlay: async (kind, say) => {
    const n = ++plays; want = kind; A.unlock(); sound(); if (kind === 'cam') await webcam(say); else closeCam();
    /* the player chose something else while the camera was starting */
    if (n !== plays) { if (want === 'mouse') closeCam(); return false; }
    home(); teeUp(true); return true;
  },
  onPause: p => { if (p) { mouse.cancel(); body.reset(); look.drag = null; A.duck(.35); } else A.duck(G.phase === 'fly' ? .55 : 1); },
  onSetting: (k, v) => { if (k === 'music' || k === 'sfx') A.setVol({ [k]: v }); if (k === 'hand') handed(v); if (k === 'units') tv(history[history.length - 1]); },
  onMenu: () => { plays++; want = ''; mouse.cancel(); body.reset(); out?.tracer.clear(); if (S) teeUp(true); A.duck(1); home(); },
  onUi: n => { A.unlock(); A.ui(n); },
  onPractice: () => { if (G.phase !== 'ready') { if (G.phase === 'fly') finish(); teeUp(true); } body.reset(); practice(); },
});
function sound() { A.setVol(hud.settings); A.place('range'); A.neighbour(true); if (!G.music) { G.music = true; A.music(0); } }
/* browsers only allow sound after a click or key */
for (const n of ['pointerdown', 'keydown']) addEventListener(n, () => { A.unlock(); sound(); }, { once: true });
function handed(v) { mouse.hand = body.hand = v; body.reset(); club?.side(v !== 'left'); }
function consoleDraw() { if (!conS) return; hits = drawConsole(conS.ctx, conS.w, conS.h, { clubs: CLUBS, club: G.club }); conS.show(); }
function tv(rec) { if (!tvS) return; drawTv(tvS.ctx, tvS.w, tvS.h, rec ?? null, history, { units: hud.settings.units }); tvS.show(); }

/* ---------- mouse, keys and the touch screen by the tee ---------- */
const ray = new THREE.Raycaster(), canvas = R.domElement, held = new Set();
function touched(e) {
  if (!S) return null; ray.setFromCamera(new THREE.Vector2(e.clientX / W * 2 - 1, 1 - e.clientY / H * 2), cam);
  const h = ray.intersectObjects(S.consoles, false)[0]; if (!h?.uv) return null; const x = h.uv.x * conS.w, y = h.uv.y * conS.h; return hits.find(q => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h)?.id ?? null;
}
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (hud.busy) return; canvas.setPointerCapture(e.pointerId);
  if (e.button) { look.drag = [e.clientX, e.clientY]; return; }
  const id = touched(e); if (id) { A.ui('press'); if (id === 'next') { if (G.phase === 'done') teeUp(); } else if (G.phase !== 'fly') { G.club = id; hud.club(id); club.use(id); consoleDraw(); } return; }
  if (G.phase === 'done') teeUp();
  if (hud.mode === 'mouse' && G.phase === 'ready') { G.low = e.clientY > H * .92; mouse.down(e.clientX, e.clientY, e.timeStamp / 1000); }
});
canvas.addEventListener('pointermove', e => {
  if (look.drag) { look.wy -= (e.clientX - look.drag[0]) / H * 2.4; look.wp = clamp(look.wp - (e.clientY - look.drag[1]) / H * 1.8, -LOOK_MAX, LOOK_MAX * .8); look.drag = [e.clientX, e.clientY]; return; }
  /* the button came up without the page being told */
  if (mouse.held && !(e.buttons & 1)) mouse.up();
  const all = e.getCoalescedEvents?.() ?? []; for (const q of all.length ? all : [e]) mouse.move(q.clientX, q.clientY, q.timeStamp / 1000);
});
const letGo = () => { look.drag = null; mouse.up(); }; canvas.addEventListener('pointerup', letGo); canvas.addEventListener('pointercancel', letGo); addEventListener('blur', () => { letGo(); held.clear(); });
const TURN = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], KeyA: [1, 0], KeyD: [-1, 0] };
addEventListener('keydown', e => { if (hud.busy) return; if (TURN[e.code]) { held.add(e.code); e.preventDefault(); } if (e.code === 'KeyR') home(); if (e.code === 'Space') { e.preventDefault(); if (G.phase === 'done') teeUp(); } });
addEventListener('keyup', e => held.delete(e.code));
/* the pointer goes only while a swing is under way; on every menu it stays */
let cursor = ''; const point = c => { if (c !== cursor) { cursor = c; canvas.style.cursor = c; } };

/* ---------- webcam ---------- */
const video = document.createElement('video'); video.muted = video.playsInline = true;
const track = { lm: null, ms: 0, n: 0, seen: -9, on: '', at: 0, gap: .033, tip: 0, set: -9, was: 0, tries: 0, asked: false }; let marker = null, mini = null, lastV = -1, upSince = 0, asleep = false, opening = null;
const view = document.createElement('div'); view.id = 'view'; view.hidden = true; view.setAttribute('aria-label', 'Your Movement'); document.body.append(view);
const hands = createHands({ root: () => hud.root(), skip: hud.handsSkip, onAim: () => A.ui('hover'), onPress: () => {} });
async function webcam(say) { try { return await (opening ||= openCam(say)); } finally { opening = null; } }
async function openCam(say) {
  if (video.srcObject?.getVideoTracks()[0]?.readyState === 'live' && marker) return true;
  say('Starting The Webcam'); let st = null;
  try {
    st = await openWebcam(); video.srcObject = st; lastV = -1; body.reset(); await video.play();
    st.getVideoTracks()[0].addEventListener('ended', () => { if (video.srcObject !== st) return; track.lm = null; hands.off(); body.reset(); if (hud.mode === 'cam') hud.camera('Lost'); });
    say('Loading Swing Tracking'); if (!mini) { if (GOLFER) mini = await (await import('./golfer.js')).createGolfer(R); else mini = await (await import('./mini.js')).createMini(R); }
    if (!marker) {
      const { createTracker } = await import('./tracker.js'); marker = await createTracker({ page: Q.has('onpage'), onPose: (lm, wl, t) => { track.ms = marker.ms; track.n++; if (video.srcObject && !asleep) onPose(lm, wl, t); } }); track.on = marker.on;
      pump();
    }
    return true;
  } catch (e) { st?.getTracks().forEach(t => t.stop()); video.srcObject = null; throw e; }
}
/* mouse play needs no camera: switch it off, light and all */
function closeCam() { marker?.drop(); video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; track.lm = null; hands.off(); body.reset(); }
function pump(now, meta) {
  video.requestVideoFrameCallback(pump); if (asleep || video.readyState < 2 || video.currentTime === lastV) return; lastV = video.currentTime;
  marker.look(video, meta?.mediaTime ?? performance.now() / 1000);
}
/* one camera picture: menus first, then the pause sign, then the swing. Times are when the camera took it */
function onPose(lm, wl, t) {
  track.lm = lm || null; hands.push(lm, video.videoWidth / video.videoHeight || 4 / 3, performance.now() / 1000);
  if (lm) { track.seen = T; /* the figure only moves for a player who is in position, not for one on the way in or out */ if (body.placed) { if (GOLFER) mini?.seen(); else mini?.pose(lm, wl); } }
  if (hud.busy || hud.mode !== 'cam') { upSince = 0; return; }
  if (lm && apartUp(lm)) { upSince ||= t; if (t - upSince > .8) { upSince = 0; body.reset(); hud.pause(); return; } } else upSince = 0;
  /* a dim room makes a webcam slow down to 15 or even 10 pictures a second. Say so once, for a few seconds */
  const gap = t - track.at; track.at = t; if (gap > 0 && gap < .5) { track.gap += (gap - track.gap) * .05; if (track.gap > .05 && G.phase === 'ready') track.tip += gap; }
  body.push(lm ? { t, wl, lm, asp: video.videoWidth / video.videoHeight || 16 / 9 } : { t });
}
/* both hands over the head and apart. At the top of a swing and at the finish the hands are together, so those never pause */
function apartUp(lm) { if (![0, 11, 12, 15, 16].every(i => (lm[i].visibility ?? 1) > .5)) return false; const w = Math.abs(lm[11].x - lm[12].x) + .02; return Math.max(lm[15].y, lm[16].y) < lm[0].y - .02 && Math.abs(lm[15].x - lm[16].x) > w * .8; }
document.addEventListener('visibilitychange', () => { asleep = document.hidden; A.pauseAll(asleep); if (asleep) { hands.off(); mouse.cancel(); if (hud.screen === 'play') hud.pause(); } });

/* ---------- each frame ---------- */
const follow = { on: false, k: 0, p: V() }, dir = V(), eye = V(), tmp = [0, 0, 0], qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), m4 = new THREE.Matrix4(), UP = V(0, 1, 0);
let T = 0, last = 0;
function fly(dt) {
  const f = G.shot.flight, was = G.t; G.t += dt;
  /* the tracker forgets after six seconds, and long shots fly longer: keep this swing's pictures now, follow through included */
  if (!G.clip && G.t > 1.25) G.clip = body.a.slice();
  /* fill the line in between slow frames, so the curve stays round */
  for (let q = was + 1 / 90; q < G.t; q += 1 / 90) { at(f, q, tmp); out.tracer.push(...tmp); }
  at(f, G.t, tmp); out.ball.place(...tmp); out.tracer.push(...tmp);
  while (G.next < f.events.length && f.events[G.next].t <= G.t) {
    const e = f.events[G.next++], far = Math.hypot(e.x - EYE.x, e.y - EYE.y, e.z - EYE.z); A.landSound(e.type, far);
    if (e.type === 'target') out.hitTarget(e.target); if (e.type === 'bounce' && e.speed > 8) out.divots.add(e.x, e.z, .05 + e.speed * .0015);
  }
  hud.live({ distance: Math.hypot(tmp[0] - BALL[0], tmp[2] - BALL[2]), height: Math.max(0, tmp[1] - BALL[1]) });
  if (G.t >= G.endAt) finish();
}
/* a new webcam player takes three practice swings first, so the reader knows their own swing. No ball until then. Nobody gets stuck: it gives up after 45 seconds in view */
function practice(on = true) {
  if (!on) { if (body.learn) body.settle(); return; }
  track.asked = true; track.tries = 0; S.ball.visible = S.blob.visible = false; body.practise(3, n => { track.set = T + 2; S.ball.visible = S.blob.visible = true; if (n) A.teeUp(); keep(); });
}
if (GOLFER) document.getElementById('lReplay').hidden = false;
function hints() {
  if (hud.mode === 'cam' && G.phase === 'ready' && !track.asked && !body.own) practice();
  if (body.learn) { if (hud.mode !== 'cam') practice(false); else if (T - track.seen < 1 && (track.tries += Math.min(.1, T - track.was)) > 45) practice(false); }
  track.was = T;
  let t = '', tone = ''; const ph = G.phase;
  if (hud.mode === 'mouse') { if (ph === 'ready' && mouse.state === 'address' && G.low) { t = 'Start Higher Up The Screen'; tone = 'warn'; } else if (ph === 'ready' && !history.length) t = mouse.state === 'idle' ? 'Hold The Left Button And Pull Back' : mouse.state === 'address' ? 'Pull Back' : ''; }
  else if (hud.mode === 'cam' && ph === 'ready') { if (T - track.seen > 1) { t = 'Step Into View'; tone = 'warn'; } else t = T < track.set ? "You're Set" : body.hint || (body.pose.ready || body.learn ? body.learn ? `Practice Swing ${Math.min(body.learn.n, body.learn.got.length + 1)} Of ${body.learn.n}` : 'Ready' : ''); if (track.gap > .05 && track.tip < 6 && t !== 'Step Into View') { t = 'Turn On More Light. Your Camera Is Running Slowly'; tone = 'warn'; } }
  if (ph === 'done') return; const k = t + tone; if (k !== shown) { shown = k; hud.hint(t, tone); }
}
function camera(dt) {
  if (!hud.busy) { let a = 0, b = 0; for (const c of held) { a += TURN[c][0]; b += TURN[c][1]; } look.wy += a * dt * 1.5; look.wp = clamp(look.wp + b * dt, -LOOK_MAX, LOOK_MAX * .8); }
  const e = 1 - Math.exp(-dt * 11), s = rightHanded() ? 1 : -1; look.yaw += (look.wy - look.yaw) * e; look.pitch += (look.wp - look.pitch) * e;
  eye.set(EYE.x * s, EYE.y, EYE.z); if (hud.screen === 'menu' || hud.screen === 'load') look.wy = Math.sin(T * .06) * .22;
  dir.set(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch)); qa.setFromRotationMatrix(m4.lookAt(V0, dir, UP));
  /* the camera stays at the tee and turns to watch the ball, closing in as it gets further away */
  const watch = G.phase === 'fly' && G.t > .35 && !look.drag && !held.size; follow.k += ((watch ? 1 : 0) - follow.k) * (1 - Math.exp(-dt * (watch ? 2.2 : 3.2)));
  let fov = FOV; if (G.phase === 'fly') { if (!follow.on) { follow.on = true; follow.p.copy(out.ball.position); } follow.p.lerp(out.ball.position, 1 - Math.exp(-dt * 7)); }
  if (follow.k > .002) { const d = follow.p.distanceTo(eye), k = follow.k * follow.k * (3 - 2 * follow.k); qb.setFromRotationMatrix(m4.lookAt(eye, follow.p, UP)); qa.slerp(qb, k * .92); fov = FOV + (clamp(2 * Math.atan(26 / Math.max(30, d)) * 57.3, 17, FOV) - FOV) * k; }
  cam.position.copy(eye); cam.quaternion.copy(qa); if (Math.abs(cam.fov - fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
}
const V0 = V();
function step(dt) {
  T += dt; const go = !hud.paused; mouse.tick(performance.now() / 1000);
  if (go) { if (G.phase === 'fly') fly(dt); else if (G.phase === 'done') { G.wait -= dt; if (G.wait <= 0) teeUp(); } if (hud.screen === 'play') hints(); }
  /* once the follow through is over the club goes, until the next ball */
  const cams = hud.mode === 'cam', pose = cams ? flow.update(dt, body) : mouse.pose; if (due && ((due.wait -= dt) <= 0 || flow.crossed || flow.mode === 'through')) { const s = due.s; due = null; if (cams && !hud.busy) launch(s); } if (G.phase === 'fly' && G.t > .25 && (cams ? body.pose : pose).phase !== 'through') G.away = true;
  club.update(dt, pose, G.phase !== 'done' && !G.away); camera(dt); out.update(T, go ? dt : 0, cam);
  /* the numbers step aside while the player looks round the room */
  const off = Math.abs(look.yaw - Math.round(look.yaw / 6.283185) * 6.283185) > .55; if (off !== away) { away = off; document.body.classList.toggle('away', off); }
  const m = hud.mode === 'mouse' && mouse.held && !hud.busy; point(look.drag ? 'grabbing' : m ? 'none' : '');
}
let away = false;
const hideInFloor = [];
function draw(dt) {
  R.info.reset(); S.reflect(cam, hideInFloor); R.render(scene, cam);
  const show = !!mini && hud.mode === 'cam' && hud.screen === 'play'; if (view.hidden === show) view.hidden = !show; if (mini && GOLFER) playback(dt); if (show) mini.render(view, dt, body.pose.ready, flow.pose, rightHanded());
}
let least = 0;
function loop(now) { requestAnimationFrame(loop); if (asleep) { last = now; return; } if (least && now - last < least) return; const dt = clamp((now - last) / 1000, 0, .1); last = now; const t0 = TEST ? performance.now() : 0; step(dt); draw(dt); if (TEST) cpu.push(performance.now() - t0); }
const cpu = [];

/* ---------- start ---------- */
async function boot() {
  size(); const part = [0, 0], tell = () => hud.progress(.15 + .75 * (part[0] * .7 + part[1] * .3), 'Setting Up The Range');
  const [stage, field] = await Promise.all([createStage({ scene, renderer: R, onStep: k => { part[0] = k; tell(); } }), loadOutfield('assets/range/', k => { part[1] = k; tell(); }), hud.fonts()]);
  S = stage; out = createOutfield({ scene, renderer: R, ...field }); out.tune.sky.value = S.info.sky ?? 1; out.tune.skyFront.value = .25; club = createClub({ scene, heads: S.heads, ball: V(...BALL), matY: S.matY }); club.use(G.club); handed(hud.settings.hand); hideInFloor.push(S.blob);
  const tvs = Object.keys(S.screens).filter(n => /tv/.test(n)), cons = Object.keys(S.screens).filter(n => /console/.test(n)); tvS = S.canvasScreen(tvs, 1600, 920); conS = S.canvasScreen(cons, 1000, 700); S.consoles = cons.map(n => S.screens[n]); tv(null); consoleDraw();
  teeUp(true); size(); hud.progress(.93, 'Warming Up'); camera(1); await R.compileAsync(scene, cam);
  /* draw once in every direction behind the loading screen, so the first look round does not stutter */
  for (let i = 0; i < 6; i++) { look.yaw = look.wy = i * 1.0472; step(.001); draw(.001); await new Promise(r => setTimeout(r)); } look.yaw = look.wy = 0;
  hud.progress(1); if (Q.has('cap')) least = 1000 / Number(Q.get('cap')) - 1; last = performance.now(); requestAnimationFrame(loop); hud.show('menu');
}
if (TEST) window.T = { set cap(ms) { least = ms; }, flow, replay, G, look, hud, mouse, body, R, cam, scene, cpu, track, history, onPose, A, get S() { return S; }, get out() { return out; }, get club() { return club; }, get mini() { return mini; }, step, draw, finish, teeUp, swing: s => swung({ power: 1, path: 0, face: 0, tempo: 3, source: hud.mode, ...s }) };
boot().catch(e => { console.error(e); hud.fail('The range could not load. Check your connection, then try again.'); });
