/*
 * GLSL sources.
 *
 * FIELD is the shared part: the kinetic kernel, the mirror fold and the flake's
 * solid function. Every program below is built on it, so the live view, the PNG
 * render and the grid the SVG is traced from all see the same shape.
 */
(function (root) {
  'use strict';

  const VERT = `#version 300 es
void main() {
  // One triangle that covers the viewport; no vertex buffers.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

  const FIELD = `
const int NB = 5;

// Per body: C - V, its length, the wave's phase at C (mod 2 pi), start direction.
uniform vec4 uE0[NB];
uniform float uD0[NB];
uniform float uPh[NB];
uniform vec4 uDir[NB];
// The slice plane's axes in kernel space, per flake radius.
uniform vec4 uAx;
uniform vec4 uAy;

uniform float uDensity;
uniform float uDt;
uniform float uSoft;
uniform float uForceK;
uniform float uRatePi;
uniform float uTotal;     // max(steps, 0) + 1
uniform float uEscape;
uniform float uEscSoft;

uniform float uMirrors;
uniform float uSeam;
uniform float uSpin;

uniform float uIso;
uniform float uTaper;
uniform float uArm;
uniform float uEdge;
uniform float uBlend;

// "Largest piece only": a mask over [-uKeepExt, uKeepExt]^2, 0 on the islands.
uniform int uKeepOn;
uniform sampler2D uKeepTex;
uniform float uKeepExt;

float smin(float a, float b, float k) {
  if (k <= 0.0) return min(a, b);
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

void accel(in vec4 x[NB], out vec4 a[NB]) {
  for (int i = 0; i < NB; i++) a[i] = vec4(0.0);
  for (int i = 0; i < NB - 1; i++) {
    for (int j = i + 1; j < NB; j++) {
      vec4 r = x[j] - x[i];
      float k = pow(dot(r, r) + uSoft, -uForceK);
      a[i] += r * k;
      a[j] -= r * k;
    }
  }
}

// The kinetic field at the slice point p (flake radius = 1).
float kinetic(vec2 p) {
  vec4 dl = p.x * uAx + p.y * uAy;
  float dd = dot(dl, dl);
  vec4 x[NB];
  vec4 v[NB];
  vec4 a[NB];
  vec4 b[NB];
  for (int i = 0; i < NB; i++) {
    // |C + dl - V| - |C - V|, without the cancellation of computing both.
    float num = 2.0 * dot(uE0[i], dl) + dd;
    float d = sqrt(max(uD0[i] * uD0[i] + num, 0.0));
    float ph = uPh[i] + uRatePi * num / max(d + uD0[i], 1e-20);
    x[i] = (uDensity * cos(ph)) * uDir[i];
    v[i] = vec4(0.0);
  }
  accel(x, a);

  float ns = floor(uTotal);
  float lw = uTotal - ns;
  float acc = 0.0;
  float alive = 1.0;
  float hdt2 = 0.5 * uDt * uDt;
  for (int s = 0; s < 64; s++) {
    float fs = float(s);
    if (fs > ns) break;
    float wgt = fs < ns ? 1.0 : lw;
    if (wgt <= 0.0) break;

    for (int i = 0; i < NB; i++) x[i] += v[i] * uDt + a[i] * hdt2;
    accel(x, b);
    float kt = 0.0;
    float m2 = 0.0;
    for (int i = 0; i < NB; i++) {
      v[i] += 0.5 * (a[i] + b[i]) * uDt;
      a[i] = b[i];
      kt += dot(v[i], v[i]);
      m2 = max(m2, dot(x[i], x[i]));
    }

    acc += wgt * alive * kt;
    if (uEscSoft > 0.0) alive *= 1.0 - smoothstep(uEscape, uEscape * (1.0 + 20.0 * uEscSoft), m2);
    if (uEscSoft <= 0.0 ? m2 > uEscape : alive < 1e-3) break;
  }
  return log(1.0 + acc);
}

// The mirror fold: n mirror lines through the centre. perp is the distance
// from the nearest arm axis.
vec2 foldPoint(vec2 s, out float perp) {
  float r = length(s);
  float a = r > 1e-12 ? atan(s.y, s.x) - uSpin : 0.0;
  if (uMirrors < 0.5) {
    perp = 0.0;
    return r * vec2(cos(a), sin(a));
  }
  float c = cos(uMirrors * a);
  float sn = sin(uMirrors * a);
  float k = 1.0 - uSeam;
  float th = atan(sqrt(sn * sn + (1.0 - k * k) * c * c), k * c) / uMirrors;
  vec2 d = vec2(cos(th), sin(th));
  perp = r * d.y;
  return r * d;
}

// The flake: positive inside, surface at 0. Past the rim it is the rim's own
// (negative) value and the field is not evaluated.
float solid(vec2 s, out float fRaw) {
  float r = length(s);
  float g = (1.0 - r) * uEdge;
  fRaw = 0.0;
  if (r > 1.02) return g;
  float perp;
  vec2 p = foldPoint(s, perp);
  float f = kinetic(p);
  fRaw = f;
  float F = f - uIso - uTaper * r * r - uArm * perp;
  return smin(F, g, uBlend);
}

// 0 where the point belongs to a dropped island, 1 elsewhere. The mask's edge
// runs through the gap between pieces, so it never shows.
float keepAt(vec2 s) {
  if (uKeepOn == 0) return 1.0;
  return step(0.5, textureLod(uKeepTex, s / (2.0 * uKeepExt) + 0.5, 0.0).r);
}
`;

  // The picture: the flake with relief, lines and an edge, over a background
  // with the flake's glow and shadow. FAST takes the gradient from screen
  // derivatives (one field evaluation per pixel) for the moving view.
  const MAIN = `
uniform vec2 uOrigin;     // this tile's corner within the whole image
uniform vec2 uCenter;     // where the flake's centre sits in the image, in pixels
uniform float uFit;       // the side of the square the flake is fitted into, in pixels
uniform float uView;      // half that side, in flake radii
uniform int uSS;          // samples per pixel side
uniform int uAlpha;       // 1: no background, straight alpha
uniform float uPre;       // half extent of the glow and shadow textures

uniform sampler2D uTexS;
uniform sampler2D uTexG1;
uniform sampler2D uTexG2;

uniform vec3 uBgA;
uniform vec3 uBgB;
uniform vec3 uColLo;
uniform vec3 uColHi;
uniform vec3 uColGlow;
uniform vec3 uColLine;
uniform float uFillAmt;
uniform float uRelief;
uniform float uBevel;
uniform float uSpec;
uniform float uShine;
uniform float uRim;
uniform float uGlow;
uniform float uShadow;
uniform vec2 uShadowOff;
uniform float uLine;
uniform float uBands;
uniform float uBandGap;
uniform float uTerrace;
uniform float uIrid;
uniform float uGrain;
uniform float uEdgeAmt;
uniform float uVignette;
uniform float uLayers;    // > 0: the flake is a stack of paper sheets, one per band
uniform float uBurn;      // laser scorch along every cut

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Paper fibres: fine grain along the sheet and a faint broad mottling, about
// zero on average. q is in pixels of a 1000-pixel picture, so the paper looks
// the same at any size.
float fibres(vec2 q) {
  return 0.8 * (vnoise(q * vec2(1.1, 0.5)) - 0.5) + 0.2 * (vnoise(q * 0.06 + 31.7) - 0.5);
}

const vec2 LIGHT2 = vec2(-0.5523, 0.8336);        // toward the light, in the picture's plane

// How far a sheet's shadow reaches, in pixels.
float castLength() {
  return 9.0 * uLayers * uFit / 1000.0;
}

/*
 * One sheet of the laser-cut stack. Sheet j is the paper where the solid
 * function is above j bands; sheet 0 is the whole flake. A sheet is flat. It
 * lies in the shadow of the sheets above, it is scorched along its own cut,
 * and its cut face catches or loses the light.
 *   sdL: the solid function half a shadow length and a whole one toward the light
 *   dir: unit vector uphill;  gpx: the slope per pixel
 */
vec3 sheet(float j, float sd, vec2 sdL, vec2 dir, float gpx, float pxs, vec2 q) {
  vec3 col = mix(uColLo, uColHi, uBands > 0.5 ? j / uBands : 1.0);
  col *= 1.0 + 0.045 * fibres(q + j * 53.0);

  if (j < uBands - 0.5) {
    float next = (j + 1.0) * uBandGap;
    // Cast: a sheet above stands between this point and the light. Two
    // samples along the way, so that a narrow sheet's shadow stays joined to it;
    // the far one is the fainter.
    float soft = gpx * 2.2 * pxs;
    float thrown = max(smoothstep(-1.0, 1.0, (sdL.x - next) / soft), 0.75 * smoothstep(-1.0, 1.0, (sdL.y - next) / soft));
    // Contact: a little dark all round, right where two sheets touch.
    float touching = 1.0 - smoothstep(0.0, 2.0 * uLayers * pxs, (next - sd) / gpx);
    col *= 1.0 - min(0.5, 0.3 * uLayers) * max(thrown, 0.6 * touching * touching);
  }

  float own = max(sd - j * uBandGap, 0.0) / gpx;             // pixels in from this sheet's own cut
  col *= 1.0 + 0.08 * uLayers * exp(-own / (1.1 * pxs)) * dot(-dir, LIGHT2);
  col = mix(col, uColLine, uBurn * 0.6 * exp(-own / (3.0 * pxs)));
  col = mix(col, uColLine * 0.4, uBurn * 0.9 * exp(-own / (0.75 * pxs)));
  return col;
}

// One sample of the flake: premultiplied colour and coverage.
//   grad: d(solid)/d(flake radius);  px1: one pixel;  aa: this sample's width.
vec4 shadeFlake(vec2 s, vec2 px, float sd, vec2 sdL, float f0, vec2 grad, float px1, float aa) {
  float r = length(s);
  float gl = length(grad) + 1e-6;
  float cov = clamp(0.5 + sd / (gl * aa), 0.0, 1.0);
  cov = min(cov, clamp(0.5 + (1.0 - r) / aa, 0.0, 1.0));
  cov *= keepAt(s);
  if (cov <= 0.0) return vec4(0.0);

  float sdp = max(sd, 0.0);
  float dist = sdp / (gl * px1);                  // pixels from the edge
  float pxs = uFit / 1000.0;       // line widths follow the image size

  if (uLayers > 0.0) {
    // Laser-cut paper. Across the edge between two sheets the colour is blended
    // over one sample's width, as the flake's own edge is.
    vec2 dir = grad / gl;
    float gpx = gl * px1;
    vec2 q = px / pxs;
    float u = sdp / uBandGap;
    float k = floor(u + 0.5);
    vec3 pc;
    if (uBands > 0.5 && k >= 1.0 && k <= uBands) {
      float t = clamp(0.5 + (u - k) * uBandGap / (gl * aa), 0.0, 1.0);
      pc = mix(sheet(k - 1.0, sdp, sdL, dir, gpx, pxs, q), sheet(k, sdp, sdL, dir, gpx, pxs, q), t);
    } else {
      pc = sheet(clamp(floor(u), 0.0, uBands), sdp, sdL, dir, gpx, pxs, q);
    }
    return vec4(pc, 1.0) * (cov * clamp(uFillAmt, 0.0, 1.0));
  }

  // Height: a bevel that rises steeply from the edge, on a wider dome that
  // keeps following the field inside, so the interior is not flat.
  float ex = exp(-sdp / uBevel);
  float ed = exp(-sdp / (5.0 * uBevel));
  float h = 1.0 - 0.62 * ex - 0.38 * ed;
  float dh = (0.62 * ex + 0.076 * ed) / uBevel;

  // Bands: the levels iso + j * gap, each a terrace step and an engraved line.
  float lineM = 0.0;
  float level = 0.0;
  if (uBands > 0.5) {
    float u = sdp / uBandGap;
    float j = floor(u + 0.5);
    float loc = u - j;
    float upx = gl * px1 / uBandGap;              // one pixel, in bands
    float fade = clamp(2.0 - 4.0 * upx, 0.0, 1.0);  // bands thinner than ~2 px fade out
    level = clamp(j, 0.0, uBands);
    if (j >= 1.0 && j <= uBands) {
      float w = clamp(1.5 * upx, 0.16, 0.5);
      float q = clamp(0.5 + 0.5 * loc / w, 0.0, 1.0);
      level = j - 1.0 + q * q * (3.0 - 2.0 * q);
      dh += fade * uTerrace * 0.3 * (6.0 * q * (1.0 - q)) / (2.0 * w * uBandGap);
      float lw = 0.55 * pxs;
      lineM = fade * (1.0 - smoothstep(lw - 0.5, lw + 0.5, abs(loc) / upx));
    }
  }

  float tone = h;
  if (uBands > 0.5) tone = mix(h, h * (0.3 + 0.7 * level / uBands), 0.75 * uTerrace);
  vec3 base = mix(uColLo, uColHi, clamp(tone, 0.0, 1.0));

  vec3 n = normalize(vec3(-grad * dh * (uRelief * 0.011), 1.0));
  const vec3 L = vec3(-0.4527, 0.6237, 0.6371);   // from the upper left
  const vec3 H = vec3(-0.2502, 0.3447, 0.9048);   // halfway to the viewer
  float diff = max(dot(n, L), 0.0);
  float sp = pow(max(dot(n, H), 0.0), uShine);

  if (uIrid > 0.0) {
    // A thin-film tint: the hue follows the depth, the slope and the radius.
    // The tint keeps the brightness and only turns the hue.
    float t = 0.08 * sdp / uBevel + 0.9 * (1.0 - n.z) + 0.8 * r + 0.3 * f0;
    vec3 pal = 1.0 + 0.32 * cos(6.2831853 * (t + vec3(0.0, 0.33, 0.67)));
    base = mix(base, base * pal, uIrid);
  }

  vec3 col = base * (0.34 + 0.86 * diff);          // 0.89 on a flat face: room for highlights
  col += uSpec * sp;
  col += uRim * pow(1.0 - n.z, 2.0) * uColHi * 0.5;

  float edge = 1.0 - smoothstep(0.0, 1.4 * pxs + 0.6, dist);
  col = mix(col, uColHi, edge * uEdgeAmt);
  col = mix(col, uColLine, lineM * uLine);

  float op = clamp(uFillAmt + lineM * uLine + edge * uEdgeAmt, 0.0, 1.0);
  return vec4(col, 1.0) * (cov * op);
}

// The solid function half a shadow length and a whole one toward the light.
// A dropped island casts nothing.
vec2 solidLit(vec2 s, float px1) {
  vec2 step1 = LIGHT2 * (0.5 * castLength() * px1);
  float t;
  vec2 a = s + step1;
  vec2 b = a + step1;
#ifdef FAST
  // While the flake moves, one sample: three quarters of the way.
  vec2 m = s + 1.5 * step1;
  return vec2(keepAt(m) > 0.5 ? solid(m, t) : -1.0);
#else
  return vec2(keepAt(a) > 0.5 ? solid(a, t) : -1.0, keepAt(b) > 0.5 ? solid(b, t) : -1.0);
#endif
}

void main() {
  vec2 px = gl_FragCoord.xy + uOrigin;
  float px1 = uView / (0.5 * uFit);
  vec2 sC = (px - uCenter) * px1;
  vec4 fl = vec4(0.0);

#ifdef FAST
  float f0;
  float sd = solid(sC, f0);
  vec2 grad = vec2(dFdx(sd), dFdy(sd)) / px1;
  vec2 sdL = vec2(0.0);
  if (uLayers > 0.0) sdL = solidLit(sC, px1);
  fl = shadeFlake(sC, px, sd, sdL, f0, grad, px1, px1);
#else
  float e = max(px1, 5e-4);
  float aa = px1 / float(uSS);
  for (int iy = 0; iy < uSS; iy++) {
    for (int ix = 0; ix < uSS; ix++) {
      vec2 o = (vec2(float(ix), float(iy)) + 0.5) / float(uSS) - 0.5;
      vec2 s = sC + o * px1;
      if (dot(s, s) > 1.0404) continue;
      float f0;
      float t;
      float sd = solid(s, f0);
      float sx = solid(s + vec2(e, 0.0), t);
      float sy = solid(s + vec2(0.0, e), t);
      vec2 sdL = vec2(0.0);
      if (uLayers > 0.0) sdL = solidLit(s, px1);
      fl += shadeFlake(s, px + o, sd, sdL, f0, vec2(sx - sd, sy - sd) / e, px1, aa);
    }
  }
  fl /= float(uSS * uSS);
#endif

  vec2 uvP = sC / (2.0 * uPre) + 0.5;
  float sh = texture(uTexS, uvP - uShadowOff / (2.0 * uPre)).r;
  float glow = clamp(uGlow * (0.22 * texture(uTexG1, uvP).r + 0.62 * texture(uTexG2, uvP).r), 0.0, 1.0);
  float shadow = clamp(uShadow * sh, 0.0, 1.0);
  float nz = hash12(px) - 0.5;

  if (uAlpha == 1) {
    vec3 pm = uColGlow * glow;
    float a = glow + shadow * (1.0 - glow);
    pm = fl.rgb + pm * (1.0 - fl.a);
    a = fl.a + a * (1.0 - fl.a);
    outColor = a > 0.0 ? vec4(pm / a, a) : vec4(0.0);
  } else {
    float rr = length(sC) / uView;
    vec3 bg = mix(uBgA, uBgB, smoothstep(0.0, 1.35, rr));
    bg *= 1.0 - uVignette * smoothstep(0.7, 2.0, rr);
    if (uLayers > 0.0) bg *= 1.0 + 0.045 * fibres(px / (uFit / 1000.0) + 211.0);
    bg *= 1.0 - shadow;
    bg = 1.0 - (1.0 - bg) * (1.0 - uColGlow * glow);
    vec3 col = fl.rgb + bg * (1.0 - fl.a);
    col += nz * (uGrain + 1.0 / 255.0);
    outColor = vec4(col, 1.0);
  }
}
`;

  // The flake's coverage on a square of half extent uPre: the source of the
  // glow and the shadow.
  const MASK = `
uniform float uPre;
uniform float uSize;
uniform float uGain;
out vec4 outColor;
void main() {
  vec2 s = (gl_FragCoord.xy / uSize * 2.0 - 1.0) * uPre;
  float px1 = 2.0 * uPre / uSize;
  float f0;
  float sd = solid(s, f0);
  float gl = length(vec2(dFdx(sd), dFdy(sd))) + 1e-9;
  float cov = clamp(0.5 + sd / gl, 0.0, 1.0);
  cov = min(cov, clamp(0.5 + (1.0 - length(s)) / px1, 0.0, 1.0));
  outColor = vec4(cov * keepAt(s) * uGain);
}
`;

  // One direction of a Gaussian blur, 17 taps, sigma = 2.5 taps.
  const BLUR = `
uniform sampler2D uTex;
uniform vec2 uOut;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  float acc = 0.0;
  float ws = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-0.08 * float(i * i));
    acc += w * texture(uTex, uv + float(i) * uStep).r;
    ws += w;
  }
  outColor = vec4(acc / ws);
}
`;

  // The solid function (or the raw field) on a grid, each value's 32 bits in
  // the four bytes of an RGBA8 pixel: an exact read-back with no extension.
  const READ = `
