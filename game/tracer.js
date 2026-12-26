/* The ball in flight and the glowing line it draws.
   The line is one ribbon of 600 points held in a ring buffer that is written twice, so the live stretch is always in one
   piece and can be drawn in one go. Width is set in pixels by the shader. Pushing and updating allocate nothing. */
import * as THREE from 'three';
import { surfaceY, EDGE_Z } from './ground.js';
import { OUT_GLSL, share } from './turf.js';

export const POINTS = 600;
/* STEP: 600 points this far apart outlast the longest drive on any screen, however many pictures a second it draws */
const STEP = .55, HOLD = 4, FADE = 4, STAY = 1.2, GO = 2.2, HURRY = .45, RADIUS = .02135;

const VERT = `
attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aT;
uniform float uNow, uPx, uHalf;
uniform vec2 uRes;
varying float vSide;
varying float vAge;
varying float vNear;
/* The direction on screen at right angles to a piece of the line: the plane through the eye and the piece has it as normal.
   Working in view space means a piece that runs past the camera still behaves. */
vec3 across(vec3 a, vec3 b, vec3 other){
  vec3 c = cross(a, b);
  float l = length(c);
  return l > 1e-6 * (1. + dot(b, b)) ? c / l : other;
}
void main(){
  vec3 p0 = (viewMatrix * vec4(aPrev, 1.)).xyz, p1 = (viewMatrix * vec4(position, 1.)).xyz, p2 = (viewMatrix * vec4(aNext, 1.)).xyz;
  vec3 n1 = across(p0, p1, vec3(0.)), n2 = across(p1, p2, vec3(0.));
  if (dot(n1, n1) < .5) n1 = n2;
  if (dot(n2, n2) < .5) n2 = n1;
  if (dot(n1, n1) < .5) n1 = n2 = vec3(1., 0., 0.);
  float turn = dot(n1, n2);
  vec3 n = turn > -.6 ? normalize(n1 + n2) : n2;
  float reach = 1. / max(dot(n, n2), .5);
  vSide = (gl_VertexID & 1) == 0 ? -1. : 1.;
  float deep = max(-p1.z, .05);
  p1 += n * vSide * reach * uHalf * uRes.y / 1080. * uPx * deep;
  vAge = uNow - aT;
  vNear = smoothstep(.8, 4., deep);
  gl_Position = projectionMatrix * vec4(p1, 1.);
}`;
const FRAG = `
uniform vec3 uColor;
uniform float uLeft;
varying float vSide;
varying float vAge;
varying float vNear;
void main(){
  float v = abs(vSide);
  float core = 1. - smoothstep(.16, .34, v);
  float glow = (1. - v) * (1. - v);
  float hot = exp(-max(vAge, 0.) * 2.6);
  float left = uLeft * vNear * (1. - smoothstep(${HOLD.toFixed(1)}, ${(HOLD + FADE).toFixed(1)}, vAge));
  vec3 c = mix(uColor * 1.5, vec3(2.4), core * (.3 + .55 * hot));
  gl_FragColor = vec4(c, 1.);
  ${OUT_GLSL}
  /* Laid over the picture rather than added to it, so the line still reads against a bright sky */
  float a = max(core * .95, glow * (.34 + .3 * hot)) * left;
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`;
const OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

