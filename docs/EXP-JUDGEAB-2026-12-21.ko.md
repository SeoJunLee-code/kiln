# 판정 모델 A/B: TTVG 판정자 Opus 5.5 대 Sonnet 5.5 (2026-12-21, 원장)

**판정: 기본을 Sonnet으로 바꾸는 조건(일치율·통과율 유지)은 S2에서 깨졌다. 추천은 Opus 유지.** S1·S4(모두 통과하는 게임)에서는 Sonnet이 Opus와 97~100% 같은 답을 판정 한 판 돈 중앙값 $0.29(Opus 대조 $0.83, −65%)로 냈다. 그러나 답이 갈리는 유일한 게임 S2에서 Opus와의 일치율은 47~57%로 Opus끼리의 잡음 바닥 88%보다 훨씬 낮았고, Sonnet끼리도 61%였다. Sonnet의 unsure는 27/51(Opus 12-19는 10/51)이었고, 한 판(S2-sonnet-1, 13차례·$0.07)은 다른 판정 모두가 pass인 3D 시점 검사 2·3·5를 "평평한 옆 화면"이라며 fail로 냈다. 지출 $6.17/$15.

계획 `docs/FORGE-PLAN-2026-12-20.ko.md` 결정 10, 표의 "판정 모델 비교" 줄. API 상한 $15(카드 전체). **기본 모델은 바꾸지 않는다**: 이 원장은 판정과 추천만 적고, 바꾸는 PR은 허브가 정한다.

## 무엇을 잰다

- 판정자: TTVG 판정자 `scripts/ttvg.ts judge`(프로토콜 v1.3, play box와 kiln trial로 직접 놀고 검사마다 pass/fail/unsure). 그림 패킷 판정(`judge.yml`·`judgebatch.ts`·`judgewith.ts`)은 놀지 않고 H1~H3만 받으므로 TTVG 판정자 비교가 아니다(이 카드에서 쓰지 않음).
- 게임: 카드 ①과 같은 고정 게임(`bench/judgebatch.ts` GAMES): S1 = `proof/ttvg/v12/S1-kiln-3`, S2 = `S2-kiln-1`, S4 = `S4-kiln-1`.
- 팔: `sonnet`(claude-sonnet-5-5, effort medium) 대 `opus`(claude-opus-5-5, effort medium, 지금 기본). 비교 기준으로 카드 ①의 A팔 `opus1219`(같은 게임·같은 프로토콜·Opus, 2026-12-19, 그날의 엔진, 브라우저 종료 수정 없음)을 함께 읽는다.
- 잰 값: 검사별 일치율(실행 쌍 × 검사), 다수 답이 갈린 검사, 통과율(모든 검사 pass인 실행), 판정 한 판의 돈·시간 중앙값. 같은 팔 안 실행끼리의 일치율이 잡음 바닥이다.
- 사람 판정: S1·S2·S4 고정 게임에는 사람 판정이 없다(v12의 `verdict-N.json`은 모델 판정). 사람 판정과의 일치율은 잴 수 없다. H1~H3 결과 파일은 사람 판정 전에는 열지 않는 규칙대로 열지 않았다.
- 한계: S1·S4는 판정자들이 모두 pass를 준 게임이라 느슨한 판정자와 좋은 판정자를 가르지 못한다. S2만 답이 갈린다(카드 ①: Opus 3번 모두 fail 0, unsure 10). 음성 대조(알려진 실패 검사가 있는 게임)는 없다.

## 돈

- 유료 호출은 Actions에서만(`.github/workflows/judgeab.yml`, 저장소 키, 구독 아님). 스펙마다 상한 `cap_per_spec`, 판정마다 상한 `usd_per_judge`(Claude Code `--max-budget-usd`). 판정 전마다 "쓴 돈 + 다음 판정 상한 ≤ 스펙 상한"을 확인한다(`bench/judgeab.ts run`).
- 견적(카드 ① Opus v1.3 실측 중앙값): S1 $1.58, S2 $1.78, S4 $0.71. Opus 9판 ≈ $12, Sonnet은 토큰 단가 절반이라 9판 ≈ $6(추정). 3 대 3 전부 새로 하면 ≈ $18로 상한 초과 → 표본은 허브와 정함(아래 "실행"). 실제 $6.17("지출").

