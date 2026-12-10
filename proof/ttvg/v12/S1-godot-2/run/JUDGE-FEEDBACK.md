# What the tester found

- Check 2: Press Enter and touch nothing. -> The world scrolls right to left; the player falls to the floor and stays there unharmed; a distance counts up; a coin count reads 0.
  Tester (fail): Play 2 shots 001100-002400: the world scrolls and the distance counts up, but no coin count is shown during the run, and the player falls off the bottom of the view (gone by 002400) instead of being seen resting on a floor.
- Check 3: Hold Space. -> The player rises, faster the longer it is held, and stops at the ceiling unharmed. Releasing lets it fall.
  Tester (unsure): Play 2 shots 003000/003600/003900 with Space held: the player climbs from y≈405 to 93 to 48, faster as it goes, and stops at the ceiling; after release it falls (004500). It started off-screen below, so the start of the climb was not seen.
- Check 4: Play until each kind has been seen. -> Bars from the floor, from the ceiling and floating; at least one obstacle that moves up and down; coins.
  Tester (unsure): Ceiling bars (play 1 shot-006000), floating bars (play 5 shot-008600, play 7 shot-012900), bars from the bottom (play 8 shot-016000), red moving sweepers (play 2 003600/003900/004500) and coins all seen. Floor bars and the sweeper's lower end go past the visible bottom, so it is unclear whether they truly reach the floor.
- Check 5: Touch a coin. -> It disappears; the coin count goes up by one.
  Tester (fail): Play 2: the player touched the coin at about (167,189) near shot-004500 and the end panel at shot-011500 reads 'Coins: 1', but there is no coin count on screen during the run to see it go up.
- Check 10: Survive past 500 m and past 1000 m. -> The background colour changes at each; the scrolling is visibly faster than at the start.
  Tester (unsure): Play 9 shot-029900: past 500 m (542 m) the background changed from dark blue to maroon. 1000 m never reached in about 6 attempts that tried to go far, and speed rose only about 1.3x (about 25 to 33 m/s from the HUD).
- Check 12: Play five runs trying to get through. -> No wall without a gap the player fits through.
  Tester (unsure): Over 9 runs (plays 1-9), every wall seen had a gap the player fits through (e.g. play 8 shot-015000, play 9 shot-029900), but each run ended from my control and nothing past 542 m was seen.
