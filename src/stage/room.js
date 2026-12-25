// Ithil's cabin: one room, drawn live (three.js), in two ways: realistic, or painted like an anime show.
// Its shapes, colours and light come from tools/cabin/bake.py (the approved mockups' own room, lit once by following real
// light paths). Here the light of the fire, the lamps and the sky is only added up, so the graphics card has little to do.
// She's in it with the body she has today (src/stage/stage.js loads 3D models; her built-in avatars come from
// src/renderer/avatars.js) until her own new one is built.
import * as THREE from 'three';

// Scene coordinates of the mockups (x right, y into the room, z up) to three.js (y up).
const P = (x, y, z) => new THREE.Vector3(x, z, -y);
const rad = THREE.MathUtils.degToRad;

// Where she is for each thing she does: [x, y] on the floor, the way she faces (degrees), how she sits, how she gets there.
const HUB = [0.35, 1.75];
export const SPOTS = {
  cook: { at: [-2.42, 1.86], yaw: 100, pose: 'cook', via: [[-1.75, 1.55]], cam: [[-1.75, -0.35, 1.62], [-2.78, 1.95, 1.18], 50] },
  window: { at: [0.30, 4.34], yaw: -20, pose: 'stand', via: [[0.95, 2.5], [0.98, 3.7]], cam: [[1.58, 3.42, 1.50], [0.27, 4.62, 1.42], 54] },
  desk: { at: [2.49, 1.42], yaw: -90, pose: 'desk', seat: 0.48, via: [[1.75, 1.5]], cam: [[2.55, -0.62, 1.50], [2.86, 1.55, 1.00], 50] },
  read: { at: [-0.35, 3.10], yaw: 122, pose: 'lounge', seat: 0.46, via: [[-0.75, 2.05]], cam: [[-1.95, 1.05, 1.45], [-0.30, 3.25, 0.80], 48] },
  fire: { at: [-1.95, 2.74], yaw: -128, pose: 'cushion', seat: 0.15, via: [[-1.45, 1.95]], cam: [[-0.30, 0.75, 1.10], [-1.95, 3.15, 0.72], 46] },
  sleep: { at: [2.91, 4.62], yaw: 180, pose: 'lie', seat: 0.62, via: [[1.75, 2.75], [2.15, 3.3]], cam: [[1.86, 3.12, 1.95], [2.92, 4.30, 0.70], 48] },
  talk: { at: [-0.30, 0.55], yaw: 183, pose: 'stand', via: [], cam: [[-0.25, -0.92, 1.50], [-0.20, 1.2, 1.37], 47] },
  greet: { at: [0.92, 1.35], yaw: 172, pose: 'stand', via: [], cam: [[0.55, -0.85, 1.5], [0.85, 1.4, 1.2], 47] },
};
const WIDE = [[0.10, -3.25, 1.68], [0.10, 3, 1.17], 65];
const KINDS = ['morning', 'day', 'evening', 'night'];
const EXPOSURE = [1.45, 1.35, 1.7, 1.75], OUTSIDE = [0.95, 1.05, 0.62, 0.75];
const LOOKS = { ember: '#ff9a4a', moon: '#a78bfa' };

// What a part is made of: wood (two colours of grain), painted colours kept at its corners, or a picture.
const wood = (a, b, s, gloss, relief) => ({ a, b, s, gloss, relief: relief || 0.25 });
const MATS = {
  log0: wood('#8a5630', '#c08a55', 0.9, 0.06, 0.5), log1: wood('#7c4a28', '#b17c4a', 0.9, 0.06, 0.5), log2: wood('#935f38', '#c9955f', 0.9, 0.06, 0.5),
  floor0: wood('#6e4327', '#9c6b42', 0.7, 0.75), floor1: wood('#624023', '#8f6038', 0.7, 0.75), floor2: wood('#7a4d2d', '#a8764a', 0.7, 0.75),
  dark: wood('#3a2114', '#5f3a22', 1, 0.25), oak: wood('#9a6b3e', '#c99a63', 1, 0.3), ceil: wood('#5e3b22', '#845833', 0.8, 0.02),
  stone: { gloss: 0.05, relief: 0.9, s: 2.2 }, cloth: { relief: 0.18, s: 5 }, paint: { gloss: 0.15 }, gloss: { gloss: 1.1, sharp: 90 }, leaf: { gloss: 0.3 },
  iron: { flat: [0.022, 0.022, 0.026], gloss: 0.7, sharp: 40 }, brass: { flat: [0.45, 0.28, 0.11], gloss: 2.2, sharp: 60 }, steel: { flat: [0.35, 0.35, 0.37], gloss: 2.2, sharp: 60 }, soot: { flat: [0.012, 0.010, 0.009] },
  rug: { map: 'rug', relief: 0.18, s: 5 }, quilt: { map: 'quilt', relief: 0.18, s: 5 }, art0: { map: 'art0' }, art1: { map: 'art1' }, art2: { map: 'art2' },
};

