/* The whole view past the edge of the tee: field, targets, boards, poles, lamps, nets, wood, range balls, sky, tracer and ball.
   Everything is placed by assets/range/layout.json (written by design/layout.py) and stands on game/ground.js.
   Fixed things are joined into one mesh and lit once at build time, so the whole outfield is about twenty draw calls.

   const { layout, textures } = await loadOutfield();
   const out = createOutfield({ scene, renderer, layout, textures });
   out.update(t, dt, camera) every frame, before the scene is drawn. */
import * as THREE from 'three';
import { height, normal, surface, surfaceY } from './ground.js';
import { createShared, createLight, createTurf, createTargets, createFlags, grassTexture, share, FOG_GLSL, OUT_GLSL, THIN_GLSL, COUNT, PULSE_TIME } from './turf.js';
import { createTrees } from './trees.js';
import { createTracer, createBall } from './tracer.js';

/* ---------- files ---------- */
export async function loadOutfield(base = 'assets/range/', onStep = null) {
  const picture = (name, note) => new THREE.TextureLoader().loadAsync(base + name).catch(() => { console.warn(`Motion Golf: ${base}${name} is missing, ${note}`); return null; });
  const models = async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('../lib/jsm/loaders/GLTFLoader.js'), import('../lib/jsm/libs/meshopt_decoder.module.js')]);
      return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + 'trees.glb')).scene;
    } catch (e) { console.warn(`Motion Golf: ${base}trees.glb could not be read, so no tree meshes`, e?.message || e); return null; }
  };
  const jobs = [
    fetch(base + 'layout.json').then((r) => { if (!r.ok) throw new Error('layout.json is missing'); return r.json(); }),
    picture('grass.webp', 'so the turf is plain'), picture('sky.webp', 'so the sky is a plain dusk fade'), picture('tree_far.webp', 'so far trees are left out'), models(),
  ];
  let done = 0;
  for (const j of jobs) j.then(() => onStep && onStep(++done / jobs.length), () => {});
  const [layout, grass, sky, treeFar, trees] = await Promise.all(jobs);
  return { layout, textures: { grass, sky, treeFar, trees } };
}

