// Checks the stack's path through the field, its alignment holes, and the ZIP writer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const S = require('../js/stack.js');
const Z = require('../js/zip.js');
const F = require('../js/flake.js');

const path = (id) => S.PATHS.findIndex((p) => p.id === id);
const gaps = (off, closed) => {
  const n = off.length / 2;
  const out = [];
  for (let k = 0; k < (closed ? n : n - 1); k++) {
    const m = (k + 1) % n;
    out.push(Math.hypot(off[2 * m] - off[2 * k], off[2 * m + 1] - off[2 * k + 1]));
  }
  return out;
};

test('a straight stack steps evenly along the first axis', () => {
  const off = S.offsets(8, path('line'), 0.01);
  for (let k = 0; k < 8; k++) {
    assert.ok(Math.abs(off[2 * k] - 0.01 * k) < 1e-9);
    assert.equal(off[2 * k + 1], 0);
  }
  const back = S.offsets(8, path('line'), -0.01);
  assert.ok(Math.abs(back[14] + 0.07) < 1e-9);
});

test('there and back returns to where it started', () => {
  const off = S.offsets(9, path('bounce'), 0.02);
  assert.ok(Math.abs(off[0]) < 1e-9 && Math.abs(off[16]) < 1e-9);
  assert.ok(Math.abs(off[8] - 0.08) < 1e-6); // the turn, four steps out
  for (let k = 0; k < 9; k++) assert.ok(Math.abs(off[2 * k] - off[2 * (8 - k)]) < 1e-6);
});

test('on every path, neighbouring layers are one step apart', () => {
  for (const p of S.PATHS) {
    const n = 24;
    const step = 0.015;
    const g = gaps(S.offsets(n, path(p.id), step), p.closed);
    // The step is measured along the path; the straight distance is a little
    // shorter where the path bends (most of all in a spiral's tight first
    // turn), and across the turn of "there and back".
    const lo = p.id === 'bounce' ? 0 : p.id === 'spiral' ? 0.5 * step : 0.8 * step;
    for (const d of g) assert.ok(d <= step * 1.001 && d >= lo, `${p.id}: a gap of ${d}`);
    const total = g.reduce((a, b) => a + b, 0);
    assert.ok(total > 0.9 * step * g.length, `${p.id}: the layers cover ${total}`);
  }
});

test('a closed loop and a figure-8 come back to the first layer', () => {
  for (const id of ['loop', 'eight']) {
    const off = S.offsets(16, path(id), 0.02);
    assert.ok(Math.abs(off[0]) < 1e-9 && Math.abs(off[1]) < 1e-9);
    const last = Math.hypot(off[30], off[31]); // the last layer is one step from the first
    assert.ok(last > 0.016 && last <= 0.0201, `${id}: ${last}`);
  }
  // A loop is a circle; a figure-8 crosses itself at the start, half way round.
  const loop = S.offsets(16, path('loop'), 0.02);
  const R = (16 * 0.02) / (2 * Math.PI);
  for (let k = 0; k < 16; k++) assert.ok(Math.abs(Math.hypot(loop[2 * k], loop[2 * k + 1] - R) - R) < 1e-4);
  const eight = S.offsets(16, path('eight'), 0.02);
  assert.ok(Math.hypot(eight[16], eight[17]) < 2e-3);
});

test('the layers are the flake shifted, with the flake itself on top', () => {
  const st = { ...F.DEFAULTS, stackN: 5, stackStep: 0.01, stackA: 0, stackB: 1, stackPath: path('line') };
  const ls = S.layers(st);
  assert.equal(ls.length, 5);
  assert.deepEqual(ls[4], st);
  assert.ok(Math.abs(ls[0].w - (st.w + 0.04)) < 1e-9);
  assert.equal(ls[0].cx, st.cx); // a straight path leaves the second axis alone

  const loop = S.layers({ ...st, stackPath: path('loop') });
  assert.notEqual(loop[1].cx, st.cx);
  assert.equal(loop[1].cy, st.cy);

  // A turn stays within half a turn either way.
  const turned = S.layers({ ...st, stackA: 4, stackStep: 1, rxy: 3 });
  for (const l of turned) assert.ok(l.rxy >= -Math.PI && l.rxy < Math.PI);
  // The same axis twice is just that axis.
  const same = S.layers({ ...st, stackB: 0, stackPath: path('loop') });
  assert.equal(same[0].cx, st.cx);
});

