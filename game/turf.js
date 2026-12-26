/* The field itself: rolling mown turf, the lit ring targets and the light that falls on everything outdoors.
   There are no three.js lights here. Floodlights and sky are worked out once per vertex (lightAt) and the coloured
   light around each target is worked out in the shaders, so a hit can pulse one ring without touching the rest.
   Light is stored as the brightness of a white surface (irradiance over pi), in the units of the approved Blender picture. */
import * as THREE from 'three';
import { height, normal } from './ground.js';

export const COUNT = 7;
export const PULSE_TIME = 1.5;
const FLOOD = 24000 / (Math.PI * Math.PI);
const FLOOD_COLOR = [1, .93, .8];
/* A Blender point lamp of 260 W per metre of radius: 260 / (4 pi pi) */
const SPILL = 6.586;
/* Average colour of assets/range/grass.webp in linear light, and the tint the approved picture puts on it */
const GRASS_MEAN = [.314, .227, .102];
const GRASS_TINT = [.627, .969, .38];

/* ---------- shared shader pieces ---------- */
export const FOG_GLSL = `
uniform vec4 uFog;
vec3 airFog(vec3 c, float dist){ return mix(c, uFog.rgb, 1. - exp(-dist * uFog.w)); }
`;
export const OUT_GLSL = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
/* Keeps thin things (poles, flag sticks, rings) at least a set part of a pixel wide, so they never crawl or break up */
export const THIN_GLSL = `
uniform float uPx;
attribute vec3 aOff;
vec3 keepThin(vec3 p, float least){
  float l = length(aOff);
  if (l < .0001) return p;
  float want = least * uPx * distance(cameraPosition, p);
  return p + aOff * (max(want / l, 1.) - 1.);
}
`;
export const TARGET_GLSL = `
uniform vec4 uTgt[${COUNT}];
uniform vec3 uTgtCol[${COUNT}];
uniform float uPulse[${COUNT}];
uniform float uSpill;
float pulseWave(int i, float d, float r){
  float a = uPulse[i];
  if (a < 0.) return 0.;
  float left = 1. - a / ${PULSE_TIME.toFixed(2)};
  float w = .3 + r * .1;
  float k = (d - a * r * 1.65) / w;
  return exp(-k * k) * left * left;
}
vec3 targetLight(vec3 p, vec3 n){
  vec3 sum = vec3(0.);
  for (int i = 0; i < ${COUNT}; i++) {
    vec4 t = uTgt[i];
    vec2 q = p.xz - t.xy;
    float d2 = dot(q, q), far = t.z * 3.4;
    if (d2 > far * far) continue;
    vec3 l = vec3(t.x, t.w + 2.2, t.y + t.z * .3) - p;
    float l2 = dot(l, l) + .4;
    float lamp = ${SPILL} * t.z / l2 * max(dot(n, l) / sqrt(l2), 0.);
    float d = sqrt(d2);
    float ring = .55 * exp(-max(d - t.z, 0.) / (.5 + .09 * t.z)) * step(t.z * .99, d);
    float edge = 1. - d2 / (far * far);
    sum += uTgtCol[i] * ((lamp + ring) * uSpill + pulseWave(i, d, t.z) * 2.6) * edge * edge;
  }
  return sum;
}
`;

/* ---------- light worked out on the processor ---------- */
export function createLight(layout) {
  const lamps = layout.poles.filter((p) => p.lamp).map((p) => {
    const sg = p.x > 0 ? -1 : 1, g = height(p.x, -p.d);
    const at = [p.x + sg * 1.6, g + 26.4, -p.d];
    const v = [p.x * .1 - at[0], layout.g0 - at[1], -(p.d + 18) - at[2]], l = Math.hypot(...v);
    return { at, aim: v.map((k) => k / l) };
  });
  const up = layout.sky.up, side = layout.sky.side;
  /* out receives r, g, b. shade darkens the sky part (under trees). spill adds the target lamps, for things whose shader does not */
  function lightAt(x, y, z, nx, ny, nz, out, spill = false, shade = 1) {
    let f = 0;
    for (const { at, aim } of lamps) {
      const dx = at[0] - x, dy = at[1] - y, dz = at[2] - z, d2 = dx * dx + dy * dy + dz * dz + .2, d = Math.sqrt(d2);
      const from = -(dx * aim[0] + dy * aim[1] + dz * aim[2]) / d, onto = (dx * nx + dy * ny + dz * nz) / d;
      if (from > 0 && onto > 0) f += FLOOD * from * onto / d2;
    }
    const k = ny * .5 + .5;
    for (let c = 0; c < 3; c++) out[c] = f * FLOOD_COLOR[c] * shade + (side[c] * (1 - Math.abs(ny)) + up[c] * k * Math.abs(ny)) * shade;
    if (spill) for (const t of layout.targets) {
      const far = t.r * 3.4, qx = x - t.x, qz = z + t.d, q = qx * qx + qz * qz;
      if (q > far * far) continue;
      const lx = -qx, ly = height(t.x, -t.d) + 2.32 - y, lz = -qz + t.r * .3, l2 = lx * lx + ly * ly + lz * lz + .4;
      const e = SPILL * t.r / l2 * Math.max(0, (lx * nx + ly * ny + lz * nz) / Math.sqrt(l2)) * (1 - q / (far * far)) ** 2;
      for (let c = 0; c < 3; c++) out[c] += Math.min(e, 4) * t.color[c];
    }
    return out;
  }
  return { lightAt, lamps };
}