/* ---------- one mesh for everything that stands still ---------- */
class Solids {
  constructor(light) { this.light = light; this.pos = []; this.nor = []; this.off = []; this.col = []; this.lit = []; this.idx = []; this.out = [0, 0, 0]; }
  vert(p, n, col, glow = 0, off = null) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(col[0], col[1], col[2], glow);
    if (off) this.off.push(off[0], off[1], off[2]); else this.off.push(0, 0, 0);
    this.light.lightAt(p[0], p[1], p[2], n[0], n[1], n[2], this.out, true); this.lit.push(...this.out);
    return this.pos.length / 3 - 1;
  }
  /* A flat piece, turned to face along n whichever way round its corners come */
  poly(ps, n, col, glow) {
    const [a, b, c] = ps, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const way = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    const at = ps.map((p) => this.vert(p, n, col, glow));
    for (let i = 2; i < at.length; i++) if (way > 0) this.idx.push(at[0], at[i - 1], at[i]); else this.idx.push(at[0], at[i], at[i - 1]);
  }
  /* A box with cut edges that catch the light. tilt leans it about the line down the range */
  box(cx, cy, cz, sx, sy, sz, col, { edge = .03, tilt = 0, glow = 0 } = {}) {
    const h = [sx / 2, sy / 2, sz / 2], c = Math.cos(tilt), s = Math.sin(tilt), cut = Math.min(edge, ...h.map((k) => k * .8));
    const lean = (p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]];
    const at = (g, a) => { const p = lean(g.map((k, i) => k * (h[i] - (i === a ? 0 : cut)))); return [p[0] + cx, p[1] + cy, p[2] + cz]; };
    const unit = (v) => { const l = Math.hypot(...v); return lean(v.map((k) => k / l)); };
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, d = (a + 2) % 3;
      for (const i of [-1, 1]) {
        const g = (j, k) => { const v = [0, 0, 0]; v[a] = i; v[b] = j; v[d] = k; return v; }, n = [0, 0, 0]; n[a] = i;
        this.poly([at(g(-1, -1), a), at(g(1, -1), a), at(g(1, 1), a), at(g(-1, 1), a)], unit(n), col, glow);
        for (const j of [-1, 1]) { const m = [0, 0, 0]; m[a] = i; m[b] = j; this.poly([at(g(j, -1), a), at(g(j, -1), b), at(g(j, 1), b), at(g(j, 1), a)], unit(m), col, glow); }
      }
    }
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) this.poly([at([i, j, k], 0), at([i, j, k], 1), at([i, j, k], 2)], unit([i, j, k]), col, glow);
  }
  post(x, z, y0, y1, r, col, sides = 12, rows = 1) {
    const at = this.pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      this.vert([x + c * r, y0 + (y1 - y0) * j / rows, z + s * r], [c, 0, s], col, 0, [c * r, 0, s * r]);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) { const a = at + j * (sides + 1) + i, b = a + sides + 1; this.idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const top = this.vert([x, y1, z], [0, 1, 0], col);
    for (let i = 0; i <= sides; i++) { const a = i / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); this.vert([x + c * r, y1, z + s * r], [0, 1, 0], col, 0, [c * r, 0, s * r]); if (i) this.idx.push(top, top + i + 1, top + i); }
  }
  /* Numbers cut from the lettering's own outlines: sharp at any distance, no picture needed */
  words(text, digits, cx, cy, z, size, col, glow) {
    const all = [...text].map((c) => digits[c]);
    let wide = 0, lo = Infinity, hi = -Infinity;
    for (const d of all) { wide += d.w; for (const c of d.c) for (const p of c) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); } }
    let x = cx - wide * size / 2;
    for (const d of all) {
      const loops = d.c.map((c) => c.map((p) => new THREE.Vector2(p[0], p[1]))).map((c) => ({ c, area: THREE.ShapeUtils.area(c) }));
      const big = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a));
      const outer = loops.filter((l) => l.area * big.area > 0), holes = loops.filter((l) => l.area * big.area < 0);
      for (const o of outer) {
        const mine = holes.filter((h) => inside(h.c[0], o.c)).map((h) => h.c), pts = [o.c, ...mine].flat();
        const at = pts.map((p) => this.vert([x + p.x * size, cy + (p.y - (lo + hi) / 2) * size, z], [0, 0, 1], col, glow));
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(o.c, mine)) {
          const A = pts[a], B = pts[b], C = pts[c], way = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
          if (way > 0) this.idx.push(at[a], at[b], at[c]); else this.idx.push(at[a], at[c], at[b]);
        }
      }
      x += d.w * size;
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('aOff', this.off, 3); f('aCol', this.col, 4); f('aLight', this.lit, 3); g.setIndex(this.idx);
    return g;
  }
}
function inside(p, loop) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const a = loop[i], b = loop[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) odd = !odd; }
  return odd;
}

/* aCol.w is how much a piece glows. The board numbers use .25, which also marks them to win over the board just behind them */
const NUMBER = .25;
const SOLID_VERT = `
attribute vec4 aCol;
attribute vec3 aLight;
varying vec3 vP;
varying vec3 vN;
varying vec4 vC;
varying vec3 vL;
${THIN_GLSL}
void main(){
  vec3 p = keepThin(position, .55);
  vP = p; vN = normal; vC = aCol; vL = aLight;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  if (abs(aCol.w - ${NUMBER}) < .01) {
    vec4 q = projectionMatrix * viewMatrix * vec4(mix(p, cameraPosition, .0025), 1.);
    gl_Position.z = q.z / q.w * gl_Position.w;
  }
}`;
const SOLID_FRAG = `
uniform vec3 uSky;
varying vec3 vP;
varying vec3 vN;
varying vec4 vC;
varying vec3 vL;
${FOG_GLSL}
void main(){
  float dist = distance(cameraPosition, vP);
  vec3 V = (cameraPosition - vP) / dist, n = normalize(vN);
  float rim = pow(1. - clamp(dot(n, V), 0., 1.), 4.);
  vec3 c = vC.rgb * (vL + vC.w) + uSky * rim * .16 * step(vC.w, .001);
  gl_FragColor = vec4(airFog(c, dist), 1.);
  ${OUT_GLSL}
}`;

