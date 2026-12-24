import { BufferGeometry, Float32BufferAttribute } from 'three';

/** Balloon shapes made in the browser from signed distance fields: no model files to download. */
export type Field = (x: number, y: number, z: number) => number;
export type Bounds = { min: [number, number, number]; max: [number, number, number] };

export const sphere =
  (cx: number, cy: number, cz: number, r: number): Field =>
  (x, y, z) =>
    Math.hypot(x - cx, y - cy, z - cz) - r;

/** Capsule from a to b whose radius changes from ra to rb. */
export const taper =
  (
    a: [number, number, number],
    b: [number, number, number],
    ra: number,
    rb: number,
    flatten = 1,
  ): Field =>
  (x, y, z) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const h = Math.max(
      0,
      Math.min(
        1,
        ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1),
      ),
    );
    return (
      Math.hypot(x - a[0] - dx * h, y - a[1] - dy * h, (z - a[2] - dz * h) / flatten) -
      (ra + (rb - ra) * h)
    );
  };

export const box =
  (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number): Field =>
  (x, y, z) => {
    const qx = Math.abs(x - cx) - hx + r,
      qy = Math.abs(y - cy) - hy + r,
      qz = Math.abs(z - cz) - hz + r;
    return (
      Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
      Math.min(Math.max(qx, qy, qz), 0) -
      r
    );
  };

export function blend(k: number, ...fields: Field[]): Field {
  return (x, y, z) => {
    let d = fields[0](x, y, z);
    for (let i = 1; i < fields.length; i++) {
      const e = fields[i](x, y, z);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - (h * h * k) / 4;
    }
    return d;
  };
}

/** Two sheets welded along z = 0: a pressed seam with small gathers either side of it. */
export function welded(field: Field, centreY: number, gathers = 26, depth = 1.5): Field {
  return (x, y, z) => {
    const d = field(x, y, z);
    if (Math.abs(d) > 9) return d;
    const near = Math.exp(-((z / 3.2) ** 2));
    const side = Math.exp(-((z / 11) ** 2));
    const angle = Math.atan2(y - centreY, x);
    return d + depth * near + depth * 0.62 * side * Math.cos(angle * gathers);
  };
}

/** Surface nets: smooth, evenly sized faces with normals taken from the field itself. */
export function inflate(field: Field, { min, max }: Bounds, cell: number): BufferGeometry {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1,
    ny = Math.ceil((max[1] - min[1]) / cell) + 1,
    nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const values = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        values[id(i, j, k)] = field(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);

  const vertex = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const corners = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [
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
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const base = id(i, j, k);
        let inside = 0;
        for (const c of corners) if (values[base + c] < 0) inside++;
        if (!inside || inside === 8) continue;
        let x = 0,
          y = 0,
          z = 0,
          n = 0;
        for (const [a, b] of edges) {
          const va = values[base + corners[a]],
            vb = values[base + corners[b]];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          x += (a & 1) + ((b & 1) - (a & 1)) * t;
          y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          z += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
          n++;
        }
        vertex[base] = positions.length / 3;
        positions.push(
          min[0] + (i + x / n) * cell,
          min[1] + (j + y / n) * cell,
          min[2] + (k + z / n) * cell,
        );
      }

  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = id(i, j, k);
        const s = values[o] < 0;
        const v = (di: number, dj: number, dk: number) => vertex[id(i - di, j - dj, k - dk)];
        if (s !== values[o + 1] < 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !s);
        if (s !== values[o + nx] < 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !s);
        if (s !== values[o + nx * ny] < 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !s);
      }

  const normals = new Float32Array(positions.length);
  const e = cell * 0.7;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    const gx = field(x + e, y, z) - field(x - e, y, z),
      gy = field(x, y + e, z) - field(x, y - e, z),
      gz = field(x, y, z + e) - field(x, y, z - e);
    const size = Math.hypot(gx, gy, gz) || 1;
    normals[i] = gx / size;
    normals[i + 1] = gy / size;
    normals[i + 2] = gz / size;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Where the front of a shape is at (x, y), so eyes sit on the skin. */
