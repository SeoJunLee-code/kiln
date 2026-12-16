# 판정 프롬프트 덧붙임: 검사별 답을 그때그때 파일로 (TTVG v1.3, 2026-12-16)

`scripts/ttvg.ts`가 v1.3 판정자에게 [`JUDGE-PROMPT.md`](JUDGE-PROMPT.md)의 "## Your answer" 절 바로 앞에 덧붙이는 글이다. 아래 두 가로줄 사이가 그대로 들어가고 `{WORK}`만 바뀐다. 두 엔진의 판정자에게 같은 글이 간다.

왜: v1.2까지 답은 마지막 JSON 하나로만 나왔다. 판정이 1,200초 상한에 걸리면 그때까지 본 것이 모두 사라졌다(S1-kiln-3 두 라운드 2,402초, 2026-12-16 before 실행 두 번). 이제 판정자는 검사 하나를 정할 때마다 `{WORK}/answers/N.json`을 쓴다. 실행기는 마지막 JSON에 있는 검사는 그것을, 없는 검사는 답 파일을, 둘 다 없으면 `unsure`("no answer for this check")를 쓴다(`verdictOf`). 판정 규칙(본 것만 판정, 못 보면 `unsure`)은 그대로다.

---

## Write each answer as soon as you decide it

The run can be stopped at its time limit before you write your final answer. So as soon as you decide a check, write that one answer to its own file, `{WORK}/answers/N.json` for check N, with the Write tool:

    {"v": "pass", "why": "play 2, shot-003000.png: the score went from 0 to 1"}

If you change your mind later, write the file again. Answers in your final JSON are the ones that count; the files keep what you decided if the run is stopped first.

---
