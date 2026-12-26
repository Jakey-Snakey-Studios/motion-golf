/* The wood behind the nets. The trees nearest the tee are real meshes; the rest are pictures of the same trees that turn
   to face the eye, so 430 trees cost a handful of draw calls. Either file may be missing: the other covers for it if it can. */
import * as THREE from 'three';
import { height } from './ground.js';
import { FOG_GLSL, OUT_GLSL, share } from './turf.js';

const NEAR_MOST = 120, TRIANGLES = 1100000;

const PLACE = `
attribute vec4 iAt;
attribute vec4 iLit;
varying vec2 vUv;
varying vec3 vL;
varying vec3 vN;
varying vec3 vP;
varying float vUp;
`;
const MESH_VERT = `
${PLACE}
uniform float uTime;
uniform mat4 uNode;
uniform mat3 uUv;
void main(){
  vec3 p = (uNode * vec4(position, 1.)).xyz;
  vec3 n = normalize(mat3(uNode) * normal);
  float c = cos(iLit.w), s = sin(iLit.w);
  mat2 turn = mat2(c, -s, s, c);
  p.xz = turn * p.xz; n.xz = turn * n.xz;
  vUp = p.y;
  p.xz += vec2(sin(uTime * .8 + iLit.w * 9.), cos(uTime * .63 + iLit.w * 7.)) * .009 * p.y * p.y;
  vP = p * iAt.w + iAt.xyz; vN = n; vL = iLit.rgb;
  vUv = (uUv * vec3(uv, 1.)).xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const FAR_VERT = `
${PLACE}
uniform float uAspect;
uniform vec4 uTall;
void main(){
  vec2 to = normalize(cameraPosition.xz - iAt.xz + vec2(.0001, 0.));
  vec3 across = vec3(to.y, 0., -to.x);
  float turn = iLit.w * .63662;
  float cell = mod(floor(turn), 4.);
  float tall = uTall[int(cell)];
  float flip = fract(turn) < .5 ? -1. : 1.;
  vUp = position.y;
  vP = iAt.xyz + (across * position.x * uAspect / tall + vec3(0., position.y, 0.)) * iAt.w;
  vN = normalize(across * position.x * 1.4 + vec3(to.x, .25, to.y));
  vL = iLit.rgb;
  vUv = vec2((cell + .5 + position.x * flip * .985) * .25, position.y * tall);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const FRAG = `
uniform sampler2D uMap;
uniform vec3 uColor, uSky;
uniform float uCut, uSheet;
varying vec2 vUv;
varying vec3 vL;
varying vec3 vN;
varying vec3 vP;
varying float vUp;
${FOG_GLSL}
void main(){
  vec4 t = texture2D(uMap, vUv);
  float a = t.a;
  if (uCut > 0.) {
    /* Small copies of the picture lose their leaf edges, so give the cover back, then cut it a pixel wide */
    vec2 size = vec2(textureSize(uMap, 0));
    vec2 gx = dFdx(vUv) * size, gy = dFdy(vUv) * size;
    float lod = max(0., .5 * log2(max(max(dot(gx, gx), dot(gy, gy)), 1e-8)));
    a *= 1. + lod * .22;
    a = clamp((a - uCut) / max(fwidth(a), .0001) + .5, 0., 1.);
    if (a < .3) discard;
  } else a = 1.;
  vec3 n = normalize(vN) * (gl_FrontFacing || uSheet > .5 ? 1. : -1.);
  /* The field side of the wood takes the floodlight, lower branches sit in each other's shade, the tips keep some sky */
  vec3 field = normalize(vec3(-clamp(vP.x * .02, -1., 1.), .45, .55));
  float k = .35 + .65 * clamp(dot(n, field) * .6 + .4, 0., 1.);
  float deep = mix(.42, 1., smoothstep(0., .55, vUp));
  vec3 c = t.rgb * uColor * (vL * k * deep + uSky * .3 * max(n.y, 0.) * smoothstep(.3, 1., vUp));
  gl_FragColor = vec4(airFog(c, distance(cameraPosition, vP)), a);
  ${OUT_GLSL}
}`;

function treeParts(root, name) {
  const top = root.getObjectByName(name), parts = [];
  if (!top) return null;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), one = new THREE.Box3();
  top.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(one.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    parts.push(o);
  });
  if (!parts.length) return null;
  const k = 1 / (box.max.y - box.min.y);
  const fit = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));
  const tris = parts.reduce((s, o) => s + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3, 0);
  return { tris, parts: parts.map((o) => ({ geometry: o.geometry, material: Array.isArray(o.material) ? o.material[0] : o.material, matrix: fit.clone().multiply(o.matrixWorld) })) };
}

