// Checks the SVG tracer on shapes whose outline is known exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../js/contour.js');

const N = 256;
const EXTENT = 1.25;
const SIZE = 1000;
const RADIUS = 400; // SVG units per unit of the grid's coordinates

// Samples f(x, y) the way the renderer's grid does: row 0 at the bottom.
function sample(f) {
  const g = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (((i + 0.5) / N) * 2 - 1) * EXTENT;
      const y = (((j + 0.5) / N) * 2 - 1) * EXTENT;
      g[j * N + i] = f(x, y);
    }
  return g;
}

// Points along every curve of a path, back in the grid's coordinates.
function pointsOf(d) {
  const pts = [];
  const re = /([MLC])([^MLCZ]*)/g;
  let cur = null;
  let m;
  while ((m = re.exec(d))) {
    const v = m[2].trim().split(/[ ,]+/).map(Number);
    if (m[1] === 'M' || m[1] === 'L') {
      cur = [v[0], v[1]];
      pts.push(cur);
    } else {
      const [x1, y1, x2, y2, x3, y3] = v;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        const u = 1 - t;
        pts.push([
          u * u * u * cur[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * cur[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ]);
      }
      cur = [x3, y3];
    }
  }
  return pts.map(([x, y]) => [(x - SIZE / 2) / RADIUS, (SIZE / 2 - y) / RADIUS]);
}

const pathOf = (svg, id) => svg.match(new RegExp(`<path id="${id}"[^>]* d="([^"]*)"`))[1];

test('a circle comes out as one smooth loop on the circle', () => {
  const R = 0.6;
  const grid = sample((x, y) => R - Math.hypot(x, y));
  const { svg, stats } = C.buildSVG(grid, N, EXTENT, { size: SIZE, radius: RADIUS, levels: [0] });
  assert.equal(stats.loops, 1);
  assert.ok(stats.curves >= 6 && stats.curves <= 24, `${stats.curves} curves`);
  let worst = 0;
  for (const [x, y] of pointsOf(pathOf(svg, 'snowflake'))) worst = Math.max(worst, Math.abs(Math.hypot(x, y) - R));
  assert.ok(worst * RADIUS < 0.1, `off the circle by ${(worst * RADIUS).toFixed(3)} SVG units`);
});

test('a ring is two loops, and its inner contour is traced too', () => {
  const grid = sample((x, y) => 0.25 - Math.abs(Math.hypot(x, y) - 0.6));
  const { svg, stats } = C.buildSVG(grid, N, EXTENT, { size: SIZE, radius: RADIUS, levels: [0, 0.1] });
  assert.equal(stats.loops, 4);
  for (const [x, y] of pointsOf(pathOf(svg, 'snowflake'))) {
    const r = Math.hypot(x, y);
    assert.ok(Math.min(Math.abs(r - 0.35), Math.abs(r - 0.85)) * RADIUS < 0.1);
  }
  for (const [x, y] of pointsOf(pathOf(svg, 'level-1'))) {
    const r = Math.hypot(x, y);
    assert.ok(Math.min(Math.abs(r - 0.45), Math.abs(r - 0.75)) * RADIUS < 0.1);
  }
});

test('a square keeps its straight sides and gets its corners back', () => {
  const R = 0.6;
  const grid = sample((x, y) => R - Math.max(Math.abs(x), Math.abs(y)));
  const { svg, stats } = C.buildSVG(grid, N, EXTENT, { size: SIZE, radius: RADIUS, levels: [0] });
  assert.equal(stats.loops, 1);
  const pts = pointsOf(pathOf(svg, 'snowflake'));
  let worst = 0;
  let reach = 0;
  for (const [x, y] of pts) {
    worst = Math.max(worst, Math.abs(Math.max(Math.abs(x), Math.abs(y)) - R));
    reach = Math.max(reach, Math.min(Math.abs(x), Math.abs(y)));
  }
  assert.ok(worst * RADIUS < 0.05, `off the square by ${(worst * RADIUS).toFixed(3)} SVG units`);
  // Marching squares alone would cut each corner off about half a cell short.
  assert.ok((R - reach) * RADIUS < 0.05, `corners ${((R - reach) * RADIUS).toFixed(3)} SVG units short`);
});

test('a small round hole stays round', () => {
  const R = 0.02; // two cells
  const grid = sample((x, y) => R - Math.hypot(x - 0.003, y + 0.002));
  const { svg } = C.buildSVG(grid, N, EXTENT, { size: SIZE, radius: RADIUS, levels: [0], minArea: 0 });
  for (const [x, y] of pointsOf(pathOf(svg, 'snowflake'))) {
    const off = Math.abs(Math.hypot(x - 0.003, y + 0.002) - R) * RADIUS;
    assert.ok(off < 0.6, `off the circle by ${off.toFixed(3)} SVG units`);
  }
});

test('specks below the area threshold are dropped', () => {
  const grid = sample((x, y) => Math.max(0.6 - Math.hypot(x, y), 0.012 - Math.hypot(x - 1, y - 1)));
  const { stats } = C.buildSVG(grid, N, EXTENT, { size: SIZE, radius: RADIUS, levels: [0], minArea: 100 });
  assert.equal(stats.loops, 1);
  assert.equal(stats.dropped, 1);
});
