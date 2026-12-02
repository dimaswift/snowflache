/*
 * Kinetic field: CPU reference (double precision).
 *
 * Follows kinetic-field.md: a lattice of 5 bodies in 4D (a core plus a regular
 * tetrahedron), a "wave" radial embedding that decides where each body starts,
 * one n-body simulation per point of space, and the summed kinetic energy as the
 * field's value.
 *
 * The renderer evaluates the same kernel on the GPU. This file is the reference
 * it is checked against, and it also drives the automatic level (the level that
 * keeps a chosen share of the flake solid).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Kinetic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NB = 5; // bodies
  const ND = 4; // dimensions

  // The flake's radius in field units: the flake is 10 units across, about the
  // height of the ORIGINAL solid's box (9.7 units).
  const SPAN = 5;

  // The ORIGINAL file's values (kinetic-field.md, section 1).
  const SPEC = Object.freeze({
    size: 55,
    rate: 15,
    density: 0.06359693915192609,
    steps: 0,
    dt: 2.3423170371563566,
    soften: 0.05,
    forceK: 2.5015061211340197,
    spread: 0.00077857,
    escape: 4611.216245283059,
    escSoft: 0.9992080111683849,
    scale: 0.043298738321925705,
    w: -3,
    cx: 0.46641,
    cy: 0.14332,
    cz: -0.72991,
    rxw: -1.16457,
    ryw: 0.59518,
    rzw: 2.35199,
    rxy: -2.13844,
    rxz: -2.9739,
    ryz: -2.15402,
  });

  function buildLattice(size) {
    const t = 1 / (2 * Math.SQRT2);
    const tetra = [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ];
    const pts = [[0, 0, 0, 0]];
    for (const p of tetra) pts.push([p[0] * t, p[1] * t, p[2] * t, 0]);
    return pts.map((p) => p.map((c) => Math.round(c * size * 1e7) / 1e7));
  }

  function dirOf(v) {
    const l = Math.hypot(v[0], v[1], v[2], v[3]);
    if (l > 1e-6) {
      const k = Math.sqrt(ND) / l;
      return [v[0] * k, v[1] * k, v[2] * k, v[3] * k];
    }
    return [1, 1, 1, 1];
  }

  function planeRot(m, i, j, angle) {
    if (angle === 0) return m;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let r = 0; r < ND; r++) {
      const ri = m[r][i];
      const rj = m[r][j];
      m[r][i] = ri * c + rj * s;
      m[r][j] = -ri * s + rj * c;
    }
    return m;
  }

  function buildR(p) {
    const R = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    planeRot(R, 2, 3, p.rzw);
    planeRot(R, 1, 3, p.ryw);
    planeRot(R, 0, 3, p.rxw);
    planeRot(R, 1, 2, p.ryz);
    planeRot(R, 0, 2, p.rxz);
    planeRot(R, 0, 1, p.rxy);
    return R;
  }

  /*
   * Everything that depends on the parameters but not on the point.
   *
   * The slice is a 2D plane in 4D: origin `C` and the axes `U`, `W` (the first
   * two columns of R, scaled). A flake point (sx, sy), with the flake's radius
   * as the unit, sits at C + sx*U + sy*W.
   *
   * `e0`, `d0` and `ph` let the GPU keep the wave's phase accurate in 32-bit
   * floats: the distance to each vertex is about 34, so cos(pi*rate*d) computed
   * directly loses four digits. With d0 = |C - V| and the phase at C taken
   * modulo 2*pi here in doubles, the shader only has to add the small change
   *     d - d0 = (2*e0.delta + |delta|^2) / (d + d0).
   */
  function makeFrame(p) {
    const V = buildLattice(p.size);
    const R = buildR(p);
    const k = p.scale * SPAN;
    const U = [R[0][0] * k, R[1][0] * k, R[2][0] * k, R[3][0] * k];
    const W = [R[0][1] * k, R[1][1] * k, R[2][1] * k, R[3][1] * k];
    const C = [p.cx, p.cy, p.cz, p.w];
    const TAU = 2 * Math.PI;
    const dir = [];
    const e0 = [];
    const d0 = [];
    const ph = [];
    for (let i = 0; i < NB; i++) {
      const D = dirOf(V[i]);
      dir.push(D.map((c) => 1 + (c - 1) * p.spread));
      const e = [C[0] - V[i][0], C[1] - V[i][1], C[2] - V[i][2], C[3] - V[i][3]];
      const d = Math.hypot(e[0], e[1], e[2], e[3]);
      e0.push(e);
      d0.push(d);
      const a = (Math.PI * p.rate * d) % TAU;
      ph.push(a);
    }
    return { p, V, R, U, W, C, dir, e0, d0, ph };
  }

  function smoothstep(e0, e1, t) {
    const u = Math.min(1, Math.max(0, (t - e0) / (e1 - e0)));
    return u * u * (3 - 2 * u);
  }

  const _x = new Float64Array(NB * ND);
  const _v = new Float64Array(NB * ND);
  const _a = new Float64Array(NB * ND);
  const _b = new Float64Array(NB * ND);

  function accel(x, a, soft, forceK) {
    a.fill(0);
    for (let i = 0; i < NB; i++) {
      const i4 = i * 4;
      for (let j = i + 1; j < NB; j++) {
        const j4 = j * 4;
        const r0 = x[j4] - x[i4];
        const r1 = x[j4 + 1] - x[i4 + 1];
        const r2 = x[j4 + 2] - x[i4 + 2];
        const r3 = x[j4 + 3] - x[i4 + 3];
        const rr = r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3 + soft;
        const k = Math.pow(rr, -forceK);
        a[i4] += r0 * k;
        a[i4 + 1] += r1 * k;
        a[i4 + 2] += r2 * k;
        a[i4 + 3] += r3 * k;
        a[j4] -= r0 * k;
        a[j4 + 1] -= r1 * k;
        a[j4 + 2] -= r2 * k;
        a[j4 + 3] -= r3 * k;
      }
    }
  }

  // The field at the 4D point (P0, P1, P2, P3).
  function kinetic4(fr, P0, P1, P2, P3) {
    const p = fr.p;
    const ratePi = Math.PI * p.rate;
    for (let i = 0; i < NB; i++) {
      const Vi = fr.V[i];
      const a0 = P0 - Vi[0];
      const a1 = P1 - Vi[1];
      const a2 = P2 - Vi[2];
      const a3 = P3 - Vi[3];
      const d = Math.sqrt(a0 * a0 + a1 * a1 + a2 * a2 + a3 * a3);
      const s = p.density * Math.cos(ratePi * d);
      const di = fr.dir[i];
      const k = i * 4;
      _x[k] = s * di[0];
      _x[k + 1] = s * di[1];
      _x[k + 2] = s * di[2];
      _x[k + 3] = s * di[3];
    }
    _v.fill(0);
    const soft = Math.max(p.soften, 1e-4);
    const dt = p.dt;
    const hdt2 = 0.5 * dt * dt;
    accel(_x, _a, soft, p.forceK);

    const total = Math.max(p.steps, 0) + 1;
    const ns = Math.floor(total);
    const lw = total - ns;
    let acc = 0;
    let alive = 1;
    for (let s = 0; s < 1024; s++) {
      if (s > ns) break;
      const wgt = s < ns ? 1 : lw;
      if (wgt <= 0) break;

      for (let k = 0; k < NB * ND; k++) _x[k] += _v[k] * dt + _a[k] * hdt2;
      accel(_x, _b, soft, p.forceK);
      let kt = 0;
      let m2 = 0;
      for (let i = 0; i < NB; i++) {
        let vv = 0;
        let xx = 0;
        for (let c = 0; c < ND; c++) {
          const k = i * 4 + c;
          _v[k] += 0.5 * (_a[k] + _b[k]) * dt;
          _a[k] = _b[k];
          vv += _v[k] * _v[k];
          xx += _x[k] * _x[k];
        }
        kt += vv;
        if (xx > m2) m2 = xx;
      }

      acc += wgt * alive * kt;
      if (p.escSoft > 0) alive *= 1 - smoothstep(p.escape, p.escape * (1 + 20 * p.escSoft), m2);
      if (p.escSoft <= 0 ? m2 > p.escape : alive < 1e-3) break;
    }
    const val = Math.sign(acc) * Math.log(1 + Math.abs(acc));
    return Math.max(-60000, Math.min(60000, val));
  }

  // The field at a 3D point of the ORIGINAL solid (section 4.1 of the spec).
  function kinetic3(fr, x, y, z) {
    const p = fr.p;
    const R = fr.R;
    const q0 = x * p.scale;
    const q1 = y * p.scale;
    const q2 = z * p.scale;
    return kinetic4(
      fr,
      p.cx + R[0][0] * q0 + R[0][1] * q1 + R[0][2] * q2,
      p.cy + R[1][0] * q0 + R[1][1] * q1 + R[1][2] * q2,
      p.cz + R[2][0] * q0 + R[2][1] * q1 + R[2][2] * q2,
      p.w + R[3][0] * q0 + R[3][1] * q1 + R[3][2] * q2
    );
  }

  // The field at a point of the slice plane, the flake's radius being 1.
  function kineticSlice(fr, sx, sy) {
    const C = fr.C;
    const U = fr.U;
    const W = fr.W;
    return kinetic4(
      fr,
      C[0] + sx * U[0] + sy * W[0],
      C[1] + sx * U[1] + sy * W[1],
      C[2] + sx * U[2] + sy * W[2],
      C[3] + sx * U[3] + sy * W[3]
    );
  }

  /*
   * The mirror fold. `n` mirror lines through the centre give the dihedral
   * symmetry D_n (n = 6: a snowflake). Returns the folded point in `out` and the
   * distance from the nearest arm axis in out[2].
   *
   * acos(k*cos(n*a))/n is a triangle wave in the angle whose corners round off
   * as k drops below 1. It is written with atan2 because acos loses half its
   * digits near the seams.
   */
  function foldPoint(sx, sy, n, seam, spin, out) {
    const r = Math.hypot(sx, sy);
    const a = r > 1e-12 ? Math.atan2(sy, sx) - spin : 0;
    if (n < 0.5) {
      out[0] = r * Math.cos(a);
      out[1] = r * Math.sin(a);
      out[2] = 0;
      return out;
    }
    const c = Math.cos(n * a);
    const sn = Math.sin(n * a);
    const k = 1 - seam;
    const th = Math.atan2(Math.sqrt(sn * sn + (1 - k * k) * c * c), k * c) / n;
    out[0] = r * Math.cos(th);
    out[1] = r * Math.sin(th);
    out[2] = out[1];
    return out;
  }

  /*
   * The level that leaves the share `fill` of the flake's disc solid: a quantile
   * of the biased field over the fundamental wedge, sampled evenly by area.
   * It is a continuous function of the parameters, so the flake morphs without
   * jumps while this keeps it from emptying or flooding.
   */
  let _samples = new Float64Array(0);
  function autoLevel(fr, shape, fill) {
    const n = Math.round(shape.mirrors);
    const NR = 26;
    const NT = n < 1 ? 64 : Math.max(10, Math.ceil(40 / n));
    const span = n < 1 ? 2 * Math.PI : Math.PI / n;
    const count = NR * NT;
    if (_samples.length !== count) _samples = new Float64Array(count);
    let m = 0;
    for (let i = 0; i < NR; i++) {
      const r = Math.sqrt((i + 0.5) / NR) * 0.985;
      for (let j = 0; j < NT; j++) {
        const th = ((j + 0.5) / NT) * span;
        const x = r * Math.cos(th);
        const y = r * Math.sin(th);
        const perp = n < 1 ? 0 : y;
        _samples[m++] = kineticSlice(fr, x, y) - shape.taper * r * r - shape.arm * perp;
      }
    }
    _samples.sort();
    const q = Math.min(1, Math.max(0, 1 - fill)) * (count - 1);
    const lo = Math.floor(q);
    const hi = Math.min(count - 1, lo + 1);
    return _samples[lo] + (_samples[hi] - _samples[lo]) * (q - lo);
  }

  return {
    NB,
    ND,
    SPAN,
    SPEC,
    buildLattice,
    dirOf,
    buildR,
    makeFrame,
    kinetic4,
    kinetic3,
    kineticSlice,
    foldPoint,
    autoLevel,
  };
});