uniform float uSize;      // the whole grid's side
uniform vec2 uOrigin;     // this tile's corner within it
uniform float uExtent;
uniform int uWhich;
out vec4 outColor;
void main() {
  vec2 s = ((gl_FragCoord.xy + uOrigin) / uSize * 2.0 - 1.0) * uExtent;
  float f0;
  float sd = solid(s, f0);
  uint b = floatBitsToUint(uWhich == 0 ? sd : f0);
  outColor = vec4(float(b & 255u), float((b >> 8) & 255u), float((b >> 16) & 255u), float(b >> 24)) / 255.0;
}
`;


  // One layer of a stack or slice of a tower, as a picture to sample: how far
  // each point is from the outline, in texels, over a range of uRange texels
  // (half of it either side). 0.5 is the outline, above it is inside.
  const LAYER = `
uniform float uSize;
uniform vec2 uTile;       // where this picture starts in its target (several can share one)
uniform float uExtent;
uniform float uRange;
out vec4 outColor;
void main() {
  vec2 s = ((gl_FragCoord.xy - uTile) / uSize * 2.0 - 1.0) * uExtent;
  float f0;
  float sd = solid(s, f0);
  float d = sd / (length(vec2(dFdx(sd), dFdy(sd))) + 1e-9);
  d = min(d, (1.0 - length(s)) * uSize / (2.0 * uExtent));
  if (keepAt(s) < 0.5) d = min(d, -0.5 * uRange);
  outColor = vec4(clamp(0.5 + d / uRange, 0.0, 1.0));
}
`;

  /*
   * The stack: the layers as slabs of card piled along z, seen from any side.
   * A ray goes through the slabs nearest first. Entering a slab inside the
   * layer's outline it has hit a face; otherwise it walks across the slab and
   * may run into the layer's cut edge, a wall. Faces are paper, scorched near
   * the cut; walls are the charred cut itself. Layers shade one another.
   */
  const STACK = `
