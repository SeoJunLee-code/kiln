# 3D Waypoints, rebuilt in Kiln Lite

A small rebuild of Godot's "3D Waypoints" demo (`3d/waypoints` in godot-demo-projects), with the other
things words and pictures do in a 3D scene around it. Nothing was copied from it: the scene and the two
pictures here are new. No script.

## The game

Walk (arrow keys; drag or the right stick turns the view) to the four gates in any order. Each gate has a
marker that is always drawn over the world at one size. The blue, green and red ones stay at the edge of
the view, on the side to turn to, while their gate is out of sight; the yellow one is only there while it
is in view. A gate reached loses its marker.

## How it maps to the Godot demo

| Godot | Here |
|---|---|
| `waypoint.gd` on a `Control`: `unproject_position`, held in the view while `sticky` | `pin edge` and a `label` |
| a waypoint with `sticky = false` | `pin pos` and a `label` |
| a free camera with a locked mouse | a walker with an `eye` that can be dragged round |

Left out: the arrow a marker turns into at the edge (here its words stay, whole), and its fading as the
camera comes near.

## What else stands in it

| In the scene | How |
|---|---|
| names over heads (`Walker`, `Mira`) | `label` on the thing itself: it faces the camera and is hidden by the house |
| the shop's board and the welcome board, in Korean and English | `label ... flat=1`: on the board, in as many lines as fit |
| the poster | `sprite image=poster.svg flat=1` on a thin box |
| the trees | `sprite image=tree.svg`: a picture that faces the camera |

## Check it

```
node src/cli.ts check proof/demos/waypoints --edition lite
node src/cli.ts test proof/demos/waypoints
node bench/screenagree.ts --ticks 0,120,460,1000 proof/demos/waypoints/walk.kiln
```

`art.ts` writes the two pictures. Everything here is under the Kiln repository's licence.
