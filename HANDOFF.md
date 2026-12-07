# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-07 클라우드 세션 요약(Opus): 긴 세션 넘김, N1~N3

- **긴 세션 넘김**(#62): `node scripts/sessioncost.ts --handoff`(문맥 250k 초과·압축이면 종료 코드 2), 절차는 `CLAUDE.md` "긴 세션"·`docs/STATE.md` "작업 규칙". 멈춤은 횟수가 아니라 "넘겨받은 세션이 PR을 하나도 병합 못 함"(사용자 승인). 이 세션은 230k에서 N4가 남은 여유에 안 들어가 미리 넘겼다.
- **N1 증거 기록**(#65): `src/evidence.ts`, `scripts/evidence.ts`, `kiln evidence A B`, CI 아티팩트 `evidence-<os>`·그림 기록. 매니페스트 해시는 null(N4 뒤).
- **N2 apply preview/keep/undo**(#66): `tests/applyundo.test.ts`, MCP `mode=`, `.kiln-undo.json`. 도구 정의 상한 3,850자.
- **N3 영향 시험 누락**(#67): `repomap.ts --missed`, CI 경고 `W K902`. 첫 CI: `ok affected missed none`.
- **확인하지 않은 것**: 압축 감지(`isCompactSummary`·`compact_boundary`)가 실제 압축에서 걸리는지. 출시 게이트 8종의 이름은 문서 G 원문 없이 NEXTGEN 6.10에 맞춰 붙임.
- **남은 것(Opus)**: N4(같은 바이트 빌드 + SHA-256 매니페스트, 3 OS CI에서 같은 해시; 끝나면 `src/evidence.ts`의 `manifest`를 채운다) → N5~N10(`ROADMAP.md` Evolution). 그 전 세션의 남은 것(성질 시험 B7·B13~B16·B18·B20~B25)은 `docs/history/HANDOFF-2026-12.md` 맨 앞.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
