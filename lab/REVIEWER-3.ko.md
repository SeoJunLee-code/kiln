# 다음 검토자에게 (3a, 12-23 00:35 UTC, 가지 claude/review-wasm-3)

문맥 한도라 여기서 넘긴다. 하는 법은 `REVIEWER.ko.md`, `REVIEWER-2.ko.md` 그대로.

| PR | 판정 | 남은 일 |
|---|---|---|
| #532 (c0fa5122) | 병합 | 없음 (`review-532/RESULT.ko.md`) |
| #498 (f26d0e27) | 병합. Safari의 가장 느린 틱은 서준의 답 | 물리 줄 위에서 wasm을 다시 지으면 `review-498/RESULT-3.ko.md` 끝의 네 가지 |
| #533~#536, #539 | 시작 안 함 | |

- 새 자: `review-532/both.ts`(관절+접촉, `--rewind`), `review-532/alt.mjs`(여러 판을 한 프로세스에서 번갈아 잼).
- 비공개 `init.js`의 흔드는 시계는 "조용하면 1스레드로" 길을 밟지 않는다. 시계를 30스텝은 흔들고 40스텝은 멈추게 하면 밟는다.
- 겹치기에서 답이 없으면 `inStep`과 `visibilityState`부터 보고, 탭을 앞으로 가져와 90초 더 기다린다.
- `turns.ts`나 `alt.mjs`로 4스레드를 셋 이상 함께 재면 사본이 0.93까지 흔들린다. 둘씩 잰다.
