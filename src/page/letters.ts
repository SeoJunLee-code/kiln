// The two faces a game of one file writes with (web/fonts), and how wide each of their letters is: known here too, where there is no browser.
export const BIG = 'Kiln Big', TEXT = 'Kiln Text';
/** From the space to the tilde, in hundredths of the size. */
const WIDE = { [BIG]: '20 28 35 62 44 77 60 17 31 31 36 44 21 33 22 41 45 28 44 44 48 44 44 41 44 43 27 23 44 44 44 44 76 48 47 46 48 44 42 47 48 23 45 49 43 55 51 47 46 46 47 44 47 48 49 69 47 47 41 34 41 34 42 42 22 45 44 43 44 44 30 44 45 22 22 45 21 67 45 44 45 45 32 41 29 45 44 61 44 42 37 34 19 34 49'.split(' ').map(Number), [TEXT]: '20 30 31 64 50 80 63 15 30 30 38 46 23 36 24 42 51 31 49 48 52 48 48 44 48 48 30 27 46 46 46 46 79 55 54 53 54 51 49 54 56 24 51 55 49 63 59 54 53 52 54 51 52 56 54 77 54 53 48 37 42 37 44 46 21 48 50 48 50 48 33 49 49 23 23 48 22 75 49 49 50 50 34 45 33 49 46 68 47 45 41 33 18 33 50'.split(' ').map(Number) };
/** What text() sets: large words in the bold narrow face, the rest in the one easier to read. */
export const fontOf = (size: number): string => (size >= 32 ? `700 ${size}px "${BIG}", system-ui, sans-serif` : `600 ${size}px "${TEXT}", system-ui, sans-serif`);
/** How wide a letter is in a font, in its size; one of another face, or of another alphabet, by guess. */
export function wide(c: string, font: string): number {
  const known = font.includes(BIG) ? WIDE[BIG] : font.includes(TEXT) ? WIDE[TEXT] : undefined, w = known?.[c.charCodeAt(0) - 32]; if (w && c.length === 1) return w / 100;
  return /[ilj.,:;'!|]/.test(c) ? 0.27 : /[ftrI ()[\]-]/.test(c) ? 0.33 : /[mwMW@%]/.test(c) ? 0.88 : /[A-Z]/.test(c) ? 0.68 : c > '\u2e80' ? 1 : 0.56;
}
export const widthOf = (s: string, size: number): number => { const f = fontOf(size); let w = 0; for (const c of s) w += wide(c, f) * size; return w; };
