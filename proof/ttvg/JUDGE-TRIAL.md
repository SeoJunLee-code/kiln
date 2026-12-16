# 판정 프롬프트 덧붙임: 엔진의 빠른 플레이 (`kiln trial`, 2026-12-16)

`scripts/ttvg.ts judge --trial`이 Kiln 게임의 판정자에게 [`JUDGE-PROMPT.md`](JUDGE-PROMPT.md)의 "How you play" 절 뒤에 덧붙이는 글이다. 아래 두 가로줄 사이가 그대로 들어가고 `{TRIAL}`만 바뀐다. 판정 규칙(본 것만 판정, 못 보면 `unsure`)은 그대로다. 판정자는 계획과 목표를 명세에서 스스로 쓰고, 그림과 줄을 스스로 읽는다. 엔진은 검사가 통과인지 말하지 않는다.

TTVG v1·v1.2 측정은 이 글 없이 했다. **v1.3 판정([`PROTOCOL-v1.3.ko.md`](PROTOCOL-v1.3.ko.md))에서는 Kiln 판정자에게 늘 이 글이 들어간다**(`scripts/ttvg.ts` `judgeKit`). v1.2에서 `--trial`을 주면 이 글만 더한 판정이 된다(2026-12-16 전/후 실행).

## 공정성: Godot 판정자에게 같은 종류의 수단을 주는가 (2026-12-16 결정)

**결정: 따로 만들어 주지 않는다.** Godot 판정자는 v1.2와 같은 play box를 쓰고, 두 엔진 판정자 모두 v1.3의 답 파일(`JUDGE-ANSWERS.md`)을 받는다. 근거:

1. **시계 없는 재생은 Godot 쪽에 이미 있었다.** play box는 v1부터 Godot을 `--fixed-fps 60`으로 띄우고 계획을 프레임 번호로 넣는다(`scripts/ttvg/playbox.ts` `godotAutoload`). Godot의 이 플래그는 실시간 맞추기를 끄므로, 게임은 벽시계가 아니라 그리는 속도에 묶인다. 이 컨테이너에서 잰 값(4 CPU, GPU 없음, Godot 4.7.2 공식 zip, SHA-512 확인, Mesa llvmpipe 소프트웨어 렌더러, v1.2 판정자 계획 12개, S1-godot-1·2와 S4-godot-1): 게임 실행만 보면 계획 게임 시간의 **0.27~0.57배(중앙 0.335, 약 3배 빠름)**. play box 호출 한 번 전체는 가져오기(import) 두 번 등 고정 7~9.5초가 붙어 0.38~4.66배(중앙 0.73). 같은 날 Kiln play box(Chrome에 실제 키 입력, 실시간)는 46초 계획에 1.11배였다. 즉 v1.2에서 시계에 묶인 쪽은 Kiln이었다. v1.3은 Kiln에게 같은 종류의 수단을 **엔진 자신의 명령**(`kiln trial`)으로 주는 것이다. 표: [`v13-2026-12-16/RESULT.ko.md`](v13-2026-12-16/RESULT.ko.md).
2. **줄(화면 글자·색·상태 해시)과 `seek`은 Kiln 엔진의 기능이다.** `seek`과 상태 해시는 엔진의 결정론과 상태 스냅숏 위에서 돈다. 헌장의 비교 기준은 "같은 AI 모델 + Godot, 같은 독립 판정, **엔진의 기여만 드러나게**"다. 엔진이 사용자에게 내놓는 검증 수단은 엔진의 기여다. 실행기가 Godot용 탐색·해시를 따로 만들어 주면, 재는 것은 Godot이 아니라 실행기가 된다. Godot이 같은 기능을 공식으로 내놓는다면(예: 입력 탐색이나 결정론 재생 명령) 그때 Godot 판정자에게도 준다.
3. **같게 둔 것.** 판정 모델·effort·상한($2, 1,200초), 판정 프롬프트 본문과 규칙, play box(두 엔진 모두 그대로 있음), 답 파일. 엔진은 어느 쪽도 통과 여부를 말하지 않는다.
4. **효과를 따로 보는 방법.** 같은 Kiln 게임을 `--protocol v1.2`(play box만)와 v1.3으로 판정하면 판정 수단의 효과만 갈라진다(2026-12-16 S1-kiln-3: v1.2 두 번 모두 1,200초 상한에 답 없음, trial 두 번 12/12). TTVG 표에서는 v1.3 칸과 v1.2 칸을 섞지 않는다.

이 결정은 `--protocol v1.2`로 언제든 되돌려 잴 수 있다. 헌장의 "같은 독립 판정"을 "같은 도구"로 읽어야 한다는 판단이 나오면 v1.3의 Kiln 결과에 v1.2 대조 판정을 붙인다.

---

## A faster way to play this game

This game's engine can also play a plan without the clock:

    {TRIAL} --plan PLAN.json --out DIR

It takes the same PLAN.json as the play box and plays it the way the game's page does, but as fast as the machine goes (a 3-minute plan takes seconds). The pictures are drawn by the game's own page at the same moments. For each shot it also prints one line: the text on the screen, the colour that covers most of it, and a state hash. It adds three things to a plan:

- `"every": 500` prints such a line every 500 ms, without a picture (`end` may be up to 600000 here, `every` at most 600 lines).
- A `seek` event asks the engine to find a play from that moment until a text shows, dropping plays where another text shows on the way: `{"t": 1200, "seek": {"see": "Distance (\\d+) m", "least": 1000, "avoid": "Run over", "keys": ["Space"]}}`. `see` and `avoid` are regular expressions matched against each line of text on the screen; with `least`, the number caught by the group in `see` must be at least that. The engine tries plays of those keys, each held or not in steps of 250 ms (`"step"`), up to 120000 ms (`"within"`). Times after a seek count from the moment it found, so you can go on from there (press P, take shots). It prints whether it found one.
- DIR/plan.json is the play it made with every key spelled out: give it to the play box to watch the same play in real time.

Use whichever you like. Everything you decide still rests on what you saw in the pictures and the lines.
