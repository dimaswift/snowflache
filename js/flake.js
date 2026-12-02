/*
 * A flake: its parameters, the looks, the defaults, and the codes that carry a
 * flake in a link or in the library.
 *
 * A code is a base64 string that holds only what differs from the defaults.
 * The look's own values count as defaults too: a flake in the "Gold leaf" look
 * stores the look's name and nothing else about it, unless a value was changed.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kinetic.js'));
  else root.Flake = factory(root.Kinetic);
})(typeof self !== 'undefined' ? self : this, function (K) {
  'use strict';

  const S = K.SPEC;

  // ---------------------------------------------------------------- looks

  const LOOKS = {
    laser: {
      bgA: '#d9ccb4', bgB: '#c5b69a', lo: '#e6dccb', hi: '#fffdf8', glowC: '#ffffff', lineC: '#96571f',
      fillAmt: 1, relief: 0, bevel: 0.05, spec: 0, shine: 20, rim: 0, glow: 0, shadow: 0.6,
      line: 0, terrace: 0, irid: 0, grain: 0.03, edgeAmt: 0, vignette: 0.25, layers: 1.11593461, burn: 0.6,
    },
    glacier: {
      bgA: '#143566', bgB: '#040a1a', lo: '#5a9ae2', hi: '#f4faff', glowC: '#74b9ff', lineC: '#3f7cc8',
      fillAmt: 1, relief: 0.8, bevel: 0.12, spec: 0.55, shine: 36, rim: 0.3, glow: 0.75, shadow: 0,
      line: 0.4, terrace: 0.6, irid: 0, grain: 0.004, edgeAmt: 0.25, vignette: 0.4, layers: 0, burn: 0,
    },
    opal: {
      bgA: '#1b1936', bgB: '#030308', lo: '#9a92e6', hi: '#f6f4ff', glowC: '#b6a4ff', lineC: '#6a60b8',
      fillAmt: 1, relief: 0.9, bevel: 0.14, spec: 0.7, shine: 48, rim: 0.4, glow: 0.7, shadow: 0,
      line: 0.25, terrace: 0.5, irid: 0.8, grain: 0.004, edgeAmt: 0.25, vignette: 0.5, layers: 0, burn: 0,
    },
    paper: {
      bgA: '#d9ccb4', bgB: '#c5b69a', lo: '#efe9dd', hi: '#fffdf8', glowC: '#ffffff', lineC: '#cfc5b0',
      fillAmt: 1, relief: 0.22, bevel: 0.05, spec: 0, shine: 20, rim: 0, glow: 0, shadow: 0.6,
      line: 0.55, terrace: 0.5, irid: 0, grain: 0.03, edgeAmt: 0, vignette: 0.25, layers: 0, burn: 0,
    },
    midnight: {
      bgA: '#20335c', bgB: '#15223f', lo: '#e3e9f3', hi: '#ffffff', glowC: '#ffffff', lineC: '#b3c0d8',
      fillAmt: 1, relief: 0.2, bevel: 0.05, spec: 0, shine: 20, rim: 0, glow: 0.12, shadow: 0.6,
      line: 0.5, terrace: 0.5, irid: 0, grain: 0.025, edgeAmt: 0, vignette: 0.3, layers: 0, burn: 0,
    },
    gold: {
      bgA: '#1b150a', bgB: '#030201', lo: '#8c5c13', hi: '#ffe8a3', glowC: '#ffb648', lineC: '#6b430b',
      fillAmt: 1, relief: 1, bevel: 0.14, spec: 0.9, shine: 28, rim: 0.35, glow: 0.45, shadow: 0,
      line: 0.45, terrace: 0.8, irid: 0, grain: 0.004, edgeAmt: 0.5, vignette: 0.5, layers: 0, burn: 0,
    },
    ink: {
      bgA: '#ffffff', bgB: '#ffffff', lo: '#10141a', hi: '#10141a', glowC: '#ffffff', lineC: '#ffffff',
      fillAmt: 1, relief: 0, bevel: 0.1, spec: 0, shine: 20, rim: 0, glow: 0, shadow: 0,
      line: 0.9, terrace: 0, irid: 0, grain: 0, edgeAmt: 0, vignette: 0, layers: 0, burn: 0,
    },
    blueprint: {
      bgA: '#1a4f95', bgB: '#0e3166', lo: '#cfe3ff', hi: '#ffffff', glowC: '#9cc8ff', lineC: '#ffffff',
      fillAmt: 0.1, relief: 0, bevel: 0.1, spec: 0, shine: 20, rim: 0, glow: 0.15, shadow: 0,
      line: 0.9, terrace: 0, irid: 0, grain: 0.02, edgeAmt: 1, vignette: 0.3, layers: 0, burn: 0,
    },
  };
  const LOOK_NAMES = {
    laser: 'Laser-cut paper', paper: 'Paper cut', midnight: 'Midnight paper', glacier: 'Glacier',
    opal: 'Opal', gold: 'Gold leaf', ink: 'Ink', blueprint: 'Blueprint',
  };

  // ---------------------------------------------------------------- defaults

  /*
   * A stack of flakes, or a tower (see stack.js). Off unless asked for.
   *   stack      the form: 0 a flat flake, 1 a stack of layers, 2 a tower,
   *              which is the stack made continuous
   *   stackN     how many layers
   *   stackT     one layer's thickness, in millimetres
   *   stackSize  the flake's diameter, in millimetres
   *   stackA, stackB   the axes the layers shift along (indices into Stack.AXES)
   *   stackStep  how far each layer is from the next, along the path
   *   stackPath  the path's shape (an index into Stack.PATHS)
   *   stackGap   air between the layers in the picture, in thicknesses
   *   stackPin   alignment holes' diameter in the cut files, in millimetres (0: none)
   *   camYaw, camPitch   where the stack is looked at from, in radians
   */
  const STACK = {
    stack: 0, stackN: 12, stackT: 3, stackSize: 160, stackA: 0, stackB: 1, stackStep: 0.012, stackPath: 0,
    stackGap: 0, stackPin: 3, camYaw: 0.6, camPitch: 0.85,
  };

  const DEFAULTS = {
    // mirrors
    mirrors: 6, seam: 0, spin: 0,
    // the slice: where the flake sits in the field
    scale: 0.0876613334, w: 0.896226406, cx: 2.24292445, cy: -0.965801895, cz: 1.61910379,
    rxy: S.rxy, rxz: S.rxz, ryz: S.ryz, rxw: S.rxw, ryw: S.ryw, rzw: S.rzw,
    // shape
    auto: 1, fill: 0.520400941, iso: 12.99704, taper: 0.0801886767, arm: 0.358195752, edge: 14.3493271, blend: 1.472,
    bands: 0, bandGap: 0.6, single: 1,
    // kernel: softer, longer-ranged forces than the ORIGINAL file's, for a bonier flake
    density: 0.0386831127, dt: 3.39005017, soften: 0.001, forceK: 1.30535078, spread: 0.419811308, steps: S.steps,
    rate: 18.7293625, size: 71.8573151, escape: 1e8, escSoft: S.escSoft,
    // drift
    driftW: 0.008, driftRot: 0.004,
    // look
    style: 'laser', ...LOOKS.laser,
    ...STACK,
  };
  const KEYS = Object.keys(DEFAULTS);

  /*
   * Codes hold only what differs from the defaults, so a code must be read
   * against the defaults of the version that wrote it. These are version 1's.
   */
  const V1_LOOKS = { ...LOOKS, laser: { ...LOOKS.laser, layers: 1 } };
  const V1_DEFAULTS = {
    mirrors: 6, seam: 0.061, spin: 0,
    scale: 0.12, w: 0.7968, cx: 1.1807, cy: -1.1851, cz: 0.3092,
    rxy: S.rxy, rxz: S.rxz, ryz: S.ryz, rxw: S.rxw, ryw: S.ryw, rzw: S.rzw,
    auto: 1, fill: 0.45, iso: 12.99704, taper: 0.157, arm: 2.809, edge: 23.4, blend: 1.472,
    bands: 3, bandGap: 0.299, single: 1,
    density: S.density, dt: S.dt, soften: S.soften, forceK: S.forceK, spread: S.spread, steps: S.steps,
    rate: S.rate, size: S.size, escape: S.escape, escSoft: S.escSoft,
    driftW: 0.008, driftRot: 0.004,
    style: 'laser', ...V1_LOOKS.laser,
    ...STACK,
  };
  const TABLES = {
    1: { defaults: V1_DEFAULTS, looks: V1_LOOKS },
    2: { defaults: DEFAULTS, looks: LOOKS },
  };

  // What a flake of a given look is when nothing else is said about it.
  function base(style, version) {
    const t = TABLES[version || VERSION];
    const known = t.looks[style] ? style : t.defaults.style;
    return { ...t.defaults, ...t.looks[known], style: known };
  }

  // ---------------------------------------------------------------- codes

  /*
   * The wire format, version 1: one version byte, then records of
   * [id, value]. An id is an index into WIRE; the value's size follows from
   * the type:
   *   f  32-bit float, little endian      b  one byte (a small whole number)
   *   c  three bytes, red green blue      s  one byte, an index into STYLES
   * The look comes first, because the other records are read against it.
   *
   * Old codes must keep opening: only ever append to WIRE and STYLES. When a
   * default or a look's value has to change, add a version and keep the old
   * version's defaults in TABLES for reading. Version 2 has the same layout as
   * version 1 and other defaults.
   */
  const VERSION = 2;
  const STYLES = ['glacier', 'opal', 'paper', 'midnight', 'gold', 'ink', 'blueprint', 'laser'];
  const WIRE = [
    ['style', 's'], ['mirrors', 'b'], ['seam', 'f'], ['spin', 'f'],
    ['scale', 'f'], ['w', 'f'], ['cx', 'f'], ['cy', 'f'], ['cz', 'f'],
    ['rxy', 'f'], ['rxz', 'f'], ['ryz', 'f'], ['rxw', 'f'], ['ryw', 'f'], ['rzw', 'f'],
    ['auto', 'b'], ['fill', 'f'], ['iso', 'f'], ['taper', 'f'], ['arm', 'f'], ['edge', 'f'], ['blend', 'f'],
    ['bands', 'b'], ['bandGap', 'f'], ['single', 'b'],
    ['density', 'f'], ['dt', 'f'], ['soften', 'f'], ['forceK', 'f'], ['spread', 'f'], ['steps', 'f'],
    ['rate', 'f'], ['size', 'f'], ['escape', 'f'], ['escSoft', 'f'],
    ['driftW', 'f'], ['driftRot', 'f'],
    ['bgA', 'c'], ['bgB', 'c'], ['lo', 'c'], ['hi', 'c'], ['glowC', 'c'], ['lineC', 'c'],
    ['fillAmt', 'f'], ['relief', 'f'], ['bevel', 'f'], ['spec', 'f'], ['shine', 'f'], ['rim', 'f'],
    ['glow', 'f'], ['shadow', 'f'], ['line', 'f'], ['terrace', 'f'], ['irid', 'f'], ['grain', 'f'],
    ['edgeAmt', 'f'], ['vignette', 'f'], ['layers', 'f'], ['burn', 'f'],
    ['stack', 'b'], ['stackN', 'b'], ['stackT', 'f'], ['stackSize', 'f'], ['stackA', 'b'], ['stackB', 'b'],
    ['stackStep', 'f'], ['stackPath', 'b'], ['stackGap', 'f'], ['stackPin', 'f'], ['camYaw', 'f'], ['camPitch', 'f'],
  ];
  const LIMITS = { mirrors: 64, bands: 16, auto: 1, single: 1, stack: 2, stackN: 64, stackA: 9, stackB: 9, stackPath: 4 };

  // The parameters that do not change a flake's shape: the look and the view.
  const SURFACE = new Set([
    'style', 'bgA', 'bgB', 'lo', 'hi', 'glowC', 'lineC', 'fillAmt', 'relief', 'bevel', 'spec', 'shine', 'rim',
    'glow', 'shadow', 'line', 'terrace', 'irid', 'grain', 'edgeAmt', 'vignette', 'layers', 'burn',
    'driftW', 'driftRot', 'stackT', 'stackSize', 'stackGap', 'stackPin', 'camYaw', 'camPitch', 'bands', 'bandGap',
  ]);
  // A string that changes exactly when the layers of a stack have to be drawn again.
  function shapeKey(st) {
    let s = '';
    for (const k of KEYS) if (!SURFACE.has(k)) s += st[k] + ',';
    return s;
  }

  const f32 = new Float32Array(1);
  const f32bytes = new Uint8Array(f32.buffer);

  function toBase64Url(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const hex = (c) => parseInt(c.slice(1), 16);

  // The code of a flake. Never empty: the default flake is the version byte alone.
  function encode(st) {
    const b = base(st.style);
    const out = [VERSION];
    for (let id = 0; id < WIRE.length; id++) {
      const k = WIRE[id][0];
      const t = WIRE[id][1];
      const v = st[k];
      if (k === 'iso' && st.auto) continue; // derived from the solid share
      if (t === 's') {
        if (b.style !== DEFAULTS.style) out.push(id, STYLES.indexOf(b.style));
      } else if (t === 'f') {
        if (Math.fround(v) === Math.fround(b[k])) continue;
        f32[0] = v;
        out.push(id, f32bytes[0], f32bytes[1], f32bytes[2], f32bytes[3]);
      } else if (t === 'b') {
        const n = Math.max(0, Math.min(LIMITS[k], Math.round(v)));
        if (n !== b[k]) out.push(id, n);
      } else {
        const a = hex(v);
        if (a !== hex(b[k])) out.push(id, (a >> 16) & 255, (a >> 8) & 255, a & 255);
      }
    }
    return toBase64Url(out);
  }

  // The flake of a code, or null if the code cannot be read.
  function decode(code) {
    let bytes;
    try {
      bytes = fromBase64Url(code);
    } catch (err) {
      return null;
    }
    const version = bytes[0];
    if (!TABLES[version]) return null;
    let i = 1;
    let st = base(TABLES[version].defaults.style, version);
    if (bytes[i] === 0 && i + 1 < bytes.length) {
      const style = STYLES[bytes[i + 1]];
      if (!LOOKS[style]) return null;
      st = base(style, version);
      i += 2;
    }
    while (i < bytes.length) {
      const rec = WIRE[bytes[i++]];
      if (!rec || rec[1] === 's') return null;
      const k = rec[0];
      const t = rec[1];
      const size = t === 'f' ? 4 : t === 'b' ? 1 : 3;
      if (i + size > bytes.length) return null;
      if (t === 'f') {
        f32bytes.set(bytes.subarray(i, i + 4));
        if (!Number.isFinite(f32[0])) return null;
        st[k] = f32[0];
      } else if (t === 'b') {
        st[k] = Math.min(LIMITS[k], bytes[i]);
      } else {
        st[k] = '#' + ((bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]).toString(16).padStart(6, '0');
      }
      i += size;
    }
    return st;
  }

  /*
   * Links made before the codes: "#key=value&key=value", holding what differed
   * from the defaults of that time. They are read against those.
   */
  const LEGACY = {
    ...V1_DEFAULTS,
    seam: 0, w: S.w, cx: S.cx, cy: S.cy, cz: S.cz,
    rxy: S.rxy, rxz: S.rxz, ryz: S.ryz, rxw: S.rxw, ryw: S.ryw, rzw: S.rzw,
    fill: 0.36, taper: 0.9, arm: 1.2, edge: 6, blend: 1, bandGap: 0.12, single: 0,
    style: 'glacier', ...LOOKS.glacier,
  };
  function decodeLegacy(text) {
    const st = { ...LEGACY };
    for (const part of text.split('&')) {
      const i = part.indexOf('=');
      if (i < 1) continue;
      const k = part.slice(0, i);
      if (!(k in DEFAULTS)) continue;
      let raw;
      try {
        raw = decodeURIComponent(part.slice(i + 1));
      } catch (err) {
        continue;
      }
      const d = DEFAULTS[k];
      if (typeof d === 'number') {
        const v = parseFloat(raw);
        if (Number.isFinite(v)) st[k] = k in LIMITS ? Math.max(0, Math.min(LIMITS[k], Math.round(v))) : v;
      } else if (d.charAt(0) === '#') {
        if (/^[0-9a-f]{6}$/i.test(raw)) st[k] = '#' + raw.toLowerCase();
      } else if (raw in LOOKS) {
        st[k] = raw;
      }
    }
    return st;
  }

  // The flake a link's fragment names: a code, or the older key=value form.
  function fromHash(hash) {
    const h = String(hash || '').replace(/^#/, '');
    if (!h) return null;
    return h.indexOf('=') >= 0 ? decodeLegacy(h) : decode(h);
  }

  // A short name for a flake, the same wherever its code is the same.
  function id(st) {
    let h = 2166136261;
    const s = encode(st);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36).padStart(6, '0').slice(-6);
  }

  return { LOOKS, LOOK_NAMES, DEFAULTS, KEYS, STYLES, WIRE, LIMITS, VERSION, base, encode, decode, decodeLegacy, fromHash, id, shapeKey };
});
