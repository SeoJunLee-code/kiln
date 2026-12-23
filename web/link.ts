// A game inside a link (`kiln share`): how it is packed and how it is read back. The command, the page that opens
// the link and the frame that runs it all use this file, so it imports nothing.
//
//   https://HOST/play/#1.DATA.k
//
// 1 is this format's version. DATA is base64url of zlib-compressed bytes: one line of JSON (`Head`), then the files'
// bytes one after another. zlib carries a checksum, so a changed link is refused. The `.k` at the end says the link
// is whole: a chat that cuts a long link takes it away, and a chat that leaves a trailing - or _ out of a link has a
// letter to end on.
// What comes out of a link was written by a stranger: `unpack` checks all of it before anything uses it.

/** The longest link `kiln share` gives, the whole address counted (docs/SHARE.md says why this number). */
export const LONGEST = 32000;
/** The most a link may hold unpacked: a small link can be made to unpack to gigabytes. */
export const MOST_BYTES = 4_000_000;
const MOST_FILES = 300;

/** What the player page reads from config.json about the parts a game uses, true or false. */
export const FLAGS = ['nav', 'parent', 'rules', 'clips', 'car', 'round', 'turnbox', 'particles'] as const;
export interface Packed { scene: string; flags: Record<string, boolean>; files: Map<string, Uint8Array> }
interface Head { scene: string; on: string[]; files: [name: string, bytes: number][] }

/** A file a game may bring: a plain relative path, of a type a built game holds (scripts as .js). */
const NAME = /^(?:[A-Za-z0-9_][\w .()+-]*\/){0,4}[A-Za-z0-9_][\w .()+-]*\.(kiln|js|svg|png|jpe?g|webp|gif|obj|gltf|glb|gdshader|bin|json|mp3|ogg|wav|txt|ttf|otf|woff2?|lod|bc|etc2)$/i;
export const nameOk = (name: unknown): name is string => typeof name === 'string' && name.length <= 200 && NAME.test(name);

/** Bytes through a compressor or decompressor; more than `most` out is an error, found before it is all in memory. */
async function through(bytes: Uint8Array, by: { readable: ReadableStream; writable: WritableStream }, most = Infinity): Promise<Uint8Array> {
  const w = by.writable.getWriter();
  // A failure shows on the reading side too; here it would only be an unhandled rejection.
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  const parts: Uint8Array[] = [], r = by.readable.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    if ((n += value.length) > most) { r.cancel().catch(() => {}); throw new Error('the game in this link unpacks to more than a link may hold'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The bytes a link's DATA stands for, before compression. */
export function layout(g: Packed): Uint8Array {
  const files = [...g.files];
  const head: Head = { scene: g.scene, on: FLAGS.filter((f) => g.flags[f]), files: files.map(([n, b]) => [n, b.length]) };
  const first = new TextEncoder().encode(`${JSON.stringify(head)}\n`);
  const out = new Uint8Array(first.length + files.reduce((n, [, b]) => n + b.length, 0));
  out.set(first);
  let at = first.length;
  for (const [, b] of files) { out.set(b, at); at += b.length; }
  return out;
}

/** What goes after the `#`, from the compressed bytes. */
export function fragment(zlib: Uint8Array): string {
  let s = '';
  for (const b of zlib) s += String.fromCharCode(b);
  return `1.${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.k`;
}

/** What goes after the `#` for a game, made in a browser: the page a link opens gives a changed game a link of its own (web/share.ts). `kiln share` packs with Node's zlib, a little tighter; both read the same. */
export const pack = async (g: Packed): Promise<string> => fragment(await through(layout(g), new CompressionStream('deflate')));

/** The game in a link's `#` part (with or without the #). Throws, in words for the person who opened it, when it is not whole and well formed. */
export async function unpack(hash: string): Promise<Packed> {
  const s = hash.replace(/^#/, '');
  if (!s) throw new Error('there is no game in this link');
  if (/^\d+\./.test(s) && !s.startsWith('1.')) throw new Error('this link was made by a newer Kiln than this page');
  if (!s.startsWith('1.')) throw new Error('this is not a Kiln game link');
  if (!s.endsWith('.k')) throw new Error('this link was cut off on its way here: ask for the whole link');
  const data = s.slice(2, -2);
  if (!/^[\w-]+$/.test(data)) throw new Error('this link is damaged');
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); } catch { throw new Error('this link is damaged'); }
  let all: Uint8Array;
  try { all = await through(bytes, new DecompressionStream('deflate'), MOST_BYTES); } catch (e) {
    if (/unpacks to more/.test((e as Error).message)) throw e;
    throw new Error('this link is damaged');
  }
  const bad = (what: string): never => { throw new Error(`this link does not hold a proper game (${what})`); };
  const end = all.indexOf(10);
  let head: Head;
  try { head = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(all.subarray(0, end))); } catch { return bad('its list of files'); }
  if (!head || !Array.isArray(head.files) || !Array.isArray(head.on) || !head.files.length || head.files.length > MOST_FILES) return bad('its list of files');
  const files = new Map<string, Uint8Array>();
  let at = end + 1;
  for (const f of head.files) {
    if (!Array.isArray(f) || !nameOk(f[0]) || files.has(f[0]) || !Number.isInteger(f[1]) || f[1] < 0 || at + f[1] > all.length) return bad('a file');
    files.set(f[0], all.slice(at, (at += f[1])));
  }
  if (at !== all.length) return bad('its length');
  if (!nameOk(head.scene) || !head.scene.endsWith('.kiln') || !files.has(head.scene)) return bad('its first scene');
  return { scene: head.scene, flags: Object.fromEntries(FLAGS.map((k) => [k, head.on.includes(k)])), files };
}
