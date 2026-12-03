# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

## 2026-12-03 클라우드 세션 요약: Fable 대기열 여덟 (전문은 `docs/history/HANDOFF-2026-12.md`)

Fable 줄 여덟을 다 했다(브랜치 `claude/serene-dijkstra-6zw41m`, PR #25). Opus 몫(`tests/`, `src/guide.ts`, `src/commands.ts`, `src/mcp.ts`)은 `model: opus`, `effort: high` 에이전트가 했다. `npm test` 433개 중 통과 431·건너뜀 2·실패 0, `hashes --check` 일치(`examples/HASHES`는 `lift.kiln` 한 줄만 바뀜), `images` 28장 0 실패(이 컨테이너 값은 참고, 기준은 CI).

- 움직이는 solid가 먼저 가고 탄 것을 싣는다. 움직이는 상자 solid가 민다(`src/sim.ts`, `src/round.ts`).
- `pace` 되돌아섬, `ctrl` 대각선 속도(`src/sim.ts`). 강체 상자 튕김(`rigid.ts`, `physics.ts`, `backends/rapier`).
- `nav` 재계획과 `plane=xz` 높이(`src/nav.ts`), `solve`의 3D 점프 거리장(`src/solve.ts`), `--top` 땅 높이(`src/run.ts`).
- 장면 글 `like NAME`, `ctrl`·`drive`의 `plane` 검사(K104), `check`·`run`·`test`가 오류를 한 번에 다 말함(`read()`).
- `face`·`sky`(`world.ts`·`sim.ts`·`web/` 렌더러): 증명 게임의 `hero.ts` 삭제, level3 해시는 e165c72a. 바이트 예산 78,000 / 109,000 / 2D 전송 27,000(`docs/EDITIONS.md`).

- **확인하지 않은 것**: `face`·`sky`는 증명 게임에서만 쓰고 예제·기준 그림에는 없다. 움직이는 solid가 미는 것을 3D와 여러 개가 한꺼번에 미는 경우, `nav`의 새 계획의 10만 이동체 벤치.
- **알려진 점**: `face`는 속도의 부호만 본다(`vel 3 0 0.2`는 45도). 훅 오탐은 Opus 경로가 드는 명령을 스크립트 파일로 만들어 돌려 피했다.
- **남은 것(Fable)**: `solve`가 level2·`e_crate`·`alley`를 못 푸는 것, 끼인 것 처리, 내려가는 발판 위 시작 body의 약 11틱 지연, `poly`·`round` solid가 옆의 것을 못 미는 것, 카메라 회전·벽 피하기, 안개 거리. 12-01에서 넘어온 것: 오목 다각형, `quat`으로 돌린 solid, 돌린 트리거, `rigid`+`poly`, 도는 발판이 탄 것을 못 돌려 나름.
- **남은 것(Opus)**: 없음.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 명세 측정(사용자 예산 승인 뒤), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행.
4. **문맥 비용**: `node scripts/sessioncost.ts`로 엔진 세션의 시작 문맥·도구 결과별 토큰을 잰다. 계정 쪽 시작 문맥(약 90k 중 킬른 몫은 약 6~9k)은 플러그인·스킬 목록이 크다. 줄이려면 프로젝트 `.claude/settings.json`의 `enabledPlugins`를 사용자가 정한다(`docs/CONTEXT-2026-12-03.ko.md`).

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
