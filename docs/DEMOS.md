# The three Lite demos

The Lite gate asks for three of Godot's official 2D demos rebuilt in Kiln
([`PARITY.md`](PARITY.md), "Gates"). They were named on 2026-11-28. This file is
the reading of them, done on 2026-12-05: where each one is, what its code and
assets are licensed under, and which scoreboard rows each one uses.

All three are in [godotengine/godot-demo-projects](https://github.com/godotengine/godot-demo-projects),
read at commit `281a99f02178db944bcddef39aa694e3bfbe354a` (2026-11-25). The
repository's `LICENSE.md` is the MIT licence ("Copyright (c) 2014-present Godot
Engine contributors"), and its `README.md` says the demos are distributed under it.
Where a demo says nothing about an asset, that MIT licence is the only licence the
repository gives for it.

The rebuilds use new assets, so nothing below is copied into Kiln. They are in
[`proof/demos`](../proof/demos) (2026-12-05), each with a README of what it leaves out.

Rows are named as [`PARITY.md`](PARITY.md) names them, with their status there
on 2026-12-05. "Gated in part" means the row is gated and names what it lacks in
brackets.

## Every rebuild

Every rebuild leans on the core rows of edition `all`, because the gate asks that
`solve` wins each demo and that its hashes are checked on three OSes:
"Deterministic across OSes", "Headless run with the same result as the browser",
"`solve`: the engine finds the input that wins a level", "Scene as plain text,
round-trips exactly", "Web export", "A game ships only the parts it uses" and
"Exported size within a byte budget, per edition". All of these are gated in full.
The tables below list only what the demos themselves use.

None of the three demos has a level that is won. The Platformer has no goal, Dodge
the Creeps is played until you are hit, and the role playing game goes back to the
map after each fight. Each rebuild has to write down a goal that `solve` can reach.
A suggestion is given for each.

## 2D Platformer

Path: `2d/platformer`. Godot 4.7 project, Compatibility renderer, view 800 x 480.
The main scene is `game_singleplayer.tscn`.

**The game.** A side view of one closed level (`level/level.tscn`). A robot runs
(arrows or A/D), jumps (Up or W) and shoots (Space, Z, Ctrl, numpad 0 or the left
mouse button). A gamepad and four on-screen touch buttons work too. In the air it
can jump once more, which also multiplies its sideways speed by 2.5; letting go
of jump early cuts the rise. There are 21 coins, three enemies that crawl along the
floor, two moving one-way platforms and one fixed slanted platform. A bullet
destroys an enemy. The robot cannot be hurt. Escape pauses the game and opens a
menu with the coin count, Resume, Split screen and Quit. Split screen restarts the
level with two players side by side. Nothing ends the game.

**Goal for `solve` (suggested).** Collect all 21 coins (`expect count coin == 21`),
or reach a place at the far end.

**Licences.**

| What | Files | Licence |
|---|---|---|
| Code, scenes | `*.gd`, `*.tscn`, `*.tres` | MIT, the repository's `LICENSE.md`. The folder has no licence file of its own. |
| Art | `player/robot.webp`, `enemy/enemy.webp`, `level/tiles.webp`, `level/props/*.webp`, `level/background/*.webp`, `gui/*.webp` | No separate licence or source is given. The repository's MIT licence is what covers it. |
| Music | `music.ogg` | The README's "Music" section credits "*Pompy* by Hubert Lamontagne (madbr)" with a SoundCloud link. It names no licence. |
| Sound effects | `player/jump.wav`, `shoot.wav`, `coin_pickup.wav`, `enemy/hit.wav`, `explode.wav` | No separate licence or source is given. The repository's MIT licence is what covers it. |
| Font | `gui/kenney_mini_square.ttf` | No licence file. The font's own name table says "Copyright Kenney 2011" and gives no licence. |

**Scoreboard rows it uses.**

| Row | Status | What in the demo uses it |
|---|---|---|
| Sprites, tile maps, camera | gated | Sprites throughout; one `TileMapLayer` in `level/level.tscn` over `level/tileset.tres`; a `Camera2D` on the player (`player/player.tscn`) that follows it and is held inside the level by `limit_*` (set again in `level/level.gd`) |
| Box collision, swept movement | gated | the player's `RectangleShape2D` (`player/player.tscn`), the square collision polygons of most tiles (`level/tileset.tres`), the platform's rectangle (`level/platforms/platform.tscn`); `move_and_slide` in `player/player.gd` and `enemy/enemy.gd` |
| Character walks up stairs; slopes | gated | slope tiles with triangular collision polygons (`level/tileset.tres`); the slanted `CollisionPolygon2D` of `PlatformStatic` (`level/level.tscn`); `floor_constant_speed` (`player/player.tscn`) and `floor_stop_on_slope` (`player/player.gd`) |
| Circle and polygon collision | gated | `CircleShape2D` on the bullet (`player/bullet.tscn`) and the coin (`level/coin.tscn`); `CapsuleShape2D` on the enemy (`enemy/enemy.tscn`); `CollisionPolygon2D` in `level/level.tscn`; polygon tiles in `level/tileset.tres` |
| Rigid bodies, joints | none in 2D (Standard) | the bullet is a `RigidBody2D` with `gravity_scale = 0.1` and continuous collision (`player/bullet.tscn`, fired by `player/gun.gd`). No joints. A Lite rebuild can make it a mover that flies straight and despawns after its one second, so this row does not have to be Lite |
| Sprite animation | gated in part (one row of frames) | `robot.webp` is an 8 x 8 sheet with named clips `idle`, `run`, `jumping`, `falling`, `crouch` and a `_weapon` version of each, picked in `player/player.gd`; `enemy.webp` 8 x 2 (`walk`, `idle`, `destroy`, `enemy/enemy.tscn`); `coin.webp` 8 x 2 (`level/coin.tscn`); an `AnimatedSprite2D` coin in `gui/coins_counter.tscn`. Clips also call `queue_free` at their end |
| Per-tile color and image | gated | all tiles come from one atlas, `level/tiles.webp`, with flipped and transposed alternatives of each tile (`level/tileset.tres`) |
| Particles | gated in part (2D only, a drawing) | `CPUParticles2D` `Explosion` when an enemy dies (`enemy/enemy.tscn`: 32 dots of an image, added light) and a short trail on the bullet (`player/bullet.tscn`) |
| Audio (samples, music, mixing) | gated in part (a sample per event, one looping track, two volumes) | `music.tscn` is an autoload that loops `music.ogg`; jump, shoot, coin, enemy hit and explosion sounds on `AudioStreamPlayer2D` (positional); the second jump plays at `pitch_scale = 1.5` (`player/player.gd`); `default_bus_layout.tres` |
| UI (text, buttons, layout) | gated in part (labels, buttons, anchors, grids, wrap, focus, sliders, fields, scrolling, bars) | the pause menu (`gui/pause_menu.tscn`, `gui/pause_menu.gd`): a `ColorRect`, `CenterContainer` and `VBoxContainer` of buttons, focus on Resume, a fade in and out by tween; the coin counter (`gui/coins_counter.tscn`: a panel, a label and a spinning coin); a theme and font (`gui/theme.tres`) |
| Gamepad | gated | `project.godot`: pad buttons and the left stick for move, jump, shoot and pause |
| Touch | gated | four `TouchScreenButton`s held as actions: left, right, jump, fire (`player/player.tscn`) |

**What it uses that has no row.**

- One-way platforms: `one_way_collision` on the moving platforms (`level/platforms/platform.tscn`) and `one_way` tiles (`level/tileset.tres`).
- Platforms moved along keyframed paths (`AnimationPlayer` on an `AnimatableBody2D` in `level/level.tscn`). One goes along three points over both axes.
- A tuned jump (`player/player.gd`): acceleration towards the walking speed, a double jump with a sideways boost, a jump cut when the key is let go, a terminal falling speed.
- Enemies that turn back at a wall and at the edge of a ledge, found by `RayCast2D` floor detectors (`enemy/enemy.gd`, `enemy/enemy.tscn`).
- Things made while playing: a bullet per shot with a cooldown `Timer` (`player/gun.gd`).
- A parallax background of four layers (`level/background/parallax_background.tscn`).
- A shader that sways grass and plants in the wind (`level/props/wind_sway.tres`) and additive blending (`CanvasItemMaterial` with `blend_mode = 1`).
- Pausing the game (`game.gd` sets `tree.paused`).
- Two local players in split screen, two viewports over one world (`game_splitscreen.tscn`, `game_splitscreen.gd`).
- Fullscreen on F11 or Alt+Enter (`game.gd`).

**What a Kiln rebuild needs that Kiln does not have today.** One-way platforms.
A mover that follows a path over two axes (`pace` takes one axis). The tuned jump:
`ctrl` sets the walking speed at once and jumps only from the ground, so a double
jump, a jump cut and acceleration need a script or new `ctrl` fields. Walkers that
turn at a ledge (`pace` turns at fixed points). Named clips from a sheet with several rows.
Particles drawn with an image. Pitched and positional sound. A pause and split screen
have no Kiln part; the rebuild can leave them out,
and the wind shader too. Shooting needs a script (`w.spawn`): no component makes
entities while a game runs. Every row above is still gated only in part or not Lite.
Since 2026-12-17 a camera is held inside the level (`camera W H limit=1`, the part
`limit`) and a sprite moves by a share of the camera's motion (`sprite parallax=N`, the
part `parallax`), so the rebuild has both (one layer of clouds, not four).

