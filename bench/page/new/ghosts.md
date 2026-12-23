# Lighthouse

Make the game Lighthouse, complete and pleasant to play.

## The game

- The lighthouse stands in the middle of the view, a white disc 40 pixels wide. Its beam is a yellow wedge, 30 degrees wide and 260 pixels long, that starts pointing right. Left turns it against the clock and Right with the clock, 150 degrees a second.
- Ghost ships come from outside the view, from any side, straight to the lighthouse at 40 pixels a second. The first comes after one second, then one every two seconds.
- A ship cannot be seen in the dark: it is drawn, as a cyan disc 24 pixels wide, only while its middle is in the beam. Every ship also makes a grey ring that opens and fades around it once every second, so that one who looks well knows where it is.
- A ship that has been in the beam for 0.6 seconds altogether sinks: 10 points. The time counts together also when the beam left it in between.
- Space gives a flash: for a quarter of a second every ship can be seen, wherever it is. There are three flashes in a game, shown as orange squares, 16 pixels wide, at the top left.
- A ship that comes to the lighthouse costs one of three lives, shown as green squares, 16 pixels wide, at the top right, and is gone. With the last the game ends.
- After every ten ships sunk the next come a tenth faster, both in their speed and in how soon they follow.
- The score is shown at the top in the middle and on the end screen.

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
