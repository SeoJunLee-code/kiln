// One sentence from a shell. A running serve.ts answers when there is one; else this process does.
//   node lab/sentence-make/cli.ts "a cat catches falling fish; miss three and it ends" [--out DIR] [--given FILE.json|how] [--port 4790] [--here]
const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const sentence = args.find((a, i) => !a.startsWith('--') && !['--out', '--port', '--given'].includes(args[i - 1])), out = opt('--out') && (await import('node:path')).resolve(opt('--out')!);
if (!sentence) { console.log('fail say the sentence: node lab/sentence-make/cli.ts "..."'); process.exit(2); }
const g = opt('--given'), given = g === undefined || g === 'how' ? g : JSON.parse((await import('node:fs')).readFileSync(g, 'utf8'));
let text: string | undefined;
if (!args.includes('--here')) try { text = await (await fetch(`http://127.0.0.1:${opt('--port') ?? 4790}/make`, { method: 'POST', body: JSON.stringify({ sentence, out, given }) })).text(); } catch { /* none is running */ }
if (text === undefined) { const a = await import('./answer.ts'); text = (given ? await a.answerGiven(sentence, given, out) : a.answer(sentence, out)).text; }
process.stdout.write(text);
process.exitCode = /^(ok|given)/.test(text.trim().split('\n').at(-1)!) ? 0 : 1;
export {};
