import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { CHECKS_TOPIC } from './checksguide.ts';
import { PROVE_TOPIC } from './proveguide.ts';
import { schemaText } from './scene.ts';
import { registry } from './world.ts';
import { FIND_GUIDE } from './parts/findguide.ts';
import { EFFECTS_GUIDE, SHADER_GUIDE } from './shaderguide.ts';

/**
 * Parts of the manual that only some games need. The core guide names each topic and its
 * components in one line; `guide TOPIC` prints the rest. A component joins a topic through
 * the last argument of defineComponent.
 */
export const TOPICS: Record<string, { about: string; text: string }> = {
  find: { about: 'a sketch: the engine fills its holes', text: FIND_GUIDE },
  share: {
    about: 'a game as a link, or on a host',
    text: `kiln share DIR        prints a link that holds the whole game, packed after its #. The Kiln
                      site's player page opens it; the game is not uploaded anywhere.
It takes the first scene (kiln.json) and what it names: scenes, scripts, images, sounds,
models. A file only a script's computed name reaches is listed as left out: write its whole
name somewhere in the script.
At most 32000 characters, about 24 KB packed: most games of scenes, scripts and SVG. The last
line says which chats take a message that long (Discord 2000, Telegram 4096).
Too big, or --out DIR: a folder any static host serves, with the steps for GitHub Pages and
itch.io printed. kiln build DIR --out NAME.zip is itch.io's form. Kiln publishes nothing itself.
To make it smaller: SVG or tiles for PNG, no sound or a short one, .obj for .glb.

CHANGE A LINK'S GAME AND SEND IT AGAIN
kiln share LINK --out DIR   the game as a folder (LINK may be a .txt that holds it); nothing runs.
                            Change it, then kiln share DIR prints the new link.
On the page, Change opens the game's text: the game goes on as it is typed (the input so far runs
again) and the page's address becomes the new link. Text that does not load says why.

SAFETY
Opening a link and pressing Play runs the scripts of whoever made it. The page says so, waits
for Play, and runs the game in a frame with no origin: it reaches no cookies or storage of the
site, nor the page around it. It can still draw anything, keep the computer busy, and reach
other hosts over WebRTC (so it can learn your IP address and send out what you type in it).
Open links from people you know; type no password into a game. Outside the page there is no such
wall: check, run and play run a game's scripts on your machine, so read an opened link first.
In a link: save lasts until the page closes, files on other sites do not load, no network play.
Anyone with the link has the game's scenes and scripts, and it cannot be taken back: put no
keys or private text in one.
A link plays on the engine the site has that day, so a later Kiln may play it differently.

YOUR OWN PLAYER PAGE
kiln share --player DIR writes it (serve with Access-Control-Allow-Origin: *);
kiln share GAME --site ADDRESS makes links to it.`,
  },
  shapes: {
    about: 'slopes, circles, capsules, bouncing',
    text: `An outline that is not the box, for blocking, triggers and reach in x and y:
  round                  the circle inside the box; in a box that is not square a capsule
  poly 0,2,4,0,4,2       a polygon: corners x,y from pos, inside the box, no spaces
entity ramp              a slope up to the right, 4 across and 2 high
  pos 4 6
  box 4 2
  poly 0,2,4,0,4,2
  solid
A poly is the outline of a solid, a trigger, a mover (vel), a crate (push) or a rigid
body. It may bend inwards (an L, a U).
A moving solid of any outline pushes what is in its way, carries what stands on it.
rot or quat turns what is met: a box, a capsule, a poly's corners (about z). A mover keeps
its box unless it says poly turned. In 3D rot 20 axis=x: a ramp along z. Spinning, a box
sweeps and carries movers.
Walking a slope: body step=0.25 climbs slopes and ledges up to that high in a
tick, and going down slopes and ledges no deeper it stays on the ground (grounded stays 1).
Without step a slope stops a body like a wall. Where gravity does not pull along it, a mover
the keys walk (ctrl) goes on along a slanted wall; something round, round a corner too.
bounce 0.7 gives a mover back 0.7 of its speed off whatever stops it; bounce alone, all of it.
A box comes back along the axis it hit. Something round leaves at the true angle of the
corner, circle or slope it met. Landing slower than two
ticks of gravity, it stays down. round + bounce 0 rolls: off corners and circles, and down a
slope, faster every tick; friction 6 takes 6 a second off it, to rest where that is enough.
A rigid body has rigid bounce= friction= (guide physics).
check warns of a poly with no inside or out of its box (K338), bounce or friction
on a rigid (K339), a body without step at a slope (K340), a capsule or poly turned
not about z (K352) or spinning (K353). The 3D view draws round as a disc
and a poly as a prism.`,
  },
  platform: {
    about: 'one-way, layers, pause',
    text: `A one-way platform (Godot's one_way_collision): oneway on a solid, or oneway chars=- on
tiles (those characters, solid= or not), blocks only what comes down onto its top along
gravity. Jumping up through it, or walking along inside it, goes free.
entity ledge
  pos 4 6
  box 3 0.5
  solid
  oneway
A ctrl body standing on one-way solids alone drops through with down and up held (not off
one that sinks). One that moves (pace) lifts what stands on it but pushes nothing aside.
check warns of oneway on what is not solid, or on tiles with no chars (K369).
LAYERS (Godot's collision_layer and mask, Unity's matrix): a tag is the layer, and pass lists
who goes through whom (names, #tags); everything else blocks. For solids, tiles, movers, crates,
rigid bodies (up to 63 kinds of names and tags listed).
entity gate               ghosts go through it, all others are stopped
  pos 5 0
  box 1 4
  solid
  pass #ghost,hero
One side saying it is enough (or pass gate on the hero). To nav, what its walker passes is open
ground: a ghost's way leads through the gate, a guard's round it. A trigger still sees both.
Movers without solid never block each other: no pass. In a script: w.add(id, 'pass', { what: 'hero' }).

check warns of a name or #tag that nothing has (K386).
PAUSE (Godot's tree.paused): the action pause pauses the game (or, paused, goes on); resume
goes on. It is state: saved, hashed, replayed. Paused, the tick counts on but nothing moves
and no trigger, timer or script runs; only buttons, when and tallies answer.
entity esc
  button paused pause key=escape
entity resume             drawn, and heard, only while paused
  pin center
  box 4 1.2
  label Resume
  button resumed resume key=escape
  menu
check warns of a menu that nothing in the scene pauses (K370).`,
  },
  ground: {
    about: 'ice, trampolines',
    text: `surface on a solid, or on tiles (all solid ones, or chars=~ those), says how it feels:
entity rink                         entity mat
  pos 0 8                             pos 12 8
  box 10 1                            box 2 1
  solid                               solid
  surface friction=0.05               surface bounce=0.9
Without it: friction 0.5, bounce 0.
FRICTION. Two rigid things slide by the root of the product of theirs (rigid friction=, 0.5 unless
written): m. One at speed v slides v*v / (2*m*gravity) far. On 0.05 with 0.5, m is 0.158.
A ctrl body with gravity counts as 0.5: on friction below 0.5 it gains, turns and loses speed no
faster than a crate there slides to rest (at speed 6, gravity 20: 5.7 units to stop; and as far
to reach it). On 0 it cannot start or stop. In the air, or with a foot on other ground, the keys
hold it as ever. 0.5 and above are all the same to it.
It rides what moves under it (ice too), and does not slide down a slope by itself; a rigid does.
What has its speed set each tick (pace, nav, car, a script) keeps it. push crates do not slide.
BOUNCE. What hits it (rigid, or a mover) comes back with that share of its speed; of two bounces
the greater counts. A fall of 4 onto 0.9 rises 0.9 * 0.9 * 4 = 3.2. Slower than two ticks of
gravity it stays down. Every side of it bounces, but keys held against a wall win.
Up held as it lands: the hero leaves at its jump speed or its bounce, whichever is faster.
On a mover, bounce and friction are its own (guide shapes). A script may change a surface while
the game runs (w.get(id, 'surface').friction = 0.5: the ice melts), add one or drop it.
physics=rapier: once a scene has a surface, all its rigid friction goes by the root of the product;
and where chars= tiles meet others a rigid body is jolted (not on Box2D; on Box3D a slow one).
check warns of one that does nothing, and of who does not slide on it (K390).`,
  },
  cars: {
    about: 'driving, laps, a HUD',
    text: `car on a mover is driven: Up speeds up, Down brakes then reverses, Left/Right steer while
it moves. It slows by itself, keeps to top (off the #road: top*off), turns its rot (axis=y) and
its eye with it. Walls stop it and turn it aside; a rigid it meets (a cone) is knocked away.
entity player
  pos 4 -0.6 30
  box 1.2 0.6 1.2
  vel
  body step=0.3                     falls off a ramp's end, climbs a poly ramp
  car road=road low=3 back=spot     below y=3 a second: put back at the entity spot
  rot 0 axis=y
  eye 0 -2.5 5
  sprite color=dodgerblue
car top=9 path=7,10;14,7;36,7: the computer drives it through those points x,z in turn.
The road: entities tagged road, or a floor plan (tag road + tiles plane=xz, cells not '.').
dir: heading in degrees, 0 is -z, 90 is +x.
A race: an entity with race laps=3 gates=gate count=3 end=finish. Gates are entities tagged
gate, in name order (gate1 is the line); a lap counts only through all of them in order.
No car moves before Go; it emits go, lap (a: the car) and its end when the player finishes.
Not a rival's: expect event lap of player by 1200. solve FILE --out NAME.input drives the race.
Show values with label: {NAME.comp.field}, :1 one decimal, :th a place (1st):
entity hud
  pin top-left 0.3 0.3
  label Lap_{player.car.lap}/3_{race.race.time:1}_s_{player.car.place:th}_{player.car.speed:0}
entity call
  pin center
  label {race.race.call}             3, 2, 1, Go, then nothing
entity over
  when finish load:finished.kiln    keep race on both: there {race.race.times} {race.race.total:1}
Opened again it starts anew.`,
  },
  physics: {
    about: 'falling bodies',
    text: `3D: Box3D, 2D: Box2D (physics=rapier: Rapier). rigid + pos + box is a dynamic body.
Shape: rigid box|ball|capsule|cylinder|cone (box gives the size, radius w/2), or its poly. rigid hull:
the convex hull of its sprite mesh as drawn; rigid mesh: its triangles, standing still (a
bowl, terrain; add solid for movers, who meet its box). solid and tiles are fixed. Movers
(pos+vel+box, such as the ctrl character) stop at a body, shove it by their weight, and can
stand and ride on it. A body that hits a mover moves it by weight (a mover's: box volume; not on
Box2D yet), never through a solid.
pos, vel, quat of a rigid show the backend's, rounded. A script moves a body by writing
them: pos puts it somewhere, vel sets its speed, quat x y z w its turn, sx sy sz its spin.
Or add a push: w.add(id, 'impulse', { x, y, z });
with ox oy oz it lands off the centre and turns the body too. 3D only.
drive 30 on a rigid lets the arrow keys push it (plane=xz: up is -z); top=6 caps the speed.
rigid ... damp=0.1 spin=0.1 loses that share of speed and of turning each second.
ccd=1 for bullets. rot (spin= too) is its start. 2D (no eye): bodies stay on x/y.
A ramp: solid + rot 20 axis=x (or quat): all go on it as drawn.
A pile sags, a joint opens (test: sunk, loose): world substeps=8 (4-16; slower).
A physics scene saved as text mid-run does not go on exactly: rerun it.
Layers: pass, guide platform. Ice, trampolines: guide ground.
Joints: guide joints.`,
  },
  joints: {
    about: 'hinges, ropes, springs',
    text: `Joints: "joint KIND TO [x y z]" on a rigid ties it to another entity (rigid, solid or mover)
or to world. x y z is where it holds, from this centre, as placed at the start.
  joint hinge world 0 0.5 axis=z       a pendulum; min= max= limit the angle in degrees
  joint hinge frame -1 axis=y motor=90 power=50     motor: degrees/second, power: most torque
  joint slider world axis=x min=-2 max=2            slides along an axis (motor in units/second)
  joint ball link1 0 0.5               a chain link; joint fixed other welds two together
  joint rope world 0 3                 joint spring world 0 3 stiff=40 damp=2
rope, spring: from this centre to the other's (or, with world, this one's) moved by x y z;
length=0 is the distance at the start. A spring without stiff= (or 0)
takes 40 for each unit of mass of the heavier body, and without damp= 2. So what hangs on the
world, a solid or a held body no heavier than itself sinks gravity / 40 and swings about once a
second; on a heavier body it is held stiffer, and two that float swing faster. To take a spring
away, drop the joint.
Joined bodies do not collide with each other.
Scripts may change motor, power, min, max, break, or drop the component.
  joint ball world 0 -0.5 0 break=60 event=snapped    lets go when it holds more than 60
The load is what holds the body up: its mass times (change of speed - gravity) less contact
pushes (not friction), plus what joints tied to it hold. A 1x1x1 body of density 1 under
gravity 30 weighs 30; a jolt (taking the load at the start, a blow) weighs more for a tick.
Broken: the backend drops it, the component goes, the event (default snap; a b: this, other)
is emitted once, for when/tally.
Joints have no friction, but that a ball joint on Box3D stops a body's turning about its own
length in seconds, so that a doll comes to rest. On Rapier give a doll's parts rigid spin=0.5.`,
  },
  nav: {
    about: 'finding a way',
    text: `nav TO speed [reach] walks an entity with pos, box and vel to TO (a name or #tag, the
nearest one), around solid entities that stand still and solid tiles:
  entity wolf
    pos 1 1
    box 0.8 0.8
    vel
    nav hero 3 event=bitten     % emits bitten once it is within reach
reach: how near counts as there (centre to centre; 0: onto it). plane=xz: a 3D floor.
cell (1) is the grid of the search: set it to the tile size. 8 directions, corners are
not cut, the mover's own size counts. It re-plans at every cell, so moved targets and
opened doors are noticed. avoid=R (0.4 for a box of 0.8): it keeps a circle of radius R
clear of other nav movers, giving way half to one that avoids too and all to one that
does not (ORCA, 1 second ahead, the 10 nearest). With no way through it goes as close
as it can. Scripts retarget with w.get(id,'nav').to.
Side view (a body, gravity down y): it walks, falls off edges and, with jump=J (the
speed it leaves the ground at, as ctrl jump), jumps onto ledges and over gaps; it plans
over the cells it can stand in with arcs flown as the engine moves it.
mesh=1: a navigation mesh. Ways are cut straight (any angle, not 8 directions), and on a
3D floor under gravity (plane=xz, a body) it walks floors at any height: up stairs and
poly slopes as high as its body step, over bridges and under them. With pos and box:
navcost K: mesh walkers count its cells K times (3 kept off, 0.5 kept to, 0 never).
navlink TO [event] [oneway=1]: a mesh walker steps into it and is put at TO (teleports,
lifts, ladders): its way may go through it.`,
  },
  net: {
    about: 'online, local two',
    text: `Two on one keyboard: a script reads w.on('w') 's' 'a' 'd' for one, 'up' 'down' 'left' 'right' for the other.
W A S D walk as the arrows do in a game that asks for none of w s d; in one that does, a key asked for
by name (a button's key= too) is only that. Fire: 'space' and 'enter'; without 'space', Space is 'a'.
A NETWORK  world players=2 (to 64) and ctrl ... player=N, one entity per player:
  world players=2
  entity red
    ctrl 6 player=1
  entity blue
    ctrl 6 player=2
Input files name other players' actions 2:left, 3:a; scripts read w.on('left', 2). So run,
test and replay work on a network game without a network. Playing: open the game on each
machine with ?net (the relay of \`play\` itself) or ?net=ws://HOST:8787/relay after
"kiln relay"; &room=NAME separates games, &room=* takes any open room for as many players
(or makes one). The first to join is player 1. Sent: arrows, a, b, enter, taps, sliders, typing; not
other keys (a button key=c is) nor the mouse. Input files: 2:play tap. A name or a chat line each:
  entity name2
    pin left
    box 4 1
    field event=named       expect event named of name2 by 90
    for 2                   only player 2 sees it and types in it
 Lobby: GET /relay/rooms lists rooms as JSON
(room, players, joined, started). A tab whose connection drops comes back to its seat when
loaded again within 30 s: it replays the room's inputs from the start and catches up. While
a player is away the others play on and the relay says that player holds nothing; after
the grace time the game is over.
Peers send only inputs and roll back (src/net.ts), so scripts must keep what matters in the
world, never in variables: synctest finds what is not (it goes back and runs again). Authoritative server: "kiln relay --scene game.kiln" runs each room's
game itself at the world's rate and decides every tick; an input that comes after its tick
ran counts as nothing held, so a slow or absent player stalls nobody, and a page whose hash
differs, or that comes back, is given the server's state (with rigid bodies: its backend's decisions
from the start). Measured to 64 players (bench/NET.md). State is not hidden from a peer;
solve only presses for player 1.`,
  },
  view: {
    about: 'turning, animation',
    text: `Parents, animation and cameras change no collision; rot and quat do (a mover's
only with poly turned: guide shapes). A mover turned so meets everything as it stands
turned (a round, along its axis, as a 32-sided prism).
parent tank 0 -1 0 (no pos needed): a turret on tank, whose own rot turns it after
tank's turn. Gone with tank. Placed, not moved: no vel or body (K344).
2D shows rot about z only; 3D: guide 3d. Check with look.
Drawing order (2D): solids, the rest, what has vel, each as made; words last. sprite
layer=1: over all that; -1: under it and tiles.
Animation (2D): frames side by side in one image, looking right: sprite image=walk.png + anim 4.
anim 4 idle=1: frame 0 standing, 1..3 moving; from tick*fps/hz and the state; face mirrors it.
Clips: anim 32 cols=8 clips=idle:0-3,run:8-15@12,jump:16,hit:24;25>emit:bang!anim:,die:28*3!despawn-self
idle run jump fall (up down) follow the state; anim:NAME in an action shows another.
A*3: A held three steps; >ACTION: done as a frame shows; !: once, held, then ACTION.
Particles are only drawn (2D, 3D), never state: particles rate=20 angle=90 to=navy grow=0
(a drip), particles on=coin count=16 gravity=6 hit=0.5 image=spark.png add=1 (a burst that
bounces); on=EVENT: when the event names this entity (trigger or toucher), or nobody.`,
  },
  art: {
    about: 'a 2D look in a line',
    text: `entity look
  art hills               or forest city cave sea space dusk room
That one line gives a backdrop with depth that moves, ground with a surface, buttons, outlined
text, and things drawn as what their glyph says, breathing and looking where they go:
@ hero   ! foe   o coin   * gem   k key   + heart   F flag   E D door
^ spikes ~ liquid   # crate   = plank (a big solid: ground)
sprite ! crimson: a crimson foe. A size of your own: its box. Without a glyph: ctrl is a hero,
pace or nav a foe, push a crate, solid ground, trigger ... despawn-self a coin.
Colours: art hills sky=#f7b267 land=#7a4a2b lit=#ffd166 (lit: grass tops, windows, light).
image= is still drawn as the image; tiles paint=#:COLOR keeps the colour. Lay no background
box of your own. A title (the top label of the middle column) is drawn big; font 1.3 sets it.
It is drawn only: no tick, check or hash of the other entities changes. In 3D it styles what
is pinned and lays slabs on what stands still; the sky is sky (guide 3d).`,
  },
  sign: {
    about: 'words, pictures in 3D',
    text: `In a 3D scene (one with eye) these stand in the world: things before them hide them, and
far ones are smaller.
entity hero               label: over its box, facing the camera (a name, +100)
  label Kim_Lv.3
entity exit               flat=1: written on the front and back of its box, as rot turns it,
  pos 4 -3 -4.4           in as many lines as fit (_ is where one may end)
  box 3 1 0.1
  sprite color=navy
  label Exit yellow flat=1
entity tree               image: the picture in place of the box, facing the camera; anim plays
  box 2 3
  sprite image=tree.svg
entity poster             flat=1: on the front and back of its box: a thin box just before a wall
  pos -4 -3 -4.45
  box 2 2.8 0.05
  sprite image=poster.svg flat=1
Letters are 0.42 units high: font 1 under the label makes them 1 (guide menus). No light changes
words; pictures have the day's (sky light) and the lamps', and cast no shadow. Any script shows:
한글, 日本語, emoji. A score that floats up: label +100 gold, vel 0 -1 0, timer 1 up despawn-self.
Over everything, at one size: pin pos, an entity of its own that follows the thing:
entity life
  parent orc 0 -1.5 0     (or pos)
  pin pos                 gone while out of view; pin edge: held at the view's edge, on its side
  box 1.6 0.2             in screen units (guide ui); a label, a button to click, a meter
check says what nobody can see (K331): inside a wall, cut by one, behind a camera that stands
still, too small.`,
  },
  '3d': {
    about: 'lamps, sky, characters',
    text: `An entity with eye draws in 3D (look shows it). Words, pictures: guide sign.
sprite mesh=NAME.obj (.gltf, .glb): the box as that model; color=transparent: not drawn.
rot 20 axis=x|y|z (quat: a rigid body's, guide physics) turns the drawing,
solids and triggers; movers need poly turned (guide shapes).
Light it by the sky (light=1: day): without WebGPU no light, grading, fogheight or dof is
drawn. On top: light orange range=6 on what glows (32 nearest; sky lamps=300: 300).
Dusk (black there): light=0.3.
First person: eye 0 -0.6 0 on the player, inside its box (then not drawn; the view is level).
A script turns eye.turn (+: left); ahead is x -sin, z -cos (k.sinCos: guide script).
A character (glTF clips idle run jump):
entity hero
  pos 0 -1.6 0
  box 0.8 1.6 0.8
  vel
  body
  ctrl 5 11 xz
  eye 0 -9 6.5
  rot 0 axis=y
  face
  sprite mesh=hero.glb
  clip idle fade=0.2
face turns rot to vel (8 ways; 0: +z, 90: +x), sets the clip (idle=stand
renames), fading over 0.2 s.`,
  },
  shader: { about: 'your effects: water, outline, sky', text: SHADER_GUIDE },
  effects: { about: 'shaders to copy: outline, dissolve, flash, water, shake, sky', text: EFFECTS_GUIDE },
  levels: {
    about: 'kept across scenes',
    text: `A value that lasts is a component, and tally is the ready-made one:
entity score
  pos 7 0.9
  label Coins:_%          % shows n
  tally coin              +1 for every coin event; tally hit 3 -1 is three lives
  keep tally
Put the same entity, with the same keep line, in the scene that load: opens. There it
starts with the n it had when the first scene ended (the tick of the load event), not
with what its own file says. keep takes any components, a script's own too: keep tally,bag.
A scene run by itself starts from its file. test --follow carries values as the player
does, and both reach the same hash. Check a value with: expect at N score.tally.n == 2
global: the entity goes on into every later scene, whole (a hud, music).
save tally on=EVENT: written to disk at EVENT (default load); every scene with this
entity starts from it, also on a new start of the game.
stay on one entity: a load: of this scene later goes back to it as it was left.
One input for the whole game: a line scene NAME.kiln ends the part before it, and what
follows is played in NAME when the game loads it, ticks from 0 there. A scene line
before any input names the first scene. test START --input game.input --follow plays it
to the end; E K137 if a part's scene is not the one loaded, or parts are left over.
test DIR plays a NAME.CASE.input with such lines: the next part asks what was handed on.
play's copied input is in this form, and play --input replays it.`,
  },
  rules: {
    about: 'countdowns, restarts',
    text: `An event is a name. A trigger, a button, a timer or a tally emits one; a when acts on it.
Falling costs a life; three lives, then the game-over scene; 60 seconds a try:
entity pit
  pos -50 6 -50
  box 100 1 100
  trigger ball fell               the ball touched the pit
entity lives
  tally fell 3 -1 then=dead       n goes 3, 2, 1; reaching hit (0) emits dead
  keep tally
entity clock
  timer 60 fell                   60 seconds without a fall count as one
entity again
  when fell reset:all             all as the run of this scene began: the ball at its start,
                                  pickups back, the clock full, a score that counts coin as
                                  it came in. A tally that counts fell itself (lives) is left
entity over
  when dead load:gameover.kiln
reset:NAME or reset:#tag puts back only those (reset:ball: back to the start, nothing
else changes). emit:EVENT turns one event into another: when timeout emit:fell.
trigger #crate on exit=off    a plate: off as each crate leaves it (moved, despawned or put
                              elsewhere; not by reset:all). entity gate: when off ...
Actions join with +. Rules answer each other within the same tick. A label on the tally or
timer entity shows its number where it has %. Check them as anything else:
expect event dead by 900          expect at 300 lives.tally.n == 2
check and solve read these lines; what a script decides they cannot see.`,
  },
  ui: {
    about: 'buttons, screen layout',
    text: `pin puts an entity at a place on the screen instead of in the world; it needs no pos and
the camera does not move it. Its box and offsets are in screen units: 1 = a twelfth of the
shorter side of the view, so it fits a phone and a wide window alike.
entity start
  pin center              or top-left top top-right left right bottom-left bottom bottom-right
  box 4 1.2
  sprite color=teal
  label Start             drawn inside the box, because this is a button
  button start load:level1.kiln key=a
entity score
  pin top-right -0.3 0.3  no box: the text itself sits in the corner, 0.3 units in
  label Coins:_%
  tally coin
A click or tap on a button's box emits its event and does its action; key=a lets the a
key (Z, Space, a pad's A) press it too; key=c, key=escape, key=1: that key. A button with
pos instead of pin is in the world.
Grids, focus, sliders, text fields: guide menus. A press is input, so it is recorded and
replays headless. In an input file:
12 start tap              the button's entity name; the event comes in the next tick
solve taps buttons too, also ones a script spawns later. Check the picture with look.
In a 3D scene pinned entities (score, lives, a menu with key=enter) are drawn over the view;
unpinned buttons are not (guide sign).
MOUSE (2D, in a script): w.pointer is where it is, {x, y} in world units as fx (null before it
moves); w.on('mouse') while its button is down: hover, drag, the cell under it. A quick drag is
many cells on a tick later: take every cell between (templates/editor). Input file:
30 pointer 4.5 2      then  31 mouse down  ...  40 mouse up
2D sprite alpha=N: opacity in percent, which a tween eases: a black box pinned over
the view with tween sprite.alpha 100 0.3 on=EVENT is a fade to black. sprite
parallax=N: drawn moved by N% of the camera's motion (a far layer; 0 stays put).`,
  },
  menus: {
    about: 'layout, focus',
    text: `A grid lays out what is in it; only the grid has pin or pos. Grids nest.
entity menu
  pin center
  grid cols=1 show=3      a column, three rows shown at a time (a scroll bar)
  box 6 1
entity play
  in menu
  box 4 1.2
  label Play
  font 0.6 title.ttf      text size; the file is optional
  button play
  focus                   arrows move it, enter or a presses
entity vol
  in menu
  box 4 1.2
  label Volume:_%
  slider max=10 event=vol  click, drag, or left right with focus
entity name
  in menu
  box 4 1.2
  label your_name         shown while the field is empty
  field event=named max=12  focus it, type; enter emits named
A life bar: tally, box and meter max=5. A label without a box wraps with wrap 6.
Controls are lighter hovered, darker held, outlined with focus (theme: colours).
Focus, n, text are state: expect at 60 vol.slider.n == 3. Input file:
14 down down              moves the focus (tab: next, shift+tab back)
20 vol=7 tap              a drag; name=Ada tap: typing; menu=2 tap: scroll
A field: left right move its caret, with shift they select. More controls: guide widgets.`,
  },
  widgets: {
    about: 'tabs, lists, tweens',
    text: `Tabs show one page at a time; a page is any entity (a grid shows its cells with it).
entity tabs
  pin top
  box 8 1
  tabs event=tab          click, or left right
entity sound
  pin center
  grid
  page tabs Sound         its title on the tab
entity level
  pin bottom
  box 5 1
  list items=Easy|Hard|Mad event=level pop=1   drop-down; else rows
  label %                 the item picked
entity tree
  pin left
  box 4 3
  list items=Fruit|-Apple|-Pear|Veg   -item: a child; left right shut, open
entity panel
  pin right
  box 4 3
  sprite image=panel.png
  slice 12                corners of 12 pixels kept as they are
  tween pin.dx -3 0.5 out on=open  slides in when open is emitted
  tween pin.dy 1 0.2 event=in      then down (a chain)
entity link
  pin bottom-left
  label [b]More[/b]_[url=more]here[/url]
  rich event=link
Picked items, tabs, a tween's place are state: expect at 30 level.list.n == 2. Input file:
5 tabs=1 tap   9 level=2 tap   12 tree=~0 tap (toggles)   15 link=more tap
field edit=1: a click, Home, End place the caret (name@3 tap; shift selects), copy cut paste
(recorded as typing). lines=3 too: three lines, enter types one (| in text), up down move.`,
  },
  audio: {
    about: 'samples on events, music',
    text: `Without sound the browser player plays a short tone for every event. With it, only
what you list is heard:
entity audio
  sound coin:coin.wav,hit:hit.wav music=tune.ogg vol=0.8 mvol=0.4
EVENT:FILE plays the file each time that event is emitted (a trigger's event, a script's
w.emit, load). music loops. vol and mvol, 0..1, are the loudness of samples and of music.
No file needed: kit/NAME is made by the engine.
  sound coin:kit/coin,hurt:kit/hit,start:kit/start,win:kit/win music=kit/happy
sounds: coin gem jump land step hit shoot boom power door click start win lose
music:  calm happy chase night cave
Files are .wav, .mp3 or .ogg beside the scene. One sound line per scene; put it in every
scene that should sound (the music starts again in each).
After a file: @0.5 its volume, ^1.5 its pitch, ~0.1 a pitch spread (from the tick, the same
every replay), #ui a bus (buses=ui:0.5,voice:1), ! heard from where the event's entity is:
panned across the view and quieter out of it (silent a view's width away).
  sound jump:jump.wav,jump2:jump.wav^1.5,hit:hit.wav~0.1!,click:tick.wav#ui buses=ui:0.4
tracks=boss:boss.ogg,over:- changes the music on an event (- stops it), over fade=SECONDS,
which also fades the scene's music in. With any of these (or fade=0), the music fades out as
a scene is left and the next scene's music goes on where it was if it is the same file; a
game that names none of them ships without that code.
A browser gives no sound before the first key, tap or pad button, so the music starts
there. kit/ music brings a button that mutes, and stops in a hidden tab. Nothing in the game can read sound: headless runs and solve skip it, and
no expect can hear it. check warns about a missing file and an event nothing emits.`,
  },
  pad: {
    about: 'gamepads',
    text: `Without a pad line a pad works as the arrows and keys: the d-pad or left stick past half way,
A is a, B is b, Start is enter. With one, the pad is the game's to set:
entity hero
  pos 1 1
  box 1 1
  vel
  ctrl 4
  pad map=a:2,pause:9,restart:8 dead=0.25 rumble=hit:0.8:0.3,coin:0.2:0.05
map: ACTION:SOURCE pairs. An action is left right up down a b enter, a key (c, escape, 1, ...) or
mouse; pause, restart and mute press the page's buttons (never input). A source is button N
(standard layout: 0 A, 1 B, 2 X, 3 Y, 8 Back, 9 Start, 12-15 d-pad), +N or -N axis N past half
way, - nothing. What the map names keeps only what it gives; a button or axis way it uses is
taken from the standard action that had it (pause:9 takes Start from enter).
sx sy: the stick (axis N, -N turned round; sx:2,sy:3 is the right stick); lt rt: the triggers
(button N's value). dead: the stick's dead zone, round, and each trigger's (default 0.2).
The stick walks a ctrl of the same player at that share of its speed (along z with plane=xz;
under a jump it walks, and up past half way still jumps). Scripts read w.get(id, 'pad').sx sy
lt rt (fx, -1..1) and may set map, dead and rumble while the game runs.
rumble: EVENT:STRONG:SECONDS[:WEAK], strengths 0..1, played on the pad when the event is emitted.
player=2: the second pad, its actions 2:left ...; its stick walks ctrl player=2.
Input file: the page writes the stick and triggers, after the dead zone and to hundredths, when
they change:  12 pad 0.5 -0.25 0 1   (2:pad for player 2); headless runs replay them exactly.
check warns of a map, dead, rumble or player it cannot read (K350) and a rumble on an event
nothing emits (K351).`,
  },
  script: {
    about: 'the API of a use script',
    text: `export default (k) => {
  k.component('lamp', 'doc', [{ name: 'on', type: 'int', def: 0 }]);  // types: fx int str
  k.system((w) => {   // each tick, before moves
    for (const id of w.query('lamp', 'pos')) {   // ids
      const lamp = w.get(id, 'lamp');   // live: assign to its fields; copy: w.read(id, 'lamp')
    }
  });
  k.system((w) => {}, 'post');   // after triggers
};
WORLD (w)
query(...comps)  match(name or #tag)  ids.get(name)  names[id]
get(id, comp)  has(id, comp)  add(id, comp, {every field})  drop(id, comp)
spawn(name) -> id   as that prefab (coin, coin2...); else throws if taken
despawn(id)   emit(event, a, b) heard by expect, tally, sound
ray(from, to) what is between: guide rays
on(name) held: an action, a key ('p' '1') 'mouse'; wasd: guide net  pointer {x,y} fx|null
rand() uint32  tick  hz  gx gy gz  events: {tick, name, a, b}[]
VALUES  pos vel are {x, y, z}, box {w, h, d}; tag is {name}. type fx is fixed-point: 1 unit = k.ONE.
k.fx(1.5), k.mul(a, b), k.div(a, b), k.fmtFx(v) text, k.tickShare(perSecond, w.tick, w.hz)
const [sin, cos] = k.sinCos(deg)   all fx; guide 3d
RULES  no floats, Math.sin, Math.random, Date; state in components, not variables.
rand() begins alike each time a scene opens: for another deal mix in w.tick of the key that starts it,
or a saved count of games (guide levels).
console.log shows in the reply.
IDIOMS  a runner; entities game (game), hud (pos label), hero (pos box), #rock (pos box vel)
export default (k) => {
  k.component('game', 'run state', ['mode', 'was', 'score'].map((name) => ({ name, type: 'int', def: 0 })));
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const press = w.on('a') && !g.was;   // new press
    g.was = w.on('a') ? 1 : 0;
    if (press && g.mode !== 1) { g.mode = 1; g.score = 0; }   // mode: 0 title, 1 play, 2 over
    const hp = w.get(w.ids.get('hero'), 'pos'), hb = w.get(w.ids.get('hero'), 'box');
    for (const id of w.match('#rock')) {  // a pool
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      w.get(id, 'vel').x = g.mode === 1 ? k.fx(-6) : 0;
      if (p.x < k.fx(-2)) { p.x = k.fx(20); p.y = w.rand() % k.fx(8); g.score += 1; }
      if (g.mode === 1 && p.x < hp.x + hb.w && hp.x < p.x + b.w && p.y < hp.y + hb.h && hp.y < p.y + b.h) g.mode = 2;
    }
    w.get(w.ids.get('hud'), 'label').text = ['press_a', 'score_' + g.score, 'over_' + g.score][g.mode];
  });
};
UNITS  Math.trunc(v / k.ONE): whole units. k.mul(v, k.fx(0.9)): 90%.
TRY  kiln try S --at 60 --code JS runs code in tick 60: its value, what it changed, the expects after.`,
  },
  rays: {
    about: 'what is between',
    text: `w.ray(from, to, { pass, also }) in a script: the nearest thing that blocks between two places,
or null. from, to: an entity's id (its middle) or [x, y, z] in fixed-point; in 2D [x, y].
Solids, solid tiles and rigid bodies block, by their outline as it stands turned. Movers do not:
  also: '#foe'       meets these besides (names, #tags, joined by commas)
  pass: '#glass,me'  goes through these, as the component pass (guide platform)
Never met: from and to themselves, what from has pass for, a thing the ray begins in.
It gives { id, x, y, z, nx, ny, nz, dist }, fixed-point: what (of tiles, the map), where, which
way its side faces there (1 long), how far. As near: the lower id.
A guard sees the hero          if (!w.ray(guard, hero)) ...
A ledge ahead (feet at y, front at x)   if (!w.ray([x, y, z], [x, y + k.fx(1), z])) turn round
A laser                        const hit = w.ray([x, y, z], [x + k.fx(20), y, z], { also: '#foe' });
                               if (hit && w.match('#foe').includes(hit.id)) w.despawn(hit.id)
A camera kept before walls     const h = w.ray(hero, [cx, cy, cz]); if (h) put it at h.x h.y h.z
In k.system(fn) it sees where the last tick left everything (and what scripts moved since); in
k.system(fn, 'post') where this tick did, rigid bodies too.
Cast all rays, then move things: after a pos is written the next ray sorts every solid anew.
A rigid hull or mesh in its way stops the run (K142), for now: name it in pass.
BLOCKED (Godot's is_on_wall, get_slide_collision): the word blocked on a mover (vel, box, not solid).
Each tick the engine writes who stopped it on each side: left right up down (y) back (-z) front (+z).
  expect at 60 hero.blocked.right == wall      of tiles, the map's name; of several, the lowest id's
  expect at 90 hero.blocked.right == none      nothing stops it there
  if (w.get(hero, 'blocked').left) ...         '' while nothing stops that side
A side counts only in a tick the mover goes that way: beside a wall, not walking into it, left and
right are empty; gravity keeps down filled on the ground. A crate it pushes counts, and a rigid body that
stops it does; blocked on a rigid body itself stops the run (K143), for now.`,
  },
  import: {
    about: 'a project from another engine (Godot 4), a 3D part',
    text: `A 3D part: check part.glb (.gltf .obj): the glTF spec (K377 error, K378 warning; npm ci --prefix
tools/gltf-validator) and the shape: hole K371, edge of 3+ faces K372, no-area
face K373, face turned K374, pieces K375, inside out K376; a mesh line of sizes; a budget line
(over 100000 triangles K380, over 8 MB once drawn K381); collider box|hull: the rigid shape to give it.
One on another site: mesh=https://.../NAME.glb, the address written whole, in the scene or a script
(a build looks for it); that site must let others read it (CORS).
CLI: node src/cli.ts import SRC --out DIR reads a Godot 4 project (project.godot, .tscn, .tres)
and writes a scene per .tscn, its images, a stub NAME.ts per script and IMPORT.md: every node and
value, moved, close (how it differs) or not moved (why). It runs check on DIR.
--px N: source pixels per cell (default: the tile size, else 16). --json: the report as JSON.
Comes over: bodies (solid, vel, body), shapes (box round poly), Sprite2D, tile maps (tiles, each
tile cut out of its atlas), Camera2D, Label, groups (tag). Scripts never: they are ported by hand.
PORTING A SCRIPT  the stub lists its nodes, the values set on them, its signals, then the original.
  _physics_process(delta)            k.system((w) => {...}): every tick (1/hz seconds)
  CharacterBody2D + move_and_slide   often no script: ctrl speed jump=N and body (step=)
  Input.is_action_pressed("jump")    w.on('up'): IMPORT.md maps each action to a Kiln one
  velocity, position (pixels)        vel in units/second, pos the corner (not the centre); /px
  body_exited                        exit=EVENT on that trigger
  body_entered -> _on_x              the import made a trigger that emits _on_x: read w.events,
                                     or give it action=despawn-self, or count it with tally
  queue_free()                       w.despawn(id)
  @export var speed = 150            a component field (k.component) or a constant
  change_scene_to_file("b.tscn")     trigger action=load:b.kiln
  Timer                              rules timer (guide rules)
  randf(), floats                    w.rand(), k.fx: no floats in the simulation
Drop what a component does already (gravity, walking, jumping, despawning): solve sees components.
Then expect lines for the goal, test, solve (guide).`,
  },
  prove: PROVE_TOPIC,
  checks: CHECKS_TOPIC,
};

