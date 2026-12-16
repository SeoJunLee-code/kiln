# 판정 프롬프트 덧붙임: 엔진의 빠른 플레이 (`kiln trial`, 2026-12-16)

`scripts/ttvg.ts judge --trial`이 Kiln 게임의 판정자에게 [`JUDGE-PROMPT.md`](JUDGE-PROMPT.md)의 "How you play" 절 뒤에 덧붙이는 글이다. 아래 두 가로줄 사이가 그대로 들어가고 `{TRIAL}`만 바뀐다. 판정 규칙(본 것만 판정, 못 보면 `unsure`)은 그대로다. 판정자는 계획과 목표를 명세에서 스스로 쓰고, 그림과 줄을 스스로 읽는다. 엔진은 검사가 통과인지 말하지 않는다.

TTVG v1·v1.2 프로토콜의 일부가 아니다: v1.2 측정은 이 글 없이 했다. 이 덧붙임을 쓰는 측정은 프로토콜 판을 올리고(예: v1.3), Godot 쪽에도 같은 종류의 수단을 줄지 그때 정한다.

---

## A faster way to play this game

This game's engine can also play a plan without the clock:

    {TRIAL} --plan PLAN.json --out DIR

It takes the same PLAN.json as the play box and plays it the way the game's page does, but as fast as the machine goes (a 3-minute plan takes seconds). The pictures are drawn by the game's own page at the same moments. For each shot it also prints one line: the text on the screen, the colour that covers most of it, and a state hash. It adds three things to a plan:

- `"every": 500` prints such a line every 500 ms, without a picture (`end` may be up to 600000 here, `every` at most 600 lines).
- A `seek` event asks the engine to find a play from that moment until a text shows, dropping plays where another text shows on the way: `{"t": 1200, "seek": {"see": "Distance (\\d+) m", "least": 1000, "avoid": "Run over", "keys": ["Space"]}}`. `see` and `avoid` are regular expressions matched against each line of text on the screen; with `least`, the number caught by the group in `see` must be at least that. The engine tries plays of those keys, each held or not in steps of 250 ms (`"step"`), up to 120000 ms (`"within"`). Times after a seek count from the moment it found, so you can go on from there (press P, take shots). It prints whether it found one.
- DIR/plan.json is the play it made with every key spelled out: give it to the play box to watch the same play in real time.

Use whichever you like. Everything you decide still rests on what you saw in the pictures and the lines.
