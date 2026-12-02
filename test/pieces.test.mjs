// Checks "largest piece only" on shapes whose pieces are known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../js/pieces.js');
const C = require('../js/contour.js');

const N = 128;
const sample = (f) => {
  const g = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) g[j * N + i] = f(((i + 0.5) / N) * 2 - 1, ((j + 0.5) / N) * 2 - 1);
  return g;
};
const disc = (cx, cy, r) => (x, y) => r - Math.hypot(x - cx, y - cy);
const any = (...fs) => (x, y) => Math.max(...fs.map((f) => f(x, y)));

test('the largest of three pieces is found by area', () => {
  const grid = sample(any(disc(-0.4, 0, 0.3), disc(0.5, 0.4, 0.15), disc(0.5, -0.5, 0.1)));
  const L = P.label(grid, N);
  assert.equal(L.pieces, 3);
  const cell = (2 / N) ** 2;
  assert.ok(Math.abs(L.mainArea * cell - Math.PI * 0.09) < 0.01, `area ${L.mainArea * cell}`);
});

test('dropping islands leaves one outline, holes included', () => {
  // A ring with a dot floating in its hole, and a dot outside it.
  const ring = (x, y) => 0.15 - Math.abs(Math.hypot(x, y) - 0.5);
  const grid = sample(any(ring, disc(0, 0, 0.12), disc(0.85, 0.85, 0.08)));
  assert.equal(C.trace(grid, N, 0).length, 4);
  const res = P.dropIslands(grid, N);
  assert.equal(res.pieces, 3);
  const loops = C.trace(grid, N, 0);
  assert.equal(loops.length, 2); // the ring's outer and inner outline
  // Nothing is left at a higher level around the dropped dots either.
  for (const loop of C.trace(grid, N, 0.05)) {
    for (let i = 0; i < loop.length; i += 2) {
      const x = ((loop[i] + 0.5) / N) * 2 - 1;
      const y = ((loop[i + 1] + 0.5) / N) * 2 - 1;
      const r = Math.hypot(x, y);
      assert.ok(r > 0.3 && r < 0.7, `a contour at r = ${r.toFixed(2)}`);
    }
  }
});

test('the largest piece keeps its exact outline', () => {
  const grid = sample(any(disc(-0.3, 0, 0.4), disc(0.45, 0, 0.2))); // 0.15 apart
  const alone = C.trace(sample(disc(-0.3, 0, 0.4)), N, 0);
  P.dropIslands(grid, N);
  const kept = C.trace(grid, N, 0);
  assert.equal(kept.length, 1);
  assert.deepEqual(kept[0], alone[0]);
});

test('cells that touch at a corner are joined exactly when the tracer joins them', () => {
  for (const mean of [0.2, -0.2]) {
    // Two inside cells on a diagonal; the other two cells of the block set the mean.
    const g = new Float32Array(N * N).fill(-1);
    const k = 40 * N + 40;
    g[k] = 1;
    g[k + N + 1] = 1;
    g[k + 1] = g[k + N] = 2 * mean - 1; // (1 + 1 + 2 v) / 4 = mean
    const pieces = P.label(g, N).pieces;
    const loops = C.trace(g, N, 0).length;
    assert.equal(pieces, mean > 0 ? 1 : 2);
    assert.equal(loops, pieces);
  }
});

test('the mask is 0 on an island and around it, and 255 on the largest piece', () => {
  const grid = sample(any(disc(-0.3, 0, 0.4), disc(0.6, 0, 0.15)));
  const { mask, pieces } = P.keepMask(grid, N, 2);
  assert.equal(pieces, 2);
  const at = (x, y) => mask[Math.floor(((y + 1) / 2) * N) * N + Math.floor(((x + 1) / 2) * N)];
  assert.equal(at(-0.3, 0), 255); // inside the largest piece
  assert.equal(at(0.6, 0), 0); // inside the island
  assert.equal(at(0.6 + 0.15 + 0.02, 0), 0); // just outside the island's rim
  assert.equal(at(-0.3 + 0.4 + 0.02, 0), 255); // just outside the largest piece's rim
  assert.equal(at(0.6, 0.6), 255); // far from both
  // Every inside cell of the largest piece is kept.
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * 2 - 1;
      const y = ((j + 0.5) / N) * 2 - 1;
      if (Math.hypot(x + 0.3, y) < 0.4) assert.equal(mask[j * N + i], 255);
    }
});

test('one piece gives a mask that drops nothing', () => {
  const { mask, pieces } = P.keepMask(sample(disc(0, 0, 0.5)), N, 2);
  assert.equal(pieces, 1);
  assert.ok(mask.every((v) => v === 255));
});
