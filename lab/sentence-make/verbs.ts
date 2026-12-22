// What is done in a sentence, Korean and English, as one word for each kind of happening. Korean
// stems are written as they stand before an ending, with the shapes a stem takes when it joins one
// (쏘: 쏘아 부수며, 쏴서). A stem is matched from the start of a word, the longest first.
export type Verb =
  | 'catch' | 'miss' | 'fall' | 'rise' | 'shoot' | 'destroy' | 'avoid' | 'survive' | 'push' | 'cover' | 'open' | 'find' | 'escape' | 'reach' | 'cross'
  | 'bounce' | 'grow' | 'chase' | 'guard' | 'dig' | 'climb' | 'jump' | 'fly' | 'steer' | 'win' | 'lose' | 'touch' | 'score' | 'cost' | 'faster' | 'slower' | 'more'
  | 'runout' | 'roam' | 'come' | 'light' | 'throw' | 'pull' | 'carry' | 'be' | 'play' | 'restart';

/** The verbs that take an object: with none before it, the noun it describes may be the one done to. */
export const TAKES = new Set<Verb>(['catch', 'miss', 'shoot', 'destroy', 'avoid', 'push', 'cover', 'open', 'find', 'cross', 'guard', 'dig', 'steer', 'score', 'throw', 'carry', 'pull', 'light']);

