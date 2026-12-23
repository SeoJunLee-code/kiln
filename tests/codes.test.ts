// A diagnostic code means one thing. The files that give each code are read from the source, however it is written ('K141' in
// a diagnostic, `E K132 ...` in a reply): a code that more than one file gives has to be written here, by someone who has
// looked that both mean the same. (2026-12-22: K132, "the game goes round for ever" in src/commands.ts, was taken for free
// and given to rigid bodies with `pass` as well, after a search that asked only for codes in quotes.)
// Those shared on that day were taken as they stood, not looked over one by one. Two meanings within one file are not caught.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
/** What explains or reads codes and gives none of its own. */
const READERS = ['src/guide.ts', 'src/failnext.ts'];
const SHARED = `K001 branch.ts cli.ts commands.ts gamemap.ts look.ts playtest.ts prove.ts serve.ts share.ts trial.ts vary.ts web/player.ts
K002 branch.ts cli.ts commands.ts find.ts look.ts mcpargs.ts page/cli.ts playtest.ts prove.ts share.ts trial.ts try.ts vary.ts
K003 cli.ts commands.ts session.ts
K004 cli.ts commands.ts share.ts
K006 commands.ts serve.ts
K008 commands.ts try.ts vary.ts
K101 edit.ts scene.ts
K102 commands.ts edit.ts scene.ts set.ts vary.ts
K103 commands.ts scene.ts set.ts vary.ts
K104 expect.ts rigid.ts scene.ts set.ts vary.ts
K105 scene.ts set.ts vary.ts
K107 scene.ts set.ts
K110 expect.ts run.ts scene.ts
K112 cli.ts scene.ts
K121 load.ts preflight.ts try.ts
K122 load.ts serve.ts try.ts
K124 commands.ts try.ts
K125 branch.ts commands.ts fuzz.ts playtest.ts
K130 backends/box3d/index.ts physics.ts shapes.ts
K134 load.ts web/player.ts
K137 commands.ts vary.ts
K150 edit.ts find.ts set.ts sketch.ts vary.ts
K151 find.ts set.ts vary.ts
K152 edit.ts find.ts set.ts vary.ts
K153 find.ts set.ts try.ts
K154 set.ts vary.ts
K162 fuzz.ts vary.ts
K163 branch.ts synctest.ts
K164 cli.ts synctest.ts
K300 commands.ts lint.ts
K301 cli.ts share.ts
K312 cli.ts lint.ts shadercheck.ts share.ts
K315 commands.ts look.ts
K381 assetcheck.ts meshcheck.ts
K382 assetcheck.ts commands.ts meshcheck.ts
K410 build.ts shadercheck.ts`;

test('codes: a diagnostic code that more than one file gives is written here', () => {
  const files = ['src', 'web', 'backends/box2d', 'backends/box3d', 'backends/rapier'].flatMap((d) => (readdirSync(root + d, { recursive: true }) as string[])
    .map((f) => `${d}/${f.replaceAll('\\', '/')}`)).filter((f) => /\.(ts|cjs)$/.test(f) && !f.includes('node_modules') && !f.includes('/.deps/') && !READERS.includes(f)).sort();
  const by = new Map<string, Set<string>>();
  for (const f of files) {
    // Comments name codes too: a line that is one, and the end of a line after //.
    const code = readFileSync(root + f, 'utf8').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    for (const m of code.matchAll(/\bK\d{3}\b/g)) by.set(m[0], (by.get(m[0]) ?? new Set()).add(f.replace(/^src\//, '')));
  }
  assert.ok(by.size > 120, `${by.size} codes found`);
  const shared = [...by].filter(([, at]) => at.size > 1).map(([code, at]) => `${code} ${[...at].join(' ')}`).sort();
  assert.deepEqual(shared, SHARED.split('\n'), 'a code is given by another file than those written here: take a free one, or, if it means the same, write it here');
});
