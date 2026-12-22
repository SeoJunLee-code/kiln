// What a part's role suggests about its shape: a round thing is drawn round, a pole tall and thin.
// Only a leaning: sizes, counts and places come from the spec alone, a role that is not here is
// made all the same, and the object's name is never read.

export interface Hint {
  /** Drawn as: a box, a round bar (along its longest side) or disc (along its shortest), a cone, a dome, a ball. */
  shape?: 'box' | 'round' | 'cone' | 'dome' | 'ball';
  /** Its height against the parts above and below it. */
  build?: 'tall' | 'flat';
  /** Open on this side, when it holds other parts. */
  open?: 'front' | 'top';
}

const HINTS: [RegExp, Hint][] = [
  [/\b(cones?|spires?|funnels?|tips?)\b|고깔|원뿔|콘$/i, { shape: 'cone', build: 'tall' }],
  [/\b(balls?|globes?|spheres?|orbs?|bulbs?|berr(y|ies)|scoops?)\b|공$|구슬|전구|방울|열매/i, { shape: 'ball' }],
  [/\b(domes?|caps?|mounds?)\b|돔|반구/i, { shape: 'dome', build: 'flat' }],
  [/\b(cups?|mugs?|pots?|buckets?|vases?|bowls?|wells?|basins?|baskets?)\b|냄비|컵|병$|화분|양동이|바구니|대야|그릇|우물/i, { shape: 'round', open: 'top' }],
  [/\b(wheels?|tyres?|tires?|discs?|disks?|dials?|coins?|rims?|hubs?|knobs?|buttons?|gears?|bolts?|rivets?|burners?|drums?|barrels?|cans?|bottles?|tanks?|candles?|logs?|trunks?|stems?)\b|바퀴|원판|단추|버튼|손잡이|볼트|드럼|(?<!몸)통$|초$/i, { shape: 'round' }],
  [/\b(legs?|poles?|posts?|columns?|pillars?|masts?|rods?|shafts?|stands?|necks?|stalks?|chimneys?|rungs?)\b|다리$|기둥|줄기|장대|봉$|막대|굴뚝|목$/i, { shape: 'round', build: 'tall' }],
  [/\b(seats?|stools?|plates?|trays?)\b|방석|접시|쟁반/i, { build: 'flat' }],
  [/\b(bases?|tops?|lids?|covers?|boards?|shelf|shelves|slabs?|decks?|floors?|feet|foot|steps?|mats?|cushions?|pads?|platforms?|counters?|brims?)\b|받침|판$|상판|뚜껑|덮개|선반|앉는|발$|바닥|계단|매트|쿠션|덮개/i, { build: 'flat' }],
  [/\b(crates?|planters?|bins?|troughs?|tubs?|sinks?|pools?|boxes|box)\b|상자|욕조|수조|함$/i, { open: 'top' }],
  [/\b(cabinets?|cupboards?|bookcases?|shel(f|ving) units?|frames?|lockers?|wardrobes?|racks?|case|carcass|body)\b|몸통|장$|틀$|진열대|본체/i, { open: 'front' }],
];

export function hintOf(role: string): Hint {
  const out: Hint = {};
  for (const [re, h] of HINTS) if (re.test(role)) for (const [k, v] of Object.entries(h)) if (!(k in out)) (out as Record<string, string>)[k] = v;
  return out;
}
