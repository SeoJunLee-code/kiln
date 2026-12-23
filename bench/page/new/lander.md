# Moon Lander

Make the game Moon Lander, complete and pleasant to play.

## The game

- A lander, green, 24 to 40 pixels wide and high, starts at the top in the middle of the view, at rest, and is pulled down with 60 pixels per second for each second.
- Holding Up pushes it up with 120 pixels per second for each second (so it rises, slowly). Holding Left or Right pushes it to that side with 60 pixels per second for each second. It never turns.
- Fuel is shown as a yellow bar, 200 pixels long when it is full, between y = 10 and y = 40, that gets shorter from its right end. Holding Up empties a full tank in 8 seconds; Left and Right use no fuel. Without fuel Up does nothing.
- The ground is grey hills across the whole width, none lower than y = 500 at its top and none higher than y = 380. In it lies one flat landing pad, orange, 90 to 120 pixels wide, at another place in every game.
- Touching the pad while falling at 50 pixels a second or less is a landing: 100 points, and one point more for each full 2 pixels of the fuel bar that are left. The next round begins at once with a full tank and the pad at another place.
- Touching the pad faster than that, touching the hills, or leaving the view to the left or right is a crash: a red burst, 60 to 120 pixels wide, is shown where it happened for one second, and then the game ends.
- The score is shown while the game is played and on the end screen.

## What the player sees

- The view is 960 x 540 pixels. Positions below are pixels of that view, (0, 0) at the top left. The game runs at 60 steps a second.
- These colours have a meaning, and are used for nothing else on the screen, text and decoration included:
  red `#FF2020`, orange `#FF9020`, yellow `#FFE020`, green `#20D040`, cyan `#20D0FF`, blue `#3050FF`, magenta `#FF30D0`.
  Things named with a colour are filled with it all over: no outline, picture, letter or shine on top of them, unless a letter is asked for.
  In a 3D scene light may make them lighter or darker, but the hue stays easy to tell.
- Everything else (background, walls, text, decoration) is black, white, grey or a dull colour, and looks as good as you can make it.
- When the game opens it shows a title screen with a cyan bar at least 200 pixels wide and 40 high, and none of the other six colours. Enter starts the game.
- When the game ends it shows an end screen with a magenta bar at least 200 pixels wide and 40 high. Enter then starts a new game from the beginning.
- Neither bar is on the screen while the game is played.

## What done means

- Every sentence of this request holds in the game as a player gets it.
- The game folder also has a program named `verify` that checks by itself that the game keeps this request, and ends with exit code 0 when it does and another when it does not.
- Nobody will answer questions. Stop when you are sure the game keeps the request.
