# What the tester found

- Check 2: Press Enter; hold Up during the countdown. -> `3`, `2`, `1`, `Go` in 3D behind a car; no car moves before `Go`.
  Tester (fail): play 1 (play box, Up held from 1300 ms): 3 and 1 shown (shot-002500, shot-004300), but in a fixed side-on view of the whole track, not 3D behind a car; with Up held through Go the speed stayed 0 to the end (shot-008000, shot-013900)
- Check 3: Hold Up after `Go`. -> The car speeds up to a top speed; the camera follows; `Lap 1/3`, a running time, a place and a speed are shown.
  Tester (fail): play 2 (play box) shot-007000/011000: Lap 1/3, time, place and speed are shown and the car moves (top speed 12), but the camera stays fixed side-on over the whole track and never follows the car
- Check 5: From rest press Left; then drive and steer both ways. -> At rest the car does not turn. Moving, it turns each way and the camera turns with it.
  Tester (fail): play box plays 1-3: the camera is fixed side-on and never turns with the car; the trial (q3) showed only that Left at rest leaves speed 0
