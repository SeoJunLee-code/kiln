// The page a `kiln share` link opens. It says what the link holds and that running it is running its maker's code,
// and on Play hands the game to a frame that has no origin (sandbox without allow-same-origin): the game's scripts reach
// neither this site's storage and cookies nor this page. docs/SHARE.md says what that keeps out and what it does not.
// The frame is there before Play, with the engine and nothing of the link, so that Play has little left to wait for.
// While the game plays its text can be changed: the game goes on with the new text, and the address of this page
// becomes the link of the changed game. src/share.ts puts web/link.ts and this file into index.html as one script.
import { LONGEST, pack, unpack } from './link.ts';
import type { Packed } from './link.ts';
/** The WebAssembly of each physics backend, by the backend's name (src/share.ts writes it in). */
declare const WASM: Record<string, string>;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ko = navigator.language.startsWith('ko');
const T = ko ? {
  title: '링크로 받은 게임', what: (s: string, f: number, n: number, kb: string) => `${s} · 파일 ${f}개, 스크립트 ${n}개, ${kb} KB. 게임 전체가 링크 안에 있고, 이 페이지는 아무것도 올리지 않습니다.`,
  warn: '이 게임은 링크를 만든 사람이 쓴 것이고 Kiln이 확인하지 않았습니다. 시작하면 그 사람의 코드가 이 브라우저에서 돕니다. 이 사이트의 저장소·쿠키와 분리된 틀 안에서 돌지만, 아는 사람이 보낸 링크만 여세요. 게임 안에 비밀번호나 개인 정보를 넣지 마세요.',
  play: '시작', stop: '닫기', bar: '링크로 받은 게임 · Kiln이 확인하지 않음 · 비밀번호를 넣지 마세요', none: '이 링크로는 게임을 열 수 없습니다', about: 'Kiln이란?',
  lost: '플레이어의 파일이 오지 않아 시작하지 못했습니다. 페이지를 다시 불러오세요.', change: '고치기', done: '고치기 끝', again: '처음부터', copy: '새 링크 복사', copied: '복사함', file: '파일', text: '게임 글',
  hint: '글을 고치면 게임이 바로 바뀝니다.', wait: '바꾸는 중…', ok: (n: string) => `바뀌었습니다. 이 페이지의 주소가 새 링크입니다(${n}자).`,
  bad: (why: string) => `바꾸지 못해 앞 게임이 이어집니다. ${why}`, dead: (why: string) => `게임이 멈췄습니다. 글을 고치면 다시 시작합니다. ${why}`,
  long: (n: string) => `게임은 바뀌었지만 링크가 ${n}자라서 보낼 수 없습니다(최대 ${LONGEST}자).`,
} : {
  title: 'A game sent as a link', what: (s: string, f: number, n: number, kb: string) => `${s} · ${f} file${f === 1 ? '' : 's'}, ${n} script${n === 1 ? '' : 's'}, ${kb} KB. The whole game is in the link; this page uploads nothing.`,
  warn: 'Whoever made the link wrote this game, and Kiln has not checked it. Play runs their code in your browser. It runs in a frame kept apart from this site’s storage and cookies, but open only links from people you know, and never type a password or personal details into a game.',
  play: 'Play', stop: 'Close', bar: 'A game from a link · not checked by Kiln · never type a password', none: 'This link does not open a game', about: 'What is Kiln?',
  lost: 'The game could not start: a file of the player did not arrive. Load this page again.', change: 'Change', done: 'Done', again: 'Restart', copy: 'Copy new link', copied: 'Copied', file: 'File', text: 'The game’s text',
  hint: 'Change the text and the game changes.', wait: 'Changing…', ok: (n: string) => `Changed. The address of this page is the new link (${n} characters).`,
  bad: (why: string) => `Not changed, the game before goes on. ${why}`, dead: (why: string) => `The game stopped. Change its text to start it again. ${why}`,
  long: (n: string) => `The game changed, but its link would be ${n} characters, too long to send (at most ${LONGEST}).`,
};
document.documentElement.lang = ko ? 'ko' : 'en';
for (const [id, text] of [['title', T.title], ['warn', T.warn], ['play', T.play], ['stop', T.stop], ['said', T.bar], ['about', T.about], ['change', T.change], ['again', T.again], ['copy', T.copy]]) $(id).textContent = text;
const pick = $<HTMLSelectElement>('file'), field = $<HTMLTextAreaElement>('text');
pick.setAttribute('aria-label', T.file);
field.setAttribute('aria-label', T.text);

