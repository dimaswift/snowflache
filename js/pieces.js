/*
 * Connected pieces of the flake on a grid of the solid function, for "largest
 * piece only".
 *
 * A piece is a set of inside cells (value > 0) joined edge to edge. Two cells
 * that touch only at a corner are joined when the mean of the four cells around
 * that corner is positive: the same rule the contour tracer uses for a saddle,
 * so the pieces here are exactly the outlines the SVG would draw.
 *
 * The grid is scanned once into runs (stretches of inside cells in a row), and
 * the runs are joined with union-find, so a large grid costs little memory.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Pieces = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Runs, their pieces and the largest piece of an N x N grid (row-major).
  function label(grid, N) {
    let cap = 1 << 14;
    let X0 = new Int32Array(cap);
    let X1 = new Int32Array(cap);
    const rowStart = new Int32Array(N + 1);
    let n = 0;
    for (let j = 0; j < N; j++) {
      rowStart[j] = n;
      const base = j * N;
      let i = 0;
      while (i < N) {
        if (!(grid[base + i] > 0)) {
          i++;
          continue;
        }
        const a = i++;
        while (i < N && grid[base + i] > 0) i++;
        if (n === cap) {
          cap *= 2;
          const g0 = new Int32Array(cap);
          const g1 = new Int32Array(cap);
          g0.set(X0);
          g1.set(X1);
          X0 = g0;
          X1 = g1;
        }
        X0[n] = a;
        X1[n] = i; // one past the run's last cell
        n++;
      }
    }
    rowStart[N] = n;

    const parent = new Int32Array(n);
    for (let k = 0; k < n; k++) parent[k] = k;
    const find = (k) => {
      while (parent[k] !== k) {
        parent[k] = parent[parent[k]];
        k = parent[k];
      }
      return k;
    };
    const union = (a, b) => {
      a = find(a);
      b = find(b);
      if (a !== b) parent[b] = a;
    };

    for (let j = 1; j < N; j++) {
      let p = rowStart[j - 1];
      const pe = rowStart[j];
      const up = (j - 1) * N;
      const at = j * N;
      for (let r = rowStart[j]; r < rowStart[j + 1]; r++) {
        const a = X0[r];
        const b = X1[r];
        while (p < pe && X1[p] < a) p++;
        for (let q = p; q < pe && X0[q] <= b; q++) {
          const pa = X0[q];
          const pb = X1[q];
          if (pa < b && pb > a) {
            union(r, q);
          } else if (pb === a) {
            // Corner to corner, the run below ending where this one starts.
            if (grid[up + a - 1] + grid[up + a] + grid[at + a - 1] + grid[at + a] > 0) union(r, q);
          } else if (pa === b) {
            if (grid[up + b - 1] + grid[up + b] + grid[at + b - 1] + grid[at + b] > 0) union(r, q);
          }
        }
      }
    }

    const area = new Float64Array(n);
    let main = -1;
    let pieces = 0;
    for (let k = 0; k < n; k++) area[find(k)] += X1[k] - X0[k];
    for (let k = 0; k < n; k++) {
      if (parent[k] !== k) continue;
      pieces++;
      if (main < 0 || area[k] > area[main]) main = k;
    }
    return { X0, X1, rowStart, runs: n, find, main, pieces, mainArea: main < 0 ? 0 : area[main] };
  }

  /*
   * Takes every piece but the largest out of the grid, in place: their cells
   * become negative, so no contour is drawn around them at any level.
   */
  function dropIslands(grid, N) {
    const L = label(grid, N);
    let cells = 0;
    for (let j = 0; j < N; j++) {
      for (let r = L.rowStart[j]; r < L.rowStart[j + 1]; r++) {
        if (L.find(r) === L.main) continue;
        for (let k = j * N + L.X0[r], e = j * N + L.X1[r]; k < e; k++) {
          grid[k] = -grid[k];
          cells++;
        }
      }
    }
    return { pieces: L.pieces, removedCells: cells, mainCells: L.mainArea };
  }

  /*
   * A mask for the renderer: 0 on the islands, 255 everywhere else.
   *
   * The picture is sharper than the grid, so a pixel on an island's rim can sit
   * in a grid cell that is outside. The island's 0 is therefore spread `band`
   * cells outward, each empty cell taking the label of its nearest piece (the
   * largest piece wins a tie). Whatever the grid does not see stays kept: a
   * hairline of the largest piece is never erased.
   */
  function keepMask(grid, N, band) {
    const L = label(grid, N);
    let lab = new Uint8Array(N * N); // 0 empty, 1 island, 2 largest piece
    let lo = N;
    let hi = -1;
    for (let j = 0; j < N; j++) {
      for (let r = L.rowStart[j]; r < L.rowStart[j + 1]; r++) {
        const isMain = L.find(r) === L.main;
        lab.fill(isMain ? 2 : 1, j * N + L.X0[r], j * N + L.X1[r]);
        if (!isMain) {
          if (j < lo) lo = j;
          if (j > hi) hi = j;
        }
      }
    }
    const mask = new Uint8Array(N * N).fill(255);
    if (hi < 0) return { mask, pieces: L.pieces }; // one piece: nothing to drop

    // Only the rows near an island can change.
    const passes = band == null ? 2 : band;
    for (let pass = 0; pass < passes; pass++) {
      const j0 = Math.max(1, lo - pass - 1);
      const j1 = Math.min(N - 2, hi + pass + 1);
      const next = lab.slice();
      for (let j = j0; j <= j1; j++) {
        for (let k = j * N + 1, e = j * N + N - 1; k < e; k++) {
          if (lab[k] !== 0) continue;
          let m = lab[k - 1];
          let v = lab[k + 1];
          if (v > m) m = v;
          for (let o = -N - 1; o <= -N + 1; o++) {
            v = lab[k + o];
            if (v > m) m = v;
            v = lab[k + o + 2 * N];
            if (v > m) m = v;
          }
          next[k] = m;
        }
      }
      lab = next;
    }
    const a = Math.max(0, lo - passes) * N;
    const b = Math.min(N, hi + passes + 1) * N;
    for (let k = a; k < b; k++) if (lab[k] === 1) mask[k] = 0;
    return { mask, pieces: L.pieces };
  }

  return { label, dropIslands, keepMask };
});
