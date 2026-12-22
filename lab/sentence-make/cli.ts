// One sentence from a shell. A running serve.ts answers when there is one; else this process does.
//   node lab/sentence-make/cli.ts "a cat catches falling fish; miss three and it ends" [--out DIR] [--port 4790] [--here]
const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const sentence = args.find((a, i) => !a.startsWith('--') && !['--out', '--port'].includes(args[i - 1])), out = opt('--out') && (await import('node:path')).resolve(opt('--out')!);
if (!sentence) { console.log('fail say the sentence: node lab/sentence-make/cli.ts "..."'); process.exit(2); }
let text: string | undefined;
if (!args.includes('--here')) try { text = await (await fetch(`http://127.0.0.1:${opt('--port') ?? 4790}/make`, { method: 'POST', body: JSON.stringify({ sentence, out }) })).text(); } catch { /* none is running */ }
text ??= (await import('./answer.ts')).answer(sentence, out).text;
process.stdout.write(text);
process.exitCode = /^fail/m.test(text) ? 1 : 0;
export {};
