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

## Stacks and towers

*Form* (its own group in the controls) is a flat flake, a stack or a tower. A **stack** piles up flakes, each cut one step further along a path through the field, into a 3D object; the flake itself is the top layer. A **tower** is the same thing made continuous: one smooth solid, as tall as the stack and running over the same stretch of the path.

- **Layers**, **Thickness** and **Flake size** set the pile: how many sheets, how thick each is and how wide the flake is cut, in millimetres.
- **Shift along** picks what changes from layer to layer: the slice's place along `w`, `x`, `y` or `z`, or one of its six turns. **Step per layer** is how far apart neighbouring layers are.
- **Path** is the shape of the way through the field: a straight line, there and back, a closed loop, a figure-8 or a spiral. The ones that bend use a **second axis**.
- Drag the picture to look around a stack or a tower. **Pull apart** puts air between a stack's layers to see each one.

**Export STL** writes a solid to print, in millimetres. What it holds follows the form:

- a flat flake: the flake, as thick as one layer;
- a stack: a ZIP with one STL per layer, each lying flat, with the same alignment holes as the cut files, and `stack-assembled.stl` with every layer at its height;
- a tower: the continuous solid. With "Largest piece only" on, it is the one largest piece that holds together in 3D, in the file and in the picture (there the loose pieces go a moment after the picture settles).

*Draft*, *Normal*, *Fine* and *Ultra* set how closely an outline is followed and, for a tower, the size of the cubes its surface is built from (0.86, 0.57, 0.41 and 0.29 mm on a 160 mm flake). A tower's file about doubles with each step: an Ultra tower runs to hundreds of megabytes.

**Cut files** (stack only) writes the stack as SVGs to cut and glue:

- `layer-01.svg` (the bottom) to `layer-NN.svg` (the top), each at full size in millimetres. Red lines are cuts. Blue lines are light engraving: the outline of the next layer up, which shows where to glue it, and the layer's number, placed where that next layer will hide it.
- Two alignment holes through every layer, where all the layers are solid, for pins or skewers while the glue sets. When no such place exists the notes say so, and the blue outlines do the aligning.
- `all-layers.svg` with every layer on one sheet, `stack.png`, and `README.txt` with the measures and the assembly steps.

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

They check the CPU reference of the kernel against the reference values of the kinetic field spec it implements (`kinetic-field.md`, not part of this repository), the SVG tracer on shapes with a known outline, the piece finder, the codes that carry a flake in a link, the stack's paths, alignment holes and ZIP, and the solids made for printing (closed surfaces of the right volume).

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
| `js/stack.js` | a stack's path through the field, its alignment holes and layer numbers |
| `js/zip.js` | a small ZIP writer for the stack's files |
| `js/mesh.js` | solids for printing: outlines cut into triangles, layers pushed up, a tower's surface, STL |
| `js/app.js` | controls, moving through the field, the viewer, sharing, export |
