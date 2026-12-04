# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-04 클라우드 세션 요약(Sonnet): 외부 사람을 보고 막히지 않게: 진행도 페이지·봇 셋

사용자 지시: 평가는 외부 개발자가 쓰고 버그 내고 PR 보내고 게임을 공개하는지로. 설명은 PR 본문과 커밋.

- **한 것**: `scripts/progress.ts`(PARITY·ROADMAP·갤러리·커뮤니티 수치로 정적 `/progress/` 페이지), `community.ts`(GitHub API로 외부 사람·PR·이슈·첫 사람 응답 중앙값), `gallery.ts`(`gallery/entries/*.json` 검증, 통과하면 봇이 병합), `triage.ts`(PR 라벨·메모), `aireview.ts`(라벨 `ai-review`일 때만, `ANTHROPIC_API_KEY` 비밀값이 있을 때만). 워크플로 `triage`·`gallery`·`aireview`, `pages.yml`에 매일 재빌드, `CODEOWNERS`, `gallery/README.md`, CONTRIBUTING·README 갱신. 시험은 Opus 서브에이전트가 `tests/{gallery,triage,progress}.test.ts`로.
- **확인한 것**: 진행도 페이지를 실제 파일과 실제 API로 만들어 화면으로 봤다(외부 0명이 정직한 출발점).
- **확인하지 않은 것**: 워크플로는 GitHub에서 한 번도 돌지 않았다(포크 PR로 `gallery`·`triage` 시험 필요). 포크 PR 첫 실행 승인, "Allow auto-merge", 브랜치 보호는 저장소 설정이라 사용자 몫.
- **남은 것(사용자)**: 저장소 설정(위), `ANTHROPIC_API_KEY` 비밀값을 넣을지 결정, 홍보(나중에).

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
