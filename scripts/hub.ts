// The hub's worker registry (.claude/hub/workers.json), which the create_session hook enforces
// (.claude/hooks/hub-dispatch.cjs): at most `max` active workers, effort fixed by kind of work.
//
//   node scripts/hub.ts list
//   node scripts/hub.ts queue "TITLE" --kind core|verify|feature|research|mechanical [--lane L]
//   node scripts/hub.ts active|pause|done "TITLE" [--id SESSION]
//   node scripts/hub.ts id "TITLE" SESSION        record the session id after create_session
//   node scripts/hub.ts next                       the first queued or paused worker to start next
//   node scripts/hub.ts done "TITLE" --usage FILE|JSON [--week PCT]
//        closes the card and writes its usage as one line in bench/audit.jsonl (scripts/audit.ts):
//        --usage is the worker's get_session result (a file holding it, or the JSON itself);
//        --usage self for the hub's own card (tokens from this session's transcript);
//        --week is the weekly limit used, in percent, if the owner's usage page is known.
//        a model or effort missing from it is warned about; the effort is then filled from the kind.
//        Tables by kind and by model: node scripts/audit.ts report --cards
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { AUDIT, appendLine, cardLine, sessionOf, tally } from './audit.ts';
import type { Line } from './audit.ts';

const require = createRequire(import.meta.url);
const { EFFORT, MAX, slots } = require('../.claude/hooks/hub-rules.cjs') as { EFFORT: Record<string, string>; MAX: number; slots: (r: Registry) => { active: Worker[]; max: number } };

export type Worker = { title: string; kind: string; lane?: string; state: 'queued' | 'active' | 'paused' | 'done'; id?: string };
export type Registry = { max: number; workers: Worker[] };

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.claude', 'hub', 'workers.json');

export const load = (file = FILE): Registry => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { max: MAX, workers: [] });
const save = (r: Registry, file = FILE) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(r, null, 2) + '\n'); };

export function apply(r: Registry, cmd: string, title: string, opts: Record<string, string>): Registry {
  const ws = r.workers.slice();
  const i = ws.findIndex((w) => w.title === title);
  if (cmd === 'queue') {
    if (!EFFORT[opts.kind]) throw new Error(`--kind must be one of ${Object.keys(EFFORT).join(', ')}`);
    if (i >= 0 && ws[i].state !== 'done') throw new Error(`"${title}" is already ${ws[i].state}`);
    ws.push({ title, kind: opts.kind, lane: opts.lane, state: 'queued' });
    return { ...r, workers: ws };
  }
  if (i < 0) throw new Error(`no worker "${title}"`);
  const w = { ...ws[i] };
  if (cmd === 'id') w.id = opts.id;
  else if (cmd === 'pause' || cmd === 'done' || cmd === 'active') {
    const { active, max } = slots(r);
    if (cmd === 'active' && w.state !== 'active' && w.kind !== 'hub' && active.length >= max) throw new Error(`max ${max} active`);
    w.state = cmd === 'pause' ? 'paused' : cmd;
  } else throw new Error(`unknown command ${cmd}`);
  if (opts.id) w.id = opts.id;
  ws[i] = w;
  return { ...r, workers: ws };
}

/**
 * `done` with --usage: the registry with the card closed, the audit line for it (the caller writes both), and
 * what get_session left out. A missing effort is the one the kind runs at, marked effortFrom: 'kind'; a
 * missing model stays empty, since nothing here says which one it was.
 */
export function closeCard(r: Registry, title: string, opts: Record<string, string>, now?: string): { reg: Registry; line: Line; warn: string[] } {
  const reg = apply(r, 'done', title, opts);
  const w = reg.workers.find((x) => x.title === title)!;
  const self = opts.usage === 'self';
  const session = self ? { id: w.id } : sessionOf(opts.usage);
  const line = cardLine(title, w.kind, session, { now, week: opts.week != null ? Number(opts.week) : undefined, self: self ? tally() : undefined });
  if (!line.session && w.id) line.session = w.id;
  const warn: string[] = [];
  if (!line.model) warn.push(`no model in --usage for "${title}": the line has none, pass the worker's whole get_session result`);
  if (!line.effort && EFFORT[w.kind]) {
    line.effort = EFFORT[w.kind]; line.effortFrom = 'kind';
    warn.push(`no effort in --usage for "${title}": filled ${line.effort} from kind ${w.kind} (effortFrom: kind)`);
  }
  return { reg, line, warn };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd = 'list', title = '', ...rest] = process.argv.slice(2);
  const opts: Record<string, string> = {};
  for (let k = 0; k < rest.length; k++) if (rest[k].startsWith('--')) opts[rest[k].slice(2)] = rest[++k];
  if (cmd === 'id') opts.id = rest[0];
  const r = load();
  if (cmd === 'list' || cmd === 'next') {
    const { active, max } = slots(r), act = active.length;
    if (cmd === 'next') {
      const n = r.workers.find((w) => w.state === 'paused') ?? r.workers.find((w) => w.state === 'queued');
      console.log(n ? `${n.state} ${n.title} (${n.kind}, effort ${EFFORT[n.kind]})${act >= max ? ` — but ${act}/${max} active` : ''}` : 'nothing waiting');
    } else {
      console.log(`active ${act}/${max}`);
      for (const w of r.workers.filter((x) => x.state !== 'done')) console.log(`${w.state.padEnd(7)} ${w.kind.padEnd(10)} ${EFFORT[w.kind].padEnd(6)} ${w.title}${w.id ? ` ${w.id}` : ''}`);
    }
  } else {
    try {
      if (cmd === 'done' && opts.usage) {
        const { reg, line, warn } = closeCard(r, title, opts);
        appendLine(line, opts.log ?? AUDIT);
        save(reg);
        for (const m of warn) console.error(`W ${m}`);
        console.log(JSON.stringify(line));
      } else { save(apply(r, cmd, title, opts)); console.log('ok'); }
    } catch (e) { console.error(String((e as Error).message)); process.exit(1); }
  }
}
