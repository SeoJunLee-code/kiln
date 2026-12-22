// The files a scene draws and plays, as `check` reads them: is each one whole, and is it small
// enough to load. A picture or sound that is cut short does not stop a game: the player draws
// or plays nothing (or half), which only a person looking at it would see.
// Read here: SVG, PNG, WAV and OBJ. Another kind (jpg, webp, gif, mp3, ogg) is held only to its size;
// a glTF model has its own reader (K315, and `check part.glb`).
import { BUDGET, imageSize, num, readObj } from './meshcheck.ts';

/** One thing wrong with a file: `msg` goes on after "sprite on 'x' uses image 'f', ". */
export interface Fault { code: 'K381' | 'K382'; msg: string; hint: string }

/** Why an SVG is not one the browser draws: its first tag that is not closed, or closed by another. */
export function svgFault(text: string): string | undefined {
  const open: { name: string; at: number }[] = [];
  const line = (at: number): number => { let n = 1; for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) n++; return n; };
  const past = (mark: string, from: number): number => { const i = text.indexOf(mark, from); return i < 0 ? -1 : i + mark.length; };
  let at = 0, root = false;
  while ((at = text.indexOf('<', at)) >= 0) {
    const from = at;
    if (text.startsWith('<!--', at)) at = past('-->', at + 4);
    else if (text.startsWith('<![CDATA[', at)) at = past(']]>', at);
    else if (text.startsWith('<?', at)) at = past('?>', at);
    else {
      // To the '>' that ends the tag: one in quotes does not, nor one in a doctype's [ ].
      let i = at + 1, inner = false;
      for (; i < text.length; i++) {
        const c = text[i];
        if (c === '"' || c === "'") { i = text.indexOf(c, i + 1); if (i < 0) break; }
        else if (c === '[' && text[at + 1] === '!') inner = true;
        else if (c === ']') inner = false;
        else if (c === '>' && !inner) break;
      }
      at = i < 0 || i >= text.length ? -1 : i + 1;
      if (at > 0 && text[from + 1] !== '!') {
        const closes = text[from + 1] === '/', name = /^[^\s/>]*/.exec(text.slice(from + (closes ? 2 : 1), Math.min(at, from + 200)))![0];
        if (closes) {
          const o = open.pop();
          if (o?.name !== name) return `line ${line(from)}: </${name}> closes ${o ? `<${o.name}> of line ${line(o.at)}` : 'nothing'}`;
        } else {
          if (!open.length && !root) { root = true; if (name.replace(/^.*:/, '') !== 'svg') return `it is <${name}>, not <svg>`; }
          if (text[at - 2] !== '/') open.push({ name, at: from });
        }
      }
    }
    if (at < 0) return `it ends inside what line ${line(from)} opens`;
  }
  if (!root) return 'it has no <svg>';
  const o = open.pop();
  return o && `it ends before <${o.name}> of line ${line(o.at)} is closed`;
}

/** Why a PNG is not whole: its chunks do not run to IEND. */
function pngFault(b: Uint8Array): string | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 12 <= b.length; at += 12 + dv.getUint32(at)) if (dv.getUint32(at + 4) === 0x49454e44) return undefined;
  return `it ends at byte ${b.length}, before its last chunk (IEND)`;
}

/** Why a WAV is not whole: no format, no sound, or less sound than it says. */
function wavFault(b: Uint8Array): string | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let format = false;
  for (let at = 12; at + 8 <= b.length;) {
    const id = dv.getUint32(at), size = dv.getUint32(at + 4, true);
    if (id === 0x666d7420) format = true; // 'fmt '
    if (id === 0x64617461) { // 'data'
      if (!format) break;
      // A writer that could not go back to fill the size in leaves it at the most there can be: the sound runs to the end.
      const there = b.length - at - 8;
      return size > there && size < 0x7ffff000 ? `it has ${there} of the ${size} bytes of sound it says it has` : undefined;
    }
    at += 8 + size + (size % 2);
  }
  return `it has no ${format ? 'sound (data)' : 'format (fmt)'} chunk`;
}

/** 4096x4096: the largest texture many phones draw, 64 MB in memory. */
const PIXELS = 4096 * 4096;
const mb = (n: number): string => num(n / (1024 * 1024));
const SOUND = /\.(wav|mp3|ogg)$/i, PICTURE = /\.(svg|png|jpe?g|webp|gif)$/i;

/** What is wrong with a picture, a sound or an OBJ model, by its name and bytes; nothing for a file of another kind. */
export function assetFaults(file: string, b: Uint8Array): Fault[] {
  const sound = SOUND.test(file), picture = PICTURE.test(file), obj = /\.obj$/i.test(file);
  if (!sound && !picture && !obj) return [];
  const out: Fault[] = [], magic = b.length >= 12 ? new DataView(b.buffer, b.byteOffset).getUint32(0) : 0;
  // A file is what its first bytes say, whatever its name (the browser goes by them too); an SVG and an OBJ are text.
  const why = !b.length ? 'it is empty'
    : /\.svg$/i.test(file) ? ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) ? undefined : svgFault(new TextDecoder().decode(b)))
    : obj ? readObj(new TextDecoder().decode(b)).faults[0]?.msg
    : picture && magic === 0x89504e47 ? pngFault(b)
    : sound && magic === 0x52494646 ? wavFault(b) : undefined;
  if (why) out.push({ code: 'K382', msg: `which is broken: ${why}`, hint: 'write or export the file again, whole' });
  // The bytes a 3D part may take drawn are what one file here may take loaded; a picture is held to its pixels too.
  const size = picture ? imageSize(b) : undefined;
  if (b.length > BUDGET.bytes) out.push({ code: 'K381', msg: `a file of ${mb(b.length)} MB, over the budget of ${mb(BUDGET.bytes)} MB for one file`, hint: sound ? 'a shorter sound, or an .ogg or .mp3 of it' : obj ? 'fewer faces, or a .glb of it' : 'a smaller picture, without what is not drawn (comments, metadata)' });
  else if (size && size[0] * size[1] > PIXELS) out.push({ code: 'K381', msg: `${size[0]}x${size[1]} pixels, ${mb(size[0] * size[1] * 4)} MB in memory once drawn, over the budget of 4096x4096 for one picture`, hint: 'half the side is a quarter of the bytes' });
  return out;
}
