// Client: rendering, local player (desktop / gamepad / WebXR), weapons, interaction, HUD.
import * as THREE from 'three';
import { WEAPONS, BUYS, CFG, LIGHTS } from './config.js';
import { collideCircle } from './nav.js';
import { buildWorld } from './world.js';
import { ZombieView, AvatarView, makeGun, makeFlashlight } from './models.js';
import { ModelZombieView } from './zombieModels.js';
import { Fx } from './fx.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';
import { StoryView, Dialogue } from './storyView.js';

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Game {
  constructor(net, { container, assets }) {
    this.net = net;
    this.assets = assets; // animated zombie models, or null for the box fallback
    this.myId = net.myId;

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.setSize(innerWidth, innerHeight);
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local-floor');
    if (r.xr.setFoveation) r.xr.setFoveation(1);
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 250);
    this.camera.position.set(0, 1.65, 0);
    this.rig = new THREE.Group();
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    this.world = buildWorld(this.scene);
    // mount the actual gun model on each wall-buy board
    for (const b of Object.values(BUYS)) {
      if (b.kind !== 'wall') continue;
      const g = makeGun(b.weapon);
      g.scale.setScalar(1.4);
      g.position.set(b.wall.x + Math.sin(b.wall.ry) * 0.08, 1.76, b.wall.z + Math.cos(b.wall.ry) * 0.08);
      g.rotation.y = b.wall.ry + Math.PI / 2;
      this.scene.add(g);
    }
    this.fx = new Fx(this.scene);
    this.storyView = new StoryView(this.scene);
    this.dialogue = new Dialogue();
    this.story = null; // live objective state from the host's snapshot
    this.storyInit = null; // episode info (title, props) when playing story mode
    this.storyEnd = null;
    this.storyHoldT = 0;
    this.sub = null;
    this.listener = new THREE.AudioListener();
    this.camera.add(this.listener);
    this.sfx = new Sfx(this.listener);
    this.hud = new Hud(this.camera);

    this.spot = new THREE.SpotLight(0xfff2d0, 45, 32, 0.42, 0.5, 1.2);
    this.spot.target.position.set(0, 0, -1);
    this.spot.add(this.spot.target);
    this.flashModel = makeFlashlight();
    this.gunHolder = new THREE.Group();
    this.gunHolder.add(this.hud.gunAmmo.mesh);

    this.yaw = 0;
    this.pitch = 0;
    this.me = { hp: 100, state: 'ok', scrap: CFG.startScrap, kills: 0, bleed: 0 };
    this.phase = 'lobby';
    this.wave = 0;
    this.timer = 0;
    this.left = 0;
    this.fuels = [100, 100, 100, 100];
    this.zviews = new Map();
    this.avatars = new Map();
    this.slots = new Map();
    this.over = null;
    this.prompt = '';
    this.keys = new Set();
    this.mouseDown = false;
    this.wheel = 0;
    this.locked = false;
    this.usingPad = false;
    this.inXR = false;
    this.prev = {};
    this.reviveT = 0;
    this.buyCool = 0;
    this.poseT = 0;
    this.kick = 0;
    this.raycaster = new THREE.Raycaster();
    this._head = new THREE.Vector3();
    this._targets = [];
    this.clock = new THREE.Clock();

    this.resetInventory();
    this.attachDesktop();
    this.setupInput();
    this.setupXR();
    addEventListener('resize', () => this.resize());
    r.setAnimationLoop(() => this.frame());
  }

  // ---------- setup ----------
  attachDesktop() {
    this.camera.add(this.gunHolder);
    this.gunHolder.position.set(0.24, -0.25, -0.46);
    this.gunHolder.rotation.set(0, 0, 0);
    this.camera.add(this.spot);
    this.spot.position.set(0.15, -0.1, 0);
    this.flashModel.removeFromParent();
    this.hud.wrist.mesh.removeFromParent();
    this.hud.gunAmmo.mesh.visible = false;
    this.rightCtrl = this.leftCtrl = null;
  }

  attachXR() {
    const right = this.ctrls.find((c) => c.userData.hand === 'right') || this.ctrls[0];
    const left = this.ctrls.find((c) => c.userData.hand === 'left') || this.ctrls.find((c) => c !== right);
    right.add(this.gunHolder);
    this.gunHolder.position.set(0, -0.01, 0.04);
    this.gunHolder.rotation.set(0, 0, 0);
    if (left) {
      left.add(this.flashModel);
      this.flashModel.add(this.spot);
      this.spot.position.set(0, 0, -0.16);
      left.add(this.hud.wrist.mesh);
    }
    this.hud.gunAmmo.mesh.visible = true;
    this.rightCtrl = right;
    this.leftCtrl = left || null;
  }

  setupXR() {
    const xr = this.renderer.xr;
    this.ctrls = [0, 1].map((i) => {
      const c = xr.getController(i);
      this.rig.add(c);
      c.addEventListener('connected', (e) => {
        c.userData.src = e.data;
        c.userData.hand = e.data.handedness;
        if (xr.isPresenting) this.attachXR();
      });
      c.addEventListener('disconnected', () => {
        c.userData.src = null;
        c.userData.hand = null;
      });
      return c;
    });
    xr.addEventListener('sessionstart', () => {
      this.inXR = true;
      this.attachXR();
      document.body.classList.add('in-xr');
      this.sfx.resume();
    });
    xr.addEventListener('sessionend', () => {
      this.inXR = false;
      this.attachDesktop();
      this.camera.position.set(0, 1.65, 0);
      this.yaw = this.rig.rotation.y;
      document.body.classList.remove('in-xr');
    });
  }

  async enterVR() {
    this.sfx.resume();
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    await this.renderer.xr.setSession(session);
  }

  setupInput() {
    const el = this.renderer.domElement;
    const clickEl = document.getElementById('h-click');
    const lock = () => {
      this.sfx.resume();
      if (!this.inXR && el.requestPointerLock) el.requestPointerLock();
    };
    clickEl.addEventListener('click', lock);
    el.addEventListener('click', lock);
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      clickEl.classList.toggle('hidden', this.locked || this.usingPad);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022, -1.45, 1.45);
    });
    document.addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) this.mouseDown = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    document.addEventListener('wheel', () => {
      if (this.locked) this.wheel++;
    });
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }

  // ---------- per frame ----------
  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    for (const m of this.net.poll()) this.onMsg(m);
    if (this.fatalShown) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const c = this.readControls(dt);
    this.updatePlayer(dt, c);
    this.updateWeapon(dt, c);
    this.updateInteract(dt, c);
    if (c.startP && this.net.isHost) {
      if (this.phase === 'lobby') this.net.send({ t: 'start' });
      else if (['over', 'failed', 'complete'].includes(this.phase)) this.net.send({ t: 'restart' });
    }
    this.updateZombies(dt);
    for (const a of this.avatars.values()) a.update(dt);
    this.world.update(dt, t, this.fuels);
    this.storyView.update(this.story, t);
    this.sub = this.dialogue.update(dt);
    this.fx.update(dt);
    this.sendPose(dt);
    this.hud.update(dt, this.hudState(), this.inXR);
    this.renderer.render(this.scene, this.camera);
  }

  headPos() {
    this.rig.updateMatrixWorld(true);
    return this.camera.getWorldPosition(this._head);
  }

  readControls(dt) {
    const c = { mx: 0, mz: 0, sprint: false, fire: false, reload: false, swap: false, interact: false, start: false, turn: 0 };
    if (this.inXR) {
      for (const ctl of this.ctrls) {
        const gp = ctl.userData.src && ctl.userData.src.gamepad;
        if (!gp) continue;
        const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
        const ax = gp.axes;
        if (ctl === this.rightCtrl) {
          c.fire = c.fire || b(0);
          c.reload = c.reload || b(4);
          c.start = c.start || b(4);
          c.swap = c.swap || b(5);
          c.turn = ax[2] || 0;
        } else {
          c.mx = ax[2] || 0;
          c.mz = -(ax[3] || 0);
          c.sprint = c.sprint || b(3);
          c.interact = c.interact || b(4) || b(0);
        }
      }
    } else {
      const k = this.keys;
      c.mz = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      c.mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      c.sprint = k.has('ShiftLeft') || k.has('ShiftRight');
      c.fire = this.mouseDown;
      c.reload = k.has('KeyR');
      c.swap = k.has('KeyQ') || k.has('Digit1') || k.has('Digit2') || this.wheel > 0;
      c.interact = k.has('KeyE') || k.has('KeyF');
      c.start = k.has('Enter');
      this.wheel = 0;
      if (k.size || this.mouseDown) this.usingPad = false;
      // standard gamepad (Xbox / PlayStation controller) for desktop players
      const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
      const gp = pads.find((g) => g && g.connected && g.mapping === 'standard');
      if (gp) {
        const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
        const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
        const lx = dz(gp.axes[0]), ly = dz(gp.axes[1]), rx = dz(gp.axes[2]), ry = dz(gp.axes[3]);
        if (lx || ly || rx || ry || gp.buttons.some((x) => x.pressed)) {
          if (!this.usingPad) document.getElementById('h-click').classList.add('hidden');
          this.usingPad = true;
          this.sfx.resume();
        }
        c.mx += lx;
        c.mz -= ly;
        this.yaw -= rx * 2.6 * dt;
        this.pitch = clamp(this.pitch - ry * 2.0 * dt, -1.45, 1.45);
        c.fire = c.fire || b(7);
        c.reload = c.reload || b(2);
        c.swap = c.swap || b(3);
        c.interact = c.interact || b(0);
        c.sprint = c.sprint || b(10) || b(4);
        c.start = c.start || b(9);
      }
    }
    const edge = (n) => {
      const p = !this.prev[n] && c[n];
      this.prev[n] = c[n];
      return p;
    };
    c.fireP = edge('fire');
    c.reloadP = edge('reload');
    c.swapP = edge('swap');
    c.interactP = edge('interact');
    c.startP = edge('start');
    const turnOn = Math.abs(c.turn) > 0.7;
    c.turnP = turnOn && !this.prev.turnOn ? Math.sign(c.turn) : 0;
    this.prev.turnOn = turnOn;
    return c;
  }

  updatePlayer(dt, c) {
    if (!this.inXR) {
      this.rig.rotation.y = this.yaw;
      const eye = this.me.state === 'down' ? 0.45 : this.me.state === 'dead' ? 2.4 : 1.65;
      this.camera.position.set(0, eye, 0);
      this.camera.rotation.set(this.pitch, 0, 0);
      this.kick = Math.max(0, this.kick - dt * 0.6);
      this.gunHolder.position.z = -0.46 + this.kick;
      this.gunHolder.rotation.x = this.kick * 3;
      this.gunHolder.visible = this.me.state === 'ok';
    }
    if (this.inXR && c.turnP) {
      const head = this.headPos();
      const hx = head.x, hz = head.z;
      const a = (-c.turnP * Math.PI) / 4;
      this.rig.rotation.y += a;
      const dx = this.rig.position.x - hx, dz = this.rig.position.z - hz;
      const cs = Math.cos(a), sn = Math.sin(a);
      this.rig.position.x = hx + dx * cs + dz * sn;
      this.rig.position.z = hz - dx * sn + dz * cs;
    }
    const head = this.headPos();
    const hx = head.x, hz = head.z;
    let vx = 0, vz = 0;
    if (this.me.state === 'ok') {
      let yaw = this.yaw;
      if (this.inXR) {
        this.camera.getWorldDirection(tmpV);
        yaw = Math.atan2(-tmpV.x, -tmpV.z);
      }
      const len = Math.hypot(c.mx, c.mz);
      if (len > 0.05) {
        const s = Math.max(1, len);
        const mx = c.mx / s, mz = c.mz / s;
        const sp = (c.sprint ? 5.4 : 3.6) * (this.inXR ? 0.85 : 1);
        vx = (-Math.sin(yaw) * mz + Math.cos(yaw) * mx) * sp;
        vz = (-Math.cos(yaw) * mz - Math.sin(yaw) * mx) * sp;
      }
    }
    const [nx, nz] = collideCircle(hx + vx * dt, hz + vz * dt, 0.3);
    this.rig.position.x += nx - hx;
    this.rig.position.z += nz - hz;
  }

  place(x, z) {
    const head = this.headPos();
    this.rig.position.x += x - head.x;
    this.rig.position.z += z - head.z;
  }

  // ---------- weapons ----------
  resetInventory() {
    const p = WEAPONS.pistol;
    this.inv = [{ key: 'pistol', mag: p.mag, reserve: p.reserve, up: false }];
    this.cur = 0;
    this.reloadT = 0;
    this.cool = 0;
    this.refreshGun();
  }

  magSize(w) {
    return Math.round(WEAPONS[w.key].mag * (w.up ? 1.5 : 1));
  }

  maxReserve(w) {
    return Math.round(WEAPONS[w.key].reserve * (w.up ? 1.5 : 1));
  }

  refreshGun() {
    if (this.gunModel) this.gunHolder.remove(this.gunModel);
    const w = this.inv[this.cur];
    this.gunModel = makeGun(w.key, w.up);
    this.gunHolder.add(this.gunModel);
  }

  startReload() {
    const w = this.inv[this.cur];
    if (this.reloadT > 0 || w.mag >= this.magSize(w) || w.reserve <= 0) return;
    this.reloadT = WEAPONS[w.key].reload;
    this.sfx.play('reload', { vol: 0.7 });
  }

  updateWeapon(dt, c) {
    const w = this.inv[this.cur], def = WEAPONS[w.key];
    this.cool -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const take = Math.min(this.magSize(w) - w.mag, w.reserve);
        w.mag += take;
        w.reserve -= take;
      }
    }
    const can = this.me.state === 'ok' && this.phase !== 'over' && (this.inXR || this.locked || this.usingPad);
    if (!can) return;
    if (c.swapP && this.inv.length > 1) {
      this.cur = (this.cur + 1) % this.inv.length;
      this.reloadT = 0;
      this.cool = 0.25;
      this.refreshGun();
      return;
    }
    if (c.reloadP && this.phase !== 'lobby') this.startReload();
    const trig = def.auto ? c.fire : c.fireP;
    if (trig && this.cool <= 0 && this.reloadT <= 0) {
      if (w.mag > 0) this.shoot(w, def);
      else {
        this.sfx.play('dry', { vol: 0.8 });
        this.cool = 0.3;
        this.startReload();
      }
    }
  }

  targets() {
    const t = this._targets;
    t.length = 0;
    for (const s of this.world.solids) t.push(s);
    for (const zv of this.zviews.values()) if (zv.dying < 0) t.push(zv.hitTarget);
    return t;
  }

  shoot(w, def) {
    w.mag--;
    this.cool = def.rate;
    const mpos = new THREE.Vector3();
    this.gunModel.userData.muzzle.getWorldPosition(mpos);
    const origin = new THREE.Vector3(), dir = new THREE.Vector3();
    if (this.inXR) {
      origin.copy(mpos);
      this.gunHolder.getWorldQuaternion(tmpQ);
      dir.set(0, 0, -1).applyQuaternion(tmpQ);
    } else {
      this.camera.getWorldPosition(origin);
      this.camera.getWorldDirection(dir);
    }
    const targets = this.targets();
    const dmg = def.dmg * (w.up ? 2 : 1);
    const hits = new Map();
    let firstEnd = null;
    const d = new THREE.Vector3();
    for (let i = 0; i < def.pellets; i++) {
      d.copy(dir);
      d.x += (Math.random() - 0.5) * 2 * def.spread;
      d.y += (Math.random() - 0.5) * 2 * def.spread;
      d.z += (Math.random() - 0.5) * 2 * def.spread;
      d.normalize();
      this.raycaster.set(origin, d);
      this.raycaster.far = 90;
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      const end = hit ? hit.point.clone() : origin.clone().addScaledVector(d, 60);
      if (hit && hit.object.userData.zid != null) {
        const zid = hit.object.userData.zid;
        const zv = this.zviews.get(zid);
        const head = (hit.point.y - zv.mesh.position.y) / zv.scale > zv.headY;
        const h = hits.get(zid) || { dmg: 0, head: false };
        h.dmg += dmg * (head ? 2 : 1);
        h.head = h.head || head;
        hits.set(zid, h);
        zv.hitFlash();
        this.fx.burst(hit.point, 'blood', head ? 10 : 5);
      } else if (hit) this.fx.burst(hit.point, 'spark', 4);
      if (i < 3) this.fx.tracer(mpos, end);
      if (!firstEnd) firstEnd = end;
    }
    for (const [id, h] of hits) this.net.send({ t: 'hit', id, dmg: Math.round(h.dmg), head: h.head });
    if (hits.size) {
      this.hud.hitmark(false);
      this.sfx.play('hit', { vol: 0.5 });
    }
    this.fx.muzzle(mpos);
    this.sfx.play(w.key, { vol: 0.55, rate: 0.95 + Math.random() * 0.1 });
    this.net.send({ t: 'shot', o: [r2(mpos.x), r2(mpos.y), r2(mpos.z)], d: [r2(firstEnd.x), r2(firstEnd.y), r2(firstEnd.z)], w: w.key });
    this.kick = def.kick;
    this.haptic(this.rightCtrl, 0.7, 40);
  }

  haptic(ctrl, v, ms) {
    const h = ctrl && ctrl.userData.src && ctrl.userData.src.gamepad && ctrl.userData.src.gamepad.hapticActuators;
    if (h && h[0] && h[0].pulse) h[0].pulse(v, ms);
  }

  // ---------- buying / reviving ----------
  updateInteract(dt, c) {
    this.buyCool -= dt;
    this.prompt = '';
    if (this.me.state !== 'ok' || this.phase === 'over') {
      this.reviveT = 0;
      return;
    }
    const head = this.headPos();
    const K = this.inXR ? 'X' : this.usingPad ? 'A' : 'E';

    for (const [id, a] of this.avatars) {
      if (a.state !== 'down' || Math.hypot(a.x - head.x, a.z - head.z) > 2.2) continue;
      if (c.interact) {
        this.reviveT += dt;
        this.prompt = `Reviving ${a.name}... ${Math.min(100, Math.round((this.reviveT / CFG.reviveTime) * 100))}%`;
        if (this.reviveT >= CFG.reviveTime) {
          this.net.send({ t: 'revive', target: id });
          this.reviveT = 0;
        }
      } else {
        this.reviveT = 0;
        this.prompt = `Hold [${K}] to revive ${a.name}`;
      }
      return;
    }
    this.reviveT = 0;

    // story interaction spot takes priority over buy stations
    const sp = this.story && this.story.s;
    if (sp && Math.hypot(sp[0] - head.x, sp[1] - head.z) < sp[2]) {
      if (c.interact && this.storyHoldT >= 0) {
        this.storyHoldT += dt;
        this.prompt = `${sp[3]}... ${Math.min(100, Math.round((this.storyHoldT / sp[4]) * 100))}%`;
        if (this.storyHoldT >= sp[4]) {
          this.net.send({ t: 'story-interact' });
          this.storyHoldT = -1; // must release before holding again
        }
      } else {
        if (!c.interact) this.storyHoldT = 0;
        this.prompt = `Hold [${K}]: ${sp[3]}`;
      }
      return;
    }
    if (!c.interact) this.storyHoldT = 0;

    let best = null, bd = Infinity;
    for (const [key, b] of Object.entries(BUYS)) {
      const d = Math.hypot(b.x - head.x, b.z - head.z);
      if (d < b.r && d < bd) {
        bd = d;
        best = [key, b];
      }
    }
    if (!best) return;
    const [key, b] = best;
    const w = this.inv[this.cur];
    let label = '', req = null, cost = b.cost;
    if (b.kind === 'wall') {
      const own = this.inv.find((x) => x.key === b.weapon);
      const nm = WEAPONS[b.weapon].name;
      if (own) {
        cost = b.ammo;
        if (own.reserve >= this.maxReserve(own)) label = `${nm} ammo is full`;
        else {
          label = `[${K}] ${nm} ammo — ${b.ammo}`;
          req = { key, ammo: true };
        }
      } else {
        label = `[${K}] Buy ${nm} — ${b.cost}`;
        req = { key };
      }
    } else if (b.kind === 'crate') {
      label = `[${K}] Salvage Crate: random weapon — ${b.cost}`;
      req = { key, have: this.inv.map((x) => x.key) };
    } else if (b.kind === 'bench') {
      const nm = WEAPONS[w.key].name;
      if (w.up) label = `${nm} is already upgraded`;
      else {
        label = `[${K}] Upgrade ${nm} — ${b.cost}`;
        req = { key };
      }
    } else if (b.kind === 'gen') {
      if (this.fuels[b.light] > 95) label = 'Light is fully fueled';
      else {
        label = `[${K}] Refuel light — ${b.cost}`;
        req = { key };
      }
    }
    this.prompt = label + (req && this.me.scrap < cost ? '  (not enough scrap)' : '');
    if (req && c.interactP && this.buyCool <= 0) {
      this.buyCool = 0.5;
      this.net.send({ t: 'buy', ...req });
    }
  }

  onGrant(m) {
    this.sfx.play('buy', { vol: 0.7 });
    if (m.weapon) {
      const def = WEAPONS[m.weapon];
      const have = this.inv.findIndex((x) => x.key === m.weapon);
      if (have >= 0) {
        const x = this.inv[have];
        x.mag = this.magSize(x);
        x.reserve = this.maxReserve(x);
        this.cur = have;
      } else {
        const fresh = { key: m.weapon, mag: def.mag, reserve: def.reserve, up: false };
        if (this.inv.length < 2) {
          this.inv.push(fresh);
          this.cur = this.inv.length - 1;
        } else this.inv[this.cur] = fresh;
      }
      this.hud.flash(m.key === 'crate' ? `Salvage: ${def.name}!` : def.name, 2);
    }
    if (m.ammo) {
      const x = this.inv.find((i) => i.key === m.ammo);
      if (x) x.reserve = this.maxReserve(x);
      this.hud.flash('Ammo refilled', 1.5);
    }
    if (m.upgrade) {
      const x = this.inv[this.cur];
      x.up = true;
      x.mag = this.magSize(x);
      x.reserve = this.maxReserve(x);
      this.hud.flash(`${WEAPONS[x.key].name} upgraded ★`, 2.5);
    }
    this.reloadT = 0;
    this.refreshGun();
  }

  // ---------- network ----------
  onMsg(m) {
    switch (m.t) {
      case 'welcome':
        this.myId = m.id;
        this.place(m.x, m.z);
        this.storyInit = m.story || null;
        this.storyView.setInit(this.storyInit);
        break;
      case 'snap':
        this.onSnap(m);
        break;
      case 'respawn':
        this.place(m.x, m.z);
        for (const w of this.inv) {
          w.mag = this.magSize(w);
          w.reserve = this.maxReserve(w);
        }
        break;
      case 'reset':
        this.resetInventory();
        this.over = null;
        this.storyEnd = null;
        this.dialogue.clear();
        if (m.story) {
          this.storyInit = m.story;
          this.storyView.setInit(m.story);
        }
        for (const zv of this.zviews.values()) zv.die();
        break;
      case 'shot': {
        const o = new THREE.Vector3().fromArray(m.o);
        this.fx.tracer(o, tmpV2.fromArray(m.d));
        this.sfx.play(m.w, { pos: o, vol: 0.5 });
        break;
      }
      case 'zdie': {
        const zv = this.zviews.get(m.id);
        if (zv) zv.die();
        const pos = new THREE.Vector3(m.x, 1.2, m.z);
        this.sfx.play('zdie', { pos, rate: 0.9 + Math.random() * 0.2 });
        if (m.by === this.myId) {
          this.hud.hitmark(true);
          this.sfx.play('kill', { vol: 0.45 });
        }
        if (!m.by) this.fx.burst(pos, 'fire', 8);
        break;
      }
      case 'hurt':
        if (m.id === this.myId) {
          this.hud.hurt();
          this.sfx.play('hurt', { vol: 0.9 });
          this.haptic(this.leftCtrl, 1, 120);
          this.haptic(this.rightCtrl, 1, 120);
        }
        break;
      case 'down':
        if (m.id === this.myId) {
          this.sfx.play('down');
          this.hud.flash("YOU'RE DOWN!", 3);
        }
        break;
      case 'revived':
        if (m.id === this.myId) this.hud.flash('Revived!', 2);
        break;
      case 'grant':
        this.onGrant(m);
        break;
      case 'deny':
        this.sfx.play('deny', { vol: 0.6 });
        this.hud.flash(m.why || 'Not enough scrap', 1.5);
        break;
      case 'wave':
        this.sfx.play('wave', { vol: 0.9 });
        this.hud.flash(m.brutes ? `WAVE ${m.n} — BRUTES INCOMING` : `WAVE ${m.n}`, 3.5);
        break;
      case 'cleared':
        this.sfx.play('cleared', { vol: 0.8 });
        this.hud.flash(`WAVE ${m.n} SURVIVED`, 3);
        break;
      case 'msg':
        this.hud.flash(m.text, 2.5);
        break;
      case 'smash': {
        const l = LIGHTS[m.light];
        const p = new THREE.Vector3(l.x, 4.1, l.z);
        this.sfx.play('smash', { pos: p });
        this.fx.burst(p, 'spark', 16);
        break;
      }
      case 'lightout':
        this.hud.flash(`Light ${m.light + 1} ran out of fuel!`, 2.5);
        break;
      case 'refuel': {
        const l = LIGHTS[m.light];
        this.sfx.play('buy', { pos: new THREE.Vector3(l.x, 1, l.z), vol: 0.6 });
        break;
      }
      case 'over':
        this.over = { wave: m.wave, stats: m.stats };
        this.sfx.play('down');
        break;
      case 'objective':
        this.sfx.play('buy', { vol: 0.35, rate: 0.75 });
        this.hud.flash(m.text, 2.5);
        break;
      case 'say':
        this.dialogue.say(m);
        break;
      case 'pickup':
        this.sfx.play('buy', { vol: 0.6 });
        this.hud.flash(`Picked up ${m.label}`, 1.5);
        break;
      case 'failed':
        this.sfx.play('down');
        this.dialogue.clear();
        this.hud.flash('MISSION FAILED', 3);
        break;
      case 'complete':
        this.sfx.play('cleared');
        this.storyEnd = m;
        this.hud.flash('EPISODE COMPLETE', 4);
        break;
      case 'full':
        this.fatal('That room is full (4 players max).');
        break;
      case 'disconnected':
        this.fatal('Lost connection to the host.');
        break;
    }
  }

  fatal(text) {
    this.fatalShown = true;
    document.getElementById('h-fatal-text').textContent = text;
    document.getElementById('h-fatal').classList.remove('hidden');
    const s = this.renderer.xr.getSession();
    if (s) s.end();
    if (document.exitPointerLock) document.exitPointerLock();
  }

  onSnap(s) {
    this.phase = s.ph;
    this.wave = s.wv;
    this.timer = s.tm;
    this.left = s.left;
    this.fuels = s.l;
    this.story = s.st || null;
    const seen = new Set();
    for (const a of s.p) {
      const [id, name, x, y, z, yaw, pitch, hp, state, scrap, kills, w, , hand, bleed] = a;
      if (id === this.myId) {
        Object.assign(this.me, { hp, state, scrap, kills, bleed });
        continue;
      }
      seen.add(id);
      let av = this.avatars.get(id);
      if (!av) {
        if (!this.slots.has(id)) this.slots.set(id, this.slots.size + 1);
        av = new AvatarView(this.scene, id, name, this.slots.get(id));
        av.name = name;
        this.avatars.set(id, av);
      }
      av.set({ x, y, z, yaw, pitch, state, w, hand });
      av.hp = hp;
      av.bleed = bleed;
    }
    for (const [id, av] of this.avatars) {
      if (!seen.has(id)) {
        av.dispose();
        this.avatars.delete(id);
      }
    }
    const alive = new Set();
    for (const [id, x, z, ry, type, flags] of s.z) {
      alive.add(id);
      let zv = this.zviews.get(id);
      if (!zv) {
        zv = this.assets
          ? new ModelZombieView(this.scene, id, type, !!(flags & 1), this.assets)
          : new ZombieView(this.scene, id, type, !!(flags & 1));
        this.zviews.set(id, zv);
      }
      if (zv.dying < 0) zv.setTarget(x, z, ry, flags);
    }
    for (const [id, zv] of this.zviews) if (!alive.has(id)) zv.die();
  }

  updateZombies(dt) {
    const head = this.headPos();
    const hx = head.x, hz = head.z;
    for (const [id, zv] of this.zviews) {
      if (!zv.update(dt)) {
        this.zviews.delete(id);
        continue;
      }
      if (zv.dying >= 0 || zv.flags & 1) continue;
      zv.groanT -= dt;
      if (zv.groanT <= 0) {
        zv.groanT = 4 + Math.random() * 8;
        if (Math.hypot(zv.x - hx, zv.z - hz) < 22) this.sfx.groan(new THREE.Vector3(zv.x, 1.6 * zv.scale, zv.z));
      }
    }
  }

  sendPose(dt) {
    this.poseT -= dt;
    if (this.poseT > 0) return;
    this.poseT = 0.05;
    const h = this.headPos();
    this.camera.getWorldDirection(tmpV2);
    const msg = {
      t: 'pose',
      p: [r2(h.x), r2(h.y), r2(h.z)],
      yaw: r2(Math.atan2(-tmpV2.x, -tmpV2.z)),
      pitch: r2(Math.asin(clamp(tmpV2.y, -1, 1))),
      w: this.inv[this.cur].key,
      vr: this.inXR ? 1 : 0,
    };
    if (this.inXR) {
      this.gunHolder.getWorldPosition(tmpV);
      this.gunHolder.getWorldQuaternion(tmpQ);
      msg.h = [r2(tmpV.x), r2(tmpV.y), r2(tmpV.z), r2(tmpQ.x), r2(tmpQ.y), r2(tmpQ.z), r2(tmpQ.w)];
    }
    this.net.send(msg);
  }

  storyHud() {
    const init = this.storyInit;
    if (!init) return null;
    const st = this.story;
    let dist = null;
    if (st && st.m) {
      const h = this.headPos();
      dist = Math.round(Math.hypot(st.m[0] - h.x, st.m[1] - h.z));
    }
    return {
      number: init.number, title: init.title,
      objective: st ? st.o : '', progress: st ? st.p : '', dist,
      next: this.storyEnd ? this.storyEnd.next : null,
    };
  }

  hudState() {
    const w = this.inv[this.cur];
    return {
      phase: this.phase, wave: this.wave, timer: this.timer, left: this.left,
      hp: this.me.hp, state: this.me.state, bleed: this.me.bleed, scrap: this.me.scrap,
      weapon: WEAPONS[w.key].name, upgraded: w.up, mag: w.mag, reserve: w.reserve,
      reloading: this.reloadT > 0, prompt: this.prompt || '',
      team: [...this.avatars.values()].map((a) => ({ name: a.name, hp: a.hp, state: a.state, bleed: a.bleed })),
      code: this.net.code || '', isHost: this.net.isHost,
      story: this.storyHud(),
      sub: this.sub,
      over: this.phase === 'over' ? this.over : null,
    };
  }
}
