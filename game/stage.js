/* The building: baked room, reflections, screens, the club in hand and the live ball.
   Light is baked in Blender (design/bake_range.py). Metal, lacquer and polish are added live from the reflection picture. */
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../lib/jsm/libs/meshopt_decoder.module.js';
import { RGBELoader } from '../lib/jsm/loaders/RGBELoader.js';

/* Same film look as Blender's "AgX - Medium High Contrast" */
{ const src = THREE.ShaderChunk.tonemapping_pars_fragment, a = src.indexOf('vec3 AgXToneMapping'), b = src.indexOf('\n}', a) + 2;
  const mine = src.slice(a, b).replace('vec3 AgXToneMapping', 'vec3 CustomToneMapping').replace(/(color = agxDefaultContrastApprox\( color \);)/, '$1\n\tcolor = pow( color, vec3( 1.18 ) ); { float l = dot( color, vec3( .2126, .7152, .0722 ) ); color = l + 1.12 * ( color - l ); }');
  THREE.ShaderChunk.tonemapping_pars_fragment = src.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', '') + '\n' + mine; }
export const EXPOSURE = Math.pow(2, .1);
const A = './assets/range/', V = (x, y, z) => new THREE.Vector3(x, y, z);

/* The ball and the club stand under the tee lights, which the room picture (taken in the middle of the room) hardly shows:
   the same picture with less colour, brought up to a set brightness, lighter from above */
function teeLight(src) {
  const { data, width: w, height: h } = src.image, half = src.type === THREE.HalfFloatType, W = 256, H = 128, out = new Float32Array(W * H * 4), sx = w / W, sy = h / H, val = i => half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]; let sum = 0, area = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0; for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) { const q = ((y * sy + j) * w + x * sx + i) * 4; r += Math.min(6, val(q)); g += Math.min(6, val(q + 1)); b += Math.min(6, val(q + 2)); n++; }
    r /= n; g /= n; b /= n; const l = .2126 * r + .7152 * g + .0722 * b, e = (y + .5) / H, up = src.flipY ? 1 - e : e, k = .3 + .7 * up, o = (y * W + x) * 4, s = Math.sin(e * Math.PI);
    out[o] = (l + (r - l) * .25) * k; out[o + 1] = (l + (g - l) * .25) * k; out[o + 2] = (l + (b - l) * .25) * k; out[o + 3] = 1; sum += l * k * s; area += s;
  }
  const gain = .62 / Math.max(1e-4, sum / area); for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) out[i + c] = out[i + c] * gain * .75 + .62 * .25;
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.flipY = src.flipY; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export async function createStage({ scene, renderer: R, onStep = () => {} }) {
  R.toneMapping = THREE.CustomToneMapping; R.toneMappingExposure = EXPOSURE; R.outputColorSpace = THREE.SRGBColorSpace;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader(), aniso = Math.min(8, R.capabilities.getMaxAnisotropy());
  const info = await fetch(A + 'bake.json').then(r => r.json()), sheets = Object.keys(info.scale), total = sheets.length * 2 + 5; let done = 0;
  const step = x => { onStep(++done / total); return x; };
  const tex = async (n, srgb) => { const t = await tl.loadAsync(A + n + '.webp'); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; return step(t); };
  const [set, plants, ballG, clubG, envH, ...maps] = await Promise.all([gl.loadAsync(A + 'set.glb').then(step), gl.loadAsync(A + 'plants.glb').then(step), gl.loadAsync(A + 'ball.glb').then(step), gl.loadAsync(A + 'clubs.glb').then(step), new RGBELoader().loadAsync(A + 'env.hdr').then(step),
    ...sheets.map(k => tex(k, true)), ...sheets.map(k => k === 'glow' ? step(null) : tex(k + '_s', false))]);
  envH.mapping = THREE.EquirectangularReflectionMapping; const pm = new THREE.PMREMGenerator(R), env = pm.fromEquirectangular(envH).texture, near = teeLight(envH), envTee = pm.fromEquirectangular(near).texture; near.dispose(); envH.dispose(); pm.dispose(); scene.environment = env;
  const lit = {}; sheets.forEach((k, i) => { lit[k] = { map: maps[i], shine: maps[sheets.length + i], S: info.scale[k], cut: info.cut.includes(k) }; });

  /* baked light as glow, plus live reflections whose colour follows the metal */
  const mirror = { tex: { value: null }, res: { value: new THREE.Vector2(1, 1) }, on: { value: 0 } };
  function baked(k) {
    const L = lit[k]; if (k === 'glow') return new THREE.MeshBasicMaterial({ map: L.map, color: new THREE.Color().setScalar(L.S) });
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: L.map, emissiveIntensity: L.S, roughness: 1, metalness: 1, roughnessMap: L.shine, metalnessMap: L.shine, envMapIntensity: .8 });
    if (L.cut) { m.map = L.map; m.alphaTest = .5; m.side = THREE.DoubleSide; }
    m.customProgramCacheKey = () => 'baked-' + (k === 'floor');
    m.onBeforeCompile = h => {
      if (k === 'floor') { h.uniforms.mTex = mirror.tex; h.uniforms.mRes = mirror.res; h.uniforms.mOn = mirror.on; }
      h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\n' + (k === 'floor' ? 'uniform sampler2D mTex; uniform vec2 mRes; uniform float mOn;' : ''))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n float coat = texture2D( roughnessMap, vRoughnessMapUv ).r; roughnessFactor = max( .06, mix( roughnessFactor, min( roughnessFactor, .24 ), coat ) );')
        .replace('#include <lights_physical_fragment>', `vec3 bk = totalEmissiveRadiance / max( emissive.r, 1e-4 ); totalEmissiveRadiance *= 1. - .6 * metalnessFactor;
          #include <lights_physical_fragment>
          material.specularColor = mix( vec3( .04 ), clamp( bk / max( .02, max( bk.r, max( bk.g, bk.b ) ) ), 0., 1. ) * .8, metalnessFactor );`)
        .replace('#include <opaque_fragment>', (k === 'floor' ? `{ vec3 eye = normalize( vViewPosition ); float f = .035 + .965 * pow( 1. - clamp( dot( normalize( normal ), eye ), 0., 1. ), 5. ); vec2 mu = gl_FragCoord.xy / mRes; mu.y = 1. - mu.y; vec3 mm = vec3( 0. ); float w = 0., sp = .0022 + .02 * roughnessFactor * roughnessFactor;
          for ( int i = -3; i <= 3; i ++ ) for ( int j = -1; j <= 1; j ++ ) { float a = float( i ), b = float( j ), g = exp( - a * a * .16 - b * b * .5 ); mm += g * texture2D( mTex, clamp( mu + vec2( b * .6, a ) * sp, .002, .998 ) ).rgb; w += g; }
          mm /= w; outgoingLight = mix( outgoingLight, totalEmissiveRadiance * ( 1. - f * .5 ) + mm * f * ( 1. - .55 * roughnessFactor ), mOn ); }\n` : '') + '#include <opaque_fragment>');
    };
    return m;
  }
  function steel(map) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map, metalness: 1, roughness: .2, envMapIntensity: 1.25 });
    m.customProgramCacheKey = () => 'steel' + !!map;
    m.onBeforeCompile = h => { h.fragmentShader = h.fragmentShader.replace('#include <metalnessmap_fragment>', 'float bw = dot( diffuseColor.rgb, vec3( .3333 ) ); float metalnessFactor = metalness * smoothstep( .02, .1, bw ); roughnessFactor = mix( .55, mix( .34, .15, smoothstep( .36, .62, bw ) ), metalnessFactor );'); };
    return m;
  }
  const room = set.scene, screens = {}, glass = []; let floor = null;
  room.traverse(o => {
    if (!o.isMesh) return; const n = (o.material.name || o.name).replace(/^sheet_/, '');
    if (lit[n]) { o.material = baked(n); if (n === 'floor') floor = o; }
    else if (/^scr_/.test(n)) { screens[n] = o; o.material = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveIntensity: /tv/.test(n) ? 1.5 : 2, roughness: .16, metalness: 0, envMapIntensity: .6 }); }
    else if (/steel/.test(o.name) || /metal/.test(n)) o.material = steel(o.material.map);
    else { glass.push(o); o.material = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: .04, metalness: 0, transparent: true, opacity: .16, envMapIntensity: 1.4, depthWrite: false }); o.renderOrder = 4; }
  });
  /* leaves keep their own pictures; the light on them is painted on their corners at a quarter strength */
  plants.scene.traverse(o => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ map: o.material.map, color: o.material.color.clone().multiplyScalar(4), vertexColors: true, alphaTest: .5, side: THREE.DoubleSide }); }); room.add(plants.scene);
  scene.add(room);

  /* the polished floor shows the room upside down: drawn at a third of the size, only while the floor is in view */
  const RT = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType }), mc = new THREE.PerspectiveCamera(), fr = new THREE.Frustum(), pm4 = new THREE.Matrix4(), fb = new THREE.Box3(V(-14, -.02, -2.1), V(14, .02, 8.2)), p = V(0, 0, 0), d = V(0, 0, 0); mirror.tex.value = RT.texture;
  /* bends the mirror camera's near plane onto the floor, so nothing under the floor shows up in it */
  const pl = new THREE.Plane(), up = V(0, 1, 0), seen = [], cp = new THREE.Vector4(), cq = new THREE.Vector4();
  function slant() {
    pl.set(up, -.012).applyMatrix4(mc.matrixWorldInverse); cp.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); const e = mc.projectionMatrix.elements;
    cq.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cp.multiplyScalar(2 / cp.dot(cq)); e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w; mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
  }
  function reflect(cam, hide) {
    pm4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pm4); if (!floor || !fr.intersectsBox(fb)) { mirror.on.value = 0; return; }
    cam.getWorldPosition(p); cam.getWorldDirection(d); mc.position.set(p.x, -p.y, p.z); mc.lookAt(p.x + d.x, -p.y - d.y, p.z + d.z); mc.projectionMatrix.copy(cam.projectionMatrix); mc.updateMatrixWorld(); mc.matrixWorldInverse.copy(mc.matrixWorld).invert(); slant();
    hide.forEach((o, i) => { seen[i] = o.visible; o.visible = false; }); floor.visible = false; R.setRenderTarget(RT); R.clear(); R.render(scene, mc); R.setRenderTarget(null); floor.visible = true; hide.forEach((o, i) => { o.visible = seen[i]; }); mirror.on.value = 1;
  }

  /* the live ball with a soft contact shadow on the mat */
  let ball; ballG.scene.traverse(o => { if (o.isMesh) ball = o; });
  { ball.geometry.computeBoundingSphere(); const s = ball.geometry.boundingSphere, k = .02135 / s.radius; ball.geometry.translate(-s.center.x, -s.center.y, -s.center.z); ball.geometry.scale(k, k, k); ball.removeFromParent(); ball.position.set(0, 0, 0); ball.quaternion.identity(); ball.scale.setScalar(1); ball.material.metalness = 0; ball.material.roughness = .32; ball.material.color.setScalar(.82); ball.material.envMap = envTee; ball.material.envMapIntensity = 1; }
  scene.add(ball);
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; { const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(.45, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false })); blob.renderOrder = 2; scene.add(blob);

  /* clubs: one group per head shape; +y runs up the shaft from the middle of the face */
  const heads = {}; clubG.scene.updateMatrixWorld(true);
  /* the packed file keeps its own scale on these nodes, so each sits inside a plain group that the club code may move */
  for (const o of [...clubG.scene.children]) { const g = new THREE.Group(); heads[o.name] = g; g.add(o); o.traverse(q => { if (!q.isMesh) return; const n = q.material.name, map = q.material.map; q.frustumCulled = false; q.material = /grip/i.test(n) ? new THREE.MeshStandardMaterial({ color: map ? 0xffffff : 0x0b0b0c, roughness: .72, map, envMapIntensity: .7 }) : /dark/i.test(n) ? new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: .85, roughness: .22, envMapIntensity: 1.3 }) : steel(map); q.material.envMap = envTee; }); }

  /* live pictures on the screens in the room */
  function canvasScreen(names, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.flipY = false;
    for (const n of names) if (screens[n]) { screens[n].material.emissiveMap = t; screens[n].material.needsUpdate = true; }
    return { ctx: c.getContext('2d'), w, h, show() { t.needsUpdate = true; } };
  }
  return { room, screens, glass, ball, blob, matY: info.matY ?? .0787, heads, env, info, reflect, canvasScreen, floor, setSize(w, h) { mirror.res.value.set(w, h); RT.setSize(Math.round(w / 3), Math.round(h / 3)); } };
}
