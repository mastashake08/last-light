// GLB guns and the survivor (teammate) character. Quaternius, CC0, via Poly Pizza.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = import.meta.env.BASE_URL + 'models/';

// How each gun model sits in the hand. All source models are long on +x with the muzzle at +x.
// len: real length in metres. gripU: where the hand goes, as a fraction from the back.
// boreV: height of the barrel line as a fraction of model height (the aim ray follows it).
const GUN_FIT = {
  pistol: { len: 0.21, gripU: 0.22, boreV: 0.82 },
  magnum: { len: 0.32, gripU: 0.12, boreV: 0.8 },
  shotgun: { len: 0.95, gripU: 0.33, boreV: 0.78 },
  rifle: { len: 0.85, gripU: 0.3, boreV: 0.72 },
  lmg: { len: 0.78, gripU: 0.5, boreV: 0.75 },
};

function toLambert(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: src.map || null, color: src.map ? 0xffffff : src.color.clone(), name: src.name });
    if (o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
  });
}

async function loadGun(loader, key) {
  const fit = GUN_FIT[key];
  const { scene } = await loader.loadAsync(`${BASE}guns/${key}.glb`);
  toLambert(scene);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const s = fit.len / size.x;
  const grip = new THREE.Vector3(box.min.x + fit.gripU * size.x, box.min.y + fit.boreV * size.y, (box.min.z + box.max.z) / 2);
  return { scene, scale: s, grip, muzzleDist: (box.max.x - grip.x) * s };
}

/** Build a gun object: origin at the hand on the bore line, barrel along -z, userData.muzzle set. */
export function buildGun(asset, upgraded) {
  const holder = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.rotation.y = Math.PI / 2; // +x (muzzle) -> -z
  const inner = asset.scene.clone(true);
  inner.scale.setScalar(asset.scale);
  inner.position.copy(asset.grip).multiplyScalar(-asset.scale);
  pivot.add(inner);
  holder.add(pivot);
  if (upgraded) {
    inner.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.emissive.setHex(0x4a1680);
    });
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, -asset.muzzleDist);
  holder.add(muzzle);
  holder.userData.muzzle = muzzle;
  return holder;
}

const SURVIVOR_CLIPS = {
  idle: /Idle_Gun_Pointing$/,
  run: /Run_Shoot$/,
  back: /Run_Back$/,
  left: /Run_Left$/,
  right: /Run_Right$/,
  death: /Death$/,
};

async function loadSurvivor(loader) {
  const gltf = await loader.loadAsync(BASE + 'survivor.glb');
  const root = gltf.scene;
  toLambert(root);
  root.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const clips = {};
  for (const [k, re] of Object.entries(SURVIVOR_CLIPS)) clips[k] = gltf.animations.find((a) => re.test(a.name)) || null;
  return { root, scale: 1.75 / (box.max.y - box.min.y), yOffset: -box.min.y, clips };
}

/** Resolves to { guns, survivor } or null on any failure (game falls back to the box models). */
export async function loadGearAssets() {
  try {
    const loader = new GLTFLoader();
    const keys = Object.keys(GUN_FIT);
    const [survivor, ...guns] = await Promise.all([loadSurvivor(loader), ...keys.map((k) => loadGun(loader, k))]);
    return { survivor, guns: Object.fromEntries(keys.map((k, i) => [k, guns[i]])) };
  } catch (e) {
    console.warn('Gun/character models failed to load, using fallback models', e);
    return null;
  }
}
