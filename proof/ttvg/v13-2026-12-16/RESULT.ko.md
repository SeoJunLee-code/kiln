# TTVG 판정 v1.3: 정의와 첫 측정 (갈래 ② 2차, 2026-12-16)

1차 결과 [`trial-2026-12-16/RESULT.ko.md`](../trial-2026-12-16/RESULT.ko.md)의 "4. 하지 않은 것"을 마친 기록이다. 판의 정의는 [`PROTOCOL-v1.3.ko.md`](../PROTOCOL-v1.3.ko.md), Godot 쪽 공정성 결정은 [`JUDGE-TRIAL.md`](../JUDGE-TRIAL.md) "공정성". 아래 수치는 모두 스크립트로 잰 값이다(`scripts/ttvg.ts judge`의 `run.json`, Godot 시간은 바이너리를 감싼 시계).

## 1. 무엇을 했나

| 일 | 어디에 |
|---|---|
| v1.3 판정 정의: Kiln 판정자는 기본으로 `kiln trial`, 두 엔진 판정자는 검사별 답 파일. `--protocol v1.2`가 옛 판정 | `scripts/ttvg.ts` `PROTOCOL`·`judgeKit`, `PROTOCOL-v1.3.ko.md`, `JUDGE-ANSWERS.md` |
| 검사별 답을 그때그때 `answers/N.json`으로. 마지막 JSON > 답 파일 > `unsure` | `readAnswers`, `parseVerdict(reply, count, answers)` |
| 상한에 끊긴 로그의 비용: `result` 줄이 없으면 요청별 usage × 정가. 출력 토큰은 `--include-partial-messages`의 `message_delta`에서 | `runPrice`, `keptLine`, `scripts/agentcost.ts` `requests` |
| 2026-12-16 판정 네 번을 원장에 기록(after 두 번 $1.37·$1.28, before 두 번은 값 모름: 상한 $2로 적고 note에 "UNKNOWN, upper bound") | `bench/agent-runs.jsonl` `source: ttvg-trial-2026-12-16` |
| Godot play box 속도 측정(공정성 근거) | [`godot-playbox-speed.md`](godot-playbox-speed.md) |
| v1.3 LLM 판정 1회(S4 Kiln) | `S4-kiln-1/` |

## 2. 상한에 걸린 실행을 흉내 낸 시험

`tests/ttvg.test.ts` "a judge stopped at its time cap keeps the answers it wrote, and its price is read from usage (v1.3)": claude 대신 node 스크립트가 판정자의 stream-json 줄(요청 두 개)을 쓰고 `answers/1.json`·`answers/3.json`을 남긴 뒤 멈추지 않는다. 실행기(`runClaude`)는 2초 상한에 끊고, `cut: true`, 답 1(pass)·3(fail)은 파일에서, 2는 `unsure`, 가격은 usage에서 $0.268, 원장 줄 note에 "stopped at the time cap"이 나온다. 같은 파일의 두 시험이 프롬프트 조립(v1.3 Kiln·Godot, v1.2)과 답 고르는 순서(반쯤 쓴 파일은 버림)를 본다.

## 3. 끊긴 로그의 가격을 실제 로그로 확인

v1.3 S4 판정 로그(끝까지 돈 것, `result` 줄 $1.0685)에서 `result` 줄을 지우고 요청별 usage로 다시 계산했다:

| | 입력 | 캐시 쓰기 | 캐시 읽기 | 출력 | 가격 |
|---|---|---|---|---|---|
| `result` 줄 | 54 | 63,171 | 949,686 | 18,649 | $1.0685 |
| assistant 줄의 usage 합 | 54 | 63,171 | 949,686 | **1,093** | $0.7174 (67%) |

입력과 캐시는 정확히 같고 출력만 모자랐다. assistant 줄의 `output_tokens`는 응답이 시작될 때의 값이다. `--include-partial-messages`를 주면 응답마다 `message_delta`에 최종 출력 토큰이 나온다(Haiku 한 번: assistant 줄 6, `message_delta` 108, 끊긴 것으로 친 로그의 계산값 $0.000681 = `result` 줄 $0.00068129). v1.3 실행은 이 플래그를 쓰고, 로그에는 흐름 줄 중 `message_start`·`message_delta`만 남긴다(그 Haiku 로그 26,333 → 16,430바이트).

