import * as THREE from 'three';
import { Sdf, SdfGrid, surfaceNets } from './SdfSculpt';

/**
 * Hair as one sculpted mass instead of separate tubes. Every lock is a flattened tube along
 * its spline; the locks (and the scalp cap under the mane) are joined with a smooth union and
 * meshed once, so neighbours flow into each other and only a soft groove stays between them.
 * All lengths are in the units of the anchor the locks are authored in (head or rump space).
 */
export interface HairLock {
  /** Number of samples along the centre line. */
  count: number;
  /** xyz per sample. */
  center: Float32Array;
  /** Unit vector across the lock (its wide direction), xyz per sample. */
  across: Float32Array;
  /** Unit vector through the lock (its thin direction), xyz per sample. */
  through: Float32Array;
  halfWidth: Float32Array;
  /** Thickness as a share of the width. */
  flatness: number;
  /** Cut straight across at the tip instead of rounding off. */
  blunt: boolean;
  /**
   * Optional, per sample: how much the lock cups across its width. At distance `a` from the
   * centre line the lock sits `bend × a²` back along -through, so a wide lock can wrap round
   * the head instead of standing off it like a board.
   */
  bend?: Float32Array;
}

export interface HairCap {
  sdf: Sdf;
  min: [number, number, number];
  max: [number, number, number];
}

export interface HairMass {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Per vertex: index of the lock it belongs to, -1 on the scalp cap. */
  lock: Int16Array;
  /** Per vertex: 0 at the root of its lock, 1 at the tip. */
  along: Float32Array;
  /** Per vertex: 0 on one edge of the lock, rising to 1 on the opposite edge. Streaks use it. */
  band: Float32Array;
  /**
   * Where two locks meet, the runner-up: its index (-1 scalp cap, -2 none), its band value,
   * and how much it counts (0 to 0.5). Lets streaks fade across a joint instead of jumping.
   */
  lock2: Int16Array;
  band2: Float32Array;
  mix2: Float32Array;
}

/** Fillet between neighbouring locks. */
const BLEND = 0.032;
/** Thinnest half-thickness a lock is meshed with; thinner sheets fall between grid points. */
const MIN_HALF_THICKNESS = 0.011;
const GROUP = 6;

interface Prepared {
  lock: HairLock;
  last: number;
  halfThick: Float32Array;
  ex: Float32Array;
  ey: Float32Array;
  ez: Float32Array;
  len: Float32Array;
  inv: Float32Array;
  /** Bounding sphere per segment and per group of segments: x, y, z, radius. */
  seg: Float32Array;
  group: Float32Array;
  min: [number, number, number];
  max: [number, number, number];
}

function prepare(lock: HairLock): Prepared {
  const n = lock.count;
  const last = n - 2;
  const c = lock.center;
  const halfThick = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const w = lock.halfWidth[i];
    halfThick[i] = Math.min(w, Math.max(w * lock.flatness, MIN_HALF_THICKNESS));
  }
  const ex = new Float32Array(n - 1);
  const ey = new Float32Array(n - 1);
  const ez = new Float32Array(n - 1);
  const len = new Float32Array(n - 1);
  const inv = new Float32Array(n - 1);
  const seg = new Float32Array((n - 1) * 4);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n - 1; i++) {
    const o = i * 3;
    ex[i] = c[o + 3] - c[o];
    ey[i] = c[o + 4] - c[o + 1];
    ez[i] = c[o + 5] - c[o + 2];
    const l2 = Math.max(1e-10, ex[i] * ex[i] + ey[i] * ey[i] + ez[i] * ez[i]);
    len[i] = Math.sqrt(l2);
    inv[i] = 1 / l2;
    let r = Math.max(lock.halfWidth[i], lock.halfWidth[i + 1]);
    if (lock.bend) r += Math.max(Math.abs(lock.bend[i]), Math.abs(lock.bend[i + 1])) * r * r;
    seg[i * 4] = c[o] + ex[i] * 0.5;
    seg[i * 4 + 1] = c[o + 1] + ey[i] * 0.5;
    seg[i * 4 + 2] = c[o + 2] + ez[i] * 0.5;
    seg[i * 4 + 3] = len[i] * 0.5 + r;
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], c[o + a] - r, c[o + 3 + a] - r);
      max[a] = Math.max(max[a], c[o + a] + r, c[o + 3 + a] + r);
    }
  }
  const groups = Math.ceil((n - 1) / GROUP);
  const group = new Float32Array(groups * 4);
  for (let g = 0; g < groups; g++) {
    const from = g * GROUP;
    const to = Math.min(n - 1, from + GROUP);
    let gx = 0;
    let gy = 0;
    let gz = 0;
    for (let i = from; i < to; i++) {
      gx += seg[i * 4];
      gy += seg[i * 4 + 1];
      gz += seg[i * 4 + 2];
    }
    gx /= to - from;
    gy /= to - from;
    gz /= to - from;
    let gr = 0;
    for (let i = from; i < to; i++) {
      const d = Math.hypot(seg[i * 4] - gx, seg[i * 4 + 1] - gy, seg[i * 4 + 2] - gz);
      gr = Math.max(gr, d + seg[i * 4 + 3]);
    }
    group.set([gx, gy, gz, gr], g * 4);
  }
  return { lock, last, halfThick, ex, ey, ez, len, inv, seg, group, min, max };
}

