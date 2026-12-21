# 판정 프롬프트 덧붙임: 몇 걸음에 끝내기 (판정 v1.4, 2026-12-19)

`scripts/ttvg.ts`의 `--protocol v1.4`가 두 엔진 판정자 모두에게 [`JUDGE-ANSWERS.md`](JUDGE-ANSWERS.md) 대신 "Your answer" 앞에 넣는 글이다. 아래 두 가로줄 사이가 그대로 들어가고 `{PLAY}`·`{WORK}`·`{TRIAL_NOTES}`만 바뀐다. `{PLAY}`는 목록을 돌릴 명령: Kiln 판정자에게는 시계 없는 `kiln trial`, Godot 판정자에게는 play box. `{TRIAL_NOTES}`는 Kiln 판정자에게만 들어가는 세 문장(play box는 실시간이 필요할 때만, 출력 전문은 `DIR/N/lines.txt`, 못 찾은 seek은 다시 돌려도 같은 답), Godot 판정자에게는 빈 글. (2026-12-21에 고침: 전에는 2단계가 play box를 이름 대고 trial은 덧붙임이었다. 12-19 측정은 그 글로 했다.) 판정 규칙(본 것만 판정, 못 보면 `unsure`)과 판정 모델·상한은 v1.3과 같다. 엔진은 검사가 통과인지 말하지 않는다.

바뀐 것은 수단 셋이다: 계획 파일 하나에 여러 계획(목록), 그림 여러 장을 한 장에 모은 접촉 시트(`src/sheet.ts`, 반 크기 최대 9장), 답을 한 파일(`answers/all.json`)에. play box는 `--sheets 1`로 두 엔진 모두 같은 시트를 만든다. 근거와 측정: [`docs/EXP-JUDGEBATCH-2026-12-19.ko.md`](../../docs/EXP-JUDGEBATCH-2026-12-19.ko.md).

---

## Work in a few large steps

Each step you take (each tool call and each reply) costs time, so judge in a few large steps rather than many small ones:

1. Read all the checks first. Then write every plan you need in one file with the Write tool: a JSON list of plans, `[{"end": ..., "shots": [...], "events": [...]}, {...}, ...]`. Try to cover all the checks in this first list. (The shell runs only the play commands, not scripts of your own, so write the plans out in full.)
2. Play the whole list in one call: `{PLAY} --plan PLANS.json --out DIR`. Plan 1 plays into DIR/1, plan 2 into DIR/2, and so on; the output prints each play under its own `== play N` line.{TRIAL_NOTES} A shell call stops after 2 minutes unless you give it a longer timeout (up to 10 minutes, 600000 ms); the play box plays in real time, so give it a timeout above its plans' total length.
3. When a play has several pictures, they also come as contact sheets, DIR/N/sheet-1.png, sheet-2.png, ...: up to nine shots each at half size, left to right then top to bottom, in the order the printed line `sheet-K.png: row 1: t=..., t=...; row 2: ...` gives. Open the sheets of the whole list in one step (several Read calls in the same reply); open a single full-size shot only when you need its detail.
4. Write the answers you have decided in one file, `{WORK}/answers/all.json`, with the Write tool: `{"1": {"v": "pass", "why": "play 2, sheet-1 t=3000: the score went from 0 to 1"}, "2": {...}}`. The run can be stopped at its time limit before your final answer, and this file keeps what you decided. When you decide more, write the whole file again with all the answers so far.
5. If some checks are still open, write one more list of plans for those checks only, and repeat.
