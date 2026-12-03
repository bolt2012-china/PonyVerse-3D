import * as THREE from 'three';

/**
 * Signed distance sculpting: shapes are blended with smooth unions and meshed with surface nets.
 * Used for the pony body and head so limbs, neck and muzzle flow into each other without seams.
 * Distances are in the same units as the scene (meters); negative is inside.
 */
export type Sdf = (x: number, y: number, z: number) => number;

export function sdSphere(cx: number, cy: number, cz: number, r: number): Sdf {
  return (x, y, z) => {
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  };
}

/** Close approximation of an ellipsoid distance; exact on the surface. */
export function sdEllipsoid(
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): Sdf {
  const minR = Math.min(rx, ry, rz);
  return (x, y, z) => {
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const ax = dx / rx;
    const ay = dy / ry;
    const az = dz / rz;
    const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
    const bx = ax / rx;
    const by = ay / ry;
    const bz = az / rz;
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
    if (k1 < 1e-9) return -minR;
    return (k0 * (k0 - 1)) / k1;
  };
}

/** Capsule whose two ends have different radii (ra at a, rb at b). */
export function sdRoundCone(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number
): Sdf {
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const pax = x - ax;
    const pay = y - ay;
    const paz = z - az;
    const yy = pax * bax + pay * bay + paz * baz;
    const zz = yy - l2;
    const qx = pax * l2 - bax * yy;
    const qy = pay * l2 - bay * yy;
    const qz = paz * l2 - baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}

/** Stretches a shape about a pivot. The result under-estimates distance, which is safe here. */
export function sdScaled(
  shape: Sdf,
  px: number,
  py: number,
  pz: number,
  sx: number,
  sy: number,
  sz: number
): Sdf {
  const m = Math.min(sx, sy, sz);
  return (x, y, z) => shape(px + (x - px) / sx, py + (y - py) / sy, pz + (z - pz) / sz) * m;
}

/** Union with a rounded fillet of size k where the two shapes meet. */
export function sdSmoothUnion(a: Sdf, b: Sdf, k: number): Sdf {
  return (x, y, z) => {
    const da = a(x, y, z);
    const db = b(x, y, z);
    const h = Math.max(k - Math.abs(da - db), 0) / k;
    return Math.min(da, db) - h * h * k * 0.25;
  };
}

/** Intersection with a rounded edge of size k. */
export function sdSmoothIntersect(a: Sdf, b: Sdf, k: number): Sdf {
  return (x, y, z) => {
    const da = a(x, y, z);
    const db = b(x, y, z);
    const h = Math.max(k - Math.abs(da - db), 0) / k;
    return Math.max(da, db) + h * h * k * 0.25;
  };
}

export function sdMirrorX(shape: Sdf): Sdf {
  return (x, y, z) => shape(Math.abs(x), y, z);
}

/** Largest blend size used by callers; keeps the coarse culling pass conservative. */
const MAX_BLEND = 0.12;