/** One part of the manual. Its component list is generated from the registry. */
export function topicText(topic: string): string {
  const t = TOPICS[topic];
  const comps = schemaText(topic);
  return `KILN GUIDE: ${topic}  (${t.about})
${t.text}
${comps.trim() && `
COMPONENTS
${comps}`}`;
}

/** The lines of the core guide that say what else there is to read. */
function topicIndex(): string {
  return Object.entries(TOPICS).flatMap(([name, t]) => {
    const comps = [...registry.values()].filter((c) => c.topic === name).map((c) => c.name).join(' ');
    const named = `${name === 'net' ? `world players=N${comps && ' '}` : name === 'find' ? 'kiln find SKETCH' : name === 'rays' ? 'w.ray ' : ''}${comps}`;
    return named ? [`${name}: ${named}  -- ${t.about}`] : [];
  }).join('\n');
}

/**
 * The core manual, sized to be read by an agent in one call. The component list is
 * generated from the registry, so it cannot drift from the code. A test keeps it short.
 */
export function guideText(): string {
  return `KILN GUIDE
A scene is a text file, NAME.kiln, run headless: same scene + same input, same result.
This page is enough for most 2D games. Write the whole game with the first apply, then mend.
new DIR --from NAME (MCP from=) first when near: platformer, runner, race, editor

SCENE
world hz=60 gravity=X,Y[,Z] [seed=N] [players=N]  optional
entity NAME      then components, indented 2 spaces
  COMPONENT value value name=value  positional or by name; [x=..]: optional
prefab NAME      components, for w.spawn, tiles spawn= or like NAME
use ./file.ts    a script (SCRIPTS)
expect ...       a check (EXPECT)
# comment
A game is its folder; kiln.json {"start":"title.kiln"} names its first scene (play DIR).
Units: 1 = one cell. y grows DOWN (up = smaller y). z: depth, 3D only.

COMPONENTS
${schemaText('').trimEnd()}

SCREEN
2D shows the whole level, or what a camera says: on an entity at 480 270, camera 960 540
makes a unit a pixel of a 960 x 540 view (x 0 to 960, y 0 to 540). Drawn in this order:
solids, the rest, what has vel, each as made, words last; sprite layer=1 over all that.
A label shows {who.comp.field}; Coins:_% the n of a tally on it. pin needs no pos.
Title, game and end, a scene each; Enter goes on:
entity start               in title.kiln, and in over.kiln
  pin center 0 1
  box 5 1.2
  sprite color=teal
  label Enter
  button start load:game.kiln key=enter
entity lives               in game.kiln; dead may come from a trigger or w.emit too
  pin top-left 1 1
  label Lives_%
  tally hurt 3 -1 then=dead
entity over
  when dead load:over.kiln
Or one scene, and a script with a mode (SCRIPTS). reset:all as an action begins the scene anew.

TILES  rows under the tiles line, 4 spaces in, a character a cell, '.' empty
entity map
  pos 0 0
  tiles spawn=@:hero,o:coin
    #####
    #@.o#
    #####
One spawned prefab keeps its name (hero); more are coin1, coin2: use a #tag.

SCRIPTS  for rules components cannot say: use ./file.ts
${TOPICS.script.text}

EXPECT  A, B: entity names or #tags; N: a tick
expect reach A B by N   A overlaps B by N
expect never A B        A never overlaps B
expect gone A by N      A (every #tag) was despawned
expect event NAME by N  NAME emitted; NAME of WHO: by WHO
expect count NAME OP VALUE at N   how many by N
expect at N A.comp.field OP VALUE  OP: < <= > >= == !=; text: == "Game Over"; A.pos.x - B.pos.x == 8
# check 5  above expects: check 5 of SPEC.md or CHECKS.md (guide checks)

checks.ts beside the scenes  what a person sees, played by keys; done runs it. More: guide prove
export default (c) => { c.row(1, (p) => {
  p.tap('Enter').wait(0.5).hold('ArrowRight', 1);  const s = p.screen();   // 960x540 pixels
  return s.has('Score 0') && s.shapes().some((i) => i.color === '#ff2020' && i.x > 500) ? p.pass() : p.fail(s.read());
}); };

INPUT  one per line: TICK ACTION down|up  actions: left right up down a b enter; keys by name
       (c..z 0..9 escape space tab shift minus plus); mouse; TICK pointer X Y; ui: TICK NAME tap
NAME.input is played by test; NAME.CASE.input is another play, with expects of its own in it.

COMMANDS  (CLI: node src/cli.ts CMD SCENE [options]; MCP: tool kiln, cmd=CMD)
apply  ONE call per change (MCP): files=[{path,content}], edits=[{path,old,new}] (exact, once), then check + test of folder file=
check  validate (a folder: every scene); --edition lite: only what runs anywhere
test   judge expects. --follow: into the scene a load: opens (guide levels). --before REV|OLD.kiln (also run): first tick it differs
run    no judging; --ticks N
look   what the player sees in a window of 960x540 (--size WxH): --tick N --input FILE. MCP detail=low (half size; then changes only) | full | x,y,w,h | text (no browser)
solve  find an input meeting reach/gone/event, keeping never; --out FILE; --budget S (45); --input FILE: go on from it
done   check, expects, test, loads, play-through, checks.ts
play   (CLI) in a browser
test/run/apply take --view (ASCII), --top (3D floor plan), --observe (positions),
--events, --watch ball.pos,lives.tally.n [--at 0,60].
--set "120 ball vel y=-3" (test/run): values at a tick; --save keeps them
Rarer:
schema components (COMP, COMP.a,b: just those)
tune   S ball.vel.y --min 0 --max 9: value passing every expect; --write
vary   S --set foe.pace.speed=2,3 [--solve]: a table of outcomes
diff   --against B.input|B.kiln|REV: first tick two runs part
prove  DIR checks.ts alone
map    what uses what; --focus NAME
fuzz   random keys, mouse (--runs N --seed S): throws, escapes, broken nevers
profile ms per tick stage; --trace FILE
synctest go back, run again: state a rollback loses
try    S --at 60 --code JS: code in that tick

OUTPUT
ok ... / fail ... the last line
pass|FAIL file:line EXPECT -- what happened
E CODE file:line message (hint: ...) all at once: fix all
fix {"edits":[..]}  sure fixes: give them to apply as is
W CODE file message  runs, but a part does nothing

WORKFLOW  (guide recipes: tested games to copy)
1. apply everything at once: scenes, scripts, expects that say what "working" means, an input
   for each scene that waits for a key. Fix what it reports before opening a picture.
2. A level: solve (apply solve=true writes NAME.input). A failure names the open goal, draws
   the furthest try: fix the level there.
3. done, then look at each scene once; stop when both are right.

MORE  only for what is not above: \`guide TOPIC\` (MCP: topic=a,b,c at once)
${topicIndex()}
build runs scripts too (physics backend): build only games you trust.
`;
}

