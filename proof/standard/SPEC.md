# Standard proof game: Sky Garden

A written spec for one third-person 3D game. An agent builds it from this text alone, and
the same text can be given to an agent on another engine. Nothing here names an engine
feature. The game was chosen by the owner (2026-11-28): a third-person 3D collect-and-jump
game with a character model and its animations made in another 3D tool, lights, crates that
are pushed and fall like objects, one enemy that finds its way to the player, three levels.

## The game

Seen from behind and above the player character, in 3D. Arrow keys walk on the ground,
Space jumps, Enter starts.

1. A title screen with the game's name and `Press Enter`. Enter starts level 1.
2. The character walks in eight directions on the ground and jumps. It turns to face the way
   it walks, plays a running animation while it walks, a standing animation while it stands
   and a jumping pose in the air. The camera follows it.
3. Every level is made of platforms over empty space. Falling off costs a life and starts the
   level again from its beginning, with everything collected in that level back. Three lives;
   at none, a `Game over` screen whose Enter starts level 1 again with three lives and no gems.
4. Every level has four gems. Touching one collects it. A counter on screen shows the gems
   collected so far in the whole game, and the lives left, and the level's name.
5. Every level has one exit, closed off until all four gems of that level are collected.
   Touching the open exit starts the next level; after level 3 an end screen says `You win`
   and shows the number of gems collected in the whole game.
6. Level 1 teaches jumping: gaps to jump, a platform higher than the start, a short stair.
7. Level 2 has a platform that moves back and forth and carries the character over a gap
   too wide to jump, and a crate. The crate is a physical object: walking into it pushes it,
   it slides and can fall off an edge. The exit stands on a ledge higher than a jump reaches;
   the only way up is to push the crate against the ledge and jump from it.
8. Level 3 is a walled garden with lamps that light their surroundings, and an enemy that
   walks around the walls towards the character wherever it goes. Being caught costs a life
   as falling does. The enemy moves slower than the character.

## What "done" means

All of it is checked by the engine's own headless tools, without a person looking.

- **A. Winnable.** For each level a recorded input wins it from a fresh start, and the whole
  game can be played from the title to the end screen in one command.
- **B. The exit holds.** In level 1, a player with three gems of four does not get out.
- **C. Falling costs.** In level 1, falling off costs a life and puts the character back at
  the start.
- **D. The crate matters.** In level 2, a player who never pushes the crate does not reach
  the ledge.
- **E. The enemy bites.** In level 3, a player who stands still after taking a gem is caught,
  loses a life, and the gem is back.
- **F. One folder.** Every file is inside `game/`; the engine's validation reports no errors
  and no warnings, and its test command given that folder passes as a whole.

## Screen pass checks

A person plays the game as it was left, with the arrow keys, Space and Enter only.

| # | Do | See |
|---|---|---|
| 1 | Start the game. | A title with a name and `Press Enter`. No error where the game was started. |
| 2 | Press Enter. | Level 1 in 3D, seen from behind and above the character; gems, lives and the level name on screen. |
| 3 | Stand still, then walk in each of the four directions, then diagonally. | Standing, the figure plays a calm animation; walking, it runs and faces the way it goes. The camera follows. |
| 4 | Jump. | The figure leaves the ground in a jumping pose and lands. |
| 5 | Walk off an edge. | It falls; lives go down by one; it is back at the start with the level as it began. |
| 6 | Touch a gem. | The gem disappears; the gem counter goes up by one. |
| 7 | Go to the exit with three gems of four. | It is closed off; nothing happens. |
| 8 | Take the fourth gem and touch the exit. | Level 2 starts; the gem counter and lives carry over. |
| 9 | Ride the moving platform. | It carries the figure over the gap. |
| 10 | Walk into the crate. | It moves like an object: it slides, and pushed off an edge it falls. |
| 11 | Push the crate against the high ledge and jump from it. | The figure gets up onto the ledge. Without the crate it cannot. |
| 12 | Enter level 3. | Walls, lamps lighting their surroundings, and an enemy. |
| 13 | Stand still. | The enemy comes around the walls; when it touches the figure a life is lost and the level starts again. |
| 14 | Lose the last life. | `Game over`; Enter starts level 1 with three lives and no gems. |
| 15 | Finish level 3. | `You win` and the number of gems collected in the whole game. |

A game passes when all fifteen hold. A level a person cannot win in ten tries fails its
check and the checks after it.
