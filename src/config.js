// Shared constants, used by both the host simulation and the client renderer.
// Keep this file free of DOM / three.js imports so the sim can run in Node.

export const PEER_PREFIX = 'lastlight-v1-';
export const MAX_PLAYERS = 4;
export const ARENA = 30; // playable area is -ARENA..ARENA on x and z

export const CFG = {
  startScrap: 500,
  playerHp: 100,
  regenDelay: 4, // seconds without damage before regen
  regenRate: 30, // hp / second
  bleedOut: 30, // seconds a downed player can wait for a revive
  reviveTime: 2.5,
  maxZombies: 24, // alive at once (Quest performance budget)
  lightRadius: 6.5,
  fuelDrain: 0.7, // % per second, only while a wave is active
  lightBurn: 12, // hp / second dealt to zombies standing in light
  lightSlow: 0.45, // speed multiplier inside light
  intermission: 12,
  scrapHit: 10,
  scrapKill: 50,
  scrapHead: 90,
  scrapBrute: 400,
};

// rate = seconds between shots. dmg is per pellet.
export const WEAPONS = {
  pistol: { name: 'Pistol', dmg: 28, rate: 0.18, auto: false, mag: 8, reserve: 80, pellets: 1, spread: 0.008, reload: 1.3, kick: 0.04 },
  shotgun: { name: 'Shotgun', dmg: 20, rate: 0.75, auto: false, mag: 6, reserve: 42, pellets: 8, spread: 0.055, reload: 2.2, kick: 0.1 },
  rifle: { name: 'Rifle', dmg: 34, rate: 0.1, auto: true, mag: 30, reserve: 210, pellets: 1, spread: 0.012, reload: 2.0, kick: 0.03 },
  magnum: { name: 'Hand Cannon', dmg: 140, rate: 0.45, auto: false, mag: 6, reserve: 42, pellets: 1, spread: 0.004, reload: 1.8, kick: 0.12 },
  lmg: { name: 'Thresher', dmg: 38, rate: 0.075, auto: true, mag: 75, reserve: 300, pellets: 1, spread: 0.02, reload: 3.2, kick: 0.035 },
};
export const CRATE_POOL = ['shotgun', 'rifle', 'magnum', 'lmg'];

export function zombieHp(wave) {
  return wave < 10 ? 90 + 50 * (wave - 1) : Math.round(490 * Math.pow(1.1, wave - 9));
}
export function waveCount(wave, players) {
  return Math.round((6 + wave * 4) * (1 + 0.5 * (players - 1)));
}
export function runnerChance(wave) {
  return wave < 3 ? 0 : Math.min(0.7, (wave - 2) * 0.12);
}

// ---------- Map: "Blackout Block" ----------
// Axis-aligned boxes. x,z = centre, w = size on x, d = size on z, h = height.
export const OBSTACLES = [
  // corner buildings
  { x: -18, z: -18, w: 10, d: 10, h: 8, kind: 'building' },
  { x: 18, z: -18, w: 10, d: 10, h: 11, kind: 'building' },
  { x: -18, z: 18, w: 10, d: 10, h: 7, kind: 'building' },
  { x: 18, z: 18, w: 10, d: 10, h: 9, kind: 'building' },
  // perimeter (just outside the arena)
  { x: 0, z: -33.5, w: 74, d: 7, h: 14, kind: 'building' },
  { x: 0, z: 33.5, w: 74, d: 7, h: 13, kind: 'building' },
  { x: -33.5, z: 0, w: 7, d: 60, h: 12, kind: 'building' },
  { x: 33.5, z: 0, w: 7, d: 60, h: 15, kind: 'building' },
  // wrecked cars
  { x: 0, z: -10.5, w: 2, d: 4.4, h: 1.5, kind: 'car' },
  { x: -2, z: 10.5, w: 4.4, d: 2, h: 1.5, kind: 'car' },
  { x: 24, z: 0, w: 2, d: 4.4, h: 1.5, kind: 'car' },
  { x: -25, z: -5, w: 2, d: 4.4, h: 1.5, kind: 'car' },
  { x: 6, z: 26, w: 4.4, d: 2, h: 1.5, kind: 'car' },
  { x: -8, z: -26, w: 4.4, d: 2, h: 1.5, kind: 'car' },
  // crates
  { x: 10, z: 2, w: 1.3, d: 1.3, h: 1.3, kind: 'crate' },
  { x: -10, z: -3, w: 1.3, d: 1.3, h: 1.3, kind: 'crate' },
  { x: -3.5, z: -12, w: 1.3, d: 1.3, h: 1.3, kind: 'crate' },
  { x: 27, z: -20, w: 1.3, d: 1.3, h: 1.3, kind: 'crate' },
  { x: -20, z: 27, w: 1.3, d: 1.3, h: 1.3, kind: 'crate' },
  // concrete barriers
  { x: 0, z: 20, w: 4, d: 0.7, h: 1, kind: 'barrier' },
  { x: 18, z: -6, w: 0.7, d: 4, h: 1, kind: 'barrier' },
  { x: -18, z: 8, w: 0.7, d: 4, h: 1, kind: 'barrier' },
  { x: 0, z: -20, w: 4, d: 0.7, h: 1, kind: 'barrier' },
  // buyables with bodies
  { x: 19, z: 4, w: 1.6, d: 0.9, h: 1, kind: 'salvage' },
  { x: -19, z: -4, w: 2, d: 1, h: 0.9, kind: 'bench' },
  { x: -7, z: -7, w: 0.9, d: 0.9, h: 4.2, kind: 'gen' },
  { x: 7, z: -7, w: 0.9, d: 0.9, h: 4.2, kind: 'gen' },
  { x: -7, z: 7, w: 0.9, d: 0.9, h: 4.2, kind: 'gen' },
  { x: 7, z: 7, w: 0.9, d: 0.9, h: 4.2, kind: 'gen' },
];

export const LIGHTS = [
  { x: -7, z: -7 },
  { x: 7, z: -7 },
  { x: -7, z: 7 },
  { x: 7, z: 7 },
];

export const SPAWNS = [
  [-27, -27], [27, -27], [-27, 27], [27, 27],
  [0, -27], [0, 27], [-27.5, 0], [27.5, 0],
  [12, 27], [-27, 12], [27, -12], [-12, -27],
  [0, -17], [0, 17], [17, 0], [-17, 0],
];

export const PLAYER_SPAWNS = [[0, 2], [2, 0], [0, -2], [-2, 0]];

const GEN_COST = 250;
export const BUYS = {
  shotgun: { kind: 'wall', weapon: 'shotgun', cost: 500, ammo: 250, x: -12.1, z: -16, r: 1.6, wall: { x: -12.96, z: -16, ry: Math.PI / 2 } },
  rifle: { kind: 'wall', weapon: 'rifle', cost: 1000, ammo: 500, x: 12.1, z: 17, r: 1.6, wall: { x: 12.96, z: 17, ry: -Math.PI / 2 } },
  crate: { kind: 'crate', cost: 950, x: 19, z: 4, r: 2.0 },
  bench: { kind: 'bench', cost: 3000, x: -19, z: -4, r: 2.0 },
  gen0: { kind: 'gen', light: 0, cost: GEN_COST, x: -7, z: -7, r: 2.0 },
  gen1: { kind: 'gen', light: 1, cost: GEN_COST, x: 7, z: -7, r: 2.0 },
  gen2: { kind: 'gen', light: 2, cost: GEN_COST, x: -7, z: 7, r: 2.0 },
  gen3: { kind: 'gen', light: 3, cost: GEN_COST, x: 7, z: 7, r: 2.0 },
};