export function frontOf(field: Field, x: number, y: number, from = 90) {
  let z = from;
  for (let i = 0; i < 60; i++) {
    const d = field(x, y, z);
    if (d < 0.2) break;
    z -= Math.max(0.3, d * 0.8);
  }
  return z;
}

type Vec = [number, number, number];
export type SweepOptions = {
  /** Half width and half height of the tube. */
  half: [number, number];
  /** Distance between pinched seams. */
  segment: number;
  /** How deep each seam pinches, 0 to 1. */
  pinch: number;
  closed?: boolean;
  /** Build order along the track for each distance, so tubes fill as the front passes. */
  along: (distance: number) => number;
  /** Colour per segment. */
  colour: (segment: number) => [number, number, number];
  /** Direction treated as sideways; defaults to horizontal. */
  up?: Vec;
  sides?: number;
};

/** An inflated tube or mattress swept along a line, pinched at every seam. */
export function sweep(points: Vec[], options: SweepOptions): BufferGeometry {
  const { half, segment, pinch, closed = false, along, colour, up = [0, 1, 0] } = options;
  const sides = options.sides ?? 18;
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
          points[i][2] - points[i - 1][2],
        ),
    );
  const total = distances[distances.length - 1];
  const parts = Math.max(1, Math.round(total / segment));
  const positions: number[] = [],
    centres: number[] = [],
    order: number[] = [],
    colours: number[] = [],
    index: number[] = [];
  const ring = sides + 1;
  points.forEach((p, i) => {
    const before = points[closed && i === 0 ? points.length - 2 : Math.max(0, i - 1)],
      after = points[closed && i === points.length - 1 ? 1 : Math.min(points.length - 1, i + 1)];
    let tx = after[0] - before[0],
      ty = after[1] - before[1],
      tz = after[2] - before[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    let sx = up[1] * tz - up[2] * ty,
      sy = up[2] * tx - up[0] * tz,
      sz = up[0] * ty - up[1] * tx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const nx = ty * sz - tz * sy,
      ny = tz * sx - tx * sz,
      nz = tx * sy - ty * sx;
    const u = (distances[i] / total) * parts;
    const swell = Math.pow(Math.abs(Math.sin(Math.PI * u)), 0.55);
    let scale = 1 - pinch + pinch * swell;
    if (!closed) {
      const end = Math.min(distances[i], total - distances[i]);
      const cap = half[1] * 1.3;
      if (end < cap) scale *= Math.sqrt(Math.max(0.0004, 1 - (1 - end / cap) ** 2));
    }
    const tint = colour(Math.min(parts - 1, Math.floor(u + 1e-6)));
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = Math.cos(a),
        s = Math.sin(a);
      // A superellipse reads as a mattress; equal halves stay a round tube.
      const power = half[0] > half[1] * 1.4 ? 0.62 : 1;
      const w = Math.sign(c) * Math.pow(Math.abs(c), power) * half[0] * (1 - (1 - scale) * 0.45),
        h = Math.sign(s) * Math.pow(Math.abs(s), power) * half[1] * scale;
      positions.push(p[0] + sx * w + nx * h, p[1] + sy * w + ny * h, p[2] + sz * w + nz * h);
      centres.push(p[0], p[1] - half[1], p[2]);
      order.push(along(distances[i]));
      colours.push(tint[0], tint[1], tint[2]);
    }
    if (i)
      for (let k = 0; k < sides; k++) {
        const a = (i - 1) * ring + k,
          b = i * ring + k;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aCentre', new Float32BufferAttribute(centres, 3));
  geometry.setAttribute('aAlong', new Float32BufferAttribute(order, 1));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Join the lengthwise edge so no lighting seam shows.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < points.length; i++) {
    const a = i * ring,
      b = a + sides;
    const x = normal.getX(a) + normal.getX(b),
      y = normal.getY(a) + normal.getY(b),
      z = normal.getZ(a) + normal.getZ(b);
    const size = Math.hypot(x, y, z) || 1;
    normal.setXYZ(a, x / size, y / size, z / size);
    normal.setXYZ(b, x / size, y / size, z / size);
  }
  return geometry;
}
