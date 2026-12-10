# What the tester found

- Check 1: Start the game. -> A title and `Press Enter`. No error or warning where it was started.
  Tester (fail): Started the ordinary way, the play box printed the error 'which scene starts the game? give --scene NAME.kiln'. With --scene main.kiln, qmain/shot-000000.png shows 'Lap Race' and 'Press Enter'.
- Check 2: Press Enter; hold Up during the countdown. -> `3`, `2`, `1`, `Go` in 3D behind a car; no car moves before `Go`.
  Tester (unsure): qmain shot-002500 and shot-004500 show '3' and '1' in 3D over the cars, and q5 shot-005500 shows 'Go'; neither car moved before Go. No shot caught '2'.
- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): q5 shots 008000 and 011000: Up held for 6 s after Go and the car stays at 0 km/h with the camera fixed. Lap 1/3, the time, the place and the speed are shown.
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): q7 shot-007500: Left alone, pressed from rest, moved the car to 21 km/h. The camera is not behind the way the car points (the car is sideways in view, and the camera is behind the outer wall in shots 009000-012000).
- Check 6: Hold Down from rest. -> The car goes backwards.
  Tester (fail): q8 shot-010000: after Down was held from rest for 4 s, the car has not moved and reads 0 km/h.
- Check 7: Drive into a wall at speed. -> The car is slowed and deflected, stays on the track side of the wall, and can drive on.
  Tester (fail): q7 shots 026000 and 034000: the car is wedged in a wall corner at 0 km/h with Up held from 30 to 36 s, and it cannot drive on.
- Check 8: Drive on the ground beside the road. -> Top speed visibly lower than on the road, about half or less.
  Tester (unsure): The controls never let the car reach a top speed on the road (it never moved under Up), so there was nothing to compare.
- Check 9: Hit a cone. -> It is knocked away, tumbles or slides, and is still where it stopped a lap later.
  Tester (unsure): I could not drive the car to a cone.
- Check 10: Take the ramp at top speed. -> The car leaves the ground, clears the gap and lands on the road.
  Tester (unsure): I could not drive to the ramp; Up does not move the car.
- Check 11: Take the ramp slowly. -> The car drops into the gap and, about a second later, stands before the ramp.
  Tester (unsure): I could not drive to the ramp.
- Check 12: Watch the other car for a lap. -> It follows the road, takes the ramp and comes round again without help.
  Tester (unsure): The blue car drives off at Go (q5 shot-008000) and passes the start line again at 65 s (q8 shot-069900), but the camera never showed it on the ramp.
- Check 13: Drive into the other car. -> The cars push each other; neither passes through.
  Tester (unsure): I could not steer the car into the other car.
- Check 14: Right after `Go`, turn round, cross the line backwards, turn and cross it forwards. -> The lap still reads `Lap 1/3`.
  Tester (unsure): The car could not be turned and driven across the line; the lap read Lap 1/3 throughout.
- Check 15: Complete a lap properly. -> `Lap 2/3`.
  Tester (fail): In 4 plays of up to 70 s the car could not be driven along the track (Up has no effect, and it got stuck on walls); it stayed on Lap 1/3 (q8 shot-069900).
- Check 16: Finish three laps. -> `Finished`, a place that matches what happened, a total time, three lap times that add up to it. Enter leads to the title.
  Tester (fail): No lap could be completed, so the race cannot be finished; Finished was never shown.
- Check 17: Count corners and cones on a lap. -> At least four corners, both directions; at least six cones at the start.
  Tester (unsure): q7 shot-019000 shows part of a track with several corners and about 6 cones, but I could not drive round to count the whole loop or the turn directions.