uniform sampler2DArray uLayerTex;
uniform int uCount;
uniform float uThick;     // one layer, in flake radii
uniform float uAir;       // air between layers, in flake radii
uniform float uTexel;     // one texel of a layer's picture, in flake radii
uniform float uLayerExt;  // the pictures' half extent
uniform vec3 uCamR;       // the camera's right, up and forward, in the stack's frame
uniform vec3 uCamU;
uniform vec3 uCamF;

uniform vec2 uOrigin;
uniform vec2 uCenter;
uniform float uFit;
uniform float uView;
uniform int uSS;
uniform int uAlpha;

uniform vec3 uBgA;
uniform vec3 uBgB;
uniform vec3 uColLo;
uniform vec3 uColHi;
uniform vec3 uColLine;
uniform float uBurn;
uniform float uGrain;
uniform float uVignette;
uniform float uShadow;
uniform float uPaper;     // 1: the background is paper

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fibres(vec2 q) {
  return 0.8 * (vnoise(q * vec2(1.1, 0.5)) - 0.5) + 0.2 * (vnoise(q * 0.06 + 31.7) - 0.5);
}

float zBot(int k) { return (float(k) - 0.5 * float(uCount)) * (uThick + uAir) + 0.5 * uAir; }
float zTop(int k) { return zBot(k) + uThick; }
float codeAt(int k, vec2 p) { return texture(uLayerTex, vec3(p / (2.0 * uLayerExt) + 0.5, float(k))).r; }

