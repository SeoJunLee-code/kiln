// Specs of our own for scripts/make3d.ts, none of them in practice.json: things that stand still.
// Short to write: a part is 'role count color', then its size and its places.
import type { Place, Size, Spec } from '../../scripts/make3d/spec.ts';

const at = (s: string): Place[] => s.split(',').map((t) => t.trim()).filter(Boolean).map((t) => {
  const [word, ...of] = t.split(' ');
  return (word === 'row' ? { word, along: of[0] } : word === 'ring' ? { word, about: of[0] } : { word, of: of.join(' ') }) as Place;
});
const part = (what: string, place = '', size: Size = {}): Record<string, unknown> => {
  const m = /^(.+) (\d+) (\w+)$/.exec(what)!, places = at(place);
  return { role: m[1], count: Number(m[2]), color: m[3], ...(Object.keys(size).length ? { size } : {}), ...(places.length ? { place: places } : {}) };
};
const spec = (name: string, size: Size, ...parts: Record<string, unknown>[]): Spec => ({ name, size, parts }) as unknown as Spec;

export const GOOD: Spec[] = [
  spec('dining table', { width: 1.6, height: 0.75, depth: 0.9 }, part('top 1 brown', 'above legs', { thick: 0.04 }), part('legs 4 black', 'corners top', { thick: 0.07 })),
  spec('의자', { width: 0.45, height: 0.9 }, part('앉는 판 1 brown', 'above 다리', { height: 0.04 }), part('등받이 1 red', 'above 앉는 판, back 다리'), part('다리 4 black', 'below 앉는 판, corners 앉는 판', { height: 0.42 })),
  spec('floor lamp', { height: 1.6 }, part('base 1 black', 'below pole', { width: 0.3 }), part('pole 1 gray', '', { thick: 0.03 }), part('shade 1 yellow', 'above pole', { width: 0.4, height: 0.25 })),
  spec('가로등', { width: 0.8, height: 3 }, part('기둥 1 gray', '', { thick: 0.1 }), part('등 2 yellow', 'sides 기둥, above 받침', { width: 0.3 }), part('받침 1 black', 'below 등', { width: 0.4, height: 0.2 })),
  spec('fence', { width: 2.4, height: 1 }, part('posts 5 white', 'row x', { width: 0.08 }), part('rails 2 brown', 'row y', { width: 2.4, height: 0.08 })),
  spec('사다리', { width: 0.5, height: 2.4 }, part('기둥 2 orange', 'row x', { thick: 0.05 }), part('발판 7 gray', 'row y', { thick: 0.03 })),
  spec('mushroom', { width: 0.3, height: 0.35 }, part('cap 1 red', 'above stem', { height: 0.15 }), part('stem 1 white'), part('spots 5 yellow', 'ring y, above stem', { long: 0.05 })),
  spec('snowman', { height: 1.5 }, part('bottom ball 1 white', '', { width: 0.7 }), part('middle ball 1 gray', 'above bottom ball', { width: 0.5 }), part('head 1 pink', 'above middle ball', { width: 0.35 }), part('buttons 3 black', 'front middle ball, row y', { long: 0.05 }), part('nose 1 orange', 'front head')),
  spec('버스 정류장', { width: 3, height: 2.5, depth: 1.4 }, part('지붕 1 blue', 'above 기둥', { height: 0.1 }), part('기둥 4 gray', 'corners 지붕', { thick: 0.1 }), part('긴 의자 1 brown', 'below 지붕', { width: 2, height: 0.45 })),
  spec('vending machine', { width: 1, height: 1.9, depth: 0.8 }, part('body 1 red'), part('window 1 black', 'inside body', { width: 0.6, height: 0.9 }), part('buttons 6 white', 'front body, row y', { width: 0.06, height: 0.06 }), part('slot 1 gray', 'front body', { width: 0.5, height: 0.15 })),
  spec('stepping stones', { width: 4 }, part('stones 5 gray', 'row x', { width: 0.5, height: 0.1 })),
  spec('아령', { width: 0.4 }, part('봉 1 gray', '', { thick: 0.03 }), part('추 2 black', 'sides 봉', { height: 0.15 })),
  spec('dice', { width: 0.1, height: 0.1, depth: 0.1 }, part('cube 1 white'), part('dots 4 black', 'front cube', { long: 0.02 })),
  spec('table lamp', { width: 0.3, height: 0.5 }, part('foot 1 green', '', { height: 0.05 }), part('stem 1 black', 'above foot'), part('shade 1 white', 'above stem', { width: 0.3 })),
  spec('탁상시계', { width: 0.3, height: 0.3 }, part('몸체 1 blue'), part('눈금 12 white', 'front 몸체, ring z', { long: 0.03 }), part('바늘 2 red', 'front 몸체', { thick: 0.01 }), part('다리 2 yellow', 'below 몸체, row x')),
  spec('castle tower', { width: 4, height: 9 }, part('tower 1 gray'), part('battlements 8 brown', 'above tower, ring y', { height: 0.8 }), part('door 1 black', 'front tower', { width: 1, height: 2 }), part('windows 3 yellow', 'front tower, row y', { width: 0.4 })),
  spec('picnic table', { width: 1.8, height: 0.75, depth: 1.5 }, part('top 1 brown', '', { height: 0.05, depth: 0.7 }), part('benches 2 orange', 'below top, row z', { height: 0.05, width: 1.8 }), part('legs 2 gray', 'below top, row x', { width: 0.08 })),
  spec('화분', { width: 0.3, height: 0.6 }, part('화분 1 brown', '', { height: 0.25 }), part('흙 1 black', 'inside 화분'), part('줄기 1 green', 'above 흙'), part('꽃 1 pink', 'above 줄기', { width: 0.2 })),
  spec('rocket', { height: 5 }, part('hull 1 white', '', { width: 1 }), part('nose cone 1 red', 'above hull', { height: 1 }), part('fins 4 blue', 'ring y', { height: 1, thick: 0.05 }), part('window 1 yellow', 'front hull', { long: 0.4 })),
  spec('toy car', { width: 0.3, height: 0.12, depth: 0.14 }, part('body 1 red', 'above wheels'), part('cabin 1 blue', 'above body'), part('wheels 4 black', 'corners body', { height: 0.06, thick: 0.02 })),
  spec('우체통', { width: 0.4, height: 1.2 }, part('통 1 red', 'above 기둥'), part('기둥 1 black', '', { width: 0.1 }), part('투입구 1 white', 'front 통', { width: 0.25, height: 0.03 }), part('지붕 1 blue', 'above 통', { height: 0.06 })),
  spec('bed', { width: 1.6, height: 1.1, depth: 2 }, part('frame 1 brown', '', { height: 0.3 }), part('mattress 1 white', 'above frame', { height: 0.2 }), part('pillows 2 blue', 'above mattress, row x', { width: 0.6 }), part('headboard 1 black', 'back mattress', { height: 1.1 })),
  spec('신호등', { width: 0.4, height: 3 }, part('기둥 1 gray', 'below 상자'), part('상자 1 black', '', { height: 1 }), part('빨간불 1 red', 'front 상자', { long: 0.2 }), part('노란불 1 yellow', 'front 상자, below 빨간불', { long: 0.2 }), part('초록불 1 green', 'front 상자, below 노란불', { long: 0.2 })),
  spec('merry thing', { width: 2, height: 2, depth: 2 }, part('zorgle 1 purple', 'above blick'), part('blick 6 green', 'ring y', { thick: 0.1 }), part('quux 1 orange', 'below blick')),
  spec('stairs', { width: 1, height: 1, depth: 1.5 }, part('steps 5 gray', 'row z', { width: 1, depth: 0.28 }), part('walls 2 brown', 'sides steps', { thick: 0.05 })),
  spec('basketball hoop', { width: 1.2, height: 3.5 }, part('pole 1 gray', '', { thick: 0.12 }), part('board 1 white', 'front pole', { width: 1.2, height: 0.8 }), part('ring 1 orange', 'front board', { width: 0.45, thick: 0.03 })),
  spec('선물 상자', { width: 0.3, height: 0.25, depth: 0.3 }, part('상자 1 red', '', { height: 0.2 }), part('뚜껑 1 pink', 'above 상자', { width: 0.3 }), part('리본 2 yellow', 'above 뚜껑, row x')),
  spec('robot', { width: 0.8, height: 1.6 }, part('torso 1 blue'), part('head 1 gray', 'above torso', { width: 0.3 }), part('eyes 2 yellow', 'front head, row x', { long: 0.06 }), part('arms 2 orange', 'sides torso', { height: 0.6 }), part('legs 2 black', 'below torso, row x', { height: 0.6, width: 0.15 })),
  spec('well', { width: 1.4, height: 2 }, part('wall 1 gray', '', { height: 0.8 }), part('water 1 blue', 'inside wall'), part('posts 2 brown', 'row x, above wall', { thick: 0.1 }), part('roof 1 red', 'above posts', { width: 1.4 })),
  spec('케이크', { width: 0.3, height: 0.3 }, part('아래 단 1 pink', '', { width: 0.3 }), part('위 단 1 white', 'above 아래 단', { width: 0.2 }), part('초 6 yellow', 'above 위 단, ring y', { height: 0.06 }), part('딸기 8 red', 'above 아래 단, ring y', { long: 0.03 })),
  spec('bookshelf with books', { width: 1, height: 1.2, depth: 0.3 }, part('case 1 brown'), part('shelves 2 white', 'inside case, row y', { thick: 0.02 }), part('books 5 blue', 'inside case, row x', { height: 0.25, width: 0.05 })),
  spec('sofa', { width: 2, height: 0.85, depth: 0.9 }, part('seat 1 gray', '', { height: 0.4 }), part('back 1 blue', 'back seat', { height: 0.85 }), part('arms 2 black', 'sides seat', { width: 0.2, height: 0.6 }), part('cushions 3 orange', 'above seat, row x', { height: 0.12 }), part('feet 4 brown', 'below seat, corners seat', { height: 0.05 })),
  spec('pillar box', { height: 1.5 }, part('core 1 red', '', { width: 0.5, depth: 0.5 }), part('stripe 3 white', 'inside core, row y', { height: 0.1 })),
  spec('풍향계', { height: 1, width: 0.6 }, part('축 1 black', 'below 화살', { thick: 0.02 }), part('화살 1 red', '', { width: 0.6, thick: 0.02 })),
  spec('goal', { width: 3, height: 2, depth: 1 }, part('posts 2 white', 'sides net', { width: 0.1, height: 2 }), part('crossbar 1 red', 'above net', { width: 3, thick: 0.1 }), part('net 1 gray')),
  spec('xylophone', { width: 0.6, height: 0.1 }, part('frame 1 brown', 'below bars'), part('bars 8 yellow', 'row x', { width: 0.05, height: 0.015 }), part('pegs 2 black', 'left bars, row z', { long: 0.02 })),
  spec('table with left drawer block', { width: 1.4, height: 0.75, depth: 0.6 }, part('desk top 1 white', 'above block', { thick: 0.03 }), part('block 1 gray', '', { width: 0.4 }), part('leg 1 black', 'right block, below desk top', { width: 0.05 }), part('handles 3 orange', 'front block, row y', { width: 0.15, height: 0.02 })),
  spec('chandelier', { width: 1, height: 0.8 }, part('chain 1 gray', 'above hoop', { thick: 0.03 }), part('hoop 1 black', '', { height: 0.05, width: 0.9 }), part('candles 10 white', 'above hoop, ring y', { height: 0.12, thick: 0.03 })),
  spec('선반 받침', { width: 1, height: 0.3 }, part('판 1 brown', '', { thick: 0.03 }), part('까치발 2 gray', 'below 판, row x', { width: 0.03 }), part('뒷판 1 white', 'back 판')),
  spec('solo', { width: 1, height: 2, depth: 3 }, part('block 1 purple')),
  spec('pebble pair', {}, part('rock 1 gray', '', { long: 0.3 }), part('moss 1 green', 'above rock')),
  spec('telescope', { height: 1.4 }, part('tube 1 white', 'above tripod', { long: 0.9 }), part('tripod 3 black', 'ring y', { thick: 0.04 }), part('eyepiece 1 red', 'back tube', { long: 0.08 })),
  spec('drum set', { width: 1.5, height: 1.1 }, part('bass 1 red', '', { width: 0.5 }), part('toms 2 blue', 'above bass, row x', { width: 0.3 }), part('cymbals 2 yellow', 'above toms, sides bass', { width: 0.35, thick: 0.01 }), part('stands 2 gray', 'below cymbals, sides bass', { thick: 0.03 })),
  spec('wheel', { width: 1, height: 1, depth: 0.1 }, part('rim 1 black'), part('spokes 6 gray', 'inside rim, ring z', { thick: 0.05 }), part('hub 1 red', 'inside rim', { width: 0.2 })),
  spec('저울', { width: 0.6, height: 0.5 }, part('받침 1 brown', '', { height: 0.05 }), part('기둥 1 gray', 'above 받침', { width: 0.04 }), part('가로대 1 black', 'above 받침', { width: 0.6, height: 0.02 }), part('접시 2 yellow', 'above 받침, sides 기둥', { width: 0.18, height: 0.02 })),
  spec('8 leg bench', { width: 3, height: 0.5, depth: 0.5 }, part('seat 1 orange', 'above legs', { height: 0.06 }), part('legs 8 blue', 'corners seat', { thick: 0.04 })),
  spec('tiny ring stand', { width: 0.06, height: 0.08 }, part('dish 1 white', 'below spike'), part('spike 1 pink'), part('rings 3 yellow', 'inside spike, row y', { height: 0.004 })),
  spec('풍차 모형', { width: 2, height: 3.2, depth: 1.2 }, part('탑 1 white'), part('날개 4 red', 'front 탑, ring z', { long: 0.9, thick: 0.05 }), part('문 1 brown', 'front 탑, below 날개', { height: 0.6 })),
  spec('apartment block', { width: 12, height: 20, depth: 10 }, part('building 1 gray'), part('windows 24 yellow', 'front building', { width: 1.2, height: 1.5 }), part('door 1 brown', 'front building', { width: 2, height: 2.5 }), part('roof 1 red', 'above building', { height: 0.8 }), part('chimneys 3 black', 'above roof, row x', { width: 0.8 })),
  spec('keyboard', { width: 1.2, height: 0.12, depth: 0.35 }, part('body 1 black'), part('keys 36 white', 'above body, row x', { width: 0.02 }), part('feet 4 gray', 'below body, corners body')),
  spec('버섯 화분', { width: 0.4, height: 0.5 }, part('화분 1 orange'), part('버섯 기둥 3 white', 'above 화분, row x', { thick: 0.03 }), part('버섯 갓 3 red', 'above 버섯 기둥', { width: 0.1 }), part('점 9 yellow', 'front 화분')),
  spec('gazebo', { width: 3, height: 3, depth: 3 }, part('floor 1 gray', 'below posts', { height: 0.15 }), part('posts 6 white', 'ring y', { thick: 0.12 }), part('roof 1 red', 'above posts'), part('finials 6 yellow', 'above posts, ring y', { thick: 0.08 }), part('bench 1 brown', 'above floor')),
  spec('crown', { width: 0.2, height: 0.12, depth: 0.2 }, part('band 1 yellow'), part('gems 8 red', 'ring y', { long: 0.02 }), part('points 8 orange', 'above band, ring y', { height: 0.05 })),
  spec('파라솔', { width: 2.5, height: 2.4 }, part('천 1 red', 'above 기둥', { height: 0.5 }), part('기둥 1 white', '', { thick: 0.05 }), part('받침 1 black', 'below 기둥', { width: 0.5, height: 0.1 }), part('의자 2 blue', 'sides 기둥, below 천', { width: 0.5, height: 0.8 })),
  spec('ferris thing', { width: 6, height: 7 }, part('hub 1 gray', '', { long: 0.6 }), part('spokes 8 white', 'ring z', { thick: 0.1 }), part('cabins 8 red', 'ring z', { width: 0.7, height: 0.8 }), part('stand 1 blue', 'back hub')),
  spec('truck', { width: 4, height: 2, depth: 1.8 }, part('chassis 1 black', 'above wheels', { height: 0.2 }), part('cab 1 blue', 'above chassis', { width: 1.2 }), part('cargo 1 white', 'above chassis, left cab', { width: 2.6 }), part('wheels 6 gray', 'below chassis', { thick: 0.25 }), part('lights 2 yellow', 'right cab, row z', { long: 0.15 })),
  spec('washing machine', { width: 0.6, height: 0.85, depth: 0.6 }, part('housing 1 white'), part('porthole 1 black', 'inside housing', { width: 0.35, height: 0.35 }), part('dials 3 blue', 'front housing, row x, above porthole', { long: 0.05 }), part('feet 4 gray', 'corners housing, below housing', { height: 0.02 })),
  spec('돌탑', { height: 0.8 }, part('큰 돌 1 gray', '', { width: 0.6 }), part('중간 돌 1 brown', 'above 큰 돌', { width: 0.45 }), part('작은 돌 1 white', 'above 중간 돌', { width: 0.3 }), part('꼭대기 돌 1 black', 'above 작은 돌', { width: 0.15 })),
  spec('left right test', { width: 2, height: 0.5, depth: 0.5 }, part('mid 1 gray'), part('a 1 red', 'left mid', { width: 0.3 }), part('b 1 blue', 'right mid', { width: 0.5 }), part('c 1 green', 'right b, above mid')),
];

