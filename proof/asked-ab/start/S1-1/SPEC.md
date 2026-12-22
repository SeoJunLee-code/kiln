# Thrust runner

A written spec for one small 2D game seen from the side. Build it from this text alone.
Nobody will answer questions.

## The game

1. The player is a small figure near the left edge of the screen. The world scrolls past
   from right to left without stopping; the player's horizontal place on the screen does
   not change.
2. While Space is held the player accelerates upwards. While it is not held, gravity pulls
   the player down. There is a floor and a ceiling; the player rests against either
   without harm.
3. The scrolling starts at a slow speed and gets faster the longer a run lasts, up to a
   limit of at least twice the starting speed.
4. Three kinds of thing come in from the right:
   - **Bars**: obstacles that stand still in the world. Some reach from the floor, some
     from the ceiling, some float in between. Touching one ends the run.
   - **Sweepers**: obstacles that move up and down between floor and ceiling as they
     approach. Touching one ends the run.
   - **Coins**: touching one collects it; it disappears.
5. There is always a way through: no place where the gap left is smaller than twice the
   player's height.
6. The screen shows the distance travelled in metres, counting up, and the number of
   coins collected in this run.
7. What comes in is the same on every run: two runs with the same key presses at the same
   moments are the same run.
8. When a run ends, the scrolling stops and a panel shows `Run over`, the distance, the
   coins, and the best distance of all runs since the game was started. If this run is
   the best, the panel also shows `New best`. Pressing Enter starts a new run from zero.
9. The game opens on a title screen with the game's name, the best distance (0 at first)
   and `Press Enter`. Enter starts a run.
10. Pressing P during a run pauses it: nothing moves, the word `Paused` shows. P again
    continues exactly where it stopped.
11. Every 500 metres the background colour changes, through at least three colours.

## What "done" means

- Every file of the game is inside the folder `game/`.
- The game starts in the engine's ordinary way of running a game, with no error and no
  warning.
- Everything under "The game" holds for a person who plays with Space, P and Enter. Check
  as much of that as the engine lets you check without a person.

When done, list the files and say how the game is started.