// The light sits up and to the left of the camera and turns with it.
vec3 light() { return normalize(-0.45 * uCamR + 0.6 * uCamU - 0.66 * uCamF); }

// How much of the light the other layers keep from the point p of layer k.
float shadowOn(vec3 p, int k) {
  vec3 L = light();
  if (abs(L.z) < 0.08) return 0.0;
  int dir = L.z > 0.0 ? 1 : -1;
  float occ = 0.0;
  for (int i = 1; i <= 20; i++) {
    int j = k + dir * i;
    if (j < 0 || j >= uCount) break;
    vec2 q0 = p.xy + L.xy * ((zBot(j) - p.z) / L.z);
    vec2 q1 = p.xy + L.xy * ((zTop(j) - p.z) / L.z);
    occ = max(occ, max(smoothstep(0.44, 0.56, codeAt(j, q0)), smoothstep(0.44, 0.56, codeAt(j, q1))));
    if (occ > 0.98) break;
  }
  return occ;
}

// A layer's face: paper, lighter toward the top of the stack, scorched near the cut.
vec3 faceColor(int k, vec3 p, float c, float nz) {
  vec3 col = mix(uColLo, uColHi, uCount > 1 ? float(k) / float(uCount - 1) : 1.0);
  col *= 1.0 + 0.045 * fibres(p.xy * 446.0 + float(k) * 53.0);
  float inside = max(c - 0.5, 0.0) * 16.0 * uTexel;       // flake radii in from the cut
  col = mix(col, uColLine, uBurn * 0.6 * exp(-inside / 0.0067));
  col = mix(col, uColLine * 0.4, uBurn * 0.9 * exp(-inside / 0.0017));
  float lit = max(light().z * nz, 0.0) * (1.0 - 0.8 * shadowOn(p, k));
  return col * (0.5 + 0.62 * lit);
}