// Shared by everything in the room: the film look, or the painted one (both from the mockups' shots.py).
const TONE = `
uniform float uAnime, uExp; uniform vec3 uShade, uLight;
vec3 toS(vec3 x) { return mix(12.92 * x, 1.055 * pow(max(x, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, x)); }
vec3 film(vec3 c, float e, float sat, float con) {
  vec3 x = c * e; float l = dot(x, vec3(.2126, .7152, .0722)); x = max(l + (x - l) * sat, 0.);
  x = clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); return clamp((toS(x) - .5) * con + .5, 0., 1.);
}
vec3 finish(vec3 c) {
  if (uAnime < .5) return film(c, uExp, .94, 1.03);
  vec3 p = film(c, uExp * 1.18, 1.02, .98); float g = dot(p, vec3(.333)); p = pow(clamp(g + (p - g) * 1.24, 0., 1.), vec3(.80));
  float w = clamp(dot(p, vec3(.3, .59, .11)) * 1.3, 0., 1.); p *= mix(uShade, uLight, w);
  vec3 lift = vec3(.03, .018, .055); return p * (1. - lift) + lift;
}`;
const VERT = `
attribute vec4 nor, l0, l1, l2, l3, l4, l5, l6; attribute vec4 col;
uniform vec3 uW[7]; uniform float uUv; uniform vec3 uSpan, uFrom, uMove;
varying vec3 vL, vFire, vLamp, vSky, vN, vP, vC; varying vec2 vU;
void main() {
  vec3 p = position * uSpan + uFrom + uMove; vec3 a = l0.rgb * l0.rgb * uW[0], b = l1.rgb * l1.rgb * uW[1], c = l2.rgb * l2.rgb * uW[2];
  vec3 s = l3.rgb * l3.rgb * uW[3] + l4.rgb * l4.rgb * uW[4] + l5.rgb * l5.rgb * uW[5] + l6.rgb * l6.rgb * uW[6];
  vL = a + b + c + s; vFire = a; vLamp = b; vSky = s; vN = nor.xyz; vP = p; vC = col.rgb * col.rgb; vU = uv * uUv; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const FRAG = `
