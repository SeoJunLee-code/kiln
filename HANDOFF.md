# Kiln 인수인계

## 여기서 시작 (30줄 이내, 이것만 읽고 일을 시작할 수 있어야 한다)

- **재개(2026-12-21 13:38 UTC, 사용자)**: 이번 주 카드 26개(`node scripts/hub.ts list`, 계획 `docs/FORGE-PLAN-2026-12-20.ko.md` 결정 1~16)를 다 하고, 다 하면 묻지 않고 `docs/HUB.ko.md` "대기열이 비면" 순서로 Kiln 개발만. 주간 한도의 10~15%는 예약분(연구 공개 묶음·포트폴리오(12/31)·유튜브 첫 영상, 85%쯤에 전환). API는 승인된 $77 안. 공개·게시·업로드·돈은 하나씩 서준 승인 뒤. 5시간 한도 닿기 전 스스로 저장·멈춤, 주간 한도는 다 써도 됨. 카드마다 사용량 기록, 보고는 일수 대신 주간 한도 대비 비중.
- **지금(12-21 23:40 UTC, 허브 18 → 19)**: 허브 18 병합 #335(거의 닿음)·#342(ciframes)·#337·#339(판정 기본 v1.4). 이슈 6개를 열었다(#344~#349). API 이번 주 약 $24.5 / $77(S2 재측정 최대 $22가 더 나간다).
- **API 키**: 12-21 동작 확인. 계획 `docs/APIKEY-2026-12-18.ko.md`, 지출은 `answer.json`의 usd를 HANDOFF 누계에.
- **자동 병합 범위(2026-12-18 사용자)**: 코드·사이트·README는 통과 조건을 먼저 적고 CI가 통과하면 병합. 사용자 확인은 외부 공개·후원 계좌·돈·되돌리기 어려운 삭제뿐. CI 검사 `prbody`와 `node scripts/reverts.ts`가 지킨다.
- **허브 18 → 19**: 허브 18 `session_013tULnQsxXHjHnGQ1bSZgVF`(lineage 7/8 → 19는 8/8, 그다음은 CLAUDE.md "긴 세션"의 연쇄 한도 절차). 자기 깨우기 `trig_01KG4vwfJnnRU6aFyaXPhNDu`(12-22 04:35 UTC, 허브 18에 걸림 → 19가 지우고 자기 세션에 하나만).
- **작업자(보고는 허브 18로 옴 → 새 허브가 옮긴다)**: Box2D cast slop `session_013tULnRuMtJ8iFjVPRCitZy`(#325 `46230b7`, 6차 독립 검토 중), 브라우저 간헐 실패 `session_013tULnR49SjEcJ37QzEV65w`(#338, 읽음·CI 뒤 병합), 검사기 빈틈 `session_013tULnPjuZ8b49fTZ1M7G3s`(#340, 읽음·CI 뒤 병합), 코드 넣어 보기 `session_013tULnPrF4eWXFD2dmKeHVB`, S2 재측정 `session_013tULnSifjPwSpVn47uozak`(#341, 상한 $22). 멈춤: Forge F0 `session_013tULnQEXzgbf9PXjEWqhdy`(결정 10), 옛 3D `session_013tULnS514tUUQKjRR7SNt2`(깨우지 않음).
- **결정(12-19 사용자)**: 2D 물리 품질(서브스텝·반복 수)은 낮추지 않는다. 2D 기본 Box2D·빌드 싣기 진행. 3D는 Box3D 포크·재설계 허용.
- **바로 할 일**: ① #290: 다시 열었다(결정 13). main과 충돌 3개(CHANGELOG, `src/cli.ts`, `tests/m1.test.ts`)를 풀고 CI(physgate 포함) 통과면 병합 ② 결정 12: OS별 zip Release(태그·릴리스가 아직 하나도 없다. 워크플로로 세 OS zip을 만들어 `bundle --check` 뒤 올리고 README에 "서명 없음") ③ 5.6 재분석(아래 결정 15): 목록 → 고침 → IMPOSSIBLE 재시도 → 판정 모델 비교 ④ 대기열: Box2D 넷은 #325 병합 뒤, Forge 관문은 F0 뒤, 원장 5개($15). 독립 검토 서브에이전트는 `isolation: worktree`. squash 병합된 브랜치에는 새 이름으로.
- **push 전에**: `export GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com`(저장소가 서명 확인을 요구, 환경은 작성자를 사용자 계정으로 둠). Node 24: `export PATH=/opt/node24/bin:$PATH`.
- **검증**: `npm run test:affected` → push 전 `npm test`, `node scripts/hashes.ts --check`.
- **허브 규칙**: `docs/HUB.ko.md`(작업자 최대 5, `node scripts/hub.ts`). 한도(사용자 2026-12-19): 구간 수 상한 없음, 5시간 한도 경고면 저장·예약·멈춤, 주간 한도는 다 써도 됨(`docs/HUB.ko.md` "5시간 한도 넘기기").
- **한도 안의 습관(2026-12-18 사용자 지시)**: 남은 한도는 새 기능보다 포장(태그·CHANGELOG·README·재현 명령)에 먼저 쓴다.
- **세션 길이(2026-12-18 사용자 지시, 2026-12-07 규칙을 고침)**: 세션은 맡은 일 카드 하나가 닫힐 때까지 이어 간다. 자동 압축 뒤에도 그대로 이어 가고, 넘기는 것은 `sessioncost --handoff`가 2(문맥 340k 초과)일 때, 연쇄 한도, 사용자 지시뿐이다. 넘길 때는 이 블록만 고쳐도 다음 세션이 시작할 수 있게 쓴다.
- 더 필요할 때만: 목표·결정·한계 `docs/STATE.md`(`grep -n "^## "`), 지난 기록 `docs/history/`(`grep`), 코드는 `node scripts/repomap.ts`.

## 결정 목록 (사용자, 하루 한 번)

1. solve 5초 목표: 지금 구조로 안 닿음(상한 실험 둘 다 미달). 새 구조를 열지, 목표를 바꿀지.
2. (닫힘 12-21) API 키: 사용자가 `ANTHROPIC_WORKSPACE_ID`를 넣어 동작(judge run 50813255422). 태그 `v0.1.0`은 Releases에서.
3. `prbody` 검사를 저장소 필수 검사(ruleset)로 둘지. 지금은 실패해도 병합 버튼이 막히지 않는다.
4. (닫힘 12-19) 2D 기본 Box2D + 빌드: PR #284 독립 검증 통과 뒤 병합(`8c95c00`).
5. (닫힘 12-19) 3D Box3D 채택 기준(전 장면 Rapier보다 빠름 + 해시 + 큰 장면 둘 p95 ≥10배, 독립 실행 2번) 충족, #285 병합 `afed26c`(선택형). 기본 교체는 ④(b).
6. (닫힘 12-21) 판정 묶음 v1.4 재측정(#330, $11.20): S4 판정 시간 −32%, S2 차이 없음, 미리 적은 기준 통과 → 기본을 v1.4로 바꾸는 카드($0)를 대기열에. S2 재측정 카드는 견줄 값이 v1.3이므로 `--protocol v1.3`을 명시한다.
7. (12-19 사용자 승인) Standard 바이트 예산 4.66MB에서 +0.63MB OK: box3d compat판 싣기에 씀(④(a)).
8. (12-19 허브 13) 3D를 브라우저 빌드에 실을 때 box3d wasm이 두 판(스레드판 0.64MB, compat 0.62MB). 결정 7(+0.63MB)로는 compat만(브라우저 1스레드, Rapier 대비 3.2~4.6배)이라 그것으로 진행 중. 두 판 모두(격리 페이지 4스레드) 실으려면 Standard 예산 4.66 → 약 5.96MB(+1.30MB)로 올릴지.
9. (12-20 사용자) Kiln Forge 계획 승인 `docs/FORGE-PLAN-2026-12-20.ko.md`(결정 1~16): 이번 주 카드 26개, API 최대 약 $77, 네이티브 런타임 안 함, 이슈 열기·X 게시·npm 게시·공개 배포는 다시 묻는다. 대기열이 비면·예약분은 `docs/HUB.ko.md`.
10~14. (닫힘 12-21 사용자) 10: A, 서준이 Forge F0 세션에서 Bob 호출을 직접 허용한다(작업자가 같은 호출을 다시 시도, 우회 금지). 11: 이슈 6개 엶. 12: OS별 zip을 v0.1.x 태그로 Releases에, README에 "서명 없음". 13: #290 다시 열고 CI 통과면 병합. 14: S2 재측정 상한 $22.
15. (12-21 사용자) 운영 변경과 5.6 재분석: 작업자 최대 8(이득일 때만), 조언자 없앰, Godot 비교는 S3·S5·S6(봉인 명세는 아무도 안 읽음). Opus 5.6 기준으로 허브·작업자 구조를 다시 분석해 목록을 알리고 고침, IMPOSSIBLE 과제 재시도, 판정이 structured outputs에 기대는지 확인, 판정 모델 비교를 5.6으로. 주간 $77 안, 공개·돈은 각각 승인. 재분석과 IMPOSSIBLE 재시도용 작업자 세션을 새로 열어도 된다(12-21 23:36 사용자 직접 답). 끝은 한 장 보고(바꿀 것과 이유, 전후 수치, 과제별 결과, 버린 후보).

## 이 파일을 쓰는 규칙

- 맨 위 "여기서 시작"은 30줄 이내, 다음 세션이 그것만으로 일을 시작할 수 있게(지금 상태, 도는 것, 바로 할 일, 지켜야 할 규칙). 세션을 끝낼 때 반드시 고친다.
- 그 아래 세션 요약 절은 하나(2,000자 이하: 한 일은 PR·커밋, 확인하지 않은 것, 남은 것). 전에 있던 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로. 코드 설명은 커밋·PR 본문에. 크기는 `node scripts/ctxbudget.ts --check`.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

0. **목표(2026-12-16): 2027-01-16까지 Godot 수준** — [`docs/GOAL-2027-01-16.ko.md`](docs/GOAL-2027-01-16.ko.md)(정의·갈래 ①~⑥, 수준을 낮추지 않는다).
   **통합 계획(2026-12-16)**: [`docs/PLAN-2026-12-16.ko.md`](docs/PLAN-2026-12-16.ko.md)(통째로 읽지 말고 절만). 우선순위는 16장 P0(TTVG에서 진 곳: S2 시작 장면·3D 주행, S1 판정 시간) → P1. 허브·작업자 운영은 [`docs/HUB.ko.md`](docs/HUB.ko.md).
   **야망(2026-12-08, 12-09 개정)**: 목표는 [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md)의 A·B·C이고 거기 적힌 기법은 열린 조사다(정해진 구현 아님). 실패는 [`IMPOSSIBLE.md`](IMPOSSIBLE.md)에.
1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S3·S5·S6으로 Godot 비교(12-21 사용자; S1·S2·S4에서 옮김), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
