// Grid flow-field pathfinding + circle-vs-box collision. Pure JS (runs in Node too).
import { OBSTACLES, ARENA } from './config.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Push a circle (x,z,r) out of every obstacle and keep it inside the arena. */
export function collideCircle(x, z, r) {
  for (const o of OBSTACLES) {
    const hx = o.w / 2, hz = o.d / 2;
    const cx = clamp(x, o.x - hx, o.x + hx);
    const cz = clamp(z, o.z - hz, o.z + hz);
    const dx = x - cx, dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      x = cx + (dx / d) * r;
      z = cz + (dz / d) * r;
    } else {
      // centre is inside the box: leave by the shallowest side
      const px1 = o.x + hx - x, px2 = x - (o.x - hx), pz1 = o.z + hz - z, pz2 = z - (o.z - hz);
      const m = Math.min(px1, px2, pz1, pz2);
      if (m === px1) x = o.x + hx + r;
      else if (m === px2) x = o.x - hx - r;
      else if (m === pz1) z = o.z + hz + r;
      else z = o.z - hz - r;
    }
  }
  const L = ARENA - r;
  return [clamp(x, -L, L), clamp(z, -L, L)];
}

const N8 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export class Grid {
  constructor(inflate = 0.35) {
    this.half = ARENA;
    this.n = ARENA * 2;
    const n = this.n;
    this.blocked = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const cx = -this.half + i + 0.5, cz = -this.half + j + 0.5;
        for (const o of OBSTACLES) {
          if (Math.abs(cx - o.x) < o.w / 2 + inflate && Math.abs(cz - o.z) < o.d / 2 + inflate) {
            this.blocked[j * n + i] = 1;
            break;
          }
        }
      }
    }
    this.dist = new Float32Array(n * n);
    this.queue = new Int32Array(n * n);
  }

  cell(v) {
    return clamp(Math.floor(v + this.half), 0, this.n - 1);
  }

  /** Multi-source BFS from target points [[x,z],...]. Writes into out (default this.dist). */
  compute(targets, out = this.dist) {
    const n = this.n, q = this.queue, B = this.blocked;
    out.fill(Infinity);
    let head = 0, tail = 0;
    for (const [x, z] of targets) {
      const k = this.cell(z) * n + this.cell(x);
      if (out[k] !== 0) {
        out[k] = 0;
        q[tail++] = k;
      }
    }
    while (head < tail) {
      const k = q[head++];
      const i = k % n, j = (k / n) | 0;
      const nd = out[k] + 1;
      for (let a = 0; a < 8; a++) {
        const ni = i + N8[a][0], nj = j + N8[a][1];
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nk = nj * n + ni;
        if (B[nk] || out[nk] <= nd) continue;
        if (a >= 4 && (B[j * n + ni] || B[nj * n + i])) continue; // no corner cutting
        out[nk] = nd; // uniform cost keeps this a true BFS: every cell is queued at most once
        q[tail++] = nk;
      }
    }
    return out;
  }

  /** Unit direction [dx,dz] toward lower distance from (x,z), or null. */
  dir(x, z, field = this.dist) {
    const n = this.n, B = this.blocked;
    const i = this.cell(x), j = this.cell(z);
    let best = field[j * n + i], bi = -1, bj = -1;
    for (let a = 0; a < 8; a++) {
      const ni = i + N8[a][0], nj = j + N8[a][1];
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const nk = nj * n + ni;
      if (B[nk]) continue;
      if (a >= 4 && (B[j * n + ni] || B[nj * n + i])) continue;
      if (field[nk] < best) {
        best = field[nk];
        bi = ni;
        bj = nj;
      }
    }
    if (bi < 0) return null;
    const tx = -this.half + bi + 0.5 - x, tz = -this.half + bj + 0.5 - z;
    const d = Math.hypot(tx, tz) || 1;
    return [tx / d, tz / d];
  }
}