const CORNER_EDGES: Array<[number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

export interface SdfGrid {
  values: Float32Array;
  nx: number;
  ny: number;
  nz: number;
  min: THREE.Vector3;
  cell: number;
}

/**
 * Samples `sdf` on a regular grid. Blocks far from the surface are filled with one value instead
 * of being sampled point by point; `blend` is the largest fillet size the shape uses.
 */
export function sampleSdfGrid(
  sdf: Sdf,
  min: THREE.Vector3,
  max: THREE.Vector3,
  cell: number,
  blend = MAX_BLEND
): SdfGrid {
  const nx = Math.ceil((max.x - min.x) / cell) + 1;
  const ny = Math.ceil((max.y - min.y) / cell) + 1;
  const nz = Math.ceil((max.z - min.z) / cell) + 1;
  const values = new Float32Array(nx * ny * nz);

  // Coarse pass: blocks far from the surface are filled without sampling every point.
  const block = 4;
  const reach = Math.sqrt(3) * 0.5 * block * cell * 1.25 + blend * 0.3;
  for (let bk = 0; bk < nz; bk += block) {
    const k1 = Math.min(nz, bk + block);
    const cz = min.z + (bk + (k1 - 1 - bk) * 0.5) * cell;
    for (let bj = 0; bj < ny; bj += block) {
      const j1 = Math.min(ny, bj + block);
      const cy = min.y + (bj + (j1 - 1 - bj) * 0.5) * cell;
      for (let bi = 0; bi < nx; bi += block) {
        const i1 = Math.min(nx, bi + block);
        const cx = min.x + (bi + (i1 - 1 - bi) * 0.5) * cell;
        const d = sdf(cx, cy, cz);
        const far = Math.abs(d) > reach;
        for (let k = bk; k < k1; k++) {
          const z = min.z + k * cell;
          for (let j = bj; j < j1; j++) {
            const y = min.y + j * cell;
            let at = bi + nx * (j + ny * k);
            for (let i = bi; i < i1; i++, at++) {
              values[at] = far ? d : sdf(min.x + i * cell, y, z);
            }
          }
        }
      }
    }
  }

  return { values, nx, ny, nz, min, cell };
}

/** Naive surface nets over a sampled grid. Triangles wind counter-clockwise seen from outside. */
export function surfaceNets(grid: SdfGrid): { positions: number[]; indices: number[] } {
  const { values, nx, ny, nz, min, cell } = grid;
  const cx = nx - 1;
  const cy = ny - 1;
  const cz = nz - 1;
  const cellVertex = new Int32Array(cx * cy * cz).fill(-1);
  const positions: number[] = [];
  const corner = new Float32Array(8);
  const strideY = nx;
  const strideZ = nx * ny;

  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        const base = i + nx * (j + ny * k);
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v =
            values[base + (c & 1) + ((c >> 1) & 1) * strideY + ((c >> 2) & 1) * strideZ];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let hits = 0;
        for (const [c0, c1] of CORNER_EDGES) {
          const v0 = corner[c0];
          const v1 = corner[c1];
          if (v0 < 0 === v1 < 0) continue;
          const t = v0 / (v0 - v1);
          sx += (c0 & 1) + t * ((c1 & 1) - (c0 & 1));
          sy += ((c0 >> 1) & 1) + t * (((c1 >> 1) & 1) - ((c0 >> 1) & 1));
          sz += ((c0 >> 2) & 1) + t * (((c1 >> 2) & 1) - ((c0 >> 2) & 1));
          hits++;
        }
        cellVertex[i + cx * (j + cy * k)] = positions.length / 3;
        positions.push(
          min.x + (i + sx / hits) * cell,
          min.y + (j + sy / hits) * cell,
          min.z + (k + sz / hits) * cell
        );
      }
    }
  }

  const indices: number[] = [];
  const cellStride = [1, cx, cx * cy];
  const sampleStride = [1, strideY, strideZ];
  const ijk = [0, 0, 0];
  for (let k = 0; k < cz; k++) {
    ijk[2] = k;
    for (let j = 0; j < cy; j++) {
      ijk[1] = j;
      for (let i = 0; i < cx; i++) {
        ijk[0] = i;
        const sample = i + nx * (j + ny * k);
        const here = i + cx * (j + cy * k);
        const inside = values[sample] < 0;
        for (let a = 0; a < 3; a++) {
          const b = (a + 1) % 3;
          const c = (a + 2) % 3;
          if (ijk[b] === 0 || ijk[c] === 0) continue;
          if (inside === values[sample + sampleStride[a]] < 0) continue;
          const v0 = cellVertex[here];
          const v1 = cellVertex[here - cellStride[b]];
          const v2 = cellVertex[here - cellStride[b] - cellStride[c]];
          const v3 = cellVertex[here - cellStride[c]];
          if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) continue;
          if (inside) indices.push(v0, v1, v2, v0, v2, v3);
          else indices.push(v0, v2, v1, v0, v3, v2);
        }
      }
    }
  }

  return { positions, indices };
}

/**
 * Meshes the zero level set of `sdf` inside the box with naive surface nets, then snaps
 * every vertex onto the surface and takes its normal from the distance gradient.
 * Triangles wind counter-clockwise seen from outside.
 */
export function polygonizeSdf(
  sdf: Sdf,
  min: THREE.Vector3,
  max: THREE.Vector3,
  cell: number
): THREE.BufferGeometry {
  const { positions, indices } = surfaceNets(sampleSdfGrid(sdf, min, max, cell));

  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const eps = cell * 0.5;
  const grad = (x: number, y: number, z: number, out: Float32Array, at: number): void => {
    let gx = sdf(x + eps, y, z) - sdf(x - eps, y, z);
    let gy = sdf(x, y + eps, z) - sdf(x, y - eps, z);
    let gz = sdf(x, y, z + eps) - sdf(x, y, z - eps);
    const len = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    gx /= len;
    gy /= len;
    gz /= len;
    out[at] = gx;
    out[at + 1] = gy;
    out[at + 2] = gz;
  };
  for (let v = 0; v < count; v++) {
    const at = v * 3;
    // Two snap steps remove the grid pattern surface nets leave behind.
    for (let step = 0; step < 2; step++) {
      const x = positions[at];
      const y = positions[at + 1];
      const z = positions[at + 2];
      grad(x, y, z, normals, at);
      const d = Math.max(-cell, Math.min(cell, sdf(x, y, z)));
      positions[at] = x - normals[at] * d;
      positions[at + 1] = y - normals[at + 1] * d;
      positions[at + 2] = z - normals[at + 2] * d;
    }
    grad(positions[at], positions[at + 1], positions[at + 2], normals, at);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/** Marches from `origin` along unit `dir` and returns the first surface point, or null. */
export function traceSdf(
  sdf: Sdf,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDistance = 2
): THREE.Vector3 | null {
  let t = 0;
  for (let i = 0; i < 96; i++) {
    const d = sdf(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t);
    if (d < 2e-4) {
      return new THREE.Vector3(
        origin.x + dir.x * t,
        origin.y + dir.y * t,
        origin.z + dir.z * t
      );
    }
    t += Math.max(d * 0.9, 5e-4);
    if (t > maxDistance) return null;
  }
  return null;
}