function createSolids(layout, shared, light) {
  const s = new Solids(light), steel = [.045, .048, .055], white = [.9, .9, .85];
  for (const p of layout.poles) {
    const y = height(p.x, -p.d), z = -p.d;
    s.post(p.x, z, y - 1, y + 34, .24, steel, 12, 6);
    if (!p.lamp) continue;
    const sg = p.x > 0 ? -1 : 1;
    s.box(p.x + sg * .32, y + 27, z, .14, .14, 4.1, steel);
    for (let k = -1; k <= 1; k++) {
      s.box(p.x + sg * .6, y + 27, z - k * 1.5, .5, .8, 1.2, steel, { edge: .04, tilt: sg * .6 });
      s.box(p.x + sg * .9, y + 26.8, z - k * 1.5, .06, .62, 1, [1, .95, .86], { edge: .01, tilt: sg * .6, glow: 20 });
    }
  }
  for (const b of layout.boards) {
    const z = -b.d, y = height(b.x, z), k = b.s, cy = y + 1.3 * k + .3;
    s.box(b.x, cy, z, 3.1 * k, 1.5 * k, .14, steel);
    s.words(String(b.yd), layout.digits, b.x, cy, z + .085, 1.35 * k, [.85, .85, .82], NUMBER);
    for (const q of [-1, 1]) s.post(b.x + q * 1.1 * k, z, y - .2, y + .8 * k + .3, .06, steel, 10);
  }
  for (const t of layout.targets) { const y = height(t.x, -t.d) + .12; s.post(t.x, -t.d, y, y + 3.6, .045, white, 10, 4); }
  const o = new THREE.Mesh(s.geometry(), new THREE.ShaderMaterial({
    name: 'solids', vertexShader: SOLID_VERT, fragmentShader: SOLID_FRAG,
    uniforms: { ...share(shared, ['uFog', 'uPx']), uSky: { value: new THREE.Vector3(...layout.sky.edge) } },
  }));
  o.name = 'solids'; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- soft glare around each group of lamps ---------- */
const GLARE_VERT = `
attribute vec3 iAt;
attribute vec3 iAim;
uniform float uPx;
varying vec2 vQ;
varying float vK;
void main(){
  vec3 to = cameraPosition - iAt;
  float d = length(to);
  vK = .22 + .78 * pow(clamp(dot(to / d, iAim), 0., 1.), 2.);
  vQ = position.xy;
  vec4 c = viewMatrix * vec4(iAt + to / d * .8, 1.);
  c.xy += position.xy * max(4.2, 26. * uPx * d);
  gl_Position = projectionMatrix * c;
}`;
const GLARE_FRAG = `
uniform vec3 uColor;
varying vec2 vQ;
varying float vK;
void main(){
  float d = clamp(1. - length(vQ), 0., 1.);
  float k = (d * d * d * .5 + pow(d, 12.) * .6) * vK;
  if (k < .002) discard;
  gl_FragColor = vec4(uColor, 1.);
  ${OUT_GLSL}
  gl_FragColor = vec4(gl_FragColor.rgb * k, 0.);
}`;
const OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
function spread(list) { return new THREE.Sphere().setFromPoints(list.map((p) => new THREE.Vector3(...p))); }
function many(base, attributes, count, sphere) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.setAttribute('position', base.attributes.position);
  for (const [n, [a, s]] of Object.entries(attributes)) g.setAttribute(n, new THREE.InstancedBufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), s));
  g.instanceCount = count; g.boundingSphere = sphere;
  return g;
}
function createGlare(layout, shared, light) {
  const at = light.lamps.map((l) => [l.at[0] - Math.sign(l.at[0]) * -.7, l.at[1] + .4, l.at[2]]), ball = spread(at);
  ball.radius += 6;
  const g = many(new THREE.PlaneGeometry(2, 2), { iAt: [at.flat(), 3], iAim: [light.lamps.flatMap((l) => l.aim), 3] }, at.length, ball);
  const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'glare', vertexShader: GLARE_VERT, fragmentShader: GLARE_FRAG, ...OVER, uniforms: { ...share(shared, ['uPx']), uColor: { value: new THREE.Vector3(1.6, 1.46, 1.24) } } }));
  o.name = 'glare'; o.renderOrder = 8; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- nets: a haze from far off, real mesh from close by ---------- */