/* One line. Two of these take turns, so a new shot can start while the last line is still going out */
function createRibbon(shared, N, tint, half) {
  const room = 2 * N + 4, data = new Float32Array(room * 8), idx = new Uint32Array((2 * N) * 6);
  for (let q = 0, k = 0; q < 2 * N; q++) { const a = q * 2; idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + 2; idx[k++] = a + 2; idx[k++] = a + 1; idx[k++] = a + 3; }
  /* Four numbers a corner, two corners a point: the point before, the point and the point after are one buffer read at three places */
  const buffer = new THREE.InterleavedBuffer(data, 4), g = new THREE.BufferGeometry();
  buffer.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPrev', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 8));
  g.setAttribute('aT', new THREE.InterleavedBufferAttribute(buffer, 1, 11));
  g.setAttribute('aNext', new THREE.InterleavedBufferAttribute(buffer, 3, 16));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  /* three.js sorts by this. Left to work it out, it would read past the end of the shared buffer and report a broken shape */
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10, -120), 200);
  const m = new THREE.ShaderMaterial({
    name: 'tracer', vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, ...OVER,
    uniforms: { ...share(shared, ['uPx', 'uRes']), uNow: { value: 0 }, uHalf: half, uLeft: { value: 1 }, uColor: { value: tint.clone() } },
  });
  const mesh = new THREE.Mesh(g, m), u = m.uniforms;
  mesh.name = 'tracer'; mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false; mesh.matrixAutoUpdate = false;

  let head = 0, count = 0, now = 0, since = -1, live = false, stay = STAY, go = GO, from = 1;
  function write(slot, x, y, z, t) {
    slot = (slot + N) % N;
    for (let p = slot + 1 - N; p < room; p += N) {
      if (p < 0) continue;
      const o = p * 8;
      data[o] = data[o + 4] = x; data[o + 1] = data[o + 5] = y; data[o + 2] = data[o + 6] = z; data[o + 3] = data[o + 7] = t;
    }
  }
  function range() {
    const tail = (head - count + 1 + N) % N;
    g.setDrawRange(tail * 6, Math.max(0, count - 1) * 6);
    buffer.needsUpdate = true; mesh.visible = count > 1;
  }
  return {
    mesh, points: data,
    get count() { return count; },
    get active() { return live; },
    start() { u.uColor.value.copy(tint); count = 0; now = 0; since = -1; live = true; u.uNow.value = 0; u.uLeft.value = 1; range(); },
    push(x, y, z) {
      if (!live || !(x - x === 0 && y - y === 0 && z - z === 0)) return;
      let grow = count < 2;
      if (!grow) {
        const o = ((head - 1 + N) % N + 1) * 8, a = data[o] - x, b = data[o + 1] - y, c = data[o + 2] - z, h = (head + 1) * 8;
        const ax = data[h] - x, ay = data[h + 1] - y, az = data[h + 2] - z;
        /* The newest point rides on the ball. It is set down once it is a step from the one before and the ball has moved on */
        grow = a * a + b * b + c * c > STEP * STEP && ax * ax + ay * ay + az * az > 1e-8;
      }
      if (grow) { head = (head + 1) % N; if (count < N - 3) count++; }
      write(head, x, y, z, now); write(head + 1, x, y, z, now);
      if (count === 1) write(head - 1, x, y, z, now);
      range();
    },
    /* wait, then fade over so many seconds, starting from however bright the line is now */
    end(wait = STAY, over = GO) { live = false; since = 0; stay = wait; go = over; from = u.uLeft.value; },
    clear() { live = false; count = 0; since = -1; range(); },
    update(dt) {
      if (!count) return;
      now += dt; u.uNow.value = now;
      if (since < 0) return;
      since += dt;
      const k = Math.min(1, Math.max(0, (since - stay) / go));
      u.uLeft.value = from * (1 - k * k * (3 - 2 * k));
      if (k >= 1) this.clear();
    },
  };
}

export function createTracer(shared, size = POINTS) {
  const tint = new THREE.Color(1, .45, .12), half = { value: 9 }, pair = [createRibbon(shared, size, tint, half), createRibbon(shared, size, tint, half)];
  let one = pair[0], other = pair[1];
  return {
    tint, half, meshes: [pair[0].mesh, pair[1].mesh],
    get mesh() { return one.mesh; },
    get points() { return one.points; },
    get count() { return one.count; },
    get active() { return one.active; },
    /* color: anything THREE.Color takes, or [r, g, b] in linear light. A line still on screen goes out quickly instead of vanishing */
    start(color) {
      if (Array.isArray(color)) tint.setRGB(color[0], color[1], color[2]);
      else if (color !== undefined && color !== null) tint.set(color);
      if (one.count > 1) { one.end(0, HURRY); one.mesh.renderOrder = 19; const last = one; one = other; other = last; }
      one.mesh.renderOrder = 20; one.start();
    },
    push(x, y, z) { one.push(x, y, z); },
    end() { if (one.active) one.end(); },
    clear() { one.clear(); other.clear(); },
    update(dt) { one.update(dt); other.update(dt); },
  };
}