uniform sampler2D tGrain, tMap; uniform vec3 uA, uB; uniform float uKind, uS, uGloss, uSharp, uRelief, uCap;
varying vec3 vL, vFire, vLamp, vSky, vN, vP, vC; varying vec2 vU;
${TONE}
float shine(vec3 at, vec3 n, vec3 v) { vec3 h = normalize(normalize(at - vP) + v); return pow(max(dot(n, h), 0.), uSharp) * (uSharp + 8.) * .04; }
void main() {
  vec3 alb = vC, g = texture2D(tGrain, vU * uS).rgb; float r;
  if (uKind < .5) { r = g.r; float m = uAnime > .5 ? mix(r, floor(r * 4. + .5) / 4., .55) * .8 + .1 : r; alb = mix(uA, uB, m) * (1. + (g.b - .5) * .36); }
  else { r = g.g; if (uKind < 1.5) alb = vC; else if (uKind < 2.5) alb = uA; else { alb = texture2D(tMap, vec2(vU.x, 1. - vU.y)).rgb; } }
  float e = (r - .5) * uRelief; if (uAnime > .5) e *= .45;
  vec3 L = (vL - max(vLamp - uCap, 0.)) * (1. + e);   // the lamp's shade glows, it isn't a light itself
  if (uAnime > .5) { float y = dot(L, vec3(.3, .59, .11)) + 1e-4; float q = log2(y) * 1.5, f = floor(q), t = smoothstep(.25, .75, q - f); L *= mix(1., exp2((f + t) / 1.5) / y, .65); }
  vec3 c = alb * L;
  if (uGloss > 0.) {
    vec3 n = normalize(vN + vec3(dFdx(r), 0., dFdy(r)) * .25), v = normalize(cameraPosition - vP); float fr = .35 + .65 * pow(1. - max(dot(n, v), 0.), 3.);
    vec3 s = vFire * shine(vec3(-2.05, .45, -4.35), n, v) + vLamp * shine(vec3(.66, 1.5, -3.62), n, v) + vSky * shine(vec3(.28, 1.7, -5.), n, v);
    c += s * uGloss * fr * (uAnime > .5 ? .45 : 1.) * (uKind > 1.5 && uKind < 2.5 ? uA * 2. : vec3(.6));
  }
  gl_FragColor = vec4(finish(c), 1.);
}`;
const PLAIN = 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const VIEW = `uniform sampler2D tA, tB; uniform float uMix, uKa, uKb; varying vec2 vU; ${TONE}
void main() { vec3 a = pow(texture2D(tA, vU).rgb, vec3(2.2)) * 1.6 * uKa, b = pow(texture2D(tB, vU).rgb, vec3(2.2)) * 1.6 * uKb; gl_FragColor = vec4(finish(mix(a, b, uMix)), 1.); }`;
const SHOW = `uniform sampler2D tA; uniform float uK; varying vec2 vU; ${TONE}
void main() { gl_FragColor = vec4(finish(texture2D(tA, vU).rgb * uK), 1.); }`;
// The mockups' own fire (cabin.py, flames), moving.
const FIRE = `uniform sampler2D tGrain; uniform float uT, uK; varying vec2 vU; ${TONE}
float n(vec2 p) { return (texture2D(tGrain, p).g - .5) * 5.; }
float tongue(vec2 p, float cx, float ht, float wd, float a, float b) {
  float t = clamp(p.y / ht, 0., 1.), x = cx + (.06 * a + .03 * sin(p.y * 11. + cx * 20. - uT * 5.)) * t, w = wd * pow(1. - t, .75) * (1. + .3 * sin(t * 6. + cx * 9. - uT * 3.));
  return clamp(1.25 - abs(p.x - x) / max(w, 1e-4), 0., 1.) * (1. - t * t * t) * (.92 + .16 * b);
}
void main() {
  vec2 p = vU; float a = n(vec2(p.x * .35, p.y * .16 - uT * .16)), b = n(vec2(p.x * .8 + .3, p.y * .3 - uT * .25)), v = 0., h = 1. + .05 * sin(uT * 2.3) + .04 * sin(uT * 5.1);
  v = max(v, tongue(p, .50, .98 * h, .115, a, b)); v = max(v, tongue(p, .32, .70 / h, .095, a, b)); v = max(v, tongue(p, .68, .76 * h, .10, a, b)); v = max(v, tongue(p, .18, .42, .075, a, b));
  v = max(v, tongue(p, .82, .46, .08, a, b)); v = max(v, tongue(p, .41, .84 / h, .08, a, b)); v = max(v, tongue(p, .60, .88 / h, .08, a, b));
  if (uAnime > .5) v = smoothstep(.80, .86, v) * .28 + smoothstep(.48, .54, v) * .30 + smoothstep(.18, .24, v) * .42;
  vec3 c = vec3(.9 + v, pow(v, 1.5) * 1.05, pow(v, 4.5) * .55); float al = clamp(v * 2.2, 0., 1.) * clamp(p.y * 25., 0., 1.);
  gl_FragColor = vec4(finish(c * 4. * uK), al);
}`;
const GLOW = `uniform vec3 uC; varying vec2 vU; void main() { float d = length(vU - .5) * 2.; gl_FragColor = vec4(uC * pow(max(1. - d, 0.), 2.4), 1.); }`;

// Her own body lies on the bed itself; every other place is the floor she stands on.
const HER_BASE = { lie: [0, 0.56, 0.47] };

// Poses for a VRM body's bones in the room (radians); the arms hang from a T-pose.
const DOWN = { leftUpperArm: [0, 0, -1.25], rightUpperArm: [0, 0, 1.25], leftLowerArm: [0, -0.2, 0], rightLowerArm: [0, 0.2, 0] };
const FWD = (up, bend) => ({ leftUpperArm: [0, -up, -1.05], rightUpperArm: [0, up, 1.05], leftLowerArm: [0, -bend, 0], rightLowerArm: [0, bend, 0] });
const LEGS = (hip, knee) => ({ leftUpperLeg: [-hip, 0, 0.06], rightUpperLeg: [-hip, 0, -0.06], leftLowerLeg: [knee, 0, 0], rightLowerLeg: [knee, 0, 0] });
export const ROOM_POSES = {
  stand: DOWN,
  cook: { ...DOWN, rightUpperArm: [0, 0.9, 0.9], rightLowerArm: [0, 0.6, 0], head: [0.25, 0, 0] },
  desk: { leftUpperArm: [0, -1.1, -0.85], rightUpperArm: [0, 1.1, 0.85], leftLowerArm: [0, -0.35, 0.5], rightLowerArm: [0, 0.35, -0.5], ...LEGS(1.5, 1.5), head: [0.08, 0, 0] },
  lounge: { ...FWD(0.6, 1.5), ...LEGS(1.35, 0.45), spine: [-0.12, 0, 0], head: [0.32, 0, 0] },
  cushion: { ...FWD(0.8, 1.2), ...LEGS(1.95, 2.0), spine: [0.12, 0, 0] },
  lie: { ...DOWN, leftUpperArm: [0, 0, -1.4], rightUpperArm: [0, 0, 1.4] },
};
const V3 = new THREE.Vector3();
const BONES = ['spine', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'];
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Is there a graphics card to draw with? 'none', 'software' (the processor would do it all: too heavy) or 'yes'.
export function can3d() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'none';
    const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    return /swiftshader|llvmpipe|software|softpipe/i.test(name) ? 'software' : 'yes';
  } catch (_) { return 'none'; }
}

export class Room {
  // o: { room (room.bin, unpacked), loop (NxPace.loop), reduce(), fps(), loadModel(url), update3d(vrm, dt), onLost() }
  constructor(el, o) {
    this.el = el; this.o = o; this.t = 0; this.dead = false; this.pictures = 0;
    this.want = { style: 'real', look: 'ember', sky: { from: 'day', to: 'day', mix: 0 }, spot: 'read', asleep: false, follow: false, close: false, needs: null };
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.cv = this.r.domElement; this.cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; this.cv.setAttribute('aria-hidden', 'true');
    this.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!this.dead) { this.dispose(); o.onLost && o.onLost(); } });
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#0a0705');
    this.cam = new THREE.PerspectiveCamera(40, 1.7, 0.05, 40); this.shot = null;
    this.u = { uAnime: { value: 0 }, uExp: { value: 1.5 }, uShade: { value: new THREE.Vector3(1, 1, 1) }, uLight: { value: new THREE.Vector3(1, 1, 1) }, uW: { value: Array.from({ length: 7 }, () => new THREE.Vector3()) }, tGrain: { value: null }, uT: { value: 0 } };
    this.pics = {}; this.parts = {};
    this.build(o.room);
    el.appendChild(this.cv);
    this.ro = new ResizeObserver(() => { this.size(); this.wake(); }); this.ro.observe(el); this.size();
    this.near = 0; this.onMove = () => { this.near = performance.now(); this.wake(); }; el.addEventListener('pointermove', this.onMove);
    this.last = 0; this.busyUntil = 0;
    this.loop = o.loop((now) => this.frame(now), () => this.gap());
  }
  tex(name, linear, repeat) {
    if (this.pics[name]) return this.pics[name];
    const url = URL.createObjectURL(new Blob([this.pix[name]], { type: 'image/webp' })), t = this.pics[name] = new THREE.TextureLoader().load(url, () => { URL.revokeObjectURL(url); this.wake(); });
    t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  build(buf) {
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
    this.head = head; this.pix = {}; for (const [k, r] of Object.entries(head.pics)) this.pix[k] = new Uint8Array(buf, at + r[0], r[1]);
    const arr = (T, r) => new T(buf, at + r[0], r[1]), span = new THREE.Vector3(...head.hi.map((h, i) => h - head.lo[i])), from = new THREE.Vector3(...head.lo);
    this.u.tGrain.value = this.tex('grain', true, true);
    for (const p of head.parts) {
      const g = new THREE.BufferGeometry(), A = (k, T, size) => g.setAttribute(k[0], new THREE.BufferAttribute(arr(T, k[1]), size, true));
      A(['position', p.pos], Uint16Array, 3); A(['nor', p.nor], Int8Array, 4); A(['uv', p.uv], Uint16Array, 2); if (p.col) A(['col', p.col], Uint8Array, 4);
      p.lit.forEach((l, i) => A(['l' + i, l], Uint8Array, 4));
      g.setIndex(new THREE.BufferAttribute(arr(p.count > 65535 ? Uint32Array : Uint16Array, p.idx), 1));
      const base = p.name.replace(/^chair:/, '').replace(/^pillow$/, 'cloth').replace(/^quilt1$/, 'quilt'), m = MATS[base] || {}, c = (h) => { const k = new THREE.Color(h); return new THREE.Vector3(k.r, k.g, k.b); };
      const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...this.u, tMap: { value: m.map ? this.tex(m.map) : null },
        uA: { value: m.a ? c(m.a) : new THREE.Vector3(...(m.flat || [1, 1, 1])) }, uB: { value: c(m.b || '#fff') }, uKind: { value: m.a ? 0 : m.flat ? 2 : m.map ? 3 : 1 },
        uS: { value: m.s || 1 }, uGloss: { value: m.gloss || 0 }, uSharp: { value: m.sharp || 22 }, uRelief: { value: m.relief || 0 }, uCap: { value: base === 'cloth' ? 0.32 : 99 }, uUv: { value: p.uvs }, uSpan: { value: span }, uFrom: { value: from }, uMove: { value: new THREE.Vector3() } } });
      const o = new THREE.Mesh(g, mat); o.frustumCulled = false; this.scene.add(o); (this.parts[p.name] = this.parts[p.name] || []).push(o);
    }
    const e = head.emit, quad = (c, s, mat, face) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0] * 2, s[1] * 2), mat); m.position.copy(P(...c)); if (face) m.rotation.y = face; this.scene.add(m); return m; };
    const show = (frag, u, extra) => new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: frag, uniforms: { ...this.u, ...u }, ...extra });
    this.view = quad(e.view[0], e.view[1], show(VIEW, { tA: { value: null }, tB: { value: null }, uMix: { value: 0 }, uKa: { value: 1 }, uKb: { value: 1 } }));
    // Behind the walls it's dark: the lake is only seen through the window.
    const wall = new THREE.Shape([[-4.5, -0.5], [4.5, -0.5], [4.5, 4], [-4.5, 4]].map((p) => new THREE.Vector2(...p))); wall.holes.push(new THREE.Path([[-0.90, 0.80], [-0.90, 2.34], [1.46, 2.34], [1.46, 0.80]].map((p) => new THREE.Vector2(...p))));
    const back = new THREE.Mesh(new THREE.ShapeGeometry(wall), new THREE.MeshBasicMaterial({ color: '#070403' })); back.position.z = -5.24; this.scene.add(back);
    this.screen = quad(e.screen[0], e.screen[1], show(SHOW, { tA: { value: this.tex('screen') }, uK: { value: 1.2 } }), -Math.PI / 2);
    this.fire = quad(e.fire[0], e.fire[1], show(FIRE, { uK: { value: 1 } }, { transparent: true, depthWrite: false }));
    // The little lights: bulbs, candles, the moon lamp; and a soft glow round everything bright.
    const small = [...e.string.map((c) => [c, 0.016]), ...e.cand.map((c) => [c, 0.011])];
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe2b0', toneMapped: false }), small.length);
    small.forEach(([c, r], i) => this.bulbs.setMatrixAt(i, new THREE.Matrix4().compose(P(...c), new THREE.Quaternion(), new THREE.Vector3(r, r * 1.25, r)))); this.scene.add(this.bulbs);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(e.moon[1], 20, 14), new THREE.MeshBasicMaterial({ color: '#fff3d6', toneMapped: false })); this.moon.position.copy(P(...e.moon[0])); this.scene.add(this.moon);
    this.glows = [];
    const glow = (c, r, col, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: GLOW, uniforms: { uC: { value: new THREE.Color(col).convertLinearToSRGB() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.copy(P(...c)); m.userData = { base: m.material.uniforms.uC.value.clone(), k }; this.scene.add(m); this.glows.push(m); };
    glow([e.fire[0][0], 4.2, 0.45], 1.15, '#b04a14', 'fire'); for (const c of e.string) glow([c[0], c[1] - 0.03, c[2]], 0.13, '#8a5a22', 'small'); for (const c of e.cand) glow([c[0], c[1] - 0.03, c[2]], 0.12, '#7a4a1c', 'small');
    glow([e.moon[0][0], e.moon[0][1] - 0.09, e.moon[0][2]], 0.26, '#6a5230', 'small');
    // Her light: soft on the floor round her, in the colour of her look; and the body she has today.
    this.her = new THREE.Group(); this.her.position.copy(P(-0.35, 3.1, 0)); this.scene.add(this.her);
    this.disc = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: GLOW, uniforms: { uC: { value: new THREE.Color('#553311') } }, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending })); this.disc.rotation.x = -Math.PI / 2; this.disc.position.y = 0.03; this.her.add(this.disc);
    this.lamps = { hemi: new THREE.HemisphereLight('#ffe6cc', '#4a2f20', 0.8), fire: new THREE.PointLight('#ff8a3c', 3, 6, 1.6), lamp: new THREE.PointLight('#ffc680', 2, 6, 1.6), sky: new THREE.DirectionalLight('#cfe0ff', 0.6), front: new THREE.DirectionalLight('#ffe8d2', 0.7) };
    this.lamps.fire.position.copy(P(-1.9, 3.9, 0.7)); this.lamps.lamp.position.copy(P(0.66, 3.4, 1.55)); this.lamps.sky.position.copy(P(0.4, 8, 4)); this.lamps.front.position.copy(P(0.3, -4, 2.6)); for (const l of Object.values(this.lamps)) this.scene.add(l);
  }
  size() {
    const w = this.el.clientWidth || 2, h = this.el.clientHeight || 2;
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.aim(1);
  }
  // ---------- what she and the room should look like ----------
  set(w) {
    const was = this.want; this.want = { ...was, ...w };
    const n = this.want, moved = was.spot !== n.spot || !this.placed;
    if (moved) this.go(n.spot, !this.placed || this.o.reduce());
    if (moved || was.follow !== n.follow || was.close !== n.close) this.aim(this.placed && !this.o.reduce() ? 0 : 1);
    this.placed = true;
    this.light(); this.wake();
  }
  setBody(b) {
    const key = b ? [b.kind, b.id || '', b.url || ''].join('|') : '';
    if (key === this.bodyKey) return;
    this.bodyKey = key; this.clearBody();
    if (!b) return;
    if (b.kind === 'mesh') { this.meshBody(b); this.bodyKind = 'mesh'; } else if (b.kind === 'picture') { this.pictureBody(b); this.bodyKind = 'picture'; }
    else if (b.kind === 'model') this.o.loadModel(b.url).then((m) => { if (this.dead || this.bodyKey !== key) { m.dispose(); return; } this.model = m; this.bodyKind = m.vrm ? 'vrm' : 'plain'; this.body = m.scene; this.bodyTop = m.height; if (m.ithil) this.meet(m.ithil); this.her.add(m.scene); this.wake(1500); }).catch((e) => { console.warn('body', e && e.message); if (this.bodyKey === key && b.instead) { this.bodyKey = ''; this.setBody(b.instead); } });
    this.wake();
  }
  clearBody() { this.lamps.front.castShadow = false; if (this.under) { this.her.remove(this.under); this.under.geometry.dispose(); this.under.material.dispose(); this.under = null; } if (this.model && this.model.ithil) this.model.ithil.dispose(); if (this.body) { this.her.remove(this.body); if (this.model) this.model.dispose(); else this.body.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } this.body = this.model = null; this.bodyKind = ''; }
  // Her own body: the room's light on her (with one shadow), her poses and what she holds, and a soft shadow under her.
  meet(i) {
    i.wear(this.u, TONE); for (const g of Object.values(i.props)) this.body.add(g);
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; const f = this.lamps.front; f.castShadow = true; f.shadow.mapSize.set(1024, 1024); Object.assign(f.shadow.camera, { left: -1.15, right: 1.15, top: 1.15, bottom: -1.15, near: 1, far: 9 }); f.shadow.bias = -0.0006; f.shadow.normalBias = 0.006; f.shadow.radius = 3; f.shadow.intensity = 0.82; this.scene.add(f.target);
    if (!this.under) { this.under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: PLAIN, fragmentShader: 'varying vec2 vU; void main() { float d = length(vU - .5) * 2.; gl_FragColor = vec4(0., 0., 0., .62 * pow(max(1. - d, 0.), 1.5)); }', transparent: true, depthWrite: false })); this.under.rotation.x = -Math.PI / 2; this.under.position.y = 0.032; this.her.add(this.under); }
  }
  meshBody(b) {   // one of her built-in avatars: a floating one, about 16 inches wide
    const m = b.build ? b.build(0) : b.mesh, g = new THREE.Group(), by = {};
    for (const q of m.f) { const k = q[3]; const A = m.v[q[0]], B = m.v[q[1]], C = m.v[q[2]], c = [q[4], q[5], q[6]]; const n = new THREE.Vector3(...B).sub(new THREE.Vector3(...A)).cross(new THREE.Vector3(...C).sub(new THREE.Vector3(...A))), mid = new THREE.Vector3((A[0] + B[0] + C[0]) / 3 - c[0], (A[1] + B[1] + C[1]) / 3 - c[1], (A[2] + B[2] + C[2]) / 3 - c[2]); (by[k] = by[k] || []).push(...(n.dot(mid) < 0 ? [...A, ...C, ...B] : [...A, ...B, ...C])); }
    for (const k of Object.keys(by)) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(by[k], 3)); geo.computeVertexNormals();
      const mat = new THREE.MeshLambertMaterial(k === '3' ? { transparent: true, opacity: 0.3, depthWrite: false } : {}); mat.userData.part = Number(k); g.add(new THREE.Mesh(geo, mat));
    }
    g.scale.setScalar(0.21); this.body = g; this.bodyTop = 0.35; this.her.add(g); this.tint();
  }
  pictureBody(b) {   // a drawn or Live2D body: her picture, standing in the room
    const g = new THREE.Group(), t = new THREE.TextureLoader().load(b.url, (x) => { const a = x.image.width / x.image.height; m.scale.set(1.5 * a, 1.5, 1); this.wake(); }); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false })); m.position.y = 0.75; m.scale.set(1, 1.5, 1); g.add(m); this.body = g; this.bodyTop = 1.5; this.her.add(g);
  }
  tint() {
    const c = new THREE.Color(LOOKS[this.want.look] || LOOKS.ember), k = this.want.asleep ? 0.35 : 1;
    this.disc.material.uniforms.uC.value.copy(c).convertLinearToSRGB().multiplyScalar(0.2 * k);
    if (this.bodyKind !== 'mesh' && !(this.body && !this.model)) return;
    this.body.traverse((o) => { const m = o.material; if (!m || m.userData.part == null) return; const p = m.userData.part; m.color.copy(p === 2 ? new THREE.Color('#c4bed6') : c); m.emissive.copy(c).multiplyScalar([0.12, 0.95, 0.04, 0.4][p] * k); });
  }
  // The fire, the lamps and the sky, each as strong as this hour has them.
  light() {
    const w = this.want, a = KINDS.indexOf(w.sky.from), b = KINDS.indexOf(w.sky.to), m = w.sky.mix, sky = [0, 0, 0, 0]; sky[a] += 1 - m; sky[b] += m;
    const day = sky[1], sl = w.asleep, W = [1, sl ? 0 : 1 - 0.55 * day, sl ? 0.85 : 1 - 0.6 * day, ...sky.map((x) => x * (sl ? 0.72 : 1))]; this.W = W;
    const anime = w.style === 'anime', mix4 = (t) => t.reduce((s, x, i) => s + x * sky[i], 0), mixV = (t) => [0, 1, 2].map((k) => mix4(t.map((x) => x[k])));
    this.u.uAnime.value = anime ? 1 : 0; this.u.uExp.value = mix4(EXPOSURE);
    this.u.uShade.value.set(...mixV([[0.90, 0.88, 1.04], [0.88, 0.93, 1.08], [0.92, 0.80, 1.08], [0.80, 0.82, 1.16]])); this.u.uLight.value.set(...mixV([[1.05, 1.01, 0.93], [1.03, 1.02, 0.98], [1.06, 0.97, 0.88], [1.02, 0.97, 0.95]]));
    const v = this.view.material.uniforms, pic = (i) => this.tex('view-' + KINDS[i] + (anime ? '-paint' : ''), true); v.tA.value = pic(a); v.tB.value = pic(b); v.uMix.value = m; v.uKa.value = OUTSIDE[a]; v.uKb.value = OUTSIDE[b];
    this.screen.material.uniforms.uK.value = sl ? 0.03 : w.spot === 'desk' ? 2.1 : 1.2;
    for (const g of this.glows) g.material.uniforms.uC.value.copy(g.userData.base).multiplyScalar((g.userData.k === 'fire' ? 0.75 : W[2]) * (anime ? 1.25 : 0.9));
    const L = this.lamps; L.hemi.intensity = (0.55 + 0.9 * day + 0.5 * sky[0]) * (sl ? 0.5 : 1); L.lamp.intensity = 2.6 * W[1]; L.sky.intensity = (0.3 + 1.2 * day + 0.8 * sky[0]) * (sl ? 0.4 : 1); L.front.intensity = (0.6 + 0.5 * day) * (sl ? 0.35 : 1); L.sky.color.set(sky[3] > 0.5 ? '#8fa8ff' : sky[2] > 0.5 ? '#ffb48a' : '#dfeaff');
    const bed = sl && !this.path; for (const [n, on] of [['quilt', !bed], ['quilt1', bed]]) for (const o of this.parts[n] || []) o.visible = on;
    for (const n of ['chair:cloth', 'chair:dark']) for (const o of this.parts[n] || []) o.material.uniforms.uMove.value.set(w.spot === 'desk' && !this.path ? -0.16 : 0, 0, 0);
    this.tint();
  }
  // ---------- moving ----------
  go(name, now) {
    const to = SPOTS[name] || SPOTS.read, was = this.at;
    this.at = name; this.path = null;
    if (now || !was) { this.stand(to, 1); return; }
    const from = SPOTS[was] || SPOTS.read, here = [this.her.position.x, -this.her.position.z], dist = Math.hypot(here[0] - to.at[0], here[1] - to.at[1]);
    if (dist < 0.05) { this.stand(to, 1); return; }
    const pts = [here, ...from.via.slice().reverse(), HUB, ...to.via, to.at]; let len = 0; const L = [0]; for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L.push(len); }
    this.path = { pts, L, len, t: 0, dur: len / 1.15, to }; this.pose = 'walk';
  }
  stand(s, k) { this.her.position.copy(P(s.at[0], s.at[1], 0)); this.her.rotation.y = rad(s.yaw + 180); this.pose = s.pose; this.seat = s.seat || 0; this.settle = k ? 1 : 0; this.jumped = !!k; if (this.view) this.light(); }
  walk(dt) {
    const p = this.path; if (!p) return;
    p.t += dt; const d = Math.min(p.len, p.len * Math.min(1, p.t / p.dur)); let i = 1; while (i < p.L.length - 1 && p.L[i] < d) i++;
    const a = p.pts[i - 1], b = p.pts[i], k = (d - p.L[i - 1]) / Math.max(1e-6, p.L[i] - p.L[i - 1]); this.her.position.copy(P(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 0));
    const yaw = Math.atan2(b[0] - a[0], -(b[1] - a[1])); let dy = yaw - this.her.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.her.rotation.y += dy * Math.min(1, dt * 8);
    if (d >= p.len) { this.path = null; this.stand(p.to, 0); this.aim(0); }
  }
  aim(now) {
    const w = this.want, s = SPOTS[w.spot] || SPOTS.read, c = w.close ? SPOTS[w.spot === 'greet' ? 'greet' : w.spot].cam : w.follow ? s.cam : WIDE;
    const to = { eye: P(...c[0]), look: P(...c[1]), fov: c[2] };
    if (now || !this.shot) { this.shot = { eye: to.eye.clone(), look: to.look.clone(), fov: to.fov }; this.fly = null; } else this.fly = { from: { eye: this.shot.eye.clone(), look: this.shot.look.clone(), fov: this.shot.fov }, to, t: 0 };
    this.place();
  }
  place() {
    const s = this.shot; if (!s) return;
    this.cam.position.copy(s.eye); this.cam.up.set(0, 1, 0); this.cam.lookAt(s.look);
    const a = Math.max(1.25, Math.min(2.1, this.cam.aspect)); this.cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(rad(s.fov) / 2) / a)); this.cam.updateProjectionMatrix();
  }
  moving() { return !!this.path || !!this.fly || (this.settle < 1 && this.bodyKind === 'vrm') || performance.now() < this.busyUntil || !!this.want.speaking || performance.now() - this.near < 3000; }
  // Milliseconds between pictures: his drawing speed while something moves, a few a second while only the fire does.
  gap() { return this.moving() ? 1000 / this.o.fps() : 1000 / 6; }
  wake(ms) { if (ms) this.busyUntil = performance.now() + ms; if (this.loop && !this.dead) this.loop.poke(); }
  speak(level, viseme) { this.level = level || 0; this.viseme = viseme || 'aa'; if (level) this.wake(); }
  frame(now) {
    if (this.dead) return;
    const dt = Math.min(0.2, Math.max(0, (now - (this.last || now)) / 1000)); this.last = now; const still = this.o.reduce(); if (!still) this.t += dt;
    if (still) { if (this.path) { this.stand(this.path.to, 1); this.path = null; } if (this.fly) { this.shot = this.fly.to; this.fly = null; this.place(); } }
    this.walk(dt);
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt / 1.1); const k = ease(f.t); this.shot = { eye: f.from.eye.clone().lerp(f.to.eye, k), look: f.from.look.clone().lerp(f.to.look, k), fov: f.from.fov + (f.to.fov - f.from.fov) * k }; if (f.t >= 1) this.fly = null; this.place(); }
    const t = this.t, fl = 1 + 0.07 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 13.1 + 1) + 0.05 * Math.sin(t * 3.1 + 2); this.u.uT.value = t;
    for (let i = 0; i < 7; i++) this.u.uW.value[i].setScalar(this.W[i] * this.head.scale[i] * (i === 0 ? fl : 1));
    this.lamps.fire.intensity = 3 * fl * (this.want.asleep ? 0.7 : 1);
    for (const g of this.glows) g.quaternion.copy(this.cam.quaternion);
    this.animate(t, dt, still);
    this.r.render(this.scene, this.cam); this.pictures++;
    if (this.o.onFrame) this.o.onFrame(this);
  }
  animate(t, dt, still) {
    const b = this.body; if (!b) return;
    const n = this.want.needs || { energy: 0.6 }, sl = this.want.asleep;
    this.settle = still ? 1 : Math.min(1, this.settle + dt * 1.8);
    if (this.bodyKind === 'mesh') {   // floats at the height of someone sitting or standing there
      const s = SPOTS[this.at] || SPOTS.read, h = this.path ? 1.1 : this.want.close ? 1.4 : s.pose === 'lie' ? 0.86 : s.seat ? s.seat + 0.42 : 1.3, k = still ? 1 : Math.min(1, dt * 4);
      this.y = this.y == null ? h : this.y + (h - this.y) * k; b.position.y = this.y + (sl ? 0.008 : 0.03) * Math.sin(t * (sl ? 0.9 : 0.8 + n.energy)); b.rotation.y = sl ? 0.4 : 0.35 * Math.sin(t * 0.3); const z = (this.want.close ? 0.75 : 1) * (1 + 0.02 * Math.sin(t * (0.8 + 1.6 * n.energy))); b.scale.setScalar(0.21 * z * (this.want.speaking ? 1 + 0.06 * Math.abs(Math.sin(t * 9)) : 1));
    } else if (this.bodyKind === 'picture') { b.quaternion.copy(this.her.quaternion).invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(this.cam.position.x - this.her.position.x, this.cam.position.z - this.her.position.z)));
    } else if (this.model && this.model.ithil) {
      const m = this.model, i = m.ithil, w = this.want, name = !this.path && w.wave ? 'wave' : !this.path && this.at === 'talk' ? 'talk' : !this.path && this.at === 'window' ? 'window' : this.pose, base = (!this.path && HER_BASE[name]) || [0, 0, 0], k = still || this.jumped ? 1 : 1 - Math.pow(this.path ? 0.0005 : 0.03, dt);
      b.rotation.set(0, 0, 0); if (this.jumped || still) b.position.set(...base); else b.position.lerp(V3.set(...base), k);
      i.style(w.style === 'anime'); i.pose(name, k, { t, still, asleep: sl, talk: !!w.speaking, walk: this.path ? this.path.t * 0.98 : null, moving: this.settle < 0.9 && !this.jumped, cam: this.cam.position });
      m.update(dt, { asleep: sl, level: this.level || 0, viseme: this.viseme, mood: w.mood, jumped: this.jumped }); this.jumped = false;
      const sk = w.sky, dayish = (n) => (n === 'day' ? 1.4 : n === 'morning' ? 1.5 : n === 'evening' ? 1.95 : 1.8); i.gain.value = sl ? 2.1 : dayish(sk.from) * (1 - sk.mix) + dayish(sk.to) * sk.mix;   // so her skin and clothes sit in the room's own light
      this.disc.visible = false; const h = this.her.position, f = this.lamps.front; f.target.position.set(h.x + b.position.x, 0.85, h.z); f.position.set(h.x + 1.0, 2.9, h.z + 3.6); f.target.updateMatrixWorld();
      this.under.visible = name !== 'lie'; const sit = !!this.seat; this.under.scale.set(sit ? 1.1 : 0.75, sit ? 1.3 : 0.75, 1);
    } else if (this.model) {
      const m = this.model, pose = ROOM_POSES[this.pose] || ROOM_POSES.stand, lie = this.pose === 'lie', k = this.settle;
      b.rotation.set(lie ? -Math.PI / 2 : 0, 0, 0); b.position.set(0, lie ? this.seat + 0.09 : this.seat ? (this.seat + 0.09 - m.hips) * k : 0, lie ? m.height - 0.12 : 0);
      if (m.vrm) {
        for (const nme of BONES) { const bone = m.vrm.humanoid.getNormalizedBoneNode(nme); if (!bone) continue; const g = pose[nme] || [0, 0, 0], q = this.path ? 1 - Math.pow(0.001, dt) : still ? 1 : 1 - Math.pow(0.02, dt); bone.rotation.set(bone.rotation.x + (g[0] - bone.rotation.x) * q, bone.rotation.y + (g[1] - bone.rotation.y) * q, bone.rotation.z + (g[2] - bone.rotation.z) * q); }
        if (this.path) { const w = Math.sin(this.path.t * 7); for (const [nme, s] of [['leftUpperLeg', 0.42], ['rightUpperLeg', -0.42]]) { const o = m.vrm.humanoid.getNormalizedBoneNode(nme); if (o) o.rotation.x = w * s; } }
        const chest = m.vrm.humanoid.getNormalizedBoneNode('chest'); if (chest) chest.rotation.x = 0.02 * Math.sin(t * 1.4);
        if (this.want.wave && !this.path && !still) { const arm = m.vrm.humanoid.getNormalizedBoneNode('rightUpperArm'), low = m.vrm.humanoid.getNormalizedBoneNode('rightLowerArm'); if (arm) arm.rotation.z = -0.9; if (low) low.rotation.z = -0.9 + 0.3 * Math.sin(t * 9); }
        m.update(dt, { asleep: sl, level: this.level || 0, viseme: this.viseme, mood: this.want.mood, jumped: this.jumped }); this.jumped = false;
      }
    }
  }
  // Where her head is on the page (for her speech bubble), in the picture's own points; null when it's out of the picture.
  head2d() {
    const v = this.her.position.clone(); const s = SPOTS[this.at] || SPOTS.read; v.y = this.bodyKind === 'mesh' ? (this.y || 1) + 0.24 : this.pose === 'lie' ? 0.95 : (this.seat ? this.seat + 0.09 - (this.model ? this.model.hips : 0.9) : 0) + (this.bodyTop || 1.5); if (!s) return null;
    v.project(this.cam); if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null; return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h];
  }
  // For the light check in CI: what it costs.
  cost() { const i = this.r.info; return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, pictures: this.pictures }; }
  ready() { return Object.values(this.pics).every((t) => t.image && (t.image.complete !== false)); }
  dispose() {   // everything on the graphics card is let go
    if (this.dead) return; this.dead = true;
    if (this.loop) this.loop.stop(); this.ro.disconnect(); this.el.removeEventListener('pointermove', this.onMove); this.clearBody();
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); for (const t of Object.values(this.pics)) t.dispose();
    this.r.dispose(); this.r.forceContextLoss(); this.cv.remove();
  }
}
