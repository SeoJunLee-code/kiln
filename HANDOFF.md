# Kiln 인수인계

## 여기서 시작 (30줄 이내, 이것만 읽고 일을 시작할 수 있어야 한다)

- **재개(2026-12-21 13:38 UTC, 사용자)**: 이번 주 카드 26개(`node scripts/hub.ts list`, 계획 `docs/FORGE-PLAN-2026-12-20.ko.md` 결정 1~16)를 다 하고, 다 하면 묻지 않고 `docs/HUB.ko.md` "대기열이 비면" 순서로 Kiln 개발만. 주간 한도의 10~15%는 예약분(연구 공개 묶음·포트폴리오(12/31)·유튜브 첫 영상, 85%쯤에 전환). API는 승인된 $77 안. 공개·게시·업로드·돈은 하나씩 서준 승인 뒤. 5시간 한도 닿기 전 스스로 저장·멈춤, 주간 한도는 다 써도 됨. 카드마다 사용량 기록, 보고는 일수 대신 주간 한도 대비 비중.
- **지금(12-21 22:35 UTC, 허브 18)**: 허브 16 병합 #319·#320·#324(npx 한 줄 시작)·#327(템플릿 재측정 $7.17)·#326(Box2D 4스레드 멈춤: 공유 메모리 성장 trap → `-mno-bulk-memory`)·#323(physgate 타임아웃)·#329(명세 검사 → `# check N` expect, 84%)·#332(Box3D 스레드판 같은 trap + `memory.grow(0)` 재읽기, 독립 검토 merge)·#333(검사기 변이 점수 128개 중 67%, 해시까지 85%)·#328(기록). 허브 17 병합 #334·#336(`kiln vary`)·#330(판정 v1.4 재측정)·#331(`kiln share`, `62d5e42`). 허브 18 병합 #335(거의 닿음, `e6835af`). #322 → #290 브랜치 `7a87916`(4차 검토 merge). API 이번 주 약 $24.5(결정 6 재측정 $11.20 포함) / $77.
- **API 키**: 12-21 동작 확인. 계획 `docs/APIKEY-2026-12-18.ko.md`, 지출은 `answer.json`의 usd를 HANDOFF 누계에.
- **자동 병합 범위(2026-12-18 사용자)**: 코드·사이트·README는 통과 조건을 먼저 적고 CI가 통과하면 병합. 사용자 확인은 외부 공개·후원 계좌·돈·되돌리기 어려운 삭제뿐. CI 검사 `prbody`와 `node scripts/reverts.ts`가 지킨다.
- **허브 17 → 18(12-21)**: 허브 17 `session_013tULnPUqhrxnFTJdtTNzUa`(sessioncost 327k로 넘김, lineage 6/8 → 허브 18은 7/8, 그다음은 CLAUDE.md "긴 세션"의 연쇄 한도 절차). 허브 18 `session_013tULnQsxXHjHnGQ1bSZgVF`. 자기 깨우기 `trig_01LxX1ZNpWC6YWWTagHkYtkM`(23:35 UTC, 허브 18에 걸림, 하나만).
- **작업자(12-21 22:35 UTC, 5/5, 보고는 허브 18로)**: Box2D cast slop `session_013tULnRuMtJ8iFjVPRCitZy`(PR #325 `f813fa9`, **보류**: 상자 줄 멈춤은 재검토에서 해결 확인, 새 회귀 = 이동체에 관절로 묶인 잠든 몸체가 남겨짐 + 위아래 이동체에서 상자가 더 떨어짐 → 고치는 중. 고쳐 오면 `isolation: worktree` 검토: 관절 전 종류, `pace y` 이동체 50판, 상자 줄 6묶음), S2 재측정 `session_013tULnSifjPwSpVn47uozak`(API 상한 $10, `--protocol v1.3`), 검사기 빈틈 `session_013tULnPjuZ8b49fTZ1M7G3s`, 브라우저 간헐 실패 셋 `session_013tULnR49SjEcJ37QzEV65w`(PR #338), 판정 v1.4 기본 전환 `session_013tULnRrVkY7QnwmzRXm9mj`. 멈춤: Forge F0 `session_013tULnQEXzgbf9PXjEWqhdy`(결정 10), 옛 3D `session_013tULnS514tUUQKjRR7SNt2`(깨우지 않음). `/kiln/play/`는 배포 뒤 실제 링크로 확인함(데스크톱·폰 크기). CI에서 macOS 대기열이 가장 느리다. 간헐 실패 셋은 브라우저 작업자 몫.
- **결정(12-19 사용자)**: 2D 물리 품질(서브스텝·반복 수)은 낮추지 않는다. 2D 기본 Box2D·빌드 싣기 진행. 3D는 Box3D 포크·재설계 허용.
- **바로 할 일(허브 18)**: 작업자 보고 받아 병합, 결정 10~13을 사용자에게(보고 끝마다). 대기열($0 먼저, Box2D 셋은 #325 병합 뒤): 접촉 충격량이 마지막 서브스텝만 읽힘(core), 2D memory.grow(0)(#332 후속, core), Box2D 페이지/헤드리스 해시 어긋남(core), #290 병합(결정 13 뒤), Forge 관문(결정 10 뒤), 원장 5개($15), F1·X 데모(F0 뒤). 독립 검토 서브에이전트는 반드시 `isolation: worktree`(12-21 허브 작업 폴더 브랜치를 바꾼 일 있음). 기록 브랜치가 squash 병합된 뒤에는 강제 push가 막히므로 새 이름 브랜치로. 봉인 명세 주의: #329 작업자가 허브 프롬프트대로 S1·S2·S4를 열었다(Kiln 쪽 1회 측정은 12-03에 끝남, Godot 쪽은 아직) — 작업자 프롬프트에 "봉인 명세는 읽지 않는다"를 넣는다.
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
10. (12-21 허브 13) Forge F0: Bob 바이너리(v0.1.10 공식, SHA-256 일치) 실행이 작업자 세션의 auto mode 분류기에 거부됨(`bob eval`부터). 우회 안 함, PR #297은 GLB 3개만 없음. (A) 서준이 그 세션에서 거부된 호출 허용 (B) 서준이 리눅스에서 `KILN_BOB=… node scripts/forge.ts --write`로 GLB를 만들어 브랜치에 커밋 (C) F0를 미룸(F1·관문·X 데모도 밀림).

11. (12-21 허브 14) 이슈 초안 6개(`docs/issues-draft/`, #303 병합 `d8f629f`)를 공개 저장소에 실제 이슈로 열지. 열면 바로 보인다(결정 5: 따로 묻는다). 추천: 연다(초안 하나는 독립 에이전트가 질문 없이 끝냄).
12. (12-21 허브 15) OS별 zip(#314, Node판 38~48MB·Electron판 164~197MB, 서명 없음 → 첫 실행 경고)을 GitHub Releases에 올릴지. 올리면 공개. 추천: v0.1.x 태그와 함께 올리되 README에 "서명 없음" 안내.
13. (12-21 허브 16) #290(3D 기본 box3d)이 19:41 UTC 사용자 계정으로 병합 없이 닫혔다(허브·작업자 아님). 브랜치 `claude/box3d-default-1219`에는 #322(4차 독립 검토 통과)가 들어가 있다. 다시 열어 자체 CI(physgate 포함) 통과 뒤 병합할지, 닫힌 채 둘지.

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
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
