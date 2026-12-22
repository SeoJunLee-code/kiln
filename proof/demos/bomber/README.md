# Multiplayer Bomber, rebuilt in Kiln

A rebuild of Godot's "Multiplayer Bomber" demo (`networking/multiplayer_bomber` in
godot-demo-projects) as a network game for two. Nothing was copied from it: the scene, the script
and the level are new, and there is no picture or sound file (`art cave` draws it).

## The game

Each player writes a name; the host (player 1) presses Start. Arrows walk, `a` (Z, Space) lays a
bomb in the cell. After a second and a half it burns two cells each way: a rock in its way goes and
is a point for whose bomb it was, a player in it cannot walk for a second. When no rock is left the
one with more points wins.

    node src/cli.ts play proof/demos/bomber      then open the address with ?net in two pages

| File | What it is |
|---|---|
| `bomber.kiln` | the level, the players, the lobby (`for 1`, `for 2`: whose name, whose Start) |
| `rules.ts` | walking, bombs, fire, points, the end |
| `bomber.input` | both players' input: `1:name1=Ada tap`, `2:name2=보라 tap`, `2:left down` |

## How it differs from the Godot demo

- Players meet in a room of the relay (`&room=NAME`), not at an IP address, and there are two of them, not up to
  twelve: a Kiln network game's number of players is in its scene.
- The names travel as input, like the keys, so a replay has them; there is no call from one machine to another.
- Not there: the level's exact shape, "Find your public IP", a game that goes back to the lobby when a player leaves (Kiln says
  the player left, and the game is over).
