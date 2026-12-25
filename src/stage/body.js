// A 3D body for her cabin and the face words every 3D stage shares.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { Ithil } from './ithil.js';

export const VISEMES = ['aa', 'ih', 'ou', 'ee', 'oh'];
export const DEFAULT_FACES = { Calm: 'neutral', Curious: 'surprised (soft)', Happy: 'happy', Focused: 'neutral + squint', Frustrated: 'angry (soft)', Sleepy: 'relaxed + half blink', Thinking: 'neutral' };

// "surprised (soft)" -> [['surprised', .45]]; "relaxed + half blink" -> [['relaxed',1],['blink',.45]]
export function parseFace(spec) {
  const out = [];
  for (const part of String(spec || 'neutral').split('+')) {
    let p = part.trim().toLowerCase();
    let w = 1;
    if (/\(soft\)/.test(p)) { w = 0.45; p = p.replace('(soft)', '').trim(); }
    if (/^half /.test(p)) { w = 0.45; p = p.replace(/^half /, ''); }
    if (p === 'squint') { out.push(['blink', 0.25]); continue; }
    if (p) out.push([p, w]);
  }
  return out;
}

export function lerp(a, b, t) { return a + (b - a) * t; }

// Her 3D body for the cabin (src/stage/room.js poses it): a VRM, or a plain glTF model.
export async function loadRoomModel(url) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(url), vrm = gltf.userData.vrm, root = new THREE.Group(), v = new THREE.Vector3();
  const dispose = () => VRMUtils.deepDispose(root);
  if (!vrm) {
    const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), k = 1.6 / Math.max(size.y, size.x, 0.01);
    gltf.scene.scale.setScalar(k); gltf.scene.position.set(-c.x * k, -box.min.y * k, -c.z * k); root.add(gltf.scene);
    return { scene: root, vrm: null, height: 1.6, hips: 0.85, update() {}, dispose };
  }
  const ithil = await Ithil.from(gltf);   // her own body, or null
  if (!ithil) VRMUtils.removeUnnecessaryVertices(gltf.scene); VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => { o.frustumCulled = false; }); root.add(vrm.scene); vrm.update(0); root.updateMatrixWorld(true);
  const y = (n) => { const b = vrm.humanoid.getNormalizedBoneNode(n); return b ? b.getWorldPosition(v).y : 0; };
  let blink = 2;
  return { scene: root, vrm, ithil, height: (y('head') || 1.4) + 0.2, hips: y('hips') || 0.9, dispose,
    update(dt, o) {
      const em = vrm.expressionManager;
      if (em) {
        const face = ithil && (!o.mood || o.mood === 'Calm') ? [['relaxed', 0.55]] : parseFace(DEFAULT_FACES[o.mood]); for (const n of Object.keys(em.expressionMap || {})) if (!VISEMES.includes(n) && n !== 'blink' && !n.startsWith('anime')) { const w = face.find((f) => f[0] === n); em.setValue(n, lerp(em.getValue(n) || 0, w && !o.asleep ? w[1] : 0, 1 - Math.pow(0.05, dt))); }
        blink -= dt; if (blink < -0.16) blink = 2 + Math.random() * 4; em.setValue('blink', o.asleep ? 1 : blink < 0 ? Math.sin(-blink / 0.16 * Math.PI) : 0);
        if (ithil) em.setValue('animeBlink', ithil.anime ? em.getValue('blink') : 0);
        for (const n of VISEMES) em.setValue(n, n === o.viseme ? o.level : 0);
      }
      vrm.update(dt);
      if (o.jumped && vrm.springBoneManager) { vrm.springBoneManager.reset(); vrm.update(0); }   // hair and cloth don't fly when she's put somewhere at once
    } };
}
