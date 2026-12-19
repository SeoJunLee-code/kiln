# 실험 원장: 판정 한 번에 끝내기(v1.4 묶음 판정) + 원장 질문 2 (카드 ①, 2026-12-19)

시작점: 사용자 결정 2026-12-19(근거 보고서 https://claude.ai/artifact/FUDPvvkMh7yUZjPYjcksqG), 카드 ③ 결과 `docs/EXP-JUDGESTAGES-2026-12-19.ko.md`(#275), 원장 질문 2 `docs/EXP-PHYSBACKEND-2026-12-18.ko.md`. PR #282.

## 0. 임무 카드 (측정 전에 적음)

- 승리: 제작 쪽 검증된 게임당 토큰 30%↓, 판정 시간 30%↓, 통과율 유지(S4 3/3, S1 2/3 이상). 같은 결과면 더 싼 모델.
- 규칙: 기존 vs 묶음 각 3회, 중앙값, 잡음 15%보다 작은 차이는 "차이 없음". API 정가 합 $30 상한(닿으면 그 자리에서 멈춤).
- 토큰의 정의: 요청마다 입력 + 캐시 쓰기 + 캐시 읽기 + 출력(`scripts/agentcost.ts` `requests`)의 합. 금액(API 정가, 로그의 result 줄)을 함께 적는다.
- 못 넘으면: 원인을 이 원장과 `IMPOSSIBLE.md`에.

## 1. 무엇을 바꿨나 ($0 부분)

| 바꾼 것 | 어디 | 시험 |
|---|---|---|
| 브라우저 `close()`가 종료 뒤 3초 타이머를 풀어 줌: 그림을 그린 명령이 3초 더 살지 않는다 | `src/chrome.ts` | `tests/judgebatch.test.ts`(고치기 전 2,930 ms 더 삶 → 실패, 고친 뒤 통과) |
| `kiln trial`이 계획 목록을 받음: `--plan` 여러 번, 또는 파일 하나에 계획 배열. 각 판은 `OUT/N`, 브라우저 하나를 같이 씀, 판이 끝날 때마다 출력 | `src/trial.ts`, `src/cli.ts` | 같은 파일 |
| 접촉 시트: 그림 여러 장을 반 크기로 최대 9장(3×3) 한 장에. 글자는 넣지 않고 출력 줄이 칸마다 `t=`를 말함 | `src/sheet.ts` | 같은 파일(배치·크기·줄) |
| play box도 계획 목록, `--sheets 1`이면 두 엔진 모두 같은 시트 | `scripts/ttvg/playbox.ts` | 같은 파일 |
| 판정 v1.4: v1.3 + "몇 걸음에 끝내기"(목록 한 파일, 한 번에 실행, 시트를 한 걸음에 열기, 답은 `answers/all.json` 한 파일). 두 엔진에 같은 글, Kiln에는 trial도 목록을 받는다는 한 문장. v1.3은 그대로 | `proof/ttvg/JUDGE-BATCH.md`, `scripts/ttvg.ts` | 같은 파일, `tests/ttvg.test.ts` |
| A/B 실행기: 같은 고정 게임을 A(main 체크아웃의 v1.3 그대로)·B(이 가지의 v1.4)로 번갈아, 판정마다 지출 확인, 끝나지 못한 실행(한도·오류)은 표에서 뺌 | `bench/judgebatch.ts` | 손으로 확인(아래 4절) |

엔진 시뮬은 바꾸지 않았다(`hashes --check` 같음).

## 2. 결과: 판정 A/B (3회 중앙값)

A = main `b6032f1`의 `scripts/ttvg.ts judge --protocol v1.3`(그 체크아웃의 프롬프트·play box·엔진), B = 이 가지의 `--protocol v1.4`. 판정 모델·effort·상한은 같다(Opus 5.5 medium, $2, 1,200초). 순서 A1 B1 A2 B2 A3 B3. 4 CPU 클라우드 컨테이너, GPU 없음.

| 명세 | 판정 | n | 판정 시간 s 중앙 [최소–최대] | 토큰 중앙 | 금액 중앙 | 차례 중앙 | 전부 통과 | 중앙값 변화: 시간, 토큰 |
|---|---|---:|---|---:|---:|---:|---|---|
| S1 | A (v1.3) | 3 | 470 [306–487] | 1,816,166 | $1.58 | 93 | 3/3 | |
| S1 | B (v1.4) | 3 | 209 [165–273] | 857,223 | $1.09 | 39 | 3/3 | **−56%, −53%** |
| S4 | A (v1.3) | 3 | 147 [138–169] | 551,596 | $0.71 | 47 | 3/3 | |
| S4 | B (v1.4) | 3 | 157 [120–206] | 302,461 | $0.61 | 20 | 3/3 | +7%(차이 없음), **−45%** |

S2_ROWS

- **검사별 답**: S1 12개·S4 14개 검사 모두, 여섯 실행 전부 같은 답(pass)이었다. B가 느슨해졌는지는 모두 통과하는 게임으로는 볼 수 없어 S2(실패가 있는 게임)를 음성 대조로 넣었다.
- **S1은 판정 시간·토큰 모두 30% 넘게 줄었다.** 차례가 93 → 39, 모델 대기가 215 → 146초, 도구 안이 256 → 63초(A는 play box 실시간 재생과 trial 15번).
- **S4는 토큰만 줄고 시간은 그대로다.** 차례는 47 → 20, 모델 대기 116 → 96초(−17%)인데, B의 판정자가 목록을 실시간 play box로 돌려(B2: play box 71초, trial 0번; B3: play box 105초) 아낀 모델 시간을 재생에 썼다. S4(마우스 UI, 원래 판정 2~3분)에는 줄일 몫이 작았다: v1.3 판정 시간의 77%가 모델 대기이고 trial 시간은 18~24초.
- **A에는 브라우저 종료 수정이 없다**(main). 도구 시간 차에는 그 몫이 들어 있다(카드 ③ 실측: 그 수정만으로 S2 한 라운드 −35%). 모델 대기와 차례가 묶음의 효과를 따로 보여 준다.
- 시범 1회(S4, v1.4 초안, $0.76, 14/14, 199초, 25차례)는 판정자가 스크립트로 계획을 만들려다 막히고(4번) 그림을 한 장씩 열어서 글을 고쳤다("계획은 Write로 다 적는다", "시트는 한 걸음에"). 표에는 넣지 않았다(`proof/judgebatch-2026-12-19/pilot/`).

## 3. 제작 쪽(원장 질문 2): 돌리지 않음, 상한만 계산

- 질문 2의 두 수단은 Kiln에 이미 있다. 묶음 실행 + 트랜잭션 = `apply`(파일 여러 개·정확한 고침을 한 호출로, check·test까지, `mode: keep`이면 실패할 때 되돌림, `preview`는 diff, `undo`), 단계별 도구 탐색 = 도구 하나(정의 3.9 KB) + `guide topic=…`·`schema focus=…`.
- 남은 차이의 상한을 기존 빌드 로그 20개(v12 S1·S4, v1.3 S2)에서 계산했다(`bench/buildbound.ts`, `agentcost --attribute`). 같은 행동을 가정한 상한이지 잰 값이 아니다.

| 수단 | 빌드 토큰 중 몫 (S1·S4 / S2) |
|---|---|
| 도구 정의를 줄임(요청마다 약 750토큰 덜) | 3~8% / 1~4% |
| `apply` 바로 뒤의 run·look·test·done 호출을 apply에 합침 | 0~20% / 0~27% |
| `guide`·`schema` 답과 그 되읽기 전부(이것이 0이 되는 것은 비현실적) | 0~21% / 9~20% |

- 앞의 둘을 다 이뤄도 S1·S4 빌드에서 7~28%, 셋째를 반으로 줄여도 30%를 넘는 로그는 일부뿐이다. 그래서 돈을 쓰지 않았다(조언자 조건 ① 판단). 사용자 결정 목록에 "제작 쪽 30%는 지금 수단의 상한 근처, 시도할지"로 올린다.

## 4. seek (카드 ③의 1위)

카드 ③의 "Lap 2/3 seek 120초 NOT SEEN"은 판정 때의 엔진(12cb1aa·7ee8ae3·e680202)이었다. 지금 main(경주를 아는 seek)은 S2 세 게임 모두에서 찾는다. 3회 모두 같은 시도 수(결정론):

| 게임 | 찾은 게임 시각 | 시도 수 | 실행 전체 machine_ms (3회) |
|---|---:|---:|---|
| S2-kiln-1 | 16,483 ms | 3,674 | 11,984 / 11,409 / 11,733 |
| S2-kiln-2 | 18,650 ms | 4,549 | 34,473 / 37,687 / 36,571 |
| S2-kiln-3 | 16,150 ms | 3,605 | 12,810 / 13,453 / 11,896 |

(계획 `proof/judgebatch-2026-12-19/seek-lap-plan.json`, 210초 계획 전체 포함.) seek 코드는 이 카드에서 바꾸지 않았다.

또 하나: 카드 ③이 쓴 S2-kiln-3 judge-2(67초, 17개 모두 unsure)는 판정이 아니라 5시간 한도에 걸린 실행이다(result 줄 "You've hit your 5-hour limit"). `bench/judgebatch.ts`는 이런 실행을 표에서 뺀다.

## 5. 지출

SPEND

## 6. 재현

```
git worktree add ../kiln-main b6032f1   # A: main 그대로
node bench/judgebatch.ts run --main ../kiln-main --out OUT --cap 29.2 --reps 3 --specs S4,S1,S2
node bench/judgebatch.ts table OUT
```

(Node 24, Chrome, `npm ci --prefix backends/rapier`. S2는 `backends/box2d`도.) 원자료: `proof/judgebatch-2026-12-19/ab/`(판정마다 run.json·verdict.json·judge.jsonl), 표 JSON `ab-*.json`. 제작 쪽 상한: `node bench/buildbound.ts proof/ttvg/v12/S{1,4}-kiln-*/build-*.jsonl proof/ttvg/v13-s2-2026-12-17/S2-kiln-*/build-*.jsonl`와 로그마다 `node scripts/agentcost.ts LOG --attribute`(3절).
