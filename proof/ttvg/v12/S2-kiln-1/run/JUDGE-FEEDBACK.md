# What the tester found

- Check 1: Start the game. -> A title and `Press Enter`. No error or warning where it was started.
  Tester (fail): Play 1 (plain command): it printed 'E which scene starts the game? give --scene NAME.kiln' and showed nothing (same on a retry). Only with --scene main.kiln does mine/s_main/shot-000000.png show 'Lap Race' and 'Press Enter' with no errors.
- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): Holding Up from before Go (mine/s_main 006000-012000) and fresh after Go (mine/c 005500-006500), the car stays at 0 km/h and never moves. Lap 1/3, time, place and speed are shown, but Up does not drive the car.
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): mine/b shot-005900: Left alone, pressed from rest, drives the car forward to 57 km/h; Left drives the car instead of steering it. Up steers while moving (mine/b 006500-007000), so steering is not on Left/Right as the spec says.
- Check 6: Hold Down from rest. -> The car goes backwards.
  Tester (fail): mine/d shot-006000: after Down was held for a second from rest the car is still at 0 km/h, not reversing (only Right reverses, mine/c 015000).
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (unsure): With the mixed-up controls I never got a controlled run on the rough ground beside the road to compare top speeds.
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (unsure): I couldn't steer the player car into the computer car on purpose, so I never saw the two cars touch.
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (unsure): With the mixed-up controls I couldn't turn round and cross the line backwards, then forwards.
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (unsure): Two driving attempts (mine/d, mine/e) never got past the first corner after the ramp, so I never saw Lap 2/3. That is fewer than ten tries.
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (unsure): I never finished a race, so I never saw the Finished panel.
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): mine/s_main shot-002600 shows six cones at the start and several bends are visible, but I never saw a whole lap to confirm four corners turning both ways.
