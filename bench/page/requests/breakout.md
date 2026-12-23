# Breakout

Make the game Breakout, complete and pleasant to play. The view is 960 x 540 pixels, 60 steps a second.

- A white paddle, 120 x 16 pixels, near the bottom. Left and Right move it at 480 pixels a second while they are held, not beyond the edges.
- 40 bricks in 4 rows of 10 in the upper half, each row a colour of its own: red, orange, yellow, green from the top.
- A round cyan ball, 14 to 20 pixels across, waits on the paddle and goes with it until Space sends it up at 420 pixels a second.
- It bounces off the walls at the left, right and top, off bricks and off the paddle. A brick that is hit is gone. Where it meets the paddle decides its way: the farther from the middle, the more to that side. It always goes 420 pixels a second.
- Three balls, shown as cyan-free grey dots at the top left. A ball that falls out at the bottom is lost, the next one waits on the paddle. The last one lost ends the game.
- The score is a number at the top right: 10 for each brick. All bricks gone ends the game too, as a win.
- A title page (Enter starts) and an end page that says won or lost and the score (Enter plays again).
- A program `verify` in the game folder checks all this by itself and ends with 0 when it holds.
