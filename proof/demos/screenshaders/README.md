# Screen Space Shaders, rebuilt in Kiln

A rebuild of Godot's `2d/screen_space_shaders` demo: a scene, and a choice of what is done to the whole view. Nothing was
copied from it: the scene is drawn by `art hills`, and the ten shaders are new.

    node src/cli.ts play proof/demos/screenshaders

Left and right, or the two buttons, go from one effect to the next: vignette, blur, pixelize, whirl, sepia, negative,
contrast, mirage, film, crt.

One entity with no box has the shader, so it is for the whole view; `pick.ts` gives it another file. The name and the
buttons are pinned, so they stay on top and readable under every effect.

## How it differs from the Godot demo

- The effect is picked with two buttons or the arrows, not from a list, and there is one picture behind, not several.
- `crt` (a bent screen with lines and split colours) is not in the demo.
