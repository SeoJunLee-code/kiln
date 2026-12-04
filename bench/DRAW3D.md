# What a 3D frame costs the page

`node bench/draw3d.ts` (2026-12-03). A floor plan of 200 x 200 cells: 10,000 pillars as tiles,
about 300 crates and a hero with the eye above it, so that nearly all of the plan is out of
sight. A 3D view of its own draws it again and again in the player's page, 960 x 600.

Measured in a cloud container: no GPU (the browser draws in software), four cores, and
**other work running on them at the time** (load average 6 to 15). The clock a page gets has
steps of 0.1 ms. Each number is the middle frame of 15; "before" is the tree at commit 7ef5920
with the same bench (its renderer marked to say how long `render` took), run in turn with
"after", twice. Milliseconds a frame:

| 10,310 boxes | before | after | after, nothing left out (`stats.all`) |
|---|---|---|---|
| WebGPU: the view works out what to draw | 1.0, 0.9 | 0.3, 0.3 | 0.2, 0.2 |
| WebGPU: the renderer, on the page's thread | 1.9, 2.1 | 0.9, 1.0 | 1.5, 1.6 |
| WebGPU: a whole frame until its pixels are back (software) | 517, 608 | 279, 243 | 548, 606 |
| WebGL2: the whole draw call | 21.3, 20.4 | 1.3, 1.0 | 17.2, 26.5 |

After: 109 boxes are drawn in view, 416 more into the shadow map only (out of view, inside
the sun's box) and 9,785 are left out; 42,000 bytes of instances are sent a frame instead of
824,800.

What changed (BORROW 27):

- Each box is tested against the six planes of the view; one that is outside is not in the
  picture. One outside the sun's box as well is in no pass. A box out of view inside the
  sun's box still goes into the shadow map: its shadow can fall into the picture.
- Tile boxes are made once and kept while nothing about a tile map changes, and the WebGPU
  renderer keeps the instance it worked out for each (`fixed`, `m`).
- The WebGPU renderer makes no map or list of its own per frame (the lists hang on the meshes).

What did not change: the instance buffer is still written every frame, with what is left
after the test (the boxes in it change whenever the camera moves, so there is nothing to
leave in place). A model in a pose (`clip`) is never left out: a pose may reach outside the
entity's box. The test is made box by box; tiles are not gathered into blocks (BORROW 36).

The Standard proof game's level3 (75 boxes) shows no difference the clock can tell: 0.3 ms
before and after for the renderer in the quieter of two rounds, and the rounds differ by
more than that (1.3 and 0.8 in the other).

Not measured: a machine with a GPU, a browser window on screen (frames were drawn into a
texture), the GPU's own time (`stats.gpu` gives it under `play` where the browser has
`timestamp-query`; in software it only says how slow software is).

Leaving boxes out changes no pixel: checked on 11 scenes (the plan and ten examples), six
cameras each (as written, close in, turned, a narrow and a wide field of view) and both
renderers, 132 pictures drawn twice, with and without the test, byte for byte the same. The
30 reference pictures of `scripts/images.ts` are byte for byte what they were before the change.
