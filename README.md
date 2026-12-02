# 4D Snowflake

A snowflake generator. Each flake is a 2D slice of a 4D kinetic field, folded by mirrors; move or turn the slice and the flake morphs.

**Live: https://dimaswift.github.io/snowflache/**

## How it works

- **The field.** Every point of space runs its own small n-body simulation: five bodies in 4D, started where a radial wave puts them, integrated for one step. The summed kinetic energy is the field's value there.
- **The slice.** The picture is a 2D plane through that 4D field, set by a position (`x y z w`), six rotation angles and a scale.
- **The mirrors.** The plane is folded by mirror lines through its centre before the field is read. Six mirrors give a snowflake; any number from 0 to 16 works.
- **The flake** is where the field is above a level. By default the level follows the field so that the same share of the flake stays solid as you move.

The field is evaluated on the GPU (WebGL2), one simulation per pixel.

## Using it

| Do | To |
|---|---|
| Drag | glide through the field |
| Shift-drag | tilt the slice in 3D |
| Alt-drag | tilt it into the 4th axis |
| Scroll | travel along `w` |
| ⌘/Ctrl-scroll | change the scale |
| Space | drift |
| N / Z | new flake / back |

Every setting that differs from the defaults is kept in the URL, so a link reopens the exact flake.

**Export**

- **PNG** from 1080 to 8192 px, with an optional transparent background.
- **SVG**: the outline as one filled path, plus the inner contour lines as strokes. *Grid* sets the smallest detail that survives; *Fit* sets how closely the curves follow the traced outline.
- **Largest piece only** (in *Shape*) drops every island, in the view and in both exports.

## Running it locally

No build step and no dependencies.

```bash
node serve.mjs
```

Then open http://localhost:4173.

## Tests

```bash
node --test
```

They check the CPU reference of the kernel against the reference values of the kinetic field spec it implements (`kinetic-field.md`, not part of this repository), the SVG tracer on shapes with a known outline, and the piece finder.

## Files

| File | What it holds |
|---|---|
| `js/kinetic.js` | the kernel on the CPU, in double precision: the reference, and the automatic level |
| `js/shaders.js` | the same kernel, the mirror fold and the shading, in GLSL |
| `js/renderer.js` | the WebGL2 pipeline: glow and shadow, tiled PNG rendering, grid read-back |
| `js/contour.js` | marching squares and Bezier fitting for the SVG |
| `js/pieces.js` | connected pieces, for "largest piece only" |
| `js/app.js` | state, controls, moving through the field, export |
