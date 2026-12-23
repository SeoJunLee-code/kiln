// What the checkers of bench/page/new look with: colours, words and places on the screen, never a variable of the game.
import { Player } from '../../../src/page/judge.ts';
import { SOLID } from '../../../src/page/pen.ts';
import type { Spot } from '../../../src/page/pen.ts';

export const R = '#FF2020', O = '#FF9020', Y = '#FFE020', G = '#20D040', C = '#20D0FF', B = '#3050FF', M = '#FF30D0', ALL = [R, O, Y, G, C, B, M];
export type Do = (p: Player) => void;
export const ok = (v: unknown, why: string): void => { if (!v) throw new Error(why); };
export const near = (a: number, b: number, by: number, what: string): void => ok(Math.abs(a - b) <= by, `${what}: ${Math.round(a * 100) / 100}, should be ${b} +- ${by}`);
export const one = (p: Player, c: string, what: string, area?: number[]): Spot => { const s = p.see(c, area); ok(s.length === 1, `${what}: ${s.length} patches of ${c}, should be one`); return s[0]; };
export const texts = (p: Player): Player['pen']['said'] => { p.screen(); return p.pen.read(); };
export const at = (p: Player, x: number, y: number): string => { const id = p.screen()[Math.round(y) * 960 + Math.round(x)]; return id >= SOLID ? p.kit.solids[id - SOLID].color : id ? p.pen.colors[id - 1] : '#000'; };
export const until = (p: Player, is: () => unknown, most: number, what: string): number => { for (let i = 0; i <= most; i++) { if (is()) return i; p.wait(1); } throw new Error(`${what}: not in ${most} steps`); };
export const num = (p: Player, area: number[]): number => { const t = texts(p).filter((s) => s.x >= area[0] && s.x < area[0] + area[2] && s.y >= area[1] && s.y < area[1] + area[3]).map((s) => /-?[\d,.]*\d/.exec(s.text)?.[0].replace(/,/g, '')).filter(Boolean); ok(t.length, `no number is shown in ${area}`); return Number(t[0]); };
export const over = (p: Player): boolean => p.see(M).some((s) => s.w >= 200 && s.h >= 40) && p.page !== 'title';
/** Kept by every request: the two bars, Enter on, nothing left of the last game. `end`: play until it is over. */
export const pages = (end: Do): [string, Do][] => [
  ['title: a cyan bar, no other colour', (p) => { p.reopen(); p.wait(2); ok(p.see(C).some((s) => s.w >= 200 && s.h >= 40), 'no cyan bar'); for (const c of ALL) if (c !== C) ok(!p.see(c).length, `${c} on the title`); }],
  ['no bar in the game, one at its end, Enter begins again', (p) => { ok(!p.see(M).some((s) => s.w >= 200 && s.h >= 40) && !p.see(C).some((s) => s.w >= 260), 'a bar in the game'); end(p); ok(over(p), 'no magenta bar at the end'); p.press('enter'); p.wait(2); ok(!over(p), 'Enter does not begin a new game'); }],
];
export const dist = (a: { x: number; y: number }, x: number, y: number): number => Math.hypot(a.x - x, a.y - y);