## 실행

허브 14 답(12-21): 안 A. 카드 ① Opus A팔 9판을 재사용하고, 스펙마다 새로 Opus 1판(엔진 변화 대조) + Sonnet 3판, 순서는 Opus 1 → Sonnet 1·2·3. 판정 상한 Opus $2·Sonnet $1.2, 스펙 상한 $5(전체 최대 $15). 대조 Opus가 12-19 값과 잡음(같은 팔 안 일치율) 15% 넘게 다르면 재사용 결론에 표시한다.

## 결과

Actions run 50832613334(main 0830d05, 2026-12-21 15:20~15:48 UTC, 잡 셋 병렬). 검사별 답은 `judgeabread` run 50844312868이 로그에 찍은 것. 원자료 `proof/judgeab-2026-12-21/`(rows.jsonl: 12-19 A팔 포함 21판, verdicts.jsonl: 새 12판의 검사별 답과 근거, table.md: 아래 표 원문). 시간은 판정 로그의 벽시계(`agentcost`), 돈은 각 판 result 줄(API 목록가).

| 스펙 | 팔 | n | 모두 pass | pass/fail/unsure 합 | 돈 중앙값 $ | 시간 중앙값 s | 차례 중앙값 |
|---|---|---:|---|---|---:|---:|---:|
| S1 | opus(대조) | 1 | 1/1 | 12/0/0 | 0.79 | 253 | 55 |
| S1 | opus1219 | 3 | 3/3 | 36/0/0 | 1.58 | 470 | 93 |
| S1 | sonnet | 3 | 2/3 | 35/0/1 | 0.44 | 253 | 62 |
| S2 | opus(대조) | 1 | 0/1 | 15/1/1 | 1.76 | 1080 | 97 |
| S2 | opus1219 | 3 | 0/3 | 41/0/10 | 1.78 | 513 | 109 |
| S2 | sonnet | 3 | 0/3 | 21/3/27 | 0.23 | 183 | 31 |
| S4 | opus(대조) | 1 | 1/1 | 14/0/0 | 0.83 | 246 | 82 |
| S4 | opus1219 | 3 | 3/3 | 42/0/0 | 0.71 | 147 | 47 |
| S4 | sonnet | 3 | 3/3 | 42/0/0 | 0.29 | 147 | 50 |

판정 한 판 중앙값(스펙을 합침): sonnet 9판 $0.29·183초, opus 대조 3판 $0.83·253초, opus1219 9판 $1.58·469초.

검사별 일치율(실행 쌍 × 검사가 같은 답인 몫):

| 스펙 | opus1219끼리(잡음 바닥) | sonnet끼리 | opus 대조 × opus1219 | sonnet × opus1219 | sonnet × opus 대조 |
|---|---|---|---|---|---|
| S1 | 100% (36/36) | 94.4% (34/36) | 100% | 97.2% (105/108) | 97.2% |
| S2 | 88.2% (45/51) | 60.8% (31/51) | 82.4% (42/51) | 56.9% (87/153) | 47.1% (24/51) |
| S4 | 100% | 100% | 100% | 100% | 100% |

게임별(스펙마다 게임 하나): 다수 답이 갈린 검사는 S1·S4 없음, S2는 sonnet × opus1219에서 4·9·12·13·14(Opus pass, Sonnet unsure), sonnet × opus 대조에서 그 다섯과 15·16. 게임 통과(모든 검사 pass)는 세 팔 모두 S1·S4 통과, S2 불통과로 같다(sonnet의 S1 1판만 검사 11 unsure로 불통과).