/** One section of the core guide, by the capitals it starts with. */
export function section(name: string): string {
  const lines = guideText().split('\n'), from = lines.findIndex((l) => new RegExp(`^${name}\\b`).test(l)), to = lines.findIndex((l, i) => i > from && !lines[i - 1] && /^[A-Z]{4}/.test(l));
  return lines.slice(from, to < 0 ? undefined : to).join('\n').trimEnd();
}

/**
 * What an agent calls a part of the manual that has another name, and what answers it: a section of the core guide (in
 * capitals) or a topic. The first line was asked for in recorded runs, all of them refused then (expect 5 times, test 3,
 * input 2, and scene, start, entry, solve, camera, car, race once: docs/EXP-ENGINEWASTE-2026-12-23.ko.md); who asked for expect or
 * test asked for `checks` next, so they get it at once. A component's name (camera, race) needs no line here, nor does a command's (solve).
 */
const CHECKS = ['EXPECT', 'INPUT', 'checks'];
const ALSO: Record<string, string[]> = {
  expect: CHECKS, test: CHECKS, input: ['INPUT'], scene: ['SCENE'], start: ['SCENE'], entry: ['SCENE'],
  testing: CHECKS, assert: CHECKS, check: ['checks'], key: ['INPUT'], keyboard: ['INPUT'], mouse: ['INPUT'], pointer: ['INPUT'], tap: ['INPUT'],
  world: ['SCENE'], entity: ['SCENE'], prefab: ['SCENE'], syntax: ['SCENE'], format: ['SCENE'], tile: ['TILES'], tilemap: ['TILES'],
  component: ['COMPONENTS'], command: ['COMMANDS'], cli: ['COMMANDS'], output: ['OUTPUT'], error: ['OUTPUT'], workflow: ['WORKFLOW'],
  camera: ['SCREEN'], pin: ['SCREEN'], label: ['SCREEN'], title: ['SCREEN'], menu: ['SCREEN'], pixel: ['SCREEN'], button: ['SCREEN', 'ui'], timer: ['rules'], when: ['rules'],
  music: ['audio'], hud: ['SCREEN'], text: ['SCREEN'], gamepad: ['pad'], controller: ['pad'], collision: ['shapes'], slope: ['shapes'], jump: ['platform'], platformer: ['platform'],
  multiplayer: ['net'], network: ['net'], online: ['net'], pathfinding: ['nav'], ai: ['nav'], raycast: ['rays'], model: ['3d'], mesh: ['3d'], firstperson: ['3d'], layer: ['view'], order: ['view'], sin: ['script'], cos: ['script'], sincos: ['script'], lighting: ['3d'],
  api: ['script'], code: ['script'], ts: ['script'], typescript: ['script'], image: ['art'], svg: ['art'], recipe: ['recipes'], example: ['recipes'], proof: ['prove'],
};

