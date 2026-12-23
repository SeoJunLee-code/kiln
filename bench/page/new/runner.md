# Night Runner

Make the game Night Runner, complete and pleasant to play.

## The game

- The ground is a line at y = 440 across the view. The runner, green, stands on it with its left side at x = 160; it is 36 pixels wide and 60 high, and stays at that x.
- Up makes it jump, only from the ground: it rises 150 to 170 pixels and is on the ground again after 0.7 to 0.9 seconds. Holding Up does not make it jump again by itself: the key must be let go first.
- While Down is held on the ground it ducks and is 30 pixels high, its feet still on the ground. Down pressed in the air makes it fall at least twice as fast.
- Two kinds of things come from the right: posts, red, 24 to 40 pixels wide and 40 to 70 high, standing on the ground, that have to be jumped; and bats, magenta, 40 to 56 pixels wide and 20 to 30 high, their lower side 36 to 44 pixels above the ground, that have to be ducked under.
- They come at 300 pixels a second at first and always all at the same speed, which grows by 10 pixels a second every second up to 600.
- Between the right side of one and the left side of the next there is always as much room as it goes in at least one second, and never more than in two and a half. The game can go on for ever for one who plays well.
- Touching one ends the game.
- The score is the metres run, 50 pixels to a metre, shown at the top right as a whole number. The best is kept when the game is closed, and shown at the top left while playing and on the end screen.
- P stops the game and the word PAUSED is shown; P again goes on. Nothing moves meanwhile.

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
