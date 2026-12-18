// Story mode director. Runs an episode (plain JSON, see public/episodes/README.md) on the host.
// Pure JS: no DOM / three.js, so it runs in the Node smoke test too.
//
// An episode is a list of steps. Each step shows an objective, runs `onStart` actions, fires
// `timeline` actions at given seconds, and advances when its `complete` condition is met.

import { SPAWNS, PLAYER_SPAWNS } from './config.js';

const TYPES = { walker: 0, runner: 1, brute: 2 };

function pickWeighted(weights) {
  const entries = Object.entries(weights || { walker: 1 });
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = Math.random() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r <= 0) return TYPES[k] ?? 0;
  }
  return TYPES[entries[0][0]] ?? 0;
}

export class Director {
  constructor(server, episode) {
    this.s = server;
    this.ep = episode;
    this.cast = episode.cast || {};
    this.checkpoint = 0;
    this.cpLights = null;
    this.reset();
  }

  /** Static episode info every client needs once (props, title). */
  init() {
    return { id: this.ep.id, number: this.ep.number, title: this.ep.title, props: this.ep.props || [] };
  }

  reset() {
    this.stepIdx = -1;
    this.step = null;
    this.done = false;
    this.checkpoint = 0;
    this.cpLights = null;
    this.clearStepState();
  }

  clearStepState() {
    this.t = 0;
    this.timeline = [];
    this.queue = []; // pending spawns: {type, hp, x?, z?}
    this.queueT = 0;
    this.horde = null;
    this.items = [];
    this.spot = null;
    this.marker = null;
    this.objective = '';
    this.progress = '';
    this.killed = 0;
    this.collected = 0;
  }

  level() {
    return (this.step && this.step.level) || this.ep.level || 1;
  }

  begin() {
    this.goto(0);
  }

  goto(i) {
    const st = this.ep.steps[i];
    this.stepIdx = i;
    if (!st) return this.finish();
    this.step = st;
    this.clearStepState();
    if (st.checkpoint || i === 0) {
      this.checkpoint = i;
      this.cpLights = this.s.lights.map((l) => l.fuel);
    }
    this.objective = st.objective || '';
    this.marker = st.marker || null;
    this.timeline = [...(st.timeline || [])].sort((a, b) => a.at - b.at);
    const c = st.complete || { type: 'wait', seconds: 0 };
    if (c.type === 'collect') this.items = c.items.map((p, k) => ({ id: k, x: p[0], z: p[1] }));
    if (c.type === 'interact') {
      this.spot = { x: c.x, z: c.z, r: c.r || 1.8, label: c.label || 'Interact', hold: c.hold || 2 };
      if (!this.marker) this.marker = [c.x, c.z];
    }
    if (c.type === 'reach' && !this.marker) this.marker = [c.x, c.z];
    this.run(st.onStart);
    if (this.objective) this.s.send(null, { t: 'objective', text: this.objective });
  }

  run(actions) {
    for (const a of actions || []) this.act(a);
  }

  act(a) {
    const s = this.s;
    switch (a.do) {
      case 'say': {
        const who = this.cast[a.who] || {};
        s.send(null, { t: 'say', who: a.who, text: a.text, color: who.color, pitch: who.pitch, rate: who.rate });
        break;
      }
      case 'msg':
        s.send(null, { t: 'msg', text: a.text });
        break;
      case 'spawn':
        for (let k = 0; k < (a.count || 1); k++) {
          const at = Array.isArray(a.at) ? a.at[k % a.at.length] : null;
          this.queue.push({ type: pickWeighted(a.types), hp: a.hp || 1, x: at ? at[0] : null, z: at ? at[1] : null, interval: a.interval ?? 0.6 });
        }
        break;
      case 'horde':
        this.horde = { rate: a.rate || 0.5, max: a.max || 12, types: a.types, hp: a.hp || 1, acc: 0 };
        break;
      case 'stopHorde':
        this.horde = null;
        break;
      case 'light': {
        const l = s.lights[a.light];
        if (!l) break;
        l.fuel = a.fuel;
        s.send(null, a.fuel > 0 ? { t: 'refuel', light: a.light } : { t: 'lightout', light: a.light });
        break;
      }
      case 'scrap':
        for (const p of s.players.values()) p.scrap += a.amount || 0;
        break;
      case 'give':
        for (const p of s.players.values()) s.send(p.id, { t: 'grant', key: 'story', weapon: a.weapon });
        break;
      case 'clearZombies':
        for (const z of [...s.zombies]) s.killZombie(z, null, false);
        this.queue.length = 0;
        break;
    }
  }

  okPlayers() {
    return [...this.s.players.values()].filter((p) => p.state === 'ok');
  }

