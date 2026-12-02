/*
 * The control board's outline: a laser-cut plywood sheet.
 *
 * The sheet has finger joints down its left edge, a mounting hole in each
 * corner and a snowflake cut through its header. The outline depends on the
 * board's size, so it is drawn as a path here and applied as a clip-path; the
 * scorched rim and the shadow come from CSS filters that follow that shape.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Board = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAB = 7; // how far a finger sticks out, in pixels
  const FINGER = 12; // a finger's length, and the gap to the next
  const n2 = (v) => Math.round(v * 100) / 100;

  // A six-armed snowflake as one closed outline, each arm with two pairs of barbs.
  function flake(cx, cy, R) {
    const hw = 0.1 * R; // half an arm's width
    const bw = (2 * hw) / Math.sin(Math.PI / 3); // a barb's width along the arm
    const barbs = [[0.4 * R, 0.3 * R], [0.67 * R, 0.19 * R]]; // [where along the arm, how long]
    const c60 = 0.5;
    const s60 = Math.sqrt(3) / 2;
    const arm = [[Math.sqrt(3) * hw, -hw]];
    for (const [b, L] of barbs) {
      arm.push([b, -hw], [b + L * c60, -hw - L * s60], [b + L * c60 + bw, -hw - L * s60], [b + bw, -hw]);
    }
    arm.push([R, -hw], [R + 1.4 * hw, 0], [R, hw]);
    for (const [b, L] of barbs.slice().reverse()) {
      arm.push([b + bw, hw], [b + L * c60 + bw, hw + L * s60], [b + L * c60, hw + L * s60], [b, hw]);
    }
    let d = '';
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 2 + (k * Math.PI) / 3; // one arm points up
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (const [x, y] of arm) {
        d += (d ? 'L' : 'M') + n2(cx + x * c - y * s) + ' ' + n2(cy - (x * s + y * c));
      }
    }
    return d + 'Z';
  }

  const hole = (cx, cy, r) => `M${n2(cx - r)} ${n2(cy)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

  /*
   * The whole sheet for a board w by h pixels, as path data for an even-odd
   * fill: the outline, then the holes. `opt.flake` is the centre and radius of
   * the snowflake cut-out, or null for none.
   */
  function path(w, h, opt) {
    const o = opt || {};
    const r = 6;
    let d = `M${TAB + r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${TAB + r}A${r} ${r} 0 0 1 ${TAB} ${h - r}`;
    // Up the left edge, fingers out and back in.
    const room = h - 2 * (r + 16);
    const count = Math.max(0, Math.floor((room + FINGER) / (2 * FINGER)));
    const first = (h - (count * 2 * FINGER - FINGER)) / 2;
    for (let k = count - 1; k >= 0; k--) {
      const top = first + k * 2 * FINGER;
      d += `V${n2(top + FINGER)}H0V${n2(top)}H${TAB}`;
    }
    d += `V${r}A${r} ${r} 0 0 1 ${TAB + r} 0Z`;

    if (o.holes !== false && w > 120 && h > 120) {
      const m = 13;
      d += hole(TAB + m, m, 3.4) + hole(w - m, m, 3.4) + hole(TAB + m, h - m, 3.4) + hole(w - m, h - m, 3.4);
    }
    if (o.flake) d += flake(o.flake.x, o.flake.y, o.flake.r);
    return d;
  }

  return { TAB, FINGER, path, flake };
});
