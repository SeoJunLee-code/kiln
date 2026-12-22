// The twelve practice sentences (docs/SENTENCE-2026-12-22.ko.md, public) with their tables written by
// hand: the parts are tried on these before the reader exists, and the reader is held to them after.
// The game never sees this file.
import type { Table } from './table.ts';

type Loose = { s: string; things: [id: string, word: string, move: string, n?: number | 'many', who?: 1 | 2, more?: object][]; place?: object[]; counts?: [string, number | null][]; rules: string[] };
const L: Loose[] = [
  { s: '고양이가 떨어지는 생선을 받아 먹고, 세 번 놓치면 끝나는 게임', things: [['t1', '고양이', 'keys-x', 1, 1], ['t2', '생선', 'down', 'many']], counts: [['score', 0], ['miss', 0]],
    rules: ['touch t1 t2 > gone t2, add score 1', 'leave t2 bottom > add miss 1', 'count miss >= 3 > lose', 'count score >= ? > win'] },
  { s: '위에서 내려오는 운석을 쏘아 부수며 60초를 버티는 우주선', things: [['t1', '운석', 'down', 'many'], ['t2', '우주선', 'keys-x', 1, 1]], place: [{ form: 'from-top', of: 't1' }],
    rules: ['key shoot > make shot', 'touch shot t1 > gone t1, gone shot', 'touch t2 t1 > lose', 'after 60 > win'] },
  { s: '상자를 밀어 불 켜진 칸을 모두 덮으면 이기는 창고 퍼즐', things: [['me', '', 'keys-step', 1, 1], ['t1', '상자', 'still', 'many'], ['t2', '칸', 'still', 'many']],
    rules: ['touch me t1 > push t1', 'cover t1 t2 > win', 'after ? > lose'] },
  { s: '열쇠를 찾아 문을 열고 유령 둘을 피해 나가는 미로', things: [['me', '', 'keys-xy', 1, 1], ['t1', '열쇠', 'still', 1], ['t2', '문', 'still', 1], ['t3', '유령', 'roam', 2]], place: [{ form: 'maze' }], counts: [['have:t1', 0]],
    rules: ['touch me t1 > gone t1, add have:t1 1', 'touch me t2 ? count have:t1 >= 1 > open t2', 'touch me t3 > lose', 'touch me exit > win'] },
  { s: '두 사람이 한 키보드로 하는 공 튕기기, 먼저 5점을 내면 승리', things: [['t1', '두 사람', 'keys-y', 1, 1], ['t1b', '두 사람', 'keys-y', 1, 2], ['t2', '공', 'bounce', 1]], counts: [['score@1', 0], ['score@2', 0]],
    rules: ['leave t2 right > add score@1 1', 'leave t2 left > add score@2 1', 'count score@1 >= 5 > win 1', 'count score@2 >= 5 > win 2'] },
  { s: '뱀이 사과를 먹을수록 길어지고 자기 몸에 닿으면 지는 게임', things: [['t1', '뱀', 'keys-turn', 1, 1], ['t2', '사과', 'still', 'many']], counts: [['score', 0]],
    rules: ['touch t1 t2 > gone t2, grow t1, add score 1', 'touch-self t1 > lose', 'count score >= ? > win'] },
  { s: 'A frog crosses four lanes of traffic to reach the pond; three lives.', things: [['t1', 'frog', 'keys-xy', 1, 1], ['t2', 'traffic', 'across', 'many'], ['t3', 'pond', 'still', 1]], place: [{ form: 'lanes', n: 4 }], counts: [['life', 3]],
    rules: ['touch t1 t2 > add life -1, back t1', 'count life <= 0 > lose', 'touch t1 t3 > win'] },
  { s: 'Bounce a ball off a paddle to break every brick.', things: [['t1', 'ball', 'bounce', 1], ['t2', 'paddle', 'keys-x', 1, 1], ['t3', 'brick', 'still', 'many']],
    rules: ['touch t1 t3 > gone t3', 'none t3 > win', 'leave t1 bottom > lose'] },
  { s: 'A miner digs down for gems but must climb back up before the air runs out.', things: [['t1', 'miner', 'keys-xy', 1, 1], ['t2', 'gems', 'still', 'many']], place: [{ form: 'under', of: 't2' }], counts: [['have:t2', 0], ['air', null]],
    rules: ['touch t1 soil > gone soil', 'touch t1 t2 > gone t2, add have:t2 1', 'every 1 > add air -1', 'count air <= 0 > lose', 'touch t1 start ? count have:t2 >= ? > win'] },
  { s: 'Catch only the red apples; a green one costs a point; reach 10 to win.', things: [['me', '', 'keys-x', 1, 1], ['t1', 'red apples', 'down', 'many', undefined, { look: { color: 'red' } }], ['t2', 'green one', 'down', 'many', undefined, { look: { color: 'green' } }]], counts: [['score', 0]],
    rules: ['touch me t1 > gone t1, add score 1', 'touch me t2 > gone t2, add score -1', 'count score >= 10 > win', 'after ? > lose'] },
  { s: 'Steer a boat between rocks while the river gets faster and faster.', things: [['t1', 'boat', 'keys-x', 1, 1], ['t2', 'rocks', 'down', 'many']], place: [{ form: 'river' }],
    rules: ['touch t1 t2 > lose', 'every ? > faster all', 'after ? > win'] },
  { s: 'Guard a campfire: zombies come from both sides and you push them back until sunrise.', things: [['t1', 'campfire', 'still', 1], ['t2', 'zombies', 'to:t1', 'many'], ['t3', 'you', 'keys-xy', 1, 1]], place: [{ form: 'from-sides', of: 't2' }],
    rules: ['touch t3 t2 > push t2', 'touch t2 t1 > lose', 'after ? > win'] },
];
const words = (s: string): (string | number | null)[] => s.trim().split(/\s+/).map((x) => (x === '?' ? null : /^-?\d+$/.test(x) ? +x : x));
export const PRACTICE: Table[] = L.map((l) => ({
  v: 1, text: l.s, ok: true, feel: [], unread: [],
  things: l.things.map(([id, word, move, n = 1, who = undefined, more = {}]) => ({ id, at: word ? [l.s.indexOf(word), l.s.indexOf(word) + word.length] : null, by: word ? 'said' : 'implied', n, who: who ?? 0, move, ...more })),
  place: (l.place ?? []).map((p) => ({ at: null, by: 'said', ...p })), counts: (l.counts ?? []).map(([id, start]) => ({ id, start })),
  rules: l.rules.map((r) => { const i = r.lastIndexOf(' > '), head = r.slice(0, i), j = head.indexOf(' ? '), hasIf = j > 0 && /^\s*count /.test(head.slice(j + 2)); return { when: words(hasIf ? head.slice(0, j) : head), ...(hasIf ? { if: words(head.slice(j + 3)) } : {}), do: r.slice(i + 3).split(', ').map(words), at: null, by: 'said' }; }),
} as Table));
