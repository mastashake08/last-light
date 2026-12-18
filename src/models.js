// Low-poly procedural models: zombies (1 draw call + eyes), guns, flashlight, teammate avatars.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeLabel } from './world.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildGun } from './gearModels.js';

// GLB guns + survivor character, set once at startup (null = use the procedural fallbacks)
let GEAR = null;
export function setGear(g) {
  GEAR = g;
}

function part(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// Zombie faces +z, feet at y=0, head top ~1.84
let ZGEO = null, EYEGEO = null;
const EYE_MAT = new THREE.MeshBasicMaterial({ color: 0xffe14a, fog: false });
function zombieGeo() {
  if (ZGEO) return ZGEO;
  const skin = 0x7d8f6a, shirt = 0x4f4436, pants = 0x2d3340, dark = 0x3c452f, blood = 0x5a1414;
  ZGEO = mergeGeometries([
    part(0.18, 0.85, 0.2, -0.12, 0.425, 0, pants),
    part(0.18, 0.85, 0.2, 0.12, 0.425, 0.04, pants),
    part(0.2, 0.08, 0.28, -0.12, 0.04, 0.04, dark),
    part(0.2, 0.08, 0.28, 0.12, 0.04, 0.08, dark),
    part(0.5, 0.66, 0.28, 0, 1.18, 0, shirt),
    part(0.22, 0.2, 0.02, 0.08, 1.1, 0.145, skin), // torn shirt
    part(0.12, 0.12, 0.02, -0.12, 1.3, 0.145, blood),
    part(0.14, 0.1, 0.14, 0, 1.55, 0, skin),
    part(0.3, 0.32, 0.3, 0, 1.68, 0.02, skin),
    part(0.22, 0.08, 0.06, 0, 1.56, 0.15, dark), // jaw
    part(0.15, 0.15, 0.36, -0.33, 1.38, 0.12, shirt), // sleeves reaching forward
    part(0.15, 0.15, 0.36, 0.33, 1.4, 0.12, shirt),
    part(0.12, 0.12, 0.32, -0.33, 1.38, 0.45, skin),
    part(0.12, 0.12, 0.32, 0.33, 1.4, 0.45, skin),
  ]);
  EYEGEO = mergeGeometries([
    new THREE.BoxGeometry(0.06, 0.035, 0.02).translate(-0.07, 1.72, 0.175),
    new THREE.BoxGeometry(0.06, 0.035, 0.02).translate(0.07, 1.72, 0.175),
  ]);
  ZGEO.computeBoundingSphere();
  return ZGEO;
}

export const HEAD_Y = 1.5; // local y above which a hit counts as a headshot

export class ZombieView {
  constructor(scene, id, type, rising) {
    this.id = id;
    this.type = type;
    this.scene = scene;
    const tint = new THREE.Color().setHSL(type === 1 ? 0.02 : 0.25 + Math.random() * 0.08, type === 1 ? 0.4 : 0.15, 0.85 + Math.random() * 0.15);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, color: tint });
    this.mesh = new THREE.Mesh(zombieGeo(), this.mat);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.add(new THREE.Mesh(EYEGEO, EYE_MAT));
    this.scale = type === 2 ? 1.6 : type === 1 ? 0.95 : 1;
    this.mesh.scale.setScalar(this.scale);
    if (type === 2) this.mat.color.setHex(0xb08a8a);
    this.mesh.userData.zid = id;
    this.hitTarget = this.mesh;
    this.headY = HEAD_Y;
    scene.add(this.mesh);
    this.x = this.tx = 0;
    this.z = this.tz = 0;
    this.ry = this.try = 0;
    this.first = true;
    this.flags = 0;
    this.phase = Math.random() * 10;
    this.riseT = rising ? 0 : 1.4;
    this.flashT = 0;
    this.dying = -1;
    this.groanT = 2 + Math.random() * 8;
    this.lungeA = 0;
  }

  setTarget(x, z, ry, flags) {
    this.tx = x;
    this.tz = z;
    this.try = ry;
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
    if (this.dying < 0) this.dying = 0;
  }

  /** returns false when fully gone */
  update(dt) {
    const m = this.mesh;
    if (this.dying >= 0) {
      this.dying += dt;
      m.rotation.x = Math.min(1, this.dying / 0.45) * (Math.PI / 2) * 0.95;
      m.position.y = this.dying > 1.6 ? -(this.dying - 1.6) * 0.5 : 0;
      this.mat.emissive.setRGB(0, 0, 0);
      if (this.dying > 3) {
        this.scene.remove(m);
        this.mat.dispose();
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
    this.phase += dt * (1.5 + speed * 2.6);

    const rising = this.flags & 1;
    if (rising) this.riseT = Math.min(1.4, this.riseT + dt);
    else this.riseT = 1.4;
    const rise = this.riseT / 1.4;

    m.position.set(this.x, -1.85 * this.scale * (1 - rise) + Math.abs(Math.sin(this.phase)) * 0.04, this.z);
    m.rotation.y = this.ry;
    m.rotation.z = Math.sin(this.phase) * 0.08;
    const lungeTarget = this.flags & 4 ? 0.45 : 0.08 + Math.sin(this.phase * 0.5) * 0.04;
    this.lungeA += (lungeTarget - this.lungeA) * Math.min(1, dt * 14);
    m.rotation.x = this.lungeA;

    this.flashT -= dt;
    if (this.flashT > 0) this.mat.emissive.setRGB(0.6, 0.05, 0.05);
    else if (this.flags & 2) this.mat.emissive.setRGB(0.35 + Math.random() * 0.25, 0.12, 0);
    else this.mat.emissive.setRGB(0, 0, 0);
    return true;
  }
}

// ---- guns: origin = grip, barrel along -z ----
const GUN_SPECS = {
  pistol: { len: 0.2, body: 0x2b2b2e, h: 0.05 },
  shotgun: { len: 0.62, body: 0x4a3524, h: 0.06 },
  rifle: { len: 0.58, body: 0x1c1d20, h: 0.06, mag: true },
  magnum: { len: 0.28, body: 0x9aa0a8, h: 0.055 },
  lmg: { len: 0.7, body: 0x2a3326, h: 0.08, mag: true },
};

export function makeGun(key, upgraded = false) {
  if (GEAR && GEAR.guns[key]) return buildGun(GEAR.guns[key], upgraded);
  const s = GUN_SPECS[key] || GUN_SPECS.pistol;
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: s.body, emissive: upgraded ? 0x5a1a8a : 0x000000 });
  const metal = new THREE.MeshLambertMaterial({ color: 0x151515 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.045, s.h, s.len), bodyMat);
  body.position.set(0, 0.03, -s.len / 2 + 0.06);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, s.len * 0.5, 8), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.04, -s.len + 0.06 - s.len * 0.2);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), metal);
  grip.position.set(0, -0.04, 0.03);
  grip.rotation.x = 0.25;
  g.add(body, barrel, grip);
  if (s.mag) {
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.05), metal);
    mag.position.set(0, -0.04, -s.len * 0.35);
    g.add(mag);
  }
  if (upgraded) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, s.len * 0.8), new THREE.MeshBasicMaterial({ color: 0xc58bff }));
    strip.position.set(0, 0.03 + s.h / 2 + 0.006, -s.len / 2 + 0.06);
    g.add(strip);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.04, -s.len + 0.06 - s.len * 0.45);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

