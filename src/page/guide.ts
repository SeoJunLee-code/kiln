// All an AI has to be told to make a game of one file: it is the description of the MCP tool (src/page/tool.ts), so it is there from the
// first request and no call is spent on reading it. Every word of it is paid for in each game: tests/page.test.ts holds its length.
export const GUIDE = `Kiln: a game is one JavaScript file, DIR/game.js. Each call writes it (code, or edits), plays it, runs its checks and answers with what is wrong, what no check would notice, and pictures. Send the game and its checks together in the first call, soon and short: the answer comes in seconds and tells more than thinking it all through before. Most games are 50 to 90 lines with their checks, without comments. Mend with edits. There is nothing else to read, and DIR/verify is written for you. Done: nothing WRONG, the pictures are what was asked for, and of what is NOT CHECKED nothing that the request speaks of; then say so in two sentences.

The engine calls these functions of yours, 60 steps a second:
step()  one step of the game while it is played. No dt.
draw()  paints the 960 x 540 view, cleared to black before.
title() over()  the first and the last page, painted each step; Enter goes on to the game by itself. Any function can be such a page: go('help'). go('back') returns; go('play') is a new game: the file runs again from its top, so \`let score = 0\` is all the setting up there is. localStorage outlives it.

You have (plain JS besides; no DOM, no imports, no timers):
on('left') held, hit('space') pressed in this step. Keys: left right up down space enter escape shift a..z 0..9. mouse.x .y .on .hit
rect(x,y,w,h,color,round) button(label,x,y,w,h,color)  x, y: the top left corner. A button, in pages only, is true when clicked
circle(x,y,r,color) text(s,x,y,size,color,align)  x, y: the middle (align 'left', 'right': x that edge). line(x1,y1,x2,y2,width,color) poly([[x,y],..],color); ctx is the canvas 2D context for the rest
hits(a,b) do {x,y,w,h} (corner) or {x,y,r} overlap. after(steps,fn). random(a,b) pick(list) shuffle(list) clamp(v,lo,hi) beep(freq,secs). page.name page.t (steps on it)
Physics: b = body({x,y, r | w,h | points:[[dx,dy],..] | line:[[x,y],..],thick, still, vx,vy, angle, spin, bounce, friction, density, drag, color}); x, y: its middle; it moves after each step(); read and write its fields; still: true stays or goes where you put it (points turn about x, y: set angle). b.hits: bodies touched in the last step. b.remove(). bodies: all. show(b) paints it. gravity(0,900)
3D, metres, x right, y up, z towards you, middles: camera(x,y,z, lookx,looky,lookz, fov) in draw() or a page makes it 3D, lit, with shadows; sky(color) box(x,y,z,w,h,d,color,rot) ball(x,y,z,r,color) tube(x,y,z,r,h,color,rot) lathe(x,y,z,[[r,y],..],color,rot); rot [rx,ry,rz] in radians, fov in degrees; what 2D paints lies over it. Bodies there have z, d, vz, r with h (a tube) or profile:[[r,y],..], and up (1 upright, 0 on its side).

Checks, at the end of the file, one for each sentence of the request, named in a few words, by what the player sees and does:
check('the lamp goes out when the oil is gone', p => { p.hold('space', 60); p.until(() => oil <= 0); p.eq(p.see(YELLOW).length, 0); p.says('Oil 0') })
Each begins on a new game (with "title" in its name: on the title). It reads and sets your variables. p.press(key,times) p.hold('left up', steps, or () => {..} to do meanwhile; that it is let go is seen in the step after) p.wait(steps) p.until(()=>..,most) p.click(x,y or spot) p.reopen() p.page
p.see(color,[x,y,w,h]) the patches of that colour (or nearly) on the screen from left to right, {x,y,w,h,cx,cy,n}, x, y the corner. p.speed(color,[x,y,w,h]) {x,y} of one, pixels a second, looked at for 6 to 30 steps. p.says(words) asks that they are on the screen. p.eq(is,should) p.near(is,should,by) p.ok(v)`;
