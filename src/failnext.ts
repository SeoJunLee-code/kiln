// Why a `solve` or `done` failed, from a fixed list, and one or two things to try next: a
// command, or the line of a file to change. Read from the reply's own text (and the scene, for
// line numbers), so a recorded reply can be read the same way (scripts/failnext.ts).
//
// solve: no-goal      the scene has no reach, gone or event expectation: there is nothing to search for
//        unreachable  every input was tried and none meets the goal by its tick
//        too-late     the goal's `by` tick is already past where the search starts (an input that runs beyond it)
//        time         the search ran out of seconds first
//        states       the search ran out of states first
//        breaks-after the goals are met, but an expect fails after the input ends
//        replay       the answer did not pass when run again from the scene's start (E K131)
//        error        the scene, the input or the call is wrong (an E K line; the code is given)
// done:  error        nothing to check there (E K001)
//        check, expects, test, loads, start, play-through, spec   the first item done found open
//
// Tags say what doing the step looks like, so a recorded run can be held to it (scripts/failnext.ts):
// edit:NAME a file of that base name written or changed, edit:*.ts any script, edit:*.input any
// input, edit:* any file; solve:step a solve of the scene with a longer step, solve:input-none one
// without an input, solve:none no further solve of the scene; file a call with file=; cmd:A a later
// Kiln call of that command. A|B is either (B takes A's kind when it has none: edit:a|b).

export type Next = { why: string; say: string; tag: string };

const base = (p: string): string => p.split(/[\\/]/).pop() ?? p;

/** The line of the scene that says `expect GOAL`, as FILE:LINE, or the file alone. */
function lineOf(goal: string, file: string, scene?: string): string {
  const name = base(file);
  if (!scene || !goal) return name;
  const at = scene.split(/\r?\n/).findIndex((l) => l.trim() === `expect ${goal}` || l.trim().startsWith(`expect ${goal} `));
  return at < 0 ? name : `${name}:${at + 1}`;
}

export type Ctx = { file?: string; scene?: string; step?: number; input?: boolean };

export function failNext(cmd: string, reply: string, ctx: Ctx = {}): Next[] {
  const lines = reply.trimEnd().split('\n');
  return cmd === 'solve' ? solveNext(lines, ctx) : cmd === 'done' ? doneNext(lines) : [];
}

function errorNext(lines: string[], why: string, ctx: Ctx): Next[] | null {
  const e = lines.map((l) => /^\s*E (K\d+) (.*)$/.exec(l)).find(Boolean);
  if (!e) return null;
  const [, code, rest] = e, w = `${why} ${code}`;
  const where = /(\S+\.(?:kiln|input|ts|js)):(\d+)/.exec(rest);
  if (code === 'K108' && /unknown directive '[^']*\.kiln'/.test(rest)) return [{ why: w, say: 'scene= takes the text of a scene, not a path: give file=PATH instead', tag: 'file' }];
  if (code === 'K120' && /^scene:/.test(rest)) return [{ why: w, say: 'a scene given as text looks for its scripts where kiln runs: give file= the scene file instead of scene=', tag: 'file' }];
  if (code === 'K001' && /give file=(\S+?)\)/.test(rest)) return [{ why: w, say: `${again(why)} file=${/give file=(\S+?)\)/.exec(rest)![1]}`, tag: 'file' }];
  if (code === 'K131') return [
    { why: 'replay', say: 'solve it again without --input, from the scene\'s start', tag: 'solve:input-none' },
    { why: 'replay', say: 'or write the rest of the input by hand: run FILE.kiln --input FILE.input --watch WHO.pos, then add to it', tag: 'edit:*.input' },
  ].map((n) => ({ ...n, say: n.say.replaceAll('FILE', ctx.file ? base(ctx.file).replace(/\.kiln$/, '') : 'NAME') }));
  // The line it names, with the hint the error gives.
  const hint = /\(hint: (.*)\)\s*$/.exec(rest)?.[1];
  const file = where ? base(where[1]) : ctx.file ? base(ctx.file) : '';
  return [{ why: w, say: `${where ? `fix ${base(where[1])}:${where[2]}` : `fix what ${code} names`}${hint ? ` (${hint})` : ''}, then check${file ? ` ${file}` : ''} before the same ${why === 'error' ? 'call' : why}`, tag: file ? `edit:${file}` : 'edit:*' }];
}
const again = (why: string): string => why === 'error' ? 'done' : why;

