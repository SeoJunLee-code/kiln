// Contact sheets: several pictures of a play on one page, so a tester opens one file instead of
// one per shot (docs/EXP-JUDGEBATCH-2026-12-19.ko.md). Each picture is made half as big and laid
// left to right, top to bottom, up to COLS x ROWS a sheet, on a dark grey ground with a gap.
// There is no lettering on the sheet: the text output names, for each sheet, which shot sits in
// which cell, and every shot also stays as its own full-size file.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, encodePng, shrink } from './png.ts';
import type { Picture } from './png.ts';

export const COLS = 3, ROWS = 3, PER_SHEET = COLS * ROWS, GAP = 4;

/** One sheet made of pictures (each shrunk by `factor`), laid in rows of COLS. */
export function sheetOf(pictures: Picture[], factor = 2): Picture {
  const small = pictures.map((p) => shrink(p, factor));
  const cw = Math.max(...small.map((p) => p.width)), ch = Math.max(...small.map((p) => p.height));
  const cols = Math.min(COLS, small.length), rows = Math.ceil(small.length / COLS);
  const width = cols * cw + (cols - 1) * GAP, height = rows * ch + (rows - 1) * GAP;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([48, 48, 48, 255], i);
  small.forEach((p, i) => {
    const x0 = (i % COLS) * (cw + GAP), y0 = Math.floor(i / COLS) * (ch + GAP);
    for (let y = 0; y < p.height; y++) rgba.set(p.rgba.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((y0 + y) * width + x0) * 4);
  });
  return { width, height, rgba };
}

/**
 * Sheets of the PNG files in `dir` named by `files` (in that order), written as DIR/sheet-1.png,
 * sheet-2.png, ...; returns one line per sheet: which file is in which cell.
 */
export function writeSheets(dir: string, files: string[], label: (f: string) => string = (f) => f): string[] {
  const out: string[] = [];
  for (let s = 0; s * PER_SHEET < files.length; s++) {
    const part = files.slice(s * PER_SHEET, (s + 1) * PER_SHEET), name = `sheet-${s + 1}.png`;
    writeFileSync(join(dir, name), encodePng(sheetOf(part.map((f) => decodePng(readFileSync(join(dir, f)))))));
    out.push(`${name}: ${part.map((f, i) => `${i % COLS === 0 ? (i ? '; ' : '') + `row ${i / COLS + 1}: ` : ', '}${label(f)}`).join('')}`);
  }
  return out;
}
