# Sky Shaders, rebuilt in Kiln

A rebuild of Godot's `3d/sky_shaders` demo: a sky of clouds that a shader draws, with the time of day and the cloud cover
to turn. Nothing was copied from it.

    node src/cli.ts play proof/demos/skyshaders

Left and right turn the hour, up and down the clouds, Space greys the whole view, a drag looks round.

| File | What it is |
|---|---|
| `clouds.gdshader` | `shader_type sky`: sun, dusk, stars, and clouds lit from where the sun is |
| `water.gdshader` | `shader_type spatial`: waves in `vertex()`, small ripples in `NORMAL`, the sky's colour at a low angle |
| `leaves.gdshader` | a box's corners drawn in to a lumpy ball that sways: each crown is a plain box in the scene |
| `grey.gdshader` | `shader_type canvas_item` on an entity with no box: the whole view, after the 3D picture |
| `hours.ts` | the hour and the cover, and what they set: the shader's `set=`, the daylight, the far colour |

WebGPU and WebGL2 draw it alike.

## How it differs from the Godot demo

- The clouds lie on one plane and are lit by a second look towards the sun. The demo marches through a cloud layer of some
  height, which looks deeper and costs far more a pixel.
- The daylight on the ground does not follow the sun's place, only its strength: the engine's sun stands still.
