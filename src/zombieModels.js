// Animated GLB zombies (Quaternius, via Poly Pizza — see README for credits).
// Each zombie: a SkeletonUtils clone + its own AnimationMixer, plus an invisible box hitbox
// so bullets test against 1 box instead of a skinned mesh.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = import.meta.env.BASE_URL + 'models/';

// type 0 walker, 1 runner, 2 brute. height in metres.
const DEFS = {
  zombie: { file: 'zombie.glb', height: 1.8 },
  gaunt: { file: 'zombie-gaunt.glb', height: 1.85 },
  brute: { file: 'brute.glb', height: 1.75 }, // ZombieView scales brutes up by 1.6
};

const CLIP_PATTERNS = {
  walk: [/(^|\|)(Zombie)?Walk$/i],
  run: [/Run_Arms$/i, /(^|\|)(Zombie)?Run$/i],
  attack: [/Bite$/i, /Punch$/i, /(^|\|)Attack$/i],
  death: [/Death$/i, /Die$/i],
  idle: [/(^|\|)(Zombie)?Idle$/i],
};

function findClip(clips, key) {
  for (const re of CLIP_PATTERNS[key]) {
    const c = clips.find((a) => re.test(a.name));
    if (c) return c;
  }
  return null;
}

/** Lock root/hips horizontal motion so clips play in place (the server owns position). */
function inPlace(clip) {
  const posTracks = clip.tracks.filter((t) => t.name.endsWith('.position'));
  const roots = posTracks.filter((t) => /hips|root|pelvis/i.test(t.name));
  for (const t of roots.length ? roots : posTracks.slice(0, 1)) {
    const v = t.values;
    for (let i = 3; i < v.length; i += 3) {
      v[i] = v[0];
      v[i + 2] = v[2];
    }
  }
  return clip;
}

async function loadOne(loader, def) {
  const gltf = await loader.loadAsync(BASE + def.file);
  const root = gltf.scene;
  // swap PBR materials for Lambert (much cheaper per pixel on Quest), keep the texture atlas
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: src.map || null, color: src.map ? 0xffffff : src.color });
    if (o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
    o.frustumCulled = false; // skinned bounds don't follow animation
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y;
  const clips = {};
  for (const k of Object.keys(CLIP_PATTERNS)) {
    const c = findClip(gltf.animations, k);
    clips[k] = c ? inPlace(c.clone()) : null;
  }
  if (!clips.run) clips.run = clips.walk;
  return { root, scale: def.height / h, yOffset: -box.min.y, clips };
}

/** Loads all zombie models. Resolves to null if anything fails (game falls back to box zombies). */
export async function loadZombieAssets() {
  try {
    const loader = new GLTFLoader();
    const entries = await Promise.all(Object.entries(DEFS).map(async ([k, d]) => [k, await loadOne(loader, d)]));
    return Object.fromEntries(entries);
  } catch (e) {
    console.warn('Zombie models failed to load, using fallback models', e);
    return null;
  }
}

const HIT_GEO = new THREE.BoxGeometry(0.7, 1.85, 0.75).translate(0, 0.925, 0.12);
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });

export const MODEL_HEAD_Y = 1.45; // local (unscaled) height above which a hit is a headshot

