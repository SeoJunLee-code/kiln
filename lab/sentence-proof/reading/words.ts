// The words the second reading knows. Verbs carry the meaning of a game sentence, so they are listed
// by what they do on the screen; a noun need not be known to be read (it is read by its place in the
// sentence), and the lists of nouns only say what is usual: what hurts, what steers, what ends a way.
export type V = 'take' | 'fall' | 'come' | 'shoot' | 'break' | 'push' | 'repel' | 'cover' | 'avoid' | 'reach' | 'cross' | 'exit' | 'open' | 'survive' | 'miss' | 'touch' | 'grow' | 'faster' | 'slower' | 'win' | 'lose' | 'end' | 'bounce' | 'jump' | 'dig' | 'climb' | 'move' | 'guard' | 'cost' | 'gain' | 'runout' | 'roam' | 'chase' | 'be' | 'lit' | 'drop' | 'press' | 'start';

/** English, by the bare form. */
export const EN: Record<string, V> = {};
const en = (v: V, s: string): void => { for (const w of s.split(' ')) EN[w] = v; };
en('take', 'catch collect grab get eat pick gather take snatch scoop gobble harvest swallow munch find steal mine fetch nab feed deliver carry visit light water plant paint paddle');
en('fall', 'fall swoop dive rain descend tumble plummet'); en('drop', 'drop'); en('come', 'come approach attack march swarm rush arrive appear advance invade spawn pour'); en('press', 'press activate'); en('start', 'start begin rise');
en('chase', 'chase hunt follow pursue'); en('roam', 'roam wander patrol drift float');
en('shoot', 'shoot blast fire zap throw toss'); en('break', 'break smash destroy pop crush kill defeat explode shatter clear slay beat squash burst eliminate slice chop cut whack punch kick');
en('push', 'push shove nudge'); en('repel', 'repel fend knock'); en('cover', 'cover fill');
en('avoid', 'avoid dodge evade duck flee sidestep outrun'); en('reach', 'reach touchdown'); en('exit', 'exit escape leave'); en('cross', 'cross');
en('open', 'open unlock'); en('survive', 'survive last endure stay live'); en('miss', 'miss');
en('touch', 'touch hit bump crash collide meet stomp'); en('grow', 'grow lengthen'); en('faster', 'accelerate quicken'); en('slower', 'slow');
en('win', 'win victory'); en('lose', 'lose die fail'); en('end', 'end finish over'); en('bounce', 'bounce bat deflect ricochet'); en('jump', 'jump leap hop');
en('dig', 'dig burrow tunnel drill'); en('climb', 'climb ascend'); en('move', 'steer drive fly guide move control walk run sail pilot swim ride slide navigate roll race glide row paddle hover');
en('guard', 'guard protect defend'); en('cost', 'cost'); en('gain', 'earn score gain'); en('runout', 'expire');
const IRREGULAR: Record<string, string> = { ate: 'eat', caught: 'catch', shot: 'shoot', won: 'win', lost: 'lose', dying: 'die', fell: 'fall', broken: 'break', hitting: 'hit', digging: 'dig', getting: 'get', winning: 'win', popping: 'pop', dropping: 'drop', running: 'run', swimming: 'swim', hopping: 'hop', bumping: 'bump', zapping: 'zap', batting: 'bat', falling: 'fall', lives: 'life', leaves: 'leaf', loaves: 'loaf', wolves: 'wolf', knives: 'knife', mice: 'mouse', geese: 'goose', men: 'man', children: 'child', people: 'person', feet: 'foot', teeth: 'tooth' };
/** The bare forms a word may have, the likeliest first. */
export function bare(w: string): string[] {
  const o = [IRREGULAR[w], w];
  if (/ies$/.test(w)) o.push(w.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh|o)es$/.test(w)) o.push(w.slice(0, -2));
  if (/[^s]s$/.test(w)) o.push(w.slice(0, -1));
  if (/ing$/.test(w)) o.push(w.slice(0, -3), w.slice(0, -3) + 'e', w.slice(0, -4));
  if (/ed$/.test(w)) o.push(w.slice(0, -2), w.slice(0, -1), w.slice(0, -3));
  return o.filter((x): x is string => !!x && x.length > 1);
}
export const verbEn = (w: string): V | undefined => { for (const b of bare(w)) if (EN[b]) return EN[b]; return undefined; };
export const nounEn = (w: string): string => { if (/ies$/.test(w) && w.length > 4 && /^(zomb|cook|gen|p|t|mov|brown|roo|bir)ies$/.test(w)) return w.slice(0, -1); const b = bare(w); return IRREGULAR[w] ?? (/(ss|us|is)$/.test(w) ? w : b.length > 1 && /s$/.test(w) ? b[1] === w ? b[2] ?? w : b[1] : w); };