/** What of the engine a game will ask for beyond what every game does, by its first scene and its scripts: a guess that only decides what is fetched early (src/share.ts `NEEDS` has the files). */
const needs = (g: Packed): string => {
  const read = (f: string): string => new TextDecoder().decode(g.files.get(f)), scene = read(g.scene);
  const all = scene + [...g.files.keys()].filter((f) => f.endsWith('.js')).map(read).join('\n');
  const has = (c: string): boolean => new RegExp(`^\\s+${c}(\\s|$)`, 'm').test(scene), eye = has('eye'), sky = (names: string): boolean => eye && new RegExp(`\\b(${names})\\s*[=:]`).test(all);
  const physics = /^world\b.*\sphysics=(\w+)/m.exec(scene)?.[1] ?? (has('rigid') ? (eye ? 'box3d' : 'box2d') : '');
  return [eye && '3d', eye && /\.(gltf|glb)\b/.test(all) && 'gltf', has('sound') && 'sound', has('rigid\\s+(shape=)?(hull|mesh)') && 'shapes', physics,
    sky('bloom|ao|taa|bright|contrast|sat|vignette|dof') && 'post', sky('env') && 'env', sky('cascades') && 'cascade', sky('lamps') && 'cluster', sky('cull') && 'cull', sky('shadow') && 'shade'].filter(Boolean).join('.');
};

let game: Packed | undefined, frame: HTMLIFrameElement | undefined;
// Play was pressed; the frame can take a game; the game in it started; it stopped on an error.
let playing = false, ready = false, running = false, broken = false;
// A frame was made anew because a file of it did not arrive: that is tried once.
let again = false;
/** Each step from the link to the game stays in the page's own timings (`performance.getEntriesByType('mark')`): of a start that hangs they say how far it came (bench/linkplay.ts, tests/share.test.ts). */
const step = (name: string): void => { performance.mark(`kiln ${name}`); };
// What was typed and not tried yet, and what the frame is trying now, by file.
let typed = new Map<string, Uint8Array>(), trying: Map<string, Uint8Array> | undefined, timer = 0;
const send = (kiln: string, more: object = {}): void => frame?.contentWindow?.postMessage({ kiln, ...more }, '*');
const hand = (): void => { if (playing && ready && game) send('game', { scene: game.scene, files: [...game.files] }); };
const note = (text: string, bad = false): void => { $('note').textContent = text; $('note').classList.toggle('bad', bad); };
const changing = (on: boolean): void => { document.body.classList.toggle('changing', on); $('change').textContent = on ? T.done : T.change; };

/**
 * The backend's WebAssembly, the largest thing a game waits for, is asked for before the frame is there and given to it
 * as it comes (a browser that cannot hand a stream over gives it whole). The frame fetches what does not come so itself.
 */
let engine: Promise<Response>[] = [];
const early = (names: string): void => { engine = names.split('.').filter((n) => Object.hasOwn(WASM, n)).map((n) => fetch(WASM[n])); for (const r of engine) r.catch(() => {}); };
const handEngine = async (to: Window): Promise<void> => {
  const files: [string, ReadableStream | ArrayBuffer][] = [];
  for (const r of engine) try {
    const got = await r;
    if (got.ok && !got.bodyUsed) files.push([got.url, got.body!]);
  } catch { /* the frame asks for it itself */ }
  engine = [];
  const give = (): void => to.postMessage({ kiln: 'engine', files }, '*', files.map(([, body]) => body));
  try { give(); } catch {
    for (const f of files) f[1] = await new Response(f[1]).arrayBuffer();
    give();
  }
};

/** The frame or a file of the player did not arrive: another frame, and if that fails too the page says so. */
const lost = (): void => {
  step('lost');
  frame?.remove();
  // After a moment: what refused one connection refuses the next one too.
  if (!again) { again = true; const mine = game; return void setTimeout(() => { if (mine && game === mine) makeFrame(); }, 500); }
  document.body.classList.remove('playing', 'changing');
  $('play').hidden = $('warn').hidden = true;
  $('title').textContent = T.none;
  $('what').textContent = T.lost;
};

/** A new frame, with the engine and no game. */
const makeFrame = (): void => {
  frame?.remove();
  ready = running = broken = false;
  frame = document.createElement('iframe');
  // No allow-same-origin (its scripts could then take the sandbox off), no forms, pop-ups, downloads or top navigation.
  frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
  // No fullscreen: the game could cover the bar that says never to type a password, and draw a browser of its own.
  frame.allow = 'autoplay *; gamepad *';
  frame.referrerPolicy = 'no-referrer';
  frame.title = T.title;
  const names = needs(game!);
  early(names);
  frame.src = `frame.html${location.search}#${names}`;
  // Loaded, and it said nothing: what loaded is the browser's page about an address that did not answer. The frame says
  // it is ready while it loads, so a second after is late even where the two come by different ways.
  const mine = frame;
  frame.onload = () => setTimeout(() => { if (frame === mine && !ready) lost(); }, 1000);
  step('frame');
  $('stage').append(frame);
};

