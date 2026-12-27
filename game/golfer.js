/* The golfer in the corner. He plays a recorded golf swing, and the player's own hands decide where in the swing he is.
   So his body is always right, both hands stay on the club, and he moves in step with the club on the mat. */
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../lib/jsm/libs/meshopt_decoder.module.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* the arms' angle in the recording, moment by moment, turned round: from an angle to a moment. pts: [[angle, seconds], ...] rising */
const look = (pts, a) => { if (a <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) { const [x0, t0] = pts[i - 1], [x1, t1] = pts[i]; return t0 + (t1 - t0) * (a - x0) / Math.max(1e-6, x1 - x0); } return pts.at(-1)[1]; };

export async function createGolfer(R) {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('./assets/range/golfer.glb'), man = g.scene, flip = new THREE.Group(), sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(27, 4 / 3, .1, 20);
  sc.background = new THREE.Color(0x0b2a20); flip.add(man); sc.add(flip, new THREE.HemisphereLight(0xffffff, 0x3a5c4c, 1.7)); const sun = new THREE.DirectionalLight(0xfff0d8, 2.6), rim = new THREE.DirectionalLight(0xbfe0ff, 1.2); sun.position.set(1, 1.6, 4); rim.position.set(-3, 2, -2); sc.add(sun, rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.15, 48), new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -.004; sc.add(floor);
  const shade = new THREE.Mesh(new THREE.CircleGeometry(.42, 32), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .28, depthWrite: false })); shade.rotation.x = -Math.PI / 2; shade.position.y = .002; shade.scale.set(1.25, .7, 1); sc.add(shade);
  man.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.material.envMapIntensity = .4; } });
  const K = man.userData.swing ?? g.scene.children.find(c => c.userData.swing)?.userData.swing, key = typeof K === 'string' ? JSON.parse(K) : K, mix = new THREE.AnimationMixer(man), clip = g.animations.find(a => a.name === 'Swing') || g.animations[0], long = clip.duration, mk = () => { const a = mix.clipAction(clip.clone()); a.play(); return a; }, A = mk(), B = mk();
  /* face the player, feet in the middle, hair cut out cleanly instead of see-through */
  man.rotation.y = Math.PI / 2; man.traverse(o => { if (o.isMesh && /opacity/.test(o.material.name)) { o.material.transparent = false; o.material.alphaTest = .45; o.material.depthWrite = true; } });
  /* the corner and the replay each keep their own place in the slide, or they tug at each other */ const mine = { side: 0 }, film = { side: 0 }; let seen = -9e9, was = ''; man.position.x = .27; cam.position.set(.3, 1.2, 5.3); cam.lookAt(0, .93, 0);
  function pose(p, dt, S = film) {
    /* on the way back and on the way down the same arm angle looks different: slide from one to the other */
    const down = p.phase === 'down' || p.phase === 'through'; S.side += ((down ? 1 : 0) - S.side) * (1 - Math.exp(-dt * (down ? 26 : 9)));
    A.time = clamp(look(key.back, -Math.min(0, p.angle) / 160), 0, long - .001); B.time = clamp(p.angle <= 0 ? look(key.down, p.angle / 160) : look(key.through, p.angle / 130), 0, long - .001); A.weight = Math.max(1e-4, 1 - S.side); B.weight = Math.max(1e-4, S.side); mix.update(0);
  }
  /* the club head's path through the air: a ribbon from the lower shaft to the head. Going back it is pale, coming down it burns */
  const N = 1200, geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 6), col = new Float32Array(N * 8), idx = []; for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4)); geo.setIndex(idx); const ribbon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation })); ribbon.frustumCulled = false; ribbon.visible = false; flip.add(ribbon);
  const stick = man.getObjectByName('golfer_club'), hand = man.getObjectByName('Bip01_R_Hand') ?? stick?.parent, head = new THREE.Vector3(), grip = new THREE.Vector3(), v = new THREE.Vector3(), w = new THREE.Vector3(); let far = -1; man.updateMatrixWorld(true); hand.getWorldPosition(w);
  stick?.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 3) { const d = v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).distanceTo(w); if (d > far) { far = d; head.copy(stick.worldToLocal(v)); } } }); if (stick) stick.worldToLocal(grip.copy(w));
  let count = 0; const lens = new THREE.PerspectiveCamera(27, 1.4, .1, 20);
  function mark(hot) { if (!stick || count >= N) return; flip.updateMatrixWorld(true); flip.worldToLocal(stick.localToWorld(v.copy(head))); if (count && v.distanceTo(w) < .012) return; w.copy(v); const i = count++; flip.worldToLocal(stick.localToWorld(v.copy(grip).lerp(head, .45))); pos.set([v.x, v.y, v.z], i * 6); flip.worldToLocal(stick.localToWorld(v.copy(head))); pos.set([v.x, v.y, v.z], i * 6 + 3); col.set(/* from the panel's own green to the trail colour */ hot ? [0.0033, 0.0242, 0.0144, 1, 0.4128, 0.2779, 0.0704, 1] : [0.0033, 0.0242, 0.0144, 1, 0.0876, 0.14, 0.111, 1], i * 8); geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true; geo.setDrawRange(0, Math.max(0, (count - 1) * 6)); }
  return {
    /* for the tests: where the club head is */ get tip() { return stick ? stick.localToWorld(head.clone()) : null; },
    /* one tiny drawing of everything he will ever show, so his shaders, pictures and shapes are on the card before the first swing */
    async warm() {
      ribbon.visible = true; await R.compileAsync(sc, lens); const H = innerHeight, all = []; sc.traverse(o => { if (o.isMesh && o.frustumCulled) { all.push(o); o.frustumCulled = false; } });
      pose({ angle: -1, phase: 'back' }, 0); ribbon.visible = true; R.setScissorTest(true); R.setScissor(0, 0, 8, 8); R.setViewport(0, 0, 8, 8); R.render(sc, lens); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, H); ribbon.visible = false; for (const o of all) o.frustumCulled = true; this.clear();
    },
    clear() { count = 0; film.side = 0; geo.setDrawRange(0, 0); }, mark,
    /* the big slow motion view, seen a little from the side */
    show(el, p, dt, right = true) {
      const b = el.getBoundingClientRect(); if (!b.width) return; flip.scale.x = right ? 1 : -1; pose(p, 0); ribbon.visible = true; lens.aspect = b.width / b.height; const s = right ? 1 : -1; lens.position.set(1.15 * s, 1.35, 5.2); lens.lookAt(.02 * s, 1.08, 0); lens.updateProjectionMatrix();
      const H = innerHeight; R.setScissorTest(true); R.setScissor(b.left, H - b.bottom, b.width, b.height); R.setViewport(b.left, H - b.bottom, b.width, b.height); R.render(sc, lens); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, H); ribbon.visible = false;
    },
    seen() { seen = performance.now(); }, get here() { return performance.now() - seen < 900; }, pose, scene: sc, man, key,
    render(el, dt, ready, p, right = true) {
      const b = el.getBoundingClientRect(); if (!b.width) return; flip.scale.x = right ? 1 : -1; pose(p, dt, mine);
      const c = !this.here ? 'lost' : ready ? 'ready' : ''; if (c !== was) { was = c; el.className = c; }
      cam.aspect = b.width / b.height; cam.updateProjectionMatrix(); const H = innerHeight; R.setScissorTest(true); R.setScissor(b.left, H - b.bottom, b.width, b.height); R.setViewport(b.left, H - b.bottom, b.width, b.height); R.render(sc, cam); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, H);
    },
  };
}
