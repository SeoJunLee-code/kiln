// node lab/verify-proof/cli.ts how | promise DIR | prove DIR      exit 0: told, or right; 1: wrong; 2: unproved, or not told whole
import { HOW, promise, prove } from './hand.ts';
const [what, dir] = process.argv.slice(2);
if (what === 'how') process.stdout.write(HOW);
else if (!dir || !['promise', 'prove'].includes(what)) { process.stdout.write('say how, promise DIR or prove DIR\n'); process.exitCode = 2; } else {
  const r = what === 'promise' ? promise(dir) : await prove(dir, undefined, 0);
  process.stdout.write(r.text);
  process.exitCode = r.code;
}
