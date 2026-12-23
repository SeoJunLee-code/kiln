// What a checker works with: a game that is open, seen and steered. A check returns nothing when the request holds, and otherwise says what
// was seen instead. It is told neither which of the three ways the game came by nor anything the game says of itself.
import type { Picture } from '../../src/png.ts';
import { areaOf, of, patches, type Colour, type Patch } from './look.ts';
import type { Installed, Play } from './player.ts';

export interface Check { says: string; run(s: Stage): Promise<string | void> }
/** Thrown when the part a check is about was never reached. It counts as not kept, and is told apart in the record. */
export class Unreached extends Error {}

export class Stage {
  private play?: Play;
  private readonly game: Installed;
  /** Handed each picture that was looked at. */
  private readonly saw?: (p: Picture) => void;
  readonly errors: string[] = [];
  picture!: Picture;
  all: Patch[] = [];
  frames = 0;
  private readonly home: string;
  /** Frames more on the title before Enter: a second try at the very same moment would find a game that takes its chances from the clock as unlucky as the first. */
  private readonly late: number;
  constructor(game: Installed, home: string, saw?: (p: Picture) => void, late = 0) { this.game = game; this.home = home; this.saw = saw; this.late = late; }

  /** Open the game (again: as after closing it) and look. */
  async open(): Promise<void> { await this.close(); this.play = await this.game.open(this.home); this.frames = 0; await this.look(); }
  async close(): Promise<void> { if (this.play) { this.errors.push(...this.play.errors()); const p = this.play; this.play = undefined; await p.close(); } }
  async look(): Promise<Patch[]> { this.picture = await this.play!.shot(); this.saw?.(this.picture); return this.all = patches(this.picture); }
  async step(n: number): Promise<Patch[]> { await this.play!.step(n); this.frames += n; return this.look(); }
  /** Let time pass without looking. */
  async wait(n: number): Promise<void> { await this.play!.step(n); this.frames += n; }
  hold(key: string): Promise<void> { return this.play!.key(key, true); }
  letGo(key: string): Promise<void> { return this.play!.key(key, false); }
  async press(key: string, frames = 3): Promise<void> { await this.hold(key); await this.wait(frames); await this.letGo(key); await this.wait(1); }
  async click(x: number, y: number): Promise<void> { await this.play!.mouse(x, y); await this.wait(2); await this.play!.mouse(x, y, true); await this.wait(3); await this.play!.mouse(x, y, false); await this.wait(2); }
  /** Look every `every` frames until `when` holds, for at most `most` frames: whether it did. */
  async until(when: () => boolean, most: number, every = 6): Promise<boolean> { for (let n = 0; ; n += every) { if (when()) return true; if (n >= most) return false; await this.step(every); } }

  of(c: Colour): Patch[] { return of(this.all, c); }
  area(c: Colour): number { return areaOf(this.all, c); }
  /** A bar of the title or the end screen: at least 200 x 40, a few pixels forgiven. */
  bar(c: 'cyan' | 'magenta'): boolean { return this.of(c).some((p) => p.w >= 195 && p.h >= 37 && p.area >= 0.7 * p.w * p.h); }
  /** Past the title screen, into the game. */
  async start(): Promise<void> {
    if (!this.play) await this.open();
    if (!await this.until(() => this.bar('cyan'), 180)) throw new Unreached('no title screen with a cyan bar');
    if (this.late) await this.wait(this.late);
    await this.press('Enter');
    if (!await this.until(() => !this.bar('cyan'), 90)) throw new Unreached('Enter does not leave the title screen');
    await this.step(4);
  }
  /** What the bars and Enter must do in every game but its own rules: the title alone at first, and gone in the game. */
  async titled(): Promise<string | void> {
    await this.open();
    // Three seconds for what a game shows while it loads.
    if (!await this.until(() => this.bar('cyan'), 180)) return 'no cyan bar of 200 x 40 when the game opens';
    const others = [...new Set(this.all.filter((p) => p.colour !== 'cyan').map((p) => p.colour))];
    if (others.length) return `${others.join(', ')} on the title screen`;
    await this.wait(30); await this.look();
    if (!this.bar('cyan')) return 'the title screen goes away by itself';
    await this.press('Enter');
    if (!await this.until(() => !this.bar('cyan'), 90)) return 'Enter does not start the game';
    await this.step(4);
    if (this.bar('magenta')) return 'the end screen comes at once';
  }
}
/** Squares or bars of a colour with their middle inside a strip. */
export const inside = (all: Patch[], c: Colour, x0: number, y0: number, x1: number, y1: number): Patch[] => all.filter((p) => p.colour === c && p.cx >= x0 && p.cx <= x1 && p.cy >= y0 && p.cy <= y1).sort((a, b) => a.cx - b.cx);
