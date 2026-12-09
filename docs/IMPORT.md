# kiln import: projects from other engines

`node src/cli.ts import SRC --out DIR` turns a project made with another engine into a Kiln game: one
`.kiln` scene per source scene, the images it uses beside it, one script stub per source script, and
`IMPORT.md` in `DIR` saying what came over and what did not. The result always passes `kiln check`:
import runs it on `DIR` and fails if it does not.

## Shape

```
source files --reader--> project (src/import/ir.ts) --writer--> DIR/*.kiln, images, *.ts stubs, IMPORT.md
```

- A **reader** (`src/import/godot.ts`, ...) knows one engine's files. It builds the project: a flat
  list of entities per scene in Kiln's units (1 = one cell, y down, positions are the corner with the
  smallest x and y), their outline (box, circle, polygon), what they are (solid, mover, falling,
  trigger), sprite, tiles, camera, label, tag; the input actions; the scripts as source text; and a
  note for every node and property it read.
- The **writer** (`src/import/write.ts`) is the same for every engine. It names entities so the names
  are legal and unique, writes scenes, copies or crops images, writes script stubs and the report.
- A new engine is one reader more: `detect(dir)` and `read(dir, options)` in `src/import/index.ts`.

## Nothing is dropped quietly

Every node, and every property of it the reader did not use, gets a note: **moved** (same meaning in
Kiln), **close** (moved, but not the same: the note says how), **not moved** (no Kiln match; the note says
why). The report is text, or JSON with `--json`.

Scripts are never translated. Each becomes `NAME.ts`, a script that does nothing yet, with the original
source in a comment, the nodes it was attached to, the values set on those nodes and the signals connected
to it. The scene loads it with `use`, so the agent that ports it edits one file. `guide import` says how
engine ideas map to Kiln (input actions, signals, `_physics_process`).

## Units

Kiln counts cells, other engines count pixels or meters. `--px N` sets how many source units make one
cell; by default the size of the first tile map's tile, else 16 for 2D pixels.

## Godot 4 (reader: `godot`)

Reads `project.godot` (main scene, gravity, physics ticks, window size, input map) and every `.tscn`
(text scenes, format 3 and 4) and the `.tres` they load. Godot 3 projects (`config_version=4`) are
refused: open them in Godot 4 once to convert them.

| Godot | Kiln | |
|---|---|---|
| Node2D, Node, Marker2D, CanvasLayer, instanced scene | its transform goes to its children | moved |
| Node2D with a script | entity with `pos` | moved |
| StaticBody2D, AnimatableBody2D | `solid` | moved |
| CharacterBody2D | `vel` (movement is in its script) | moved |
| RigidBody2D | `body`: falls, does not tumble | close |
| Area2D | `trigger` on the scene's CharacterBody2D (or `#character`), event = the connected method | close |
| CollisionShape2D: rectangle, circle, convex polygon, CollisionPolygon2D | `box`, `round`, `poly` (turned rectangles as `poly`) | moved |
| capsule | its box | close |
| segment, world boundary, more than one shape on a body | | not moved |
| Sprite2D | `sprite image=` (`anim` for `hframes`) | moved; drawn at the collision box when the body has one: close |
| TileMap (4.0-4.2 layers), TileMapLayer (4.3+) | `tiles`: a character per tile, `solid` for tiles with collision, `paint` with each tile cut out of its atlas | moved; a partial collision polygon fills the cell: close |
| Camera2D | `camera w h` on its parent | moved; smoothing, limits: not moved |
| Label | `label` | close |
| groups | `tag` (the first one) | moved; more than one: close |
| input map | a table in IMPORT.md: action, keys, the Kiln action it is closest to | close |
| AnimatedSprite2D, AnimationPlayer, audio, particles, Control UI, shaders, 3D | | not moved (3D: next) |
| GDScript, C# | stub with the source | not moved: ported by the agent |

## Next readers

1. Godot 3D: Node3D, MeshInstance3D with a glTF scene, 3D shapes, Camera3D, lights.
2. Tiled (`.tmx`, `.tmj`) and LDtk maps to `tiles`.
3. Researched, not written yet (filled in when step 4 is done): Unity, GameMaker, Defold, Construct,
   Unreal (glTF/FBX export only: `.uasset` is a closed binary format and is not read).
