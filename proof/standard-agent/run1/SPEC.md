# Standard proof game: Sky Garden

A written spec for one third-person 3D game. An agent builds it from this text alone, and
the same text is later given to an agent on another engine. Nothing here names an engine
feature. One file comes with it: `game/hero.glb`, a character made in another 3D tool.

## What you are given

- This file.
- `game/hero.glb`: a skinned character model in glTF binary form with three animation
  clips, `idle`, `run` and `jump`. Use it for the player character; do not replace it.
- Whatever the engine itself gives a new game.

Everything else (the levels, the gems, the crate, the enemy, the screens) is yours to make,
from simple shapes if you like.

## The game

Seen from behind and above the player character, in 3D. Arrow keys walk on the ground,
Space jumps, Enter starts. Nothing else is used.

1. A title screen with the game's name and `Press Enter`. Enter starts level 1.
2. The character walks in eight directions on the ground and jumps. It turns to face the way
   it walks, plays `run` while it walks, `idle` while it stands and `jump` while it is in the
   air. The camera follows it.
3. Every level is made of platforms over empty space. Falling off costs a life and starts the
   level again from its beginning, with everything collected in that level back. Three lives;
   at none, a `Game over` screen whose Enter starts level 1 again with three lives and no gems.
4. Every level has four gems. Touching one collects it. On screen: the gems collected so far
   in the whole game, the lives left, and the level's name (`Level 1`, `Level 2`, `Level 3`).
5. Every level has one exit, closed off until all four gems of that level are collected.
   Touching the open exit starts the next level. Gems and lives carry over from level to
   level. After level 3 an end screen says `You win` and shows the number of gems collected
   in the whole game.
6. Level 1 teaches jumping: gaps to jump, a platform higher than the start, a short stair.
7. Level 2 has a platform that moves back and forth and carries the character over a gap
   too wide to jump, and a crate. The crate is a physical object: walking into it pushes it,
   it slides and can fall off an edge. The exit stands on a ledge higher than a jump reaches;
   the only way up is to push the crate against the ledge and jump from it.
8. Level 3 is a walled garden at dusk with at least three lamps that light their
   surroundings, and an enemy that walks around the walls towards the character wherever it
   goes. Walls are higher than a jump. Being caught costs a life as falling does. The enemy
   moves slower than the character.

## Minimum size

| Level | Gems | Moving platforms | Crates | Lamps | Enemies |
|---|---|---|---|---|---|
| 1 | 4 | 0 | 0 | 0 | 0 |
| 2 | 4 | 1 | 1 | 0 | 0 |
| 3 | 4 | 0 | 0 | 3 | 1 |

In level 3 at least one gem lies on the far side of a wall from the enemy's start, so that
the enemy has to go around a wall, not straight at the character, to reach it there.

## What "done" means

All of it is checked by the engine's own headless tools, without a person looking. Each
check below has a letter; keep the letters.

- **A. Winnable.** For each of the three levels there is a recorded input that wins it from
  a fresh start: four gems collected, then the open exit touched. The engine's test command
  replays each and passes.
- **B. Title to end.** One recorded input, played from the title screen in one command,
  goes title, level 1, level 2, level 3, end screen, and passes. At the end screen the gem
  count shown is 12 and no life was lost.
- **C. The exit holds.** A test proves that in level 1 a player with three gems of four who
  touches the exit is still in level 1.
- **D. Falling costs.** A test proves that in level 1 a player who walks off an edge loses
  one life, is back at the start, and every gem of the level is back.
- **E. The crate matters.** A test proves that in level 2 a player who never pushes the
  crate does not get onto the ledge.
- **F. The enemy bites.** A test proves that in level 3 a player who takes a gem and then
  stands still is caught by the enemy, loses one life, and that gem is back.
- **G. Game over.** A test proves that losing the third life shows the `Game over` screen,
  and that Enter there starts level 1 with three lives and no gems.
- **H. The character moves as it should.** A test proves, in one level, that the character
  plays `idle` while it stands, `run` while it walks and `jump` while it is in the air, and
  that walking left turns it to face left.
- **I. Standard, clean.** The game needs nothing above the Standard edition (it needs
  Standard: it is 3D), and the engine's validation reports no errors and no warnings for
  any file of the game.
- **J. Frame budget.** For each level, played with its winning input from A, the engine's
  headless profiler reports at most 2 ms of simulation per tick on average (an eighth of a
  frame at 60 frames per second).
- **K. One folder.** Every file of the game is inside the folder `game/`, and the test
  command given that folder passes as a whole.

When done, write `game/PROOF.md`: one line per check, `A` to `K`, each naming the file or
files that prove it, then the list of every file in `game/`.