## Dodge the Creeps

Path: `2d/dodge_the_creeps`. Godot 4.7 project, Compatibility renderer, view
480 x 720. The main scene is `main.tscn`. It is the finished game of the "Your first
2D game" tutorial in Godot's documentation.

**The game.** Seen from above. The player moves in eight directions (arrows or
WASD) inside the screen. Start with the Start button, Enter or Space. After
"Get Ready" and two seconds, a creep comes in every half second from a random point
on the edge of the screen, heading inwards at a random angle within 45 degrees of
straight in and a random speed of 150 to 250 pixels a second. Each creep has one of
three looks at random. The score goes up by one each second. The first creep that
touches the player ends the game: the player disappears, the music stops, a sound
plays, "Game Over" shows, then the title and the Start button come back. Creeps are
freed when they leave the screen.

**Goal for `solve` (suggested).** Survive a fixed time without touching a creep:
an event from a `timer`, with `expect never player #creep`. The creeps' random
places come from the seeded `w.rand`, so a run is the same every time.

**Licences.** The demo's README has a "License" section, and the folder has its own
`LICENSE`.

| What | Files | Licence |
|---|---|---|
| Code, scenes | `*.gd`, `*.tscn` | MIT, the folder's own `LICENSE` ("Copyright (c) 2017 KidsCanCode"); the repository's MIT licence as well |
| Art | `art/*.png` (player and creeps) | CC0 1.0: "Abstract Platformer", 2016, kenney.nl (README) |
| Music | `art/House In a Forest Loop.ogg` | CC-BY 3.0: Copyright 2012 HorrorPen, from OpenGameArt (README). Attribution is required. |
| Sound effect | `art/gameover.wav` | Not named in the README's License section. The folder's `LICENSE` and the repository's MIT licence are what is given. |
| Font | `fonts/Xolonium-Regular.ttf` | SIL Open Font License 1.1, Copyright 2011-2016 Severin Meyer, Reserved Font Name "Xolonium" (`fonts/LICENSE.txt`, `fonts/FONTLOG.txt`, README) |

