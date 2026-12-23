// All an AI has to be told to make a game of one file: it is the description of the MCP tool (src/page/tool.ts), so it is there from the
// first request and no call is spent on reading it. Every word of it is paid for in each game: tests/page.test.ts holds its length, and plays
// the game that stands in it.
export const GUIDE = `Kiln: a game is one JavaScript file, DIR/game.js. Each call writes it (code, or edits), plays it, runs its checks and answers with what is wrong, what no check would notice, and pictures. Send the game and its checks together in the first call, soon and short: the answer comes in seconds and tells more than thinking it all through before. Mend with edits. There is nothing else to read, and DIR/verify is written for you. Done: nothing WRONG, the pictures are what was asked for, and of what is NOT CHECKED nothing that the request speaks of; then say so in two sentences.

A whole game, as short as yours should be written:
const OIL = '#d8a020', LAMP = '#f4f0c0'
let oil = 600, score = 0, lit = false
const back = () => { sky('#1c2436'); rect(0, 420, 960, 120, '#10141d') }
function step() { lit = on('space'); if (lit) { oil--; score++ } if (!oil) go('over') }
function draw() { back(); if (lit) circle(480, 300, 30, LAMP); rect(40, 500, oil / 3, 16, OIL); text('Score ' + score, 940, 30, 24, '#fff', 'right') }
function title() { back(); card('Lamp Keeper', OIL, 'Hold Space: light') }
function over() { back(); card('Out of oil', OIL, 'Score ' + score, 'Best ' + record(score)) }
check('title', p => { p.one(OIL, { w: 340 }); p.none(LAMP); p.press('enter'); p.none(LAMP); p.says('Score 0') })
check('the lamp burns oil while Space is held', p => { p.hold('space', () => { p.wait(60); p.one(LAMP, { w: 60, cx: 480 }) }); p.one(OIL, { x: 40, w: 180 }); p.wait(1); p.none(LAMP) })
check('no oil, no game', p => { oil = 2; p.hold('space', 3); p.eq(p.page, 'over'); p.says('Best 2') })

step() runs 60 times a second while it is played, no dt; draw() paints the 960 x 540 view, black before. title() and over() are painted each step; Enter goes on by itself, and a new game runs the file again from its top. Any function can be a page: go('help'), go('back'), go('play') a new game.
card(name, color, ...lines): name, a bar 340 x 44 ('' for none), lines, "Enter: start". record(v) keeps the highest for ever (record(v, true) the lowest) and returns it, record() only reads; localStorage for more.

You have (plain JS besides; no DOM, imports, timers):
on('left') held, hit('space') pressed in this step. Keys: left right up down space enter escape shift a..z 0..9. mouse.x .y .on .hit
sky(color) a backdrop, softly lit. rect(x,y,w,h,color,round) button(label,x,y,w,h,color)  x, y: the top left corner. A button, in pages only, is true when clicked
circle(x,y,r,color) text(s,x,y,size,color,align)  x, y: the middle ('left', 'right': that edge). line(x1,y1,x2,y2,width,color) poly([[x,y],..],color); ctx: the canvas 2D context
hits(a,b) do {x,y,w,h} (corner) or {x,y,r} overlap. after(steps,fn) random(a,b) pick(list) shuffle(list) clamp(v,lo,hi) beep(freq,secs) page.name page.t (steps on it)
Physics: b = body({x,y, r | w,h | points:[[dx,dy],..] | line:[[x,y],..],thick, still, vx,vy, angle, spin, bounce, friction, density, drag, color}); x, y: its middle; it moves after each step(); read and write its fields; still: true stays or goes where you put it (points turn about x, y: set angle). b.hits: bodies touched in the last step. b.remove() bodies: all. show(b) gravity(0,900)
3D, metres, x right, y up, z towards you, middles: camera(x,y,z, lookx,looky,lookz, fov) in draw() or a page makes it 3D, lit, with shadows; sky(color) box(x,y,z,w,h,d,color,rot) ball(x,y,z,r,color) tube(x,y,z,r,h,color,rot) lathe(x,y,z,[[r,y],..],color,rot); rot [rx,ry,rz] in radians, fov in degrees; 2D lies over it. Bodies have z, d, vz, r with h (a tube) or profile:[[r,y],..], and up (1 upright, 0 on its side).

Checks: one for each sentence of the request, by what the player sees and does. Each begins on a new game ("title" in its name: on the title), reads and sets your variables. p.press(key,times) p.hold('left up', steps or fn) p.wait(steps) p.until(()=>..,most) p.click(x,y or spot) p.reopen()
p.see(color,[x,y,w,h]) its patches from left to right, {x,y,w,h,cx,cy,n}, x, y the corner. p.one(color, {field: value or [least, most]}, by = 2, area) asks that there is just one and so, and returns it. p.speed(color,area) {x,y} of one, pixels a second. p.says(words) p.eq(is,should) p.near(is,should,by) p.ok(v)`;
