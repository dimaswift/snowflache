/*
 * WebGL2 renderer.
 *
 * Each frame: the flake's coverage goes to a 1024 px texture, three Gaussian
 * blurs of it become the shadow and the glow, then the picture is shaded at
 * full resolution with the field evaluated per pixel. The blurred textures are
 * low-frequency, so the same ones serve a PNG of any size, rendered in tiles.
 */
(function (root) {
  'use strict';

  const S = root.Shaders;

  const VIEW = 1.12; // half the picture's shorter side, in flake radii
  const PRE = 1.5; // half extent of the coverage, shadow and glow textures
  const MASK = 1024;
  const TILE = 1024;
  const GRID_TILE = 2048; // a grid read-back larger than this is done in tiles
  const KEEP_EXT = 1.03; // half extent of the "largest piece only" mask

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const v = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  }

  class Program {
    constructor(gl, frag, name) {
      this.gl = gl;
      const vs = this._compile(gl.VERTEX_SHADER, S.VERT, name);
      const fs = this._compile(gl.FRAGMENT_SHADER, frag, name);
      const p = gl.createProgram();
      gl.attachShader(p, vs);
      gl.attachShader(p, fs);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error(`Shader "${name}" did not link: ${gl.getProgramInfoLog(p)}`);
      }
      this.prog = p;
      this.locs = new Map();
    }
    _compile(type, src, name) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(`Shader "${name}" did not compile: ${gl.getShaderInfoLog(sh)}`);
      }
      return sh;
    }
    loc(name) {
      let l = this.locs.get(name);
      if (l === undefined) {
        l = this.gl.getUniformLocation(this.prog, name);
        this.locs.set(name, l);
      }
      return l;
    }
  }

  class Renderer {
    constructor(canvas) {
      const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('This browser has no WebGL2.');
      this.gl = gl;
      this.canvas = canvas;

      this.pMain = new Program(gl, S.main, 'main');
      this.pFast = new Program(gl, S.fast, 'fast');
      this.pMask = new Program(gl, S.mask, 'mask');
      this.pBlur = new Program(gl, S.blur, 'blur');
      this.pRead = new Program(gl, S.read, 'read');
      this.pLayer = new Program(gl, S.layer, 'layer');
      this.pStack = new Program(gl, S.stack, 'stack');
      this.pTower = new Program(gl, S.tower, 'tower');
      // A tower's slices: a 3D texture.
      this.towerTex = null;
      this.towerRes = 0;
      this.towerN = 0;
      // Its loose pieces, as a coarser 3D mask, when "largest piece only" is on.
      this.looseTex = gl.createTexture();
      this.looseOn = false;
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_3D, this.looseTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 1, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
      // A stack's layers: one slice of an array texture each.
      this.stackTex = null;
      this.stackFbo = gl.createFramebuffer();
      this.stackN = 0;
      this.stackRes = 0;

      gl.bindVertexArray(gl.createVertexArray());
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      // Half-float targets keep wide glows free of banding; 8 bits is the fallback.
      const canFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
      this.fmt = gl.RGBA8;
      if (canFloat) {
        const probe = this._target(4, 4, gl.RGBA16F, true);
        if (probe) {
          this.fmt = gl.RGBA16F;
          gl.deleteFramebuffer(probe.fbo);
          gl.deleteTexture(probe.tex);
        }
      }
      const mk = (n) => this._target(n, n, this.fmt);
      this.tMask = mk(MASK);
      this.tA = mk(MASK / 2);
      this.tS = mk(MASK / 2);
      this.tB = mk(MASK / 4);
      this.tG1 = mk(MASK / 4);
      this.tC = mk(MASK / 8);
      this.tG2 = mk(MASK / 8);
      this.grids = new Map(); // read-back targets and buffers, by size
      this.tile = null;

      // "Largest piece only": 0 on the islands. One kept texel until it is first needed.
      this.tKeep = gl.createTexture();
      this.keepN = 0;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.bindTexture(gl.TEXTURE_2D, this.tKeep);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([255]));
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ]) {
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
      this.pieces = 1; // how many pieces the last mask found
    }

    _target(w, h, fmt, probe) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        if (probe) return null;
        throw new Error('Could not create a render target.');
      }
      return { tex, fbo, w, h };
    }

    _draw() {
      this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    }

    // The kernel, the fold and the shape. `iso` is the level in effect; `keep`
    // applies the mask of "largest piece only".
    _setField(P, fr, st, iso, keep) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.tKeep);
      gl.uniform1i(P.loc('uKeepTex'), 3);
      gl.uniform1i(P.loc('uKeepOn'), keep ? 1 : 0);
      gl.uniform1f(P.loc('uKeepExt'), KEEP_EXT);
      const p = fr.p;
      gl.uniform4fv(P.loc('uE0[0]'), fr.e0.flat());
      gl.uniform1fv(P.loc('uD0[0]'), fr.d0);
      gl.uniform1fv(P.loc('uPh[0]'), fr.ph);
      gl.uniform4fv(P.loc('uDir[0]'), fr.dir.flat());
      gl.uniform4fv(P.loc('uAx'), fr.U);
      gl.uniform4fv(P.loc('uAy'), fr.W);
      gl.uniform1f(P.loc('uDensity'), p.density);
      gl.uniform1f(P.loc('uDt'), p.dt);
      gl.uniform1f(P.loc('uSoft'), Math.max(p.soften, 1e-4));
      gl.uniform1f(P.loc('uForceK'), p.forceK);
      gl.uniform1f(P.loc('uRatePi'), Math.PI * p.rate);
      gl.uniform1f(P.loc('uTotal'), Math.max(p.steps, 0) + 1);
      gl.uniform1f(P.loc('uEscape'), p.escape);
      gl.uniform1f(P.loc('uEscSoft'), p.escSoft);
      gl.uniform1f(P.loc('uMirrors'), Math.round(st.mirrors));
      gl.uniform1f(P.loc('uSeam'), st.seam);
      gl.uniform1f(P.loc('uSpin'), Renderer.spinOf(st));
      gl.uniform1f(P.loc('uIso'), iso);
      gl.uniform1f(P.loc('uTaper'), st.taper);
      gl.uniform1f(P.loc('uArm'), st.arm);
      gl.uniform1f(P.loc('uEdge'), st.edge);
      gl.uniform1f(P.loc('uBlend'), st.blend);
    }

    _setLook(P, st) {
      const gl = this.gl;
      const c3 = (name, hex) => gl.uniform3fv(P.loc(name), hexToRgb(hex));
      c3('uBgA', st.bgA);
      c3('uBgB', st.bgB);
      c3('uColLo', st.lo);
      c3('uColHi', st.hi);
      c3('uColGlow', st.glowC);
      c3('uColLine', st.lineC);
      gl.uniform1f(P.loc('uFillAmt'), st.fillAmt);
      gl.uniform1f(P.loc('uRelief'), st.relief);
      gl.uniform1f(P.loc('uBevel'), st.bevel);
      gl.uniform1f(P.loc('uSpec'), st.spec);
      gl.uniform1f(P.loc('uShine'), st.shine);
      gl.uniform1f(P.loc('uRim'), st.rim);
      gl.uniform1f(P.loc('uGlow'), st.glow);
      gl.uniform1f(P.loc('uShadow'), st.shadow);
      gl.uniform2f(P.loc('uShadowOff'), 0.012, -0.018);
      gl.uniform1f(P.loc('uLine'), st.line);
      gl.uniform1f(P.loc('uBands'), Math.round(st.bands));
      gl.uniform1f(P.loc('uBandGap'), st.bandGap);
      gl.uniform1f(P.loc('uTerrace'), st.terrace);
      gl.uniform1f(P.loc('uIrid'), st.irid);
      gl.uniform1f(P.loc('uGrain'), st.grain);
      gl.uniform1f(P.loc('uEdgeAmt'), st.edgeAmt);
      gl.uniform1f(P.loc('uVignette'), st.vignette);
      gl.uniform1f(P.loc('uLayers'), st.layers);
      gl.uniform1f(P.loc('uBurn'), st.burn);
    }

    _blur(src, tmp, dst, sigma) {
      const gl = this.gl;
      const P = this.pBlur;
      const step = sigma / (2 * PRE) / 2.5; // sigma is in flake radii; 2.5 taps per sigma
      gl.useProgram(P.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(P.loc('uTex'), 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
      gl.viewport(0, 0, tmp.w, tmp.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(P.loc('uOut'), tmp.w, tmp.h);
      gl.uniform2f(P.loc('uStep'), step, 0);
      this._draw();

      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, tmp.tex);
      gl.uniform2f(P.loc('uOut'), dst.w, dst.h);
      gl.uniform2f(P.loc('uStep'), 0, step);
      this._draw();
    }

    /*
     * The mask of "largest piece only", from the solid function on an N x N
     * grid: read back, sorted into pieces on the CPU, uploaded as a texture.
     */
    updateKeep(fr, st, iso, N) {
      const gl = this.gl;
      const grid = this.readGrid(fr, st, iso, N, 0, KEEP_EXT);
      const { mask, pieces } = root.Pieces.keepMask(grid, N, 2);
      this.pieces = pieces;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.tKeep);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (this.keepN === N) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.UNSIGNED_BYTE, mask);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
        this.keepN = N;
      }
    }

    /*
     * Draws the layers of a stack into the layer texture, bottom layer first.
     * `list` holds { fr, st, iso } per layer; `res` is the pictures' side;
     * `keep` applies "largest piece only" to each layer on its own.
     */
    updateStack(list, res, keep) {
      const gl = this.gl;
      const n = list.length;
      if (!this.stackTex || this.stackN !== n || this.stackRes !== res) {
        if (this.stackTex) gl.deleteTexture(this.stackTex);
        this.stackTex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.stackTex);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, res, res, n);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.stackN = n;
        this.stackRes = res;
      }
      const P = this.pLayer;
      for (let k = 0; k < n; k++) {
        const { fr, st, iso } = list[k];
        if (keep) this.updateKeep(fr, st, iso, 512);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.stackFbo);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.stackTex, 0, k);
        gl.viewport(0, 0, res, res);
        gl.useProgram(P.prog);
        this._setField(P, fr, st, iso, keep);
        gl.uniform1f(P.loc('uSize'), res);
        gl.uniform2f(P.loc('uTile'), 0, 0);
        gl.uniform1f(P.loc('uExtent'), KEEP_EXT);
        gl.uniform1f(P.loc('uRange'), 16);
        this._draw();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /*
     * Draws the slices of a tower into the 3D texture, bottom slice first.
     * With `single`, the tower's loose pieces are found as well (the slices are
     * read back at `maskRes` across and sorted into pieces that hold together
     * in 3D) and left out of the picture.
     */
    updateTower(list, res, single, maskRes) {
      const gl = this.gl;
      const n = list.length;
      this.looseOn = false;
      if (single) {
        const N = maskRes || 256;
        const codes = this.readSlices(list, N, 16);
        const vol = new Int8Array(codes.length);
        for (let c = 0; c < codes.length; c++) vol[c] = codes[c] > 127 ? 1 : -1;
        const mask = root.Mesh.looseMask(vol, N, N, n, 3);
        if (mask) {
          gl.activeTexture(gl.TEXTURE6);
          gl.bindTexture(gl.TEXTURE_3D, this.looseTex);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, N, N, n, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
          this.looseOn = true;
        }
      }
      if (!this.towerTex || this.towerN !== n || this.towerRes !== res) {
        if (this.towerTex) gl.deleteTexture(this.towerTex);
        this.towerTex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_3D, this.towerTex);
        gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, res, res, n);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
        this.towerN = n;
        this.towerRes = res;
      }
      const P = this.pLayer;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stackFbo);
      gl.viewport(0, 0, res, res);
      gl.useProgram(P.prog);
      gl.uniform1f(P.loc('uSize'), res);
      gl.uniform2f(P.loc('uTile'), 0, 0);
      gl.uniform1f(P.loc('uExtent'), KEEP_EXT);
      gl.uniform1f(P.loc('uRange'), 16);
      for (let k = 0; k < n; k++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.towerTex, 0, k);
        this._setField(P, list[k].fr, list[k].st, list[k].iso, false);
        this._draw();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /*
     * The slices of a tower as numbers, for making a mesh: one byte per point
     * of an N x N grid per slice, 128 on the outline, higher inside, covering
     * `range` texels in all. Slice after slice in one array.
     */
    readSlices(list, N, range) {
      const gl = this.gl;
      // The slices are drawn side by side into one large target and read back
      // a sheet at a time: one trip to the GPU per sheet, not per slice.
      const A = Math.max(N, 2048);
      let t = this.grids.get(A);
      if (!t) {
        t = this._target(A, A, gl.RGBA8);
        t.bytes = new Uint8Array(A * A * 4);
        this.grids.set(A, t);
      }
      const across = Math.floor(A / N);
      const perSheet = across * across;
      const out = new Uint8Array(N * N * list.length);
      const P = this.pLayer;
      gl.useProgram(P.prog);
      gl.uniform1f(P.loc('uSize'), N);
      gl.uniform1f(P.loc('uExtent'), KEEP_EXT);
      gl.uniform1f(P.loc('uRange'), range);
      for (let first = 0; first < list.length; first += perSheet) {
        const count = Math.min(perSheet, list.length - first);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        for (let q = 0; q < count; q++) {
          const x = (q % across) * N;
          const y = Math.floor(q / across) * N;
          gl.viewport(x, y, N, N);
          gl.uniform2f(P.loc('uTile'), x, y);
          this._setField(P, list[first + q].fr, list[first + q].st, list[first + q].iso, false);
          this._draw();
        }
        const rows = Math.ceil(count / across) * N;
        gl.readPixels(0, 0, A, rows, gl.RGBA, gl.UNSIGNED_BYTE, t.bytes);
        for (let q = 0; q < count; q++) {
          const x = (q % across) * N;
          const y = Math.floor(q / across) * N;
          let at = (first + q) * N * N;
          for (let j = 0; j < N; j++) {
            let from = 4 * ((y + j) * A + x);
            for (let i = 0; i < N; i++, from += 4) out[at++] = t.bytes[from];
          }
        }
      }
      gl.uniform2f(P.loc('uTile'), 0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return out;
    }

    _towerUniforms(st, view, ox, oy, ss, alpha) {
      const gl = this.gl;
      const P = this.pTower;
      gl.useProgram(P.prog);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_3D, this.towerTex);
      gl.uniform1i(P.loc('uVol'), 5);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_3D, this.looseTex);
      gl.uniform1i(P.loc('uLoose'), 6);
      gl.uniform1i(P.loc('uLooseOn'), this.looseOn ? 1 : 0);
      const g = Renderer.stackGeometry(st);
      gl.uniform1f(P.loc('uHeight'), g.solid);
      gl.uniform1f(P.loc('uTexel'), (2 * KEEP_EXT) / this.towerRes);
      gl.uniform1f(P.loc('uSliceZ'), g.solid / this.towerN);
      gl.uniform1f(P.loc('uLayerExt'), KEEP_EXT);
      this._camera(P, st);
      gl.uniform2f(P.loc('uCenter'), view.cx, view.cy);
      gl.uniform1f(P.loc('uFit'), view.fit);
      gl.uniform2f(P.loc('uOrigin'), ox, oy);
      gl.uniform1f(P.loc('uView'), VIEW * Math.hypot(1, g.solid / 2));
      gl.uniform1i(P.loc('uSS'), ss);
      gl.uniform1i(P.loc('uAlpha'), alpha ? 1 : 0);
      const c3 = (name, hex) => gl.uniform3fv(P.loc(name), hexToRgb(hex));
      c3('uBgA', st.bgA);
      c3('uBgB', st.bgB);
      c3('uColLo', st.lo);
      c3('uColHi', st.hi);
      gl.uniform1f(P.loc('uSpec'), st.spec);
      gl.uniform1f(P.loc('uGrain'), st.grain);
      gl.uniform1f(P.loc('uVignette'), st.vignette);
      gl.uniform1f(P.loc('uShadow'), st.shadow);
      gl.uniform1f(P.loc('uPaper'), st.layers > 0 ? 1 : 0);
    }

    // The tower's picture, into the canvas. updateTower comes first.
    renderTower(st, fast, view) {
      const gl = this.gl;
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      this._towerUniforms(st, view || { cx: cw / 2, cy: ch / 2, fit: Math.min(cw, ch) }, 0, 0, fast ? 1 : 2, false);
      this._draw();
    }

    // The camera looks at the middle of a stack or tower from camPitch above
    // the layers' plane; at camYaw 0 and straight above, the flake stands as
    // it does flat.
    _camera(P, st) {
      const gl = this.gl;
      const a = -Math.PI / 2 + st.camYaw;
      const e = Math.max(-1.5, Math.min(1.5, st.camPitch));
      const ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
      gl.uniform3f(P.loc('uCamR'), -sa, ca, 0);
      gl.uniform3f(P.loc('uCamU'), -ca * se, -sa * se, ce);
      gl.uniform3f(P.loc('uCamF'), -ce * ca, -ce * sa, -se);
    }

    _stackUniforms(st, view, ox, oy, ss, alpha) {
      const gl = this.gl;
      const P = this.pStack;
      gl.useProgram(P.prog);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.stackTex);
      gl.uniform1i(P.loc('uLayerTex'), 4);
      const g = Renderer.stackGeometry(st);
      gl.uniform1i(P.loc('uCount'), this.stackN);
      gl.uniform1f(P.loc('uThick'), g.thick);
      gl.uniform1f(P.loc('uAir'), g.air);
      gl.uniform1f(P.loc('uTexel'), (2 * KEEP_EXT) / this.stackRes);
      gl.uniform1f(P.loc('uLayerExt'), KEEP_EXT);
      this._camera(P, st);
      gl.uniform2f(P.loc('uCenter'), view.cx, view.cy);
      gl.uniform1f(P.loc('uFit'), view.fit);
      gl.uniform2f(P.loc('uOrigin'), ox, oy);
      gl.uniform1f(P.loc('uView'), g.view);
      gl.uniform1i(P.loc('uSS'), ss);
      gl.uniform1i(P.loc('uAlpha'), alpha ? 1 : 0);
      const c3 = (name, hex) => gl.uniform3fv(P.loc(name), hexToRgb(hex));
      c3('uBgA', st.bgA);
      c3('uBgB', st.bgB);
      c3('uColLo', st.lo);
      c3('uColHi', st.hi);
      c3('uColLine', st.lineC);
      gl.uniform1f(P.loc('uBurn'), st.burn);
      gl.uniform1f(P.loc('uGrain'), st.grain);
      gl.uniform1f(P.loc('uVignette'), st.vignette);
      gl.uniform1f(P.loc('uShadow'), st.shadow);
      gl.uniform1f(P.loc('uPaper'), st.layers > 0 ? 1 : 0);
    }

    // The stack's picture, into the canvas. updateStack comes first.
    renderStack(st, fast, view) {
      const gl = this.gl;
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      this._stackUniforms(st, view || { cx: cw / 2, cy: ch / 2, fit: Math.min(cw, ch) }, 0, 0, fast ? 1 : 2, false);
      this._draw();
    }

    // Coverage, then the shadow and the two glow textures.
    prepass(fr, st, iso, keep) {
      const gl = this.gl;
      const P = this.pMask;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tMask.fbo);
      gl.viewport(0, 0, MASK, MASK);
      gl.useProgram(P.prog);
      this._setField(P, fr, st, iso, keep);
      gl.uniform1f(P.loc('uPre'), PRE);
      gl.uniform1f(P.loc('uSize'), MASK);
      gl.uniform1f(P.loc('uGain'), 0.35 + 0.65 * Math.min(1, st.fillAmt));
      this._draw();
      this._blur(this.tMask, this.tA, this.tS, 0.014);
      this._blur(this.tS, this.tB, this.tG1, 0.05);
      this._blur(this.tG1, this.tC, this.tG2, 0.16);
    }

    // `view` places the flake: its centre (pixels from the image's bottom left)
    // and the side of the square it is fitted into.
    _mainUniforms(P, fr, st, iso, view, ox, oy, ss, alpha, keep) {
      const gl = this.gl;
      gl.useProgram(P.prog);
      this._setField(P, fr, st, iso, keep);
      this._setLook(P, st);
      gl.uniform2f(P.loc('uCenter'), view.cx, view.cy);
      gl.uniform1f(P.loc('uFit'), view.fit);
      gl.uniform2f(P.loc('uOrigin'), ox, oy);
      gl.uniform1f(P.loc('uView'), VIEW);
      gl.uniform1i(P.loc('uSS'), ss);
      gl.uniform1i(P.loc('uAlpha'), alpha ? 1 : 0);
      gl.uniform1f(P.loc('uPre'), PRE);
      const bind = (unit, name, t) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.uniform1i(P.loc(name), unit);
      };
      bind(0, 'uTexS', this.tS);
      bind(1, 'uTexG1', this.tG1);
      bind(2, 'uTexG2', this.tG2);
    }

    // The live view, into the canvas at its current size.
    render(fr, st, iso, fast, view) {
      const gl = this.gl;
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      view = view || { cx: cw / 2, cy: ch / 2, fit: Math.min(cw, ch) };
      const keep = !!st.single;
      // A coarse mask while the flake moves, a fine one for the sharp frame.
      if (keep) this.updateKeep(fr, st, iso, fast ? 512 : 2048);
      this.prepass(fr, st, iso, keep);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this._mainUniforms(fast ? this.pFast : this.pMain, fr, st, iso, view, 0, 0, 1, false, keep);
      this._draw();
    }

    // A picture of any size, tile by tile, into a 2D canvas.
    async renderImage(fr, st, iso, opt) {
      const gl = this.gl;
      const { width, height, ss, alpha, onProgress } = opt;
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error(`The browser could not allocate a ${width} x ${height} canvas.`);

      // The mask as fine as the picture's own pixels, within what memory allows.
      const keep = !!st.single;
      if (!opt.stack && !opt.tower) {
        if (keep) {
          const px = (Math.min(width, height) * KEEP_EXT) / VIEW;
          this.updateKeep(fr, st, iso, px > 4096 ? 8192 : px > 2048 ? 4096 : 2048);
        }
        this.prepass(fr, st, iso, keep);
      }
      const view = { cx: width / 2, cy: height / 2, fit: Math.min(width, height) };
      if (!this.tile) this.tile = this._target(TILE, TILE, gl.RGBA8);
      const buf = new Uint8Array(TILE * TILE * 4);
      const cols = Math.ceil(width / TILE);
      const rows = Math.ceil(height / TILE);
      let done = 0;
      for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
          const x0 = tx * TILE;
          const y0 = ty * TILE; // from the bottom, as GL counts
          const tw = Math.min(TILE, width - x0);
          const th = Math.min(TILE, height - y0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.tile.fbo);
          gl.viewport(0, 0, tw, th);
          if (opt.tower) this._towerUniforms(st, view, x0, y0, ss, alpha);
          else if (opt.stack) this._stackUniforms(st, view, x0, y0, ss, alpha);
          else this._mainUniforms(this.pMain, fr, st, iso, view, x0, y0, ss, alpha, keep);
          this._draw();
          gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          const img = ctx.createImageData(tw, th);
          const row = tw * 4;
          for (let r = 0; r < th; r++) {
            img.data.set(buf.subarray(r * row, (r + 1) * row), (th - 1 - r) * row);
          }
          ctx.putImageData(img, x0, height - y0 - th);
          done++;
          if (onProgress) onProgress(done / (cols * rows));
          // A pause between tiles so the page stays alive. Not a timer:
          // browsers hold timers back in a tab that is not in front.
          await new Promise((res) => {
            const ch = new MessageChannel();
            ch.port1.onmessage = () => res();
            ch.port2.postMessage(0);
          });
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('The GPU ran out of memory for this size.');
      return out;
    }

    /*
     * The solid function (which = 0) or the raw field (which = 1) on an N x N
     * grid over [-extent, extent]^2, as 32-bit floats. Row 0 is the bottom row;
     * sample (i, j) sits at ((i + 0.5) / N * 2 - 1) * extent. Islands are not
     * removed here.
     *
     * The result is a buffer that the next call of the same size reuses: use
     * it before reading again. Grids over 2048 across are read in tiles.
     */
    readGrid(fr, st, iso, N, which, extent) {
      const gl = this.gl;
      const T = Math.min(N, GRID_TILE);
      let t = this.grids.get(T);
      if (!t) {
        t = this._target(T, T, gl.RGBA8);
        t.bytes = new Uint8Array(T * T * 4);
        this.grids.set(T, t);
      }
      // One large buffer is kept and used again: a fresh 8192 grid is 268 MB,
      // and allocating that for each layer of a stack is slower than reading it.
      let out = null;
      if (N > T) {
        if (!this.bigGrid || this.bigGrid.length !== N * N) this.bigGrid = new Float32Array(N * N);
        out = this.bigGrid;
      }
      const P = this.pRead;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.useProgram(P.prog);
      this._setField(P, fr, st, iso, false);
      gl.uniform1f(P.loc('uSize'), N);
      gl.uniform1f(P.loc('uExtent'), extent);
      gl.uniform1i(P.loc('uWhich'), which);
      for (let y0 = 0; y0 < N; y0 += T) {
        for (let x0 = 0; x0 < N; x0 += T) {
          const w = Math.min(T, N - x0);
          const h = Math.min(T, N - y0);
          gl.viewport(0, 0, w, h);
          gl.uniform2f(P.loc('uOrigin'), x0, y0);
          this._draw();
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, t.bytes);
          if (!out) continue;
          const f = new Float32Array(t.bytes.buffer, 0, w * h);
          for (let r = 0; r < h; r++) out.set(f.subarray(r * w, (r + 1) * w), (y0 + r) * N + x0);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return out || new Float32Array(t.bytes.buffer, 0, N * N);
    }

    // A stack's measures in flake radii, and how far out its picture has to reach.
    static stackGeometry(st) {
      const n = Math.max(1, Math.min(64, Math.round(st.stackN)));
      const thick = Math.max(0.001, st.stackT / Math.max(1, st.stackSize / 2));
      const air = thick * Math.max(0, st.stackGap);
      const height = n * thick + (n - 1) * air;
      // `solid` is the height with no air: the glued stack's, and the tower's.
      return { n, thick, air, height, solid: n * thick, view: VIEW * Math.hypot(1, height / 2) };
    }

    // Arms point up at spin 0.
    static spinOf(st) {
      return Math.PI / 2 + (st.spin * Math.PI) / 180;
    }
  }

  Renderer.VIEW = VIEW;
  Renderer.KEEP_EXT = KEEP_EXT;
  root.Renderer = Renderer;
})(typeof self !== 'undefined' ? self : this);