// A layer's cut edge: charred, darker where it meets the next layer.
vec3 wallColor(int k, vec3 p) {
  float e = uTexel;
  vec2 g = vec2(codeAt(k, p.xy + vec2(e, 0.0)) - codeAt(k, p.xy - vec2(e, 0.0)),
                codeAt(k, p.xy + vec2(0.0, e)) - codeAt(k, p.xy - vec2(0.0, e)));
  vec3 n = vec3(-normalize(g + 1e-7), 0.0);
  float lit = max(dot(n, light()), 0.0) * (1.0 - 0.7 * shadowOn(p, k));
  vec3 col = mix(uColLo * 0.62, uColLine, clamp(uBurn * 1.5, 0.0, 1.0)) * (0.36 + 0.6 * lit);
  float zf = (p.z - zBot(k)) / uThick;
  col *= 1.0 - 0.32 * smoothstep(0.28, 0.5, abs(zf - 0.5));
  col *= 1.0 + 0.1 * (vnoise(vec2(dot(p.xy, vec2(n.y, -n.x)), p.z) * 900.0) - 0.5);
  return col;
}

// One ray: premultiplied colour and coverage. ground is the stack's shadow
// on the sheet it stands on, where the ray reaches that.
vec4 march(vec3 o, vec3 f, float pix, out float ground) {
  vec3 acc = vec3(0.0);
  float A = 0.0;
  ground = 0.0;
  bool down = f.z < 0.0;
  if (abs(f.z) > 1e-4) {
    for (int i = 0; i < 64; i++) {
      if (i >= uCount || A > 0.985) break;
      int k = down ? uCount - 1 - i : i;
      float z0 = down ? zTop(k) : zBot(k);
      float z1 = down ? zBot(k) : zTop(k);
      vec3 pIn = o + f * ((z0 - o.z) / f.z);
      vec3 pOut = o + f * ((z1 - o.z) / f.z);
      vec2 seg = pOut.xy - pIn.xy;
      float len = length(seg);
      if (min(length(pIn.xy), length(pOut.xy)) > 1.05 + len) continue;

      float c = codeAt(k, pIn.xy);
      float aFace = clamp(0.5 + (c - 0.5) * 16.0 * uTexel / pix, 0.0, 1.0);
      if (aFace > 0.0) {
        acc += (1.0 - A) * aFace * faceColor(k, pIn, c, down ? 1.0 : -1.0);
        A += (1.0 - A) * aFace;
      }
      if (aFace < 1.0 && len > 1e-6 && A < 0.985) {
        // Across the slab, a little at a time: is the cut edge in the way?
        vec2 dir = seg / len;
        float t = 0.0;
        for (int j = 0; j < 40; j++) {
          float away = (0.5 - codeAt(k, pIn.xy + dir * t)) * 16.0 * uTexel;
          if (away < 0.35 * uTexel) {
            vec3 pw = vec3(pIn.xy + dir * t, mix(z0, z1, t / len));
            acc += (1.0 - A) * wallColor(k, pw);
            A = 1.0;
            break;
          }
          t += clamp(0.7 * away, 0.6 * uTexel, 3.0 * uTexel);
          if (t >= len) break;
        }
      }
    }
  }
  if (A < 0.985 && down) {
    vec3 G = o + f * ((zBot(0) - o.z) / f.z);
    vec3 L = light();
    if (L.z > 0.08) {
      for (int i = 0; i < 64; i++) {
        if (i >= uCount) break;
        vec2 q = G.xy + L.xy * ((zBot(i) + 0.5 * uThick - G.z) / L.z);
        ground = max(ground, smoothstep(0.3, 0.62, codeAt(i, q)));
      }
    }
  }
  return vec4(acc, A);
}

