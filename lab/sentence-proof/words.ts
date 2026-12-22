// The function words both readings leave out (reading/function-words.json is the shared list; this
// file reads that list and nothing else of the reading).
import { readFileSync } from 'node:fs';
const FW = JSON.parse(readFileSync(new URL('./reading/function-words.json', import.meta.url), 'utf8')) as { ko: { particles: string[]; words: string[] }; en: { words: string[] } };
/** Does the word say nothing of its own about a game? A Korean word is tried again without its particles. */
export function isFunction(w: string): boolean {
  if (FW.en.words.includes(w) || FW.ko.words.includes(w)) return true;
  for (let x = w; ;) {
    const j = FW.ko.particles.filter((k) => x.endsWith(k) && (x.length - k.length >= 2 || FW.ko.words.includes(x.slice(0, -k.length)))).sort((a, b) => b.length - a.length)[0];
    if (!j) return false;
    x = x.slice(0, -j.length);
    if (FW.ko.words.includes(x)) return true;
  }
}
