// Checks the solids made for 3D printing: outlines, triangles, towers, STL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('../js/mesh.js');

const square = (cx, cy, r) => [cx - r, cy - r, cx + r, cy - r, cx + r, cy + r, cx - r, cy + r]; // anticlockwise
const turned = (P) => {
  const out = [];
  for (let k = P.length - 2; k >= 0; k -= 2) out.push(P[k], P[k + 1]);
  return out;
};
const circle = (cx, cy, r, n) => {
  const out = [];
  for (let k = 0; k < n; k++) out.push(cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n));
  return out;
};
// The area of a triangulation, and whether every triangle is anticlockwise.
const cut = ({ xy, tri }) => {
  let sum = 0;
  let ok = true;
  for (let k = 0; k < tri.length; k += 3) {
    const a = 2 * tri[k], b = 2 * tri[k + 1], c = 2 * tri[k + 2];
    const s = ((xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[b + 1] - xy[a + 1]) * (xy[c] - xy[a])) / 2;
    if (s <= 0) ok = false;
    sum += s;
  }
  return { area: sum, anticlockwise: ok, count: tri.length / 3 };
};

test('simplifying keeps corners and drops what lies on a straight line', () => {
  const P = [];
  for (let k = 0; k < 10; k++) P.push(k, 0);
  for (let k = 0; k < 10; k++) P.push(10, k);
  for (let k = 0; k < 10; k++) P.push(10 - k, 10);
  for (let k = 0; k < 10; k++) P.push(0, 10 - k);
  const S = M.simplify(P, 0.01);
  assert.equal(S.length / 2, 4);
  assert.ok(Math.abs(M.area(S) - 100) < 1e-9);
  // A circle keeps enough points to stay within the tolerance.
  const C = M.simplify(circle(0, 0, 50, 2000), 0.05);
  assert.ok(C.length / 2 > 30 && C.length / 2 < 200, `${C.length / 2} points`);
  assert.ok(Math.abs(M.area(C) - Math.PI * 2500) / (Math.PI * 2500) < 0.002);
});

test('loops sort into shapes with their holes, however they are wound', () => {
  const polys = M.polygons([
    turned(square(0, 0, 10)), // an outline, given clockwise
    square(0, 0, 6), // a hole in it, given anticlockwise
    square(0, 0, 2), // an island in the hole
    square(30, 0, 3), // another shape
  ]);
  assert.equal(polys.length, 3);
  const big = polys.find((p) => Math.abs(M.area(p.outer)) === 400);
  assert.equal(big.holes.length, 1);
  assert.ok(M.area(big.outer) > 0 && M.area(big.holes[0]) < 0);
  for (const p of polys) assert.ok(M.area(p.outer) > 0);
});

test('a shape is cut into anticlockwise triangles that cover it exactly', () => {
  const plain = cut(M.triangulate(square(0, 0, 2), []));
  assert.equal(plain.count, 2);
  assert.ok(Math.abs(plain.area - 16) < 1e-12);

  const holed = cut(M.triangulate(square(0, 0, 10), [turned(square(-4, 0, 2)), turned(square(4, 3, 2)), turned(square(4, -4, 1))]));
  assert.ok(holed.anticlockwise);
  assert.ok(Math.abs(holed.area - (400 - 16 - 16 - 4)) < 1e-9, `area ${holed.area}`);

  // A ring: a hole nearly as large as the outline.
  const ring = cut(M.triangulate(circle(0, 0, 10, 90), [turned(circle(0, 0, 9, 70))]));
  assert.ok(ring.anticlockwise);
  assert.ok(Math.abs(ring.area - (M.area(circle(0, 0, 10, 90)) - M.area(circle(0, 0, 9, 70)))) < 1e-9);
});

