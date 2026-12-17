// The support (bank transfer) details and the sponsor list, from one file: website/sponsors.json.
// It rewrites the generated regions of the website (website/index.html, website/ko/index.html)
// and of the two READMEs, between marker comments:
//   <!-- kiln:support:start --> ... <!-- kiln:support:end -->     the account and what donations fund
//   <!-- kiln:sponsors:start --> ... <!-- kiln:sponsors:end -->   the sponsor list
// Everything outside the markers is written by hand and left alone.
//   node scripts/sponsors.ts            rewrite the regions
//   node scripts/sponsors.ts --check    exit 1 if a file is not what the data gives (CI and tests)
//
// An empty string is shown as an obvious placeholder ("Not filled in yet"). Sponsors are listed
// oldest first: by date, then by name in code-point order (not localeCompare, so every OS gives the
// same bytes). There is no amount field: amounts are not published, and an unknown key is an error.
// Procedure: docs/SPONSORS.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const DATA = 'website/sponsors.json';

export interface Sponsor {
  name: string;
  date: string;
  note?: string;
}
export interface Data {
  account: { bank: string; holder: string; number: string };
  uses: { en: string; ko: string };
  sponsors: Sponsor[];
}
export type Lang = 'en' | 'ko';
export type Kind = 'html' | 'md';
export const TARGETS: { file: string; kind: Kind; lang: Lang }[] = [
  { file: 'website/index.html', kind: 'html', lang: 'en' },
  { file: 'website/ko/index.html', kind: 'html', lang: 'ko' },
  { file: 'README.md', kind: 'md', lang: 'en' },
  { file: 'README.ko.md', kind: 'md', lang: 'ko' },
];
export const REGIONS = ['support', 'sponsors'] as const;
export type Region = (typeof REGIONS)[number];

/** Plain one-line text: no control characters, no surrounding spaces, at most `max` characters. */
const text = (s: unknown, max: number, empty: boolean): s is string =>
  typeof s === 'string' && s.trim() === s && s.length <= max && (empty || s.length >= 1) && !/[\u0000-\u001f\u007f]/.test(s);

function keys(obj: unknown, allowed: readonly string[], required: readonly string[], where: string, bad: string[]): obj is Record<string, unknown> {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    bad.push(`${where}: must be an object`);
    return false;
  }
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) bad.push(`${where}: unknown key "${k}"${k === 'amount' ? ' (amounts are not published)' : ''}`);
  for (const k of required) if (!(k in obj)) bad.push(`${where}: missing key "${k}"`);
  return true;
}

const realDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Every reason this is not valid sponsor data (empty list: valid). */
export function validate(obj: unknown): string[] {
  const bad: string[] = [];
  if (!keys(obj, ['account', 'uses', 'sponsors'], ['account', 'uses', 'sponsors'], 'sponsors.json', bad)) return bad;
  const a = obj.account;
  if (keys(a, ['bank', 'holder', 'number'], ['bank', 'holder', 'number'], 'account', bad)) {
    if (!text(a.bank, 60, true)) bad.push('account.bank: plain one-line text, at most 60 characters ("" while not filled in)');
    if (!text(a.holder, 60, true)) bad.push('account.holder: plain one-line text, at most 60 characters ("" while not filled in)');
    if (!(typeof a.number === 'string' && /^(?:|[0-9][0-9 -]{0,38}[0-9])$/.test(a.number))) bad.push('account.number: digits, spaces and dashes ("" while not filled in)');
  }
  const u = obj.uses;
  if (keys(u, ['en', 'ko'], ['en', 'ko'], 'uses', bad)) {
    for (const l of ['en', 'ko'] as const) if (!text(u[l], 600, true)) bad.push(`uses.${l}: plain one-line text, at most 600 characters ("" while not filled in)`);
  }
  if (!Array.isArray(obj.sponsors)) bad.push('sponsors: must be a list');
  else {
    obj.sponsors.forEach((s: unknown, i: number) => {
      const where = `sponsors[${i}]`;
      if (!keys(s, ['name', 'date', 'note'], ['name', 'date'], where, bad)) return;
      if (!text(s.name, 80, false)) bad.push(`${where}.name: plain one-line text, 1 to 80 characters`);
      if (!realDate(s.date)) bad.push(`${where}.date: a real date, YYYY-MM-DD`);
      if ('note' in s && !text(s.note, 200, false)) bad.push(`${where}.note: plain one-line text, 1 to 200 characters (leave the key out for none)`);
    });
  }
  return bad;
}

