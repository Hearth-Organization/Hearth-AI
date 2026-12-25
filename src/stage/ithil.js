// Ithil's own body (hearth-workspace, hearth-ai/assets/2026-12-25-ithil-body): how it's drawn in her cabin, realistic or
// anime, and how it moves. The model says what each part is made of (extras.ithil); other VRM bodies don't come here.
import * as THREE from 'three';
import POSES from './ithil-poses.js';

const KIND = { skin: 0, hair: 1, cloth: 2, eye: 3, lash: 4, metal: 5, leather: 6 };
// Light on each kind of thing. RE_Direct is three's own hook: every lamp in the room comes through here, its shadow included.
const SHADE = `
uniform float uHerGain; uniform vec3 uInk;
vec3 gT = vec3(0., 1., 0.); float gH = .5, gAO = 1.; vec3 gKey = vec3(0.);
float ggx(vec3 l, vec3 v, vec3 n, float r) { vec3 h = normalize(l + v); float a = r * r, nh = saturate(dot(n, h)), d = nh * nh * (a * a - 1.) + 1., nl = saturate(dot(n, l)), nv = saturate(dot(n, v)) + 1e-3, k = a * .5; return a * a / (3.1416 * d * d) * .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k)) * (.04 + .96 * pow(1. - saturate(dot(v, h)), 5.)) * nl; }
float strand(vec3 t, vec3 l, vec3 v, float e) { float s = dot(t, normalize(l + v)); return smoothstep(-1., 0., s) * pow(max(1. - s * s, 0.), e * .5); }
vec3 roomSees(vec3 r) {   // what shiny things mirror: a warm dim room, the bright window behind, a lamp
  vec3 w = inverseTransformDirection(r, viewMatrix); vec3 c = mix(vec3(.10, .05, .025), vec3(.34, .19, .09), smoothstep(-.6, .7, w.y)); c += vec3(1.3, .72, .30) * smoothstep(.965, .99, dot(w, normalize(vec3(.55, .35, -.75))));
  vec2 q = vec2(w.x, w.y) / max(-w.z, 1e-3); return c + step(0., -w.z) * vec3(.62, .60, .70) * smoothstep(.42, .36, abs(q.x)) * smoothstep(.52, .46, abs(q.y - .22)); }
void herLight(const in IncidentLight L0, vec3 n, vec3 v, const in PhysicalMaterial m, inout ReflectedLight o) {
  IncidentLight L = L0; L.color *= min(1., 1.7 / max(max(L.color.r, L.color.g), 1e-3));   // a lamp right beside her doesn't bleach her
  float nl = dot(n, L.direction); vec3 a = m.diffuseContribution * RECIPROCAL_PI;
  if (uAnime > .5) { gKey += L.color * smoothstep(.02, .10, nl - .10 + (gAO - .8) * .4); return; }
#if HER == 0
  vec3 w = vec3(.42, .17, .11); vec3 d = saturate((nl + w) / ((1. + w) * (1. + w))); o.directDiffuse += L.color * a * d; o.directSpecular += L.color * (ggx(L.direction, v, n, m.roughness) * .75 + ggx(L.direction, v, n, m.roughness * .62) * .30) * gAO;
#elif HER == 1
  float w = saturate((nl + .45) / 1.45); o.directDiffuse += L.color * a * w * w * 1.05; vec3 t1 = normalize(gT + n * (-.10 + (gH - .5) * .32)), t2 = normalize(gT + n * (.14 + (gH - .5) * .32));
  o.directSpecular += L.color * saturate(nl * 1.3 + .25) * (.022 * strand(t1, L.direction, v, 90.) + m.diffuseContribution * .30 * strand(t2, L.direction, v, 22.)) * gAO;
#elif HER == 2
  float d = saturate(nl * .92 + .08); o.directDiffuse += L.color * a * d; o.directDiffuse += L.color * (a * .9 + .004) * pow(1. - saturate(dot(n, v)), 3.) * saturate(nl + .35) * .8; o.directSpecular += L.color * ggx(L.direction, v, n, max(m.roughness, .6)) * .35;
#elif HER == 3
  o.directDiffuse += L.color * a * saturate((nl + .35) / 1.35); o.directSpecular += L.color * ggx(L.direction, v, n, .16) * .6;
#elif HER == 5
  o.directSpecular += L.color * m.diffuseColor * ggx(L.direction, v, n, m.roughness) * 6.;
#else
  o.directDiffuse += L.color * a * saturate(nl); o.directSpecular += L.color * ggx(L.direction, v, n, m.roughness);
#endif
}
void herAmbient(vec3 irr, const in PhysicalMaterial m, inout ReflectedLight o) { o.indirectDiffuse += irr * m.diffuseContribution * RECIPROCAL_PI * mix(1., gAO, .85); }
#undef RE_Direct
#define RE_Direct(L, p, n, v, c, m, o) herLight(L, n, v, m, o)
#undef RE_IndirectDiffuse
#define RE_IndirectDiffuse(irr, p, n, v, c, m, o) herAmbient(irr, m, o)
#undef RE_IndirectSpecular
`;
// The last step: the room's own film look, or flat anime colour with one hard edge between light and shade.
const LAST = `
#if HER == 3
  if (uAnime < .5) { vec3 r = reflect(-geometryViewDir, normal); outgoingLight += roomSees(r) * .10 + vec3(1.) * smoothstep(.955, .975, dot(r, normalize(vec3(-.34, .50, .80)))) * .55 * uSee; outgoingLight *= mix(.42, 1., smoothstep(.34, .50, vMapUv.y)); }
#elif HER == 5
  outgoingLight += roomSees(reflect(-geometryViewDir, normal)) * diffuseColor.rgb * 1.1;
#elif HER == 6
  if (uAnime < .5) outgoingLight += roomSees(reflect(-geometryViewDir, normal)) * (.012 + .12 * pow(1. - saturate(dot(normal, geometryViewDir)), 4.));
#endif
  if (uAnime > .5) {
    vec3 amb = irradiance * RECIPROCAL_PI, key = gKey * RECIPROCAL_PI, all = amb + key; float y = dot(all, vec3(.3, .59, .11)), top = dot(amb, vec3(.3, .59, .11)) * 2.6 + .12; vec3 tint = all / max(y, 1e-3); 
    vec3 a = diffuseColor.rgb; float kl = dot(key, vec3(.3, .59, .11)), al = dot(amb, vec3(.3, .59, .11)); float lit = smoothstep(.40, .47, kl / (kl + al + .02) );
#if HER == 1
    float band = smoothstep(.30, .36, strand(normalize(gT + normal * .02), normalize(vec3(.1, .75, .65)), geometryViewDir, 40.) * (.75 + .5 * gH)); a = mix(uDark, uBase, lit); a = mix(a, uShine, band * lit * .75 * smoothstep(.34, .26, vMapUv.y));
#elif HER != 3 && HER != 4
    a = mix(a * vec3(.66, .54, .74), a, lit);
#endif
    outgoingLight = a * mix(vec3(1.), tint, .42) * (.22 + .24 * min(top, .95)) * uFlat;
#if HER == 5
    outgoingLight *= 1.25;
#endif
  }
  gl_FragColor = vec4(finish(outgoingLight * uHerGain), diffuseColor.a);
`;
// The ink line round her in the anime style: the same shape, a hair's width bigger, dark, seen from behind.
const INK_V = `
#include <common>
#include <skinning_pars_vertex>
#include <morphtarget_pars_vertex>
uniform float uWide; 
#ifdef STRIP
attribute vec4 tangent;
#endif
void main() {
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4(transformed, 1.); vec3 n = normalize(normalMatrix * objectNormal); float w = uWide * clamp(-mv.z, .5, 4.5);
#ifdef STRIP
  vec3 t = normalize(normalMatrix * vec4(skinMatrix * vec4(tangent.xyz, 0.)).xyz), s = normalize(cross(t, n)); float e = fract(uv.x * 4.) - .5; vec3 vs = s * sign(e) * step(.2, abs(e)) * w * 1.1; mv.xyz += vs + t * step(.9, uv.y) * w * 2. + normalize(mv.xyz) * .0035;
#else
  mv.xyz += n * w + normalize(mv.xyz) * .0006;
#endif
  gl_Position = projectionMatrix * mv;
}`;

