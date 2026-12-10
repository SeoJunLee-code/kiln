# What the tester found

- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): play 1/3: the car speeds up, the camera follows and 'Lap 1/3' and the timer show, but the place and speed on the right are cut off at the screen edge, showing only '1'/'2' and one digit, never '1st'/'2nd' or a readable speed
- Check 4: Release every key. -> The car slows and stops within a few seconds.
  Tester (unsure): play 3: keys released at 9000 while at speed; by shot-012100 the car is stopped (speed 0, about 3 s), but it hit the wall and ran onto the rough while slowing, so I never saw a plain coast to a stop on the road
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (unsure): play 10 shot-016300 and play 8 shots 044000/079900 show cones knocked over, one lying in the gap and still there about 36 s later, but I never saw my car hit a cone myself
- Check 12: Watch the other car for a lap. -> It follows the road, takes the ramp and comes round again without help.
  Tester (fail): play 3 shot-007300: the computer car takes the ramp on lap 1, but in plays 7, 8, 10 and 11 it drops into the gap again and again (e.g. play 8 shots 044000/062000/079900) and never comes round again
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (unsure): 5 full-race tries (plays 7, 8, 11, 13, 14); the best reached 'Lap 3/3' (play 14 shot-141000) but fell into the gap again before the 180 s play limit, so the Finished panel was never reached
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): plays 5/6 show several left corners and a few cones per view, but I never confirmed a right corner or counted six cones
