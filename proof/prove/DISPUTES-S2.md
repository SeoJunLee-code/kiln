# S2 disputes: rows where the engine (proof/prove/checks/S2.ts, page v1) and the pilot judge (proof/ttvg/pilot/S2-*.json) disagree

Generated from proof/prove/results/S2-*/verdict.json. To be ruled by an independent adjudicator (did not build the games or write either check) from the screen only: `node src/cli.ts look GAME/SCENE --input FILE --tick N --size 960x540` on the engine's evidence segments, as in ADJUDICATION-S1.md. Reasons are cut to 400/500 characters; the full text is in the files above.
Count: 23

## S2-1 row 2: engine fail / judge pass (acts 3, end tick 180)
E: countdown 3 2 1 Go, but with Up held 61 drawn things moved during the countdown (most: #a0522d 108317,52 px; #a0522d 103384,53 px; #a0522d 98451,54 px)
J: play1 shot-001700..004700 and p12 shot-002500..004500: '3','2','1','Go' are drawn on a board in the 3D scene ahead of the cars; both cars stay at 0 km/h until Go, and with Up held from 2600 ms the car starts at Go (28 km/h at 4500). Up pressed at 600 ms, before the race screen appeared, was ignored (play1: the car never moved).

## S2-1 row 7: engine fail / judge pass (acts 36, end tick 657)
E: met the #2e8b57 wall at 18.3 units/s (slowed sharply): in the next second its speed fell to 8.0 units/s, moved 7.7 units at 0.6 degrees from its way in (view turned 0.0), hidden behind it in 0 looks; then drove on 24.8 units in 3.5 s (7.1 units/s): not turned aside
J: play2 shot-007000..010000: hitting the end wall at 90 drops the speed to 39 and turns the car aside, and it drives on. Head-on pushes can pin it for several seconds (play4: about 12 s), but it always came free and never went through a wall.

## S2-1 row 8: engine fail / judge pass (acts 47, end tick 780)
E: could not keep the car on the #ffa500 ground beside the road for 1 s with Up held (longest run 0.0 s)
J: p5 shot-006500..007700 and p21 shot-019000..020500: on the green strip the speed is capped at 40 km/h with Up held, against 90 on the road (less than half).

## S2-1 row 12: engine fail / judge pass (acts 147, end tick 6843)
E: parked at the edge of the road just before the ramp and waited 79.0 s: another car went by 0 times (never)
J: p14 (parked for 100 s): the blue car passes the ramp area every ~12.5 s (shot-007000, 019500, 032000, 044500, 057000, 069500, 082000, 094500). p12 shot-005500 shows it on the ramp; it ran on with no help.

## S2-1 row 16: engine fail / judge pass (acts 602, end tick 6957)
E: no "Finished": the driver did not finish within 3.5 times its first lap (26.6 s) and 20 s more (113.0 s of game time; lap readout reached 2; screen: Lap 2/3 | 112.9 | 2nd | 5 km/h)
J: p32 shot-140000: 'Finished', '2nd' (the AI had finished long before), 'Total 131.7', laps 24.7 + 85.9 + 21.1 = 131.7. Enter (at 149900) leads to the title at shot-151900, and Enter again starts a new countdown. p29 also finished (Total 73.3 = 13.6+31.1+28.6). I finished 2 of 9 full-race attempts with blind timed plans; the others got stuck in wall bounces.

## S2-2 row 2: engine fail / judge pass (acts 3, end tick 181)
E: countdown 3 2 1 Go, but with Up held 111 drawn things moved during the countdown (most: #8a6a3a 11936,378 px; #505058 6107,283 px; #59616e -2776,284 px)
J: p1 shot-001700..004700 and p13a-c: '3','2','1','Go' are shown on a banner over the start line in the 3D scene ahead of both cars. With Up held from 2600 ms both cars stay at Speed 0 until Go (shot-004000 shows '1' at Speed 0), then move.

## S2-2 row 3: engine pass / judge fail (acts 111, end tick 1762)
E: Lap 1/3, time 2.0, place 1st, speed 22 shown; the car stays in place as the view moves; holding Up the speed levelled at 17.9 units/s 26.4 s after Go (fastest seen in the race 22.1)
J: p2 shot-004600..006140: speed rises to 53 (top), and the HUD shows 'Lap 1/3', 'Time x.x', '1st'/'2nd' and 'Speed'. But once the car meets the top wall the camera does not follow it: in p1 shot-013000..019000 and in p21 shot-011800..042000 (30 s) the camera sits on or behind the wall and the car is hidden or barely visible.

## S2-2 row 8: engine fail / judge pass (acts 73, end tick 781)
E: could not keep the car on the #8a6a3a ground beside the road for 1 s with Up held (longest run 0.0 s)
J: On the brown strips beside the road the speed holds at 22-23 with Up held (p11 shot-012200..015400, p19 shot-010800..011600), against 53 on the road. That is less than half.

## S2-2 row 9: engine fail / judge pass (acts 245, end tick 3679)
E: the driver saw no small loose thing on the road to aim at on lap 1 ()
J: p21 shot-010800: a hit cone is tipped over at an angle (tumbling). In p21 a cone my car knocked at the top stays in exactly the same spot from shot-012500 to shot-042000 (30 s, longer than the AI's ~25 s lap; the AI passed at shot-033000).

## S2-2 row 11: engine fail / judge pass (acts 67, end tick 1264)
E: taken at up to 5.4 units/s (fastest 5.2): the view rose 0.0 units on the ramp, sank below the road and ? s later jumped; then it stood still, with the #e02020 thing it last drove over before the gap not ahead of it
J: p20 shot-055900..057000: taken at 32 the car drops into the dark pit (shot-056300/056700), and by shot-057000 (~1.1 s later) it is back on the road before the ramp at Speed 10 with Up held. Also p11 shot-053800..063400: Speed 1 and 5 just before the ramp after each drop.

## S2-2 row 12: engine fail / judge pass (acts 66, end tick 4303)
E: parked at the edge of the road 9.5 units before the ramp: another car came by and went on over the ramp and away (seen 0.0-6.7 s from 9.7 to 60.8 units away, jumping back once; seen 0.0-6.8 s from 9.6 to 61.2 units away, jumping back once; seen 30.6-37.4 s from 9.9 to 61.0 units away, jumping back once; seen 30.6-37.4 s from 9.9 to 61.1 units away, jumping back once); it came round again 0.0 s lat
J: p7 (parked 100 s): the blue car comes back past the start line at ~26 s and ~48 s, and after ~75 s it stops at the line (3 laps). p20 shot-047400 shows it in the ramp lane past the ramp, so it got over the gap without help.

## S2-2 row 13: engine fail / judge pass (acts 3, end tick 256)
E: drove into the other car at 0.5 units/s; the two stayed at least 0.0 units apart middle to middle (car about 1.5 long); closing speed 0.0 before, -0.2 after; our speed after 11.8: they went into each other
J: p13a shot-005500/006000 and p8 shot-007000: the two cars meet side by side and shove each other (the blue car is pushed aside and back); neither passes through the other.

## S2-2 row 15: engine pass / judge fail (acts 87, end tick 1402)
E: the road-following driver went round once and the screen read "Lap 2/3"
J: 11 attempts to drive a lap (p3, p5, p6, p8, p10, p11, p14, p16 (165 s), p17, p18, p19); the HUD never left 'Lap 1/3'. Head-on wall hits reverse the car, and the camera loses it behind walls, so I could not get round.

## S2-2 row 16: engine pass / judge fail (acts 247, end tick 0)
E: panel: Lap 3/3 | Time 58.2 | 1st | Speed 19 | Finished | Place 1st | Total 58.2 | Lap 1 20.3 | Lap 2 13.9 | Lap 3 24.0 | Press Enter; place matches what the race showed in its last 3 s; total 58.2 = 20.3 + 13.9 + 24 (clock read 58.2 at the line); Enter led to the title
J: No race was finished in 11 tries (see 15), so 'Finished', place, total and lap times were never shown.

## S2-3 row 2: engine fail / judge pass (acts 3, end tick 181)
E: countdown 3 2 1 Go, but with Up held 314 drawn things moved during the countdown (most: #7a5c3a 5279,-116 px; #7a5c3a 1772,-199 px; #3b3f46 -1495,-291 px)
J: p1 shot-001700..004700: yellow '3','2','1','Go' float over the road in the 3D scene ahead of both cars. With Up held from 2600 ms both stay at 0 km/h until Go (shot-004200 shows '1' at 0 km/h; shot-004700 shows 'Go' at 25).

## S2-3 row 5: engine fail / judge pass (acts 10, end tick 463)
E: at rest Left turned it 0.0 degrees; driving, Up+Left turned the view 9.7 degrees (left is +), Up+Right -214.9 degrees; the car stayed within 1% of the screen width of its place: Left does not turn the moving car left
J: p1 shot-014000/014500: Left at rest leaves the car and view unchanged at 0 km/h. Moving, Right (p3 shot-007000/007400) and Left (p4 shot-012000/012400) turn it, and the camera swings round behind it each time.

## S2-3 row 7: engine fail / judge pass (acts 38, end tick 628)
E: met the #d7dbe2 wall at 11.0 units/s (slowed sharply): in the next second its speed fell to 0.0 units/s, moved 1.3 units at 0.5 degrees from its way in (view turned 0.0), hidden behind it in 0 looks; then drove on 22.8 units in 3.5 s (6.5 units/s): not turned aside
J: p1 shot-007200/008000: hitting the top wall at 96 drops the car to 31, and it stays on the road side. At other corners the wall turns it aside and it drives on (p4 shot-017600..018400). Head-on, with Up still held, it stays pressed against the wall (once 34 s in p14) until backed off and steered, but it never goes into a wall.

## S2-3 row 8: engine fail / judge pass (acts 35, end tick 781)
E: could not keep the car on the #d7dbe2 ground beside the road for 1 s with Up held (longest run 0.0 s)
J: On the brown strip beside the road the speed holds at 44 km/h with Up held (p3 shot-009800..011800, p5 shot-019000..024600), against 96 on the road. That is under half.

## S2-3 row 9: engine fail / judge pass (acts 1775, end tick 15781)
E: aimed at a small #d7dbe2 thing on the road for 5 s without knocking it
J: Hit cones tip over and slide (p4 shot-013200 at 8.8 s, p15 shot-080000). In p16 a cone my car pushed against the top wall stays exactly in place from shot-011400 to shot-060000 (about 50 s, more than a lap).

## S2-3 row 11: engine fail / judge pass (acts 138, end tick 1567)
E: taken at up to 10.7 units/s (fastest 15.0): the view rose 0.4 units on the ramp, sank below the road and ? s later jumped; then it stood still, with the #7a5c3a thing it last drove over before the gap not ahead of it
J: p5 shot-026200..027800: at 44 km/h (rough-ground speed) the car drops into the gap (shot-027000 shows the brown pit), and about 1 s later it is on the road before the ramp (shot-027800, moving off because Up was held). Also p2 shot-012200..013000.

## S2-3 row 12: engine fail / judge pass (acts 52, end tick 2221)
E: parked at the edge of the road 50.0 units before the ramp: another car came by and went on over the ramp and away (seen 0.0-5.4 s from 8.3 to 48.8 units away; seen 12.1-17.4 s from 8.8 to 48.9 units away); it came round again 12.1 s later: it was not seen beyond the ramp (50.0 units away)
J: p1 shot-006200: the blue car is on the ramp. It is seen again later round the loop, e.g. in the lane at p3 shot-011400 and by the ramp again at p13 shot-057900. In p15 it has finished and stands by the line (shot-114000).

## S2-3 row 16: engine fail / judge pass (acts 1775, end tick 15781)
E: no "Finished": the driver did not finish (260.0 s of game time; lap readout reached 3; screen: Lap 3/3 | 260.0 | 2nd | 53 km/h)
J: p15 shot-114000: 'Finished', 'Place: 2nd' (the AI had already finished and was standing by the line), 'Total: 107.9 s', laps 23.2 / 35.7 / 48.9 (sum 107.8, 0.1 s off, which looks like rounding). Enter (at 144000) shows the title at shot-146000, and Enter again starts a new countdown (shot-149000). This took 5 full-race attempts (p8, p10, p13, p14, p15); the others got stuck head-on against a block wall.

## S2-3 row 17: engine fail / judge pass (acts 428, end tick 4522)
E: lap 1: 36 turns of 35 degrees or more (17 left, 19 right: R-60@3.6s R-161@5.9s L36@7.7s L161@8.5s R-119@9.7s L113@10.7s R-99@15.0s L163@16.9s R-87@19.2s R-203@22.1s L80@24.8s L162@26.1s R-88@27.6s L223@29.2s R-40@31.2s R-42@33.2s R-174@34.0s L116@35.8s R-101@36.7s L66@37.6s R-79@40.0s L171@41.7s R-98@44.0s R-105@46.9s L60@48.2s R-98@50.7s R-292@52.1s R-42@56.6s R-137@57.0s L107@58.7s L290@60.4s R-
J: Right turn at the top (p3 shot-007000), right down the far side (p3 shot-009400), left out of the lane into the open area (p4 shot-012000) and right turns along the outer wall (p4 shot-018000), so both directions and more than four corners. p3 shot-011400 alone shows six cones.