export function makeFlashlight() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.18, 10), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  body.rotation.x = Math.PI / 2;
  body.position.z = -0.06;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 12), new THREE.MeshBasicMaterial({ color: 0xfff4d0 }));
  lens.position.z = -0.152;
  lens.rotation.y = Math.PI;
  g.add(body, lens);
  return g;
}

// ---- teammate avatar: faces -z ----
const PLAYER_COLORS = [0x3fa7ff, 0xff8a3f, 0x5cff7a, 0xff4fd8];
export class AvatarView {
  constructor(scene, id, name, slot) {
    this.scene = scene;
    this.root = new THREE.Group();
    const col = PLAYER_COLORS[slot % PLAYER_COLORS.length];
    const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.15 });
    this.head = new THREE.Group();
    this.model = GEAR ? GEAR.survivor : null;
    if (this.model) {
      // animated survivor, uniform tinted in the player's colour; the model faces +z so turn it to -z
      this.body = cloneSkinned(this.model.root);
      this.body.scale.setScalar(this.model.scale);
      this.body.position.y = this.model.yOffset * this.model.scale;
      this.body.rotation.y = Math.PI;
      this.body.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        if (/swat$/i.test(o.material.name)) o.material.color.setHex(col).multiplyScalar(0.8);
      });
      this.root.add(this.body);
      this.mixer = new THREE.AnimationMixer(this.body);
      this.actions = {};
      for (const [k, clip] of Object.entries(this.model.clips)) if (clip) this.actions[k] = this.mixer.clipAction(clip);
      if (this.actions.death) {
        this.actions.death.setLoop(THREE.LoopOnce, 1);
        this.actions.death.clampWhenFinished = true;
      }
      this.current = null;
      this.play('idle', 0);
    } else {
      this.body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.75, 4, 8), mat);
      this.root.add(this.body);
    }
    const skull = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.26), mat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.02), new THREE.MeshBasicMaterial({ color: 0x9ff3ff }));
    visor.position.set(0, 0.02, -0.135);
    skull.visible = visor.visible = !this.model; // the survivor model has its own head
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(1.6, 9, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.rotation.x = Math.PI / 2;
    beam.position.z = -4.6;
    this.head.add(skull, visor, beam);
    scene.add(this.root, this.head);
    this.tag = makeLabel([name], { w: 256, h: 64, scale: 0.7, color: '#' + col.toString(16).padStart(6, '0') });
    scene.add(this.tag);
    this.gunKey = null;
    this.gun = null;
    this.x = this.tx = 0;
    this.y = this.ty = 1.6;
    this.z = this.tz = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.first = true;
    this.state = 'ok';
  }

  set(d) {
    this.tx = d.x; this.ty = d.y; this.tz = d.z;
    this.tyaw = d.yaw; this.tpitch = d.pitch;
    this.state = d.state;
    this.hand = Array.isArray(d.hand) ? d.hand : null;
    if (this.first) {
      this.x = d.x; this.y = d.y; this.z = d.z; this.yaw = d.yaw; this.pitch = d.pitch;
      this.first = false;
    }
    if (d.w !== this.gunKey) {
      if (this.gun) this.gun.parent.remove(this.gun);
      this.gunKey = d.w;
      this.gun = makeGun(d.w);
      this.scene.add(this.gun);
    }
  }

  play(name, fade = 0.25) {
    const a = this.actions[name];
    if (!a || a === this.current) return;
    a.reset().play();
    if (this.current) this.current.crossFadeTo(a, fade, false);
    this.current = a;
  }

  animate(dt, vx, vz) {
    if (this.state === 'down') this.play('death', 0.2);
    else {
      const speed = Math.hypot(vx, vz);
      if (speed < 0.4) this.play('idle');
      else {
        // split velocity into forward / sideways relative to where the player faces (-z at yaw 0)
        const f = vx * -Math.sin(this.yaw) + vz * -Math.cos(this.yaw);
        const r = vx * Math.cos(this.yaw) - vz * Math.sin(this.yaw);
        if (Math.abs(f) >= Math.abs(r)) this.play(f > 0 ? 'run' : 'back');
        else this.play(r > 0 ? 'right' : 'left');
        if (this.current) this.current.timeScale = Math.min(1.4, Math.max(0.6, speed / 4));
      }
    }
    this.mixer.update(dt);
  }

  update(dt) {
    const k = 1 - Math.exp(-dt * 14);
    const ox = this.x, oz = this.z;
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    this.z += (this.tz - this.z) * k;
    let da = (this.tyaw ?? 0) - this.yaw;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    this.yaw += da * k;
    this.pitch += ((this.tpitch ?? 0) - this.pitch) * k;

    const vis = this.state !== 'dead';
    this.root.visible = this.head.visible = this.tag.visible = vis;
    if (this.gun) this.gun.visible = vis && this.state === 'ok';
    const down = this.state === 'down';
    const headY = down ? 0.35 : Math.max(0.6, this.y);
    if (this.model) {
      this.root.position.set(this.x, 0, this.z);
      this.root.rotation.set(0, this.yaw, 0);
      if (vis) this.animate(dt, (this.x - ox) / Math.max(dt, 1e-4), (this.z - oz) / Math.max(dt, 1e-4));
    } else {
      this.root.position.set(this.x, down ? 0.3 : Math.max(0.6, headY - 0.75), this.z);
      this.root.rotation.set(down ? Math.PI / 2 : 0, this.yaw, 0, 'YXZ');
    }
    this.head.position.set(this.x, headY, this.z);
    this.head.rotation.set(down ? 0 : this.pitch, this.yaw, 0, 'YXZ');
    this.tag.position.set(this.x, headY + 0.45, this.z);

    if (this.gun) {
      if (this.hand) {
        this.gun.position.set(this.hand[0], this.hand[1], this.hand[2]);
        this.gun.quaternion.set(this.hand[3], this.hand[4], this.hand[5], this.hand[6]);
      } else {
        const off = new THREE.Vector3(0.2, -0.28, -0.35).applyEuler(this.head.rotation);
        this.gun.position.copy(this.head.position).add(off);
        this.gun.rotation.copy(this.head.rotation);
      }
    }
  }

  dispose() {
    this.scene.remove(this.root, this.head, this.tag);
    if (this.gun) this.scene.remove(this.gun);
  }
}
