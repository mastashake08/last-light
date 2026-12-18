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
