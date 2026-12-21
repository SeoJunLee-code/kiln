# TTVG 판정 v1.3 (2026-12-16)

[`PROTOCOL.ko.md`](PROTOCOL.ko.md)(v1, v1.1, v1.2)에서 **판정만** 바꾼 판이다. 명세, 제작 모델·프롬프트·예산·상한, 판정 모델(`claude-opus-5-5` medium), 판정 한 번의 상한($2, 1,200초), 판정 규칙(본 것만 판정, 못 보면 `unsure`), 순서, 지표 정의는 v1.2 그대로다. `scripts/ttvg.ts --protocol v1.3`이 이 판정이고, `--protocol v1.2`를 주면 옛 판정을 그대로 돈다. (2026-12-21까지 기본이었다. 지금 기본은 v1.4, PR #339, [`PROTOCOL.ko.md`](PROTOCOL.ko.md) 마지막 절.)

## 바뀐 것

1. **검사별 답을 그때그때 파일로 (두 엔진).** 판정자는 검사 하나를 정할 때마다 `answers/N.json`(`{"v", "why"}`)을 쓴다. 프롬프트는 [`JUDGE-PROMPT.md`](JUDGE-PROMPT.md) 본문 그대로에 [`JUDGE-ANSWERS.md`](JUDGE-ANSWERS.md)를 "## Your answer" 앞에 덧붙인 것이다. 실행기가 검사의 답을 고르는 순서: 마지막 JSON에 있으면 그것, 없으면 답 파일, 둘 다 없으면 `unsure`("no answer for this check"). 답 파일에서 온 검사 번호는 `verdict.json`의 `fromFiles`에 남는다. 라운드마다 `answers/`를 비우고 시작한다(앞 라운드의 답이 넘어오지 않게).
   - 왜: v1.2까지는 1,200초 상한에 걸리면 본 것이 모두 사라졌다. S1-kiln-3은 두 라운드 2,402초 동안 답이 0개였고, 2026-12-16 before 실행 두 번도 그랬다([`trial-2026-12-16/RESULT.ko.md`](trial-2026-12-16/RESULT.ko.md)).
2. **Kiln 판정자는 `kiln trial`도 갖는다.** play box는 그대로 있고, [`JUDGE-TRIAL.md`](JUDGE-TRIAL.md)의 글이 "## The spec the game was built from" 앞에 덧붙는다. 명령은 `node trial.mjs`(판정 폴더 밖의 게임 사본에 `kiln trial`을 거는 한 줄짜리)이고 허용 도구에 `Bash(node trial.mjs:*)`가 더해진다. Godot 판정자에게 같은 종류의 수단을 따로 만들어 주지 않는 이유는 `JUDGE-TRIAL.md` "공정성"에 적었다.
3. **상한에 끊긴 실행의 비용.** 끊긴 로그에는 마지막 `result` 줄(값을 적은 줄)이 없어서 v1.2까지는 $0으로 읽혔다(원장의 `ttvg-v1` 판정 네 줄: S1-kiln-2 판정 0·2, S1-kiln-3 판정 0·1). 이제 `result` 줄이 없으면 요청마다의 `usage`에 정가를 곱해 더한다(`scripts/agentcost.ts` `cacheReport`, 캐시 쓰기는 로그가 나눈 5분·1시간 값). 원장 줄의 `note`에 "stopped at the time cap; price from per-request usage at list price"가 붙는다. 제작 라운드에도 똑같이 적용된다.
   - 요청마다의 출력 토큰은 assistant 줄에 없다. 그 줄의 `output_tokens`는 응답이 시작될 때의 몇 토큰이다(v1.3 S4 판정 로그: 합 1,093, 실제 18,649. 입력·캐시 쓰기·캐시 읽기는 `result` 줄과 정확히 같았다). 그래서 v1.3 실행은 `claude -p`에 `--include-partial-messages`를 더하고, 실행기는 그 흐름 중 `message_start`(요청 id)와 `message_delta`(최종 usage) 줄만 로그에 남긴다(`keptLine`). `requests()`는 `message_delta`의 출력 토큰을 쓴다. Haiku 한 번으로 확인: 끊긴 것으로 친 로그의 계산값 $0.000681, `result` 줄 $0.00068129.

## 바뀌지 않은 것: 독립성

- 판정자는 여전히 명세·검사 표·플레이 명령만 받는다. 제작 로그, `done.txt`, 게임 소스는 받지 않는다.
- 엔진은 검사가 통과인지 말하지 않는다. `kiln trial`이 내는 것은 관측(그림, 화면 글자, 화면 대부분의 색, 상태 해시)뿐이다. `seek`도 판정자가 쓴 목표(보일 글자, 피할 글자)에 맞는 입력을 찾을 뿐이고, 그 입력으로 검사가 통과하는지는 판정자가 그림과 줄을 보고 정한다.
- 답 파일은 판정자 자신이 쓴 것이다. 실행기는 고르기만 하고 내용을 바꾸지 않는다.

## 결과를 읽는 규칙

- v1.3으로 잰 판정과 v1.2로 잰 판정은 같은 표에 섞지 않는다. 판정 수단이 다르다.
- v1.2 결과(`v12/`)는 v1.2 결과로 남는다. 판정 시간의 차이는 "판정 수단의 효과"로만 말하고, 같은 게임을 두 판으로 판정한 값이 있을 때만 말한다.
- 판정 비용에 "상한에 끊김, usage로 계산"이 붙은 줄은 정가 기준 계산값이다(계정 청구액과 다를 수 있다).

## 코드와 시험

- `scripts/ttvg.ts`: `PROTOCOL`, `PROTOCOLS`, `judgeKit`, `judgePrompt(…, { trial, answers })`, `readAnswers`, `parseVerdict(reply, count, answers)`, `runPrice`, `ledgerEntry`. `series`와 `judge` 모두 같은 키트를 쓴다.
- `tests/ttvg.test.ts`: "v1.4 is the default judge …"(v1.3의 키트도 여기서 본다), "a check the final JSON lacks comes from the answer files …", "a judge stopped at its time cap keeps the answers it wrote, and its price is read from usage (v1.3)". 마지막 시험은 claude 대신 node 스크립트가 stream-json 줄을 쓰고 답 파일 두 개를 남긴 채 멈추지 않으면, 실행기가 2초 상한에 끊고 두 답과 usage 가격($0.268)을 읽는지 본다.
