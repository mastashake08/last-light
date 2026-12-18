// Headless smoke test: runs the host sim with two fake players for a few simulated minutes.
import { GameServer } from '../src/server.js';
import { SPAWNS, OBSTACLES, BUYS } from '../src/config.js';
import { Grid } from '../src/nav.js';

const g = new Grid();
for (const [x, z] of SPAWNS) if (g.blocked[g.cell(z) * g.n + g.cell(x)]) throw new Error(`spawn ${x},${z} is inside an obstacle`);

const counts = {};
const s = new GameServer((to, m) => { counts[m.t] = (counts[m.t] || 0) + 1; });
s.addPlayer('host', 'Dad');
s.addPlayer('kid', 'Son');
s.receive('host', { t: 'start' });
s.receive('host', { t: 'buy', key: 'shotgun' });
let maxWave = 0;
for (let i = 0; i < 30 * 600; i++) {
  // players auto-kill the nearest zombie every 0.5s so waves progress
  if (i % 15 === 0 && s.zombies.length) s.receive('kid', { t: 'hit', id: s.zombies[0].id, dmg: 5000, head: true });
  s.update(1 / 30);
  maxWave = Math.max(maxWave, s.wave);
  for (const z of s.zombies) if (!Number.isFinite(z.x) || !Number.isFinite(z.z)) throw new Error('NaN zombie');
}
console.log('reached wave', maxWave, 'phase', s.phase, 'kid scrap', s.players.get('kid').scrap);
console.log('messages', counts);
// game-over path
const t = new GameServer(() => {});
t.addPlayer('host', 'Solo'); t.receive('host', { t: 'start' });
for (let i = 0; i < 30 * 300 && t.phase !== 'over'; i++) t.update(1 / 30);
console.log('solo idle player ->', t.phase, 'at wave', t.wave);
if (t.phase !== 'over') throw new Error('expected game over');

// ---- Story mode: a bot plays every released episode to the end ----
import { readFileSync } from 'node:fs';
import { Grid as G2 } from '../src/nav.js';
const catalog = JSON.parse(readFileSync(new URL('../public/episodes/catalog.json', import.meta.url)));
const grid = new G2();
for (const entry of catalog.episodes.filter((e) => e.released)) {
  const ep = JSON.parse(readFileSync(new URL(`../public/episodes/${entry.id}.json`, import.meta.url)));
  // every point the players must reach has to be walkable
  for (const st of ep.steps) {
    const c = st.complete || {};
    const pts = [...(c.items || []), ...(c.x !== undefined ? [[c.x, c.z]] : [])];
    for (const [x, z] of pts) if (grid.blocked[grid.cell(z) * grid.n + grid.cell(x)]) throw new Error(`${entry.id}: point ${x},${z} is inside an obstacle`);
  }
  const msgs = {};
  const st = new GameServer((to, m) => { msgs[m.t] = (msgs[m.t] || 0) + 1; }, ep);
  st.addPlayer('host', 'Dad');
  st.addPlayer('kid', 'Son');
  st.receive('host', { t: 'start' });
  const steps = [];
  let lastStep = -1;
  for (let i = 0; i < 30 * 900 && st.phase !== 'complete'; i++) {
    const d = st.director;
    if (d.stepIdx !== lastStep) { steps.push(d.objective); lastStep = d.stepIdx; }
    const c = d.step?.complete || {};
    const host = st.players.get('host');
    // bot: move to the objective, kill a zombie every 0.3s
    if (c.type === 'collect' && d.items.length) Object.assign(host, { x: d.items[0].x, z: d.items[0].z });
    if (c.type === 'reach') Object.assign(host, { x: c.x, z: c.z });
    if (c.type === 'interact' && i % 30 === 0) { Object.assign(host, { x: c.x, z: c.z }); st.receive('host', { t: 'story-interact' }); }
    if (i % 9 === 0 && st.zombies.length) st.receive('kid', { t: 'hit', id: st.zombies[0].id, dmg: 99999, head: false });
    st.update(1 / 30);
  }
  console.log(`${entry.id} "${ep.title}":`, st.phase, '| steps:', steps.join(' → '));
  console.log('  events', JSON.stringify(msgs));
  if (st.phase !== 'complete') throw new Error(`${entry.id} did not complete`);

  // wipe → checkpoint restore
  const w = new GameServer(() => {}, ep);
  w.addPlayer('host', 'Solo'); w.receive('host', { t: 'start' });
  for (let i = 0; i < 30 * 20; i++) w.update(1 / 30); // reach step 2 (collect)
  for (let i = 0; i < 30 * 400 && w.phase !== 'failed'; i++) w.update(1 / 30); // stand still until wiped
  if (w.phase !== 'failed') throw new Error('expected failed');
  w.receive('host', { t: 'restart' });
  console.log('  wipe ->', 'failed', '-> restart ->', w.phase, 'at step', w.director.stepIdx, `"${w.director.objective}"`);
}