  update(dt) {
    if (this.done || !this.step) return;
    this.t += dt;
    while (this.timeline.length && this.timeline[0].at <= this.t) this.act(this.timeline.shift());

    // queued spawns, paced
    this.queueT -= dt;
    if (this.queue.length && this.queueT <= 0 && this.s.zombies.length < 24) {
      const q = this.queue.shift();
      this.s.addZombie(q.type, this.level(), q.hp, q.x, q.z);
      this.queueT = q.interval;
    }
    // continuous horde
    if (this.horde) {
      this.horde.acc += this.horde.rate * dt;
      while (this.horde.acc >= 1) {
        this.horde.acc -= 1;
        if (this.s.zombies.length < this.horde.max) this.s.addZombie(pickWeighted(this.horde.types), this.level(), this.horde.hp);
      }
    }

    const c = this.step.complete || { type: 'wait', seconds: 0 };
    let complete = false;
    switch (c.type) {
      case 'wait':
        complete = this.t >= (c.seconds || 0);
        break;
      case 'survive':
        this.progress = `${Math.max(0, Math.ceil(c.seconds - this.t))}s`;
        complete = this.t >= c.seconds;
        break;
      case 'reach':
        complete = this.okPlayers().some((p) => Math.hypot(p.x - c.x, p.z - c.z) < (c.r || 2.5));
        break;
      case 'collect':
        for (const p of this.okPlayers()) {
          for (let k = this.items.length - 1; k >= 0; k--) {
            const it = this.items[k];
            if (Math.hypot(p.x - it.x, p.z - it.z) < 1.3) {
              this.items.splice(k, 1);
              this.collected++;
              this.s.send(null, { t: 'pickup', id: it.id, by: p.id, label: c.label || 'item' });
            }
          }
        }
        this.progress = `${this.collected}/${c.items.length}`;
        complete = this.items.length === 0;
        break;
      case 'kill':
        this.progress = `${Math.min(this.killed, c.count)}/${c.count}`;
        complete = this.killed >= c.count;
        break;
      case 'clear':
        this.progress = `${this.s.zombies.length + this.queue.length} left`;
        complete = !this.horde && this.queue.length === 0 && this.s.zombies.length === 0;
        break;
      case 'interact':
        break; // completed by onInteract()
    }
    if (complete) this.completeStep();
  }

  completeStep() {
    const st = this.step;
    this.run(st.onComplete);
    this.respawnDead();
    this.goto(this.stepIdx + 1);
  }

  onInteract(p) {
    if (!this.spot || p.state !== 'ok') return;
    if (Math.hypot(p.x - this.spot.x, p.z - this.spot.z) > this.spot.r + 0.8) return;
    this.completeStep();
  }

  onKill() {
    this.killed++;
  }

  respawnDead() {
    const anchor = this.okPlayers()[0];
    let k = 0;
    for (const p of this.s.players.values()) {
      if (p.state === 'ok') continue;
      const s = PLAYER_SPAWNS[k++ % PLAYER_SPAWNS.length];
      p.state = 'ok';
      p.hp = 100;
      p.x = anchor ? anchor.x + s[0] * 0.6 : s[0];
      p.z = anchor ? anchor.z + s[1] * 0.6 : s[1];
      this.s.send(p.id, { t: 'respawn', x: p.x, z: p.z });
    }
  }

  /** After a wipe: back to the last checkpoint. */
  restore() {
    for (const z of [...this.s.zombies]) this.s.killZombie(z, null, false);
    if (this.cpLights) this.cpLights.forEach((f, i) => (this.s.lights[i].fuel = f));
    let k = 0;
    for (const p of this.s.players.values()) {
      const s = PLAYER_SPAWNS[k++ % PLAYER_SPAWNS.length];
      Object.assign(p, { state: 'ok', hp: 100, x: s[0], z: s[1], bleed: 0 });
      this.s.send(p.id, { t: 'respawn', x: p.x, z: p.z });
    }
    this.goto(this.checkpoint);
  }

  finish() {
    this.done = true;
    this.step = null;
    this.s.phase = 'complete';
    this.s.send(null, { t: 'complete', title: this.ep.title, number: this.ep.number, next: this.ep.next || null });
  }

  snap() {
    return {
      o: this.objective,
      p: this.progress,
      m: this.marker,
      i: this.items.map((it) => [it.id, it.x, it.z]),
      s: this.spot ? [this.spot.x, this.spot.z, this.spot.r, this.spot.label, this.spot.hold] : 0,
    };
  }
}

/** Default far-away spawn picker shared with the server. */
export function farSpawn(players) {
  const ok = players.filter((p) => p.state === 'ok');
  const far = SPAWNS.filter((s) => ok.every((p) => Math.hypot(p.x - s[0], p.z - s[1]) > 11));
  const list = far.length ? far : SPAWNS;
  return list[Math.floor(Math.random() * list.length)];
}