- **Sonnet의 S2 답**: 4·9·12·13·14는 세 판 중 2~3판이 unsure(Opus는 9·12만 한 번씩). 갈린 원인은 놀아 본 양이다: 차례 중앙값 31 대 Opus 97~109. S2-sonnet-1은 13차례에서 멈추고 13개 unsure, 2·3·5를 fail("shot-008000: a fixed flat side view with no following 3D camera")로 냈다. 같은 게임의 다른 여섯 판(opus 대조 1, opus1219 3, sonnet 2)은 모두 이 셋을 pass로 봤으므로 이 fail은 오판으로 읽는다(그림을 사람이 다시 보지는 않았다).
- **Opus 대조의 S2 16 fail**: "laps 24.6+25.5+37.7 = 87.8, not 88.0, a gap rounding cannot explain". 12-19 Opus는 셋 다 unsure(경주를 끝까지 못 봄)였다. 이번엔 seek가 한 바퀴를 찾아 끝까지 봤기 때문이다(15도 pass). 사람 판정이 없어 맞는 fail인지는 확인하지 않았다.
- **재사용(12-19 A팔)의 타당성**: 답은 잡음 안이다(S2 대조 × opus1219 82.4%, opus1219끼리 88.2%, 차이 5.8%p; S1·S4 100%). **돈·시간은 15% 넘게 다르다**: S1 대조 $0.79·253초 대 $1.58·470초(−50%·−46%), S2 대조 1080초 대 513초(seek로 경주를 끝까지 봄). 엔진(브라우저 종료 수정 등)과 판정 경로가 바뀌었기 때문이라 **시간·돈 비교는 같은 날의 opus 대조 3판(n=1씩)과만 한다**. 일치율 결론은 재사용 9판으로 선다.
- **판정**: 통과율은 S4 3/3 유지, S1 2/3(카드 ① 기준 "S1 2/3 이상"은 넘음), 그러나 일치율 조건은 S2에서 깨짐(Opus 잡음 바닥 88% 대 47~57%). 바꾸는 조건 미충족 → **기본 Opus 유지 추천**. Sonnet은 모두 통과하는 게임의 빠른 확인(돈 −65%)에는 쓸 수 있으나, 판정이 갈리는 게임에서 unsure를 많이 내고 놀기를 일찍 멈춘다.
- **확인하지 않은 것**: 사람 판정과의 일치율(S1·S2·S4 고정 게임엔 사람 판정이 없다; H1~H3 결과 파일은 열지 않음). 음성 대조 게임 없음. 스펙마다 게임 하나, Opus 대조 n=1. effort는 둘 다 medium만.

## 지출

| 항목 | $ |
|---|---:|
| S1 (opus 1 + sonnet 3) | 1.92 |
| S2 | 2.47 |
| S4 | 1.78 |
| 합(12판, API 목록가, 각 판 result 줄) | **6.17** |

`bench/agent-runs.jsonl`에 12줄(note "judge model A/B ... run 50832613334"). `judgeabread`는 $0.

## 재현

```
# Actions → judgeab → Run workflow (specs, models, reps, cap_per_spec, usd_per_judge)
# (2026-12-21부터 기본 판정이 v1.4라, 이 측정의 v1.3을 @v1.3으로 적는다)
gh api -X POST repos/seojunlee-code/kiln/actions/workflows/judgeab.yml/dispatches -f ref=main \
  -f 'inputs[specs]=["S1","S2","S4"]' -f 'inputs[models]=claude-opus-5-5@v1.3:1:2,claude-sonnet-5-5@v1.3:3:1.2' \
  -f 'inputs[cap_per_spec]=5'
# 세션에서 아티팩트 호스트가 막혀 있으면: judgeabread를 그 run id로 돌리고 잡 로그의 JUDGEAB-ROW·JUDGEAB-VERDICT 줄을 읽는다
gh api -X POST repos/seojunlee-code/kiln/actions/workflows/judgeabread.yml/dispatches -f ref=main -f 'inputs[run_id]=RUN_ID'
# 아티팩트를 받을 수 있으면 한 폴더에 풀고
node bench/judgeab.ts table OUT proof/judgebatch-2026-12-19/ab --json OUT/rows.json
```