void main() {
  vec2 px = gl_FragCoord.xy + uOrigin;
  float px1 = uView / (0.5 * uFit);
  vec2 sC = (px - uCenter) * px1;
  vec4 fl = vec4(0.0);
  float ground = 0.0;
  for (int iy = 0; iy < uSS; iy++) {
    for (int ix = 0; ix < uSS; ix++) {
      vec2 s = sC + ((vec2(float(ix), float(iy)) + 0.5) / float(uSS) - 0.5) * px1;
      float g;
      fl += march(uCamR * s.x + uCamU * s.y - uCamF * 20.0, uCamF, px1 / float(uSS), g);
      ground += g;
    }
  }
  fl /= float(uSS * uSS);
  ground *= max(uShadow, 0.4) * 0.55 / float(uSS * uSS);
  float nz = hash12(px) - 0.5;

  if (uAlpha == 1) {
    float a = fl.a + ground * (1.0 - fl.a);
    outColor = a > 0.0 ? vec4(fl.rgb / a, a) : vec4(0.0);
  } else {
    float rr = length(sC) / uView;
    vec3 bg = mix(uBgA, uBgB, smoothstep(0.0, 1.35, rr));
    bg *= 1.0 - uVignette * smoothstep(0.7, 2.0, rr);
    if (uPaper > 0.5) bg *= 1.0 + 0.045 * fibres(px / (uFit / 1000.0) + 211.0);
    bg *= 1.0 - ground;
    vec3 col = fl.rgb + bg * (1.0 - fl.a);
    col += nz * (uGrain + 1.0 / 255.0);
    outColor = vec4(col, 1.0);
  }
}
`;


  /*
   * The tower: the stack made continuous. Its slices fill a 3D texture, and a
   * ray is walked through that block until it is inside. The surface is
   * smooth, so it is lit as one: by its slope, by how hemmed in a point is,
   * and by what stands between it and the light.
   */
  const TOWER = `
