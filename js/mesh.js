/*
 * Solids for 3D printing, as triangles, and the STL file that holds them.
 *
 * Two ways to a solid:
 *  - a flat layer: the flake's outline, pushed up to a thickness. The outline
 *    is cut into triangles for the two faces, and each of its edges becomes a
 *    piece of wall;
 *  - a tower: a block of small cubes, each marked inside or outside, turned
 *    into a smooth surface (surface nets: one corner of the surface in every
 *    cube it passes through).
 *
 * Coordinates are x right, y up, z out of the layer. A triangle's corners go
 * anticlockwise seen from outside the solid.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Mesh = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- outlines

  // Twice-signed... the signed area of a closed loop [x, y, ...]: positive anticlockwise.
  function area(P) {
    let a = 0;
    const n = P.length / 2;
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      a += P[2 * k] * P[2 * m + 1] - P[2 * m] * P[2 * k + 1];
    }
    return a / 2;
  }

  function inside(P, x, y) {
    let odd = false;
    const n = P.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = P[2 * i], yi = P[2 * i + 1], xj = P[2 * j], yj = P[2 * j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  }

  // A closed loop with the points dropped that lie within tol of the line
  // between their kept neighbours (Ramer-Douglas-Peucker).
  function simplify(P, tol) {
    const n = P.length / 2;
    if (n < 8 || !(tol > 0)) return P;
    let far = 0;
    let fd = -1;
    for (let k = 1; k < n; k++) {
      const d = (P[2 * k] - P[0]) ** 2 + (P[2 * k + 1] - P[1]) ** 2;
      if (d > fd) {
        fd = d;
        far = k;
      }
    }
    const keep = new Uint8Array(n);
    keep[0] = keep[far] = 1;
    const todo = [0, far, far, n]; // index n is the first point again
    while (todo.length) {
      const b = todo.pop();
      const a = todo.pop();
      const ax = P[2 * a], ay = P[2 * a + 1];
      const bx = P[2 * (b % n)], by = P[2 * (b % n) + 1];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      let worst = 0;
      let at = -1;
      for (let k = a + 1; k < b; k++) {
        const d = Math.abs((P[2 * k] - ax) * dy - (P[2 * k + 1] - ay) * dx) / len;
        if (d > worst) {
          worst = d;
          at = k;
        }
      }
      if (worst > tol) {
        keep[at] = 1;
        todo.push(a, at, at, b);
      }
    }
    const out = [];
    for (let k = 0; k < n; k++) if (keep[k]) out.push(P[2 * k], P[2 * k + 1]);
    return out.length >= 6 ? out : P;
  }

  /*
   * Sorts loops into shapes: [{ outer, holes }]. A loop inside an even number
   * of others bounds material; inside an odd number it is a hole in the loop
   * just around it. Outer loops come back anticlockwise, holes clockwise.
   */
  function polygons(loops) {
    const L = loops
      .filter((P) => P.length >= 6)
      .map((P) => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let k = 0; k < P.length; k += 2) {
          if (P[k] < x0) x0 = P[k];
          if (P[k] > x1) x1 = P[k];
          if (P[k + 1] < y0) y0 = P[k + 1];
          if (P[k + 1] > y1) y1 = P[k + 1];
        }
        return { P, a: area(P), x0, y0, x1, y1, depth: 0, parent: -1, poly: null };
      });
    for (let i = 0; i < L.length; i++) {
      const me = L[i];
      const x = me.P[0];
      const y = me.P[1];
      for (let j = 0; j < L.length; j++) {
        const o = L[j];
        if (j === i || Math.abs(o.a) <= Math.abs(me.a) || x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1) continue;
        if (!inside(o.P, x, y)) continue;
        me.depth++;
        if (me.parent < 0 || Math.abs(o.a) < Math.abs(L[me.parent].a)) me.parent = j;
      }
    }
    const turned = (P) => {
      const out = new Array(P.length);
      for (let k = 0; k < P.length; k += 2) {
        out[k] = P[P.length - 2 - k];
        out[k + 1] = P[P.length - 1 - k];
      }
      return out;
    };
    const out = [];
    for (const l of L) {
      if (l.depth % 2) continue;
      l.poly = { outer: l.a > 0 ? l.P : turned(l.P), holes: [] };
      out.push(l.poly);
    }
    for (const l of L) {
      if (l.depth % 2 === 0 || l.parent < 0 || !L[l.parent].poly) continue;
      L[l.parent].poly.holes.push(l.a < 0 ? l.P : turned(l.P));
    }
    return out;
  }

  // ---------------------------------------------------------------- triangles

  /*
   * Cuts a shape (an anticlockwise outline with clockwise holes) into
   * triangles by ear clipping. Each hole is first joined to the outline by a
   * cut from its rightmost point, which leaves one outline with no holes.
   * Returns { xy: all the points, tri: three indices per triangle }.
   */
  function triangulate(outer, holes) {
    const X = [];
    const Y = [];
    const add = (P) => {
      const ids = [];
      for (let k = 0; k < P.length; k += 2) {
        ids.push(X.length);
        X.push(P[k]);
        Y.push(P[k + 1]);
      }
      return ids;
    };
    let ring = add(outer);
    const rings = (holes || []).map(add);
    const cross = (a, b, c) => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
    const same = (a, b) => X[a] === X[b] && Y[a] === Y[b];
    // Is point q in the triangle a, b, c (anticlockwise), edges included?
    const inTri = (a, b, c, qx, qy) => {
      const d1 = (X[b] - X[a]) * (qy - Y[a]) - (Y[b] - Y[a]) * (qx - X[a]);
      const d2 = (X[c] - X[b]) * (qy - Y[b]) - (Y[c] - Y[b]) * (qx - X[b]);
      const d3 = (X[a] - X[c]) * (qy - Y[c]) - (Y[a] - Y[c]) * (qx - X[c]);
      return d1 >= 0 && d2 >= 0 && d3 >= 0;
    };

    const rightmost = (H) => {
      let m = 0;
      for (let k = 1; k < H.length; k++) if (X[H[k]] > X[H[m]]) m = k;
      return m;
    };
    rings.sort((A, B) => X[B[rightmost(B)]] - X[A[rightmost(A)]]);

    for (const H of rings) {
      const m = rightmost(H);
      const M = H[m];
      const mx = X[M];
      const my = Y[M];
      const n = ring.length;
      // Straight right from M: the first edge of the outline in the way.
      let hitX = Infinity;
      let p = -1;
      for (let q = 0; q < n; q++) {
        const a = ring[q];
        const b = ring[(q + 1) % n];
        if (Y[a] === Y[b]) continue;
        if ((Y[a] <= my && Y[b] >= my) || (Y[b] <= my && Y[a] >= my)) {
          const x = X[a] + ((my - Y[a]) * (X[b] - X[a])) / (Y[b] - Y[a]);
          if (x >= mx && x < hitX) {
            hitX = x;
            p = X[a] > X[b] ? q : (q + 1) % n;
          }
        }
      }
      if (p < 0) {
        // The hole is not inside this outline (it should be): take the nearest point.
        let best = Infinity;
        for (let q = 0; q < n; q++) {
          const d = (X[ring[q]] - mx) ** 2 + (Y[ring[q]] - my) ** 2;
          if (d < best) {
            best = d;
            p = q;
          }
        }
      } else if (X[ring[p]] !== hitX || Y[ring[p]] !== my) {
        // The cut M - ring[p] may be blocked by a corner of the outline that
        // pokes into the triangle M, hit point, ring[p]: go to the one that
        // is closest in angle to the ray.
        const P0 = ring[p];
        const px = X[P0];
        const py = Y[P0];
        const up = py > my; // the triangle M, I, P anticlockwise or not
        let bestTan = Infinity;
        let bestDist = Infinity;
        for (let q = 0; q < n; q++) {
          const r = ring[q];
          if (X[r] < mx || (X[r] === px && Y[r] === py)) continue;
          // in the triangle (M, I, P)?
          const s1 = (hitX - mx) * (Y[r] - my) - 0 * (X[r] - mx);
          const s2 = (px - hitX) * (Y[r] - my) - (py - my) * (X[r] - hitX);
          const s3 = (mx - px) * (Y[r] - py) - (my - py) * (X[r] - px);
          const inT = up ? s1 >= 0 && s2 >= 0 && s3 >= 0 : s1 <= 0 && s2 <= 0 && s3 <= 0;
          if (!inT) continue;
          const tan = Math.abs(Y[r] - my) / (X[r] - mx || 1e-300);
          const dist = (X[r] - mx) ** 2 + (Y[r] - my) ** 2;
          if (tan < bestTan || (tan === bestTan && dist < bestDist)) {
            bestTan = tan;
            bestDist = dist;
            p = q;
          }
        }
      }
      // A point of the outline can be there more than once (earlier cuts end
      // on it): take the copy whose corner the cut actually leaves through.
      const target = ring[p];
      for (let q = 0; q < n; q++) {
        if (!same(ring[q], target)) continue;
        const a = ring[(q - 1 + n) % n];
        const b = ring[q];
        const c = ring[(q + 1) % n];
        const convex = cross(a, b, c) > 0;
        const l1 = (X[b] - X[a]) * (my - Y[a]) - (Y[b] - Y[a]) * (mx - X[a]);
        const l2 = (X[c] - X[b]) * (my - Y[b]) - (Y[c] - Y[b]) * (mx - X[b]);
        if (convex ? l1 > 0 && l2 > 0 : l1 >= 0 || l2 >= 0) {
          p = q;
          break;
        }
      }
      const joined = ring.slice(0, p + 1);
      for (let k = 0; k <= H.length; k++) joined.push(H[(m + k) % H.length]);
      joined.push(ring[p]);
      for (let q = p + 1; q < n; q++) joined.push(ring[q]);
      ring = joined;
    }

    // Ear clipping.
    const n = ring.length;
    const prev = new Int32Array(n);
    const next = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      prev[k] = (k - 1 + n) % n;
      next[k] = (k + 1) % n;
    }
    const tri = [];
    const isEar = (a, i, c) => {
      const A = ring[a], I = ring[i], C = ring[c];
      if (cross(A, I, C) <= 0) return false;
      for (let r = next[c]; r !== a; r = next[r]) {
        const R = ring[r];
        if (same(R, A) || same(R, I) || same(R, C)) continue;
        if (inTri(A, I, C, X[R], Y[R])) return false;
      }
      return true;
    };
    let left = n;
    let i = 0;
    let idle = 0;
    while (left > 3) {
      const a = prev[i];
      const c = next[i];
      let clip = isEar(a, i, c);
      if (!clip && idle > left) {
        // No ear anywhere: the outline touches itself or has run flat. Take a
        // flat corner away without a triangle, or the next bulging one as is.
        const flat = Math.abs(cross(ring[a], ring[i], ring[c])) < 1e-12;
        if (flat) {
          next[a] = c;
          prev[c] = a;
          left--;
          i = c;
          idle = 0;
          continue;
        }
        clip = cross(ring[a], ring[i], ring[c]) > 0 || idle > 3 * left;
      }
      if (clip) {
        if (cross(ring[a], ring[i], ring[c]) !== 0) tri.push(ring[a], ring[i], ring[c]);
        next[a] = c;
        prev[c] = a;
        left--;
        i = c;
        idle = 0;
      } else {
        i = c;
        idle++;
      }
    }
    if (cross(ring[prev[i]], ring[i], ring[next[i]]) !== 0) tri.push(ring[prev[i]], ring[i], ring[next[i]]);

    const xy = new Float64Array(2 * X.length);
    for (let k = 0; k < X.length; k++) {
      xy[2 * k] = X[k];
      xy[2 * k + 1] = Y[k];
    }
    return { xy, tri };
  }

  /*
   * Shapes pushed up from z0 to z1: nine numbers per triangle (three corners,
   * x y z each). The faces are the shapes cut into triangles, the walls two
   * triangles per edge of every outline and hole.
   */
  function extrude(polys, z0, z1) {
    const out = [];
    const t3 = (ax, ay, az, bx, by, bz, cx, cy, cz) => out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (const poly of polys) {
      const { xy, tri } = triangulate(poly.outer, poly.holes);
      for (let k = 0; k < tri.length; k += 3) {
        const a = 2 * tri[k], b = 2 * tri[k + 1], c = 2 * tri[k + 2];
        t3(xy[a], xy[a + 1], z1, xy[b], xy[b + 1], z1, xy[c], xy[c + 1], z1);
        t3(xy[a], xy[a + 1], z0, xy[c], xy[c + 1], z0, xy[b], xy[b + 1], z0);
      }
      for (const P of [poly.outer, ...poly.holes]) {
        const n = P.length / 2;
        for (let k = 0; k < n; k++) {
          const m = (k + 1) % n;
          const ax = P[2 * k], ay = P[2 * k + 1], bx = P[2 * m], by = P[2 * m + 1];
          t3(ax, ay, z0, bx, by, z0, bx, by, z1);
          t3(ax, ay, z0, bx, by, z1, ax, ay, z1);
        }
      }
    }
    return new Float32Array(out);
  }

  // ---------------------------------------------------------------- towers

  /*
   * In a block of nx * ny * nz values (positive inside), keeps the largest
   * piece that holds together face to face and empties the rest, in place.
   * Returns how many pieces there were.
   */
  function keepLargest(vol, nx, ny, nz) {
    const total = nx * ny * nz;
    const mark = new Uint8Array(total);
    const slab = nx * ny;
    let stack = new Int32Array(1 << 16);
    const flood = (seed, tag) => {
      let top = 0;
      let count = 0;
      stack[top++] = seed;
      mark[seed] = tag;
      while (top) {
        const v = stack[--top];
        count++;
        const k = (v / slab) | 0;
        const inSlab = v - k * slab;
        const j = (inSlab / nx) | 0;
        const i = inSlab - j * nx;
        if (top + 6 > stack.length) {
          const grown = new Int32Array(stack.length * 2);
          grown.set(stack);
          stack = grown;
        }
        let w;
        if (i > 0 && vol[(w = v - 1)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
        if (i < nx - 1 && vol[(w = v + 1)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
        if (j > 0 && vol[(w = v - nx)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
        if (j < ny - 1 && vol[(w = v + nx)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
        if (k > 0 && vol[(w = v - slab)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
        if (k < nz - 1 && vol[(w = v + slab)] > 0 && mark[w] !== tag) { mark[w] = tag; stack[top++] = w; }
      }
      return count;
    };
    let pieces = 0;
    let best = -1;
    let bestCount = 0;
    for (let v = 0; v < total; v++) {
      if (!(vol[v] > 0) || mark[v]) continue;
      pieces++;
      const c = flood(v, 1);
      if (c > bestCount) {
        bestCount = c;
        best = v;
      }
    }
    if (pieces > 1) {
      flood(best, 2);
      for (let v = 0; v < total; v++) if (vol[v] > 0 && mark[v] !== 2) vol[v] = -vol[v];
    }
    return pieces;
  }

  /*
   * A mask for a picture of the block that shows only its largest piece: 0 on
   * that piece and for `reach` cubes around it, 255 everywhere else, or null
   * when the block is one piece.
   *
   * The picture is finer than the block. So the largest piece claims the
   * empty cubes around it, for its own surface to show in full, and a loose
   * piece claims the ones around itself, so that all of its surface goes; where
   * the two meet the largest piece wins. What neither claims is masked too,
   * which removes loose slivers too thin for the block to have seen.
   */
  function looseMask(vol, nx, ny, nz, reach) {
    const total = nx * ny * nz;
    const was = new Uint8Array(total);
    for (let v = 0; v < total; v++) if (vol[v] > 0) was[v] = 1;
    if (keepLargest(vol, nx, ny, nz) < 2) return null;
    // 0 empty, 1 loose, 2 the largest piece
    let lab = new Uint8Array(total);
    for (let v = 0; v < total; v++) if (was[v]) lab[v] = vol[v] > 0 ? 2 : 1;
    const slab = nx * ny;
    for (let pass = 0; pass < (reach == null ? 3 : reach); pass++) {
      const next = lab.slice();
      for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
          let v = nx * (j + ny * k);
          for (let i = 0; i < nx; i++, v++) {
            if (lab[v]) continue;
            let m = 0;
            if (i > 0 && lab[v - 1] > m) m = lab[v - 1];
            if (i < nx - 1 && lab[v + 1] > m) m = lab[v + 1];
            if (j > 0 && lab[v - nx] > m) m = lab[v - nx];
            if (j < ny - 1 && lab[v + nx] > m) m = lab[v + nx];
            if (k > 0 && lab[v - slab] > m) m = lab[v - slab];
            if (k < nz - 1 && lab[v + slab] > m) m = lab[v + slab];
            if (m) next[v] = m;
          }
        }
      }
      lab = next;
    }
    for (let v = 0; v < total; v++) lab[v] = lab[v] === 2 ? 0 : 255;
    return lab;
  }

  /*
   * The surface of a block of values (positive inside), by surface nets.
   * Every cube of eight neighbouring values that the surface passes through
   * gets one point, at the middle of where the surface crosses the cube's
   * edges; every edge the surface crosses gets a four-cornered patch between
   * the points of the four cubes around it.
   * Returns { pos: x y z per point, in cubes; tri: three indices per triangle }.
   * The block's outermost values should be outside, or the surface is left open.
   */
  const CUBE_EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  function surfaceNets(vol, nx, ny, nz) {
    // Typed arrays that double when full: a tower has millions of triangles.
    let pos = new Float32Array(3 << 16);
    let tri = new Uint32Array(6 << 16);
    let np = 0;
    let nt = 0;
    const slab = nx * ny;
    let prev = new Int32Array(slab);
    let cur = new Int32Array(slab);
    const g = new Float64Array(8);
    const quad = (a, b, c, d, asIs) => {
      if (nt + 6 > tri.length) {
        const grown = new Uint32Array(tri.length * 2);
        grown.set(tri);
        tri = grown;
      }
      tri[nt] = a;
      tri[nt + 3] = a;
      if (asIs) {
        tri[nt + 1] = b;
        tri[nt + 2] = c;
        tri[nt + 4] = c;
        tri[nt + 5] = d;
      } else {
        tri[nt + 1] = c;
        tri[nt + 2] = b;
        tri[nt + 4] = d;
        tri[nt + 5] = c;
      }
      nt += 6;
    };
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const b = i + nx * j + slab * k;
          g[0] = vol[b];
          g[1] = vol[b + 1];
          g[2] = vol[b + nx];
          g[3] = vol[b + nx + 1];
          g[4] = vol[b + slab];
          g[5] = vol[b + slab + 1];
          g[6] = vol[b + slab + nx];
          g[7] = vol[b + slab + nx + 1];
          let mask = 0;
          for (let c = 0; c < 8; c++) if (g[c] > 0) mask |= 1 << c;
          if (mask === 0 || mask === 255) continue;

          let sx = 0, sy = 0, sz = 0, count = 0;
          for (let e = 0; e < 24; e += 2) {
            const p = CUBE_EDGES[e];
            const q = CUBE_EDGES[e + 1];
            if (((mask >> p) & 1) === ((mask >> q) & 1)) continue;
            const t = g[p] / (g[p] - g[q]);
            sx += (p & 1) + t * ((q & 1) - (p & 1));
            sy += ((p >> 1) & 1) + t * (((q >> 1) & 1) - ((p >> 1) & 1));
            sz += ((p >> 2) & 1) + t * (((q >> 2) & 1) - ((p >> 2) & 1));
            count++;
          }
          const me = np / 3;
          cur[i + nx * j] = me;
          if (np + 3 > pos.length) {
            const grown = new Float32Array(pos.length * 2);
            grown.set(pos);
            pos = grown;
          }
          pos[np] = i + sx / count;
          pos[np + 1] = j + sy / count;
          pos[np + 2] = k + sz / count;
          np += 3;

          // The three edges that leave this cube's first corner.
          const in0 = mask & 1;
          if (in0 !== ((mask >> 1) & 1) && j > 0 && k > 0) quad(me, cur[i + nx * (j - 1)], prev[i + nx * (j - 1)], prev[i + nx * j], in0);
          if (in0 !== ((mask >> 2) & 1) && i > 0 && k > 0) quad(me, prev[i + nx * j], prev[i - 1 + nx * j], cur[i - 1 + nx * j], in0);
          if (in0 !== ((mask >> 4) & 1) && i > 0 && j > 0) quad(me, cur[i - 1 + nx * j], cur[i - 1 + nx * (j - 1)], cur[i + nx * (j - 1)], in0);
        }
      }
      const swap = prev;
      prev = cur;
      cur = swap;
    }
    return { pos: pos.subarray(0, np), tri: tri.subarray(0, nt) };
  }

  // Indexed points to loose triangles, with the points scaled and moved:
  // out = pos * scale + shift, per axis.
  function soup(mesh, scale, shift) {
    const out = new Float32Array(mesh.tri.length * 3);
    for (let t = 0; t < mesh.tri.length; t++) {
      const v = 3 * mesh.tri[t];
      out[3 * t] = mesh.pos[v] * scale[0] + shift[0];
      out[3 * t + 1] = mesh.pos[v + 1] * scale[1] + shift[1];
      out[3 * t + 2] = mesh.pos[v + 2] * scale[2] + shift[2];
    }
    return out;
  }

  // ---------------------------------------------------------------- files

  // A binary STL of loose triangles (nine numbers each).
  function stl(tris, title) {
    const n = tris.length / 9;
    const out = new Uint8Array(84 + 50 * n);
    const v = new DataView(out.buffer);
    const head = String(title || 'snowflake').slice(0, 79);
    for (let i = 0; i < head.length; i++) out[i] = head.charCodeAt(i) & 127;
    v.setUint32(80, n, true);
    let p = 84;
    for (let t = 0; t < n; t++) {
      const o = 9 * t;
      const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2];
      const wx = tris[o + 6] - tris[o], wy = tris[o + 7] - tris[o + 1], wz = tris[o + 8] - tris[o + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz) || 1;
      v.setFloat32(p, nx / len, true);
      v.setFloat32(p + 4, ny / len, true);
      v.setFloat32(p + 8, nz / len, true);
      for (let c = 0; c < 9; c++) v.setFloat32(p + 12 + 4 * c, tris[o + c], true);
      p += 50;
    }
    return out;
  }

  // The same file from points and the triangles between them, each point
  // scaled and moved (out = pos * scale + shift), with no list of loose
  // triangles in between: a fine tower would need hundreds of megabytes for it.
  function stlMesh(mesh, scale, shift, title) {
    const n = mesh.tri.length / 3;
    const out = new Uint8Array(84 + 50 * n);
    const v = new DataView(out.buffer);
    const head = String(title || 'snowflake').slice(0, 79);
    for (let i = 0; i < head.length; i++) out[i] = head.charCodeAt(i) & 127;
    v.setUint32(80, n, true);
    const P = mesh.pos;
    const c = new Float32Array(9);
    let p = 84;
    for (let t = 0; t < n; t++) {
      for (let k = 0; k < 3; k++) {
        const q = 3 * mesh.tri[3 * t + k];
        c[3 * k] = P[q] * scale[0] + shift[0];
        c[3 * k + 1] = P[q + 1] * scale[1] + shift[1];
        c[3 * k + 2] = P[q + 2] * scale[2] + shift[2];
      }
      const ux = c[3] - c[0], uy = c[4] - c[1], uz = c[5] - c[2];
      const wx = c[6] - c[0], wy = c[7] - c[1], wz = c[8] - c[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz) || 1;
      v.setFloat32(p, nx / len, true);
      v.setFloat32(p + 4, ny / len, true);
      v.setFloat32(p + 8, nz / len, true);
      for (let k = 0; k < 9; k++) v.setFloat32(p + 12 + 4 * k, c[k], true);
      p += 50;
    }
    return out;
  }

  /*
   * What a set of triangles amounts to: how many, the volume they enclose and
   * the box around them, and two counts of edges:
   *   openEdges    edges with more triangles running one way along them than
   *                the other: a hole, or a triangle turned inside out. 0 for a
   *                closed surface.
   *   sharedEdges  edges where more than two triangles meet, evenly: two parts
   *                of the surface touching along a line. Closed, but some
   *                programs call it non-manifold.
   */
  function measure(tris) {
    const n = tris.length / 9;
    let vol = 0;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const edges = new Map();
    const ids = new Map();
    const id = (o) => {
      const key = tris[o] + ',' + tris[o + 1] + ',' + tris[o + 2];
      let v = ids.get(key);
      if (v === undefined) {
        v = ids.size;
        ids.set(key, v);
      }
      return v;
    };
    for (let t = 0; t < n; t++) {
      const o = 9 * t;
      const ax = tris[o], ay = tris[o + 1], az = tris[o + 2];
      const bx = tris[o + 3], by = tris[o + 4], bz = tris[o + 5];
      const cx = tris[o + 6], cy = tris[o + 7], cz = tris[o + 8];
      vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      for (let c = 0; c < 9; c++) {
        if (tris[o + c] < lo[c % 3]) lo[c % 3] = tris[o + c];
        if (tris[o + c] > hi[c % 3]) hi[c % 3] = tris[o + c];
      }
      const v = [id(o), id(o + 3), id(o + 6)];
      for (let e = 0; e < 3; e++) {
        const p = v[e];
        const q = v[(e + 1) % 3];
        const key = p < q ? p * 4294967296 + q : q * 4294967296 + p;
        edges.set(key, (edges.get(key) || 0) + (p < q ? 1 : 65536));
      }
    }
    let open = 0;
    let shared = 0;
    for (const c of edges.values()) {
      if ((c & 65535) !== c >>> 16) open++;
      else if (c !== 65537) shared++;
    }
    return { triangles: n, points: ids.size, volume: vol, lo, hi, openEdges: open, sharedEdges: shared };
  }

  return { area, inside, simplify, polygons, triangulate, extrude, keepLargest, looseMask, surfaceNets, soup, stl, stlMesh, measure };
});
