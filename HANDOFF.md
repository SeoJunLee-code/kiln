# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-09 클라우드 세션 요약(Opus): TTVG 기준선 임무 A (예약 작업으로 시작)

- **PR #139**: `proof/ttvg/PROTOCOL.ko.md` v1을 측정 전에 커밋(`40c5bab`, 씨앗 `40c5bab3`: S1·S2·S4 × Kiln·Godot 4.7.2 × 3회, 판정 통과까지의 벽시계, 고치기 2라운드, ∞ 포함 중앙값). 판정 프롬프트·play box(`scripts/ttvg/playbox.ts`, Kiln은 `kiln build`+헤드리스 Chrome, Godot은 autoload+xvfb)·실행기(`scripts/ttvg.ts`, 원장·$45 묶음·$100 월 상한 검사)를 `3ab0a7e`에서 고정. 시험 `tests/ttvg.test.ts`.
- **결과**: `proof/ttvg/RESULT-2026-12-09.ko.md`. Godot 비교 0건. 판정 없는 기존 기록 배수 약 1.13×. Kiln 제작 시간의 90~98%가 모델. Kiln 2026-12-03 게임 9개 시운전 판정: 모든 항목 통과 2개(S2-1·S2-3), done ≠ 판정 통과. 판정 `proof/ttvg/pilot/`, 표본 S2-3·S4-1·S2-1.
- **막힘**: Godot 실행(체크섬 일치 확인 뒤에도)과 `claude -p`가 자동 권한 분류기에 거부됨(`IMPOSSIBLE.md`). 사용자가 허용하거나 자기 컴퓨터에서 `node scripts/ttvg.ts series ...`를 돌려야 한다. 폐기일 2026-12-16.
- **확인 안 함**: Godot play box(실행 못 함). 시운전 판정은 세션 안 서브에이전트라 원장 밖이고 20분 상한을 넘었다(S1 게임당 약 56분). 12월 원장 $17.16.
- **남은 것**: 권한이 풀리면 `series` 18개(Kiln 9 + Godot 9), `table`, `sample`.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

0. **야망(2026-12-08, 12-09 개정)**: 목표는 [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md)의 A·B·C이고 거기 적힌 기법은 열린 조사다(정해진 구현 아님). 실패는 [`IMPOSSIBLE.md`](IMPOSSIBLE.md)에.
1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
