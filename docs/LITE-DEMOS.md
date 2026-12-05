# The three Lite demos, read

Read on 2026-12-05 from [`godotengine/godot-demo-projects`](https://github.com/godotengine/godot-demo-projects) at commit `281a99f` (2026-11-25), by listing each scene's node and resource types and each script's calls. All three exist under the names chosen on 2026-11-28 ([`EDITIONS.md`](EDITIONS.md)), so none is swapped.

Kiln rebuilds them with new assets and copies nothing, so the asset licences below matter only for what not to take.

| Demo | Where | Code | Assets |
|---|---|---|---|
| 2D Platformer | `2d/platformer` | MIT (the repository's `LICENSE.md`) | not stated in the demo; music *Pompy* by Hubert Lamontagne (madbr), licence not stated. Treat as not to be copied |
| Dodge the Creeps | `2d/dodge_the_creeps` | MIT, © 2017 KidsCanCode (its own `LICENSE`) | images: Kenney "Abstract Platformer", CC0; music: HorrorPen, CC-BY 3.0; font Xolonium, SIL OFL 1.1 |
| 2D Role Playing Game | `2d/role_playing_game` | MIT (the repository's `LICENSE.md`) | not stated in the demo. Treat as not to be copied |

## What each uses, row by row of the scoreboard

Rows are named as in [`PARITY.md`](PARITY.md). "Not a row" is something a demo needs that the scoreboard does not list.

**2D Platformer** (one closed level; the player is invincible). Sprites, tile maps, camera (a camera held inside the level's bounds; parallax layers). Box collision, swept movement. Character walks up stairs; slopes (it walks on and snaps to slopes). Circle and polygon collision (a `CollisionPolygon2D` platform, circle-shaped bullets and coins, a capsule player). Sprite animation. Particles (`CPUParticles2D` on bullets and on enemies that explode). Audio (five samples and a music track). UI (pause menu with buttons, labels). Gamepad. Touch (four on-screen buttons). Not a row, or more than the row gives: **bullets are `RigidBody2D`**, and rigid bodies in 2D are a Standard row at none; enemies turn round by ray casts ahead and below; platforms moving along a path; pausing.

**Dodge the Creeps** (one screen, a score in seconds). Sprites (two-frame animated sprites). Circle and polygon collision (capsules on the player and the mobs). Sprite animation. Particles (`GPUParticles2D`: the player's trail). Audio (a music loop and a sample at the end). UI (a start button, the score, a message). Rotation (a mob faces where it goes). Not a row: **mobs are `RigidBody2D`** without gravity, given one speed and direction at spawn, and nothing pushes them, so a mover does what they do; spawn points chosen at random along a closed path; removing what leaves the screen; timers.

**2D Role Playing Game** (grid movement, dialogue, a turn-based battle). Sprites, tile maps, camera (`TileMapLayer`). Box collision (on a grid). Sprite animation (an animation tree's state machine for the walk). UI (dialogue in a rich-text panel, battle buttons, a progress bar for health). State carried between levels (from the map into the battle and back). Not a row: dialogue read from JSON files; a turn-based battle with actions in menus.

## What this settles

- **Circle and polygon collision** and **Particles** are used: the first by all of the Platformer and Dodge the Creeps, the second by both of them. The two `Lite?` rows become Lite rows.
- **Rigid bodies in 2D** is used by two demos, but in ways the core already covers: Dodge the Creeps' mobs move once and are never pushed (a mover with a speed), and the Platformer's bullets are round things that fall and bounce (a `round` mover with `bounce` and gravity). The rebuilds do it that way and the row stays Standard. If a rebuild finds the difference shows, write it here and raise the row.
- The Role Playing Game needs no row that is not Lite already. Its dialogue and battle are game logic for scripts; whether that is fair to rebuild in Kiln's scripts is for the rebuild to find.
