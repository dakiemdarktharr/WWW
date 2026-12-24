/** Pure path maths for the relay track. No DOM and no three.js, so it can be unit tested. */
export type Point = { x: number; y: number };

export type Path = {
  length: number;
  at: (distance: number) => Point;
  /** Unit direction of travel. */
  heading: (distance: number) => Point;
};

/** Centripetal Catmull-Rom through the given points, resampled to even spacing. */
export function smoothPath(points: Point[], step = 6): Path {
  const dense: Point[] = [];
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = at(i),
      p2 = at(i + 1);
    const p0 = i ? at(i - 1) : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = i + 2 < points.length ? at(i + 2) : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const gap = (a: Point, b: Point) => Math.max(0.01, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    const t1 = gap(p0, p1),
      t2 = t1 + gap(p1, p2),
      t3 = t2 + gap(p2, p3);
    const count = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4));
    for (let k = 0; k < count; k++) {
      const t = t1 + ((t2 - t1) * k) / count;
      const mix = (a: Point, b: Point, ta: number, tb: number): Point => {
        const u = (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      };
      const a1 = mix(p0, p1, 0, t1),
        a2 = mix(p1, p2, t1, t2),
        a3 = mix(p2, p3, t2, t3);
      dense.push(mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2));
    }
  }
  dense.push(at(points.length - 1));

  const even: Point[] = [dense[0]];
  let carried = 0;
  for (let i = 1; i < dense.length; i++) {
    let a = dense[i - 1];
    const b = dense[i];
    let left = Math.hypot(b.x - a.x, b.y - a.y);
    while (carried + left >= step) {
      const u = (step - carried) / left;
      a = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      even.push(a);
      left = Math.hypot(b.x - a.x, b.y - a.y);
      carried = 0;
    }
    carried += left;
  }
  const length = (even.length - 1) * step;
  const sample = (distance: number) => {
    const f = Math.max(0, Math.min(even.length - 1, distance / step));
    const i = Math.min(even.length - 2, Math.floor(f));
    const a = even[Math.max(0, i)],
      b = even[Math.max(0, i) + 1] || a;
    return { x: a.x + (b.x - a.x) * (f - i), y: a.y + (b.y - a.y) * (f - i) };
  };
  return {
    length,
    at: sample,
    heading(distance) {
      const a = sample(distance - step),
        b = sample(distance + step);
      const size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / size, y: (b.y - a.y) / size };
    },
  };
}

/** Furthest travel distance whose point is at or above page height `y`. */
export function distanceAtHeight(path: Path, y: number, step = 12) {
  let reached = 0;
  for (let d = 0; d <= path.length; d += step) if (path.at(d).y <= y) reached = d;
  return path.at(path.length).y <= y ? path.length : reached;
}

/** Scrolling only builds forward: the furthest point reached never moves back. */
export function createFront(initial = 0) {
  let furthest = initial;
  return {
    reach(value: number) {
      if (value > furthest) furthest = value;
      return furthest;
    },
    get value() {
      return furthest;
    },
  };
}
