// Host-authoritative game simulation. Runs on whoever hosts (or plays solo).
// No DOM / three.js here so it can be smoke-tested in Node.
import {
  CFG, CRATE_POOL, LIGHTS, SPAWNS, PLAYER_SPAWNS, BUYS, MAX_PLAYERS,
  zombieHp, waveCount, runnerChance,
} from './config.js';
import { Grid, collideCircle } from './nav.js';
import { Director, farSpawn } from './story.js';

const r2 = (v) => Math.round(v * 100) / 100;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export class GameServer {
  /** send(to, msg, except): to = player id or null for broadcast. */
  /** episode: story-mode episode JSON, or null for endless survival. */
  constructor(send, episode = null) {
    this.send = send;
    this.players = new Map();
    this.director = episode ? new Director(this, episode) : null;
    this.grid = new Grid();
    this.lightFields = LIGHTS.map((l) => this.grid.compute([[l.x, l.z]], new Float32Array(this.grid.n * this.grid.n)));
    this.time = 0;
    this.snapT = 0;
    this.navT = 0;
    this.nextZ = 1;
    this.reset(true);
  }

  reset(lobby) {
    this.wave = 0;
    this.phase = lobby ? 'lobby' : 'pre';
    this.timer = lobby ? 0 : 6;
    this.zombies = [];
    this.toSpawn = 0;
    this.brutes = 0;
    this.spawnT = 0;
    const startFuel = this.director?.ep.start?.lights;
    this.lights = LIGHTS.map((l, i) => ({ x: l.x, z: l.z, fuel: startFuel ? startFuel[i] ?? 100 : 100 }));
    if (this.director) {
      this.director.reset();
      if (!lobby) this.phase = 'lobby';
    }
    this.send(null, { t: 'reset', story: this.director ? this.director.init() : null });
    let k = 0;
    for (const p of this.players.values()) {
      this.resetPlayer(p, k++);
      this.send(p.id, { t: 'respawn', x: p.x, z: p.z });
    }
    if (!lobby) this.send(null, { t: 'msg', text: 'Get ready...' });
  }

  resetPlayer(p, k) {
    const s = PLAYER_SPAWNS[k % PLAYER_SPAWNS.length];
    Object.assign(p, {
      x: s[0], z: s[1], y: 1.6, hp: CFG.playerHp, state: 'ok', bleed: 0,
      scrap: this.director?.ep.start?.scrap ?? CFG.startScrap, kills: 0, downs: 0, lastHurt: -99,
    });
  }

  addPlayer(id, name, vr) {
    if (this.players.has(id)) return true;
    if (this.players.size >= MAX_PLAYERS) {
      this.send(id, { t: 'full' });
      return false;
    }
    const p = { id, name: String(name || 'Player').slice(0, 16), vr: !!vr, yaw: 0, pitch: 0, hand: 0, w: 'pistol' };
    this.resetPlayer(p, this.players.size);
    this.players.set(id, p);
    this.send(id, { t: 'welcome', id, x: p.x, z: p.z, phase: this.phase, story: this.director ? this.director.init() : null });
    this.send(null, { t: 'msg', text: `${p.name} joined` }, id);
    return true;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.send(null, { t: 'msg', text: `${p.name} left` });
    this.checkOver();
  }

  receive(id, m) {
    const p = this.players.get(id);
    if (!p || !m || typeof m !== 'object') return;
    switch (m.t) {
      case 'pose':
        if (p.state === 'ok' && Array.isArray(m.p)) {
          p.x = +m.p[0] || 0;
          p.y = +m.p[1] || 1.6;
          p.z = +m.p[2] || 0;
        }
        p.yaw = +m.yaw || 0;
        p.pitch = +m.pitch || 0;
        p.hand = Array.isArray(m.h) ? m.h.slice(0, 7) : 0;
        p.w = typeof m.w === 'string' ? m.w : 'pistol';
        p.vr = !!m.vr;
        break;
      case 'shot':
        this.send(null, { t: 'shot', id, o: m.o, d: m.d, w: m.w }, id);
        break;
      case 'hit':
        this.hit(p, m);
        break;
      case 'buy':
        this.buy(p, m);
        break;
      case 'revive': {
        const t = this.players.get(m.target);
        if (t && t.state === 'down' && p.state === 'ok' && Math.hypot(t.x - p.x, t.z - p.z) < 3) {
          t.state = 'ok';
          t.hp = 50;
          t.lastHurt = this.time;
          this.send(null, { t: 'revived', id: t.id, by: id });
          this.send(null, { t: 'msg', text: `${p.name} revived ${t.name}` });
        }
        break;
      }
      case 'start':
        if (id === 'host' && this.phase === 'lobby') {
          if (this.director) {
            this.phase = 'story';
            this.director.begin();
          } else {
            this.phase = 'pre';
            this.timer = 4;
            this.send(null, { t: 'msg', text: 'Get ready...' });
          }
        }
        break;
      case 'restart':
        if (id !== 'host') break;
        if (this.phase === 'over') this.reset(false);
        else if (this.phase === 'failed') {
          this.phase = 'story';
          this.send(null, { t: 'msg', text: 'Back to the last checkpoint' });
          this.director.restore();
        } else if (this.phase === 'complete') this.reset(true);
        break;
      case 'story-interact':
        if (this.phase === 'story') this.director.onInteract(p);
        break;
    }
  }

  hit(p, m) {
    const z = this.zombies.find((zz) => zz.id === m.id);
    if (!z) return;
    const dmg = Math.max(0, Math.min(+m.dmg || 0, 3000));
    z.hp -= dmg;
    if (z.hp <= 0) this.killZombie(z, p, !!m.head);
    else p.scrap += CFG.scrapHit;
  }

  killZombie(z, p, head) {
    const i = this.zombies.indexOf(z);
    if (i < 0) return;
    this.zombies.splice(i, 1);
    if (this.director) this.director.onKill(z);
    if (p) {
      p.kills++;
      p.scrap += head ? CFG.scrapHead : CFG.scrapKill;
      if (z.type === 2) p.scrap += CFG.scrapBrute;
    }
    this.send(null, { t: 'zdie', id: z.id, by: p ? p.id : null, head, x: r2(z.x), z: r2(z.z), type: z.type });
  }

  buy(p, m) {
    const b = BUYS[m.key];
    if (!b || p.state !== 'ok') return;
    let cost = b.cost;
    const grant = { t: 'grant', key: m.key };
    if (b.kind === 'wall') {
      if (m.ammo) {
        cost = b.ammo;
        grant.ammo = b.weapon;
      } else grant.weapon = b.weapon;
    } else if (b.kind === 'crate') {
      const have = Array.isArray(m.have) ? m.have : [];
      const pool = CRATE_POOL.filter((w) => !have.includes(w));
      grant.weapon = pick(pool.length ? pool : CRATE_POOL);
    } else if (b.kind === 'bench') {
      grant.upgrade = true;
    } else if (b.kind === 'gen') {
      if (this.lights[b.light].fuel > 95) {
        this.send(p.id, { t: 'deny', key: m.key, why: 'Tank is already full' });
        return;
      }
    }
    if (p.scrap < cost) {
      this.send(p.id, { t: 'deny', key: m.key, why: `Need ${cost} scrap` });
      return;
    }
    p.scrap -= cost;
    if (b.kind === 'gen') {
      this.lights[b.light].fuel = 100;
      this.send(null, { t: 'refuel', light: b.light, by: p.id });
    }
    this.send(p.id, grant);
  }

  startWave() {
    this.wave++;
    this.phase = 'wave';
    const n = Math.max(1, this.players.size);
    this.brutes = this.wave % 5 === 0 ? n : 0;
    this.toSpawn = waveCount(this.wave, n) + this.brutes;
    this.spawnT = 0.5;
    this.send(null, { t: 'wave', n: this.wave, brutes: this.brutes });
  }

  endWave() {
    this.phase = 'break';
    this.timer = CFG.intermission;
    let k = 0;
    for (const p of this.players.values()) {
      if (p.state !== 'ok') {
        const s = PLAYER_SPAWNS[k++ % PLAYER_SPAWNS.length];
        p.state = 'ok';
        p.hp = CFG.playerHp;
        p.x = s[0];
        p.z = s[1];
        this.send(p.id, { t: 'respawn', x: p.x, z: p.z });
      }
    }
    this.send(null, { t: 'cleared', n: this.wave });
  }

  /** Survival: pick a type for the current wave and spawn it. */
  spawnZombie() {
    let type = 0;
    if (this.brutes > 0 && (Math.random() < 0.15 || this.toSpawn <= this.brutes)) {
      type = 2;
      this.brutes--;
    } else if (Math.random() < runnerChance(this.wave)) type = 1;
    this.addZombie(type, this.wave);
    this.toSpawn--;
  }

  /** Spawn one zombie. level drives hp/speed like a survival wave number. x,z = fixed spot or null. */
  addZombie(type, level, hpMul = 1, sx = null, sz = null) {
    const s = sx === null ? farSpawn([...this.players.values()]) : [sx, sz];
    const base = zombieHp(level);
    const hp = (type === 2 ? base * 6 + 600 : type === 1 ? base * 0.8 : base) * hpMul;
    const speed = type === 2 ? 1.7 : type === 1 ? rand(3.0, 3.5) : 0.9 + Math.min(0.6, level * 0.06) + rand(0, 0.25);
    const [x, z] = collideCircle(s[0] + rand(-1, 1), s[1] + rand(-1, 1), 0.3);
    const zb = {
      id: this.nextZ++, type, x, z, ry: 0, hp, max: hp, speed,
      rise: 1.4, atk: 0.5, lunge: 0, burn: false, dx: 0, dz: 0,
    };
    this.zombies.push(zb);
    return zb;
  }

  damage(p, dmg, z) {
    if (p.state !== 'ok') return;
    p.hp -= dmg;
    p.lastHurt = this.time;
    this.send(null, { t: 'hurt', id: p.id, dmg, x: r2(z.x), z: r2(z.z) });
    if (p.hp <= 0) {
      p.hp = 0;
      p.state = 'down';
      p.bleed = CFG.bleedOut;
      p.downs++;
      this.send(null, { t: 'down', id: p.id });
      this.send(null, { t: 'msg', text: `${p.name} is down!` });
      this.checkOver();
    }
  }

  checkOver() {
    if (!['pre', 'wave', 'break', 'story'].includes(this.phase)) return;
    const ps = [...this.players.values()];
    if (ps.length && !ps.some((p) => p.state === 'ok')) {
      if (this.director) {
        this.phase = 'failed';
        this.send(null, { t: 'failed' });
        return;
      }
      this.phase = 'over';
      this.send(null, {
        t: 'over', wave: this.wave,
        stats: ps.map((p) => ({ name: p.name, kills: p.kills, downs: p.downs })),
      });
    }
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const ps = [...this.players.values()];

    if (this.phase === 'pre' || this.phase === 'break') {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
    } else if (this.phase === 'wave') {
      this.lights.forEach((l, i) => {
        if (l.fuel <= 0) return;
        l.fuel = Math.max(0, l.fuel - CFG.fuelDrain * dt);
        if (l.fuel === 0) this.send(null, { t: 'lightout', light: i });
      });
      this.spawnT -= dt;
      if (this.toSpawn > 0 && this.spawnT <= 0 && this.zombies.length < CFG.maxZombies) {
        this.spawnZombie();
        this.spawnT = Math.max(0.35, 1.8 - this.wave * 0.1);
      }
      if (this.toSpawn === 0 && this.zombies.length === 0) this.endWave();
    } else if (this.phase === 'story') {
      const drain = this.director.ep.fuelDrain ?? CFG.fuelDrain;
      this.lights.forEach((l, i) => {
        if (l.fuel <= 0 || drain <= 0) return;
        l.fuel = Math.max(0, l.fuel - drain * dt);
        if (l.fuel === 0) this.send(null, { t: 'lightout', light: i });
      });
      this.director.update(dt);
    }

    for (const p of ps) {
      if (p.state === 'ok' && p.hp < CFG.playerHp && this.time - p.lastHurt > CFG.regenDelay) {
        p.hp = Math.min(CFG.playerHp, p.hp + CFG.regenRate * dt);
      }
      if (p.state === 'down') {
        p.bleed -= dt;
        if (p.bleed <= 0) {
          p.state = 'dead';
          this.send(null, { t: 'died', id: p.id });
          this.send(null, { t: 'msg', text: `${p.name} bled out` });
        }
      }
    }

    this.navT -= dt;
    if (this.navT <= 0) {
      this.navT = 0.25;
      const targets = ps.filter((p) => p.state === 'ok').map((p) => [p.x, p.z]);
      if (targets.length) this.grid.compute(targets);
    }
    if (this.phase !== 'over') this.updateZombies(dt, ps);

    this.snapT -= dt;
    if (this.snapT <= 0) {
      this.snapT = 0.05;
      this.send(null, this.snapshot());
    }
  }

  updateZombies(dt, ps) {
    const ok = ps.filter((p) => p.state === 'ok');
    const R2 = CFG.lightRadius * CFG.lightRadius;
    for (const z of [...this.zombies]) {
      if (z.rise > 0) {
        z.rise -= dt;
        continue;
      }
      z.lunge = Math.max(0, z.lunge - dt);

      z.burn = false;
      if (z.type !== 2) {
        for (const l of this.lights) {
          if (l.fuel > 0 && (z.x - l.x) ** 2 + (z.z - l.z) ** 2 < R2) {
            z.burn = true;
            break;
          }
        }
      }
      if (z.burn) {
        z.hp -= CFG.lightBurn * dt;
        if (z.hp <= 0) {
          this.killZombie(z, null, false);
          continue;
        }
      }

      let tp = null, td = Infinity;
      for (const p of ok) {
        const d = Math.hypot(p.x - z.x, p.z - z.z);
        if (d < td) { td = d; tp = p; }
      }

      let field = this.grid.dist, gx = null, gz = null;
      const reach = z.type === 2 ? 1.7 : 1.15;
      if (z.type === 2 && !(tp && td < 4)) {
        // Brutes go for the lights first
        let li = -1, ld = Infinity;
        this.lights.forEach((l, i) => {
          if (l.fuel <= 0) return;
          const d = Math.hypot(l.x - z.x, l.z - z.z);
          if (d < ld) { ld = d; li = i; }
        });
        if (li >= 0) {
          field = this.lightFields[li];
          gx = this.lights[li].x;
          gz = this.lights[li].z;
          if (ld < 2.0) {
            this.lights[li].fuel = 0;
            this.send(null, { t: 'smash', light: li });
            this.send(null, { t: 'msg', text: 'A Brute smashed a light!' });
          }
        }
      }
      if (gx === null && tp) { gx = tp.x; gz = tp.z; }
      if (gx === null) continue;

      const tx = gx - z.x, tz = gz - z.z;
      const dd = Math.hypot(tx, tz) || 1e-6;
      let dx, dz;
      if (dd < 3.5) { dx = tx / dd; dz = tz / dd; }
      else {
        const v = this.grid.dir(z.x, z.z, field);
        if (v) { dx = v[0]; dz = v[1]; } else { dx = tx / dd; dz = tz / dd; }
      }
      const k = Math.min(1, dt * 8);
      z.dx += (dx - z.dx) * k;
      z.dz += (dz - z.dz) * k;
      const dl = Math.hypot(z.dx, z.dz) || 1;
      z.dx /= dl; z.dz /= dl;

      for (const o of this.zombies) {
        if (o === z || o.rise > 0) continue;
        const sx = z.x - o.x, sz = z.z - o.z;
        const d2 = sx * sx + sz * sz;
        const md = z.type === 2 || o.type === 2 ? 1.1 : 0.65;
        if (d2 < md * md && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = (md - d) * 0.5;
          z.x += (sx / d) * push;
          z.z += (sz / d) * push;
        }
      }

      const sp = z.speed * (z.burn ? CFG.lightSlow : 1);
      const chasingPlayer = tp && gx === tp.x && gz === tp.z;
      if (!(chasingPlayer && td < reach * 0.85)) {
        z.x += z.dx * sp * dt;
        z.z += z.dz * sp * dt;
      }
      [z.x, z.z] = collideCircle(z.x, z.z, z.type === 2 ? 0.45 : 0.28);
      z.ry = chasingPlayer && td < 3 ? Math.atan2(tx, tz) : Math.atan2(z.dx, z.dz);

      if (tp && td < reach) {
        z.atk -= dt;
        if (z.atk <= 0) {
          z.atk = z.type === 2 ? 1.6 : 1.1;
          z.lunge = 0.35;
          this.damage(tp, z.type === 2 ? 70 : z.type === 1 ? 30 : 40, z);
        }
      } else z.atk = Math.max(z.atk, 0.45);
    }
  }

  snapshot() {
    return {
      t: 'snap',
      ph: this.phase,
      wv: this.wave,
      tm: Math.max(0, Math.ceil(this.timer)),
      left: this.toSpawn + this.zombies.length,
      z: this.zombies.map((z) => [
        z.id, r2(z.x), r2(z.z), r2(z.ry), z.type,
        (z.rise > 0 ? 1 : 0) | (z.burn ? 2 : 0) | (z.lunge > 0 ? 4 : 0),
      ]),
      p: [...this.players.values()].map((p) => [
        p.id, p.name, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch),
        Math.ceil(p.hp), p.state, p.scrap, p.kills, p.w, p.vr ? 1 : 0, p.hand || 0,
        p.state === 'down' ? Math.ceil(p.bleed) : 0,
      ]),
      l: this.lights.map((l) => Math.round(l.fuel)),
      st: this.director && this.phase !== 'lobby' ? this.director.snap() : 0,
    };
  }
}
