# 2D Role Playing Game, rebuilt in Kiln Lite

A rebuild of Godot's `2d/role_playing_game` demo (see "2D Role Playing Game" in
`docs/DEMOS.md`). You walk a grid map seen from above, one cell per press. Walk into the
key and it says two lines. Walk into the opponent and it says three lines (Z or Enter
moves them on), and then the fight starts. The fight goes in turns. Z attacks, X defends
and Enter flees. Damage is the attacker's damage less the target's armor. When one side
reaches 0 life, or you flee, the map comes back as it was, and a line at the bottom says
how the fight ended.

The game is won when the opponent's life reaches 0 (event `won`). Four attacks do it.

## Files

- `game.kiln` holds the whole game: the map, its pawns, the dialogue line, the arena and the goals.
- `rules.ts` is the script: grid steps, dialogue, the fight and the life bars.
- `game.input` wins it: walk, talk, four attacks. Its expect lines also check that the hero
  stands where it stood before the fight.
- `game.key.input` talks to the key and bumps into a wall. `game.lose.input` defends ten
  times and loses. `game.flee.input` flees, then fights again and wins.

## How it maps to the Godot demo

| Godot | Here |
|---|---|
| Move one cell per press, tween, bump (`grid.gd`, `walker.gd`) | `walker` in `rules.ts`: one cell per press, and a held key keeps walking. It slides over 8 ticks. Wall tiles stop it through the engine's own collision. A taken cell gives a `bump` event and a small burst of particles. The hero has `ctrl 0`: the keys are its own, but the script moves it |
| Dialogue JSON files, Next button | `talk lines=...` on the pawn in the scene, lines parted by `\|`, shown in a label pinned to the bottom |
| Map swapped out for the fight, put back as it was (`game.gd`) | One scene. The camera entity `view` moves to the arena at y 12 and back again, so nothing on the map changes |
| Combat: life, damage, armor, Defend, Flee, turn queue, opponent after a `Timer` | `fighter` in `rules.ts` with the demo's numbers: player 10 life, damage 2, armor 1; opponent 7, 3, 0. The opponent strikes a quarter of a second after its turn begins |
| Life `ProgressBar`s | world boxes that the script makes narrower, with `life/max` above them |
| The `lost` flag is never set | Here too: nothing ends the game, and the opponent can be fought again |

## Simplified or left out

- **Defend**: the reading does not give the amount. Here it adds 1 armor until your next
  turn, so the opponent hits for 1 instead of 2.
- **Buttons with keyboard focus**: Kiln has no focus that moves between buttons. Each
  choice has its own key, and the keys are listed on the fight screen.
- **Turn queue**: with only two fighters it is a plain alternation, and the player goes first.
- **Dialogue box**: Kiln has no text that wraps in a box and no Next button. Lines are
  short and shown one at a time.
- **Fade to black**: when the last line is read the screen darkens over a quarter second
  (`dusk`, a black box pinned over the view, `tween sprite.alpha 100 0.25 on=dim`), the
  camera goes to the arena, and it lightens over as long (`dawn`, on `fight`). The fight
  starts a quarter second later than it did without the fade (`rules.ts` mode 3).
- **The wind-sway shader, the font and the textured theme**: Kiln's UI has none of these,
  so they are left out.
- **Animations** (`idle`, `walk`, `bump`, `take_damage`) and decoration sprites: the slide
  and particle bursts on `bump` and `hit` stand in for them. The art is coloured cells and glyphs.
- **Tile layers**: there is one tile map, with a colour for each character.

## Assets and licence

There are no image, sound or font files. Everything is Kiln colours, glyphs and the text
in `game.kiln`, all written new for this rebuild. Nothing is copied from
godot-demo-projects, and the dialogue lines are new too. It is under the repository's
licence (Apache-2.0 or MIT, see `LICENSE`).

## Commands

```
node src/cli.ts check proof/demos/rpg --edition lite   # ok, edition=lite, warnings=0
node src/cli.ts test proof/demos/rpg                   # game.input and the three cases pass
node src/cli.ts solve proof/demos/rpg/game.kiln        # ok solved tick=215 states=20556 (about 18 s)
node src/cli.ts done proof/demos/rpg
```

`solve` finds a winning input by itself. It has to search blind, because the goals
(`talk`, `fight`, `won`) are events that the script sends, and no trigger pulls the search
toward them. The search is small enough anyway.
