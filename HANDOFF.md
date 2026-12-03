# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

## 2026-12-03 클라우드 세션 요약: 오목 다각형, `quat` solid, 돌린 트리거, `rigid`+`poly`

사용자 지시: 남은 것(Fable) 중 이 넷을 처리하고 결정성과 rapier 일치를 시험으로 지킬 것. 브랜치 `claude/gifted-bohr-d2v9l6`, 설명은 PR 본문과 커밋. Opus 몫(`tests/`, `src/guide.ts`, `src/expect.ts`)은 `model: opus`, `effort: high` 에이전트가 했다. 첫 커밋 시점: `npm test` 437개 중 통과 434·건너뜀 2·실패 1(`quarry3d`가 `tests/edition.test.ts` 표에 아직 없음), `hashes --check` 일치. 새 시험 파일은 다음 커밋.

- **오목 `poly`**: 귀 자르기로 삼각형으로 나눠 그 합으로 막고 겹친다(`src/round.ts`의 `parts`). 볼록한 것은 전과 비트까지 같다.
- **`quat` solid**: `solid` + `quat` + `poly turned`면 이동체가 아무 축으로나 돌린 상자를 만난다(`stoppedTurned`). 같은 회전을 `rot`으로 쓴 것과 소수 넷째 자리까지 같다.
- **돌린 트리거**: `poly turned`가 있으면 트리거와 그 대상이 `rot`·`quat`대로 돈 상자로 겹친다(`frame`, `cross`). 강체에 붙이면 백엔드가 굴린 대로.
- **`rigid`+`poly`와 백엔드**: `poly`가 있는 강체와 solid는 rapier에서 다각형 기둥이다(오목은 삼각형마다 하나). `poly turned` solid는 움직이거나 돌아도 백엔드에서 같이 돈다(`src/rigid.ts`, `backends/rapier`).
- 검사 문구 K338·K339·K334, 예제 `quarry3d`(넷을 한 장면에, `examples/HASHES`에 한 줄 추가, 그 밖의 줄은 그대로).

- **확인하지 않은 것**: `quarry3d`의 기준 그림은 없다(`scripts/images.ts`에 넣지 않았다. 이 컨테이너에서 두 렌더러로 그려 눈으로만 봤고 WebGL2는 회전을 그리지 않는다). 새 해시는 이 컨테이너(Linux, V8)에서만 나왔다: macOS·Windows는 CI가 처음 본다. 윤곽 있는 장면의 속도는 재지 못했다(예제 600틱이 1~5ms라 잡음에 묻힌다. `bench/crowd` 10만은 앞뒤 차이가 잡음 안). 오목 다각형 이동체끼리, `solve`·`nav`와 새 윤곽의 조합.
- **알려진 점**: `quat` solid와 돌린 트리거 앞에서 상대는 자기 상자로 간다(원·다각형 윤곽 아님). `quat` 계산에는 부동소수점 사칙연산이 들어간다(초월 함수 없음). `round` solid는 백엔드에서 여전히 상자다. 훅 오탐 한 번(읽기 명령에 `src/cli.ts`와 `>`): 줄과 제안 파일을 지웠다.
- **남은 것(Fable)**: `solve`가 level2·`e_crate`·`alley`를 못 푸는 것, 끼인 것 처리, 내려가는 발판 위 시작 body의 약 11틱 지연, `poly`·`round`·돌린 solid가 옆의 것을 못 미는 것, 도는 발판이 탄 것을 못 돌려 나름, 카메라 회전·벽 피하기, 안개 거리, `round` solid의 백엔드 모양.
- **남은 것(Opus)**: 없음.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 명세 측정(사용자 예산 승인 뒤), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