/* ---------- smooth noise for broad light and dark patches ---------- */
function hash(i, j) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}
function patches(x, z) { return (noise(x * .05, z * .05) + noise(x * .1 + 31, z * .1) * .5 + noise(x * .2, z * .2 + 17) * .25) / 1.75; }

/* ---------- everything the outdoor shaders share ---------- */
export function createShared(layout) {
  const t = layout.targets, e = layout.sky.edge;
  return {
    uTime: { value: 0 },
    uPx: { value: .001 },
    uRes: { value: new THREE.Vector2(1920, 1080) },
    uFog: { value: new THREE.Vector4(e[0], e[1], e[2], .00035) },
    uTgt: { value: t.map((k) => new THREE.Vector4(k.x, -k.d, k.r, height(k.x, -k.d) + .12)) },
    uTgtCol: { value: t.map((k) => new THREE.Vector3(...k.color)) },
    uPulse: { value: new Float32Array(COUNT).fill(-1) },
    uSpill: { value: 1 },
  };
}
export function share(shared, names) {
  const u = {};
  for (const n of names) u[n] = shared[n];
  return u;
}

function plainGrass() {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { const k = .8 + hash(i % n, i / n | 0) * .4; d[i * 4] = 152 * k; d[i * 4 + 1] = 131 * k; d[i * 4 + 2] = 90 * k; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter;
  return t;
}
export function grassTexture(tex, renderer) {
  const t = tex || plainGrass();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = renderer?.capabilities ? Math.min(16, renderer.capabilities.getMaxAnisotropy()) : 8;
  t.needsUpdate = true;
  return t;
}

/* ---------- the field ---------- */
const TURF_VERT = `
attribute vec4 aLight;
varying vec3 vP;
varying vec3 vN;
varying vec4 vL;
void main(){
  vP = position; vN = normal; vL = aLight;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;
const TURF_FRAG = `
uniform sampler2D uGrass;
uniform vec3 uMean, uTint, uSheen;
varying vec3 vP;
varying vec3 vN;
varying vec4 vL;
${FOG_GLSL}${TARGET_GLSL}
const vec3 LUM = vec3(.2126, .7152, .0722);
float h21(vec2 p){ p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
const mat2 TURN_B = mat2(.7986, .6018, -.6018, .7986);
const mat2 TURN_C = mat2(.9397, -.3420, .3420, .9397);
/* The same photograph laid twice at different sizes and angles, swapped by soft patches, so no repeat lines up */
vec3 blades(vec2 p, float m, vec2 gx, vec2 gy){
  vec3 a = textureGrad(uGrass, p / 2.4, gx / 2.4, gy / 2.4).rgb;
  vec3 b = textureGrad(uGrass, TURN_B * p / 3.3 + .37, TURN_B * gx / 3.3, TURN_B * gy / 3.3).rgb;
  return mix(a, b, m);
}
void main(){
  vec3 toEye = cameraPosition - vP;
  float dist = length(toEye);
  vec3 V = toEye / dist, N = normalize(vN);
  vec2 p = vP.xz, gx = dFdx(p), gy = dFdy(p);
  float foot = max(length(gx), length(gy));
  float lMean = dot(uMean, LUM);
  float m = smoothstep(.36, .64, vnoise(p * .33));
  float close = 1. - smoothstep(4., 20., dist);
  float rough = smoothstep(51., 60., abs(p.x) + (vL.w - 1.) * 9.);

  /* Near the eye the blades get real depth: look a little further along the ground where the grass is low */
  if (close > 0.) {
    vec2 slide = V.xz / max(V.y, .3) * (.022 + .03 * rough) * close;
    float h = clamp(dot(blades(p, m, gx, gy), LUM) / lMean * .5, 0., 1.);
    h = mix(h, clamp(dot(blades(p - slide * (1. - h), m, gx, gy), LUM) / lMean * .5, 0., 1.), .6);
    p -= slide * (1. - h);
  }
  vec3 tex = blades(p, m, gx, gy);
  float broad = dot(textureGrad(uGrass, TURN_C * vP.xz / 17., TURN_C * gx / 17., TURN_C * gy / 17.).rgb, LUM) / lMean;

  /* Fine detail gives way to its own average as it shrinks, before it can shimmer or show its repeat */
  float keep = 1. - smoothstep(22., 85., dist) * .9;
  keep *= 1. - smoothstep(.12, .7, foot);
  tex = mix(uMean, tex, keep);
  float l = dot(tex, LUM) / lMean;
  vec3 green = uMean * uTint;
  vec3 alb = mix(tex * uTint, green * mix(1., l, 1.15), .72);
  alb *= mix(1., broad, .5 * (1. - smoothstep(90., 260., dist) * .7));
  /* Shade sinks between the blades */
  alb *= mix(1., clamp(.45 + l * .55, .35, 1.25), close * .8);

  /* Mown stripes across the range, softened by the size of a pixel */
  float ph = -vP.z * .62, fp = fwidth(ph);
  float s = clamp(sin(ph) / (.5 + fp * 2.) + .5, 0., 1.);
  float stripe = mix(mix(.72, 1.2, s), .96, smoothstep(1.4, 3.2, fp));
  alb *= mix(stripe, .74, rough) * vL.w;
  alb = mix(alb, alb * vec3(1.1, .95, .85), rough);

  /* Raised blades catch the light: slope taken from the picture itself */
  float bend = (1. - smoothstep(6., 34., dist)) * (1. - smoothstep(.01, .06, foot));
  float hgt = l * .016;
  vec3 sx = dFdx(vP), sy = dFdy(vP), r1 = cross(sy, N), r2 = cross(N, sx);
  float det = dot(sx, r1);
  vec3 slope = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
  vec3 n = bend > 0. && abs(det) > 1e-12 ? normalize(N - slope / abs(det) * bend) : N;
  vec3 key = normalize(vec3(.3, .8, .45));
  float relief = clamp(1. + (dot(n, key) - dot(N, key)) * 1.3, .55, 1.6);

  vec3 c = alb * (vL.rgb * relief + targetLight(vP, n));
  /* A low view skims the tips of the grass, and stripes mown away from you shine a little more */
  float graze = 1. - clamp(dot(N, V), 0., 1.);
  c += uSheen * pow(graze, 5.) * (.025 + .035 * s) * (1. - rough);
  gl_FragColor = vec4(airFog(c, dist), 1.);
  ${OUT_GLSL}
}`;

export function createTurf(layout, shared, light, grass) {
  /* Finer rows near the tee, wider ones far out. The banks run on past the trees so no bare edge can be seen */
  const nx = 112, nz = 156, W = 128, D0 = layout.front, D1 = 314;
  const count = (nx + 1) * (nz + 1), P = new Float32Array(count * 3), N = new Float32Array(count * 3), L = new Float32Array(count * 4);
  const idx = new Uint32Array(nx * nz * 6), out = [0, 0, 0];
  for (let j = 0, k = 0; j <= nz; j++) {
    const v = j / nz, d = D0 + (D1 - D0) * (v * .7 + v * v * .3);
    for (let i = 0; i <= nx; i++, k++) {
      const x = (i / nx * 2 - 1) * W, z = -d, y = height(x, z), n = normal(x, z);
      P.set([x, y, z], k * 3); N.set(n, k * 3);
      /* It gets dark under the trees */
      const under = Math.max(smooth(66, 80, Math.abs(x)), smooth(243, 256, d));
      light.lightAt(x, y, z, n[0], n[1], n[2], out, false, 1 - under * .72);
      L.set(out, k * 4); L[k * 4 + 3] = .55 + .95 * patches(x, z);
    }
  }
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k += 6) {
    const a = j * (nx + 1) + i, b = a + nx + 1;
    idx.set([a, a + 1, b + 1, a, b + 1, b], k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('aLight', new THREE.BufferAttribute(L, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({
    name: 'turf', vertexShader: TURF_VERT, fragmentShader: TURF_FRAG,
    uniforms: {
      ...share(shared, ['uFog', 'uTgt', 'uTgtCol', 'uPulse', 'uSpill']), uGrass: { value: grass },
      uMean: { value: new THREE.Vector3(...GRASS_MEAN) }, uTint: { value: new THREE.Vector3(...GRASS_TINT) }, uSheen: { value: new THREE.Vector3(...layout.sky.edge) },
    },
  });
  const o = new THREE.Mesh(g, m);
  o.name = 'turf'; o.matrixAutoUpdate = false;
  return o;
}
function smooth(a, b, v) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }

/* ---------- ring targets: a raised turf lip, a coloured dish and three lit rings ---------- */
const DISH_VERT = `
attribute vec4 aCol;
attribute float aT;
attribute vec3 aLight;
varying vec3 vP;
varying vec3 vN;
varying vec4 vC;
varying vec3 vL;
varying float vT;
${THIN_GLSL}
void main(){
  vec3 p = keepThin(position, .75);
  vP = p; vN = normal; vC = aCol; vL = aLight; vT = aT;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const DISH_FRAG = `
uniform sampler2D uGrass;
uniform float uGlow;
varying vec3 vP;
varying vec3 vN;
varying vec4 vC;
varying vec3 vL;
varying float vT;
${FOG_GLSL}${TARGET_GLSL}
void main(){
  int i = int(vT + .5);
  vec4 t = uTgt[i];
  vec3 col = uTgtCol[i];
  float dist = distance(cameraPosition, vP), d = distance(vP.xz, t.xy);
  vec3 c;
  if (vC.w > .5) {
    /* The rings: hot in the middle of the tube, their own colour at the edge, and brighter as a pulse goes through */
    float face = abs(dot(normalize(vN), normalize(cameraPosition - vP)));
    c = col * uGlow * (.75 + .35 * face) + vec3(.35) * face * face;
    c *= 1. + pulseWave(i, d, t.z) * 1.4;
  } else {
    vec2 p = vP.xz;
    float l = dot(texture2D(uGrass, p / 1.9).rgb, vec3(.33)) / .214;
    l = mix(l, 1., smoothstep(25., 100., dist) * .8);
    vec3 halo = vec3(0.);
    for (int k = 0; k < 3; k++) {
      float e = abs(d - t.z * .97 * (1. - float(k) * .335));
      halo += col * .5 * exp(-e / (.18 + t.z * .03));
    }
    c = vC.rgb * l * (vL + halo + min(targetLight(vP, normalize(vN)), vec3(5.)));
  }
  gl_FragColor = vec4(airFog(c, dist), 1.);
  ${OUT_GLSL}
}`;

export function createTargets(layout, shared, light, grass) {
  const pos = [], nor = [], off = [], col = [], tgt = [], lit = [], idx = [], out = [0, 0, 0];
  const add = (x, y, z, nx, ny, nz, o, c, w, i) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); off.push(...o); col.push(...c, w); tgt.push(i);
    if (w) lit.push(0, 0, 0); else lit.push(...light.lightAt(x, y, z, nx, ny, nz, out));
    return pos.length / 3 - 1;
  };
  const none = [0, 0, 0], lip = [.035, .2, .03];
  layout.targets.forEach((t, i) => {
    const z0 = -t.d, y0 = height(t.x, z0) + .12, dish = t.color.map((c) => .03 + c * .11), S = 72;
    /* The lip follows the ground so a slope never leaves daylight under it */
    let base = pos.length / 3;
    for (let k = 0; k <= S; k++) {
      const a = k / S * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), R = t.r * 1.07;
      const x = t.x + c * R, z = z0 + s * R;
      add(x, Math.min(height(x, z) - .06, y0 - .1), z, c * .7, .714, s * .7, none, lip, 0, i);
      add(t.x + c * t.r, y0 + .25, z0 + s * t.r, c * .7, .714, s * .7, none, lip, 0, i);
      if (k) idx.push(base - 2, base - 1, base, base, base - 1, base + 1);
      base += 2;
    }
    /* The top of the lip and the dish, ring by ring so its light is smooth */
    const steps = [[1, .25, lip], [.975, .28, lip], [.97, .3, dish], [.66, .3, dish], [.33, .3, dish], [0, .3, dish]];
    let last = -1;
    for (const [k, y, c] of steps) {
      const at = pos.length / 3;
      for (let q = 0; q <= S; q++) { const a = q / S * Math.PI * 2; add(t.x + Math.cos(a) * t.r * k, y0 + y, z0 + Math.sin(a) * t.r * k, 0, 1, 0, none, c, 0, i); }
      if (last >= 0) for (let q = 0; q < S; q++) idx.push(last + q, at + q, last + q + 1, last + q + 1, at + q, at + q + 1);
      last = at;
    }
    /* Rings */
    const thick = .055 + t.r * .009;
    for (const k of [1, .66, .33]) {
      const R = t.r * k * .97, A = 96, B = 8, at = pos.length / 3;
      for (let u = 0; u <= A; u++) for (let v = 0; v <= B; v++) {
        const a = u / A * Math.PI * 2, b = v / B * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), nx = c * Math.cos(b), ny = Math.sin(b), nz = s * Math.cos(b);
        add(t.x + c * R + nx * thick, y0 + .33 + ny * thick, z0 + s * R + nz * thick, nx, ny, nz, [nx * thick, ny * thick, nz * thick], t.color, 1, i);
      }
      for (let u = 0; u < A; u++) for (let v = 0; v < B; v++) { const a = at + u * (B + 1) + v, b = a + B + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
  });
  const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  f('position', pos, 3); f('normal', nor, 3); f('aOff', off, 3); f('aCol', col, 4); f('aT', tgt, 1); f('aLight', lit, 3); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    name: 'targets', vertexShader: DISH_VERT, fragmentShader: DISH_FRAG,
    uniforms: { ...share(shared, ['uFog', 'uTgt', 'uTgtCol', 'uPulse', 'uSpill', 'uPx']), uGrass: { value: grass }, uGlow: { value: 5 } },
  });
  const o = new THREE.Mesh(g, m);
  o.name = 'targets'; o.matrixAutoUpdate = false;
  return o;
}

