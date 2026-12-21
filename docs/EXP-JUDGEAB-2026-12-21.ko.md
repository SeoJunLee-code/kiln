# 판정 모델 A/B: TTVG 판정자 Opus 5.5 대 Sonnet 5.5 (2026-12-21, 원장)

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
- 견적(카드 ① Opus v1.3 실측 중앙값): S1 $1.58, S2 $1.78, S4 $0.71. Opus 9판 ≈ $12, Sonnet은 토큰 단가 절반이라 9판 ≈ $6(추정). 3 대 3 전부 새로 하면 ≈ $18로 상한 초과 → 표본은 허브와 정함(아래 "실행").

## 실행

허브 14 답(12-21): 안 A. 카드 ① Opus A팔 9판을 재사용하고, 스펙마다 새로 Opus 1판(엔진 변화 대조) + Sonnet 3판, 순서는 Opus 1 → Sonnet 1·2·3. 판정 상한 Opus $2·Sonnet $1.2, 스펙 상한 $5(전체 최대 $15). 대조 Opus가 12-19 값과 잡음(같은 팔 안 일치율) 15% 넘게 다르면 재사용 결론에 표시한다.

## 결과

(실행 뒤 채움)

## 재현

```
# Actions → judgeab → Run workflow (specs, models, reps, cap_per_spec, usd_per_judge)
gh api -X POST repos/seojunlee-code/kiln/actions/workflows/judgeab.yml/dispatches -f ref=main \
  -f 'inputs[specs]=["S1","S2","S4"]' -f 'inputs[models]=claude-opus-5-5:1:2,claude-sonnet-5-5:3:1.2' \
  -f 'inputs[cap_per_spec]=5'
# 아티팩트 judgeab-S1·S2·S4를 받아 한 폴더에 풀고
node bench/judgeab.ts table OUT proof/judgebatch-2026-12-19/ab --json OUT/rows.json
```
