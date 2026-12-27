/* The club in the golfer's hands. Two levers in one tilted plane: the arms turn about the shoulders and the wrists hinge.
   createClub({ scene, heads, ball }) -> { use(id), side(rightHanded), update(dt, pose, show), group }
   heads: one group per head shape, +y up the shaft from the middle of the face, face toward -z, toe toward +x (right-handed). */
import * as THREE from 'three';
import { clubById } from './clubs.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = k => k * k * (3 - 2 * k), DEG = Math.PI / 180;

/* which head each club uses, best first; the first one in the file wins */
const SHAPE = { dr: ['driver'], '3w': ['wood', 'driver'], '5w': ['wood', 'driver'], '4h': ['hybrid', 'wood', 'iron'], pw: ['wedge', 'iron'], gw: ['wedge', 'iron'], sw: ['wedge', 'iron'], lw: ['wedge', 'iron'] };
/* top: how far the wrists had hinged when the club turned, so a half swing never hinges further on the way down.
   pose (phase, k, angle) to arm angle and wrist hinge, in degrees. 0 = at the ball, minus = going back */
export function levers(pose, top = -92) {
  const k = clamp(pose?.k || 0, 0, 1), a = clamp(pose?.angle || 0, -170, 170);
  if (pose?.phase === 'back') return { arm: a, wrist: -92 * ease(clamp((-a - 25) / 85, 0, 1)) };
  /* the hinge is held on the way down, lets go faster and faster, and turns over past the ball at the very same rate: the head is quickest at the ball, with no hitch there */
  if (pose?.phase === 'down') { const u = 1 - clamp(-a / 95, 0, 1); return { arm: a, wrist: Math.max(-92, top) * (1 - u * u) }; }
  if (pose?.phase === 'through') { const u = 1 - clamp(a / 99, 0, 1); return { arm: a, wrist: 96 * (1 - u * u) }; }
  return { arm: 0, wrist: 0, k };
}
export function createClub({ scene, heads, ball, matY = ball.y - .02135 }) {
  const flip = new THREE.Group(), hold = new THREE.Group(); flip.add(hold); flip.position.set(ball.x, 0, 0); scene.add(flip);
  let on = null, length = .94, arm = 0, wrist = 0, fade = 1, top = 0, lift = 0, was = '', offA = 0, offW = 0; const lifts = {}, box = new THREE.Box3(), one = new THREE.Box3(); const D = new THREE.Vector3(), pivot = new THREE.Vector3(), F = new THREE.Vector3(0, 0, -1), h = new THREE.Vector3(), c = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), m = new THREE.Matrix4(), B = new THREE.Vector3(0, ball.y, ball.z);
  let reach = .6;
  function use(id) {
    const cl = clubById(id), name = (SHAPE[cl.id] || ['iron']).find(n => heads[n]) || Object.keys(heads)[0]; length = cl.length * .0254 - .06;
    if (on) hold.remove(on); on = heads[name]; hold.add(on); on.position.set(0, 0, 0); on.rotation.set(0, 0, 0); on.scale.setScalar(1); on.visible = true;
    /* one shaft is shared by several clubs: only the shaft and grip change length */
    on.traverse(o => { const u = o.userData; if (!u.full) return; u.base ??= [o.position.y, o.scale.y]; const r = length / u.full; o.position.y = u.base[0] * r; o.scale.y = u.base[1] * r; });
    /* longer clubs stand the golfer further from the ball */
    pivot.set(-.2 - length * .62, 1.3, ball.z); D.copy(B).sub(pivot); reach = D.length() - length; D.normalize();
    lift = lifts[id] ??= sole();
  }
  /* deep heads reach below the middle of the face: how far to raise this one so its sole rests on the mat */
  function sole() {
    const a = arm, w = wrist; arm = wrist = lift = 0; place(); flip.updateMatrixWorld(true); box.makeEmpty();
    on.traverse(o => { if (!o.isMesh) return; for (let q = o; q && q !== on; q = q.parent) if (q.userData.full) return; box.union(one.setFromObject(o, true)); });
    arm = a; wrist = w; return box.isEmpty() ? 0 : Math.max(0, matY + .002 - box.min.y);
  }
  function place() {
    const a = arm * DEG, w = (arm + wrist) * DEG; h.copy(pivot).addScaledVector(D, Math.cos(a) * reach).addScaledVector(F, Math.sin(a) * reach);
    c.copy(D).multiplyScalar(Math.cos(w)).addScaledVector(F, Math.sin(w)); Y.copy(c).negate(); Z.copy(D).multiplyScalar(Math.sin(w)).addScaledVector(F, -Math.cos(w)); X.crossVectors(Y, Z);
    /* at rest the face sits just behind the ball */
    hold.quaternion.setFromRotationMatrix(m.makeBasis(X, Y, Z)); hold.position.copy(h).addScaledVector(c, length); hold.position.y += lift; hold.position.z += .026 * Math.cos(clamp(w, -1.57, 1.57));
  }
  return {
    group: flip, use, side(right) { flip.scale.x = right ? 1 : -1; },
    /* turn the whole swing about the ball. a: radians, + = left */
    aim(a) { flip.rotation.y = a; flip.position.set(ball.x - Math.sin(a) * ball.z, 0, ball.z - Math.cos(a) * ball.z); },
    update(dt, pose, show) {
      const p = pose?.phase, fast = p === 'down' || p === 'through' || pose?.smooth, q = levers(pose, top);
      if (p === 'back') top = q.wrist; else if (p !== 'down' && p !== 'through') top = 0;
      /* in the hit the club is where the hands are, with no lag, so the face reaches the ball as the ball leaves. Any step in the angles is smoothed away */
      if (fast) { if (p !== was) { offA = arm - q.arm; offW = wrist - q.wrist; if (p === 'through' && !pose.smooth) offA = 0; } const s = Math.exp(-dt * 40); offA *= s; offW *= s; arm = q.arm + offA; wrist = q.wrist + offW; }
      else { const k = 1 - Math.exp(-dt * 20); arm += (q.arm - arm) * k; wrist += (q.wrist - wrist) * k; }
      was = p;
      fade += ((show ? 1 : 0) - fade) * (1 - Math.exp(-dt * 9)); place(); hold.position.y -= (1 - fade) * .9; flip.visible = fade > .03;
    },
  };
}