/* ---------- flags on the targets, moving in a light breeze ---------- */
const FLAG_VERT = `
uniform float uTime;
attribute vec3 iAt;
attribute vec3 iLight;
varying vec3 vN;
varying vec3 vL;
varying vec3 vP;
void main(){
  float u = position.x, wave = u * 5.6 - uTime * 4.6 + iAt.x;
  float gust = .75 + .25 * sin(uTime * .7 + iAt.z * .05);
  vec3 p = position;
  p.x *= .985;
  p.z += sin(wave) * .13 * u * gust + sin(wave * .53 + position.y * 2.) * .06 * u;
  p.y -= u * u * .045 * (1.3 - gust);
  float slope = cos(wave) * .73 * u * gust;
  vN = normalize(vec3(-slope, 0., 1.));
  vP = p + iAt; vL = iLight;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const FLAG_FRAG = `
varying vec3 vN;
varying vec3 vL;
varying vec3 vP;
${FOG_GLSL}
void main(){
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  float k = .72 + .28 * dot(n, normalize(vec3(.5, .4, .75)));
  /* Light comes through the cloth as well as off it */
  vec3 c = vec3(.85, .075, .04) * vL * (k + .25);
  gl_FragColor = vec4(airFog(c, distance(cameraPosition, vP)), 1.);
  ${OUT_GLSL}
}`;
export function createFlags(layout, shared, light) {
  const base = new THREE.PlaneGeometry(1.5, .95, 14, 4); base.translate(.75, 3.075, 0);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position);
  const at = [], lit = [], out = [0, 0, 0], sum = [0, 0, 0];
  for (const t of layout.targets) {
    const y = height(t.x, -t.d) + .12;
    at.push(t.x, y, -t.d); sum.fill(0);
    for (const nz of [1, -1]) { light.lightAt(t.x + .75, y + 3, -t.d, 0, .3, nz * .95, out, true); for (let c = 0; c < 3; c++) sum[c] += out[c] * .6; }
    lit.push(...sum);
  }
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
  g.setAttribute('iLight', new THREE.InstancedBufferAttribute(new Float32Array(lit), 3));
  g.instanceCount = layout.targets.length;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -4, -125), 90);
  const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'flags', vertexShader: FLAG_VERT, fragmentShader: FLAG_FRAG, side: THREE.DoubleSide, uniforms: share(shared, ['uTime', 'uFog']) }));
  o.name = 'flags'; o.matrixAutoUpdate = false;
  return o;
}