**Scoreboard rows it uses.**

| Row | Status | What in the demo uses it |
|---|---|---|
| Sprites, tile maps, camera | gated | sprites only (`player.tscn`, `mob.tscn`) over a `ColorRect` background (`main.tscn`). No tile map and no camera: the view is fixed |
| Rotation | gated | the player turns 180 degrees when it moves down (`player.gd`); each creep is turned to the way it flies (`main.gd` sets `mob.rotation`), and its capsule turns with it |
| Circle and polygon collision | gated | `CapsuleShape2D` on the player (`player.tscn`, an `Area2D`) and on each creep (`mob.tscn`, laid on its side and turned with the creep). Since 2026-12-16 Kiln's core has it: `round` on a box that is not square is a capsule, and a `rot` about z turns it for triggers and movers |
| Rigid bodies, joints | none in 2D (Standard) | a creep is a `RigidBody2D` (`mob.tscn`), but with `gravity_scale = 0` and `collision_mask = 0` it never hits anything: it only flies at the speed `main.gd` gives it. A Lite mover with `vel` does the same, so the rebuild does not need this row |
| Sprite animation | gated in part (one row of frames) | `AnimatedSprite2D` with named clips of two frames each, from separate PNGs: `right` and `up` for the player (`player.tscn`, picked and mirrored in `player.gd`); `fly`, `swim` and `walk` for a creep, one picked at random (`mob.gd`) |
| Particles | gated in part (2D only, a drawing) | `GPUParticles2D` `Trail` on the player (`player.tscn`): ten copies of the player's own image that fade (a colour ramp) and shrink (a scale curve) |
| Audio (samples, music, mixing) | gated in part (a sample per event, one looping track, two volumes) | the music starts with each new game and stops at game over; `gameover.wav` at game over (`main.gd`, `main.tscn`) |
| UI (text, buttons, layout) | gated in part (labels, buttons, anchors, grids, wrap, focus, sliders, fields, scrolling, bars) | `hud.tscn`, `hud.gd`: the score label, a message label of two lines that is shown and hidden by a `Timer`, and the Start button with the `start_game` action (Enter, Space) as its shortcut |