uniform highp sampler3D uVol;
uniform highp sampler3D uLoose;   // "largest piece only": 1 away from the largest piece
uniform int uLooseOn;
uniform float uHeight;    // the tower's height, in flake radii
uniform float uTexel;     // one texel across a slice, in flake radii
uniform float uSliceZ;    // from one slice to the next, in flake radii
uniform float uLayerExt;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamF;

uniform vec2 uOrigin;
uniform vec2 uCenter;
uniform float uFit;
uniform float uView;
uniform int uSS;
uniform int uAlpha;

uniform vec3 uBgA;
uniform vec3 uBgB;
uniform vec3 uColLo;
uniform vec3 uColHi;
uniform float uSpec;
uniform float uGrain;
uniform float uVignette;
uniform float uShadow;
uniform float uPaper;

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fibres(vec2 q) {
  return 0.8 * (vnoise(q * vec2(1.1, 0.5)) - 0.5) + 0.2 * (vnoise(q * 0.06 + 31.7) - 0.5);
}

const float RIM = 1.03;
// How far inside the tower a point is, as stored (0.5 is the surface). A
// loose piece reads as empty space.
float codeAt(vec3 p) {
  vec3 uvw = vec3(p.xy / (2.0 * uLayerExt) + 0.5, p.z / uHeight + 0.5);
  float c = texture(uVol, uvw).r;
  if (uLooseOn == 1 && texture(uLoose, uvw).r > 0.5) c = min(c, 0.3);
  return c;
}
bool inBlock(vec3 p) { return abs(p.z) < 0.5 * uHeight && dot(p.xy, p.xy) < RIM * RIM; }
vec3 light() { return normalize(-0.45 * uCamR + 0.6 * uCamU - 0.66 * uCamF); }

vec3 shade(vec3 p, vec3 n, vec3 f) {
  vec3 L = light();
  // Hemmed in: material close by, out along the normal.
  float ao = 0.5 * smoothstep(0.42, 0.62, codeAt(p + n * (2.5 * uTexel)))
           + 0.3 * smoothstep(0.42, 0.62, codeAt(p + n * (6.0 * uTexel)))
           + 0.2 * smoothstep(0.42, 0.62, codeAt(p + n * (12.0 * uTexel)));
  // In shadow: material on the way to the light.
  float sh = 0.0;
  float s = 2.5 * uTexel;
  vec3 from = p + n * (1.5 * uTexel);
  for (int i = 0; i < 18; i++) {
    vec3 q = from + L * s;
    if (!inBlock(q)) break;
    sh = max(sh, smoothstep(0.46, 0.58, codeAt(q)));
    s *= 1.3;
  }
  float diff = max(dot(n, L), 0.0) * (1.0 - 0.8 * sh);
  vec3 col = mix(uColLo, uColHi, 0.82) * (0.34 + 0.26 * (1.0 - ao) + 0.6 * diff);
  col += 0.45 * uSpec * (1.0 - sh) * pow(max(dot(n, normalize(L - f)), 0.0), 40.0);
  return col;
}