// Set by segmentDistance for the caller that wants to know where on the lock the point lies.
let hitT = 0;
let hitAcross = 0;
let hitThrough = 0;

/**
 * Distance to one piece of the lock: an elliptical tube between two samples.
 * `t` is where the point projects onto the piece (0 at its start, 1 at its end, unclamped).
 */
function segmentDistance(
  p: Prepared,
  i: number,
  x: number,
  y: number,
  z: number,
  t: number
): number {
  const lock = p.lock;
  const c = lock.center;
  const o = i * 3;
  const dx = x - c[o];
  const dy = y - c[o + 1];
  const dz = z - c[o + 2];
  const ex = p.ex[i];
  const ey = p.ey[i];
  const ez = p.ez[i];
  const tc = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = dx - ex * tc;
  const qy = dy - ey * tc;
  const qz = dz - ez * tc;
  const ac = lock.across;
  const th = lock.through;
  const a =
    qx * (ac[o] + (ac[o + 3] - ac[o]) * tc) +
    qy * (ac[o + 1] + (ac[o + 4] - ac[o + 1]) * tc) +
    qz * (ac[o + 2] + (ac[o + 5] - ac[o + 2]) * tc);
  let b =
    qx * (th[o] + (th[o + 3] - th[o]) * tc) +
    qy * (th[o + 1] + (th[o + 4] - th[o + 1]) * tc) +
    qz * (th[o + 2] + (th[o + 5] - th[o + 2]) * tc);
  const hw = lock.halfWidth[i] + (lock.halfWidth[i + 1] - lock.halfWidth[i]) * tc;
  const ht = p.halfThick[i] + (p.halfThick[i + 1] - p.halfThick[i]) * tc;
  // A cupped lock: measure in coordinates where it is flat again. Bending the space stretches
  // distances by the slope of the bend, so the result is scaled back to stay a safe estimate.
  let scale = 1;
  if (lock.bend) {
    const k = lock.bend[i] + (lock.bend[i + 1] - lock.bend[i]) * tc;
    const ac = a > hw ? hw : a < -hw ? -hw : a;
    b += k * ac * ac;
    const slope = 2 * k * ac;
    scale = 1 / Math.sqrt(1 + slope * slope);
  }
  const na = a / hw;
  const nb = b / ht;
  hitT = tc;
  hitAcross = na;
  hitThrough = nb;

  const flatEnd = lock.blunt && i === p.last;
  if (t === tc || (flatEnd && t > 1)) {
    const k0 = Math.sqrt(na * na + nb * nb);
    const k1 = Math.sqrt((na / hw) * (na / hw) + (nb / ht) * (nb / ht));
    const d = (k1 < 1e-9 ? -ht : (k0 * (k0 - 1)) / k1) * scale;
    // A blunt lock ends in a flat face square to its direction.
    return flatEnd ? Math.max(d, (t - 1) * p.len[i]) : d;
  }
  // Past an end: round it off. Joints inside the lock get a short cap so they never bulge.
  const outer = (i === 0 && t < 0) || (i === p.last && t > 1);
  const rc = outer ? ht : Math.min(ht, p.len[i]);
  const nc = ((t - tc) * p.len[i]) / rc;
  const k0 = Math.sqrt(na * na + nb * nb + nc * nc);
  const k1 = Math.sqrt((na / hw) * (na / hw) + (nb / ht) * (nb / ht) + (nc / rc) * (nc / rc));
  return (k1 < 1e-9 ? -ht : (k0 * (k0 - 1)) / k1) * scale;
}

