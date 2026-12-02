// Checks the codes that carry a flake in a link and in the library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../js/flake.js');

// What a code can carry of a state: floats at 32 bits, the level only when it is set by hand.
const carried = (st) => {
  const out = {};
  for (const k of F.KEYS) {
    if (k === 'iso' && st.auto) continue;
    out[k] = typeof st[k] === 'number' ? Math.fround(st[k]) : st[k];
  }
  return out;
};

test('the default flake is the shortest code', () => {
  const code = F.encode({ ...F.DEFAULTS });
  assert.equal(code, 'Ag');
  assert.deepEqual(carried(F.decode(code)), carried(F.DEFAULTS));
});

test('a code holds only what differs from the defaults', () => {
  const st = { ...F.DEFAULTS, w: -2.25, rxw: 1.5, mirrors: 8 };
  const code = F.encode(st);
  // version + two floats (id + 4 bytes each) + one small number (id + 1 byte) = 13 bytes
  assert.equal(code.length, Math.ceil((13 * 4) / 3));
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(carried(F.decode(code)), carried(st));
});

test("a look's own values are defaults too", () => {
  const gold = F.base('gold');
  const code = F.encode(gold);
  assert.equal(code.length, 4); // version + [style id, style index]
  const back = F.decode(code);
  assert.equal(back.style, 'gold');
  assert.deepEqual(carried(back), carried(gold));

  const tweaked = { ...gold, glow: 0.9, hi: '#ffeecc' };
  assert.deepEqual(carried(F.decode(F.encode(tweaked))), carried(tweaked));
});

test('every parameter survives the round trip', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let n = 0; n < 50; n++) {
    const st = F.base(F.STYLES[Math.floor(rnd() * F.STYLES.length)]);
    for (const [k, t] of F.WIRE) {
      if (rnd() < 0.5 || t === 's') continue;
      if (t === 'f') st[k] = (rnd() - 0.5) * 20;
      else if (t === 'c') st[k] = '#' + Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0');
      else st[k] = Math.floor(rnd() * (Math.min(F.LIMITS[k], 12) + 1)); // a whole number within the key's range
    }
    const code = F.encode(st);
    assert.deepEqual(carried(F.decode(code)), carried(st));
    assert.equal(F.encode(F.decode(code)), code); // and the code is stable
  }
});

test('the level is carried only when it is set by hand', () => {
  const held = { ...F.DEFAULTS, auto: 1, iso: 11.5 };
  assert.equal(F.encode(held), 'Ag');
  const manual = { ...F.DEFAULTS, auto: 0, iso: 11.5 };
  const back = F.decode(F.encode(manual));
  assert.equal(back.auto, 0);
  assert.equal(back.iso, 11.5);
});

test('every parameter has a place in the code', () => {
  assert.deepEqual([...F.WIRE.map((r) => r[0])].sort(), [...F.KEYS].sort());
  assert.deepEqual([...F.STYLES].sort(), Object.keys(F.LOOKS).sort());
  assert.ok(F.WIRE.length < 256);
});

test('a damaged code is refused, not half read', () => {
  assert.equal(F.decode('!!!'), null);
  assert.equal(F.decode(''), null);
  assert.equal(F.decode('_w'), null); // an unknown version
  const good = F.encode({ ...F.DEFAULTS, w: 1.25 });
  assert.equal(F.decode(good.slice(0, -2)), null); // cut short inside a value
  assert.equal(F.decode('Av8'), null); // an unknown parameter id
});

test('links made before the codes still open the flake they named', () => {
  const st = F.fromHash('#mirrors=8&scale=0.2&single=1');
  assert.equal(st.mirrors, 8);
  assert.equal(st.scale, 0.2);
  assert.equal(st.single, 1);
  // What that link did not mention is what the defaults were when it was made.
  assert.equal(st.style, 'glacier');
  assert.equal(st.w, -3);
  assert.equal(st.arm, 1.2);
  assert.equal(st.layers, 0);
  assert.equal(F.fromHash('#style=gold&hi=ffeecc').hi, '#ffeecc');
  assert.equal(F.fromHash(''), null);
  assert.equal(F.fromHash('#' + F.encode({ ...F.DEFAULTS, spin: 30 })).spin, 30);
});

test('codes written against the first defaults still open the flake they named', () => {
  // The flake that became the default was shared as this version 1 code.
  const v1 = 'AQIAAAAABMmHsz0FGG9lPwYTjA9AB8s-d78Iyz7PPxD_OAU_EvY5pD0Tb2W3PhTYlmVBFgAXmpkZPxkvch49GpX2WEAbbxKDOhy8Fac_HYLx1j4fvNWVQSDyto9CISC8vkw58taOPw';
  const st = F.decode(v1);
  assert.deepEqual(carried(st), carried(F.DEFAULTS));
  assert.equal(F.encode(st), 'Ag'); // which is why it is now the shortest code there is

  // The first defaults' own flake, and one that only changed a value.
  const first = F.decode('AQ');
  assert.equal(first.bands, 3);
  assert.equal(first.arm, 2.809);
  assert.equal(first.layers, 1);
  assert.equal(Math.fround(first.w), Math.fround(0.7968));
  const spun = F.decode('AQMAAKBBBQAAAD8');
  assert.equal(spun.spin, 20);
  assert.equal(spun.w, 0.5);
  assert.equal(spun.bands, 3);
  // Saved again, it is written against today's defaults and still the same flake.
  assert.deepEqual(carried(F.decode(F.encode(spun))), carried(spun));
});

test('a flake has the same short name wherever its code is the same', () => {
  const a = F.id({ ...F.DEFAULTS, w: 0.5 });
  assert.match(a, /^[0-9a-z]{6}$/);
  assert.equal(a, F.id(F.decode(F.encode({ ...F.DEFAULTS, w: 0.5 }))));
  assert.notEqual(a, F.id({ ...F.DEFAULTS, w: 0.6 }));
});
