/*
 * A ZIP archive, written without compression: enough to hand over a folder of
 * files in one download. Text is stored as UTF-8.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Zip = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // files: [{ name, data }] with data a string or a Uint8Array. Returns a Uint8Array.
  function build(files, when) {
    const enc = new TextEncoder();
    const t = when || new Date();
    const time = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1);
    const date = ((t.getFullYear() - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate();

    const entries = files.map((f) => {
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      return { name: enc.encode(f.name), data, crc: crc32(data), at: 0 };
    });
    let size = 22;
    for (const e of entries) size += 30 + e.name.length + e.data.length + 46 + e.name.length;

    const out = new Uint8Array(size);
    const v = new DataView(out.buffer);
    let p = 0;
    const u16 = (x) => { v.setUint16(p, x, true); p += 2; };
    const u32 = (x) => { v.setUint32(p, x, true); p += 4; };
    const raw = (b) => { out.set(b, p); p += b.length; };
    // What a local header and a central record share. 0x0800: the name is UTF-8.
    const common = (e) => { u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(e.crc); u32(e.data.length); u32(e.data.length); u16(e.name.length); u16(0); };

    for (const e of entries) {
      e.at = p;
      u32(0x04034b50);
      common(e);
      raw(e.name);
      raw(e.data);
    }
    const dirAt = p;
    for (const e of entries) {
      u32(0x02014b50);
      u16(20);
      common(e);
      u16(0); // comment
      u16(0); // disk
      u16(0); // internal attributes
      u32(0); // external attributes
      u32(e.at);
      raw(e.name);
    }
    const dirSize = p - dirAt;
    u32(0x06054b50);
    u16(0);
    u16(0);
    u16(entries.length);
    u16(entries.length);
    u32(dirSize);
    u32(dirAt);
    u16(0);
    return out;
  }

  return { build, crc32 };
});