const NET_VERT = `
attribute vec2 aAt;
attribute vec3 aLight;
varying vec2 vQ;
varying vec3 vL;
varying vec3 vP;
void main(){ vQ = aAt; vL = aLight; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const NET_FRAG = `
uniform float uCover, uTop;
varying vec2 vQ;
varying vec3 vL;
varying vec3 vP;
${FOG_GLSL}
/* How much of a pixel a set of lines covers: right at every distance, so it fades and never sparkles */
float lines(float x, float every, float wide){
  float f = max(fwidth(x), 1e-5);
  float d = abs(fract(x / every - .5) - .5) * every;
  float near = clamp((wide * .5 - d) / f + .5, 0., 1.) * min(1., wide / f);
  return mix(near, wide / every, smoothstep(.35, .9, f / every));
}
void main(){
  vec2 k = vec2(vQ.x + vQ.y, vQ.x - vQ.y);
  float mesh = max(lines(k.x, .07, .0046), lines(k.y, .07, .0046));
  float rope = max(lines(vQ.x, 11., .05), lines(vQ.y, 11., .05));
  float top = 1. - smoothstep(.04, .04 + 1.5 * max(fwidth(vQ.y), .001), uTop - vQ.y);
  float a = max(max(mesh, uCover * .92), max(rope * .55, top * .6));
  vec3 c = vec3(.022, .027, .032) * (vL + .35);
  gl_FragColor = vec4(airFog(c, distance(cameraPosition, vP)), a);
  ${OUT_GLSL}
}`;
function createNets(layout, shared, light) {
  const pos = [], uv = [], lit = [], idx = [], out = [0, 0, 0];
  for (const n of layout.nets) {
    const dx = n.b[0] - n.a[0], dz = -(n.b[1] - n.a[1]), long = Math.hypot(dx, dz), nx = Math.max(1, Math.round(long / 11)), ny = 4, at = pos.length / 3;
    const face = Math.abs(dx) > Math.abs(dz) ? [0, 0, 1] : [-Math.sign(n.a[0]), 0, 0];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const x = n.a[0] + dx * i / nx, z = -n.a[1] + dz * i / nx, y = n.low + (n.high - n.low) * j / ny;
      pos.push(x, y, z); uv.push(long * i / nx, y - n.high + 34); lit.push(...light.lightAt(x, y, z, ...face, out));
      if (i && j) { const a = at + j * (nx + 1) + i; idx.push(a, a - 1, a - nx - 1, a - 1, a - nx - 2, a - nx - 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aAt', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLight', new THREE.Float32BufferAttribute(lit, 3)); g.setIndex(idx);
  const o = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'nets', vertexShader: NET_VERT, fragmentShader: NET_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    uniforms: { ...share(shared, ['uFog']), uCover: { value: .13 }, uTop: { value: 34 } },
  }));
  o.name = 'nets'; o.renderOrder = 5; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- range balls lying about ---------- */
const LYING = .03;
const LYING_VERT = `
attribute vec3 iAt;
attribute vec3 iLight;
uniform float uPx;
varying vec3 vN;
varying vec3 vL;
varying vec3 vP;
varying float vWhole;
void main(){
  float least = 1.15 * uPx * distance(cameraPosition, iAt), r = max(${LYING}, least);
  /* A ball too small to see is drawn a little larger and a little dimmer, which reads the same and does not twinkle */
  vWhole = clamp(${LYING} / least, .45, 1.);
  vN = position; vL = iLight; vP = iAt + vec3(0., r * .86, 0.) + position * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const LYING_FRAG = `
varying vec3 vN;
varying vec3 vL;
varying vec3 vP;
varying float vWhole;
${FOG_GLSL}
void main(){
  vec3 n = normalize(vN);
  float k = mix(.22, 1., smoothstep(-.9, .6, n.y)) * (.86 + .14 * n.z);
  vec3 c = vec3(.85, .85, .8) * vL * k * vWhole;
  gl_FragColor = vec4(airFog(c, distance(cameraPosition, vP)), 1.);
  ${OUT_GLSL}
}`;
function createLying(layout, shared, light) {
  const n = layout.balls.length, at = new Float32Array(n * 3), lit = new Float32Array(n * 3), out = [0, 0, 0];
  layout.balls.forEach(([x, d], i) => { const y = surfaceY(x, -d); at.set([x, y, -d], i * 3); lit.set(light.lightAt(x, y, -d, 0, 1, 0, out, true), i * 3); });
  const g = many(new THREE.IcosahedronGeometry(1, 1), { iAt: [at, 3], iLight: [lit, 3] }, n, new THREE.Sphere(new THREE.Vector3(0, -5, -108), 160));
  const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'range balls', vertexShader: LYING_VERT, fragmentShader: LYING_FRAG, uniforms: share(shared, ['uFog', 'uPx']) }));
  o.name = 'range balls'; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- pitch marks where balls come down ---------- */
