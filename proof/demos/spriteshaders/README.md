# 2D Sprite Shaders, rebuilt in Kiln

A rebuild of Godot's `2d/sprite_shaders` demo: one picture, drawn many ways by shaders. Nothing was copied from it: the
picture, the scene and the twelve shaders are new.

    node src/cli.ts play proof/demos/spriteshaders

The arrows or a tap pick a robot; Space, or a tap on the one that is picked, plays its shader's `amount` down to 0 and
back up.

| File | What it does |
|---|---|
| `outline` `aura` `fat` `glow` `shadow` | draw outside the picture: `grow=` on the `shader` line gives the room |
| `blur` `silhouette` `pixels` | read the picture again, elsewhere or in other colours |
| `dissolve` `scatter` | take it away by `amount`, which `pick.ts` moves a step a tick |
| `wave` | moves the corners, `vertex()` |

`shadow.gdshader` is on two robots, hard and soft: `set=away:0.12,0.1` and `set=away:0,0.05;soft:3`.

## How it differs from the Godot demo

- Twelve effects, not the same list; the shaders are written for this one.
- The demo stands still. Here the keys play an effect, and a recorded run (`sprites.input`) checks it.
