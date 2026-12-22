// Names of things, Korean and English, with a sign to draw and what such a thing usually is in a
// game. The kind is only used where the sentence does not say (then the rule is `implied`); a
// noun that is not here is a thing all the same, drawn as a plain coloured box.
export type Kind = 'foe' | 'item' | 'hero' | 'ball' | 'paddle' | 'brick' | 'box' | 'mark' | 'key' | 'door' | 'goal' | 'ward' | 'rock' | 'car' | 'place' | 'time' | 'air' | 'life' | 'score' | 'shot' | 'floor' | 'body' | 'edge' | 'game' | 'mood';
export interface Noun { words: string[]; glyph: string; kind: Kind; form?: string }
const N = (kind: Kind, list: string): Noun[] => list.trim().split('\n').map((l) => { const [glyph, words, form] = l.trim().split(' | '); return { kind, glyph: glyph === '-' ? '' : glyph, words: words.split(', '), form }; });

export const NOUNS: Noun[] = [
  ...N('hero', `
    🐱 | 고양이, 야옹이, cat, kitten
    🐶 | 강아지, 개, 멍멍이, dog, puppy
    🐸 | 개구리, frog, toad
    🐍 | 뱀, 지렁이, snake, worm
    🐰 | 토끼, rabbit, bunny
    🐧 | 펭귄, penguin
    🐻 | 곰, bear
    🦊 | 여우, fox
    🐵 | 원숭이, monkey
    🐔 | 닭, chicken, hen
    🐤 | 병아리, chick, duckling
    🦆 | 오리, duck
    🐷 | 돼지, pig
    🐮 | 소, cow
    🐴 | 말, horse
    🐑 | 양, sheep, lamb
    🐢 | 거북이, 거북, turtle, tortoise
    🐭 | 쥐, 생쥐, mouse, mice
    🐹 | 햄스터, hamster
    🐿 | 다람쥐, squirrel
    🦔 | 고슴도치, hedgehog
    🐜 | 개미, ant
    🦭 | 물개, 바다표범, seal
    🐙 | 문어, octopus
    🐬 | 돌고래, dolphin
    🐳 | 고래, whale
    🦀 | 게, crab
    🦋 | 나비, butterfly
    🐝 | 벌, 꿀벌, bee
    🚀 | 우주선, 로켓, spaceship, rocket, starship, ship
    🛸 | 비행접시, ufo, saucer
    ✈ | 비행기, 전투기, plane, airplane, jet
    🚁 | 헬리콥터, helicopter, drone, 드론
    🎈 | 풍선, 열기구, balloon
    ⛵ | 배, 돛단배, 보트, boat, sailboat, canoe, kayak, raft
    🚢 | 잠수함, submarine
    🧑 | 사람, 아이, 소년, 소녀, 꼬마, 주인공, 플레이어, person, man, woman, boy, girl, kid, child, hero, player, players, 나, 내
    👷 | 광부, miner, digger
    🥷 | 닌자, ninja
    🧙 | 마법사, wizard, witch, mage, 마녀
    🤴 | 왕자, 기사, 용사, prince, knight, warrior
    👸 | 공주, princess
    🧑‍🚀 | 우주인, 우주 비행사, 우주비행사, astronaut
    🧑‍🚒 | 소방관, firefighter, fireman
    🧑‍🌾 | 농부, farmer, gardener, 정원사
    🧑‍🍳 | 요리사, chef, cook
    👮 | 경찰, police, cop, guard, 경비원
    🕵 | 도둑, 탐정, thief, burglar, detective, spy
    🏴‍☠ | 해적, pirate
    ⛷ | 스키, 스키어, skier, snowboarder
    🏊 | 잠수부, 다이버, diver, swimmer
    🤖 | 로봇, robot
    🧲 | 자석, magnet
    🧺 | 바구니, 접시, 그릇, basket, bucket, plate, bowl, net`),
  ...N('foe', `
    👻 | 유령, 귀신, ghost, ghosts, spirit
    🧟 | 좀비, zombie
    👾 | 괴물, 몬스터, 외계인, 적, 적군, 악당, enemy, enemies, monster, alien, invader, foe, villain, bad guy
    ☄ | 운석, 소행성, 유성, 별똥별, meteor, meteors, asteroid, comet, meteorite
    💣 | 폭탄, 지뢰, bomb, mine, dynamite
    🦇 | 박쥐, bat
    🐺 | 늑대, wolf, wolves
    🦈 | 상어, shark
    🐊 | 악어, crocodile, alligator
    🕷 | 거미, spider
    🦂 | 전갈, scorpion
    🦅 | 독수리, 매, eagle, hawk, crow, 까마귀
    🔥 | 불, 불꽃, 용암, fire, flame, fireball, 불덩이, lava
    ⚡ | 번개, 벼락, 레이저, lightning, laser
    🔺 | 가시, spike, thorn
    🏹 | 화살, arrow
    🪚 | 톱날, 톱, saw
    🌵 | 선인장, cactus, cacti
    🧊 | 고드름, 얼음, 우박, icicle, ice, hail
    🌧 | 비, 빗방울, rain, raindrop
    ❄ | 눈, 눈송이, 눈덩이, snow, snowflake, snowball
    💩 | 똥, 쓰레기, poop, trash, garbage, junk
    🦟 | 모기, 파리, mosquito, fly, flies, insect, bug, 벌레
    🐉 | 용, 드래곤, dragon
    👹 | 도깨비, goblin, orc, troll, 오크, 고블린
    💀 | 해골, skeleton
    🧛 | 흡혈귀, 뱀파이어, vampire
    🌪 | 태풍, 회오리, tornado, storm`),
  ...N('rock', `
    🪨 | 바위, 돌, 암초, 장애물, 돌멩이, rock, rocks, stone, boulder, obstacle, reef, iceberg, 빙산
    🪵 | 통나무, log
    🌳 | 나무, tree`),
  ...N('car', `
    🚗 | 차, 자동차, 차들, car, cars, traffic, taxi, vehicle, 택시
    🚚 | 트럭, truck, bus, 버스
    🚂 | 기차, train
    🏍 | 오토바이, 자전거, motorcycle, bike`),
  ...N('item', `
    🐟 | 생선, 물고기, fish
    🍎 | 사과, apple, apples
    🍌 | 바나나, banana
    🍇 | 과일, 열매, fruit, fruits
    🍂 | 나뭇잎, 잎, 낙엽, leaf, leaves
    🎃 | 호박, pumpkin
    🍓 | 딸기, strawberry, berry, berries, strawberries
    🍇 | 포도, grape
    🍉 | 수박, watermelon, melon
    🍊 | 귤, 오렌지, orange
    🍑 | 복숭아, peach
    🍒 | 체리, cherry, cherries
    🥕 | 당근, carrot
    🍄 | 버섯, mushroom
    🌽 | 옥수수, corn
    🍞 | 빵, bread
    🧀 | 치즈, cheese
    🍪 | 쿠키, 과자, cookie, biscuit
    🍬 | 사탕, candy, candies, sweet, sweets
    🍩 | 도넛, donut, doughnut
    🍕 | 피자, pizza
    🍦 | 아이스크림, ice cream
    🍯 | 꿀, honey
    🍖 | 고기, 뼈다귀, meat, bone, 뼈
    🌰 | 도토리, 밤송이, acorn, nut, nuts, 견과
    🥚 | 달걀, 알, 계란, egg
    🌻 | 꽃, 해바라기, flower
    🍀 | 네잎클로버, 풀, clover, grass
    ⭐ | 별, star, stars
    🪙 | 동전, 코인, 금화, 돈, coin, coins, gold, money, treasure coins
    💎 | 보석, 다이아몬드, 광석, gem, gems, jewel, diamond, crystal, ore, ruby, 루비, 수정
    💰 | 보물, 보물상자, treasure, loot, chest
    🎁 | 선물, gift, present
    ❤ | 하트, heart
    🍼 | 우유, 물병, milk, bottle
    💧 | 물방울, 물, droplet, water drop
    🔋 | 배터리, 건전지, battery, batteries
    ✉ | 편지, 택배, letter, mail, parcel, package
    📖 | 책, book
    🧩 | 조각, 퍼즐 조각, piece
    🫧 | 비눗방울, 방울, 거품, bubble
    🧦 | 양말, sock
    🐚 | 조개, 조개껍데기, shell, pearl, 진주
    ✨ | 반딧불, 반딧불이, 빛, firefly, fireflies, spark`),
  ...N('ball', `
    ⚽ | 공, 축구공, ball, balls, puck, soccer ball, marble, 구슬`),
  ...N('paddle', `
    - | 막대, 막대기, 판, 받침대, 라켓, 패들, paddle, racket, bat paddle, bar, platform paddle`),
  ...N('brick', `
    🧱 | 벽돌, 블록, brick, bricks, block, blocks, tile, tiles`),
  ...N('box', `
    📦 | 상자, 박스, 짐, box, boxes, crate, crates`),
  ...N('mark', `
    💡 | 칸, 스위치, 표시, 발판, 자리, 과녁, 목표 지점, switch, switches, target, targets, mark, marks, button, buttons, spot, spots, plate marks, slot, slots`),
  ...N('key', `
    🔑 | 열쇠, key, keys`),
  ...N('door', `
    🚪 | 문, 대문, 철문, 자물쇠, door, doors, gate, lock`),
  ...N('goal', `
    🏁 | 출구, 결승선, 결승점, 목적지, 도착점, 골, 탈출구, exit, finish, finish line, goal, way out, destination
    🚩 | 깃발, 정상, 꼭대기, flag, summit, top, peak
    🏠 | 집, 둥지, 마을, 학교, 오두막, 굴, home, house, nest, village, school, burrow, cabin
    🏞 | 연못, 호수, 건너편, 강가, 섬, 땅, 육지, pond, lake, shore, other side, island, beach, bank, land
    🏥 | 병원, hospital
    🌙 | 달, moon`),
  ...N('ward', `
    🔥 | 모닥불, 등불, 촛불, 캠프파이어, campfire, candle, lantern, lamp, bonfire
    🏰 | 성, 기지, 요새, 탑, 왕국, castle, base, fort, tower, kingdom, fortress, city, 도시
    👶 | 아기, baby
    🌱 | 새싹, 밭, 정원, 텃밭, garden, crops, sprout, field, plant, 화분, 식물
    🎂 | 케이크, cake`),
  ...N('place', `
    - | 미로, maze, labyrinth | maze
    - | 던전, 지하 감옥, dungeon | maze
    - | 강, 강물, 급류, 계곡, 협곡, river, stream, rapids, canyon, canal | river
    - | 도로, 찻길, 차도, 길, 고속도로, road, street, highway, freeway | lanes
    - | 차선, 차로, lane, lanes | lanes
    - | 땅속, 지하, 광산, 탄광, underground, cave mine | under
    - | 우주, 하늘, 바다, 바닷속, 숲, 숲속, 들판, 사막, 창고, 방, 마당, 동굴, 부엌, 얼음판, space, sky, sea, ocean, forest, woods, desert, warehouse, room, yard, cave, kitchen, screen, 화면, world, 세계, night, 밤하늘, 밤, 농장, farm, park, 공원, 눈밭, 바닥, ground, floor, underwater | open`),
  ...N('time', `
    🌅 | 해 뜰 때, 아침, 새벽, 해돋이, 일출, 동틀 때, 밤새, 밤새도록, 날이 밝을 때, 해가 뜰 때, sunrise, dawn, morning, daybreak, sunup, daylight
    🌇 | 저녁, 해 질 때, 해가 질 때, sunset, dusk, nightfall, midnight, 자정
    ⏱ | 시간, 제한 시간, 제한시간, 타이머, time, timer, clock, the end`),
  ...N('air', `
    🫁 | 공기, 산소, 숨, air, oxygen, breath
    ⛽ | 연료, 기름, 에너지, 체력, 배터리 잔량, fuel, gas, energy, power, stamina, health`),
  ...N('life', `
    ❤ | 목숨, 생명, 기회, life, lives, chance, chances, hearts`),
  ...N('score', `
    - | 점, 점수, 득점, 골득실, point, points, score`),
  ...N('shot', `
    - | 총알, 미사일, 총, 대포, 포탄, 물총, bullet, bullets, missile, laser gun, gun, cannon, arrows shot`),
  ...N('body', `
    - | 자기 몸, 자신의 몸, 자기 꼬리, 꼬리, 몸, 자신, 자기 자신, its own body, its own tail, own tail, itself, its tail, tail, own body, yourself`),
  ...N('edge', `
    - | 벽, 가장자리, 화면 끝, 화면 밖, 벽면, 울타리, wall, walls, edge, edges, border, fence`),
  ...N('floor', `
    - | 흙, dirt, soil, earth`),
  ...N('game', `
    - | 게임, 놀이, 퍼즐, 슈팅, 러너, 플랫포머, 대결, 시합, 경주, 레이스, game, puzzle, shooter, runner, platformer, race, match, arcade, duel, 키보드, keyboard`),
];

const BY = new Map<string, Noun>();
for (const n of NOUNS) for (const w of n.words) if (!BY.has(w)) BY.set(w, n);
export const longest = Math.max(...[...BY.keys()].map((w) => w.split(' ').length));
/** The noun with this name: as written, or an English plural's singular. */
export function nounOf(word: string): Noun | undefined {
  const w = word.toLowerCase();
  return BY.get(w) ?? (/^[a-z]/.test(w) ? BY.get(w.replace(/ies$/, 'y')) ?? BY.get(w.replace(/(s|x|ch|sh)es$/, '$1')) ?? BY.get(w.replace(/s$/, '')) : /들$/.test(w) ? BY.get(w.slice(0, -1)) : undefined);
}
/** The sign drawn for what the sentence calls a thing ('' when there is none): its own, else that of its last word. */
export function glyphOf(word: string, id: string): string {
  const own = nounOf(word) ?? word.split(/\s+/).reverse().map(nounOf).find((n) => n?.glyph);
  return own?.glyph ?? (id === 'me' || /^you$/i.test(word) ? '🙂' : id === 'exit' ? '🏁' : '');
}