/** The parts of the manual `topic` means when no topic has that name, by the names `guide` answers to; undefined when it means none. */
export function meantTopic(topic: string): string[] | undefined {
  const name = topic.trim().toLowerCase().replace(/^(guide|kiln)[ /]/, ''), names = [name, name.replace(/s$/, ''), `${name}s`];
  for (const n of names) {
    if (Object.hasOwn(TOPICS, n) || n === 'recipes') return [n];
    if (Object.hasOwn(ALSO, n)) return ALSO[n];
    const def = registry.get(n);
    if (def) return [def.topic ?? 'COMPONENTS'];
  }
  return new RegExp(`^${name.replace(/\W/g, '.')} `, 'm').test(section('COMMANDS')) ? ['COMMANDS'] : undefined;
}

/** Those parts as one text; the first line says what was read as what. */
export const partsText = (topic: string, parts: string[]): string =>
  `(no topic '${topic}': this is ${parts.map((p) => (/[A-Z]{4}/.test(p) ? `${p} of the guide` : `guide ${p}`)).join(', ')})\n${parts.map((p) => (p === 'recipes' ? recipesText() : /[A-Z]{4}/.test(p) ? `${section(p)}\n` : topicText(p))).join('\n')}`;

/** The engine's examples folder: every scene in it passes its checks in CI (examples/HASHES, images). */
const EXAMPLES = new URL('../examples/', import.meta.url);
/** Components every game has; a recipe is listed by what it uses beyond these. */
const PLAIN = new Set(['pos', 'box', 'vel', 'sprite', 'solid', 'label', 'world', 'tag']);

