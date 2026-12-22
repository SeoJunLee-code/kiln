// Does CI still check what it did? Two ways, before against after:
//
//   node lab/devspeed/checks.ts REV_A REV_B        every command ci.yml runs, on each OS, at two git revisions
//   node lab/devspeed/checks.ts --runs ID_A ID_B   every test that ran, on each OS, by the logs of two CI runs (`gh`)
//
// How commands are shared out among jobs is left out on purpose: only what runs on which OS counts.
// Exit code 1 when something that ran before does not run after.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const OSES = ['ubuntu', 'macos', 'windows'];

/** Every command (a step's `run`, its lines joined, with the env it sets) on each OS: "OS | command". */
export function commands(yml: string): Set<string> {
  const text = yml.replaceAll('\r\n', '\n'), out = new Set<string>();
  for (const job of text.slice(text.indexOf('\njobs:\n')).split(/^ {2}(?=[\w-]+:\n)/m).slice(1)) {
    const oses = OSES.filter((o) => new RegExp(`^ +(?:- )?(?:\\{ )?(?:runs-on|os): .*\\b${o}-latest`, 'm').test(job));
    for (const step of job.slice(job.indexOf('\n    steps:')).split(/^ {6}- /m).slice(1)) {
      const lines = step.split('\n').filter((l) => !/^\s*#/.test(l));
      const at = lines.findIndex((l) => /^\s*run:/.test(l));
      if (at < 0) continue;
      const block = /^\s*run: \|/.test(lines[at]), body = block ? [] as string[] : [lines[at].replace(/^\s*run: /, '')];
      if (block) for (const l of lines.slice(at + 1)) { if (l.trim() && !/^ {10}/.test(l)) break; body.push(l.trim()); }
      const env = /^ {8}env:\n((?: {10}.*\n?)+)/m.exec(lines.join('\n'))?.[1].split('\n').map((l) => l.trim()).filter(Boolean).join(' ') ?? '';
      const only = /runner\.os (!?=)=? ?'(\w+)'/.exec(lines.find((l) => /^\s*if:/.test(l)) ?? '');
      const name: Record<string, string> = { Linux: 'ubuntu', macOS: 'macos', Windows: 'windows' };
      for (const os of oses) {
        if (only && (only[1] === '!=' ? os === name[only[2]] : os !== name[only[2]])) continue;
        out.add(`${os} | ${body.filter(Boolean).join(' ; ')}${env ? ` [${env}]` : ''}`);
      }
    }
  }
  return out;
}

/** The names of the tests a job's log says ran (passed, failed or skipped), without times and subtests' indent. */
export function testNames(log: string): Set<string> {
  const out = new Set<string>();
  for (const line of log.split(/\r?\n/)) {
    const m = /^(?:\S+Z )?([✔✖﹣]) (.+?) \([\d.]+ms\)(?: # .*)?$/.exec(line);
    if (m) out.add(m[2]);
  }
  return out;
}

export const gone = (a: Set<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x)).sort();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const sh = (cmd: string, ...a: string[]): string => execFileSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const sides: [Set<string>, Set<string>] = [new Set(), new Set()];
  if (argv[0] === '--runs') {
    argv.slice(1, 3).forEach((id, i) => {
      const { jobs } = JSON.parse(sh('gh', 'api', `repos/seojunlee-code/kiln/actions/runs/${id}/jobs?per_page=100`)) as { jobs: { id: number; name: string; conclusion: string }[] };
      for (const j of jobs) {
        const os = OSES.find((o) => j.name.includes(o));
        if (os && j.conclusion !== 'skipped') for (const t of testNames(sh('gh', 'api', `repos/seojunlee-code/kiln/actions/jobs/${j.id}/logs`))) sides[i].add(`${os} | ${t}`);
      }
    });
  } else argv.slice(0, 2).forEach((rev, i) => { for (const c of commands(sh('git', 'show', `${rev}:.github/workflows/ci.yml`))) sides[i].add(c); });
  const lost = gone(sides[0], sides[1]), added = gone(sides[1], sides[0]);
  for (const os of OSES) console.log(`${os}: before=${[...sides[0]].filter((x) => x.startsWith(os)).length} after=${[...sides[1]].filter((x) => x.startsWith(os)).length}`);
  for (const x of lost) console.log(`- ${x.slice(0, 220)}`);
  for (const x of added) console.log(`+ ${x.slice(0, 220)}`);
  const empty = !sides[0].size || !sides[1].size;
  console.log(empty ? 'E nothing to compare' : lost.length ? `fail ${lost.length} no longer run` : `ok nothing that ran before is left out (${added.length} new)`);
  process.exitCode = empty || lost.length ? 1 : 0;
}
