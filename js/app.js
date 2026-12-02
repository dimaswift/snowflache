/*
 * The app: state, controls, moving through the field, and export.
 *
 * The state is one flat object. It is the kernel's parameters under the names
 * kinetic-field.md uses, plus the mirrors, the shape and the look.
 *
 * The page has two modes. Opened from a share link it is a viewer: the flake
 * alone, with an Edit button. Otherwise it is the editor, and the flake being
 * worked on is kept in this browser, so a reload returns to it.
 */
(function () {
  'use strict';

  const K = window.Kinetic;
  const VIEW = window.Renderer.VIEW;
  const PI = Math.PI;

  // The looks, the defaults and the codes live in flake.js.
  const F = window.Flake;
  const { LOOKS, LOOK_NAMES, DEFAULTS } = F;
  const state = { ...DEFAULTS };

  // ---------------------------------------------------------------- controls

  const A = { min: -PI, max: PI, digits: 4, wrap: true };
  const GROUPS = [
    {
      title: 'Mirrors', open: true, rows: [
        { k: 'mirrors', label: 'Mirrors', min: 0, max: 16, step: 1, digits: 0, hard: true, tip: 'Mirror lines through the centre. 6 makes a snowflake; 0 shows the bare field.' },
        { k: 'seam', label: 'Seam softness', min: 0, max: 0.5, digits: 3, hard: true, tip: '0 keeps the seams between mirror images crisp; higher rounds them.' },
        { k: 'spin', label: 'Spin', min: -180, max: 180, digits: 1, tip: 'Turns the whole flake, in degrees.' },
      ],
    },
    {
      title: 'Place in the field', open: true, rows: [
        { k: 'scale', label: 'Scale', min: 0.01, max: 0.6, log: true, digits: 4, tip: 'How much of the field the flake spans. Higher shows more of it: finer detail.' },
        { k: 'w', label: 'w', min: -8, max: 8, digits: 4, tip: 'Where the slice sits along the 4th axis.' },
        { k: 'cx', label: 'x', min: -4, max: 4, digits: 4 },
        { k: 'cy', label: 'y', min: -4, max: 4, digits: 4 },
        { k: 'cz', label: 'z', min: -4, max: 4, digits: 4 },
      ],
    },
    {
      title: 'Orientation', note: 'radians', open: false, rows: [
        { k: 'rxy', label: 'xy', ...A, tip: 'Turns the slice in its own plane: a different wedge of the same slice.' },
        { k: 'rxz', label: 'xz', ...A },
        { k: 'ryz', label: 'yz', ...A },
        { k: 'rxw', label: 'xw', ...A, tip: 'Tilts x into the 4th axis.' },
        { k: 'ryw', label: 'yw', ...A, tip: 'Tilts y into the 4th axis.' },
        { k: 'rzw', label: 'zw', ...A, tip: 'Tilts z into the 4th axis.' },
      ],
    },
    {
      title: 'Shape', open: true, rows: [
        { type: 'check', k: 'auto', label: 'Hold the solid share', tip: 'Picks the level that keeps the same share of the flake solid as you move, so it never empties or floods.' },
        { k: 'fill', label: 'Solid share', min: 0.03, max: 0.9, digits: 3, hard: true, on: () => state.auto, tip: 'The share of the flake\'s disc that is solid.' },
        { k: 'iso', label: 'Level', min: 9, max: 14.5, digits: 4, on: () => !state.auto, tip: 'The flake is where the field is above this level.' },
        { k: 'arm', label: 'Arms', min: 0, max: 6, digits: 3, tip: 'Raises the level away from the arm axes: 0 fills the whole disc, higher leaves narrow arms.' },
        { k: 'taper', label: 'Taper', min: -2, max: 4, digits: 3, tip: 'Raises the level toward the rim, so the flake thins outward.' },
        { k: 'edge', label: 'Rim sharpness', min: 1, max: 30, log: true, digits: 2, tip: 'How abruptly the flake ends at its outer radius.' },
        { k: 'blend', label: 'Rim blend', min: 0, max: 2, digits: 3, hard: true, tip: 'Rounds the corner where the flake meets its outer radius.' },
        { k: 'bands', label: 'Inner lines', min: 0, max: 8, step: 1, digits: 0, hard: true, tip: 'Contours above the level: terraces in the relief, lines in the SVG.' },
        { k: 'bandGap', label: 'Line spacing', min: 0.02, max: 0.6, log: true, digits: 3, tip: 'The step in field value between inner lines.' },
        { type: 'check', k: 'single', label: 'Largest piece only', tip: 'Drops every island and keeps the one connected piece with the largest area, in the view, the PNG and the SVG. While the flake moves, a piece appears or vanishes at once when it joins or leaves the largest one.' },
      ],
    },
    {
      title: 'Look', open: true, rows: [
        { type: 'select', k: 'style', label: 'Style', options: LOOK_NAMES },
        { type: 'colors', items: [['bgA', 'Sky'], ['bgB', 'Far'], ['hi', 'Light'], ['lo', 'Shade'], ['lineC', 'Lines'], ['glowC', 'Glow']] },
        { k: 'layers', label: 'Paper layers', min: 0, max: 1.5, digits: 2, hard: true, tip: 'Laser-cut paper: the flake becomes a stack of sheets, one per inner line, each in the shadow of the one above. At 0 the flake is shaded as a relief instead, with the sliders below.' },
        { k: 'burn', label: 'Scorch', min: 0, max: 1, digits: 2, hard: true, tip: 'The laser\'s burn along every cut, in the "Lines" colour. Needs paper layers above 0.' },
        { k: 'relief', label: 'Relief', min: 0, max: 1.5, digits: 2 },
        { k: 'spec', label: 'Shine', min: 0, max: 1.5, digits: 2 },
        { k: 'glow', label: 'Glow', min: 0, max: 1.5, digits: 2 },
        { k: 'shadow', label: 'Shadow', min: 0, max: 1, digits: 2 },
        { k: 'line', label: 'Line strength', min: 0, max: 1, digits: 2 },
        { k: 'irid', label: 'Iridescence', min: 0, max: 1, digits: 2 },
        { k: 'grain', label: 'Grain', min: 0, max: 0.06, digits: 3, hard: true, tip: 'Film grain. It also makes PNG files larger: noise does not compress.' },
      ],
    },
    {
      title: 'Kinetic field', note: 'the kernel', open: false, rows: [
        { k: 'density', label: 'Density', min: 0.005, max: 0.3, log: true, digits: 5, tip: 'How far from the origin the bodies start.' },
        { k: 'dt', label: 'Time step', min: 0.1, max: 6, digits: 4 },
        { k: 'steps', label: 'Steps', min: 0, max: 6, digits: 2, hard: true, tip: '0 is exactly one integration step; fractions fade the last one in. Later steps only count while every body is inside the escape radius, so shorten the time step or raise that radius to see them.' },
        { k: 'escape', label: 'Escape r²', min: 10, max: 1e8, log: true, digits: 0, tip: 'The escape radius, squared. A body past it ends the sum.' },
        { k: 'forceK', label: 'Force falloff', min: 0.5, max: 4, digits: 4, tip: 'The force goes as r (r^2 + soften)^-k. 1.5 would be Newton.' },
        { k: 'soften', label: 'Soften', min: 0.001, max: 0.5, log: true, digits: 4 },
        { k: 'spread', label: 'Spread', min: 0, max: 1, digits: 5, tip: '0 starts every body on the diagonal, 1 along its own vertex\'s direction.' },
        { k: 'rate', label: 'Wave rate', min: 1, max: 40, digits: 3, tip: 'The embedding is cos(pi * rate * distance).' },
        { k: 'size', label: 'Lattice size', min: 5, max: 120, digits: 2, tip: 'The spacing of the five bodies\' vertices.' },
      ],
    },
    {
      title: 'Stack', note: 'layers of card', open: false, rows: [
        { type: 'check', k: 'stack', label: 'Stack the flake in layers', tip: 'Shows a pile of flakes, each cut a step further along a path through the field. The flake itself is the top layer. Drag the picture to look around it.' },
        { k: 'stackN', label: 'Layers', min: 2, max: 48, step: 1, digits: 0, hard: true, on: () => state.stack },
        { type: 'choice', k: 'stackA', label: 'Shift along', options: window.Stack.AXES.map((a) => a.label), on: () => state.stack, tip: 'What changes from one layer to the next: the slice\'s place along an axis, or one of its turns.' },
        { k: 'stackStep', label: 'Step per layer', min: -0.06, max: 0.06, digits: 4, on: () => state.stack, tip: 'How far each layer is from the one above it, measured along the path. Small steps make neighbouring layers alike.' },
        { type: 'choice', k: 'stackPath', label: 'Path', options: window.Stack.PATHS.map((q) => q.label), on: () => state.stack, tip: 'The shape of the way through the field. A closed loop and a figure-8 come back to where they started, so the bottom layer is one step from the top one.' },
        { type: 'choice', k: 'stackB', label: 'Second axis', options: window.Stack.AXES.map((a) => a.label), on: () => state.stack && window.Stack.PATHS[state.stackPath].two, tip: 'Paths that bend are drawn in the plane of the two axes.' },
        { k: 'stackT', label: 'Thickness', min: 0.5, max: 10, digits: 1, hard: true, on: () => state.stack, tip: 'One layer\'s thickness, in millimetres.' },
        { k: 'stackSize', label: 'Flake size', min: 40, max: 400, digits: 0, hard: true, on: () => state.stack, tip: 'The flake\'s diameter in millimetres: the size the layers are cut at.' },
        { k: 'stackGap', label: 'Pull apart', min: 0, max: 4, digits: 2, hard: true, on: () => state.stack, tip: 'Air between the layers in the picture, in thicknesses, to see each one. The cut files do not change.' },
        { type: 'choice', k: 'stackPin', label: 'Alignment', options: { 0: 'No holes', 2: '2 mm holes', 3: '3 mm holes', 4: '4 mm holes', 6: '6 mm holes' }, on: () => state.stack, tip: 'Holes for two pins or skewers through every layer, placed where all the layers are solid, so the pile lines up while the glue sets.' },
      ],
    },
    {
      title: 'Drift', note: 'per second', open: false, rows: [
        { k: 'driftW', label: 'Along w', min: -0.15, max: 0.15, digits: 4, tip: 'Travel along the 4th axis. The ORIGINAL file\'s motion is 0.1287 per second, which is a fast morph here.' },
        { k: 'driftRot', label: 'Turning', min: -0.05, max: 0.05, digits: 4, tip: 'A slow turn in the xw and yz planes.' },
      ],
    },
  ];

  const ui = {}; // key -> { sync() }
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wrapAngle = (a) => a - 2 * PI * Math.floor((a + PI) / (2 * PI));
  const fmt = (v, digits) => {
    const s = v.toFixed(digits);
    return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  };

  function set(k, v) {
    if (state[k] === v) return;
    state[k] = v;
    if (ui[k]) ui[k].sync();
    if (k === 'auto' || k === 'stack' || k === 'stackPath') syncAll();
    if (k === 'stack') stackMode();
    touch();
  }

  function addSlider(body, def) {
    const row = el('div', 'row');
    const name = el('span', 'name', def.label);
    if (def.tip) row.title = def.tip;
    const range = el('input');
    range.type = 'range';
    range.min = 0;
    range.max = 1;
    range.step = 'any';
    range.setAttribute('aria-label', def.label);
    const numIn = el('input', 'num');
    numIn.type = 'text';
    numIn.inputMode = 'decimal';
    numIn.setAttribute('aria-label', def.label + ' value');

    const toT = (v) => (def.log ? Math.log(v / def.min) / Math.log(def.max / def.min) : (v - def.min) / (def.max - def.min));
    const fromT = (t) => {
      let v = def.log ? def.min * Math.pow(def.max / def.min, t) : def.min + t * (def.max - def.min);
      if (def.step) v = Math.round(v / def.step) * def.step;
      return v;
    };
    range.addEventListener('input', () => set(def.k, fromT(+range.value)));
    numIn.addEventListener('change', () => {
      let v = parseFloat(numIn.value.replace(',', '.'));
      if (Number.isFinite(v)) {
        if (def.step) v = Math.round(v / def.step) * def.step;
        if (def.hard || def.log) v = clamp(v, def.log && !def.hard ? 1e-6 : def.min, def.hard ? def.max : Infinity);
        if (def.wrap) v = wrapAngle(v);
        set(def.k, v);
      }
      ui[def.k].sync();
    });
    numIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') numIn.blur();
    });
    name.addEventListener('dblclick', () => set(def.k, DEFAULTS[def.k]));
    name.title = (def.tip ? def.tip + ' ' : '') + 'Double-click to reset.';

    ui[def.k] = {
      sync() {
        const v = state[def.k];
        range.value = clamp(toT(v), 0, 1);
        if (document.activeElement !== numIn) numIn.value = fmt(v, def.digits == null ? 3 : def.digits);
        if (def.on) {
          const on = !!def.on();
          row.classList.toggle('off', !on);
          range.disabled = !on;
          numIn.disabled = !on;
        }
      },
    };
    row.append(name, range, numIn);
    body.append(row);
  }

  function addCheck(body, def) {
    const lab = el('label', 'check');
    lab.style.margin = '2px 0 4px';
    if (def.tip) lab.title = def.tip;
    const box = el('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => set(def.k, box.checked ? 1 : 0));
    lab.append(box, document.createTextNode(' ' + def.label));
    ui[def.k] = { sync: () => (box.checked = !!state[def.k]) };
    body.append(lab);
  }

  function addSelect(body, def) {
    const row = el('div', 'row wide');
    const sel = el('select');
    sel.setAttribute('aria-label', def.label);
    for (const [value, label] of Object.entries(def.options)) {
      const o = el('option', null, label);
      o.value = value;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      Object.assign(state, LOOKS[sel.value], { style: sel.value });
      syncAll();
      touch();
    });
    ui[def.k] = { sync: () => (sel.value = state[def.k]) };
    row.append(el('span', 'name', def.label), sel);
    body.append(row);
  }

  // A drop-down for a numbered choice. `options` is a list of labels (the value
  // is the index) or an object of value: label.
  function addChoice(body, def) {
    const row = el('div', 'row wide');
    if (def.tip) row.title = def.tip;
    const sel = el('select');
    sel.setAttribute('aria-label', def.label);
    const pairs = Array.isArray(def.options) ? def.options.map((label, i) => [i, label]) : Object.entries(def.options);
    for (const [value, label] of pairs) {
      const o = el('option', null, label);
      o.value = value;
      sel.append(o);
    }
    sel.addEventListener('change', () => set(def.k, +sel.value));
    const name = el('span', 'name', def.label);
    ui[def.k] = {
      sync() {
        sel.value = String(state[def.k]);
        if (def.on) {
          const on = !!def.on();
          row.classList.toggle('off', !on);
          sel.disabled = !on;
        }
      },
    };
    row.append(name, sel);
    body.append(row);
  }

  function addColors(body, def) {
    const wrap = el('div', 'swatches');
    wrap.style.margin = '6px 0 6px';
    for (const [k, label] of def.items) {
      const lab = el('label');
      const inp = el('input');
      inp.type = 'color';
      inp.addEventListener('input', () => set(k, inp.value));
      ui[k] = { sync: () => (inp.value = state[k]) };
      lab.append(inp, document.createTextNode(label));
      wrap.append(lab);
    }
    body.append(wrap);
  }

  function buildControls() {
    const host = $('controls');
    for (const g of GROUPS) {
      const d = el('details', 'group');
      d.open = !!g.open;
      const s = el('summary', null, g.title);
      if (g.note) s.append(el('small', null, g.note));
      const body = el('div', 'body');
      for (const def of g.rows) {
        if (def.type === 'check') addCheck(body, def);
        else if (def.type === 'select') addSelect(body, def);
        else if (def.type === 'colors') addColors(body, def);
        else if (def.type === 'choice') addChoice(body, def);
        else addSlider(body, def);
      }
      d.append(s, body);
      host.append(d);
    }
  }

  function syncAll() {
    for (const k in ui) ui[k].sync();
    stackMode();
  }

  // ---------------------------------------------------------------- drawing

  const canvas = $('view');
  const stage = $('stage');
  let renderer = null;
  let dirty = true; // the state changed: draw
  let settled = false; // the sharp frame has been drawn
  let lastMove = 0;
  let busy = false; // an export owns the GL context
  let liveDpr = Math.min(window.devicePixelRatio || 1, 2);
  let slow = 0;

  // Growth: 0 is no flake, 1 the full one. A new flake melts, jumps and regrows.
  let grow = 0;
  const trans = { phase: 2, start: performance.now(), from: null };
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The viewer shows a shared flake as it is: no controls, no moving through the field.
  let viewing = false;

  const WORK = 'snowflake.work';
  function loadWork() {
    try {
      return F.decode(localStorage.getItem(WORK) || '');
    } catch (err) {
      return null; // no storage: start from the defaults
    }
  }
  function saveWork() {
    try {
      localStorage.setItem(WORK, F.encode(state));
    } catch (err) {
      // No storage: the flake lives as long as the page.
    }
  }

  let saveTimer = 0;
  function touch() {
    dirty = true;
    if (viewing) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveWork, 300);
  }

  // The frame and the level in effect. With "hold the solid share" on, the
  // level follows the field; the state keeps the value it lands on.
  function current(g, st) {
    st = st || state;
    const fr = K.makeFrame(st);
    let iso;
    if (st.auto) {
      iso = K.autoLevel(fr, st, st.fill * g);
      if (st === state && g >= 1 && iso !== state.iso) {
        state.iso = iso;
        ui.iso.sync();
      }
    } else {
      iso = st.iso + (1 - g) * 3;
    }
    return { fr, iso };
  }

  /*
   * The picture fills the window and the board floats over it, so the flake is
   * centred in the part of the window the board leaves free: to its left on a
   * wide window, above it on a narrow one. In CSS pixels, y down.
   */
  function freeArea() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const r = viewing ? null : $('panel').getBoundingClientRect();
    if (!r || !r.width) return { cx: W / 2, cy: H / 2, fit: Math.min(W, H) };
    if (r.left > W * 0.25) return { cx: r.left / 2, cy: H / 2, fit: Math.min(r.left, H) };
    return { cx: W / 2, cy: r.top / 2, fit: Math.min(W, r.top) };
  }

  function draw(fast) {
    const dpr = fast ? liveDpr : Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(stage.clientWidth * dpr));
    const h = Math.max(2, Math.round(stage.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    // While the old flake melts, the picture still shows it; the state is already the new one.
    const st = trans.phase === 1 ? trans.from : state;
    const f = freeArea();
    const view = { cx: f.cx * dpr, cy: h - f.cy * dpr, fit: Math.max(2, f.fit * dpr) };
    if (st.stack) {
      // The layers are drawn again only when one of them changes; looking
      // around the stack reuses them. Coarser while moving, and islands are
      // only dropped for the sharp frame (finding them means reading back).
      const res = fast ? 512 : 1024;
      const keep = !fast && !!st.single;
      const key = F.shapeKey({ ...st, iso: st.auto ? 0 : st.iso }) + grow + '|' + res + keep;
      if (key !== stackDrawn) {
        renderer.updateStack(stackScene(grow, st), res, keep);
        stackDrawn = key;
      }
      renderer.renderStack(st, fast, view);
      return;
    }
    const { fr, iso } = current(grow, st);
    renderer.render(fr, st, iso, fast, view);
  }

  /*
   * The layers of the stack, bottom first: each with its frame and its level.
   * With "hold the solid share" on, every layer gets the level that keeps that
   * share of it solid, as the flake would have at that place.
   */
  let stackDrawn = '';
  function stackScene(g, st) {
    st = st || state;
    const list = window.Stack.layers(st).map((ls) => {
      const fr = K.makeFrame(ls);
      const iso = ls.auto ? K.autoLevel(fr, ls, ls.fill * g) : ls.iso + (1 - g) * 3;
      return { fr, st: ls, iso };
    });
    const top = list[list.length - 1];
    if (st === state && st.auto && g >= 1 && top.iso !== state.iso) {
      state.iso = top.iso;
      ui.iso.sync();
    }
    return list;
  }

  // Stack mode changes what a drag does, and what can be exported.
  function stackMode() {
    document.body.classList.toggle('stacking', !!state.stack);
    $('hint-drag').textContent = state.stack ? 'look around the stack' : 'glide through the field';
    stackDrawn = '';
  }

  // The board's cut outline: it follows the board's size, and the snowflake cut
  // through the header stays beside the title (on a small screen the header
  // scrolls with the rest, and the cut-out goes with it).
  function shapeBoard() {
    const panel = $('panel');
    const w = panel.clientWidth;
    const h = panel.clientHeight;
    if (!w || !h) return;
    const pr = panel.getBoundingClientRect();
    const plate = panel.querySelector('.plate').getBoundingClientRect();
    const cut = { x: plate.left - pr.left + 22, y: plate.top - pr.top + plate.height / 2, r: 19 };
    const inside = cut.y - cut.r > 6 && cut.y + cut.r < h - 6;
    panel.querySelector('.face').style.clipPath = `path(evenodd, "${window.Board.path(w, h, { flake: inside ? cut : null })}")`;
  }

  // After the window or the board changes size. Messages centre over the free part.
  function layout() {
    shapeBoard();
    stage.style.setProperty('--free-cx', Math.round(freeArea().cx) + 'px');
    dirty = true;
  }

  // Melt the flake, then grow the new one from its centre. The state changes
  // at once (controls, link); only the picture takes its time.
  function startTransition(apply) {
    const from = { ...state };
    apply();
    syncAll();
    touch();
    if (calm) return;
    if (trans.phase !== 1) trans.from = from; // already melting: keep melting that one
    trans.phase = 1;
    trans.start = performance.now();
  }

  function stepTransition(now) {
    if (trans.phase === 1) {
      const u = clamp((now - trans.start) / 280, 0, 1);
      grow = Math.min(grow, 1 - u * u);
      if (u >= 1) {
        trans.phase = 2;
        trans.start = now;
        trans.from = null;
        grow = 0;
      }
    } else {
      const u = clamp((now - trans.start) / 1000, 0, 1);
      grow = 1 - Math.pow(1 - u, 3);
      if (u >= 1) {
        trans.phase = 0;
        grow = 1;
      }
    }
  }

  // ---------------------------------------------------------------- moving

  let drifting = false;
  let driftDir = 1;

  function stepDrift(dt) {
    state.w += state.driftW * driftDir * dt;
    if (state.w > 8) {
      state.w = 8;
      driftDir = -1;
    } else if (state.w < -8) {
      state.w = -8;
      driftDir = 1;
    }
    state.rxw = wrapAngle(state.rxw + state.driftRot * dt);
    state.ryz = wrapAngle(state.ryz - 0.618 * state.driftRot * dt);
    ui.w.sync();
    ui.rxw.sync();
    ui.ryz.sync();
    touch();
  }

  function setDrift(on) {
    drifting = on;
    $('btn-drift').setAttribute('aria-pressed', String(on));
    $('btn-drift').textContent = on ? 'Drifting' : 'Drift';
  }

  const past = [];
  function snapshot() {
    past.push({ ...state });
    if (past.length > 60) past.shift();
    $('btn-back').disabled = false;
  }

  // A random place and orientation in the field; shape, look and scale stay.
  function newFlake() {
    snapshot();
    const r = (a, b) => a + Math.random() * (b - a);
    const next = {
      cx: r(-2, 2), cy: r(-2, 2), cz: r(-2, 2), w: r(-5, 1),
      rxy: r(-PI, PI), rxz: r(-PI, PI), ryz: r(-PI, PI),
      rxw: r(-PI, PI), ryw: r(-PI, PI), rzw: r(-PI, PI),
    };
    startTransition(() => Object.assign(state, next));
  }

  function back() {
    const prev = past.pop();
    $('btn-back').disabled = past.length === 0;
    if (prev) startTransition(() => Object.assign(state, prev));
  }

  function bindPointer() {
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (viewing && !state.stack)) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // A pointer that cannot be captured still drags while it stays over the canvas.
      }
      canvas.classList.add('dragging');
      drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const k = VIEW / (0.5 * freeArea().fit); // flake radii per CSS pixel
      const dx = (e.clientX - drag.x) * k;
      const dy = -(e.clientY - drag.y) * k;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (state.stack && ((!e.shiftKey && !e.altKey) || viewing)) {
        // Round the stack, and over it: the camera, not the flake.
        state.camYaw = wrapAngle(state.camYaw - 1.7 * dx);
        state.camPitch = clamp(state.camPitch - 1.7 * dy, -1.45, 1.5);
        touch();
        return;
      }
      if (e.shiftKey) {
        state.rxz = wrapAngle(state.rxz + 0.3 * dx);
        state.ryz = wrapAngle(state.ryz + 0.3 * dy);
        ui.rxz.sync();
        ui.ryz.sync();
      } else if (e.altKey) {
        state.rxw = wrapAngle(state.rxw + 0.3 * dx);
        state.ryw = wrapAngle(state.ryw + 0.3 * dy);
        ui.rxw.sync();
        ui.ryw.sync();
      } else {
        // Along the slice's own axes, at a fifth of the pointer's speed: one wave
        // of the field is only a few dozen pixels wide, and the fold turns every
        // small move into a change of the whole flake.
        // The fold turns the picture a quarter turn (arms up), so undo that first.
        const a = window.Renderer.spinOf(state);
        const ux = 0.2 * (dx * Math.cos(a) + dy * Math.sin(a));
        const uy = 0.2 * (-dx * Math.sin(a) + dy * Math.cos(a));
        const fr = K.makeFrame(state);
        state.cx -= ux * fr.U[0] + uy * fr.W[0];
        state.cy -= ux * fr.U[1] + uy * fr.W[1];
        state.cz -= ux * fr.U[2] + uy * fr.W[2];
        state.w -= ux * fr.U[3] + uy * fr.W[3];
        ui.cx.sync();
        ui.cy.sync();
        ui.cz.sync();
        ui.w.sync();
      }
      touch();
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      canvas.classList.remove('dragging');
      $('hint').classList.add('quiet');
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (viewing) return;
        e.preventDefault();
        const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
        if (e.ctrlKey || e.metaKey) {
          set('scale', clamp(state.scale * Math.exp(-d * 0.004), 0.005, 1.2));
        } else {
          set('w', state.w + d * 0.00005);
        }
      },
      { passive: false }
    );
  }

  // ---------------------------------------------------------------- export

  function progress(v) {
    const p = $('progress');
    p.hidden = v == null;
    if (v != null) p.firstElementChild.style.width = Math.round(v * 100) + '%';
  }

  function download(blob, name) {
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function pngSize() {
    const base = +$('png-size').value;
    const [a, b] = $('png-aspect').value.split(':').map(Number);
    const even = (v) => 2 * Math.round(v / 2);
    return a <= b ? [base, even((base * b) / a)] : [even((base * a) / b), base];
  }

  // The picture as a 2D canvas.
  async function makePNG(opt) {
    const [width, height] = opt && opt.width ? [opt.width, opt.height] : pngSize();
    if (trans.phase) {
      trans.phase = 0; // export the finished flake, not a frame of its growth
      grow = 1;
    }
    const common = {
      width,
      height,
      ss: Math.min(width, height) <= 2200 ? 3 : 2,
      alpha: opt && 'alpha' in opt ? opt.alpha : $('opt-clear').checked,
      onProgress: opt && opt.onProgress,
    };
    if (state.stack) {
      // Finer layers for a big picture, within reason for the GPU's memory.
      const res = Math.min(width, height) > 2400 && state.stackN <= 24 ? 2048 : 1024;
      renderer.updateStack(stackScene(1), res, !!state.single);
      stackDrawn = '';
      return renderer.renderImage(null, state, 0, { ...common, stack: true });
    }
    const { fr, iso } = current(1);
    return renderer.renderImage(fr, state, iso, common);
  }

  /*
   * The flake's outline (and inner lines) as an SVG string.
   *   grid: samples per side of the grid the contours are traced on. It sets
   *         the smallest detail that survives: loops under about 3.5 cells
   *         across are dropped as specks.
   *   fit:  how far a curve may stray from the traced contour, in SVG units
   *         (the picture is 1000 wide).
   */
  function makeSVG(opt) {
    const o = opt || {};
    const { fr, iso } = current(1);
    const N = o.grid || +$('svg-grid').value;
    const fit = o.fit || +$('svg-fit').value;
    const extent = window.Renderer.KEEP_EXT;
    const radius = 500 / VIEW; // the same framing as the PNG
    const cell = (2 * extent * radius) / N;
    const grid = renderer.readGrid(fr, state, iso, N, 0, extent);
    const dropped = state.single ? window.Pieces.dropIslands(grid, N) : null;
    const levels = [0];
    const lines = 'lines' in o ? o.lines : $('svg-lines').checked;
    if (lines) for (let j = 1; j <= Math.round(state.bands); j++) levels.push(j * state.bandGap);
    const clear = 'clear' in o ? o.clear : $('opt-clear').checked;
    const res = window.Contour.buildSVG(grid, N, extent, {
      size: 1000,
      radius,
      levels,
      tol: fit,
      decimals: fit < 0.01 ? 3 : 2,
      minArea: 12 * cell * cell,
      fill: state.hi,
      stroke: state.lineC,
      strokeWidth: 1.1,
      background: clear ? null : state.bgA,
      title: 'Snowflake ' + F.id(state),
      desc: 'A 2D slice of a 4D kinetic field, folded by ' + Math.round(state.mirrors) + ' mirrors. Code: ' + F.encode(state),
    });
    res.stats.grid = N;
    res.stats.islands = dropped ? dropped.pieces - 1 : 0;
    return res;
  }

  // Lets the page breathe (paint, take input) in the middle of long work. Not a
  // timer: browsers slow timers right down in a tab that is not in front.
  function breathe() {
    return new Promise((res) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => res();
      ch.port2.postMessage(0);
    });
  }

  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), ms || 2600);
  }

  async function exportPNG() {
    if (busy) return;
    const [w, h] = pngSize();
    if (w * h > 200e6) {
      toast('That is over 200 megapixels. Pick a smaller size or a squarer format.');
      return;
    }
    busy = true;
    progress(0);
    try {
      const out = await makePNG({ onProgress: progress });
      toast('Encoding the PNG…', 60000);
      const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
      if (!blob) throw new Error('The browser could not encode a picture this large.');
      download(blob, `snowflake-${F.id(state)}-${w}x${h}.png`);
      toast(`PNG saved: ${w} × ${h}`);
    } catch (err) {
      console.error(err);
      toast('PNG failed: ' + err.message, 6000);
    } finally {
      busy = false;
      progress(null);
      dirty = true;
    }
  }

  async function exportSVG() {
    if (busy) return;
    busy = true;
    try {
      // A fine grid takes a moment: say so, and let the notice paint first.
      toast('Tracing the SVG…', 60000);
      await new Promise((res) => setTimeout(res, 30));
      const { svg, stats } = makeSVG();
      download(new Blob([svg], { type: 'image/svg+xml' }), `snowflake-${F.id(state)}.svg`);
      const gone = stats.islands ? `, ${stats.islands} island${stats.islands > 1 ? 's' : ''} dropped` : '';
      toast(`SVG saved: ${stats.loops} paths, ${stats.curves} curves, ${Math.round(stats.bytes / 1024)} KB${gone}`, 4000);
    } catch (err) {
      console.error(err);
      toast('SVG failed: ' + err.message, 6000);
    } finally {
      busy = false;
      dirty = true;
    }
  }

  /*
   * The stack as files to cut: a ZIP with one SVG per layer at full size, in
   * millimetres, plus one sheet with all of them, a picture and the notes.
   *
   * In every file red is a cut and blue is a light engraving. A layer carries,
   * in blue, the outline of the layer that goes on top of it (where to glue)
   * and its own number, placed where that next layer will cover it. Holes for
   * two alignment pins go through all the layers where every one is solid.
   */
  async function exportStack() {
    if (busy || !state.stack) return;
    busy = true;
    progress(0);
    try {
      if (trans.phase) {
        trans.phase = 0;
        grow = 1;
      }
      toast('Tracing the layers…', 120000);
      await new Promise((res) => setTimeout(res, 30));

      const scene = stackScene(1);
      const n = scene.length;
      const N = Math.min(+$('svg-grid').value, 4096);
      const extent = window.Renderer.KEEP_EXT;
      const D = state.stackSize; // the flake's diameter, mm
      const size = Math.round(D * 1.04 * 100) / 100; // the sheet a layer is drawn on
      const half = size / 2;
      const cell = (2 * extent * (D / 2)) / N;
      // No finer than 0.02 mm: a laser's cut is several times wider than that.
      const tol = Math.max(0.02, (+$('svg-fit').value * size) / 1000);
      const opt = { size, radius: D / 2, levels: [0], tol, decimals: 3, minArea: 12 * cell * cell };

      // A coarse picture of each layer, for placing the holes and the numbers.
      const M = 512;
      const cellM = (2 * extent * (D / 2)) / M;
      const toMM = (c) => ({ x: half - extent * (D / 2) + (c.i + 0.5) * cellM, y: half + extent * (D / 2) - (c.j + 0.5) * cellM });
      const cuts = [];
      const masks = [];
      for (let k = 0; k < n; k++) {
        const { fr, st, iso } = scene[k];
        const grid = renderer.readGrid(fr, st, iso, N, 0, extent);
        if (state.single) window.Pieces.dropIslands(grid, N);
        cuts.push(window.Contour.outlines(grid, N, extent, opt).paths[0]);
        const mask = new Uint8Array(M * M);
        const q = N / M;
        for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) mask[j * M + i] = grid[(j * q + (q >> 1)) * N + i * q + (q >> 1)] > 0 ? 1 : 0;
        masks.push(mask);
        progress((k + 1) / (n + 2));
        await breathe();
      }

      // Alignment holes: where every layer is solid, clear of every edge.
      const pinR = state.stackPin / 2;
      const common = new Uint8Array(M * M).fill(1);
      for (const m of masks) for (let c = 0; c < M * M; c++) common[c] &= m[c];
      const pins = pinR > 0 ? window.Stack.pins(common, M, (pinR + 1.2) / cellM).map(toMM) : [];
      const circle = (c, r) => `M${(c.x - r).toFixed(3)} ${c.y.toFixed(3)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
      const pinPath = pins.map((c) => circle(c, pinR)).join('');

      // A layer's number, where the next layer will hide it and no hole is.
      const numbers = [];
      const pad = (v) => String(v).padStart(2, '0');
      for (let k = 0; k < n; k++) {
        numbers.push('');
        if (k === n - 1) continue; // nothing covers the top layer
        const m = new Uint8Array(M * M);
        for (let c = 0; c < M * M; c++) m[c] = masks[k][c] & masks[k + 1][c];
        for (const pin of pins) {
          const reach = (pinR + 1.2) / cellM;
          const pi = (pin.x - half + extent * (D / 2)) / cellM - 0.5;
          const pj = (half + extent * (D / 2) - pin.y) / cellM - 0.5;
          for (let j = Math.max(0, Math.floor(pj - reach)); j <= Math.min(M - 1, Math.ceil(pj + reach)); j++)
            for (let i = Math.max(0, Math.floor(pi - reach)); i <= Math.min(M - 1, Math.ceil(pi + reach)); i++)
              if (Math.hypot(i - pi, j - pj) <= reach) m[j * M + i] = 0;
        }
        const spot = window.Stack.deepest(m, M);
        if (!spot) continue;
        const h = Math.min(7, 1.1 * spot.depth * cellM); // the digits' height, mm
        if (h < 2) continue;
        const at = toMM(spot);
        const probe = window.Stack.digits(pad(k + 1), 0, 0, h);
        numbers[k] = window.Stack.digits(pad(k + 1), at.x - probe.width / 2, at.y - h / 2, h).d;
      }

      const link = linkOf(F.encode(state));
      const esc = window.Contour.esc;
      const layerBody = (k) =>
        `<g id="engrave" fill="none" stroke="#0000ff" stroke-width="0.1">` +
        (k < n - 1 && cuts[k + 1] ? `<path id="next-layer" d="${cuts[k + 1]}"/>` : '') +
        (numbers[k] ? `<path id="number" stroke-linecap="round" d="${numbers[k]}"/>` : '') +
        `</g>\n<g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1">` +
        (pinPath ? `<path id="alignment-holes" d="${pinPath}"/>` : '') +
        `<path id="outline" d="${cuts[k]}"/></g>`;
      const files = [];
      for (let k = 0; k < n; k++) {
        files.push({
          name: `layer-${pad(k + 1)}.svg`,
          data:
            `<svg xmlns="http://www.w3.org/2000/svg" width="${size}mm" height="${size}mm" viewBox="0 0 ${size} ${size}">\n` +
            `<title>${esc(`Snowflake stack ${F.id(state)}: layer ${k + 1} of ${n}`)}</title>\n` +
            `<desc>${esc(`Layer ${k + 1} of ${n}, counted from the bottom. Red: cut. Blue: engrave lightly (the next layer's outline, and this layer's number). ${state.stackT} mm sheet. ${link}`)}</desc>\n` +
            layerBody(k) + '\n</svg>\n',
        });
      }

      // Every layer on one sheet, in order, reading left to right and down.
      const cols = Math.ceil(Math.sqrt(n));
      const rows = Math.ceil(n / cols);
      const pitch = size + 6;
      let sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * pitch}mm" height="${rows * pitch}mm" viewBox="0 0 ${cols * pitch} ${rows * pitch}">\n<title>${esc(`Snowflake stack ${F.id(state)}: all ${n} layers`)}</title>\n`;
      for (let k = 0; k < n; k++) {
        sheet += `<g id="layer-${pad(k + 1)}" transform="translate(${(k % cols) * pitch + 3} ${Math.floor(k / cols) * pitch + 3})">\n${layerBody(k)}\n</g>\n`;
      }
      files.push({ name: 'all-layers.svg', data: sheet + '</svg>\n' });

      progress((n + 1) / (n + 2));
      const pic = await makePNG({ width: 1600, height: 1600, alpha: false });
      const png = await new Promise((res) => pic.toBlob(res, 'image/png'));
      files.push({ name: 'stack.png', data: new Uint8Array(await png.arrayBuffer()) });

      const A = window.Stack.AXES[state.stackA];
      const B = window.Stack.AXES[state.stackB];
      const path = window.Stack.PATHS[state.stackPath];
      const empty = cuts.map((d, k) => (d ? 0 : k + 1)).filter(Boolean);
      const unnumbered = numbers.map((d, k) => (d || k === n - 1 ? 0 : k + 1)).filter(Boolean);
      files.push({
        name: 'README.txt',
        data: [
          `4D Snowflake: a stack of ${n} layers`,
          '',
          `Open this stack again:  ${link}`,
          '',
          'FILES',
          `  layer-01.svg ... layer-${pad(n)}.svg   one layer each, at full size, in millimetres`,
          '  all-layers.svg                  every layer on one sheet, in order, left to right and down',
          '  stack.png                       the stack as the app shows it',
          '',
          'IN THE CUT FILES',
          '  red lines    cut',
          '  blue lines   engrave or score lightly. They show where the next layer up is glued,',
          '               and the layer\'s number, which that next layer then hides.',
          '',
          'MEASURES',
          `  flake diameter    ${D} mm  (each file is ${size} x ${size} mm)`,
          `  sheet thickness   ${state.stackT} mm`,
          `  layers            ${n}, ${(n * state.stackT).toFixed(1)} mm tall when glued`,
          pins.length === 2
            ? `  alignment holes   two, ${state.stackPin} mm across, in the same place in every layer`
            : pins.length === 1
              ? `  alignment holes   one, ${state.stackPin} mm across: the layers share room for only one. It centres a layer; turn it to the blue outline.`
              : state.stackPin > 0
                ? '  alignment holes   none: no place is solid in every layer with room for a hole. Use the blue outlines.'
                : '  alignment holes   none (switched off)',
          '',
          'PUTTING IT TOGETHER',
          `  1. Cut every layer from ${state.stackT} mm sheet. Layer 01 is the bottom, layer ${pad(n)} the top.`,
          pins.length ? '  2. Stand a pin or skewer in each alignment hole of layer 01.' : '  2. Lay layer 01 down, engraved side up.',
          '  3. Glue layer 02 onto layer 01 inside the blue outline, then layer 03 onto layer 02, and so on up.',
          pins.length ? '  4. Pull the pins out before the glue has set hard, or trim them flush.' : '',
          '',
          'HOW THE LAYERS DIFFER',
          `  Each layer is the same flake cut ${Math.abs(state.stackStep)} further along a path through the 4D field.`,
          `  path: ${path.label.toLowerCase()}, along ${A.label}` + (path.two && B.k !== A.k ? ` and ${B.label}` : ''),
          state.single ? '  Loose pieces were dropped: each layer is its one largest piece.' : '  Layers may have loose pieces; the blue outline on the layer below shows where each goes.',
          empty.length ? `  Empty layers (nothing solid there): ${empty.join(', ')}.` : '',
          unnumbered.length ? `  Layers with no room for a number: ${unnumbered.join(', ')}. Their file names tell them apart.` : '',
          '',
        ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n'),
      });

      download(new Blob([window.Zip.build(files)], { type: 'application/zip' }), `snowflake-stack-${F.id(state)}.zip`);
      toast(`Stack saved: ${n} layers` + (pins.length ? `, ${pins.length} alignment hole${pins.length > 1 ? 's' : ''}` : ''), 4000);
      return { files, pins, numbers, cuts, size };
    } catch (err) {
      console.error(err);
      toast('The stack could not be exported: ' + err.message, 6000);
    } finally {
      busy = false;
      progress(null);
      stackDrawn = '';
      dirty = true;
    }
  }

  // The export settings are not part of a flake: they stay with this browser.
  const PREFS = ['png-size', 'png-aspect', 'svg-grid', 'svg-fit', 'svg-lines', 'opt-clear'];
  function loadPrefs() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem('snowflake.export') || '{}') || {};
    } catch (err) {
      // No storage (private window, file://): the defaults stand.
    }
    for (const id of PREFS) {
      const e = $(id);
      if (id in saved) {
        if (e.type === 'checkbox') e.checked = !!saved[id];
        else if ([...e.options].some((o) => o.value === String(saved[id]))) e.value = saved[id];
      }
      e.addEventListener('change', () => {
        const all = {};
        for (const k of PREFS) all[k] = $(k).type === 'checkbox' ? $(k).checked : $(k).value;
        try {
          localStorage.setItem('snowflake.export', JSON.stringify(all));
        } catch (err) {
          // As above.
        }
      });
    }
  }

  // ---------------------------------------------------------------- sharing

  // A link that opens a flake on its own, in the viewer.
  function linkOf(code) {
    return location.href.split('#')[0] + '#' + code;
  }

  async function share(code) {
    const url = linkOf(code || F.encode(state));
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied. It opens this flake on its own, with an Edit button.', 4000);
    } catch (err) {
      window.prompt('Copy this link:', url); // the clipboard is not available here
    }
  }

  function setViewing(on) {
    viewing = on;
    document.body.classList.toggle('viewing', on);
    if (on) setDrift(false);
    layout();
  }

  // From the viewer into the editor, with the shared flake. The flake that was
  // being edited before the link was opened goes one step Back.
  function openEditor() {
    const prev = loadWork();
    if (prev && F.encode(prev) !== F.encode(state)) {
      past.push(prev);
      $('btn-back').disabled = false;
    }
    setViewing(false);
    history.replaceState(null, '', location.pathname + location.search);
    syncAll();
    saveWork();
  }

  // ---------------------------------------------------------------- library

  function showLibraryCount() {
    const n = window.Library.count();
    $('btn-library').textContent = n ? `Library · ${n}` : 'Library';
  }

  async function saveToLibrary() {
    if (busy) return;
    busy = true;
    try {
      // A small picture for browsing: about 15 KB, so a few hundred fit in the browser's storage.
      const pic = await makePNG({ width: 240, height: 240, alpha: false });
      const res = window.Library.add({ code: F.encode(state), name: F.id(state), thumb: pic.toDataURL('image/jpeg', 0.8) });
      toast(res.already ? 'Already in the library: moved to the front' : `Saved to the library (${res.count})`);
    } catch (err) {
      console.error(err);
      const full = err && (err.name === 'QuotaExceededError' || err.code === 22);
      toast(full ? 'The browser\'s storage is full. Delete some flakes from the library first.' : 'Could not save: ' + err.message, 6000);
    } finally {
      busy = false;
      dirty = true;
      showLibraryCount();
    }
  }

  function openLibrary() {
    window.Library.show({
      open(code) {
        const st = F.decode(code);
        if (!st) {
          toast('That entry could not be read.');
          return;
        }
        window.Library.hide();
        snapshot();
        startTransition(() => Object.assign(state, st));
      },
      share,
      change: showLibraryCount,
    });
  }

  // The GPU's field against the CPU reference, over the flake. For checking.
  function compareGPU(N) {
    N = N || 96;
    const { fr, iso } = current(1);
    const grid = renderer.readGrid(fr, state, iso, N, 1, 1);
    const out = [0, 0, 0];
    const spin = window.Renderer.spinOf(state);
    let worst = 0;
    let sum = 0;
    let count = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N) * 2 - 1;
        const y = ((j + 0.5) / N) * 2 - 1;
        if (Math.hypot(x, y) > 1) continue;
        K.foldPoint(x, y, Math.round(state.mirrors), state.seam, spin, out);
        const err = Math.abs(K.kineticSlice(fr, out[0], out[1]) - grid[j * N + i]);
        worst = Math.max(worst, err);
        sum += err;
        count++;
      }
    }
    return { points: count, maxError: worst, meanError: sum / count };
  }

  // ---------------------------------------------------------------- start

  function tick(now) {
    requestAnimationFrame(tick);
    if (busy) return;
    const dt = Math.min(0.1, (now - tick.last) / 1000 || 0);
    tick.last = now;
    let moving = false;
    if (trans.phase) {
      stepTransition(now);
      moving = true;
    }
    if (drifting) {
      stepDrift(dt);
      moving = true;
    }
    if (dirty) {
      dirty = false;
      moving = true;
    }
    if (moving) {
      // Drop the moving view's resolution if the GPU cannot keep up.
      if (settled === false && dt > 0.03) {
        if (++slow > 12 && liveDpr > 0.75) {
          liveDpr = Math.max(0.75, liveDpr * 0.8);
          slow = 0;
        }
      } else {
        slow = 0;
      }
      draw(true);
      lastMove = now;
      settled = false;
    } else if (!settled && now - lastMove > 140) {
      draw(false);
      settled = true;
    }
  }

  function start() {
    try {
      renderer = new window.Renderer(canvas);
    } catch (err) {
      const f = $('fatal');
      f.hidden = false;
      f.textContent = err.message;
      console.error(err);
      return;
    }
    // A link opens its flake in the viewer; otherwise carry on with the last one edited.
    const shared = F.fromHash(location.hash);
    if (shared) {
      Object.assign(state, shared);
      setViewing(true);
    } else {
      const work = loadWork();
      if (work) Object.assign(state, work);
      if (location.hash.length > 1) {
        toast('That link could not be read.', 5000);
        history.replaceState(null, '', location.pathname + location.search);
      }
    }
    buildControls();
    syncAll();
    bindPointer();
    if (calm) {
      trans.phase = 0;
      grow = 1;
    }

    $('btn-new').addEventListener('click', newFlake);
    $('btn-back').addEventListener('click', back);
    $('btn-drift').addEventListener('click', () => setDrift(!drifting));
    $('btn-png').addEventListener('click', exportPNG);
    $('btn-svg').addEventListener('click', exportSVG);
    $('btn-zip').addEventListener('click', exportStack);
    stackMode();
    loadPrefs();
    $('opt-clear').title = 'PNG: transparent around the flake. SVG: no background rectangle.';
    $('btn-reset').addEventListener('click', () => {
      snapshot();
      startTransition(() => Object.assign(state, DEFAULTS));
    });
    $('btn-share').addEventListener('click', () => share());
    $('btn-save').addEventListener('click', saveToLibrary);
    $('btn-library').addEventListener('click', openLibrary);
    $('lib-close').addEventListener('click', () => window.Library.hide());
    $('btn-edit').addEventListener('click', openEditor);
    showLibraryCount();

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' && window.Library.isOpen) {
        window.Library.hide();
        return;
      }
      if (viewing) {
        if (e.key === 'e' || e.key === 'E') openEditor();
        return;
      }
      if (window.Library.isOpen) return;
      if (e.key === ' ') {
        e.preventDefault();
        setDrift(!drifting);
      } else if (e.key === 'n' || e.key === 'N') newFlake();
      else if (e.key === 'z' || e.key === 'Z') back();
    });
    // A share link pasted into this tab: show that flake in the viewer.
    window.addEventListener('hashchange', () => {
      const st = F.fromHash(location.hash);
      if (!st) return;
      window.Library.hide();
      Object.assign(state, st);
      syncAll();
      setViewing(true);
      if (!calm) {
        trans.phase = 2;
        trans.start = performance.now();
        grow = 0;
      }
    });
    const ro = new ResizeObserver(layout);
    ro.observe(stage);
    ro.observe($('panel'));
    $('panel').querySelector('.content').addEventListener('scroll', shapeBoard, { passive: true });
    layout();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      const f = $('fatal');
      f.hidden = false;
      f.textContent = 'The graphics context was lost. Reload the page.';
    });

    requestAnimationFrame(tick);
  }

  // For the console and for tests.
  window.Snow = { state, DEFAULTS, LOOKS, set, encode: F.encode, share, makePNG, makeSVG, exportStack, stackScene, compareGPU, current, get viewing() { return viewing; }, get renderer() { return renderer; } };

  start();
})();