export class Ithil {
  // Built from the loaded file when it's hers (null for any other body).
  static async from(gltf) {
    const parts = []; gltf.scene.traverse((o) => { if (o.isMesh && o.material && o.material.userData.ithil) parts.push(o); });
    if (!parts.length) return null;
    const me = new Ithil(); me.parts = parts; me.vrm = gltf.userData.vrm; const get = (i) => (i == null ? null : gltf.parser.getDependency('texture', i));
    for (const o of parts) { const u = o.material.userData.ithil; const [anime, surface] = await Promise.all([get(u.anime), get(u.surface)]); if (anime) anime.colorSpace = THREE.SRGBColorSpace; o.userData.her = { u, anime, surface }; for (const t of [anime, surface, o.material.map, o.material.normalMap]) if (t) t.anisotropy = 8; }
    return me;
  }
  // Her materials, sharing the room's own light and film settings (room: Room's uniforms and TONE).
  wear(room, tone) {
    this.room = room; this.extra = []; this.inks = []; this.gain = { value: 1.5 };
    for (const o of this.parts) {
      const { u, anime, surface } = o.userData.her, was = o.material, kind = KIND[u.kind], c = (h) => new THREE.Color(h), hair = u.kind === 'hair';
      const m = new THREE.MeshStandardMaterial({ map: was.map, normalMap: was.normalMap, color: was.color, roughness: was.roughness, metalness: 0, side: was.side, transparent: was.transparent, alphaTest: hair ? 0.38 : 0, depthWrite: !was.transparent });
      if (!m.map) m.map = white(); if (was.normalScale) m.normalScale.copy(was.normalScale); m.alphaToCoverage = hair; m.defines = { ...m.defines, HER: kind };
      const own = { tAnime: { value: anime || m.map }, tSurface: { value: surface || white() }, uHasSurface: { value: surface ? 1 : 0 }, uSoft: { value: anime || u.flat || hair ? 0 : 2.5 }, uHerGain: this.gain, uInk: { value: c('#1a0d12') }, uSee: (this.see = this.see || { value: 1 }), uFlat: { value: 1.55 }, uAnime: room.uAnime, uExp: room.uExp, uShade: room.uShade, uLight: room.uLight, uBase: { value: c((u.animeColors || ['#888'])[0]) }, uDark: { value: c((u.animeColors || ['', '#444'])[1]) }, uShine: { value: c((u.animeColors || ['', '', '#fff'])[2]) } };
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, own);
        if (hair) { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n#ifndef USE_TANGENT\nattribute vec4 tangent;\n#endif\nvarying vec3 vHairT;').replace('#include <project_vertex>', '#include <project_vertex>\nvec3 ht = tangent.xyz;\n#ifdef USE_SKINNING\nht = vec4(skinMatrix * vec4(ht, 0.)).xyz;\n#endif\nvHairT = normalMatrix * ht;'); }
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tAnime, tSurface; uniform float uHasSurface, uSoft, uFlat, uSee; uniform vec3 uBase, uDark, uShine;' + (hair ? 'varying vec3 vHairT;' : '') + tone)
          .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + SHADE)
          .replace('#include <map_fragment>', 'vec4 pic = uAnime > .5 ? texture2D(tAnime, vMapUv, uSoft) : texture2D(map, vMapUv); diffuseColor *= pic; vec3 surf = texture2D(tSurface, vMapUv).rgb;' + (hair ? 'gH = smoothstep(.02, .5, dot(pic.rgb, vec3(.5))) * .5 + .25; gT = normalize(vHairT); if (uAnime > .5) diffuseColor.a = 1.;' : 'if (uHasSurface > .5) gAO = surf.r;'))
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uHasSurface > .5) roughnessFactor = surf.g;')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (uHasSurface > .5 && uAnime < .5) { vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition); float hx = dFdx(surf.b), hy = dFdy(surf.b); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * -.00028); }\nif (uAnime > .5) normal = normalize(vNormal) * (gl_FrontFacing ? 1. : ' + (hair ? '1.' : '-1.') + ');' + (hair ? 'if (uAnime < .5 && !gl_FrontFacing) normal = -normal;' : ''))
          .replace('#include <opaque_fragment>', LAST).replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
      };
      m.customProgramCacheKey = () => 'ithil' + kind + (hair ? 'h' : ''); o.material = m; o.castShadow = u.kind !== 'lash' && u.kind !== 'eye'; o.receiveShadow = true; o.frustumCulled = false; this.extra.push(m); was.dispose();
      if (u.kind === 'lash') o.renderOrder = 2;
      if (['skin', 'hair', 'cloth', 'leather'].includes(u.kind) && o.name !== 'Emblem') {
        const ink = new THREE.ShaderMaterial({ vertexShader: INK_V, fragmentShader: 'uniform vec3 uCol; ' + tone + 'void main() { gl_FragColor = vec4(uCol, 1.); }', side: hair ? THREE.DoubleSide : THREE.BackSide, uniforms: { ...room, uWide: { value: hair ? 0.0011 : 0.0009 }, uCol: { value: c({ skin: '#5a2a2a', hair: (u.animeColors || ['', '#222'])[1], cloth: '#1b1220', leather: '#0d0a10' }[u.kind]).convertLinearToSRGB().multiplyScalar(hair ? 0.42 : 1) } }, defines: hair ? { STRIP: 1 } : {} });
        const k = new THREE.SkinnedMesh(u.noInk ? without(o.geometry, u.noInk) : o.geometry, ink); k.bind(o.skeleton, o.bindMatrix); k.morphTargetInfluences = o.morphTargetInfluences; k.morphTargetDictionary = o.morphTargetDictionary; k.frustumCulled = false; k.visible = false; k.name = o.name + ' ink'; o.add(k); this.inks.push(k); this.extra.push(ink);
      }
    }
    this.now = POSES.bones.map(() => new THREE.Quaternion()); this.to = POSES.bones.map(() => new THREE.Quaternion()); this.bones = POSES.bones.map((n) => this.vrm.humanoid.getNormalizedBoneNode(n)); this.hips = new THREE.Vector3(0, 0.9, 0); this.goal = new THREE.Vector3(); this.first = true; this.props = props(this, room, tone);
  }
  style(anime) { for (const k of this.inks) k.visible = anime; const em = this.vrm.expressionManager; if (em) em.setValue('anime', anime ? 1 : 0); this.anime = anime; }
  // How she holds herself now: a pose, or her walk at a time in its cycle; k is how far to go there this picture (0 to 1).
  pose(name, k, o) {
    const w = o.walk != null; let a = POSES.poses[ALIAS[name] || name] || POSES.poses.stand, b = null, f = 0;
    if (w) { const n = POSES.walk.length, x = ((o.walk % 1) + 1) % 1 * n; a = POSES.walk[Math.floor(x) % n]; b = POSES.walk[(Math.floor(x) + 1) % n]; f = x % 1; }
    if (this.first) { k = 1; this.first = false; }
    this.goal.fromArray(a.hips_at); if (b) this.goal.lerp(V.fromArray(b.hips_at), f); this.hips.lerp(this.goal, k);
    for (let i = 0; i < this.bones.length; i++) { const q = this.to[i].fromArray(a.q, i * 4); if (b) q.slerp(Q.fromArray(b.q, i * 4), f); this.now[i].slerp(q, k); const n = this.bones[i]; if (n) n.quaternion.copy(this.now[i]); }
    const root = this.bones[0]; root.position.copy(this.hips); if (root.parent) { root.parent.updateWorldMatrix(true, false); }
    const t = o.t, br = Math.sin(t * (o.asleep ? 0.9 : 1.5)), turn = (n, x, y, z) => { const q = this.bones[IX[n]]; if (q) q.quaternion.multiply(Q.setFromEuler(E.set(x, y, z))); };
    if (!o.still) {
      turn('upperChest', -0.012 * br, 0, 0); turn('neck', 0.006 * br, 0, 0); if (!w && !o.asleep) { turn('head', 0.018 * Math.sin(t * 0.43), 0.045 * Math.sin(t * 0.31), 0.02 * Math.sin(t * 0.37)); turn('spine', 0, 0.012 * Math.sin(t * 0.27), 0.008 * Math.sin(t * 0.4)); }
      if (name === 'wave' && !w) { turn('rightLowerArm', 0, 0, 0.16 * Math.sin(t * 7)); turn('rightHand', 0, 0, 0.18 * Math.sin(t * 7 - 0.5)); }
      if (name === 'desk' && !w) for (const [n, p] of FINGERS) turn(n, 0, 0, (n.startsWith('left') ? -1 : 1) * 0.16 * Math.max(0, Math.sin(t * 8.5 + p)) * (0.5 + 0.5 * Math.sin(t * 0.7)));
      if (name === 'cook' && !w) { turn('rightUpperArm', 0, 0.05 * Math.sin(t * 2.2), 0); turn('rightLowerArm', 0, 0.06 * Math.cos(t * 2.2), 0); }
      if (o.talk) { turn('leftLowerArm', 0, 0.10 * Math.sin(t * 1.9), 0); turn('rightLowerArm', 0, 0.10 * Math.sin(t * 1.6 + 1), 0); turn('head', 0.03 * Math.sin(t * 2.6), 0, 0); }
    }
    // Her eyes: on you while you talk or she waves, else on what she's doing.
    const la = this.vrm.lookAt; if (la) { if (!this.eyes) { this.eyes = new THREE.Object3D(); (this.vrm.scene.parent || this.vrm.scene).add(this.eyes); la.target = this.eyes; } const g = GAZE[w ? 'walk' : ALIAS[name] || name]; if (g) this.eyes.position.set(...g); else if (o.cam) { this.eyes.position.copy(o.cam); this.eyes.parent.worldToLocal(this.eyes.position); } }
    for (const [n, g] of Object.entries(this.props)) g.visible = !w && !o.moving && g.userData.poses.includes(ALIAS[name] || name);
    for (const p of this.parts) if (BELOW.has(p.name)) p.visible = name !== 'lie' || w;   // under her quilt
  }
  dispose() { for (const m of this.extra || []) m.dispose(); for (const k of this.inks || []) k.geometry.dispose(); for (const g of Object.values(this.props || {})) g.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } }); }
}
// The same shape without its middle (no ink round her eyelids, nose and lips): it shares every buffer but the triangles.
function without(g, [x, y0, y1, z]) { const n = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) n.setAttribute(k, g.attributes[k]); n.morphAttributes = g.morphAttributes; n.morphTargetsRelative = g.morphTargetsRelative; const p = g.attributes.position, i = g.index.array, o = []; for (let t = 0; t < i.length; t += 3) { const a = i[t]; if (!(Math.abs(p.getX(a)) < x && p.getY(a) > y0 && p.getY(a) < y1 && p.getZ(a) > z)) o.push(i[t], i[t + 1], i[t + 2]); } n.setIndex(o); return n; }
const GAZE = { read: [0, 0.86, 0.42], cook: [0, 0.95, 0.75], desk: [0, 1.12, 0.95], window: [0.5, 1.45, 4], cushion: [-0.4, 0.6, 2.2], walk: [0, 1.4, 4], lie: [0, 1, 1] };
const BELOW = new Set(['Skirt', 'Boots', 'Tights', 'Trousers', 'Socks']);
const ALIAS = { lounge: 'read' };
const V = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), IX = Object.fromEntries(POSES.bones.map((n, i) => [n, i]));
const FINGERS = ['left', 'right'].flatMap((s, i) => ['Index', 'Middle', 'Ring', 'Little'].map((f, j) => [s + f + 'Proximal', i * 2.1 + j * 1.7]));
let WHITE = null; const white = () => { if (!WHITE) { WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true; } return WHITE; };
// What she holds: her book, a mug, the spoon in the pot.
function props(me, room, tone) {
  const out = {}, mat = (h, r) => { const m = new THREE.MeshStandardMaterial({ color: h, roughness: r, map: white() }); m.defines = { ...m.defines, HER: KIND.leather }; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uHerGain: me.gain, uInk: { value: new THREE.Color() }, uSee: me.see, uFlat: { value: 1.55 }, uAnime: room.uAnime, uExp: room.uExp, uShade: room.uShade, uLight: room.uLight, uBase: { value: new THREE.Color() }, uDark: { value: new THREE.Color() }, uShine: { value: new THREE.Color() } }); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlat, uSee; uniform vec3 uBase, uDark, uShine;' + tone).replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + SHADE).replace('#include <opaque_fragment>', LAST).replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', ''); }; m.customProgramCacheKey = () => 'ithil-prop'; return m; };
  const put = (n, poses) => { const g = new THREE.Group(); g.userData.poses = poses; g.visible = false; out[n] = g; return g; }, add = (g, geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const mug = (n, pose, col) => {
    const g = put(n, [pose]), p = POSES.poses[pose].at, c = new THREE.Vector3(...p[0]).add(new THREE.Vector3(...p[1])).multiplyScalar(0.5), m = mat(col, 0.3), R = 0.039, H = 0.094;
    add(g, new THREE.LatheGeometry([[0, 0], [R * 0.9, 0], [R, 0.01], [R, H], [R * 0.9, H], [R * 0.87, 0.02], [0, 0.015]].map((x) => new THREE.Vector2(...x)), 32), m); const h = add(g, new THREE.TorusGeometry(0.024, 0.0052, 8, 20), m); h.position.set(0, H * 0.52, R + 0.008); h.rotation.y = Math.PI / 2; const t = add(g, new THREE.CircleGeometry(R * 0.88, 24), mat('#3a1c0e', 0.2)); t.rotation.x = -Math.PI / 2; t.position.y = H * 0.86; g.position.set(c.x, c.y - H * 0.5, c.z);
  };
  mug('mugFire', 'cushion', '#c2562a'); mug('mugWindow', 'window', '#d9cdb8');
  {
    const g = put('book', ['read']), p = POSES.poses.read, l = new THREE.Vector3(...p.at[0]), r = new THREE.Vector3(...p.at[1]), c = l.clone().add(r).multiplyScalar(0.5), cover = mat('#2b3f73', 0.55), page = mat('#e9dfc8', 0.9);
    for (const s of [-1, 1]) { const a = new THREE.Group(); a.rotation.y = -s * 0.24; const k = add(a, new THREE.BoxGeometry(0.146, 0.212, 0.004), cover); k.position.x = s * 0.073; const q = add(a, new THREE.BoxGeometry(0.138, 0.202, 0.012), page); q.position.set(s * 0.070, 0, 0.008); g.add(a); }
    g.position.copy(c).add(new THREE.Vector3(0, 0.055, 0.012)); g.lookAt(new THREE.Vector3(c.x, c.y + 0.42, c.z - 0.36));
  }
  { const g = put('spoon', ['cook']), h = new THREE.Vector3(...POSES.poses.cook.at[1]), tip = h.clone().add(new THREE.Vector3(0.03, -0.17, 0.09)), d = tip.clone().sub(h), o = add(g, new THREE.CylinderGeometry(0.006, 0.0075, d.length() + 0.09, 8), mat('#8a5a30', 0.7)); o.position.copy(h).addScaledVector(d, 0.36); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
  return out;
}
