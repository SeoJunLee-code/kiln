// The page a `kiln share` link opens. It says what the link holds and that running it is running its maker's code,
// and on Play puts it in a frame that has no origin (sandbox without allow-same-origin): the game's scripts reach
// neither this site's storage and cookies nor this page. docs/SHARE.md says what that keeps out and what it does not.
import { unpack } from './link.ts';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const ko = navigator.language.startsWith('ko');
const T = ko ? {
  title: '링크로 받은 게임', what: (s: string, f: number, n: number, kb: string) => `${s} · 파일 ${f}개, 스크립트 ${n}개, ${kb} KB. 게임 전체가 링크 안에 있고, 이 페이지는 아무것도 올리지 않습니다.`,
  warn: '이 게임은 링크를 만든 사람이 쓴 것이고 Kiln이 확인하지 않았습니다. 시작하면 그 사람의 코드가 이 브라우저에서 돕니다. 이 사이트의 저장소·쿠키와 분리된 틀 안에서 돌지만, 아는 사람이 보낸 링크만 여세요. 게임 안에 비밀번호나 개인 정보를 넣지 마세요.',
  play: '시작', stop: '닫기', bar: '링크로 받은 게임 · Kiln이 확인하지 않음 · 비밀번호를 넣지 마세요', none: '이 링크로는 게임을 열 수 없습니다', about: 'Kiln이란?',
} : {
  title: 'A game sent as a link', what: (s: string, f: number, n: number, kb: string) => `${s} · ${f} file${f === 1 ? '' : 's'}, ${n} script${n === 1 ? '' : 's'}, ${kb} KB. The whole game is in the link; this page uploads nothing.`,
  warn: 'Whoever made the link wrote this game, and Kiln has not checked it. Play runs their code in your browser. It runs in a frame kept apart from this site’s storage and cookies, but open only links from people you know, and never type a password or personal details into a game.',
  play: 'Play', stop: 'Close', bar: 'A game from a link · not checked by Kiln · never type a password', none: 'This link does not open a game', about: 'What is Kiln?',
};
document.documentElement.lang = ko ? 'ko' : 'en';
for (const [id, text] of [['title', T.title], ['warn', T.warn], ['play', T.play], ['stop', T.stop], ['said', T.bar], ['about', T.about]]) $(id).textContent = text;

const close = (): void => { document.querySelector('iframe')?.remove(); document.body.classList.remove('playing'); };
const open = async (): Promise<void> => {
  close();
  $('play').hidden = $('warn').hidden = true;
  try {
    const g = await unpack(location.hash), names = [...g.files.keys()];
    const kb = [...g.files.values()].reduce((n, b) => n + b.length, 0) / 1024;
    $('title').textContent = T.title;
    $('what').textContent = T.what(g.scene, names.length, names.filter((n) => n.endsWith('.js')).length, kb.toFixed(1));
    $('play').hidden = $('warn').hidden = false;
    $('play').focus();
  } catch (e) {
    $('title').textContent = T.none;
    $('what').textContent = (e as Error).message;
  }
};
$('play').onclick = () => {
  const f = document.createElement('iframe');
  // No allow-same-origin (its scripts could then take the sandbox off), no forms, pop-ups, downloads or top navigation.
  f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
  // No fullscreen: the game could cover the bar that says never to type a password, and draw a browser of its own.
  f.allow = 'autoplay *; gamepad *';
  f.referrerPolicy = 'no-referrer';
  f.title = T.title;
  f.src = `frame.html${location.search}${location.hash}`;
  f.onload = () => f.focus();
  $('stage').append(f);
  document.body.classList.add('playing');
};
$('stop').onclick = close;
addEventListener('hashchange', () => void open());
void open();
