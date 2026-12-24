import assert from 'node:assert/strict';
import test from 'node:test';
import { createFront, distanceAtHeight, smoothPath } from '../src/relay/path.ts';

const close = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} ~ ${b}`);

test('a smooth path starts and ends at its points and is evenly spaced', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 200, y: 300 },
    { x: -50, y: 700 },
    { x: 100, y: 1000 },
  ];
  const path = smoothPath(points, 6);
  close(path.at(0).x, 0, 0.001);
  close(path.at(0).y, 0, 0.001);
  close(path.at(path.length).x, 100, 6);
  close(path.at(path.length).y, 1000, 6);
  for (let d = 0; d + 30 <= path.length; d += 30) {
    const a = path.at(d),
      b = path.at(d + 30);
    close(Math.hypot(b.x - a.x, b.y - a.y), 30, 1.5);
    const way = path.heading(d);
    close(Math.hypot(way.x, way.y), 1, 1e-6);
  }
});

test('distances outside a path stay on its ends', () => {
  const path = smoothPath([
    { x: 0, y: 0 },
    { x: 0, y: 600 },
  ]);
  assert.deepEqual(path.at(-50), path.at(0));
  assert.deepEqual(path.at(path.length + 50), path.at(path.length));
});

test('page height maps to the furthest reached distance', () => {
  const path = smoothPath([
    { x: 0, y: 0 },
    { x: 0, y: 600 },
  ]);
  assert.equal(distanceAtHeight(path, -10), 0);
  close(distanceAtHeight(path, 300), 300, 12);
  assert.equal(distanceAtHeight(path, 5000), path.length);
});

test('scrolling back never rewinds the track', () => {
  const front = createFront();
  assert.equal(front.reach(400), 400);
  assert.equal(front.reach(50), 400);
  assert.equal(front.value, 400);
  assert.equal(front.reach(401), 401);
});
