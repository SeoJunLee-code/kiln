# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-09 로컬 세션 요약(Opus): 진단에 수정안, schema 골라 받기, 글자 먼저 (FormFrame 아이디어)

- **PR #131(병합)**: `check`(test·run·apply의 검사도)가 오타 진단에 `fix {"edits":[...]}` 줄을 낸다. `apply`가 받는 edits 그대로이고, 후보가 하나뿐일 때만(거리 1, 5글자 이상은 2, 동점 없음). 엔진은 파일을 고치지 않는다. 시험 `tests/fixes.test.ts`(오타 장면 → fix → apply → check 통과).
- **PR #133(병합)**: `schema COMP`, `schema vel,box`, `schema sky --fields bloom,fog`(MCP는 `focus`). 시험 `tests/schemapick.test.ts`. 가이드 6,147자, MCP 도구 정의 3,840자 그대로 상한 안.
- **PR #135**: 코어 가이드와 `kiln new`의 AGENTS.md에 "look 그림 전에 check·test·solve 글자로 고친다", "fix 줄은 apply에 그대로". 가이드 6,142자(상한 6,150, 다른 줄을 다듬음). 시험 `tests/textfirst.test.ts`.
- **확인만 함**: 종료 코드는 이미 구분됨(통과 0, expect 불일치 1, 명령 오류 2와 `E CODE file:line msg (hint)`).
- **알게 된 것**: 이 저장소는 서명 커밋만 받는다. 로컬 세션은 GraphQL `createCommitOnBranch`로 올리면 GitHub가 서명한다. 메인 체크아웃(`kiln/`)이 낡아(ecbc66f) 그쪽 `model-routes.json`이 `src/scene.ts`를 Fable 몫으로 보고 훅이 막고 메인 HANDOFF에 줄을 넣는다(지웠음). `scripts/sessioncost.ts --handoff`는 Windows 워크트리 경로에서 ENOENT.
- **남은 것**: lint 경고(K311 등)는 줄 번호가 0이라 fix 없음. expect 오타는 장면 오류가 고쳐진 다음 차례에 나온다(원래 동작).

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

0. **야망(2026-12-08, 12-09 개정)**: 목표는 [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md)의 A·B·C이고 거기 적힌 기법은 열린 조사다(정해진 구현 아님). 실패는 [`IMPOSSIBLE.md`](IMPOSSIBLE.md)에.
1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
