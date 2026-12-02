/*
 * A stack: flakes cut one per layer, each taken a step further along a path
 * through the field, and piled up.
 *
 * The path is drawn in the plane of two chosen axes (the slice's place x, y,
 * z, w, or one of its turns), and the layers are spaced evenly along it, so
 * neighbouring layers always differ by the same amount whatever the path's
 * shape. The top layer is the flake itself; the others lie behind it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Stack = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAU = 2 * Math.PI;

  // What a layer can shift along. `k` is the flake parameter it moves.
  const AXES = [
    { k: 'w', label: 'w' },
    { k: 'cx', label: 'x' },
    { k: 'cy', label: 'y' },
    { k: 'cz', label: 'z' },
    { k: 'rxy', label: 'turn xy', angle: true },
    { k: 'rxz', label: 'turn xz', angle: true },
    { k: 'ryz', label: 'turn yz', angle: true },
    { k: 'rxw', label: 'turn xw', angle: true },
    { k: 'ryw', label: 'turn yw', angle: true },
    { k: 'rzw', label: 'turn zw', angle: true },
  ];

  /*
   * The shapes a path can have. `curve(u)`, u in [0, 1], draws it in the plane
   * (first axis, second axis), starting at the origin and leaving along the
   * first axis; its size does not matter, it is scaled to the step.
   * A closed path comes back to its start, so the bottom layer is one step
   * from the top one. `two` says whether the second axis is used.
   */
  const PATHS = [
    { id: 'line', label: 'Straight line', closed: false, two: false, curve: (u) => [u, 0] },
    { id: 'bounce', label: 'There and back', closed: false, two: false, curve: (u) => [1 - Math.abs(2 * u - 1), 0] },
    { id: 'loop', label: 'Closed loop', closed: true, two: true, curve: (u) => [Math.sin(TAU * u), 1 - Math.cos(TAU * u)] },
    { id: 'eight', label: 'Figure-8', closed: true, two: true, curve: (u) => [Math.sin(TAU * u), Math.sin(TAU * u) * Math.cos(TAU * u)] },
    {
      id: 'spiral', label: 'Spiral', closed: false, two: true,
      curve: (u) => {
        const a = 2 * TAU * u; // two turns, widening
        return [a * Math.cos(a), a * Math.sin(a)];
      },
    },
  ];

  const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v) || 0));

  /*
   * Where each of n layers sits along a path: n pairs (first axis, second
   * axis), flat, starting at 0, 0. Neighbours are `step` apart measured along
   * the path.
   *
   * With `count`, the same stretch of path (from the first layer to the last)
   * is given as that many evenly spaced points instead: a tower's slices.
   */
  function offsets(n, pathIndex, step, count) {
    const path = PATHS[whole(pathIndex, 0, PATHS.length - 1)];
    const m = count || n;
    const out = new Float64Array(2 * m);
    if (n < 2 || m < 2 || !step) return out;

    // Walk the curve finely, measuring it.
    const M = 4096;
    const xs = new Float64Array(M + 1);
    const ys = new Float64Array(M + 1);
    const len = new Float64Array(M + 1);
    for (let i = 0; i <= M; i++) {
      const p = path.curve(i / M);
      xs[i] = p[0];
      ys[i] = p[1];
      if (i) len[i] = len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    }
    // A closed path is shared out among n gaps, an open one among n - 1.
    const gaps = path.closed ? n : n - 1;
    const scale = (gaps * Math.abs(step)) / len[M];
    const sign = step < 0 ? -1 : 1;
    let i = 0;
    for (let k = 0; k < m; k++) {
      const at = (len[M] * (k / (m - 1)) * (n - 1)) / gaps;
      while (i < M - 1 && len[i + 1] < at) i++;
      const span = len[i + 1] - len[i];
      const t = span > 0 ? (at - len[i]) / span : 0;
      out[2 * k] = sign * scale * (xs[i] + (xs[i + 1] - xs[i]) * t);
      out[2 * k + 1] = scale * (ys[i] + (ys[i + 1] - ys[i]) * t);
    }
    return out;
  }

  const wrapAngle = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

  /*
   * The flakes of a stack, bottom layer first. Each is a copy of the state
   * with the chosen parameters shifted; the last one is the state unshifted.
   * With `count`, that many slices over the same stretch of path: a tower.
   */
  function layers(st, count) {
    const layersN = whole(st.stackN, 1, 64);
    const n = count || layersN;
    const path = PATHS[whole(st.stackPath, 0, PATHS.length - 1)];
    const A = AXES[whole(st.stackA, 0, AXES.length - 1)];
    const B = AXES[whole(st.stackB, 0, AXES.length - 1)];
    const off = offsets(layersN, st.stackPath, st.stackStep, n);
    const out = [];
    for (let k = 0; k < n; k++) {
      const j = n - 1 - k; // steps down from the top
      const s = { ...st };
      s[A.k] += off[2 * j];
      if (path.two && B.k !== A.k) s[B.k] += off[2 * j + 1];
      if (A.angle) s[A.k] = wrapAngle(s[A.k]);
      if (B.angle) s[B.k] = wrapAngle(s[B.k]);
      out.push(s);
    }
    return out;
  }

  /*
   * How far each cell of a mask is from the mask's edge, in cells (0 outside).
   * A two-pass chamfer transform: exact along rows, columns and diagonals,
   * within a few per cent elsewhere.
   */
  function depth(mask, N) {
    const BIG = 1e9;
    const D = 1.41421356;
    const d = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) d[k] = mask[k] ? BIG : 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        if (!d[k]) continue;
        if (i === 0 || j === 0 || i === N - 1 || j === N - 1) {
          d[k] = 1;
          continue;
        }
        let m = Math.min(d[k - 1] + 1, d[k - N] + 1, d[k - N - 1] + D, d[k - N + 1] + D);
        if (m < d[k]) d[k] = m;
      }
    }
    for (let j = N - 2; j > 0; j--) {
      for (let i = N - 2; i > 0; i--) {
        const k = j * N + i;
        if (!d[k]) continue;
        const m = Math.min(d[k + 1] + 1, d[k + N] + 1, d[k + N + 1] + D, d[k + N - 1] + D);
        if (m < d[k]) d[k] = m;
      }
    }
    return d;
  }

  // The cell deepest inside a mask: { i, j, depth }, or null for an empty mask.
  function deepest(mask, N, d) {
    const dist = d || depth(mask, N);
    let best = -1;
    for (let k = 0; k < N * N; k++) if (dist[k] > 0 && (best < 0 || dist[k] > dist[best])) best = k;
    return best < 0 ? null : { i: best % N, j: Math.floor(best / N), depth: dist[best] };
  }

  /*
   * Places for alignment holes: up to two cells that are inside every layer
   * and at least `need` cells from the nearest edge of any of them, as far
   * apart as they can be. `common` is 1 where every layer is solid.
   * Two pins through all the layers fix both where a layer lies and how it
   * is turned.
   */
  function pins(common, N, need) {
    const d = depth(common, N);
    const first = deepest(common, N, d);
    if (!first || first.depth < need) return [];
    let best = -1;
    let far = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        if (d[k] < need) continue;
        const r = Math.hypot(i - first.i, j - first.j);
        if (r > far) {
          far = r;
          best = k;
        }
      }
    }
    const out = [first];
    // The second pin has to clear the first, with a pin's width of material between them.
    if (best >= 0 && far >= 4 * need) out.push({ i: best % N, j: Math.floor(best / N), depth: d[best] });
    return out;
  }

  // A whole number as strokes of a seven-segment display: path data in a box
  // h tall, starting at x, y (top left), y down. For engraving a layer's number.
  function digits(text, x, y, h) {
    const w = 0.5 * h;
    const gap = 0.28 * h;
    const SEG = {
      a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1],
      e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5],
    };
    const ON = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
    const r = (v) => Math.round(v * 1000) / 1000;
    let d = '';
    let at = x;
    for (const ch of String(text)) {
      for (const s of ON[+ch] || '') {
        const q = SEG[s];
        d += `M${r(at + q[0] * w)} ${r(y + q[1] * h)}L${r(at + q[2] * w)} ${r(y + q[3] * h)}`;
      }
      at += w + gap;
    }
    return { d, width: String(text).length * (w + gap) - gap };
  }

  return { AXES, PATHS, offsets, layers, depth, deepest, pins, digits };
});
