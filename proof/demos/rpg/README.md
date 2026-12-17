# 2D Role Playing Game, rebuilt in Kiln Lite

A rebuild of Godot's `2d/role_playing_game` demo (see "2D Role Playing Game" in
`docs/DEMOS.md`). You walk a grid map seen from above, one cell per press. Walk into the
key and it says two lines. Walk into the opponent and it says three lines (the Next
button has the focus: Z or Enter moves them on), and then the fight starts. The fight goes
in turns, with three buttons, Attack, Defend and Flee (arrows move the focus, Z or Enter
presses). Damage is the attacker's damage less the target's armor. When one side
reaches 0 life, or you flee, the map comes back as it was, and a line at the bottom says
how the fight ended.

The game is won when the opponent's life reaches 0 (event `won`). Four attacks do it.

## Files

- `game.kiln` holds the whole game: the map, its pawns, the dialogue box, the arena and the goals.
- `rules.ts` is the script: grid steps, dialogue, the buttons, the fight and the life bars.
- `art.ts` writes the pawns' pictures.
- `game.input` wins it: walk, talk, four attacks. Its expect lines also check that the hero
  stands where it stood before the fight.
- `game.key.input` talks to the key and bumps into a wall. `game.lose.input` moves the focus
  to Defend, defends ten times and loses. `game.flee.input` moves it to Flee and flees, then
  fights again and wins (its last attack is a click on the button).

## How it maps to the Godot demo

| Godot | Here |
|---|---|
| Move one cell per press, tween, bump (`grid.gd`, `walker.gd`) | `walker` in `rules.ts`: one cell per press, and a held key keeps walking. It slides over 8 ticks. Wall tiles stop it through the engine's own collision. A taken cell gives a `bump` event, the clip `bump` and a small burst of particles. The hero has `ctrl 0`: the keys are its own, but the script moves it |
| Clips `idle` and `bump` on the map, `take_damage` in the fight (`AnimatedSprite2D`, `AnimationPlayer`) | `hero.svg` and `rival.svg`, sheets with the clips `idle`, `bump` and `hit` (`anim ... clips=`); `rules.ts` plays `bump` and `hit`, which play once and give the pawn back to `idle` |
| Dialogue JSON files, a box with centred text and a Next button with the focus | `talk lines=...` on the pawn in the scene, lines parted by `\|`, wrapped (`wrap 11`) in a box pinned to the bottom; `rules.ts` makes a Next button that has the focus (Enter, Z or a click) while lines are shown |
| Map swapped out for the fight, put back as it was (`game.gd`) | One scene. The camera entity `view` moves to the arena at y 12 and back again, so nothing on the map changes |
| Combat: life, damage, armor, Defend, Flee, turn queue, opponent after a `Timer` | `fighter` in `rules.ts` with the demo's numbers: player 10 life, damage 2, armor 1; opponent 7, 3, 0. The opponent strikes a quarter of a second after its turn begins |
| Attack, Defend and Flee in a `GridContainer` with keyboard focus | `rules.ts` makes three buttons in a `grid cols=3` for the fight, the focus on Attack: arrows move it, Enter or Z presses, a click presses too |
| Life `ProgressBar`s | `meter`s whose `tally` the script keeps at the fighter's life, with `life/max` above them |
| The `lost` flag is never set | Here too: nothing ends the game, and the opponent can be fought again |

## Simplified or left out

- **Defend**: the reading does not give the amount. Here it adds 1 armor until your next
  turn, so the opponent hits for 1 instead of 2.
- **Turn queue**: with only two fighters it is a plain alternation, and the player goes first.
- **Fade to black**: when the last line is read the screen darkens over a quarter second
  (`dusk`, a black box pinned over the view, `tween sprite.alpha 100 0.25 on=dim`), the
  camera goes to the arena, and it lightens over as long (`dawn`, on `fight`). The fight
  starts a quarter second later than it would without the fade (`rules.ts` mode 3).
- **The wind-sway shader, the font and the textured theme**: no shader in Lite; the rebuild
  keeps Kiln's own font and plain panels (`font` and `slice` could take files, none are made).
- **The walk clip** of the fighters and the decoration sprites: the pawns slide from cell to
  cell in their idle clip; the map is coloured cells and glyphs.
- **Tile layers**: there is one tile map, with a colour for each character.
- **Idle runs off the clock**: `rules.ts` sets `anim.from` to 0 while a pawn shows `idle`, so
  the search does not tell apart states that differ only in when the last bump ended (with it,
  `solve` needs about 12,000 states; without it about 110,000).

## Assets and licence

`art.ts` writes `hero.svg` and `rival.svg` (`node proof/demos/rpg/art.ts` writes the same bytes
again); everything else is Kiln colours, glyphs and the text in `game.kiln`, all written new for
this rebuild. Nothing is copied from godot-demo-projects, and the dialogue lines are new too. It
is under the repository's licence (Apache-2.0 or MIT, see `LICENSE`).

## Commands

```
node src/cli.ts check proof/demos/rpg --edition lite   # ok, edition=lite, warnings=0
node src/cli.ts test proof/demos/rpg                   # game.input and the three cases pass
node src/cli.ts solve proof/demos/rpg/game.kiln        # ok solved tick=215 states=16152 (about 4 s)
node src/cli.ts done proof/demos/rpg
```

`solve` finds a winning input by itself. It has to search blind, because the goals
(`talk`, `fight`, `won`) are events that the script sends, and no trigger pulls the search
toward them. The search is small enough anyway.