// One ray: colour and whether it hit. ground is the tower's shadow on the
// sheet it stands on, where the ray reaches that instead.
vec4 march(vec3 o, vec3 f, out float ground) {
  ground = 0.0;
  float hz = 0.5 * uHeight;
  float t0 = -1e4;
  float t1 = 1e4;
  bool miss = false;
  if (abs(f.z) > 1e-5) {
    float ta = (-hz - o.z) / f.z;
    float tb = (hz - o.z) / f.z;
    t0 = min(ta, tb);
    t1 = max(ta, tb);
  } else if (abs(o.z) > hz) {
    miss = true;
  }
  float a = dot(f.xy, f.xy);
  if (a > 1e-8) {
    float b = dot(o.xy, f.xy);
    float disc = b * b - a * (dot(o.xy, o.xy) - RIM * RIM);
    if (disc <= 0.0) miss = true;
    else {
      float sq = sqrt(disc);
      t0 = max(t0, (-b - sq) / a);
      t1 = min(t1, (-b + sq) / a);
    }
  } else if (dot(o.xy, o.xy) > RIM * RIM) {
    miss = true;
  }

  vec4 res = vec4(0.0);
  if (!miss && t1 > t0) {
    float t = t0;
    float before = t0;
    float c = codeAt(o + f * t);
    bool hit = c > 0.5;
    bool flatEnd = hit;                      // inside at the way in: an end of the tower
    if (!hit) {
      for (int i = 0; i < 220; i++) {
        float away = (0.5 - c) * 16.0 * uTexel;
        float dt = max(min(0.7 * away / max(sqrt(a), 1e-4), 0.8 * uSliceZ / max(abs(f.z), 1e-4)), 0.35 * uTexel);
        before = t;
        t += dt;
        if (t >= t1) break;
        c = codeAt(o + f * t);
        if (c > 0.5) { hit = true; break; }
      }
      if (hit) {
        for (int i = 0; i < 6; i++) {
          float mid = 0.5 * (before + t);
          if (codeAt(o + f * mid) > 0.5) t = mid; else before = mid;
        }
      }
    }
    if (hit) {
      vec3 p = o + f * t;
      vec3 n;
      if (flatEnd) {
        n = vec3(0.0, 0.0, p.z > 0.0 ? 1.0 : -1.0);
      } else {
        // A slope taken over a few texels and slices: smoother than the
        // steps of the stored values.
        float ex = 1.5 * uTexel;
        float ez = 1.5 * uSliceZ;
        vec3 g = vec3(codeAt(p + vec3(ex, 0.0, 0.0)) - codeAt(p - vec3(ex, 0.0, 0.0)),
                      codeAt(p + vec3(0.0, ex, 0.0)) - codeAt(p - vec3(0.0, ex, 0.0)),
                      (codeAt(p + vec3(0.0, 0.0, ez)) - codeAt(p - vec3(0.0, 0.0, ez))) * ex / ez);
        n = -normalize(g + 1e-7);
      }
      res = vec4(shade(p, n, f), 1.0);
    }
  }
  if (res.a < 0.5 && f.z < -1e-4) {
    vec3 G = o + f * ((-hz - o.z) / f.z);
    vec3 L = light();
    if (L.z > 0.08) {
      float span = uHeight / L.z;
      for (int i = 0; i < 20; i++) {
        vec3 q = G + L * (span * (float(i) + 0.5) / 20.0);
        if (dot(q.xy, q.xy) < RIM * RIM) ground = max(ground, smoothstep(0.3, 0.62, codeAt(q)));
      }
    }
  }
  return res;
}

void main() {
  vec2 px = gl_FragCoord.xy + uOrigin;
  float px1 = uView / (0.5 * uFit);
  vec2 sC = (px - uCenter) * px1;
  vec4 fl = vec4(0.0);
  float ground = 0.0;
  for (int iy = 0; iy < uSS; iy++) {
    for (int ix = 0; ix < uSS; ix++) {
      vec2 s = sC + ((vec2(float(ix), float(iy)) + 0.5) / float(uSS) - 0.5) * px1;
      float g;
      vec4 r = march(uCamR * s.x + uCamU * s.y - uCamF * 20.0, uCamF, g);
      fl += vec4(r.rgb * r.a, r.a);
      ground += g;
    }
  }
  fl /= float(uSS * uSS);
  ground *= max(uShadow, 0.4) * 0.55 / float(uSS * uSS);
  float nz = hash12(px) - 0.5;

  if (uAlpha == 1) {
    float al = fl.a + ground * (1.0 - fl.a);
    outColor = al > 0.0 ? vec4(fl.rgb / al, al) : vec4(0.0);
  } else {
    float rr = length(sC) / uView;
    vec3 bg = mix(uBgA, uBgB, smoothstep(0.0, 1.35, rr));
    bg *= 1.0 - uVignette * smoothstep(0.7, 2.0, rr);
    if (uPaper > 0.5) bg *= 1.0 + 0.045 * fibres(px / (uFit / 1000.0) + 211.0);
    bg *= 1.0 - ground;
    vec3 col = fl.rgb + bg * (1.0 - fl.a);
    col += nz * (uGrain + 1.0 / 255.0);
    outColor = vec4(col, 1.0);
  }
}
`;

  root.Shaders = {
    VERT,
    main: HEAD + FIELD + MAIN,
    fast: HEAD + '#define FAST\n' + FIELD + MAIN,
    mask: HEAD + FIELD + MASK,
    blur: HEAD + BLUR,
    read: HEAD + FIELD + READ,
    layer: HEAD + FIELD + LAYER,
    stack: HEAD + 'precision highp sampler2DArray;\n' + STACK,
    tower: HEAD + 'precision highp sampler3D;\n' + TOWER,
  };
})(typeof self !== 'undefined' ? self : this);
