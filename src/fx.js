// Tracers, particles and muzzle flash. Everything is pooled so nothing allocates mid-fight.
import * as THREE from 'three';
import { canvasTexture } from './world.js';

const dot = () =>
  canvasTexture(64, 64, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  });

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    for (let i = 0; i < 24; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0 }));
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, life: 0 });
    }
    this.ti = 0;
    const tex = dot();
    this.parts = [];
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.NormalBlending }));
      s.visible = false;
      scene.add(s);
      this.parts.push({ s, v: new THREE.Vector3(), life: 0, max: 1, grav: 0 });
    }
    this.pi = 0;
    // one persistent light so the shader light count never changes
    this.flash = new THREE.PointLight(0xffc070, 0, 6, 2);
    scene.add(this.flash);
    this.flashT = 0;
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffd080, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flashSprite.visible = false;
    scene.add(this.flashSprite);
  }

  tracer(a, b) {
    const t = this.tracers[this.ti++ % this.tracers.length];
    const p = t.line.geometry.attributes.position;
    p.setXYZ(0, a.x, a.y, a.z);
    p.setXYZ(1, b.x, b.y, b.z);
    p.needsUpdate = true;
    t.line.visible = true;
    t.life = 0.07;
  }

  burst(pos, kind, n = 8) {
    const col = kind === 'blood' ? 0x8a0f0f : kind === 'fire' ? 0xff7a2a : kind === 'dust' ? 0x777066 : 0xffd27a;
    for (let i = 0; i < n; i++) {
      const p = this.parts[this.pi++ % this.parts.length];
      p.s.visible = true;
      p.s.position.copy(pos);
      p.s.material.color.setHex(col);
      const sz = kind === 'blood' ? 0.12 : kind === 'dust' ? 0.25 : 0.06;
      p.s.scale.setScalar(sz * (0.6 + Math.random() * 0.8));
      p.v.set((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
      p.max = p.life = kind === 'dust' ? 0.8 : 0.4 + Math.random() * 0.3;
      p.grav = kind === 'dust' ? -0.5 : 9;
    }
  }

  muzzle(pos) {
    this.flash.position.copy(pos);
    this.flash.intensity = 6;
    this.flashSprite.position.copy(pos);
    this.flashSprite.scale.setScalar(0.18 + Math.random() * 0.08);
    this.flashSprite.visible = true;
    this.flashT = 0.05;
  }

  update(dt) {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / 0.07) * 0.9;
      if (t.life <= 0) t.line.visible = false;
    }
    for (const p of this.parts) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.v.y -= p.grav * dt;
      p.s.position.addScaledVector(p.v, dt);
      p.s.material.opacity = Math.max(0, p.life / p.max);
      if (p.life <= 0) p.s.visible = false;
    }
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flash.intensity = 0;
        this.flashSprite.visible = false;
      }
    }
  }
}