test('spiky outlines with many holes are cut without gaps or overlaps', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let trial = 0; trial < 30; trial++) {
    // A star with uneven arms, and round holes on a circle inside it.
    const arms = 5 + Math.floor(rnd() * 8);
    const outer = [];
    for (let k = 0; k < arms * 12; k++) {
      const a = (2 * Math.PI * k) / (arms * 12);
      const r = 60 + 25 * Math.cos(arms * a) + 6 * Math.cos(3 * arms * a + rnd() * 0.2) + rnd();
      outer.push(r * Math.cos(a), r * Math.sin(a));
    }
    const holes = [];
    const count = 2 + Math.floor(rnd() * 6);
    for (let h = 0; h < count; h++) {
      const a = (2 * Math.PI * h) / count + rnd() * 0.1;
      holes.push(turned(circle(18 * Math.cos(a), 18 * Math.sin(a), 3 + 2 * rnd(), 10 + Math.floor(rnd() * 12))));
    }
    holes.push(turned(circle(0, 0, 4, 16)));
    const want = M.area(outer) + holes.reduce((s, h) => s + M.area(h), 0);
    const got = cut(M.triangulate(outer, holes));
    assert.ok(got.anticlockwise, `trial ${trial}: a triangle the wrong way round`);
    assert.ok(Math.abs(got.area - want) < 1e-6 * want, `trial ${trial}: area ${got.area}, want ${want}`);
  }
});

test('a layer pushed up is a closed solid of the right volume', () => {
  const polys = M.polygons([square(0, 0, 10), square(0, 0, 4), circle(30, 0, 5, 40)]);
  const tris = M.extrude(polys, 0, 3);
  const m = M.measure(tris);
  assert.equal(m.openEdges, 0);
  const want = (400 - 64 + M.area(circle(30, 0, 5, 40))) * 3;
  assert.ok(Math.abs(m.volume - want) < 1e-3, `volume ${m.volume}, want ${want}`);
  assert.deepEqual(m.lo.map((v) => +v.toFixed(3)), [-10, -10, 0]);
  assert.equal(+m.hi[2].toFixed(3), 3);
});

test('a block of values becomes a closed surface around its inside', () => {
  const n = 40;
  const vol = new Float32Array(n * n * n);
  const R = 14;
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) vol[i + n * (j + n * k)] = Math.max(-1, Math.min(1, R - Math.hypot(i - 19.5, j - 19.5, k - 19.5)));
  const mesh = M.surfaceNets(vol, n, n, n);
  const m = M.measure(M.soup(mesh, [1, 1, 1], [0, 0, 0]));
  assert.equal(m.openEdges, 0);
  const want = (4 / 3) * Math.PI * R ** 3;
  assert.ok(m.volume > 0 && Math.abs(m.volume - want) / want < 0.02, `volume ${m.volume}, want ${want}`);
  for (let v = 0; v < mesh.pos.length; v += 3) {
    const r = Math.hypot(mesh.pos[v] - 19.5, mesh.pos[v + 1] - 19.5, mesh.pos[v + 2] - 19.5);
    assert.ok(Math.abs(r - R) < 0.6, `a point ${r} from the centre`);
  }
});

test('a tower gets flat ends half a step outside its first and last slices', () => {
  // A square column: 6 slices of value 1 inside, with one empty slice either end.
  const nx = 20, ny = 20, nz = 8;
  const vol = new Float32Array(nx * ny * nz).fill(-1);
  for (let k = 1; k <= 6; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) vol[i + nx * (j + ny * k)] = Math.max(-1, Math.min(1, 6 - Math.max(Math.abs(i - 9.5), Math.abs(j - 9.5))));
  const mesh = M.surfaceNets(vol, nx, ny, nz);
  const m = M.measure(M.soup(mesh, [1, 1, 1], [0, 0, 0]));
  assert.equal(m.openEdges, 0);
  assert.ok(Math.abs(m.lo[2] - 0.5) < 1e-6 && Math.abs(m.hi[2] - 6.5) < 1e-6, `ends at ${m.lo[2]} and ${m.hi[2]}`);
  // The method rounds edges by a fraction of a cube, which a column this small feels.
  assert.ok(Math.abs(m.volume - 12 * 12 * 6) / (12 * 12 * 6) < 0.06, `volume ${m.volume}`);
});

