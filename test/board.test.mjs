// Checks the control board's cut outline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../js/board.js');

const numbers = (d) => d.match(/-?\d+(\.\d+)?/g).map(Number);
const subpaths = (d) => d.split('Z').filter(Boolean);

test('the outline is one closed sheet with a finger joint down its left edge', () => {
  const d = B.path(356, 732, { holes: false });
  assert.equal(subpaths(d).length, 1);
  assert.ok(numbers(d).every(Number.isFinite));
  // Each finger goes out to x = 0 and comes back to the joint's depth.
  const fingers = (d.match(/H0V/g) || []).length;
  assert.ok(fingers >= 20 && fingers <= 32, `${fingers} fingers`);
  assert.equal((d.match(new RegExp(`H${B.TAB}(?=V)`, 'g')) || []).length, fingers);
  // Nothing reaches outside the board.
  const xs = [...d.matchAll(/H(-?[\d.]+)/g)].map((m) => +m[1]);
  assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 356);
});

test('the sheet has four mounting holes and, when asked, the snowflake', () => {
  assert.equal(subpaths(B.path(356, 732)).length, 5);
  const d = B.path(356, 732, { flake: { x: 47, y: 43, r: 19 } });
  assert.equal(subpaths(d).length, 6);
  assert.equal(subpaths(B.path(100, 100)).length, 1); // too small for holes
});

test('the snowflake is a six-fold outline around its centre, within its radius', () => {
  const cx = 50;
  const cy = 60;
  const R = 19;
  const p = numbers(B.flake(cx, cy, R));
  assert.equal(p.length % 12, 0); // x and y, six equal arms
  const per = p.length / 12;
  let far = 0;
  for (let i = 0; i < p.length; i += 2) far = Math.max(far, Math.hypot(p[i] - cx, p[i + 1] - cy));
  assert.ok(far > R && far < R * 1.2, `reaches ${far.toFixed(1)}`);
  // Turning the first arm by 60 degrees gives the second.
  for (let k = 0; k < per; k++) {
    const x = p[2 * k] - cx;
    const y = -(p[2 * k + 1] - cy);
    const rx = x * 0.5 - y * (Math.sqrt(3) / 2);
    const ry = x * (Math.sqrt(3) / 2) + y * 0.5;
    assert.ok(Math.abs(p[2 * (k + per)] - cx - rx) < 0.02 && Math.abs(-(p[2 * (k + per) + 1] - cy) - ry) < 0.02);
  }
});