test("a tower's slices run over the same stretch of path as the stack's layers", () => {
  for (const p of S.PATHS) {
    const stack = S.offsets(9, path(p.id), 0.02);
    const fine = S.offsets(9, path(p.id), 0.02, 33); // four slices to a layer
    assert.equal(fine.length, 66);
    for (let k = 0; k < 9; k++) {
      assert.ok(Math.abs(fine[8 * k] - stack[2 * k]) < 2e-4 && Math.abs(fine[8 * k + 1] - stack[2 * k + 1]) < 2e-4, `${p.id}: layer ${k}`);
    }
  }
  const st = { ...F.DEFAULTS, stackN: 6, stackStep: 0.01, stackA: 0, stackPath: path('line') };
  const slices = S.layers(st, 21);
  assert.equal(slices.length, 21);
  assert.deepEqual(slices[20], st); // the top is still the flake itself
  assert.ok(Math.abs(slices[0].w - (st.w + 0.05)) < 1e-9); // and the bottom the stack's bottom layer
});

test('depth is the distance to the edge, and the deepest cell is the middle', () => {
  const N = 64;
  const disc = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (Math.hypot(i - 32, j - 30) < 20) disc[j * N + i] = 1;
  const d = S.depth(disc, N);
  const mid = S.deepest(disc, N, d);
  assert.ok(Math.hypot(mid.i - 32, mid.j - 30) < 1.5);
  assert.ok(Math.abs(mid.depth - 20) < 2, `depth ${mid.depth}`);
  assert.equal(d[0], 0);
  assert.equal(S.deepest(new Uint8Array(N * N), N), null);
});

test('alignment holes sit inside the common part, clear of its edge and of each other', () => {
  const N = 96;
  // Two blobs joined by a bar: room for a pin in each blob, none in the bar.
  const m = new Uint8Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const blob = Math.hypot(i - 24, j - 48) < 14 || Math.hypot(i - 72, j - 48) < 14;
      const bar = Math.abs(j - 48) < 2 && i > 24 && i < 72;
      if (blob || bar) m[j * N + i] = 1;
    }
  const p = S.pins(m, N, 6);
  assert.equal(p.length, 2);
  assert.ok(Math.abs(p[0].i - p[1].i) > 30);
  for (const q of p) assert.ok(q.depth >= 6 && m[q.j * N + q.i] === 1);
  assert.deepEqual(S.pins(m, N, 20), []); // nowhere wide enough
  const one = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (Math.hypot(i - 48, j - 48) < 10) one[j * N + i] = 1;
  assert.equal(S.pins(one, N, 6).length, 1); // room for one only
});

test('a layer number is drawn as seven-segment strokes', () => {
  const { d, width } = S.digits('18', 10, 20, 6);
  assert.equal((d.match(/M/g) || []).length, 2 + 7);
  assert.ok(width > 6 && width < 9);
  assert.ok(d.startsWith('M'));
});

test('the ZIP holds every file intact', () => {
  const files = [
    { name: 'layer-01.svg', data: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    { name: 'README.txt', data: 'Snowflake stack — 12 layers × 3 mm\n' },
    { name: 'stack.png', data: new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2, 3]) },
  ];
  const zip = Z.build(files, new Date(2026, 11, 2, 15, 30, 0));
  assert.equal(Z.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  // The end record points at a directory with three entries.
  const v = new DataView(zip.buffer);
  const end = zip.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 3);
  assert.equal(v.getUint32(v.getUint32(end + 16, true), true), 0x02014b50);

  // And a real unzip agrees, where there is one.
  const dir = mkdtempSync(join(tmpdir(), 'snowzip-'));
  try {
    writeFileSync(join(dir, 'a.zip'), zip);
    let listed;
    try {
      execFileSync('unzip', ['-q', '-o', join(dir, 'a.zip'), '-d', join(dir, 'out')]);
      listed = true;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (listed) {
      assert.equal(readFileSync(join(dir, 'out', 'README.txt'), 'utf8'), files[1].data);
      assert.deepEqual([...readFileSync(join(dir, 'out', 'stack.png'))], [...files[2].data]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