원장에서 이 결함으로 $0이 된 줄: `ttvg-v1` 판정 네 줄(S1-kiln-2 판정 0·2, S1-kiln-3 판정 0·1, 모두 1,200초). 로그가 저장소에 없어 다시 계산하지 못했다.

## 4. Godot play box는 이미 시계에 묶여 있지 않았다

v1.2 판정자 계획 12개를 같은 play box로 다시 돌렸다(4 CPU, GPU 없음, Godot 4.7.2 공식 zip, SHA-512 확인, Mesa llvmpipe 소프트웨어 렌더러). 전체 표는 [`godot-playbox-speed.md`](godot-playbox-speed.md).

| | 계획 게임 시간 대비 |
|---|---|
| Godot 게임 실행만 (`--fixed-fps 60`, 프레임 번호로 입력) | 0.27~0.57배, 중앙 **0.335** (약 3배 빠름) |
| Godot play box 호출 한 번 전체 (가져오기 두 번 등 고정 7~9.5초 포함) | 0.38~4.66배, 중앙 0.73 |
| Kiln play box (Chrome, 실시간 키 입력), 46초 계획 | 1.11배 |
| Kiln `kiln trial` (1차 결과: 16~126초 계획 25개, 그림 포함) | 한 계획 3.9~5.1초 (합 105초 / 1,628초 = 0.064배) |

그래서 Godot에게 시계 없는 재생을 따로 줄 필요가 없었다. v1.2에서 시계에 묶인 쪽은 Kiln이었다. 줄·`seek`·상태 해시는 Kiln 엔진의 기능이라 Godot에게 실행기가 만들어 주지 않는다(`JUDGE-TRIAL.md` "공정성").

## 5. v1.3 LLM 판정 1회: S4 Kiln 1

같은 게임(`proof/ttvg/v12/S4-kiln-1/run/game`)을 v1.2가 판정한 값과 나란히 놓았다. 조건은 같다(Opus medium, $2, 1,200초). 한 번씩이라 차이를 결론으로 쓰지 않는다.

| | v1.2 (2026-12-10, `v12/S4-kiln-1/series.json`) | v1.3 (2026-12-16, `S4-kiln-1/run.json`) |
|---|---|---|
| 판정 | 14/14 통과 | **14/14 통과** |
| 시간 | 254초 | **225초** (모델 156초, trial 21초, play box 47초) |
| 비용 | $1.06 | **$1.07** |
| 플레이 | play box 5 | trial 6 + play box 4, 그림 34장 |
| 답 파일 | – | 14개(마지막 JSON과 같음, `fromFiles` 0) |

S4(마우스 UI, 판정이 원래 4분 안팎)에서는 trial이 시간·비용을 거의 바꾸지 않았다. `verdict.json`의 근거 글에서 trial 플레이를 든 검사는 9~12와 14(단축키, 속도, 같은 무작위 판, 되돌리기)이고, 드래그·칸 좌표 검사(2~4)는 다른 플레이를 들었다. trial의 효과가 큰 곳은 S1처럼 살아남기를 찾아야 하는 검사였다(1차: v1.2 두 번 상한에 답 없음, trial 두 번 12/12, 3~6분). 상한에 걸리지 않았으므로 답 파일은 이번에는 쓰이지 않았다. 판정자는 14개를 모두 그때그때 썼다(처음 한 번은 셸 `printf`로 쓰려다 허용 밖이라 거절되고 Write로 썼다).

지출: 이 판정 $1.0685 + Haiku 확인 $0.0007(둘 다 원장).

## 6. 하지 않은 것

- **S2 Kiln, Godot 쪽 v1.3 판정, 반복.** 이번은 S4 Kiln 한 번이다. 전체 TTVG 재측정(18시리즈)은 사용자 비용 승인 대기로 범위 밖.
- **상한에 걸린 v1.3 판정의 실제 사례.** 답 파일이 상한에서 살아남는 것은 흉내 낸 시험으로만 확인했다.
- **v1.2 `$0` 줄 네 개와 before 두 번의 실제 가격.** 로그가 없다.
