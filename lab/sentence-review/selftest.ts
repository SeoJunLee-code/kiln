// The measuring tools against pretend windows and servers whose delays and faults are known (stub.ts): what is measured has to be
// what was put in, and every fault has to be named. node lab/sentence-review/selftest.ts   (KILN_CHROME, about a minute)
import { spawn } from 'node:child_process';
const here = (f: string): string => new URL(f, import.meta.url).pathname;
const run = (file: string, args: string[]): Promise<string> => new Promise((ok) => { const p = spawn(process.execPath, [here(file), ...args]); let out = ''; p.stdout.on('data', (d) => { out += d; }); let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('close', (c) => ok(c === 0 ? out : `exit ${c}\n${out}\n${err}`)); });
const win = (stub: string, id = '1', more: string[] = ['--no-edit']): Promise<string> => run('measure.ts', ['--open', `${process.execPath} ${here('stub.ts')} window ${stub}`, '--only', id, '--runs', '1', ...more]);
const mcp = (stub: string): Promise<string> => run('ask.ts', ['--server', `${process.execPath} ${here('stub.ts')} mcp ${stub}`, '--only', '1', '--runs', '1']);
const cells = (out: string): string[] => out.split('\n').find((l) => /^\| (\d|x)/.test(l))?.split('|').map((x) => x.trim()) ?? [];
let bad = 0;
const say = (ok: boolean, what: string, out: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `\n${out}`}`); };
// Times, one at a time: a frame is 16.7 ms, and what is put in is met at the next frame, so up to three frames more, never less.
const near = (got: string, put: number): boolean => Number(got) >= put && Number(got) <= put + 50;
for (const [stub, first, key, proof] of [['--game 20 --proof 300', 20, 20, 300], ['--game 150 --react 100 --proof 1000', 150, 250, 1000]] as const) {
  const out = await win(stub), c = cells(out);
  say(near(c[2], first) && near(c[3], key) && near(c[4], proof), `${stub}: first ${c[2]}, key ${c[3]}, proof ${c[4]} ms`, out);
}
{ const out = await win('', '1', []); say(/시계 통과/.test(out), 'a good window passes, its edit too', out); }
// Faults, side by side: none of these turns on a few milliseconds.
const add = (p: () => Promise<string>, want: RegExp, what: string): void => { todo.push([p, want, what]); }, todo: [() => Promise<string>, RegExp, string][] = [];
add(() => win('--game 150'), /0\.1초 넘음/, 'a game after 150 ms is late');
add(() => win('--dead'), /누른 키가 아무것도 안 바꿈/, 'keys that do nothing');
add(() => win('--wander'), /같은 틱의 그림이 다름/, 'a picture that is not the same twice');
add(() => win('--never'), /증명이 안 끝남/, 'a proof that never ends');
add(() => win('--line fail'), /통과 아닌 줄 1\(fail/, 'a proof line that fails');
add(() => win("--line ''"), /통과 아닌 줄 1\(unknown/, 'a proof line that says nothing is unknown');
add(() => win('--proof 5300'), /5초 넘음/, 'a proof after 5.3 s is late');
add(() => win('--game 300 --blank 1'), /\| 1 \| 3\d\d \|/, 'an empty canvas is not a first picture');
add(() => win('--swap 500 --proof 900'), /바꿔 끼움 5\d\d ms.*\| 1[34]\d\d \|/, 'a game put in place of the first: the proof is the last one\'s');
add(() => win('', 'x1'), /거절 \d+ ms/, 'senseless words refused');
add(() => mcp(''), /글만으로 끝까지: 1\/1/, 'text that says everything');
for (const l of ['game', 'key', 'win', 'lose', 'unread', 'proof pass', 'proved', 'changed']) add(() => mcp(`--leave-out '${l}'`), /글만으로 끝까지: 0\/1/, `text without its '${l}' lines`);
let next = 0;
await Promise.all([0, 1, 2, 3].map(async () => { while (next < todo.length) { const [p, want, what] = todo[next++], out = await p(); say(want.test(out), what, out); } }));
console.log(bad ? `${bad} wrong` : 'the tools measure what was put in');
process.exit(bad ? 1 : 0);
