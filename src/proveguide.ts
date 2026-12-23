// The guide's `prove` topic (src/guide.ts registers it): how a game-making agent judges its own
// game by the spec's checks before it says done, with the same tool an independent judge uses.
export const PROVE_TOPIC = {
  about: 'checks.ts: your game played by keys and mouse, judged by its screen',
  text: `checks.ts beside the scenes plays the game as a person does: keys and the mouse in, the SCREEN out
(960x540 pixels, origin top left). \`done\` runs it with everything else; alone, in 0.1 s:
  kiln prove DIR checks.ts [--rows 1,3]     a line a row: pass, fail, unknown, with why; exit 1
Write it with the game, a row for each thing asked for:
  const red = (s) => s.shapes().filter((i) => i.color === '#ff2020');
  export default (c) => {
    c.row(1, (p) => p.screen().has('Press Enter') ? p.pass('title') : p.fail(p.screen().read()));
    c.row(2, (p) => {                      // p: the program just opened, for each row
      p.tap('Enter').wait(0.5);            // 'Enter' ' ' 'ArrowUp' 'p'; the next scene is there after 0.1 s
      p.hold('ArrowRight', 1);
      const s = p.screen(), at = red(s)[0];
      return at && at.x > 500 && s.number(/Score (\\d+)/) === 0 ? p.pass() : p.fail(JSON.stringify(s.shapes()));
    });
  };
p: tap(key) hold(key, s) keyDown keyUp, click(x, y | item | 'Text') move(x, y) drag(points) mouseDown
mouseUp, wait(s) until((s) => bool, seconds) restart() (opened anew; saved values stay), pass(why) fail(why).
  p.search({ goal: (s) => s.has('Level 2'), keys: ['ArrowLeft', ' '], seconds: 60 }) finds a play:
  { found: a p or null, why }
s = p.screen(), as it is now (ask again after a wait):
  shapes()    what is drawn but words: { x, y, w, h, color '#rrggbb', kind, button?, depth? (3D) }
  read() all words; has(text|regex) text() all() number(regex); colorAt(x, y) at(x, y);
  buttons() with label; lattice() a board of cells; dominant() colour; moved(before) changes(before)
  heard: sounds started
A load: by a trigger or when shows its scene 0.6 s later, by a button 0.1 s. console.log prints.
Use only what a person sees: no component names, no imports. In 3D a colour is the lit one, and a
word behind a thing is not read. Look once all the same: a picture shows what no row asks.
--out DIR keeps each row's play, --replay DIR FILE plays one again. A judge's checks are files like it.`,
};