/** `guide recipes`: the examples as games to start from, one line each. */
export function recipesText(): string {
  let names: string[];
  try { names = readdirSync(EXAMPLES).filter((f) => f.endsWith('.kiln')).sort(); } catch { names = []; }
  if (!names.length) return 'E K001 this copy of the engine has no examples folder, so no recipes\nfail\n';
  const lines = names.map((f) => {
    const text = readFileSync(new URL(f, EXAMPLES), 'utf8');
    const about = text.split('\n').filter((l) => l.startsWith('#')).map((l) => l.slice(1).trim()).join(' ');
    const sentence = /^.*?[.!?](?=\s|$)/.exec(about)?.[0] ?? about;
    const first = sentence.length > 80 ? `${sentence.slice(0, 77)}...` : sentence;
    const used = [...new Set([...text.matchAll(/^ {2}([a-z]\w*)/gm)].map((m) => m[1]))].filter((c) => registry.has(c) && !PLAIN.has(c));
    const marks = [/^\s+eye\b/m.test(text) ? '3D' : '', /^use /m.test(text) ? 'script' : ''].filter(Boolean);
    return `${f.replace(/\.kiln$/, '').padEnd(10)} ${first}  [${used.join(' ')}]${marks.length ? ` ${marks.join(' ')}` : ''}`;
  });
  return `KILN RECIPES  games that pass their checks in the engine's CI; copy and change one
guide recipes/NAME prints its scene and scripts. Each has an input that solve found or a person recorded.
${lines.join('\n')}
`;
}

/** `guide recipes/NAME`: one example's scene and the scripts it uses. */
export function recipeText(name: string): string | null {
  if (!/^[\w-]+$/.test(name)) return null;
  const at = new URL(`${name}.kiln`, EXAMPLES);
  if (!existsSync(at)) return null;
  const text = readFileSync(at, 'utf8');
  const scripts = [...text.matchAll(/^use\s+\.\/(\S+)/gm)].map((m) => `--- ${m[1]}\n${readFileSync(new URL(m[1], EXAMPLES), 'utf8').trimEnd()}`);
  const input = new URL(`${name}.input`, EXAMPLES);
  const steps = existsSync(input) ? readFileSync(input, 'utf8').trim().split('\n').length : 0;
  // Rapier is not in the package: the physics that comes with Kiln plays these scenes too.
  return `--- ${name}.kiln\n${text.replace(/^(world .*) physics=rapier\b/m, '$1').trimEnd()}\n${scripts.join('\n')}${scripts.length ? '\n' : ''}--- (${name}.input: ${steps} lines; its own files may name images, meshes or sounds you have to make)\n`;
}