/* ---------- the ball ---------- */
const BALL_VERT = `
varying vec3 vN;
void main(){ vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const BALL_FRAG = `
uniform vec3 uLit;
varying vec3 vN;
void main(){
  vec3 n = normalize(vN);
  float k = .5 + .5 * dot(n, normalize(vec3(-.3, .85, .45)));
  gl_FragColor = vec4(vec3(.86, .86, .83) * uLit * mix(.28, 1., k * k), 1.);
  ${OUT_GLSL}
}`;
const GLOW_VERT = `
uniform float uPx, uLeast;
uniform vec2 uRes;
varying vec2 vQ;
varying float vShow;
void main(){
  vec4 c = viewMatrix * vec4(modelMatrix[3].xyz, 1.);
  float px = uPx * max(-c.z, .05), r = ${RADIUS} / px, scale = uRes.y / 1080.;
  float size = max(uLeast * scale, r * 3.);
  vShow = 1. - smoothstep(2.5 * scale, 7. * scale, r);
  vQ = position.xy;
  /* A touch closer to the eye, so grass and rings do not cut into it */
  c.xyz *= 1. - min(.25 / max(length(c.xyz), 1.), .02);
  c.xy += position.xy * size * px;
  gl_Position = projectionMatrix * c;
}`;
const GLOW_FRAG = `
uniform vec3 uColor;
varying vec2 vQ;
varying float vShow;
void main(){
  float d = length(vQ);
  float core = 1. - smoothstep(.2, .36, d);
  float halo = clamp(1. - d, 0., 1.);
  float a = max(core, halo * halo * .5) * vShow;
  if (a < .004) discard;
  gl_FragColor = vec4(mix(uColor * 1.5, vec3(3.), core), 1.);
  ${OUT_GLSL}
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`;
const SHADE_FRAG = `
uniform float uDark;
varying vec2 vQ;
void main(){
  float d = clamp(1. - length(vQ), 0., 1.);
  gl_FragColor = vec4(0., 0., 0., d * d * uDark);
}`;
const SHADE_VERT = `
varying vec2 vQ;
void main(){ vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

/* A group: move it with place(x, y, z) or through ball.position. Real size up close, never under about 5 px across far away */
export function createBall(shared, color) {
  const ball = new THREE.Group(), u = { ...share(shared, ['uPx', 'uRes']), uLeast: { value: 7 }, uColor: { value: color } };
  const body = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 28, 18), new THREE.ShaderMaterial({ name: 'ball', vertexShader: BALL_VERT, fragmentShader: BALL_FRAG, uniforms: { uLit: { value: new THREE.Vector3(1.15, 1.08, .98) } } }));
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ name: 'ball glow', vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: u, ...OVER }));
  const flat = new THREE.PlaneGeometry(2, 2); flat.rotateX(-Math.PI / 2);
  const shade = new THREE.Mesh(flat, new THREE.ShaderMaterial({ name: 'ball shade', vertexShader: SHADE_VERT, fragmentShader: SHADE_FRAG, uniforms: { uDark: { value: 0 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  glow.frustumCulled = false; glow.renderOrder = 21; shade.renderOrder = 4;
  body.name = 'ball body'; glow.name = 'ball glow'; shade.name = 'ball shade';
  ball.name = 'ball'; ball.visible = false; ball.add(body, glow, shade);
  ball.radius = RADIUS;
  ball.place = (x, y, z) => { ball.position.set(x, y, z); ball.visible = true; return ball; };
  ball.hide = () => { ball.visible = false; };
  ball.update = () => {
    if (!ball.visible) return;
    const p = ball.position, up = p.y - surfaceY(p.x, p.z);
    shade.visible = p.z < EDGE_Z && up < 4;
    if (!shade.visible) return;
    const s = RADIUS * 1.7 + Math.max(0, up) * .12;
    shade.position.set(0, .006 - up, 0); shade.scale.set(s, 1, s);
    shade.material.uniforms.uDark.value = .62 / (1 + Math.max(0, up) * 2.4);
  };
  return ball;
}
