// Client-side story visuals: objective beacon, pickups, interaction spot, props, and dialogue.
import * as THREE from 'three';
import { makeLabel } from './world.js';

function fuelCan() {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xb3261e, emissive: 0x3a0806 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.17), red);
  body.position.y = 0.19;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  handle.position.y = 0.42;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.12, 6), red);
  spout.position.set(0.11, 0.42, 0);
  spout.rotation.z = -0.6;
  g.add(body, handle, spout);
  return g;
}

function radio() {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.22), new THREE.MeshLambertMaterial({ color: 0x3b4a2e }));
  box.position.y = 0.14;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.14), new THREE.MeshBasicMaterial({ color: 0x9ff3ff }));
  face.position.set(-0.05, 0.16, 0.111);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.7, 4), new THREE.MeshLambertMaterial({ color: 0x888888 }));
  antenna.position.set(0.18, 0.62, 0);
  antenna.rotation.z = -0.25;
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3030 }));
  led.position.set(0.17, 0.2, 0.115);
  g.add(box, face, antenna, led);
  g.userData.blink = led;
  return g;
}

const PROPS = { radio, fuelcan: fuelCan };

export class StoryView {
  constructor(scene) {
    this.scene = scene;
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false };
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, 40, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd27a, opacity: 0.22, side: THREE.DoubleSide, ...add }));
    this.beam.visible = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), new THREE.MeshBasicMaterial({ color: 0x9ff3ff, opacity: 0.6, ...add }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.spotLabel = makeLabel([''], { w: 512, h: 96, scale: 1.4, color: '#9ff3ff' });
    this.spotLabel.visible = false;
    this.spotKey = '';
    scene.add(this.beam, this.ring, this.spotLabel);
    this.items = new Map();
    this.props = [];
  }

  setInit(init) {
    for (const p of this.props) this.scene.remove(p);
    this.props = [];
    for (const it of this.items.values()) this.scene.remove(it);
    this.items.clear();
    for (const p of (init && init.props) || []) {
      const make = PROPS[p.type];
      if (!make) continue;
      const o = make();
      o.position.set(p.x, p.y || 0, p.z);
      o.rotation.y = p.ry || 0;
      this.scene.add(o);
      this.props.push(o);
    }
  }

  update(st, t) {
    for (const p of this.props) if (p.userData.blink) p.userData.blink.visible = Math.sin(t * 6) > 0;
    const m = st && st.m;
    this.beam.visible = !!m;
    if (m) {
      this.beam.position.set(m[0], 20, m[1]);
      this.beam.material.opacity = 0.16 + Math.sin(t * 3) * 0.06;
    }
    const s = st && st.s;
    this.ring.visible = this.spotLabel.visible = !!s;
    if (s) {
      this.ring.position.set(s[0], 0.03, s[1]);
      this.ring.scale.setScalar(s[2] * (1 + Math.sin(t * 4) * 0.04));
      this.spotLabel.position.set(s[0], 2.1, s[1]);
      if (this.spotKey !== s[3]) {
        this.spotKey = s[3];
        this.spotLabel.userData.redraw([s[3]], '#9ff3ff');
      }
    }
    // pickups: sync to the host's list, spin and bob
    const seen = new Set();
    for (const [id, x, z] of (st && st.i) || []) {
      seen.add(id);
      let o = this.items.get(id);
      if (!o) {
        o = fuelCan();
        o.position.set(x, 0, z);
        this.scene.add(o);
        this.items.set(id, o);
      }
      o.rotation.y = t * 1.5 + id;
      o.position.y = 0.15 + Math.sin(t * 2.5 + id) * 0.08;
    }
    for (const [id, o] of this.items) {
      if (!seen.has(id)) {
        this.scene.remove(o);
        this.items.delete(id);
      }
    }
  }
}

/** Subtitles plus speech synthesis (when the browser has voices). */
export class Dialogue {
  constructor() {
    this.queue = [];
    this.current = null;
    this.t = 0;
    this.synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  }

  say(m) {
    this.queue.push(m);
  }

  clear() {
    this.queue.length = 0;
    this.current = null;
    if (this.synth) this.synth.cancel();
  }

  update(dt) {
    this.t -= dt;
    // wait for the voice to finish, but never let a stuck speech engine freeze the subtitles
    if (this.current && this.t <= 0 && (!(this.synth && this.synth.speaking) || this.t < -4)) this.current = null;
    if (!this.current && this.queue.length) {
      const m = this.queue.shift();
      this.current = m;
      this.t = Math.max(2.5, m.text.length * 0.065);
      if (this.synth) {
        try {
          const u = new SpeechSynthesisUtterance(m.text);
          u.pitch = m.pitch || 1;
          u.rate = m.rate || 1;
          const voices = this.synth.getVoices().filter((v) => /^en/i.test(v.lang));
          if (voices.length) u.voice = voices[(m.who || '').length % voices.length];
          this.synth.speak(u);
        } catch {
          /* subtitles still show */
        }
      }
    }
    return this.current;
  }
}