/** The game goes on with the text as typed, or tries to: one change at a time, and of what was typed meanwhile the last. */
const change = (): void => {
  if (trying || !typed.size || !game) return;
  trying = typed;
  typed = new Map();
  note(T.wait);
  if (running && !broken) return send('change', { files: [...trying] });
  // Nothing plays that could go on: from the start, with the new text.
  for (const [f, data] of trying) game.files.set(f, data);
  makeFrame();
};
/** The frame took the change, or did not and says why. */
const answered = async (why?: string): Promise<void> => {
  const files = trying!;
  trying = undefined;
  if (why !== undefined) {
    // It is kept as typed: what was refused may be half a word, and the next change completes it.
    for (const [f, data] of files) if (!typed.has(f)) typed.set(f, data);
    return note(T.bad(why), true);
  }
  for (const [f, data] of files) game!.files.set(f, data);
  // Every part: which of them the changed game uses only `kiln share` works out.
  for (const k of Object.keys(game!.flags)) game!.flags[k] = true;
  const mine = game!, to = `${location.pathname}${location.search}#${await pack(mine)}`, n = location.origin.length + to.length, long = n > LONGEST;
  if (mine !== game) return;
  $<HTMLButtonElement>('copy').disabled = long;
  if (!long) history.replaceState(null, '', to);
  if (!trying && !typed.size) note(long ? T.long(n.toLocaleString()) : T.ok(n.toLocaleString()), long);
};

// What the frame says is a stranger's word once the game is in it. It can have this page hand it the game it has, show
// a line of text here, or take a change for done; nothing it says leaves this page or comes from another file.
addEventListener('message', (e) => {
  if (!frame || e.source !== frame.contentWindow || !game) return;
  const { kiln, error } = e.data ?? {}, why = typeof error === 'string' ? error.slice(0, 300) : undefined;
  // Also when a game goes on to its next scene: the frame loads anew.
  if (kiln === 'ready' || kiln === 'running' || kiln === 'stopped') step(kiln);
  if (kiln === 'lost' && !running) return lost();
  if (kiln === 'ready') { ready = true; running = false; void handEngine(frame.contentWindow!); hand(); }
  if (kiln === 'running') {
    running = true;
    again = false;
    if (!document.body.classList.contains('changing')) frame.focus();
    if (trying) void answered();
  }
  if (kiln === 'changed' && trying) void answered(why).then(() => { if (why === undefined || waits) { waits = false; change(); } });
  if (kiln === 'stopped' && playing) {
    broken = true;
    if (trying) { for (const [f, data] of trying) if (!typed.has(f)) typed.set(f, data); trying = undefined; }
    note(T.dead(why ?? ''), true);
    changing(true);
  }
});

const show = (): void => { field.value = new TextDecoder().decode(typed.get(pick.value) ?? trying?.get(pick.value) ?? game!.files.get(pick.value)); field.scrollTop = 0; };
pick.onchange = show;
// Something was typed while a change was being tried.
let waits = false;
field.oninput = () => {
  typed.set(pick.value, new TextEncoder().encode(field.value));
  clearTimeout(timer);
  timer = window.setTimeout(() => { if (trying) waits = true; else change(); }, 120);
};
$('change').onclick = () => changing(!document.body.classList.contains('changing'));
$('again').onclick = () => { send('restart'); frame?.focus(); };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); } catch { return void prompt(T.copy, location.href); }
  $('copy').textContent = T.copied;
  setTimeout(() => { $('copy').textContent = T.copy; }, 1500);
};

const open = async (): Promise<void> => {
  playing = waits = again = false;
  game = trying = undefined;
  typed = new Map();
  clearTimeout(timer);
  frame?.remove();
  document.body.classList.remove('playing');
  changing(false);
  $('play').hidden = $('warn').hidden = true;
  $<HTMLButtonElement>('copy').disabled = false;
  note(T.hint);
  try {
    game = await unpack(location.hash);
    makeFrame();
    const names = [...game.files.keys()], kb = [...game.files.values()].reduce((n, b) => n + b.length, 0) / 1024;
    $('title').textContent = T.title;
    $('what').textContent = T.what(game.scene, names.length, names.filter((n) => n.endsWith('.js')).length, kb.toFixed(1));
    pick.replaceChildren(...[game.scene, ...names.filter((n) => n !== game!.scene && /\.(kiln|js|gdshader)$/.test(n))].map((n) => new Option(n, n)));
    show();
    $('play').hidden = $('warn').hidden = false;
    $('play').focus();
  } catch (e) {
    $('title').textContent = T.none;
    $('what').textContent = (e as Error).message;
  }
};
$('play').onclick = () => {
  playing = true;
  step('play');
  document.body.classList.add('playing');
  hand();
};
$('stop').onclick = () => void open();
addEventListener('hashchange', () => void open());
void open();