function solveNext(lines: string[], ctx: Ctx): Next[] {
  const file = ctx.file ? base(ctx.file) : 'FILE', name = file.replace(/\.kiln$/, '');
  const note = lines.find((l) => /^fail /.test(l))?.slice(5) ?? '';
  const last = lines.at(-1) ?? '';
  const states = Number(/ states=(\d+)/.exec(last)?.[1] ?? NaN), tick = Number(/^fail tick=(\d+)/.exec(last)?.[1] ?? NaN);
  const open = /still open: (.+?)(?: \(|;|$)/.exec(note)?.[1] ?? '';
  const by = Number(/ by (\d+)$/.exec(open)?.[1] ?? NaN);
  const at = lineOf(open, file, ctx.scene);
  const gap = /closest gap ([\d.]+) at tick (\d+)/.exec(note);
  if (/^(nothing to solve|the scene has no expect to pass)/.test(note)) return [
    { why: 'no-goal', say: `solve searches only for reach, gone and event goals; with at/count expects alone, write the input yourself: key lines (10 right down) in ${name}.input, run ${file} --input ${name}.input --watch WHO.pos to see them, then test`, tag: 'solve:none' },
    { why: 'no-goal', say: `or give ${file} a goal to search for: expect event NAME by TICK (or expect reach WHO WHAT by TICK)`, tag: `edit:${file}` },
  ];
  const err = /^E K131/.test(lines.find((l) => /^E K/.test(l)) ?? '') ? errorNext(lines, 'replay', ctx) : errorNext(lines, 'error', ctx);
  if (err) return err;
  if (/^the goals are met at tick/.test(note)) {
    const failed = lines.find((l) => /^FAIL /.test(l)) ?? '';
    const where = /(\S+\.kiln):(\d+)/.exec(failed);
    return [{ why: 'breaks-after', say: `after the input ends, ${where ? `${base(where[1])}:${where[2]}` : 'an expect'} fails: add the goal that ends the level (expect event of the exit) to ${file}, or make what follows the goal safe`, tag: `edit:${file}` }];
  }
  if (/^no input reaches the goals/.test(note)) {
    if (Number.isFinite(by) && Number.isFinite(tick) && by < tick && ctx.input !== false) return [
      { why: 'too-late', say: `\`${open}\` (${at}) is due at tick ${by}, before tick ${tick} where the search starts: no key can meet it now; drop it from ${file} or give it a later tick`, tag: `edit:${file}` },
    ];
    if (Number.isFinite(states) && states <= 50) return [
      { why: 'unreachable', say: `only ${states} state(s) to try: the keys hardly change the game. Check the game reads them and that \`${open}\` can happen: a key line (10 right down) in ${name}.input, then run ${file} --input ${name}.input --watch WHO.pos`, tag: 'cmd:run|test|look' },
      { why: 'unreachable', say: 'then fix the script that should make it happen', tag: 'edit:*.ts' },
    ];
    return [
      { why: 'unreachable', say: `no input meets \`${open}\` (${at}) in time: give it a later tick, or bring the target nearer`, tag: `edit:${file}` },
      { why: 'unreachable', say: `see where the best run stopped: solve ${file} --out ${name}.best.input, then look ${file} --input ${name}.best.input`, tag: 'cmd:run|look' },
    ];
  }
  // A race is driven round, not searched (src/racer.ts): chance has a part in it, so more time does help, and a goal halfway does not.
  if (/ races driven, /.test(note)) return [
    { why: 'time', say: `not found is not impossible: solve ${file} --budget 180 drives it more ways (on the command line: over MCP a call stops at 90 s and would drive the same ones again)`, tag: 'cmd:solve' },
    { why: 'time', say: `or see how near the best drive came: solve ${file} --out ${name}.best.input, then test ${file} --input ${name}.best.input; only where it is far off, give \`${open || 'the goal'}\` in ${at} a later tick`, tag: `edit:${file}|cmd:test` },
  ];
  const kind = /^gave up after \d+ s\b/.test(note) ? 'time' : /^gave up after \d+ states/.test(note) ? 'states' : '';
  if (kind) {
    // In the recorded runs (TTVG S2 v13), a longer budget or step after this failed again; what
    // passed was a nearer goal first, solved, then the rest solved on from it with --input.
    // Only where the reply itself offers a longer step: a scene tried with several holds already had them.
    const coarser = /--step N for coarser|--step 10 or --step 20/.test(lines.join('\n')) && (ctx.step ?? 5) < 10;
    return [
      { why: kind, say: `solve a part at a time: put a nearer goal before \`${open || 'the goal'}\` in ${at} (an expect reach to a point partway${gap ? `; the best run got within ${gap[1]} at tick ${gap[2]}` : ''}), solve ${file} --out ${name}.1.input, then solve ${file} --input ${name}.1.input for the rest (a physics scene may not go on exactly from it: then write the rest by hand)`, tag: `edit:${file}` },
      coarser
        ? { why: kind, say: `or solve ${file} --step 10 (fewer, longer key holds)`, tag: 'solve:step' }
        : { why: kind, say: `or write the input by hand: key lines (10 right down) in ${name}.input, run ${file} --input ${name}.input --watch WHO.pos, and add to it`, tag: 'solve:none' },
    ];
  }
  return [];
}

function doneNext(lines: string[]): Next[] {
  const err = errorNext(lines, 'error', {});
  if (err && !lines.some((l) => /^FAIL \w/.test(l))) return err;
  const open = /^fail done open=(\S+)/.exec(lines.at(-1) ?? '')?.[1]?.split(',') ?? [];
  const why = open[0];
  if (!why) return [];
  const item = lines.find((l) => l.startsWith(`FAIL ${why}:`)) ?? '';
  // The detail lines of the open items: the first that names a file and line is where to look.
  const details = lines.filter((l) => /^ {2}\S/.test(l));
  const named = details.map((l) => /^ {2}(?:\S+\.kiln )?(E K\d+|FAIL) (\S+\.(?:kiln|input|ts|js)):(\d+) (.*)$/.exec(l)).find(Boolean);
  if (why === 'expects') {
    const f = /no expect lines in (\S+?)(,|$)/.exec(item)?.[1] ?? '';
    return [{ why, say: `say what working means in ${f || 'each scene'}: expect event NAME by TICK, expect at TICK WHO.COMP.FIELD == VALUE`, tag: f ? `edit:${f}` : 'edit:*.kiln' }];
  }
  if (why === 'spec') {
    const miss = details[0]?.trim() ?? '';
    return [{ why, say: `name it in a scene or script (a comment counts, if the game does it another way)${miss ? `: ${miss}` : ''}`, tag: 'edit:*' }];
  }
  if (why === 'loads') {
    const m = /(\S+\.kiln) loads (\S+?),/.exec(details[0] ?? '');
    return [{ why, say: m ? `make ${m[2]}, or change the load: line in ${m[1]} to a scene that is there` : 'make the scene each load: names', tag: m ? `edit:${m[2]}|${m[1]}` : 'edit:*.kiln' }];
  }
  // A scene with goals and no input of its own: solve writes one, which is the first thing to try.
  const lacking = details.find((l) => /no input for .*apply solve=true/.test(l));
  const write: Next[] = lacking ? [{ why, say: 'apply file=GAME solve=true writes an input for each scene that has goals and none (or solve FILE --out NAME.input)', tag: 'cmd:apply|solve' }] : [];
  if (/E K137/.test(item + details.join('\n'))) {
    const from = /from (\S+\.kiln)/.exec(item)?.[1] ?? '';
    return [{ why, say: `the first scene does not load the next with its input: play ${from || 'it'} with test --follow --watch, and fix ${from ? from.replace(/\.kiln$/, '.input') : 'its input'} or its load:`, tag: from ? `edit:${from}|${from.replace(/\.kiln$/, '.input')}` : 'edit:*' }];
  }
  if (named) {
    const [, kind, path, line, rest] = named, f = base(path);
    if (kind !== 'FAIL') return [{ why, say: `fix ${f}:${line} (${kind}), then done again`, tag: `edit:${f}` }];
    const goal = /^(?:expect )?(event|reach|gone) /.test(rest), input = f.replace(/\.(kiln)$/, '.input');
    if (write.length && goal) return [...write, { why, say: `or write ${input} by hand: key lines (10 right down), then run ${f} --input ${input} --watch WHO.pos`, tag: `edit:${input}` }];
    return goal ? [
      { why, say: `${f}:${line} ${rest.split(' -- ')[0]} is not met with ${input}: solve ${f} --out ${input} writes a new input, or fix it by hand (run ${f} --input ${input} --watch WHO.pos)`, tag: `edit:${input}|cmd:solve` },
      { why, say: `if the game is right and the line is wrong, change ${f}:${line}`, tag: `edit:${f}` },
    ] : [
      { why, say: `${f}:${line} ${rest}: watch it (test ${f} --watch WHO.COMP) and change the game or ${input}; if the game is right, change the line`, tag: `edit:${f}|${input}|*.ts` },
    ];
  }
  if (write.length) return write;
  return [{ why, say: item.replace(/^FAIL \S+ /, '') || `see the ${why} item`, tag: 'edit:*' }];
}

/** The lines a failed reply gets, before its last: why=KIND, then next: STEP for each step. */
export function nextLines(next: Next[]): string[] {
  if (!next.length) return [];
  return [`why=${next[0].why}`, ...next.map((n) => `next: ${n.say}`)];
}
