// The guide's `prove` topic (src/guide.ts registers it): how a game-making agent judges its own
// game by the spec's checks before it says done, with the same tool an independent judge uses.
export const PROVE_TOPIC = {
  about: 'judge your game by its spec\'s screen checks before done: kiln prove',
  text: `A judge plays your game as a person: keys and the mouse in, the SCREEN out. State the
screen does not show does not count ("Paused" in a component but not drawn fails). Before
you say done, write the spec's checks ("do this, see that") as a check module and run them:
  kiln prove game/ checks.ts            one line a row: pass / fail / unknown, with why
  kiln prove game/ checks.ts --out ev/  each row's play as evidence; --replay game/ ev/row-3.json
A check module (TypeScript, its own file outside game/):
  export default (c) => {
    c.row(1, (p) => p.screen().has('Press Enter') ? p.pass('title') : p.fail(p.screen().read()));
    c.row(2, (p) => {
      p.tap('Enter').wait(1);                          // keys by browser name: 'Enter' ' ' 'ArrowUp'
      const s = p.screen();
      return (s.number(/Score\\s+(\\d+)/) ?? -1) === 0 ? p.pass('score 0') : p.fail(s.read());
    });
    c.row(3, (p) => {                                  // a play the engine finds for you
      p.tap('Enter');
      const r = p.search({ goal: (s) => s.has('Level 2'), keys: ['ArrowLeft', 'ArrowRight', ' '], seconds: 60, budget: 10 });
      return r.found ? r.found.pass('reached level 2') : p.fail(r.why);
    });
    c.human(9, 'how the music sounds');                // only a person can say
  };
p (a freshly started program each row): keyDown/keyUp/tap/hold(key), click(x, y | item | 'Text'),
move/drag (the page sends no pointer moves: a game cannot follow the pointer), wait(s),
until(see, s), watch(s, look), restart(), fork(), search({...}), pass/fail/unknown(why).
p.screen(): read() all visible text, text/has/all/number(regex), shapes(), at/colorAt(x, y),
buttons() with their labels, lattice() a board of cells, dominant() colour, moved(before),
changes(before), heard (sounds started). 960x540 pixels, origin top left; in 3D only pinned
text shows. Use only what a person sees: no entity or component names.
What the page does with keys: arrows, wasd, z, Space, x, Enter reach the game; P pauses the
page (the game is not told), R restarts the scene, M mutes; any other key reaches nothing (a
letter key the spec asks for needs a button with key=a|b|enter, or it cannot work). A click
reaches only buttons. Full reference: docs/PROVE-2026-12-09.ko.md section 1.`,
};