/** A spec that cannot be, and the fields any of which may be named. */
export const BAD: { spec: unknown; fields: string[] }[] = [
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 0, color: 'red' }] }, fields: ['parts[0].count'] },
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 2.5, color: 'red' }] }, fields: ['parts[0].count'] },
  { spec: { name: 'a', size: { width: -1 }, parts: [{ role: 'x', count: 1, color: 'red' }] }, fields: ['size.width'] },
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 1, color: 'silver' }] }, fields: ['parts[0].color'] },
  { spec: { name: 'a', size: { width: 1, length: 2 }, parts: [{ role: 'x', count: 1, color: 'red' }] }, fields: ['size.length'] },
  { spec: { name: 'a', size: { width: 1 }, material: 'wood', parts: [{ role: 'x', count: 1, color: 'red' }] }, fields: ['material'] },
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 1, color: 'red', place: [{ word: 'under', of: 'y' }] }, { role: 'y', count: 1, color: 'blue' }] }, fields: ['parts[0].place[0].word'] },
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 1, color: 'red', place: [{ word: 'above', of: 'z' }] }, { role: 'y', count: 1, color: 'blue' }] }, fields: ['parts[0].place[0].of'] },
  { spec: { name: 'a', size: { width: 1 }, parts: [{ role: 'x', count: 3, color: 'red', place: [{ word: 'row', along: 'up' }] }] }, fields: ['parts[0].place[0].along'] },
  { spec: { name: 'fence', size: { width: 2, height: 1 }, parts: [{ role: 'rail', count: 1, color: 'red' }, { role: 'posts', count: 12, color: 'blue', size: { width: 0.2 }, place: [{ word: 'row', along: 'x' }] }] }, fields: ['parts[1].size.width', 'parts[1].count', 'size.width'] },
  { spec: { name: 'shelf', size: { width: 1, height: 1 }, parts: [{ role: 'case', count: 1, color: 'red' }, { role: 'boards', count: 6, color: 'blue', size: { thick: 0.2 }, place: [{ word: 'row', along: 'y' }, { word: 'inside', of: 'case' }] }] }, fields: ['parts[1].size.thick', 'parts[1].count', 'size.height'] },
  { spec: { name: 'a', size: { height: 1 }, parts: [{ role: 'box', count: 1, color: 'red', size: { width: 0.4 } }, { role: 'gem', count: 1, color: 'blue', size: { width: 0.6 }, place: [{ word: 'inside', of: 'box' }] }] }, fields: ['parts[1].size.width', 'parts[0].size.width'] },
  { spec: { name: 'a', size: { height: 1 }, parts: [{ role: 'x', count: 1, color: 'red', place: [{ word: 'above', of: 'y' }] }, { role: 'y', count: 1, color: 'blue', place: [{ word: 'above', of: 'x' }] }] }, fields: ['parts[0].place[0]', 'parts[1].place[0]', 'parts[0].place[0].word', 'parts[1].place[0].word'] },
  { spec: { name: 'a', size: { height: 1, width: 1 }, parts: [{ role: 'x', count: 1, color: 'red', size: { thick: 1.5 } }] }, fields: ['parts[0].size.thick'] },
  { spec: { name: 'a', size: { height: 1, width: 1 }, parts: [{ role: 'x', count: 1, color: 'red' }, { role: 'y', count: 1, color: 'red' }] }, fields: ['parts[0].color', 'parts[1].color'] },
];