**What it uses that has no row.**

- Creeps made while playing, every half second, at a random point of a path round the screen, with a random angle and speed (`main.gd`; `Path2D`, `PathFollow2D` and `MobTimer` in `main.tscn`).
- A creep freed when it leaves the screen (`VisibleOnScreenNotifier2D` in `mob.tscn`, `mob.gd`).
- The player held inside the screen (`position.clamp` in `player.gd`).
- Starting again in the same scene: old creeps freed, score set to 0, the player put back (`new_game` in `main.gd`).

**What a Kiln rebuild needs that Kiln does not have today.** Making creeps while
the game runs needs a script (`w.spawn`, `w.rand`): no component spawns on a timer
at a random place. Particles drawn with an image, and with colour and size that
change over a dot's life.
Named clips, and a clip picked at random. Music that stops on an event without
loading another scene. The rest has parts today: eight-way movement at one speed
(`ctrl`), walls round the screen, a score each second (`timer` with `loop=1` and
`tally`), a Start button with a key, and `when ... reset:all` to start again.

## 2D Role Playing Game

Path: `2d/role_playing_game`. Godot 4.7 project, Compatibility renderer, view
1280 x 720. The main scene is `game.tscn`.

**The game.** A map seen from above, on a grid. The player moves one cell at a
time (arrows or WASD); a cell with a rock, a wall or another pawn stops it with a
bump. Walking into the object opens a dialogue ("Just a key..."). Walking into the
opponent opens a dialogue of three lines, advanced with Enter, Space or the button,
and then a fight. The screen fades to black and the fight screen comes in. The
fight is in turns: the player picks Attack, Defend or Flee; the opponent attacks a
quarter of a second after its turn begins. Damage is the attacker's damage less the
target's armor; Defend adds armor until the next turn. The player has 10 life,
damage 2 and armor 1; the opponent 7 life, damage 3 and armor 0. When one side's
life reaches 0, or the player flees, the map comes back as it was and a line says
who won. Nothing ends the game: the `lost` flag in `walker.gd` is never set, so
the opponent can be fought again.

**Goal for `solve` (suggested).** Win the fight: the event of the opponent's life
reaching 0. Four Attacks win it.

**Licences.**

| What | Files | Licence |
|---|---|---|
| Code, scenes, dialogue data | `*.gd`, `*.tscn`, `*.tres`, `dialogue/dialogue_data/*.json` | MIT, the repository's `LICENSE.md`. The folder has no licence file of its own. |
| Art | `grid_movement/**/*.png`, `combat/**/*.png`, `decoration/*.png`, `theme/images/*.png`, `icon.svg` | No separate licence or source is given. The repository's MIT licence is what covers it. |
| Sound, music | none | The demo has no sound. |
| Font | `theme/fonts/montserrat_extra_bold.otf` | No licence file in the folder. The font's own name table says "Copyright (c) 2011-2015, Julieta Ulanovsky" and that it is licensed under the SIL Open Font License 1.1. |

**Scoreboard rows it uses.**

| Row | Status | What in the demo uses it |
|---|---|---|
| Sprites, tile maps, camera | gated | four `TileMapLayer`s in `grid_movement/exploration.tscn` (`Ground`, `Pathways`, `Grid Walkable Floor`, `Grid`); hundreds of decoration sprites; a fixed `Camera2D` (`game.tscn`) |
| Box collision, swept movement | gated | blocking, but by cell and not by shape: `request_move` in `grid_movement/grid/grid.gd` refuses a cell that holds an obstacle tile or a pawn. No collision shapes |
| Per-tile color and image | gated | atlas tile sets with many tiles each: path edges, corners and noisy variants (`grid_movement/grid/tiles/pathways.tres`), ground (`ground_tileset.tres`), obstacles (`grid_tileset.tres`), and layers drawn over each other |
| Sprite animation | gated in part (one row of frames) | `AnimatedSprite2D` with clips `idle` and `bump` (`grid_movement/pawns/character.tscn`, `anim_player.tres`, `anim_opponent.tres`, played in `walker.gd`); `AnimationPlayer` clips driven by an `AnimationTree` state machine: `walk`, `bump`, `idle` on the map and `take_damage` in the fight (`combat/combatants/sprites/sprite.tscn`, `combat/combatants/combatant.gd`) |
| UI (text, buttons, layout) | gated in part (labels, buttons, anchors, grids, wrap, focus, sliders, fields, scrolling, bars) | the dialogue box (`dialogue/interface/interface.tscn`, `interface.gd`): panels, two `RichTextLabel`s with centred text, a Next button with focus; the fight screen (`combat/combat.tscn`, `combat/interface/ui.gd`): Attack, Defend and Flee in a `GridContainer` with keyboard focus, and per fighter a name and a `ProgressBar` of life in an `HBoxContainer` (`combat/interface/info.tscn`); a theme of textured panels and the font at five sizes (`theme/theme.tres`) |
| State carried between levels | gated | `game.gd` swaps the map and the fight screen: the map is taken out of the tree and put back as it was, so the player stands where it stood; the fight's winner picks the line shown afterwards. Kiln: `stay` on the map scene goes back to it as it was left, `keep` and `global` carry what the fight decided |

