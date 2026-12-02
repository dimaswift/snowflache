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

**Sharing and saving**

- **Share** copies a link to the flake. The link carries the flake itself, as a short base64 code of whatever differs from the defaults; nothing is stored on a server.
- A share link opens the flake on its own, with no controls. **Edit** (or `E`) opens it in the editor.
- **Save** keeps the flake in the **Library**, in this browser's local storage, with a small picture. From there a flake can be reopened, linked or deleted.
- The editor also remembers the flake being worked on, so a reload returns to it.

**Looks**

The default is *Laser-cut paper*: a stack of paper sheets, one per inner line, each in the shadow of the one above and scorched along its cut. The others are Paper cut, Midnight paper, Glacier, Opal, Gold leaf, Ink and Blueprint.

The interface is laser-cut too: the controls sit on a plywood board with finger joints and charred edges that floats over the picture, the sliders are slots with hexagonal tokens, and the library is laid out on the cutter's honeycomb bed.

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

They check the CPU reference of the kernel against the reference values of the kinetic field spec it implements (`kinetic-field.md`, not part of this repository), the SVG tracer on shapes with a known outline, the piece finder, and the codes that carry a flake in a link.

## Files

| File | What it holds |
|---|---|
| `js/kinetic.js` | the kernel on the CPU, in double precision: the reference, and the automatic level |
| `js/flake.js` | a flake's parameters, the looks, the defaults, and the codes for links and the library |
| `js/shaders.js` | the same kernel, the mirror fold and the shading, in GLSL |
| `js/renderer.js` | the WebGL2 pipeline: glow and shadow, tiled PNG rendering, grid read-back |
| `js/contour.js` | marching squares and Bezier fitting for the SVG |
| `js/pieces.js` | connected pieces, for "largest piece only" |
| `js/library.js` | the saved flakes, in the browser's local storage |
| `js/board.js` | the control board's cut outline: finger joints, holes, the snowflake cut-out |
| `js/app.js` | controls, moving through the field, the viewer, sharing, export |
