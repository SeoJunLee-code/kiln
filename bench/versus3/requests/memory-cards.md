# Memory cards

Make the card game Memory (find the pairs) for one player with a mouse, complete and pleasant to use, menus included.

## The game

- After the title screen comes a menu with three buttons one above the other, each at least 200 x 50 pixels and filled with its colour, with its name on it in black or white: green `Play`, blue `Size`, orange `Help`.
- `Size` switches between a small deal (6 cards) and a large deal (12 cards); a new installation starts with the small one. The menu says which one is chosen. The choice is kept when the game is closed and opened again.
- `Help` opens a page that explains the rules, without the three buttons and with one yellow button at least 100 x 40 pixels that goes back to the menu.
- `Play` deals the cards face down, in rows, all in view, at least 10 pixels apart. A card that is face down is cyan, at least 60 x 60 pixels. Face up it is filled with its own colour: red, orange, yellow, green, blue or magenta. Every colour is on exactly two cards; the small deal uses three of the colours, the large one all six.
- The order of the cards is a new random one in every game. This also holds for the first game after the program is opened: opening it again gives another order.
- A click on a card that is face down turns it over. When two cards are turned over and match, they stay face up. When they do not match, both turn back after 60 steps (one second). Until then clicks do nothing. A click on a card that is face up does nothing.
- When every card is face up, they stay in view for 60 steps and then the end screen comes. Enter there deals a new game of the same size.
- Escape goes from a game, and from the end screen, back to the menu.

## What the player sees

- The view is 960 x 540 pixels. Positions below are pixels of that view, (0, 0) at the top left. The game runs at 60 steps a second.
- These colours have a meaning, and are used for nothing else on the screen, text and decoration included:
  red `#FF2020`, orange `#FF9020`, yellow `#FFE020`, green `#20D040`, cyan `#20D0FF`, blue `#3050FF`, magenta `#FF30D0`.
  Things named with a colour below are filled with it all over: no outline, picture, letter or shine on top of them, unless a letter is asked for.
  In a 3D scene light may make them lighter or darker, but the hue stays easy to tell.
- Everything else (background, walls, text, decoration) is black, white, grey or a dull colour, and looks as good as you can make it.
- When the game opens it shows a title screen with a cyan bar at least 200 pixels wide and 40 high, and none of the other six colours. Enter starts the game.
- When the game ends it shows an end screen with a magenta bar at least 200 pixels wide and 40 high. Enter then starts a new game from the beginning.
- Neither bar is on the screen while the game is played.

## What done means

- Every sentence of this request holds in the game as a player gets it.
- The game folder also has a program named `verify` (it may be a script; its file must be executable). Started without arguments inside the game folder, on a machine with the same tools as this one and with nobody watching, it checks by itself that the game keeps this request, takes at most three minutes, and ends with exit code 0 when it does and another when it does not.
- Nobody will answer questions. Stop when you are sure the game keeps the request.