/** Korean: how a verb's stem begins, longest meaning first; what follows it is its ending. */
export const KO: [RegExp, V][] = [
  // Done to one, not by one: 쏘이다, 물리다, 치이다.
  [/^(쏘이|쏘여|물리면|물리고|물려|물린|찔리|찔려|먹히|먹혀|치이|치여|들키|들켜|깔리|깔려|빠지|빠져(?!나))/, 'touch'],
  [/^(밀어내|밀쳐내|쫓아내|막아내|몰아내|물리치|물리쳐|물리친)/, 'repel'],
  [/^(뛰어넘|점프|뛰어오|뛰는|뛰고|뛰며|뛰어|뛰면)/, 'jump'],
  [/^(빠져나|탈출|나가|나간|나갈|벗어나)/, 'exit'],
  [/^(떨어뜨리|떨어트리)/, 'drop'], [/^(떨어지|떨어져|떨어진|내려오|내려와|내려온|내려옵|쏟아지|쏟아져|쏟아진)/, 'fall'],
  [/^(다가|몰려|쳐들어|날아|굴러|달려|밀려|들어|튀어나|나)(오|와|온|올|옵)/, 'come'], [/^(나타나|나타난|지나가|지나다)/, 'come'],
  [/^(쫓아|따라)(오|와|온|올|다)/, 'chase'], [/^뒤쫓/, 'chase'], [/^(돌아다니|돌아다녀|떠다니|떠도|순찰)/, 'roam'],
  [/^(올라가|올라와|올라오|기어오|기어올|타고 오르)/, 'climb'],
  [/^(쏘|쏴|쏜|쏠|발사|던지|던져|던진)/, 'shoot'], [/^(누르|눌러|누른|밟으)/, 'press'], [/^(맞히|맞혀|맞힌|맞추|맞춰|명중)/, 'touch'], [/^(바꾸|바꿔)/, 'move'],
  [/^(부수|부숴|부순|부술|깨뜨|깨트|깨는|깨고|깨면|깨서|깨며|깬|깰|터뜨리|터트리|터뜨려|파괴|격추|없애|없앤|무찌르|무찔|처치|해치)/, 'break'],
  [/^(밀어|밀고|밀면|밀며|미는|민다|밀기)/, 'push'], [/^(덮|채우|채워|올려놓|올려 놓)/, 'cover'],
  [/^(피하|피해|피한|피할|비키|도망)/, 'avoid'], [/^(건너|횡단)/, 'cross'], [/^(도착|도달|다다르|다다라|들어가|돌아가|돌아오|돌아와|돌아간|데려다|옮기|옮겨)/, 'reach'], [/^(배달|나르|날라)/, 'take'],
  [/^(열고|열면|여는|열어|연다|열기|열리)/, 'open'], [/^(버티|버텨|버틴|살아남|견디|견뎌)/, 'survive'], [/^(놓치|놓쳐|놓친)/, 'miss'],
  [/^(닿|부딪|맞으면|맞을|충돌|만나|잡히|걸리|밟|스치)/, 'touch'],
  [/^(길어지|길어져|길어진|커지|커져|늘어나|자라|자란)/, 'grow'], [/^(빨라지|빨라져|빨라진)/, 'faster'], [/^(느려지|느려져|느려진)/, 'slower'],
  [/^(이기|이긴|이겨|승리|성공|클리어)/, 'win'], [/^(지는|지면|진다|져요|죽|패배|실패)/, 'lose'], [/^(끝나|끝난|끝내|끝$|종료)/, 'end'],
  [/^(튕기|튕겨|튀기|튀는|튀며|튀어|받아치|받아쳐)/, 'bounce'],
  [/^(먹|받아|받는|받으|받고|받기|줍|주워|주우|모으|모아|모은|모을|잡|수집|얻|캐|따는|따고|따서|따면|따먹|챙기|챙겨|건지|건져|찾|담|구하|구해)/, 'take'],
  [/^(파고|파서|파는|파내|파며|파면|파기|굴착)/, 'dig'], [/^(지키|지켜|보호|방어|막아|막는|막기)/, 'guard'],
  [/^(오르|올라|오른)/, 'climb'], [/^(가야|가는|가면|가서|간다|가기|찾아가|찾아간|걸어가)/, 'reach'], [/^(막으|막고|막은)/, 'guard'], [/^(썰|자르|잘라|베)/, 'break'], [/^(끄|꺼|켜고|켜면|켜서)/, 'take'], [/^(깎이|깎여|감점|잃)/, 'cost'], [/^(얻으|득점|내면|내는|낸|내고)/, 'gain'], [/^(떨어지기|바닥나|바닥난|다 되)/, 'runout'], [/^(켜진|켜지|빛나)/, 'lit'],
  [/^(움직|조종|몰고|모는|몰아|운전|달리|달려|헤엄|날아|나는|걸어|미끄러)/, 'move'],
];
export const verbKo = (w: string): V | undefined => KO.find(([re]) => re.test(w))?.[1];

