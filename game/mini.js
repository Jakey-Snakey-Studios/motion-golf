/* A 3D figure that copies the webcam player, so the camera picture is never shown.
   The figure code comes from motion-bowling-test/coach.js. Changed for golf: the whole figure turns with the player, who mostly stands side-on. */
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../lib/jsm/libs/meshopt_decoder.module.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const LIMBS = [['upperarm', 'lowerarm', 'sh', 'el'], ['lowerarm', 'hand', 'el', 'wr'], ['thigh', 'calf', 'hp', 'kn'], ['calf', 'foot', 'kn', 'an']];
const basis = (right, up) => { const r = right.clone().normalize(), f = V().crossVectors(r, up).normalize(), u = V().crossVectors(f, r).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, f)); };
/* the model's own bone names (dots removed by the loader) to the short names used here */
const BONES = { hips: 'pelvis', spine001: 'spine_01', spine002: 'spine_02', spine003: 'spine_03', neck: 'neck_01', head: 'head' }; for (const s of ['l', 'r']) for (const [a, b] of [['upper_arm', 'upperarm'], ['forearm', 'lowerarm'], ['hand', 'hand'], ['thigh', 'thigh'], ['shin', 'calf'], ['foot', 'foot'], ['f_middle02', 'middle_02']]) BONES[a + s] = `${b}_${s}`;
const nick = b => { const n = b.name.toLowerCase().replace(/^def-/, '').replace(/\./g, ''); return BONES[n] || n; };
let gl; export async function makeFigure({ body = 0xf3ead6, joint = 0xcdbf9f, ghost = false } = {}) {
  gl ||= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); const g = await gl.loadAsync('./assets/range/figure.glb'), o = new THREE.Group(), m = g.scene, B = {}; o.add(m);
  m.traverse(b => { if (b.isBone) B[nick(b)] = b; if (b.isMesh) { b.frustumCulled = false; b.material = new THREE.MeshPhysicalMaterial({ color: /joint/i.test(b.material.name) ? joint : body, roughness: .38, clearcoat: .6, clearcoatRoughness: .2, envMapIntensity: .6, transparent: ghost, opacity: ghost ? .35 : 1 }); } });
  m.updateMatrixWorld(true); const P = n => V().setFromMatrixPosition(B[n].matrixWorld), rest = {}, dir = {}; for (const n in B) rest[n] = B[n].getWorldQuaternion(Q());
  for (const s of ['l', 'r']) for (const [a, b] of LIMBS) dir[a + s] = P(`${b}_${s}`).sub(P(`${a}_${s}`)).normalize();
  const upR = P('neck_01').sub(P('pelvis')).normalize(), qRest = basis(P('upperarm_r').sub(P('upperarm_l')), upR).invert(), hip0 = P('pelvis'), foot0 = Math.min(P('foot_l').y, P('foot_r').y), root = m.getWorldQuaternion(Q()), legs = P('thigh_r').y - foot0;
  const want = {}, cur = {}, tQ = Q(), order = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head']; let px = 0, py = hip0.y, tx = 0, ty = hip0.y, fresh = true;
  const W = {}; /* world turns wanted this moment */
  function pose(J, x = 0) {
    const mid = (a, b) => a.clone().add(b).multiplyScalar(.5), up = mid(J.shl, J.shr).sub(mid(J.hpl, J.hpr)); if (up.lengthSq() < .01) return;
    /* which way the body faces: level, from the shoulders and hips together */
    const across = J.shr.clone().sub(J.shl).add(J.hpr.clone().sub(J.hpl)).setY(0), face = basis(across.lengthSq() > .001 ? across : V(1, 0, 0), V(0, 1, 0));
    const dS = basis(J.shr.clone().sub(J.shl), up).multiply(qRest), dH = basis(J.hpr.clone().sub(J.hpl), up.clone().lerp(V(0, up.length(), 0), .6)).multiply(qRest), put = (n, d) => { W[n] = d.clone().multiply(rest[n]); };
    put('pelvis', dH); put('spine_01', dH.clone().slerp(dS, .33)); put('spine_02', dH.clone().slerp(dS, .66)); put('spine_03', dS); put('neck_01', dS.clone().slerp(qRest.clone().premultiply(face), .4)); put('head', dS.clone().slerp(qRest.clone().premultiply(face), .75));
    let low = 9; for (const s of ['l', 'r']) { let D = null, y = 0; for (const [a, b, p, c] of LIMBS) { if (a === 'upperarm') D = dS.clone(); if (a === 'thigh') { D = dH.clone(); y = 0; } const t = J[c + s].clone().sub(J[p + s]); if (t.lengthSq() > 1e-5) { t.normalize(); const now = dir[a + s].clone().applyQuaternion(D); D = tQ.setFromUnitVectors(now, t).clone().multiply(D); } put(`${a}_${s}`, D); if (a === 'thigh' || a === 'calf') y += dir[a + s].clone().applyQuaternion(D).y * legs / 2; if (a === 'calf') low = Math.min(low, y); } put(`hand_${s}`, D ? W[`lowerarm_${s}`].clone().multiply(rest[`lowerarm_${s}`].clone().invert()) : dS); put(`foot_${s}`, dH.clone().slerp(face.multiply(qRest), .8)); }
    /* hands: the last limb worked on was the leg, so take each hand's turn from its own forearm */
    for (const s of ['l', 'r']) { const d = W[`lowerarm_${s}`].clone().multiply(rest[`lowerarm_${s}`].clone().invert()); put(`hand_${s}`, d); }
    tx = x; ty = foot0 - low + (hip0.y - foot0 - legs); for (const n in W) want[n] = W[n];
  }
  const inv = Q(), pw = Q(); const chain = []; m.traverse(b => { if (b.isBone) chain.push(b); }); const world = new Map(chain.map(b => [b, Q()])), hipAt = V();
  function update(dt, speed = 16) {
    if (!want.pelvis) return; const k = fresh ? 1 : 1 - Math.exp(-dt * speed); fresh = false; px += (tx - px) * k; py += (ty - py) * k;
    for (const b of chain) { const n = nick(b); pw.copy(world.get(b.parent) || root); if (want[n]) { cur[n] ||= want[n].clone(); cur[n].slerp(want[n], k); b.quaternion.copy(inv.copy(pw).invert().multiply(cur[n])); world.get(b).copy(cur[n]); } else world.get(b).copy(pw).multiply(b.quaternion); }
    if (B.pelvis) { const p = hipAt.set(hip0.x + px, py, hip0.z); B.pelvis.parent.worldToLocal(p.applyMatrix4(o.matrixWorld)); B.pelvis.position.copy(p); }
  }
  const at = V(); return { o, pose, update, hand: s => { o.updateMatrixWorld(true); const a = V().setFromMatrixPosition(B[`hand_${s}`].matrixWorld), b = V().setFromMatrixPosition(B[`middle_02_${s}`]?.matrixWorld || B[`hand_${s}`].matrixWorld); return at.copy(a).lerp(b, .8); }, reset() { fresh = true; }, tint(c) { m.traverse(q => { if (q.isMesh) q.material.emissive.set(c); }); } };
}
/* tracker points to figure points. wl: metres around the hips, not mirrored. */
const ID = { shl: 11, shr: 12, ell: 13, elr: 14, wrl: 15, wrr: 16, hpl: 23, hpr: 24, knl: 25, knr: 26, anl: 27, anr: 28 };
export function fromTracker(wl, lm, mem = {}) {
  const J = {}; for (const k in ID) { const p = wl[ID[k]]; J[k] = V(-p.x, -p.y, p.z * .8); }
  const vis = i => lm[i].visibility ?? 1, see = i => vis(i) > .5 && lm[i].y < 1.03;
  /* seen from the front the tracker sometimes swaps the shoulders; nobody plays with their back to the screen */
  const line = J.shr.clone().sub(J.shl).setY(0); if (line.x < 0 && -line.x > Math.abs(line.z)) { const m = J.shl; J.shl = J.shr; J.shr = m; line.negate(); }
  /* the turn is the middle of the last few shoulder lines, so a flicker does not spin the figure. Arms held in front make the shoulders look narrow, which is not a turn: across counts for more than depth */
  const past = mem.line ||= []; past.push(line); if (past.length > 11) past.shift();
  const mid = k => past.map(q => q[k]).sort((p, q) => p - q)[past.length >> 1], now = V(mid('x') * 2.5, 0, mid('z')); if (now.lengthSq() > .004) mem.turn = now.normalize();
  const right = mem.turn || V(1, 0, 0), ahead = V().crossVectors(V(0, 1, 0), right);
  /* shoulders read this close together say nothing about the turn: lay them along the steady one */
  if (Math.abs(right.x) > .7 && line.length() < .24) { const c = J.shl.clone().add(J.shr).multiplyScalar(.5); J.shl.copy(c).addScaledVector(right, -.16); J.shr.copy(c).addScaledVector(right, .16); }
  /* hips out of sight turn with the shoulders, never square to the screen */
  if (!(see(23) && see(24))) { J.hpl.copy(right).multiplyScalar(-.1); J.hpr.copy(right).multiplyScalar(.1); }
  for (const [h, k, a, s, w] of [['hpl', 'knl', 'anl', 25, -1], ['hpr', 'knr', 'anr', 26, 1]]) if (!see(s) || !see(s + 2)) { J[k] = J[h].clone().addScaledVector(right, .02 * w).add(V(0, -.42, 0)).addScaledVector(ahead, .02); J[a] = J[k].clone().add(V(0, -.42, 0)).addScaledVector(ahead, -.03); }
  /* side-on one hand hides the other, and the tracker loses it: both hold one club, so it goes with the hand that is seen */
  const l = vis(15), r = vis(16); if (Math.abs(right.z) > .6 && Math.min(l, r) < .4 && Math.max(l, r) > .5) { const [good, bad, el] = l > r ? ['wrl', 'wrr', 'elr'] : ['wrr', 'wrl', 'ell']; J[bad] = J[good].clone().add(V(0, -.04, 0)); J[el] = J[bad === 'wrr' ? 'shr' : 'shl'].clone().lerp(J[bad], .5).add(V(0, -.05, 0)); }
  return J;
}
/* the demonstration: where the bowling hand is through the move, measured from its shoulder */
const HAND = { chest: [-.13, -.2, -.27], low: [.06, -.54, .02], back: [.1, -.4, .36], front: [.03, -.12, -.52], up: [.0, .22, -.46], curl: [-.36, .2, -.36], across: [-.22, .2, -.44], out: [.24, .2, -.44] };
/* The small window in the corner. bowling's createMini with a golf dot: both hands, green when a swing will count */
export async function createMini(R) {
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 4 / 3, .1, 20), f = await makeFigure({ body: 0xf0d9a8, joint: 0xbe8a3c });
  sc.background = new THREE.Color(0x0b2a20); sc.add(f.o, new THREE.HemisphereLight(0xffffff, 0x2f5a48, 2.2)); const l = new THREE.DirectionalLight(0xfff0d8, 2.4); l.position.set(1.5, 3, 3); sc.add(l);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(.06, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffb040 })); sc.add(dot); cam.position.set(0, 1.25, 3.9); cam.lookAt(0, 1.02, 0); let seen = -9e9; const a = V();
  const mem = {}; return {
    pose(lm, wl) { if (performance.now() - seen > 1500) { mem.turn = null; mem.line = []; } seen = performance.now(); f.pose(fromTracker(wl, lm, mem), 0); },
    get turn() { return mem.turn ? Math.atan2(mem.turn.z, mem.turn.x) * 180 / Math.PI : 0; },
    render(el, dt, ready) {
      const b = el.getBoundingClientRect(); if (!b.width) return; f.update(dt, 22); f.o.visible = dot.visible = performance.now() - seen < 900; a.copy(f.hand('l')); dot.position.copy(f.hand('r')).lerp(a, .5); dot.material.color.set(ready ? 0x3aff7a : 0xffb040);
      cam.aspect = b.width / b.height; cam.updateProjectionMatrix(); const H = innerHeight; R.setScissorTest(true); R.setScissor(b.left, H - b.bottom, b.width, b.height); R.setViewport(b.left, H - b.bottom, b.width, b.height); R.render(sc, cam); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, H);
    },
  };
}
