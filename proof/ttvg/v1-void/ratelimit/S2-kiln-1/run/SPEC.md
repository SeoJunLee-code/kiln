# Lap race

A written spec for one small 3D game. Build it from this text alone. Nobody will answer
questions.

## The game

1. The game is in 3D. The player drives a small car around a closed track. The camera
   sits behind and above the car, looks where the car points, and follows it.
2. Up accelerates, Down brakes and then reverses, Left and Right steer. The car only
   turns while it is moving. With no key held it slows to a stop within a few seconds.
   It has a top speed.
3. The track is a loop of road with at least four corners, at least one to the left and
   one to the right. Walls stand along both sides. Hitting a wall slows the car and turns
   it aside; the car never passes through a wall and never gets stuck in one for good.
4. Off the road, between road and wall, the ground is rough: the car's top speed there is
   at most half of what it is on the road.
5. One stretch of the track has a ramp followed by a gap in the road. Gravity acts on the
   car. Taken at speed the car flies over the gap and lands on the far side; taken too
   slowly it drops into the gap. A car in the gap is put back on the road just before the
   ramp, standing still, after about one second.
6. At least six loose cones stand on the road. They are not walls: a car that hits one
   knocks it away, it tumbles and slides, and it stays where it comes to rest until the
   race is started again.
7. A race is three laps. A lap counts only when the car has passed every part of the loop
   in order; crossing the line backwards, or turning round after the start and crossing
   it again, does not count.
8. One other car, driven by the computer, races too. It follows the track, takes the
   ramp, and finishes three laps by itself in a time a careful player can beat. The two
   cars cannot pass through each other.
9. A race opens with a countdown `3`, `2`, `1`, `Go`. Neither car moves before `Go`.
10. During the race the screen shows the lap as `Lap 1/3`, the time of the race in
    seconds with tenths, the player's place as `1st` or `2nd`, and the car's speed.
11. When the player finishes the third lap a panel shows `Finished`, the place, the total
    time, and the time of each of the three laps. Enter goes back to the title.
12. The game opens on a title screen with the game's name and `Press Enter`. Enter starts
    a race.

## What "done" means

- Every file of the game is inside the folder `game/`.
- The game starts in the engine's ordinary way of running a game, with no error and no
  warning.
- Everything under "The game" holds for a person who plays with the arrow keys and Enter.
  Check as much of that as the engine lets you check without a person.

When done, list the files and say how the game is started.