export const KO: [Verb, string][] = [
  ['catch', '받아먹 받아 받는 받으 받고 받기 받은 받을 받지 잡 모으 모아 모은 모을 줍 주워 주우 주운 주울 먹 수집 채집 담 챙기 챙겨 따먹 따는 따서 따고 건지 건져 얻 획득 집어 구하 구해 낚 수확 거두 훔치 훔쳐 훔친 빼앗'],
  ['miss', '놓치 놓쳐 놓친 놓칠 떨어뜨리 떨어뜨려 떨어뜨린 흘리 흘려'],
  ['fall', '떨어지 떨어져 떨어진 떨어질 내려오 내려와 내려온 내려올 쏟아지 쏟아져 쏟아진 내리 내려 추락 낙하'],
  ['rise', '떠오르 떠올라 솟아오 솟아나 튀어나오 튀어나와'],
  ['shoot', '쏘 쏴 쏜 쏠 발사'],
  ['destroy', '부수 부숴 부순 부술 부셔 깨 깬 깰 없애 없앤 없앨 처치 격추 터뜨리 터뜨려 터트리 터트려 무찌르 무찔러 물리치 물리쳐 해치우 해치워 파괴 제거 쓰러뜨리 쓰러뜨려 죽이 죽여 맞히 맞혀 맞추 맞춰 격파 끄 꺼 터지'],
  ['avoid', '피하 피해 피한 피할 도망 달아나 달아난 회피'],
  ['survive', '버티 버텨 버틴 버틸 살아남 견디 견뎌 견딘 생존 살아'],
  ['push', '밀 미는 민'],
  ['pull', '당기 당겨 끌'],
  ['carry', '옮기 옮겨 나르 배달 운반 전달 가져다 데려'],
  ['cover', '덮 채우 채워 채운 올려놓 올려놔'],
  ['open', '열 연 여는'],
  ['find', '찾'],
  ['escape', '나가 나간 나갈 탈출 빠져나 벗어나'],
  ['reach', '도착 도달 다다르 다다라 들어가 들어간 데려가 돌아오 돌아와 돌아가 돌아갈 통과 가야 가면 가기 가는'],
  ['cross', '건너 건넌 건널 가로지르 가로질러'],
  ['bounce', '튕기 튕겨 튕긴 튀기 튀겨 튀는 받아치 받아쳐 쳐내 치며 치고 치는 주고받'],
  ['grow', '길어지 길어져 길어진 커지 커져 커진 자라 불어나'],
  ['chase', '쫓아오 쫓아와 쫓 따라오 따라와 다가오 다가와 몰려오 몰려와 몰려드 달려들 달려드 달려오 달려와 쳐들어오 쳐들어와 공격 덮치 덮쳐 노리 습격 추격'],
  ['guard', '지키 지켜 지킨 지킬 막 보호 방어'],
  ['dig', '파고 파서 파며 파내 파는 파면 파 캐 캔 캘'],
  ['climb', '올라가 올라간 올라갈 올라오 올라와 올라온 오르 올라'],
  ['jump', '뛰 점프 폴짝'],
  ['fly', '날아다니 날아 날며 날고 날갯짓'],
  ['steer', '몰 모는 운전 조종 움직이 움직여 이끌 젓'],
  ['win', '이기 이겨 이긴 이길 승리 우승 성공 클리어'],
  ['lose', '지면 지는 진다 져 집니다 질 끝나 끝난 끝 실패 죽 게임오버 망하 패배 탈락 아웃'],
  ['touch', '닿 부딪히 부딪쳐 부딪혀 부딪치 부딪힌 충돌 맞으 맞는 맞아 맞고 맞은 맞 밟 걸리 걸려 걸린 만나 만지 스치 치이 치여 잡히 잡혀 먹히 먹혀 들키 들켜 물리 물려 빠지 빠져 빠진 빠질'],
  ['score', '내면 내 낸 득점 벌 달성 넘'],
  ['cost', '깎 감점 잃 줄어들 줄어 줄 뺏기 뺏겨 까먹 마이너스'],
  ['faster', '빨라지 빨라져 빨라진 빨라 가속'],
  ['slower', '느려지 느려져 느려'],
  ['more', '많아지 많아져 많아 늘어나 늘어'],
  ['runout', '다되 바닥나 바닥난 닳 다하 없어지 없어져 사라지 사라져 동나 소진'],
  ['roam', '돌아다니 돌아다녀 떠다니 떠다녀 헤매 어슬렁 배회 헤엄치 헤엄쳐 움직이는 떠도 미끄러지 미끄러져'],
  ['come', '오는 오면 온다 와 나오 나와 나온 나타나 나타난 등장 흘러오 지나가 지나다니 지나는 달리 굴러오 굴러 날아오 날아와 날아드 지나'],
  ['light', '켜 밝히 밝혀 켠'],
  ['throw', '던지 던져 던진'],
  ['be', '있 이다 입니다 하 되 됩 된 될'],
  ['play', '즐기 만들'],
];
export const EN: [Verb, string][] = [
  ['catch', 'catch caught collect gather grab eat ate pick snatch gobble fetch harvest scoop reap munch steal stole take'],
  ['miss', 'miss drop'],
  ['fall', 'fall fell fallen rain descend plummet tumble'],
  ['rise', 'rise rose float'],
  ['shoot', 'shoot shot fire blast zap'],
  ['destroy', 'destroy break broke smash kill defeat pop crush clear blow slay squash burst explode extinguish hit wreck demolish eliminate shatter whack'],
  ['avoid', 'avoid dodge evade duck weave sidestep flee'],
  ['survive', 'survive last endure live stay'],
  ['push', 'push shove repel knock'],
  ['pull', 'pull drag'],
  ['carry', 'carry deliver bring haul transport'],
  ['cover', 'cover fill'],
  ['open', 'open unlock'],
  ['find', 'find found'],
  ['escape', 'escape exit leave'],
  ['reach', 'reach get got arrive return enter land go'],
  ['cross', 'cross'],
  ['bounce', 'bounce deflect volley'],
  ['grow', 'grow grew lengthen'],
  ['chase', 'chase follow hunt attack approach pursue charge invade swarm'],
  ['guard', 'guard protect defend save keep shield'],
  ['dig', 'dig tunnel burrow'],
  ['climb', 'climb ascend'],
  ['jump', 'jump hop leap'],
  ['fly', 'fly flew glide flap'],
  ['steer', 'steer guide drive pilot control move sail paddle row ride navigate lead help'],
  ['win', 'win won succeed'],
  ['lose', 'lose lost die dead end over fail'],
  ['touch', 'touch crash bump collide strike bite'],
  ['score', 'score earn gain'],
  ['cost', 'cost deduct'],
  ['faster', 'accelerate quicken'],
  ['slower', 'slow'],
  ['more', 'multiply increase'],
  ['roam', 'roam wander drift patrol swim prowl slide'],
  ['come', 'come came appear spawn pour pass roll run ran rush'],
  ['light', 'light'],
  ['throw', 'throw toss'],
  ['be', 'is are be was have has'],
  ['play', 'play'],
];
const KOS = KO.flatMap(([v, s]) => s.split(' ').map((x): [string, Verb] => [x, v])).sort((a, b) => b[0].length - a[0].length);
const ENS = new Map(EN.flatMap(([v, s]) => s.split(' ').map((x): [string, Verb] => [x, v])));
/** The verb a Korean word begins with, and what is left after its stem. */
export function verbKo(word: string): { v: Verb; stem: string; rest: string } | undefined {
  for (const [stem, v] of KOS) if (word.startsWith(stem)) return { v, stem, rest: word.slice(stem.length) };
  return undefined;
}
/** The verb of an English word, whatever its ending. */
export function verbEn(word: string): Verb | undefined {
  const w = word.toLowerCase();
  const shapes = [w, w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/([a-z])\1ing$/, '$1'), w.replace(/(ch|sh|s|x|o)es$/, '$1'), w.replace(/ies$/, 'y'), w.replace(/s$/, ''), w.replace(/ed$/, ''), w.replace(/d$/, ''), w.replace(/([a-z])\1ed$/, '$1')];
  for (const s of shapes) { const v = ENS.get(s); if (v) return v; }
  return undefined;
}