function white() {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/* How much of its cell's height each of the four pictured trees fills. A wide tree is drawn smaller to fit its cell, and
   without this it would stand that much too short beside its neighbours */
export function cellHeights(image) {
  const W = 128, H = 256, tall = [1, 1, 1, 1];
  let d = null, w = W, h = H;
  try {
    if (image?.data) { d = image.data; w = image.width; h = image.height; }
    else {
      const c = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(image, 0, 0, W, H); d = x.getImageData(0, 0, W, H).data;
    }
  } catch { return tall; }
  for (let i = 0; i < 4; i++) {
    let top = -1;
    for (let y = 0; y < h && top < 0; y++) for (let x = Math.floor(i * w / 4); x < Math.floor((i + 1) * w / 4); x++) if (d[(y * w + x) * 4 + 3] > 90) { top = y; break; }
    if (top >= 0) tall[i] = Math.max(.2, 1 - top / h);
  }
  return tall;
}

/* models: the scene of trees.glb. sheet: the texture from tree_far.webp, four trees side by side, feet on the bottom edge */
export function createTrees(layout, shared, light, { models = null, sheet = null } = {}, renderer = null) {
  const group = new THREE.Group(), kinds = models ? ['tree_a', 'tree_b'].map((n) => treeParts(models, n)).filter(Boolean) : [];
  group.name = 'trees'; group.matrixAutoUpdate = false; group.userData = { near: 0, far: 0 };
  if (models && !kinds.length) console.warn('Motion Golf: trees.glb holds no tree_a or tree_b');
  if (!kinds.length && !sheet) { console.warn('Motion Golf: no tree files yet (assets/range/trees.glb, tree_far.webp), so the wood is left out'); return group; }
  const out = [0, 0, 0], list = layout.trees.map(([x, d, h, rot]) => {
    const z = -d, y = height(x, z) - .3, end = d > 246, nx = end ? 0 : -Math.sign(x) * .82, nz = end ? .9 : .4;
    light.lightAt(x, y + h * .6, z, nx, .4, nz, out);
    const f = Math.sin(x * 12.9898 + d * 78.233) * 43758.5453, tint = .8 + .38 * (f - Math.floor(f));
    return { at: [x, y, z, h], lit: [out[0] * tint, out[1] * tint, out[2] * tint, rot * Math.PI / 180], far: Math.hypot(x, d) };
  }).sort((a, b) => a.far - b.far);
  let near = 0;
  if (kinds.length) {
    const each = kinds.reduce((s, k) => s + k.tris, 0) / kinds.length;
    near = Math.min(sheet ? NEAR_MOST : list.length, Math.floor(TRIANGLES / each), list.length);
    if (!sheet) console.warn(`Motion Golf: tree_far.webp is missing, so only the nearest ${near} trees are drawn`);
  } else console.warn('Motion Golf: trees.glb is missing, so every tree is a flat picture');
  const instance = (geo, some) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const n of ['position', 'normal', 'uv']) if (geo.attributes[n]) g.setAttribute(n, geo.attributes[n]);
    g.setAttribute('iAt', new THREE.InstancedBufferAttribute(new Float32Array(some.flatMap((t) => t.at)), 4));
    g.setAttribute('iLit', new THREE.InstancedBufferAttribute(new Float32Array(some.flatMap((t) => t.lit)), 4));
    g.instanceCount = some.length;
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const { at: [x, y, z, h] } of some) { box.expandByPoint(v.set(x - h * .5, y, z - h * .5)); box.expandByPoint(v.set(x + h * .5, y + h, z + h * .5)); }
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return g;
  };
  const put = (geometry, { uniforms, ...rest }, name) => {
    const m = new THREE.ShaderMaterial({
      name, fragmentShader: FRAG, ...rest,
      uniforms: { ...share(shared, ['uFog']), uSky: { value: new THREE.Vector3(...layout.sky.up) }, ...uniforms },
    });
    const o = new THREE.Mesh(geometry, m);
    o.name = name; o.matrixAutoUpdate = false; group.add(o);
  };
  const max = renderer?.capabilities ? renderer.capabilities.getMaxAnisotropy() : 4, blank = white();
  kinds.forEach((kind, i) => {
    const some = list.slice(0, near).filter((t, n) => n % kinds.length === i);
    if (!some.length) return;
    for (const { geometry, material, matrix } of kind.parts) {
      /* the broadleaf pictures are white: their green and brown are set here, and their cut-out is not marked in the file */
      const map = material.map || null, cut = material.alphaTest > 0 || material.transparent || /leaves/i.test(material.name) ? material.alphaTest || .5 : 0, leaf = /leaves/i.test(material.name), bark = /bark/i.test(material.name), c = leaf ? { r: .165, g: .26, b: .095 } : bark ? { r: .5, g: .42, b: .34 } : material.color;
      if (map) { map.anisotropy = Math.min(4, max); map.updateMatrix(); }
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      put(instance(geometry, some), {
        vertexShader: MESH_VERT, side: cut ? THREE.DoubleSide : material.side, alphaToCoverage: cut > 0,
        uniforms: {
          uTime: shared.uTime, uMap: { value: map || blank }, uColor: { value: new THREE.Vector3(c.r, c.g, c.b) }, uCut: { value: cut }, uSheet: { value: 0 },
          uNode: { value: matrix }, uUv: { value: map ? map.matrix : new THREE.Matrix3() },
        },
      }, 'trees near');
    }
  });
  const rest = list.slice(near);
  if (sheet && rest.length) {
    sheet.colorSpace = THREE.SRGBColorSpace; sheet.anisotropy = Math.min(4, max); sheet.generateMipmaps = true; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.needsUpdate = true;
    const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, .5, 0);
    const im = sheet.image, aspect = im && im.width ? im.width / 4 / im.height : .6;
    put(instance(quad, rest), {
      vertexShader: FAR_VERT, side: THREE.DoubleSide, alphaToCoverage: true,
      uniforms: { uMap: { value: sheet }, uColor: { value: new THREE.Vector3(1, 1, 1) }, uCut: { value: .45 }, uSheet: { value: 1 }, uAspect: { value: aspect }, uTall: { value: new THREE.Vector4(...(sheet.userData?.tall || cellHeights(im))) } },
    }, 'trees far');
  }
  group.userData.near = near; group.userData.far = sheet ? rest.length : 0;
  return group;
}
