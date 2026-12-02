/*
 * From a grid of the solid function to SVG paths.
 *
 * Marching squares gives closed loops with a vertex on every grid edge the
 * contour crosses. Each loop is then split at its corners (the creases the
 * mirrors make) and the smooth runs between them are fitted with cubic Beziers
 * whose tangents come from the dense loop, so the paths are light and still
 * follow the contour to a set tolerance.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Contour = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Closed loops of `grid` (N x N, row-major) at `level`, as flat [x, y, ...]
  // arrays in grid coordinates. "Inside" is value > level.
  function trace(grid, N, level) {
    const slot = new Map(); // grid edge id -> index into the arrays below
    const ex = [];
    const ey = [];
    const l0 = [];
    const l1 = [];

    // Edge ids: 2 * cell for the edge going right from a grid point, + 1 for the one going up.
    function edge(id) {
      let s = slot.get(id);
      if (s !== undefined) return s;
      s = ex.length;
      slot.set(id, s);
      const horiz = (id & 1) === 0;
      const cell = id >> 1;
      const i = cell % N;
      const j = (cell - i) / N;
      const v0 = grid[cell];
      const v1 = horiz ? grid[cell + 1] : grid[cell + N];
      let t = (level - v0) / (v1 - v0);
      if (!(t >= 0 && t <= 1)) t = 0.5;
      ex.push(horiz ? i + t : i);
      ey.push(horiz ? j : j + t);
      l0.push(-1);
      l1.push(-1);
      return s;
    }
    function seg(a, b) {
      const sa = edge(a);
      const sb = edge(b);
      if (l0[sa] < 0) l0[sa] = sb;
      else l1[sa] = sb;
      if (l0[sb] < 0) l0[sb] = sa;
      else l1[sb] = sa;
    }

    for (let j = 0; j < N - 1; j++) {
      const row = j * N;
      for (let i = 0; i < N - 1; i++) {
        const c0 = row + i;
        const a = grid[c0] > level;
        const b = grid[c0 + 1] > level;
        const c = grid[c0 + N + 1] > level;
        const d = grid[c0 + N] > level;
        const idx = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const B = 2 * c0;
        const L = 2 * c0 + 1;
        const R = 2 * (c0 + 1) + 1;
        const T = 2 * (c0 + N);
        switch (idx) {
          case 1: case 14: seg(L, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(L, R); break;
          case 4: case 11: seg(R, T); break;
          case 6: case 9: seg(B, T); break;
          case 7: case 8: seg(L, T); break;
          default: {
            // Saddle: the cell's mean decides which pair of corners is joined.
            const mid = (grid[c0] + grid[c0 + 1] + grid[c0 + N + 1] + grid[c0 + N]) / 4 > level;
            if ((idx === 5) === mid) {
              seg(B, R);
              seg(L, T);
            } else {
              seg(L, B);
              seg(R, T);
            }
          }
        }
      }
    }

    const n = ex.length;
    const seen = new Uint8Array(n);
    const loops = [];
    for (let s = 0; s < n; s++) {
      if (seen[s]) continue;
      const pts = [];
      let prev = -1;
      let cur = s;
      let closed = false;
      for (;;) {
        seen[cur] = 1;
        pts.push(ex[cur], ey[cur]);
        const nx = l0[cur] !== prev ? l0[cur] : l1[cur];
        if (nx < 0) break; // open: the contour left the grid
        if (nx === s) {
          closed = true;
          break;
        }
        if (seen[nx]) break;
        prev = cur;
        cur = nx;
      }
      if (closed && pts.length >= 6) loops.push(pts);
    }
    return loops;
  }

  function area(P) {
    let a = 0;
    const n = P.length / 2;
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      a += P[2 * k] * P[2 * m + 1] - P[2 * m] * P[2 * k + 1];
    }
    return a / 2;
  }

  /*
   * Marching squares cuts off a corner that lies inside a grid cell: the loop
   * gets the two points where it crosses that cell's edges, not the apex. Where
   * two neighbouring vertices turn the same way between straight stretches, put
   * the apex back at the meeting point of the two sides' lines.
   */
  function sharpen(X, Y, cell) {
    const n = X.length;
    if (n < 12) return [X, Y];
    const turn = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const a = (k - 1 + n) % n;
      const b = (k + 1) % n;
      const ux = X[k] - X[a], uy = Y[k] - Y[a];
      const vx = X[b] - X[k], vy = Y[b] - Y[k];
      turn[k] = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    }
    const NX = X.slice();
    const NY = Y.slice();
    const drop = new Uint8Array(n);
    let dropped = 0;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      if (drop[k] || drop[k1]) continue;
      const t0 = turn[k];
      const t1 = turn[k1];
      if (t0 * t1 <= 0 || Math.abs(t0) < 0.25 || Math.abs(t1) < 0.25 || Math.abs(t0 + t1) < 0.9) continue;
      const a1 = (k - 1 + n) % n, a2 = (k - 2 + n) % n;
      const b1 = (k + 2) % n, b2 = (k + 3) % n;
      // A tight smooth bend turns at every vertex; a corner has straight sides.
      const lim = 0.5 * Math.min(Math.abs(t0), Math.abs(t1));
      if (Math.abs(turn[a1]) > lim || Math.abs(turn[b1]) > lim) continue;
      const d1x = X[a1] - X[a2], d1y = Y[a1] - Y[a2];
      const d2x = X[b1] - X[b2], d2y = Y[b1] - Y[b2];
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-12) continue;
      const rx = X[b1] - X[a1], ry = Y[b1] - Y[a1];
      const t = (rx * d2y - ry * d2x) / den; // along the first side, past a1
      const u = (rx * d1y - ry * d1x) / den; // along the second side, back past b1
      if (t <= 0 || u <= 0) continue;
      const ax = X[a1] + t * d1x;
      const ay = Y[a1] + t * d1y;
      // The apex has to be in the cell the cut went through.
      if (Math.hypot(ax - (X[k] + X[k1]) / 2, ay - (Y[k] + Y[k1]) / 2) > 1.5 * cell) continue;
      NX[k] = ax;
      NY[k] = ay;
      drop[k1] = 1;
      dropped++;
    }
    if (!dropped) return [X, Y];
    const OX = [];
    const OY = [];
    for (let k = 0; k < n; k++) {
      if (drop[k]) continue;
      OX.push(NX[k]);
      OY.push(NY[k]);
    }
    return [OX, OY];
  }

  // One closed loop (flat [x, y, ...], output units) as SVG path data.
  // `cell` is the grid's spacing in the same units; with it, cut corners are restored.
  // `decimals` is how many digits the coordinates keep (2 unless given).
  function fitLoop(P, tol, cell, decimals) {
    const q = Math.pow(10, decimals == null ? 2 : decimals);
    const num = (v) => String(Math.round(v * q) / q);
    // Drop repeated points.
    let X = [];
    let Y = [];
    for (let k = 0; k < P.length; k += 2) {
      const m = X.length - 1;
      if (m >= 0 && Math.hypot(P[k] - X[m], P[k + 1] - Y[m]) < 1e-4) continue;
      X.push(P[k]);
      Y.push(P[k + 1]);
    }
    if (X.length > 1 && Math.hypot(X[0] - X[X.length - 1], Y[0] - Y[Y.length - 1]) < 1e-4) {
      X.pop();
      Y.pop();
    }
    if (cell > 0) [X, Y] = sharpen(X, Y, cell);
    let n = X.length;
    if (n < 3) return '';
    if (n < 8) {
      let d = `M${num(X[0])} ${num(Y[0])}`;
      for (let k = 1; k < n; k++) d += `L${num(X[k])} ${num(Y[k])}`;
      return d + 'Z';
    }

    // Corners: where the direction turns sharply over two vertices each way.
    const turn = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const a = (k - 2 + n) % n;
      const b = (k + 2) % n;
      const ux = X[k] - X[a];
      const uy = Y[k] - Y[a];
      const vx = X[b] - X[k];
      const vy = Y[b] - Y[k];
      turn[k] = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    }
    const CORNER = 0.7;
    const corners = [];
    for (let k = 0; k < n; k++) {
      if (turn[k] < CORNER) continue;
      const p = turn[(k - 1 + n) % n];
      const q = turn[(k + 1) % n];
      if (turn[k] > p && turn[k] >= q) corners.push(k);
    }

    // Start the loop at a corner, so that every run lies in [0, n].
    if (corners.length) {
      const s = corners[0];
      X = X.slice(s).concat(X.slice(0, s));
      Y = Y.slice(s).concat(Y.slice(0, s));
      for (let i = 0; i < corners.length; i++) corners[i] -= s;
    }
    const smoothLoop = corners.length === 0;
    const cum = new Float64Array(n + 1);
    for (let k = 1; k <= n; k++) {
      cum[k] = cum[k - 1] + Math.hypot(X[k % n] - X[k - 1], Y[k % n] - Y[k - 1]);
    }
    const px = (k) => X[((k % n) + n) % n];
    const py = (k) => Y[((k % n) + n) % n];

    // Unit tangent at k from the parabola through three of the loop's points,
    // kept inside the run [a, b] so that it never looks across a corner.
    const tan = [0, 0];
    function tangent(k, a, b) {
      let i0 = k - 2;
      let i2 = k + 2;
      if (!smoothLoop) {
        if (i0 < a) i0 = a;
        if (i2 > b) i2 = b;
      }
      let i1 = k;
      let at = 1; // which of the three points k is
      if (i0 === k) {
        i1 = Math.min(k + 1, i2);
        at = 0;
      } else if (i2 === k) {
        i1 = Math.max(k - 1, i0);
        at = 2;
      }
      const x0 = px(i0), y0 = py(i0), x1 = px(i1), y1 = py(i1), x2 = px(i2), y2 = py(i2);
      const h1 = Math.hypot(x1 - x0, y1 - y0);
      const h2 = Math.hypot(x2 - x1, y2 - y1);
      let tx = x2 - x0;
      let ty = y2 - y0;
      if (h1 > 1e-9 && h2 > 1e-9 && Math.min(h1, h2) > 0.12 * Math.max(h1, h2)) {
        let w0, w1, w2;
        if (at === 0) {
          w0 = -(2 * h1 + h2) / (h1 * (h1 + h2));
          w1 = (h1 + h2) / (h1 * h2);
          w2 = -h1 / (h2 * (h1 + h2));
        } else if (at === 1) {
          w0 = -h2 / (h1 * (h1 + h2));
          w1 = (h2 - h1) / (h1 * h2);
          w2 = h1 / (h2 * (h1 + h2));
        } else {
          w0 = h2 / (h1 * (h1 + h2));
          w1 = -(h1 + h2) / (h1 * h2);
          w2 = (h1 + 2 * h2) / (h2 * (h1 + h2));
        }
        const qx = w0 * x0 + w1 * x1 + w2 * x2;
        const qy = w0 * y0 + w1 * y1 + w2 * y2;
        // Keep the parabola's answer only if it agrees with the chord's direction.
        if (qx * tx + qy * ty > 0) {
          tx = qx;
          ty = qy;
        }
      }
      const l = Math.hypot(tx, ty) || 1;
      tan[0] = tx / l;
      tan[1] = ty / l;
      return tan;
    }

    let d = `M${num(X[0])} ${num(Y[0])}`;

    function fit(a, b, ra, rb, depth) {
      const ax = px(a), ay = py(a), bx = px(b), by = py(b);
      tangent(a, ra, rb);
      const tax = tan[0], tay = tan[1];
      tangent(b, ra, rb);
      const tbx = tan[0], tby = tan[1];
      const chord = Math.hypot(bx - ax, by - ay);
      const phi = Math.acos(Math.max(-1, Math.min(1, tax * tbx + tay * tby)));
      const c4 = Math.cos(Math.min(phi, 2.4) / 4);
      const hl = chord / (3 * c4 * c4); // exact for a circular arc
      const c1x = ax + tax * hl, c1y = ay + tay * hl;
      const c2x = bx - tbx * hl, c2y = by - tby * hl;

      if (b - a > 1 && depth < 40) {
        let worst = 0;
        let wk = -1;
        const span = cum[b] - cum[a];
        for (let k = a + 1; k < b; k++) {
          const qx = px(k), qy = py(k);
          let t = (cum[k] - cum[a]) / span;
          let ex = 0, ey = 0;
          for (let it = 0; it < 3; it++) {
            const u = 1 - t;
            const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
            ex = b0 * ax + b1 * c1x + b2 * c2x + b3 * bx - qx;
            ey = b0 * ay + b1 * c1y + b2 * c2y + b3 * by - qy;
            if (it === 2) break;
            const dx = 3 * (u * u * (c1x - ax) + 2 * u * t * (c2x - c1x) + t * t * (bx - c2x));
            const dy = 3 * (u * u * (c1y - ay) + 2 * u * t * (c2y - c1y) + t * t * (by - c2y));
            const dd = dx * dx + dy * dy;
            if (dd < 1e-12) break;
            t = Math.min(1, Math.max(0, t - (ex * dx + ey * dy) / dd));
          }
          const err = Math.hypot(ex, ey);
          if (err > worst) {
            worst = err;
            wk = k;
          }
        }
        const tooBent = phi > 1.2;
        if (worst > tol || tooBent) {
          // Split at the worst point, or halfway along if only the bend is too large.
          let m = wk;
          if (worst <= tol || m <= a || m >= b) {
            const half = cum[a] + span / 2;
            m = a + 1;
            while (m < b - 1 && cum[m] < half) m++;
          }
          fit(a, m, ra, rb, depth + 1);
          fit(m, b, ra, rb, depth + 1);
          return;
        }
      }
      d += `C${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(bx)} ${num(by)}`;
    }

    if (smoothLoop) {
      // No corners: three runs joined smoothly, so no single curve has to close on itself.
      const a = Math.floor(n / 3);
      const b = Math.floor((2 * n) / 3);
      fit(0, a, 0, n, 0);
      fit(a, b, 0, n, 0);
      fit(b, n, 0, n, 0);
    } else {
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i];
        const b = i + 1 < corners.length ? corners[i + 1] : n;
        fit(a, b, a, b, 0);
      }
    }
    return d + 'Z';
  }

  /*
   * The SVG. `grid` holds the solid function on N x N samples over
   * [-extent, extent]^2 (row 0 at the bottom). `levels[0]` is the outline
   * (filled, even-odd), the rest are inner contours (stroked).
   */
  /*
   * Path data for the contours of `grid` at each of opt.levels, in the units
   * of a square opt.size across in which the flake's radius is opt.radius:
   * { paths: [one string per level], stats }.
   */
  function outlines(grid, N, extent, opt) {
    const size = opt.size || 1000;
    const radius = opt.radius || 400; // the flake's radius in the output's units
    const half = size / 2;
    const k = (2 * extent * radius) / N;
    const ox = half - extent * radius + 0.5 * k;
    const oy = half + extent * radius - 0.5 * k;
    const minArea = opt.minArea == null ? 3 : opt.minArea;
    const tol = opt.tol || 0.06;
    const levels = opt.levels || [0];
    const stats = { loops: 0, dropped: 0, curves: 0 };

    const paths = levels.map((level) => {
      let d = '';
      for (const loop of trace(grid, N, level)) {
        const P = new Float64Array(loop.length);
        for (let i = 0; i < loop.length; i += 2) {
          P[i] = ox + loop[i] * k;
          P[i + 1] = oy - loop[i + 1] * k;
        }
        if (Math.abs(area(P)) < minArea) {
          stats.dropped++;
          continue;
        }
        const part = fitLoop(P, tol, k, opt.decimals);
        if (!part) continue;
        stats.loops++;
        stats.curves += part.split('C').length - 1;
        d += part;
      }
      return d;
    });
    return { paths, stats };
  }

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function buildSVG(grid, N, extent, opt) {
    const size = opt.size || 1000;
    const { paths, stats } = outlines(grid, N, extent, opt);
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`);
    out.push(`<title>${esc(opt.title || 'Snowflake')}</title>`);
    if (opt.desc) out.push(`<desc>${esc(opt.desc)}</desc>`);
    if (opt.background) out.push(`<rect id="background" width="${size}" height="${size}" fill="${opt.background}"/>`);
    out.push(`<path id="snowflake" fill="${opt.fill || '#000'}" fill-rule="evenodd" d="${paths[0]}"/>`);
    if (paths.length > 1) {
      out.push(`<g id="contours" fill="none" stroke="${opt.stroke || '#888'}" stroke-width="${opt.strokeWidth || 1}" stroke-linejoin="round">`);
      for (let i = 1; i < paths.length; i++) {
        if (paths[i]) out.push(`<path id="level-${i}" d="${paths[i]}"/>`);
      }
      out.push('</g>');
    }
    out.push('</svg>');
    const svg = out.join('\n');
    stats.bytes = svg.length;
    return { svg, stats };
  }

  return { trace, area, fitLoop, outlines, buildSVG, esc };
});
