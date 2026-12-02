// Checks the CPU kernel against the reference values in kinetic-field.md, section 8.
//   node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const K = require('../js/kinetic.js');

const fr = K.makeFrame({ ...K.SPEC });

// p, kin, field, solid
const TABLE = [
  [[0, 0, 0], 12.768623, 12.738442, -0.258598],
  [[0.5, 0, 0], 12.700626, 12.700626, -0.296414],
  [[-0.5, 0, 0], 12.974381, 12.700626, -0.296414],
  [[0, 1, 0], 12.642004, 12.651415, -0.345625],
  [[0, 0, 1], 13.228943, 13.221137, 0.224097],
  [[1, -2, 0.5], 12.55996, 12.55996, -0.43708],
  [[0.3, 0.7, -1.2], 13.220162, 13.220162, 0.223122],
  [[2, 3, -1], 12.902442, 12.902442, -0.094598],
  [[-1.5, -4, 2.5], 12.761511, 13.055038, -0.019842],
  [[0.05, 0.02, 0.01], 12.758908, 12.751992, -0.245048],
];

// The rest of the ORIGINAL chain (Symmetry and Composite volume), only needed here.
const smin = (a, b, k) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const sabsK = (x, k) => {
  const a = Math.abs(x);
  return k > 0 && a < k ? 0.5 * ((x * x) / k + k) : a;
};
const SMOOTH = 0.10413981958762887;
const field = (x, y, z) => K.kinetic3(fr, sabsK(x, SMOOTH), y, z);
const box = (x, y, z) => {
  const s = [3, 4.8541, 3];
  const r = Math.min(0.2448, ...s);
  const d = [Math.abs(x) - (s[0] - r), Math.abs(y) - (s[1] - r), Math.abs(z) - (s[2] - r)];
  const out = Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0));
  return r - (out + Math.min(Math.max(d[0], d[1], d[2]), 0));
};
const solid = (x, y, z) => {
  const g = box(x, y, z);
  if (g < -1) return g;
  return smin(field(x, y, z) - 12.99704, g, 1);
};

const near = (got, want, what) =>
  assert.ok(Math.abs(got - want) < 2e-6, `${what}: got ${got.toFixed(6)}, want ${want.toFixed(6)}`);

test('the rotation matrix matches the spec', () => {
  const want = [
    [0.209469, -0.328501, 0.065953, 0.918619],
    [0.719546, -0.280258, -0.595506, -0.221541],
    [-0.389116, -0.890703, 0.035451, -0.232336],
    [0.535691, -0.142092, 0.799853, -0.23039],
  ];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) near(fr.R[r][c], want[r][c], `R[${r}][${c}]`);
});

test('the lattice is a core plus a tetrahedron', () => {
  const a = 19.4454365;
  assert.deepEqual(fr.V, [
    [0, 0, 0, 0],
    [a, a, a, 0],
    [a, -a, -a, 0],
    [-a, a, -a, 0],
    [-a, -a, a, 0],
  ]);
});

test('kinetic, field and solid match the reference table', () => {
  for (const [p, kin, fld, sol] of TABLE) {
    near(K.kinetic3(fr, ...p), kin, `kin(${p})`);
    near(field(...p), fld, `field(${p})`);
    near(solid(...p), sol, `solid(${p})`);
  }
});

test('27.07% of a 40x40x40 grid over the box is solid, field in [10.625, 13.244]', () => {
  const n = 40;
  const hs = [3, 4.8541, 3];
  let inside = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (let k = 0; k < n; k++) {
        const x = -hs[0] + ((i + 0.5) / n) * 2 * hs[0];
        const y = -hs[1] + ((j + 0.5) / n) * 2 * hs[1];
        const z = -hs[2] + ((k + 0.5) / n) * 2 * hs[2];
        const f = field(x, y, z);
        lo = Math.min(lo, f);
        hi = Math.max(hi, f);
        if (solid(x, y, z) > 0) inside++;
      }
  const share = (100 * inside) / n ** 3;
  assert.ok(Math.abs(share - 27.07) < 0.01, `solid share ${share.toFixed(2)}%`);
  assert.ok(Math.abs(lo - 10.625) < 2e-3 && Math.abs(hi - 13.244) < 2e-3, `range ${lo.toFixed(3)}..${hi.toFixed(3)}`);
});

test('the slice plane agrees with the 3D path', () => {
  // A flake point (sx, sy) is the 3D point (sx, sy, 0) * SPAN.
  for (const [sx, sy] of [[0, 0], [0.3, -0.2], [-0.9, 0.4], [0.61, 0.77]]) {
    near(K.kineticSlice(fr, sx, sy), K.kinetic3(fr, sx * K.SPAN, sy * K.SPAN, 0), `slice(${sx}, ${sy})`);
  }
});

test('the fold is a kaleidoscope: every mirror image lands on the same point', () => {
  const out = [0, 0, 0];
  const n = 6;
  const [bx, by] = K.foldPoint(0.42, 0.11, n, 0, 0, out).slice(0, 2);
  for (let k = 0; k < n; k++) {
    for (const flip of [1, -1]) {
      const a = Math.atan2(0.11, 0.42) * flip + (k * 2 * Math.PI) / n;
      const r = Math.hypot(0.42, 0.11);
      K.foldPoint(r * Math.cos(a), r * Math.sin(a), n, 0, 0, out);
      near(out[0], bx, 'fold x');
      near(out[1], by, 'fold y');
    }
  }
});