export class ModelZombieView {
  constructor(scene, id, type, rising, assets) {
    this.id = id;
    this.type = type;
    this.scene = scene;
    const asset = type === 2 ? assets.brute : type === 1 ? assets.zombie : Math.random() < 0.5 ? assets.zombie : assets.gaunt;
    this.asset = asset;

    this.mesh = new THREE.Group(); // positioned/rotated each frame; userData.zid lives on the hitbox
    this.mesh.rotation.order = 'YXZ';
    this.body = cloneSkinned(asset.root);
    this.body.scale.setScalar(asset.scale);
    this.body.position.y = asset.yOffset * asset.scale;
    this.mesh.add(this.body);
    this.hitbox = new THREE.Mesh(HIT_GEO, HIT_MAT);
    this.hitbox.userData.zid = id;
    this.mesh.add(this.hitbox);
    this.hitTarget = this.hitbox;
    this.headY = MODEL_HEAD_Y;

    this.scale = type === 2 ? 1.6 : type === 1 ? 0.97 : 0.92 + Math.random() * 0.16;
    this.mesh.scale.setScalar(this.scale);

    // per-zombie materials so hit flash / burning tints only this one
    this.mats = [];
    const tint = type === 1 ? new THREE.Color(1, 0.78, 0.74) : new THREE.Color().setHSL(0.25, 0.1, 0.82 + Math.random() * 0.18);
    this.body.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.color.multiply(tint);
      this.mats.push(o.material);
    });

    this.mixer = new THREE.AnimationMixer(this.body);
    this.actions = {};
    for (const [k, clip] of Object.entries(asset.clips)) if (clip) this.actions[k] = this.mixer.clipAction(clip);
    if (this.actions.attack) {
      this.actions.attack.setLoop(THREE.LoopOnce, 1);
      this.actions.attack.clampWhenFinished = false;
    }
    if (this.actions.death) {
      this.actions.death.setLoop(THREE.LoopOnce, 1);
      this.actions.death.clampWhenFinished = true;
    }
    this.current = null;
    this.play(type === 1 ? 'run' : 'walk', 0);
    this.mixer.update(Math.random() * 2); // desync the horde

    scene.add(this.mesh);
    this.x = this.tx = 0;
    this.z = this.tz = 0;
    this.ry = this.try = 0;
    this.first = true;
    this.flags = 0;
    this.riseT = rising ? 0 : 1.4;
    this.flashT = 0;
    this.dying = -1;
    this.groanT = 2 + Math.random() * 8;
    this.attackT = 0;
  }

  play(name, fade = 0.25) {
    const a = this.actions[name];
    if (!a || a === this.current) return;
    a.reset().play();
    if (this.current) this.current.crossFadeTo(a, fade, false);
    this.current = a;
  }

  setTarget(x, z, ry, flags) {
    this.tx = x;
    this.tz = z;
    this.try = ry;
    if (flags & 4 && !(this.flags & 4)) this.attackT = 0.7; // new lunge from the server
    this.flags = flags;
    if (this.first) {
      this.x = x;
      this.z = z;
      this.ry = ry;
      this.first = false;
    }
  }

  hitFlash() {
    this.flashT = 0.1;
  }

  die() {
    if (this.dying >= 0) return;
    this.dying = 0;
    this.hitbox.removeFromParent();
    if (this.actions.death) this.play('death', 0.15);
    else this.mixer.timeScale = 0; // no death clip: freeze pose and tip over below
  }

  tint(r, g, b) {
    for (const m of this.mats) m.emissive.setRGB(r, g, b);
  }

  update(dt) {
    const m = this.mesh;
    if (this.dying >= 0) {
      this.dying += dt;
      this.mixer.update(dt);
      if (!this.actions.death) m.rotation.x = Math.min(1, this.dying / 0.45) * (Math.PI / 2) * 0.95;
      m.position.y = this.dying > 1.8 ? -(this.dying - 1.8) * 0.5 : 0;
      this.tint(0, 0, 0);
      if (this.dying > 3.2) {
        this.scene.remove(m);
        for (const mat of this.mats) mat.dispose();
        return false;
      }
      return true;
    }

    const k = 1 - Math.exp(-dt * 12);
    const ox = this.x, oz = this.z;
    this.x += (this.tx - this.x) * k;
    this.z += (this.tz - this.z) * k;
    let da = this.try - this.ry;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    this.ry += da * k;
    const speed = Math.hypot(this.x - ox, this.z - oz) / Math.max(dt, 1e-4);

    const rising = this.flags & 1;
    this.riseT = rising ? Math.min(1.4, this.riseT + dt) : 1.4;
    const rise = this.riseT / 1.4;
    m.position.set(this.x, -1.85 * this.scale * (1 - rise), this.z);
    m.rotation.y = this.ry;

    // pick the animation from what the server is doing
    this.attackT -= dt;
    if (this.attackT > 0 && this.actions.attack) this.play('attack', 0.1);
    else if (rising) this.play('idle', 0.2);
    else if (speed > 2.2 && this.type !== 2) this.play('run');
    else if (speed > 0.15) this.play('walk');
    else this.play(this.actions.idle ? 'idle' : 'walk');
    if (this.current === this.actions.walk) this.current.timeScale = Math.max(0.6, speed / (1.2 * this.scale));
    else if (this.current === this.actions.run) this.current.timeScale = Math.max(0.7, speed / 3.2);
    this.mixer.update(dt);

    this.flashT -= dt;
    if (this.flashT > 0) this.tint(0.6, 0.05, 0.05);
    else if (this.flags & 2) this.tint(0.3 + Math.random() * 0.25, 0.1, 0);
    else this.tint(0, 0, 0);
    return true;
  }
}
