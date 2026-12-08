# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): 성질 U1~U15 마침, nav·강체 반례 2개, frames 가끔 실패 (넘겨받은 세션)

- **PR #101**(`claude/props-u1-u15`): 성질 U1, U2·U3, U4, U5, U7, U8·U9, U15(`tests/props2.test.ts`). U7이 반례 둘을 찾아 고침(해시 그대로): `src/nav.ts` 자기 칸 가운데가 상자에 막히면 한 축씩, `src/rigid.ts` `sweep` 강체 옆면에 틈보다 가깝게 붙으면 얇은 상자로 다시 투사. 표는 `docs/PROPS-2026-12-05.ko.md`(고친 것 5, 6).
- **PR #102**(`claude/u14-quat-flake`): U14 3D `quat`(분리축 시험). `frames.test.ts` "graphics settings…" 가끔 실패의 원인: 첫 그림이 `spire.obj`·`gem.obj` 도착 전에 찍힘. `kiln.shot()`으로 기다림.
- **확인하지 않은 것**: U14 3D에서 z로 가는 이동(원을 32각형으로 만남). `kilnbench --quick`의 `crowd-drift 500` `bytesPerTick`이 CI ubuntu에서 한 번 음수(GC, 표본 3개). 이번 변경과 무관해 다시 돌림, 고치지 않음.
- **남은 것(사용자)**: 기준 PC에서 패스 시간(`bench/PROTOCOL.md`, `?quality=N`), 움직이는 것이 있는 장면에서 `taa` 잔상 눈으로 보기.
- **남은 것(Opus)**: `kilnbench` `bytesPerTick` 음수(측정을 0 아래로 자르거나 표본을 늘림). `props2.test.ts` B7의 `r.int(100, 160)`(인수 하나만 쓰임). 그다음은 "다음 일" 3.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