**What it uses that has no row.**

- Movement one cell per press, slid over by a tween, with a bump when the cell is taken (`grid_movement/grid/grid.gd`, `grid_movement/pawns/walker.gd`, `player.gd`).
- Dialogues read from JSON files and shown line by line (`dialogue/dialogue_player/dialogue_player.gd`, `dialogue/dialogue_data/*.json`).
- A fight in turns: life, damage, armor, Defend, Flee, a turn queue and an opponent that acts after a `Timer` (`combat/combat.gd`, `combat/turn_queue.gd`, `combat/combatants/*.gd`).
- A fade to black between the map and the fight (`AnimationPlayer` in `game.tscn`).
- A shader that sways the grass and flowers (`decoration/wind_sway.tres`).
- A font of its own (`theme/fonts/`).

**What a Kiln rebuild needs that Kiln does not have today.** Movement by whole cells:
`ctrl` moves smoothly, so stepping one cell at a time needs a script or a new
`ctrl` mode. Going back from the fight to the map as it was: `keep` carries values
only into the scene a `load:` opens, so either the fight lives in the same scene as
the map or the player's place is kept by hand through both scenes. Dialogues of
several lines (a chain of `when` and labels, or a script). The fight's arithmetic,
where damage depends on armor that Defend changes, needs a script; `tally` can only
add a fixed amount. A fade is a tween on a sprite's opacity (`sprite alpha=`, the
part `alpha`, since 2026-12-17); a bar of life (`meter`), text that
wraps in a box (`wrap`), focus that moves between buttons (`focus` in a `grid`) and a
font of its own (`font`) are, since 2026-12-16.

## What the reading settled

The scoreboard had two rows of edition `Lite?`, rows the demos might need. Both
are used, so both are Lite:

- "Circle and polygon collision": used by the Platformer (circles, a capsule,
  polygons and slope tiles) and by Dodge the Creeps (capsules).