export const escHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Markdown on GitHub also renders inline HTML: escape that, then the punctuation Markdown acts on. */
export const escMd = (s: string): string => escHtml(s).replace(/[\\`*_[\]()#+!|~]/g, '\\$&').replace(/^-/, '\\-').replace(/^(\d+)([.)])/, '$1\\$2');

/** Oldest first; same date by name, compared by code point. */
export function ordered(list: Sponsor[]): Sponsor[] {
  return [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const WORDS = {
  en: {
    empty: 'Not filled in yet',
    wait: 'The account details have not been filled in yet. Please do not send anything until they are here.',
    bank: 'Bank',
    holder: 'Account holder',
    number: 'Account number',
    uses: 'What donations are used for',
    none: 'No sponsors yet.',
  },
  ko: {
    empty: '아직 비어 있음',
    wait: '계좌 정보를 아직 넣지 않았습니다. 여기에 올라오기 전에는 보내지 말아 주세요.',
    bank: '은행',
    holder: '예금주',
    number: '계좌번호',
    uses: '후원금을 쓰는 곳',
    none: '아직 후원자가 없습니다.',
  },
} as const;

/** The text that goes between one region's markers (without the markers, starting and ending with a newline). */
export function renderRegion(data: Data, region: Region, kind: Kind, lang: Lang): string {
  const w = WORDS[lang];
  const rows: [string, string][] = [
    [w.bank, data.account.bank],
    [w.holder, data.account.holder],
    [w.number, data.account.number],
  ];
  const uses = data.uses[lang];
  const unfilled = rows.some(([, v]) => !v);
  if (kind === 'html') {
    if (region === 'support') {
      const dd = (v: string) => (v ? `<dd>${escHtml(v)}</dd>` : `<dd class="empty">${w.empty}</dd>`);
      return `
${unfilled ? `<p class="wait">${w.wait}</p>\n` : ''}<dl class="account">
${rows.map(([k, v]) => `<div><dt>${k}</dt>${dd(v)}</div>`).join('\n')}
</dl>
<h3>${w.uses}</h3>
${uses ? `<p>${escHtml(uses)}</p>` : `<p class="empty">${w.empty}</p>`}
`;
    }
    const list = ordered(data.sponsors);
    if (!list.length) return `\n<p class="none">${w.none}</p>\n`;
    return `
<ul class="sponsors">
${list.map((s) => `<li><span class="name">${escHtml(s.name)}</span> <time datetime="${s.date}">${s.date}</time>${s.note ? ` <span class="note">${escHtml(s.note)}</span>` : ''}</li>`).join('\n')}
</ul>
`;
  }
  if (region === 'support') {
    const v = (x: string) => (x ? escMd(x) : `_(${w.empty})_`);
    return `
${unfilled ? `${w.wait}\n\n` : ''}${rows.map(([k, x]) => `- **${k}:** ${v(x)}`).join('\n')}

**${w.uses}:** ${v(uses)}
`;
  }
  const list = ordered(data.sponsors);
  if (!list.length) return `\n_${w.none}_\n`;
  return `\n${list.map((s) => `- ${escMd(s.name)} (${s.date})${s.note ? ` — ${escMd(s.note)}` : ''}`).join('\n')}\n`;
}

export const marker = (region: Region, end: 'start' | 'end'): string => `<!-- kiln:${region}:${end} -->`;

/** The file with each region rewritten; throws if a marker is missing or appears twice. */
export function applyRegions(fileText: string, data: Data, kind: Kind, lang: Lang, file = 'file'): string {
  let out = fileText;
  for (const region of REGIONS) {
    const start = marker(region, 'start'), end = marker(region, 'end');
    const i = out.indexOf(start), j = out.indexOf(end);
    if (i < 0 || j < 0 || j < i || out.indexOf(start, i + 1) >= 0 || out.indexOf(end, j + 1) >= 0) {
      throw new Error(`${file}: needs exactly one ${start} followed by one ${end}`);
    }
    out = out.slice(0, i + start.length) + renderRegion(data, region, kind, lang) + out.slice(j);
  }
  return out;
}

export function loadData(dir = root): Data {
  const raw = readFileSync(dir + DATA, 'utf8');
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    throw new Error(`${DATA}: not valid JSON (${(e as Error).message})`);
  }
  const bad = validate(obj);
  if (bad.length) throw new Error(`${DATA}:\n  ${bad.join('\n  ')}`);
  return obj as Data;
}

/** The files whose generated regions differ from what the data gives. */
export function stale(dir = root): string[] {
  const data = loadData(dir);
  return TARGETS.filter((t) => {
    const now = readFileSync(dir + t.file, 'utf8');
    return applyRegions(now, data, t.kind, t.lang, t.file) !== now;
  }).map((t) => t.file);
}

function main(): void {
  const check = process.argv.includes('--check');
  try {
    if (check) {
      const files = stale();
      if (files.length) {
        console.error(`out of date with ${DATA}: ${files.join(', ')}\nrun: node scripts/sponsors.ts`);
        process.exit(1);
      }
      console.log(`ok: ${TARGETS.length} files match ${DATA}`);
      return;
    }
    const data = loadData();
    for (const t of TARGETS) {
      const now = readFileSync(root + t.file, 'utf8');
      const next = applyRegions(now, data, t.kind, t.lang, t.file);
      if (next !== now) writeFileSync(root + t.file, next);
      console.log(`${next !== now ? 'wrote' : 'same '} ${t.file}`);
    }
    console.log(`${data.sponsors.length} sponsors`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
