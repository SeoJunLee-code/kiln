// A tool server with one tool, `play`: a game is opened as its player gets it, does what is listed, and comes back as one picture of the moments that
// were asked for. It names no way and says nothing the game says of itself. For the person of bench/finish/person.ts.
//   node bench/finish/play.ts web|godot|kiln DIR TIMES
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, type Picture } from '../../src/png.ts';
import { sheetOf } from '../../src/sheet.ts';
import { tools } from '../versus3/kit.ts';
import { install, type Installed, type Way } from '../versus3/player.ts';
import { Stage } from '../versus3/stage.ts';

export const KEYS = ['Enter', 'Space', 'Escape', 'P', 'Left', 'Right', 'Up', 'Down'], LOOKS = 9, SECONDS = 90;
export interface Do { press?: string; hold?: string; seconds?: number; click?: [number, number]; wait?: number; look?: boolean }
const DOES = `What to do, in order. Each is one of: {"press": KEY}, {"hold": KEY, "seconds": S}, {"click": [x, y]} (of 960 x 540), {"wait": S} (seconds), {"look": true} (a picture of this moment, at most ${LOOKS}). KEY is one of ${KEYS.join(', ')}. ${SECONDS} seconds of play at most.`;
export const TOOL = { name: 'play', description: `Opens the game anew, plays it, and gives one picture: the moments you looked at, left to right and top to bottom, three in a row. ${DOES}`, inputSchema: { type: 'object', properties: { do: { type: 'array', items: { type: 'object' }, description: DOES } }, required: ['do'] } };

/** What is wrong with a list, in words, or nothing. */
export function faulty(list: unknown): string | undefined {
  if (!Array.isArray(list) || !list.length) return '`do` is a list of things to do';
  let time = 0, looks = 0;
  for (const [i, d] of (list as Do[]).entries()) {
    const at = `number ${i + 1}: `;
    if (d.look) looks++;
    else if (d.press !== undefined || d.hold !== undefined) { if (!KEYS.includes((d.press ?? d.hold)!)) return `${at}no key '${d.press ?? d.hold}'; there are ${KEYS.join(', ')}`; time += d.hold ? d.seconds ?? 0.5 : 0.1; } else if (d.click) { if (d.click.length !== 2 || !d.click.every((n) => Number.isFinite(n))) return `${at}a click is [x, y]`; } else if (typeof d.wait === 'number' && d.wait >= 0) time += d.wait;
    else return `${at}none of press, hold, click, wait, look`;
  }
  return !looks ? 'nothing is looked at: put {"look": true} where you want to see it' : looks > LOOKS ? `${looks} looks, and there are ${LOOKS} at most` : time > SECONDS ? `${Math.round(time)} seconds, and there are ${SECONDS} at most` : undefined;
}
export async function play(game: Installed, list: Do[], home: string): Promise<Picture> {
  const s = new Stage(game, home), seen: Picture[] = [];
  try {
    await s.open();
    for (const d of list) {
      if (d.look) { await s.look(); seen.push(s.picture); } else if (d.press) await s.press(d.press); else if (d.hold) { await s.hold(d.hold); await s.wait(Math.round((d.seconds ?? 0.5) * 60)); await s.letGo(d.hold); await s.wait(1); } else if (d.click) await s.click(...d.click); else if (d.wait) await s.wait(Math.round(d.wait * 60));
    }
    return sheetOf(seen, 2);
  } finally { try { await s.close(); } catch { /* the pictures stand */ } }
}

async function serve(way: Way, dir: string, times: number): Promise<void> {
  let game: Installed | undefined, n = 0;
  const say = (o: object): void => { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`); }, text = (t: string, isError = false): object => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });
  for await (const line of createInterface({ input: process.stdin })) {
    let m: { id?: number | string; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: { do?: unknown } } } = {};
    try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined) continue;
    if (m.method === 'initialize') say({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'play', version: '1' } } });
    else if (m.method === 'tools/list') say({ id: m.id, result: { tools: [TOOL] } });
    else if (m.method === 'ping') say({ id: m.id, result: {} });
    else if (m.method === 'tools/call') {
      const wrong = faulty(m.params?.arguments?.do);
      if (wrong) say({ id: m.id, result: text(wrong, true) });
      else if (n >= times) say({ id: m.id, result: text('You have played it as often as you may. Answer now.', true) });
      else try {
        n++; game ??= await install(way, dir, tools);
        const p = await play(game, m.params!.arguments!.do as Do[], `person-${n}`);
        say({ id: m.id, result: { content: [{ type: 'image', data: Buffer.from(encodePng(p)).toString('base64'), mimeType: 'image/png' }, { type: 'text', text: `Played ${n} of ${times} times.` }] } });
      // The platform's own words would say which it is.
      } catch { say({ id: m.id, result: text('The game does not start, or it stopped.', true) }); }
    } else say({ id: m.id, error: { code: -32601, message: 'no such method' } });
  }
  await game?.close();
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await serve(process.argv[2] as Way, process.argv[3], Number(process.argv[4] ?? 4));
