/* A 3D figure that copies the webcam player, so the camera picture is never shown.
   The figure code is the master from motion-bowling-test/coach.js; only the file paths are changed. */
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
    const dS = basis(J.shr.clone().sub(J.shl), up).multiply(qRest), dH = basis(J.hpr.clone().sub(J.hpl), up.clone().lerp(V(0, up.length(), 0), .6)).multiply(qRest), put = (n, d) => { W[n] = d.clone().multiply(rest[n]); };
    put('pelvis', dH); put('spine_01', dH.clone().slerp(dS, .33)); put('spine_02', dH.clone().slerp(dS, .66)); put('spine_03', dS); put('neck_01', dS.clone().slerp(qRest.clone().premultiply(basis(V(1, 0, 0), V(0, 1, 0))), .4)); put('head', dS.clone().slerp(qRest.clone().premultiply(basis(V(1, 0, 0), V(0, 1, 0))), .75));
    let low = 9; for (const s of ['l', 'r']) { let D = null, y = 0; for (const [a, b, p, c] of LIMBS) { if (a === 'upperarm') D = dS.clone(); if (a === 'thigh') { D = dH.clone(); y = 0; } const t = J[c + s].clone().sub(J[p + s]); if (t.lengthSq() > 1e-5) { t.normalize(); const now = dir[a + s].clone().applyQuaternion(D); D = tQ.setFromUnitVectors(now, t).clone().multiply(D); } put(`${a}_${s}`, D); if (a === 'thigh' || a === 'calf') y += dir[a + s].clone().applyQuaternion(D).y * legs / 2; if (a === 'calf') low = Math.min(low, y); } put(`hand_${s}`, D ? W[`lowerarm_${s}`].clone().multiply(rest[`lowerarm_${s}`].clone().invert()) : dS); put(`foot_${s}`, dH.clone().slerp(basis(V(1, 0, 0), V(0, 1, 0)).multiply(qRest), .8)); }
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
export function fromTracker(wl, lm) {
  const J = {}; for (const k in ID) { const p = wl[ID[k]]; J[k] = V(-p.x, -p.y, p.z * .8); }
  const see = i => (lm[i].visibility ?? 1) > .5 && lm[i].y < 1.03; if (!(see(23) && see(24))) { J.hpl.set(-.1, 0, 0); J.hpr.set(.1, 0, 0); }
  for (const [h, k, a, s] of [['hpl', 'knl', 'anl', 25], ['hpr', 'knr', 'anr', 26]]) if (!see(s) || !see(s + 2)) { J[k] = J[h].clone().add(V(h === 'hpl' ? -.02 : .02, -.42, -.02)); J[a] = J[k].clone().add(V(0, -.42, .03)); } return J;
}
/* the demonstration: where the bowling hand is through the move, measured from its shoulder */
const HAND = { chest: [-.13, -.2, -.27], low: [.06, -.54, .02], back: [.1, -.4, .36], front: [.03, -.12, -.52], up: [.0, .22, -.46], curl: [-.36, .2, -.36], across: [-.22, .2, -.44], out: [.24, .2, -.44] };
/* The small window in the corner. bowling's createMini with a golf dot: both hands, green when a swing will count */
export async function createMini(R) {
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 4 / 3, .1, 20), f = await makeFigure({ body: 0xf0d9a8, joint: 0xbe8a3c });
  sc.background = new THREE.Color(0x0b2a20); sc.add(f.o, new THREE.HemisphereLight(0xffffff, 0x2f5a48, 2.2)); const l = new THREE.DirectionalLight(0xfff0d8, 2.4); l.position.set(1.5, 3, 3); sc.add(l);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(.06, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffb040 })); sc.add(dot); cam.position.set(0, 1.25, 3.9); cam.lookAt(0, 1.02, 0); let seen = -9e9; const a = V();
  return {
    pose(lm, wl) { seen = performance.now(); f.pose(fromTracker(wl, lm), 0); },
    render(el, dt, ready) {
      const b = el.getBoundingClientRect(); if (!b.width) return; f.update(dt, 22); f.o.visible = dot.visible = performance.now() - seen < 900; a.copy(f.hand('l')); dot.position.copy(f.hand('r')).lerp(a, .5); dot.material.color.set(ready ? 0x3aff7a : 0xffb040);
      cam.aspect = b.width / b.height; cam.updateProjectionMatrix(); const H = innerHeight; R.setScissorTest(true); R.setScissor(b.left, H - b.bottom, b.width, b.height); R.setViewport(b.left, H - b.bottom, b.width, b.height); R.render(sc, cam); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, H);
    },
  };
}