test('only the largest piece of a block is kept', () => {
  const n = 24;
  const vol = new Float32Array(n * n * n).fill(-1);
  const ball = (cx, cy, cz, r) => {
    for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.hypot(i - cx, j - cy, k - cz) < r) vol[i + n * (j + n * k)] = 1;
  };
  ball(8, 8, 8, 6);
  ball(19, 19, 19, 2.5);
  ball(19, 5, 5, 1.5);
  assert.equal(M.keepLargest(vol, n, n, n), 3);
  assert.ok(vol[8 + n * (8 + n * 8)] > 0);
  assert.ok(vol[19 + n * (19 + n * 19)] < 0 && vol[19 + n * (5 + n * 5)] < 0);
  assert.equal(M.keepLargest(vol, n, n, n), 1);
});

test('the mask leaves the largest piece and its surroundings, and covers the rest', () => {
  const n = 28;
  const vol = new Int8Array(n * n * n).fill(-1);
  const inBall = (i, j, k, c, r) => Math.hypot(i - c[0], j - c[1], k - c[2]) < r;
  const big = [9, 9, 9];
  const small = [21, 21, 21];
  const near = [17, 9, 9]; // a loose bit two cubes off the big ball
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (inBall(i, j, k, big, 6) || inBall(i, j, k, small, 3) || inBall(i, j, k, near, 1.2)) vol[i + n * (j + n * k)] = 1;
  }
  const at = (m, c) => m[c[0] + n * (c[1] + n * c[2])];
  const mask = M.looseMask(vol, n, n, n, 2);
  assert.equal(at(mask, small), 255);
  assert.equal(at(mask, [21, 21, 25]), 255); // two cubes outside the loose ball
  assert.equal(at(mask, near), 255);
  assert.equal(at(mask, [2, 26, 2]), 255); // far from everything: nothing of the largest piece is there
  assert.equal(at(mask, [9, 9, 16]), 0); // two cubes outside the largest piece: its surface shows in full
  assert.equal(at(mask, [9, 9, 20]), 255); // five cubes outside it
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (inBall(i, j, k, big, 6)) assert.equal(mask[i + n * (j + n * k)], 0, `the largest piece is masked at ${i}, ${j}, ${k}`);
  }
  // One piece: nothing to mask.
  const one = new Int8Array(n * n * n).fill(-1);
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (inBall(i, j, k, big, 6)) one[i + n * (j + n * k)] = 1;
  assert.equal(M.looseMask(one, n, n, n, 2), null);
});

test('the STL written straight from a mesh is the one written from its triangles', () => {
  const n = 20;
  const vol = new Float32Array(n * n * n);
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) vol[i + n * (j + n * k)] = Math.max(-1, Math.min(1, 6 - Math.hypot(i - 9.5, j - 9.5, k - 9.5)));
  const mesh = M.surfaceNets(vol, n, n, n);
  const scale = [0.5, 0.5, 0.25];
  const shift = [-3, 4, 0.125];
  assert.deepEqual([...M.stlMesh(mesh, scale, shift, 'x')], [...M.stl(M.soup(mesh, scale, shift), 'x')]);
});

test('the STL file has a header, a count and fifty bytes a triangle', () => {
  const tris = M.extrude(M.polygons([square(0, 0, 1)]), 0, 2);
  const file = M.stl(tris, 'a test');
  assert.equal(file.length, 84 + 50 * (tris.length / 9));
  const v = new DataView(file.buffer);
  assert.equal(v.getUint32(80, true), 12);
  assert.equal(String.fromCharCode(...file.slice(0, 6)), 'a test');
  // The first triangle is on the top face: its normal points up, its corners are at z = 2.
  assert.equal(v.getFloat32(84 + 8, true), 1);
  assert.equal(v.getFloat32(84 + 12 + 8, true), 2);
  // Read back, the triangles are the ones written.
  const back = new Float32Array(tris.length);
  for (let t = 0; t < 12; t++) for (let c = 0; c < 9; c++) back[9 * t + c] = v.getFloat32(84 + 50 * t + 12 + 4 * c, true);
  assert.deepEqual([...back], [...tris]);
});