let hitSegment = 0;

/** Distance to a whole lock, never more than `limit`. With `record`, notes where the hit was. */
function lockDistance(
  p: Prepared,
  x: number,
  y: number,
  z: number,
  limit: number,
  record: boolean
): number {
  let best = limit;
  let bestT = 0;
  let bestA = 0;
  let bestB = 0;
  let bestSeg = -1;
  const group = p.group;
  const c = p.lock.center;
  const halfThick = p.halfThick;
  const segments = p.last + 1;
  for (let g = 0, at = 0; at < segments; g++, at += GROUP) {
    const gx = x - group[g * 4];
    const gy = y - group[g * 4 + 1];
    const gz = z - group[g * 4 + 2];
    const gl = (best > 0 ? best : 0) + group[g * 4 + 3];
    if (gx * gx + gy * gy + gz * gz > gl * gl) continue;
    const to = Math.min(segments, at + GROUP);
    for (let i = at; i < to; i++) {
      const o = i * 3;
      const t =
        ((x - c[o]) * p.ex[i] + (y - c[o + 1]) * p.ey[i] + (z - c[o + 2]) * p.ez[i]) * p.inv[i];
      // Past the end of the piece by more than its rounded cap reaches: a neighbour is closer.
      if (t < 0) {
        if (-t * p.len[i] > (best > 0 ? best : 0) + halfThick[i]) continue;
      } else if (t > 1) {
        if ((t - 1) * p.len[i] > (best > 0 ? best : 0) + halfThick[i + 1]) continue;
      }
      const d = segmentDistance(p, i, x, y, z, t);
      if (d < best) {
        best = d;
        if (record) {
          bestSeg = i;
          bestT = hitT;
          bestA = hitAcross;
          bestB = hitThrough;
        }
      }
    }
  }
  if (record) {
    hitSegment = bestSeg;
    hitT = bestT;
    hitAcross = bestA;
    hitThrough = bestB;
  }
  return best;
}