const MARKS = 64;
const MARK_VERT = `
attribute vec4 iAt;
attribute vec4 iUp;
varying vec2 vQ;
varying float vSeed;
void main(){
  vec3 n = iUp.xyz, x = normalize(cross(vec3(0., 0., 1.), n)), z = cross(n, x);
  float c = cos(iUp.w), s = sin(iUp.w);
  vQ = position.xy; vSeed = iUp.w;
  vec2 q = mat2(c, s, -s, c) * position.xy * iAt.w;
  vec4 v = viewMatrix * vec4(iAt.xyz + x * q.x + z * q.y + n * .012, 1.);
  v.xyz *= .999;
  gl_Position = projectionMatrix * v;
}`;
const MARK_FRAG = `
varying vec2 vQ;
varying float vSeed;
void main(){
  float a = atan(vQ.y, vQ.x), r = length(vQ * vec2(1., 1.35));
  float torn = .1 * sin(a * 5. + vSeed * 7.) + .07 * sin(a * 11. - vSeed * 3.);
  float hole = 1. - smoothstep(.34, .58, r + torn);
  float lip = smoothstep(.35, .55, r + torn) * (1. - smoothstep(.6, .95, r + torn));
  gl_FragColor = vec4(mix(vec3(.05, .032, .014), vec3(.2, .19, .06), lip), max(hole * .8, lip * .45));
  ${OUT_GLSL}
}`;
function createMarks() {
  const at = new Float32Array(MARKS * 4), up = new Float32Array(MARKS * 4), g = many(new THREE.PlaneGeometry(2, 2), { iAt: [at, 4], iUp: [up, 4] }, 0, new THREE.Sphere(new THREE.Vector3(0, -5, -120), 200));
  for (const n of ['iAt', 'iUp']) g.attributes[n].setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'pitch marks', vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: {} }));
  mesh.name = 'pitch marks'; mesh.renderOrder = 3; mesh.visible = false; mesh.matrixAutoUpdate = false;
  let made = 0;
  return {
    mesh,
    get count() { return Math.min(made, MARKS); },
    /* size is the half width in metres. Marks only show on turf: floors and dishes stay clean. The oldest goes first */
    add(x, z, size = .07) {
      if (!(x - x === 0 && z - z === 0) || surface(x, z).kind !== 'turf') return false;
      const i = made++ % MARKS;
      at.set([x, height(x, z), z, size], i * 4); up.set([...normal(x, z), x * 37.7 + z * 19.3], i * 4);
      up[i * 4 + 3] %= 6.2832;
      g.attributes.iAt.needsUpdate = g.attributes.iUp.needsUpdate = true; g.instanceCount = Math.min(made, MARKS); mesh.visible = true;
      return true;
    },
    clear() { made = 0; g.instanceCount = 0; mesh.visible = false; },
  };
}

/* ---------- sky ---------- */
const SKY_VERT = `
varying vec3 vD;
void main(){
  vD = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 50., 1.);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = `
uniform sampler2D uMap;
uniform float uHas, uPower, uFront;
uniform vec3 uTint, uGround;
varying vec3 vD;
void main(){
  vec3 d = normalize(vD);
  vec3 c;
  if (uHas > .5) {
    vec2 at = vec2(uFront + .25 - atan(-d.z, d.x) * .15915494, asin(clamp(d.y, -1., 1.)) * .31830989 + .5);
    c = textureLod(uMap, at, 0.).rgb;
  } else {
    float h = clamp(d.y, 0., 1.), west = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(vec2(.31, -.95)));
    c = mix(vec3(.72, .44, .38), vec3(.36, .22, .27), smoothstep(0., .22, h));
    c = mix(c, vec3(.13, .1, .17), smoothstep(.12, .75, h));
    c *= mix(.55, 1.25, west * west);
  }
  c *= uTint * uPower;
  /* Under the horizon it is dark ground, not a second sky */
  c = mix(c, uGround, 1. - smoothstep(-.03, .004, d.y));
  gl_FragColor = vec4(c, 1.);
  ${OUT_GLSL}
}`;
/* Where on sky.webp straight down the range is. design/bake_range.py turns its panorama camera to +x, which puts it a quarter of the way
   across. A picture straight from Poly Haven, not turned, needs layout.sky.frontU instead: out.tune.skyFront.value sets it */
const SKY_FRONT = .25;
function createSky(layout, tex) {
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true; }
  const e = layout.sky.edge, o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({
    name: 'sky', vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uMap: { value: tex }, uHas: { value: tex ? 1 : 0 }, uPower: { value: 1 }, uFront: { value: SKY_FRONT },
      uTint: { value: new THREE.Vector3(1, 1, 1) }, uGround: { value: new THREE.Vector3(e[0] * .05, e[1] * .07, e[2] * .05) },
    },
  }));
  o.name = 'sky'; o.frustumCulled = false; o.renderOrder = 2; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- all of it ---------- */
export function createOutfield({ scene, renderer = null, layout, textures = {} }) {
  const group = new THREE.Group(), shared = createShared(layout), light = createLight(layout), grass = grassTexture(textures?.grass, renderer);
  const turf = createTurf(layout, shared, light, grass), targets = createTargets(layout, shared, light, grass), sky = createSky(layout, textures?.sky || null);
  const nets = createNets(layout, shared, light), marks = createMarks(), tracer = createTracer(shared);
  const ball = createBall(shared, tracer.tint);
  group.name = 'outfield';
  group.add(turf, targets, createFlags(layout, shared, light), createSolids(layout, shared, light), createGlare(layout, shared, light), nets,
    createLying(layout, shared, light), createTrees(layout, shared, light, { models: textures?.trees || null, sheet: textures?.treeFar || null }, renderer), marks.mesh, sky, ...tracer.meshes, ball);
  if (scene) scene.add(group);
  const pulse = shared.uPulse.value, size = shared.uRes.value;
  let fixed = false;
  return {
    group, tracer, ball, divots: marks, light,
    /* Dials for the lead, all in linear light: out.tune.sky.value = 1.2 and so on */
    tune: { sky: sky.material.uniforms.uPower, skyTint: sky.material.uniforms.uTint, skyFront: sky.material.uniforms.uFront, rings: targets.material.uniforms.uGlow, spill: shared.uSpill, fog: shared.uFog, nets: nets.material.uniforms.uCover, tracer: tracer.half, ballGlow: ball.children[1].material.uniforms.uLeast },
    /* Only needed when the scene is drawn into something that is not the size of the canvas. resize() goes back to the canvas */
    resize(w, h) { fixed = w > 0 && h > 0; if (fixed) size.set(w, h); },
    /* Sends a ring of light out from target i. The rest of the scene stays as it is */
    hitTarget(i) { if (Number.isInteger(i) && i >= 0 && i < COUNT) pulse[i] = 0; },
    update(t, dt, camera) {
      shared.uTime.value = t;
      if (!fixed && renderer) renderer.getDrawingBufferSize(size);
      if (camera) shared.uPx.value = 2 / (camera.projectionMatrix.elements[5] * size.y);
      for (let i = 0; i < COUNT; i++) if (pulse[i] >= 0) { const a = pulse[i] + dt; pulse[i] = a < PULSE_TIME ? a : -1; }
      tracer.update(dt); ball.update();
    },
    /* Takes the outfield out of the scene and gives its video memory back, pictures included */
    dispose() {
      const gone = new Set([grass]);
      group.traverse((o) => {
        if (!o.isMesh) return;
        gone.add(o.geometry).add(o.material);
        for (const u of Object.values(o.material.uniforms)) if (u.value?.isTexture) gone.add(u.value);
      });
      for (const g of gone) g.dispose();
      group.removeFromParent();
    },
  };
}
