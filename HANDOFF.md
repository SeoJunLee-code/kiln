# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

## 2026-12-03 클라우드 세션 요약: 윤곽 작업이 남긴 일곱 (전문은 `docs/history/HANDOFF-2026-12.md`)

앞 절(Fable 대기열 여덟, PR #25)의 "남은 것" 가운데 일곱을 했다(브랜치 `claude/cool-darwin-svb0qj`, PR #31: 무엇을 어떻게는 그 본문과 커밋). 대기열 여덟 줄은 #25가 이미 지워서 지울 것이 없었다. Opus 몫(`tests/`, `src/guide.ts`)은 `model: opus`, `effort: high` 에이전트가 했다. `npm test` 통과·실패 0·건너뜀 2·todo 2, `hashes --check` 일치(예제 해시 그대로), `images` 0 실패(이 컨테이너 값은 참고).

- 오목 `poly`, `quat`+`poly turned` solid, 돌린 트리거, 상자가 아닌 solid가 미는 것, 도는 발판이 탄 것을 돌려 나르는 것(`src/round.ts`, `src/sim.ts`). `rigid`+`poly`와 강체가 만나는 `poly` solid(`rigid.ts`, `physics.ts`, `backends/rapier`). `solve`가 alley를 510상태에 푼다(`src/solve.ts`). `check` K334·K338·K339(`src/lint.ts`).
- 모든 빌드 +227바이트, 예산 그대로(`docs/EDITIONS.md`).

- **확인하지 않은 것**: 강체 껍질 해시의 세 OS 일치(CI가 본다). 오목 다각형의 2D 글리프 자리. 돌린 것 둘이 만나는 겹침. 새 기능은 예제·기준 그림에 없다(시험에만).
- **알려진 점**: todo 시험 둘: V자 골의 둥근 것이 ±0.0009로 흔들리며 서지 않는다(`tests/shapes.test.ts`), `solve`는 `at` 기대를 보지 않는다(`tests/solveway.test.ts`). 제자리에서 도는 solid는 옆의 것을 쓸어 밀지 않는다. `quat` 판 위에 선 것은 한 단위(0.00002) 떠 있다.
- **남은 것(Fable)**: 위 todo 둘. `solve`가 level2·`e_crate`를 못 푸는 것, 격자가 윤곽을 상자로 덮는 것. 끼인 것 처리. 내려가는 발판 위 시작 body의 약 11틱 지연. 스스로 움직이는 이동체와 밀리는 상자는 돌린 대로가 아니다. 카메라 회전·벽 피하기, 안개 거리. 새 기능의 예제 장면.
- **남은 것(Opus)**: `expect reach`(`src/expect.ts`)가 자기 상자 밖으로 나온 돌린 것에 닿은 것을 세지 않는다.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 명세 측정(사용자 예산 승인 뒤), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