- "Particles": used by the Platformer (an explosion, a bullet trail) and by Dodge
  the Creeps (the player's trail).

"Rigid bodies, joints" stays Standard. Two demos use a `RigidBody2D`, but as a
bullet that flies almost straight and as a creep that touches nothing; a Lite mover
does both, as the tables say.

Rows the demos use and that are gated only in part, so the Lite gate is not closed
by them yet: "UI (text, buttons, layout)" and "State carried between levels".
"Character walks up stairs; slopes", "Rotation" and "Circle and polygon collision" are gated
in full since 2026-12-16: a capsule (`round` on a box that is not square), polygons and
capsules turned by `rot`, and Godot's floor (one pace up and down a slope, standing still on one).
The Platformer's slope tiles are `poly` solids in a rebuild: a tile has no outline of its own.
"Sprite animation" is gated in full since 2026-12-16: sheets of rows, named clips picked by
the state or by an action, held frames, actions on a frame and at a clip's end. "Particles"
is gated in full since 2026-12-16: colour and size over a dot's life, images, added light,
bouncing off solids, and drawn in 3D. "Audio (samples, music, mixing)" is gated in full since
2026-12-16: per-sample volume, pitch and bus, sound from where an entity is, music changed or
stopped on an event with fades. "Gamepad" is gated in full since 2026-12-16: the stick and
triggers as analog input with a dead zone, actions remapped to buttons and axes while the game
runs, rumble on events, a pad per player, and pad buttons for the page's pause and restart.

## The rebuilds against Kiln's parts (2026-12-17)

What each README left out on 2026-12-05, read again against the parts Kiln has on 2026-12-17
(`guide view`, `guide audio`, `guide menus`, `guide shapes`). Where the part is there, the
rebuild now uses it. The byte figures are estimates of an optional part (a game that does not
use it carries none of it), read from the code the part would touch; nothing was built.

| Demo | Left out on 2026-12-05 | Now |
|---|---|---|
| Platformer | named clips from a sheet | used: the robot (`idle`, `run`, `jump`, `fall`, picked by the state), the crawler (`walk`), the coin (`spin`) |
| Platformer | pitched and positional sound, music | used: the second jump at pitch 1.5, the shot, the coin and the blast heard from where they happen, music that goes on across levels (`fade`) |
| Platformer | particles drawn with an image | used: sparks (`image=spark.svg`, `to`, `grow`) on a coin and a kill, a fading trail on the bullet |
| Platformer | the crawler's capsule, the coin's and the bullet's circles | used: `round` (a capsule on the crawler's box, which is wider than tall) |
| Platformer | the tile set's pictures | used: `paint=#:grass.svg` and two more blocks |
| Platformer | one-way platforms | **missing**: no part. A one-way solid blocks only what falls onto its top face; it touches the mover's sweep in `src/sim.ts`, the fast path in `src/kernel.ts` (which must step aside when a one-way solid is near) and solid tile characters. About 450 bytes (300 to 700) |
| Platformer | a camera held inside the level | used: `camera 14 8 limit=1` (the part `limit`, built 2026-12-17: 241 bytes), held to what the scene spans at its start |
| Platformer | a parallax background | used: faint clouds in levels 1 and 3, `sprite alpha=30 parallax=40` (the part `parallax`, built 2026-12-17: 129 bytes); one layer, not four, drawn over the tile map |
| Platformer | the pause menu | **missing**: no pause a game can call (the page's own pause is not the game's). Holding the step while buttons still answer: about 300 to 500 bytes |
| Platformer | a platform on a path over two axes; crawlers that turn at a ledge | not a missing part: a script can do both (`rules.ts` already moves the bullets). The rebuild keeps `pace` |
| Dodge the Creeps | capsules | the part is there and was tried, but held back: `play.kiln` is the workload of the solve speed goal, and with capsules `solve` needs 59,172 states instead of 47,410 and 123 s instead of 49 s. Circles, as before (README) |
| Dodge the Creeps | named clips, a clip picked at random | the part is there and was tried, but held back for the same benchmark: clips are stepped in every state of the search (45 to 62 s against 33 s). One two-frame animation and three still pictures, as before |
| Dodge the Creeps | the trail of fading, shrinking copies of the player | used: `particles speed=0 grow=0.3 image=trail.svg` |
| Dodge the Creeps | music that stops on an event | used: `tracks=hit:-` |
| Dodge the Creeps | Start with Enter and Space | used: the Start button has the `focus` (Enter or the action `a`, which is Space) |
| Dodge the Creeps | the message in large type on two lines | used: `font 1` and `wrap 8` |
| Dodge the Creeps | starting again in the same scene | not a missing part: a script and `when ... reset:` could; the rebuild keeps its Game Over scene |
| 2D Role Playing Game | buttons with keyboard focus | used: Attack, Defend and Flee in a `grid cols=3`, made by `rules.ts` for the fight with the focus on Attack |
| 2D Role Playing Game | text that wraps in a box, a Next button | used: `wrap` in a pinned box, a Next button with the focus while lines are shown |
| 2D Role Playing Game | life `ProgressBar`s | used: `meter` with a `tally` |
| 2D Role Playing Game | clips `idle`, `bump`, `take_damage` | used: sheets with `idle`, `bump` and `hit`; `bump` and `hit` play once and end with `anim:` |
| 2D Role Playing Game | a fade to black | used: `dusk` and `dawn`, black boxes pinned over the view whose `sprite.alpha` a tween eases (the part `alpha`, built 2026-12-17: 74 bytes) |
| 2D Role Playing Game | the font and the textured theme | not a missing part: `font` takes a file and `slice` a panel picture; the rebuild makes neither |

The gaps that stop a rebuild from matching its demo were four parts, all small: one-way
platforms, a camera held inside the level, a parallax background, and an opacity to fade. The
last three are built (2026-12-17); one-way platforms are left. A pause a game can call is the other, for the Platformer's pause menu. Split screen and
fullscreen keys are left out of the Platformer, as before.