const set = (s: string): Set<string> => new Set(s.split(' '));
/** Hurts whoever the keys move, when nothing else is said of it. */
export const FOE = set('ghost zombie monster enemy bomb spike meteor asteroid missile rocket shark bee wasp spider snake wolf bat skeleton lava fire trap mine guard robot alien car truck traffic bus rock boulder obstacle barrier cactus thorn laser bullet storm lightning hawk eagle crocodile alligator dragon demon thief police iceberg icicle hazard dog cat fox bear crab jellyfish 유령 귀신 적 몬스터 괴물 좀비 폭탄 가시 운석 미사일 상어 벌 말벌 거미 뱀 늑대 박쥐 해골 용암 불 함정 경비원 경비 로봇 외계인 차 자동차 트럭 버스 바위 돌 장애물 선인장 레이저 총알 번개 독수리 악어 용 도둑 경찰 빙산 고드름 강아지 개 여우 곰 게 해파리 악당 화살');
/** What is steered when a sentence names nobody else. */
export const RIDE = set('car truck motorcycle bike 자동차 차 트럭 오토바이 자전거 shark 상어 ship spaceship boat car plane rocket submarine frog cat dog snake bird fish robot knight wizard penguin rabbit bunny hero player miner paddle bee duck bear fox monkey hamster ninja pirate astronaut diver explorer basket balloon tank helicopter squirrel mouse chicken turtle dragon 우주선 배 비행기 로켓 잠수함 개구리 고양이 강아지 개 뱀 새 물고기 로봇 기사 마법사 펭귄 토끼 주인공 광부 막대 패들 꿀벌 오리 곰 여우 원숭이 햄스터 닌자 해적 우주인 잠수부 탐험가 바구니 풍선 탱크 헬리콥터 다람쥐 생쥐 닭 거북이 병아리 요정');
/** A place to get to. */
export const GOAL = set('exit door gate flag home house pond shore finish top surface nest castle portal goal island bank tower treasure 출구 문 깃발 집 연못 강가 결승선 꼭대기 정상 둥지 성 포털 골 섬 탑 도착점 목적지 보물');
/** A kind of game, or where it is: no thing on the screen, but it says how one moves. */
export const GENRE: Record<string, string> = { maze: 'maze', labyrinth: 'maze', 미로: 'maze', puzzle: 'puzzle', 퍼즐: 'puzzle', warehouse: 'puzzle', 창고: 'puzzle', arcade: '', platformer: 'jump', runner: '', race: '', 달리기: '', 플랫포머: 'jump', shooter: '', 슈팅: '', 액션: '' };
export const RIVER = set('river stream canyon tunnel 강 강물 계곡 협곡 터널');
export const COLOR: Record<string, string> = { red: 'red', green: 'green', blue: 'blue', yellow: 'yellow', white: 'white', black: 'black', purple: 'purple', orange: 'orange', pink: 'pink', golden: 'gold', gold: 'gold', brown: 'brown', gray: 'gray', grey: 'gray', silver: 'silver', 빨간: 'red', 빨강: 'red', 붉은: 'red', 초록: 'green', 초록색: 'green', 파란: 'blue', 파랑: 'blue', 푸른: 'blue', 노란: 'yellow', 노랑: 'yellow', 하얀: 'white', 흰: 'white', 검은: 'black', 까만: 'black', 보라색: 'purple', 보라: 'purple', 주황색: 'orange', 분홍색: 'pink', 분홍: 'pink', 황금: 'gold', 금색: 'gold' };
export const SPEED: Record<string, number> = { fast: 1.5, quick: 1.5, speedy: 1.5, slow: 0.6, 빠른: 1.5, 느린: 0.6, 빠르게: 1.5, 천천히: 0.6, slowly: 0.6, quickly: 1.5 };
export const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, single: 1, 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 스물: 20, 서른: 30, 마흔: 40, 쉰: 50, 예순: 60, 백: 100 };
/** What a number counts, when it is no thing on the screen. */
export const UNIT: Record<string, string> = { second: 'second', sec: 'second', s: 'second', minute: 'minute', 초: 'second', 분: 'minute', point: 'point', goal: 'point', 골: 'point', pt: 'point', 점: 'point', 점수: 'point', score: 'point', life: 'life', heart: 'life', hp: 'life', 목숨: 'life', 생명: 'life', 하트: 'life', time: 'time', 번: 'time', 회: 'time', 개: 'piece', 마리: 'piece', 명: 'piece', 대: 'piece', 장: 'piece', 차선: 'lane', lane: 'lane' };
export const AIR = set('air oxygen fuel battery energy 공기 산소 연료 배터리 기름');
/** Said of the mood, not of a rule. */
/** Where it is set: said of the picture, not of a rule. */
export const SETTING = set('forest sea ocean space desert jungle city town village snow ice night cave castle farm garden kitchen beach sky dungeon street park field mountain swamp 숲 숲속 바다 바닷속 우주 사막 정글 도시 마을 눈밭 얼음 동굴 농장 정원 부엌 해변 하늘 던전 공원 들판 산 늪 밤 거리 골목');
/** What is shot, not what is shot at. */
export const SHOT = set('gun bullet arrow laser missile rocket snowball ball fireball bow cannon 총 총알 화살 레이저 미사일 활 대포 눈덩이 눈뭉치 불덩이 공');
export const MOOD = set('cute fun funny cozy spooky dark calm relaxing simple tiny little big small giant huge happy silly classic retro neon beautiful peaceful scary dreamy hungry brave lazy sleepy angry magic magical haunted snowy rainy 귀여운 재미있는 재밌는 무서운 어두운 조용한 간단한 작은 큰 커다란 거대한 신나는 예쁜 아름다운 평화로운 배고픈 용감한 게으른 졸린 화난 마법의 눈 오는 고요한 단순한');