function trilinear(g: SdfGrid, x: number, y: number, z: number): number {
  const fx = Math.min(g.nx - 1.001, Math.max(0, (x - g.min.x) / g.cell));
  const fy = Math.min(g.ny - 1.001, Math.max(0, (y - g.min.y) / g.cell));
  const fz = Math.min(g.nz - 1.001, Math.max(0, (z - g.min.z) / g.cell));
  const i = fx | 0;
  const j = fy | 0;
  const k = fz | 0;
  const tx = fx - i;
  const ty = fy - j;
  const tz = fz - k;
  const v = g.values;
  const sy = g.nx;
  const sz = g.nx * g.ny;
  const at = i + sy * j + sz * k;
  const c00 = v[at] + (v[at + 1] - v[at]) * tx;
  const c10 = v[at + sy] + (v[at + sy + 1] - v[at + sy]) * tx;
  const c01 = v[at + sz] + (v[at + sz + 1] - v[at + sz]) * tx;
  const c11 = v[at + sz + sy] + (v[at + sz + sy + 1] - v[at + sz + sy]) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

/**
 * Samples the hair distance on a grid in two passes: blocks of 8 samples, then blocks of 2
 * inside the ones that come near the surface. Only points within about two cells of the
 * surface are evaluated one by one; the rest take the value at the centre of their block.
 */
function sampleHairGrid(
  sdf: (x: number, y: number, z: number, far: number) => number,
  /** Narrows the locks `sdf` looks at to those within `radius` of a point. */
  focus: (x: number, y: number, z: number, radius: number) => void,
  min: THREE.Vector3,
  max: THREE.Vector3,
  cell: number
): SdfGrid {
  const nx = Math.ceil((max.x - min.x) / cell) + 1;
  const ny = Math.ceil((max.y - min.y) / cell) + 1;
  const nz = Math.ceil((max.z - min.z) / cell) + 1;
  const values = new Float32Array(nx * ny * nz);
  // Centre-to-corner distance of a block one cell wide, with slack because the distance is approximate.
  const corner = Math.sqrt(3) * 0.5 * cell * 1.25;
  const reachBig = corner * 7 + 0.008;
  const farBig = reachBig + 0.012;
  const reachSmall = corner + 1.2 * cell;
  const farSmall = Math.max(reachSmall + 0.006, BLEND + cell);

  const fill = (
    i0: number,
    i1: number,
    j0: number,
    j1: number,
    k0: number,
    k1: number,
    d: number
  ): void => {
    for (let k = k0; k < k1; k++) {
      for (let j = j0; j < j1; j++) {
        const row = nx * (j + ny * k);
        values.fill(d, row + i0, row + i1);
      }
    }
  };

  for (let bk = 0; bk < nz; bk += 8) {
    const bk1 = Math.min(nz, bk + 8);
    for (let bj = 0; bj < ny; bj += 8) {
      const bj1 = Math.min(ny, bj + 8);
      for (let bi = 0; bi < nx; bi += 8) {
        const bi1 = Math.min(nx, bi + 8);
        const cx = min.x + (bi + bi1 - 1) * 0.5 * cell;
        const cy = min.y + (bj + bj1 - 1) * 0.5 * cell;
        const cz = min.z + (bk + bk1 - 1) * 0.5 * cell;
        focus(cx, cy, cz, farBig + corner * 7);
        const big = sdf(cx, cy, cz, farBig);
        if (Math.abs(big) > reachBig) {
          fill(bi, bi1, bj, bj1, bk, bk1, big);
          continue;
        }
        for (let sk = bk; sk < bk1; sk += 2) {
          const sk1 = Math.min(bk1, sk + 2);
          for (let sj = bj; sj < bj1; sj += 2) {
            const sj1 = Math.min(bj1, sj + 2);
            for (let si = bi; si < bi1; si += 2) {
              const si1 = Math.min(bi1, si + 2);
              const small = sdf(
                min.x + (si + si1 - 1) * 0.5 * cell,
                min.y + (sj + sj1 - 1) * 0.5 * cell,
                min.z + (sk + sk1 - 1) * 0.5 * cell,
                farSmall
              );
              if (Math.abs(small) > reachSmall) {
                fill(si, si1, sj, sj1, sk, sk1, small);
                continue;
              }
              for (let k = sk; k < sk1; k++) {
                for (let j = sj; j < sj1; j++) {
                  for (let i = si; i < si1; i++) {
                    values[i + nx * (j + ny * k)] = sdf(
                      min.x + i * cell,
                      min.y + j * cell,
                      min.z + k * cell,
                      farSmall
                    );
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return { values, nx, ny, nz, min, cell };
}

/**
 * Hair that hugs the skull under the mane, so no coat shows between the locks. Head-local:
 * a thin shell over the cranium (radius 0.275), cut by a plane that runs from above the
 * forehead, behind the eyes, down to the nape.
 */
export const SCALP_CAP: HairCap = {
  sdf: (x, y, z) => {
    const shell = Math.sqrt(x * x + y * y + z * z) - 0.288;
    const cut = 0.05 - (0.6875 * y - 0.726 * z);
    const k = 0.03;
    const h = Math.max(k - Math.abs(shell - cut), 0) / k;
    return Math.max(shell, cut) + h * h * k * 0.25;
  },
  min: [-0.29, -0.29, -0.29],
  max: [0.29, 0.29, 0.29],
};

/** Over this difference in distance, the runner-up lock stops counting at a joint. */
const JOINT_FADE = 0.018;

/**
 * Meshes the locks as one surface. `cell` is the grid step: about 0.011 for the finished look,
 * twice that for a quick preview while a lock is being dragged.
 */
export function buildHairMass(locks: HairLock[], cell: number, cap?: HairCap): HairMass | null {
  if (locks.length === 0 || locks.some((l) => l.count < 2)) return null;
  const prepared = locks.map(prepare);

  const pad = 2.5 * cell + BLEND;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of prepared) {
    min.min(new THREE.Vector3(...p.min));
    max.max(new THREE.Vector3(...p.max));
  }
  if (cap) {
    min.min(new THREE.Vector3(...cap.min));
    max.max(new THREE.Vector3(...cap.max));
  }
  min.addScalar(-pad);
  max.addScalar(pad);

  const capSdf = cap?.sdf;
  // `far`: beyond this distance from all hair only the sign has to be right, not the value.
  const nearby: Prepared[] = [];
  const focus = (x: number, y: number, z: number, radius: number): void => {
    nearby.length = 0;
    for (const p of prepared) {
      if (
        x > p.min[0] - radius &&
        x < p.max[0] + radius &&
        y > p.min[1] - radius &&
        y < p.max[1] + radius &&
        z > p.min[2] - radius &&
        z < p.max[2] + radius
      ) {
        nearby.push(p);
      }
    }
  };
  const sdf = (x: number, y: number, z: number, far: number): number => {
    let d = capSdf ? Math.min(capSdf(x, y, z), far) : far;
    for (let s = 0; s < nearby.length; s++) {
      // Deep inside already: more locks cannot bring the point back out.
      if (d < -far) return d;
      const p = nearby[s];
      if (
        x < p.min[0] - far ||
        x > p.max[0] + far ||
        y < p.min[1] - far ||
        y > p.max[1] + far ||
        z < p.min[2] - far ||
        z > p.max[2] + far
      ) {
        continue;
      }
      // A lock farther than the blend range from what is already there changes nothing.
      const limit = Math.min(far, d + BLEND);
      const ds = lockDistance(p, x, y, z, limit, false);
      if (ds >= limit) continue;
      const h = Math.max(BLEND - Math.abs(d - ds), 0) / BLEND;
      d = Math.min(d, ds) - h * h * BLEND * 0.25;
    }
    return d;
  };

  const grid = sampleHairGrid(sdf, focus, min, max, cell);
  const net = surfaceNets(grid);
  const count = net.positions.length / 3;
  if (count === 0) return null;

  const positions = new Float32Array(net.positions);
  const normals = new Float32Array(count * 3);
  const lock = new Int16Array(count);
  const along = new Float32Array(count);
  const band = new Float32Array(count);
  const lock2 = new Int16Array(count);
  const band2 = new Float32Array(count);
  const mix2 = new Float32Array(count);
  const eps = cell * 0.5;
  const reach = BLEND + JOINT_FADE;
  for (let v = 0; v < count; v++) {
    const at = v * 3;
    let x = positions[at];
    let y = positions[at + 1];
    let z = positions[at + 2];
    // Slide the vertex onto the interpolated surface; takes out the stair-steps of the grid.
    for (let step = 0; step < 2; step++) {
      let gx = trilinear(grid, x + eps, y, z) - trilinear(grid, x - eps, y, z);
      let gy = trilinear(grid, x, y + eps, z) - trilinear(grid, x, y - eps, z);
      let gz = trilinear(grid, x, y, z + eps) - trilinear(grid, x, y, z - eps);
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
      gx /= gl;
      gy /= gl;
      gz /= gl;
      normals[at] = gx;
      normals[at + 1] = gy;
      normals[at + 2] = gz;
      if (step === 1) break;
      const d = Math.max(-cell, Math.min(cell, trilinear(grid, x, y, z)));
      x -= gx * d;
      y -= gy * d;
      z -= gz * d;
    }
    positions[at] = x;
    positions[at + 1] = y;
    positions[at + 2] = z;

    // The lock the vertex sits on and the next nearest one, with where on each it lies.
    let d1 = capSdf ? capSdf(x, y, z) + 0.004 : Infinity;
    let o1 = -1;
    let a1 = 0;
    let b1 = 2;
    let d2 = Infinity;
    let o2 = -2;
    let b2 = 2;
    for (let s = 0; s < prepared.length; s++) {
      const p = prepared[s];
      const limit = Math.min(d2, reach);
      if (
        x < p.min[0] - limit ||
        x > p.max[0] + limit ||
        y < p.min[1] - limit ||
        y > p.max[1] + limit ||
        z < p.min[2] - limit ||
        z > p.max[2] + limit
      ) {
        continue;
      }
      const ds = lockDistance(p, x, y, z, limit, true);
      if (ds >= limit || hitSegment < 0) continue;
      const sBand = 1 - Math.abs(Math.atan2(hitThrough, hitAcross)) / Math.PI;
      if (ds < d1) {
        d2 = d1;
        o2 = o1;
        b2 = b1;
        d1 = ds;
        o1 = s;
        a1 = (hitSegment + hitT) / (p.lock.count - 1);
        b1 = sBand;
      } else {
        d2 = ds;
        o2 = s;
        b2 = sBand;
      }
    }
    lock[v] = o1;
    along[v] = a1;
    band[v] = b1;
    lock2[v] = d2 === Infinity ? -2 : o2;
    band2[v] = b2;
    mix2[v] = d2 === Infinity ? 0 : Math.max(0, 0.5 * (1 - (d2 - d1) / JOINT_FADE));
  }

  return {
    positions,
    normals,
    indices: new Uint32Array(net.indices),
    lock,
    along,
    band,
    lock2,
    band2,
    mix2,
  };
}

