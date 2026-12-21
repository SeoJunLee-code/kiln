# Kiln 인수인계

## 여기서 시작 (30줄 이내, 이것만 읽고 일을 시작할 수 있어야 한다)

- **재개(2026-12-21 13:38 UTC, 사용자)**: 이번 주 카드 26개(`node scripts/hub.ts list`, 계획 `docs/FORGE-PLAN-2026-12-20.ko.md` 결정 1~16)를 다 하고, 다 하면 묻지 않고 `docs/HUB.ko.md` "대기열이 비면" 순서로 Kiln 개발만. 주간 한도의 10~15%는 예약분(연구 공개 묶음·포트폴리오(12/31)·유튜브 첫 영상, 85%쯤에 전환). API는 승인된 $77 안. 공개·게시·업로드·돈은 하나씩 서준 승인 뒤. 5시간 한도 닿기 전 스스로 저장·멈춤, 주간 한도는 다 써도 됨. 카드마다 사용량 기록, 보고는 일수 대신 주간 한도 대비 비중.
- **지금(12-21 18:45 UTC, 허브 15)**: 허브 15 병합 #316(진행 페이지 Key numbers·플랫폼 경계 표, TTVG S1 0.27× 그대로)·#317·#318(`ttvg.ts facts`, ttvgread)·#315(자산 예산·collider·evidence 자산·manifest 출처; ubuntu 소리 시험 Chrome "target closed" 1회 → 재실행 통과)·#321(guide 2행에 `new --from`)·#314(OS별 zip: Node판·Electron판, 세 OS CI). 작업자가 병합: #302(box3d cast slop)·#300(Box2D worker throw, 데스크톱 COEP credentialless, pre 스크립트 K104). API 이번 주 누계 $6.17 + 템플릿 재측정 $1.10(S1·S2 진행, 상한 합계 $10).
- **API 키**: 12-21 동작 확인. judge run 50813255422(H3 6묶음, 최악 $0.30)의 Submit 성공(전에는 워크스페이스 400). 계획 `docs/APIKEY-2026-12-18.ko.md`, 지출은 `answer.json`의 usd를 HANDOFF 누계에.
- **자동 병합 범위(2026-12-18 사용자)**: 코드·사이트·README는 통과 조건을 먼저 적고 CI가 통과하면 병합(사이트 #267 병합). 사용자 확인은 외부 공개·후원 계좌·돈·되돌리기 어려운 삭제뿐, 외부 공개는 짧은 보고. CI 검사 `prbody`(PR 본문 "통과 조건" 절, 사이트·README는 스크린숏·링크 항목)와 되돌린 비율 `node scripts/reverts.ts`(#270, 55개 중 0)가 지킨다.
- **허브 14 → 15 → 16(12-21)**: 허브 14 `session_013tULnRJ9KAUQfwSfhKztxg`, 허브 15 `session_013tULnRCFrbtGKadhsyTmid`(lineage 4/8, `sessioncost --handoff` 536.6k로 넘김). 자기 깨우기 예약 `trig_015F8jwyzMS9s7JvB6DtA5tZ`(23:35 UTC, 허브 15에 걸림 — 허브 16이 지우고 자기 세션에 다시, 하나만).
- **작업자(`node scripts/hub.ts list`, 12-21 18:45 UTC, 4/5)**: 시작 템플릿 `session_013tULnQetxxMNsdu5JC9A4N`(S4 시범은 템플릿 안 씀 → #321로 guide 고침 → S1·S2 재측정 중, 남은 $8.90; 끝나면 카드 닫기), 실패 뒤 다음 할 일 `session_013tULnTdde731bUTgg9TYiP`(PR #320 CI 대기 → 병합·카드 닫기; 녹화 47개 기준값 빌드당 실패 호출 0.64, 일치 7/16 엄격·15/16 넓게(표본 안)), physgate 멈춤 `session_013tULnTDvNR2QduHaH44K1e`(Box2D 4스레드 관문 타임아웃 → 교착 원인), npx 한 줄 시작 `session_013tULnPUaaLoRtYWrkyDMPW`. 멈춤: Forge F0 `session_013tULnQEXzgbf9PXjEWqhdy`(결정 10 대기), 옛 3D `session_013tULnS514tUUQKjRR7SNt2`(깨우지 않음). **#290(3D 기본 box3d) 막힘**: 독립 검토 3번 모두 "고칠 것"(빌드·페이지가 백엔드를 따로 골라 어긋나면 K130). 대기열 카드 "#322 for #290"이 이어받음: 멈춤 규칙은 #322 본문 "통과 조건", #290 브랜치에 #300 없음 → main 먼저 병합, 검토는 그 목록으로만. 그 다음 #290 자체 CI(physgate 포함) sha 고정 병합 → 포장 README PR.
- **결정(12-19 사용자)**: 2D 물리 품질(서브스텝·반복 수)은 낮추지 않는다. 2D 기본 Box2D·빌드 싣기 진행. 3D는 Box3D 포크·재설계 허용.
- **바로 할 일(허브 16)**: PR #319(허브 15 카드 기록) CI 통과면 병합, 이 HANDOFF PR도. 결정 10·11·12를 사용자에게. 자리가 나면 순서: "#322 for #290"(core high) / 판정 경로(결정 6 재측정 → 원장 5개; 템플릿 재측정 뒤, 동시에 하나) / Box2D cast slop(core) / $0 카드: 명세→시험, 공유 링크, 변이 점수, 변형 묶음, 거의 닿음, Forge 관문, 템플릿 뒤 S2 재측정($10). F1·X 데모는 F0 뒤. 카드 닫기 `hub.ts done T --usage FILE`, 작업자 공통 규칙은 `docs/HUB.ko.md` "작업자 공통 규칙(복사용)"(허브 ID만 바꿈). PR 대기는 백그라운드 `gh api` 반복으로(성공 CI는 알림이 안 올 수 있다). 독립 검토는 일반 서브에이전트에 diff만 주고 결론만 받는다.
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
6. 판정 묶음(카드 ①, PR #282 병합 `35b7cef`): v1.4는 선택(`--protocol v1.4`), 기본 v1.3 유지. S1 판정 −56%, S4 차이 없음, S2 +48%(찾지 못한 seek 재시도). trial 우선 글·출력 전문 파일·진전 없는 seek 조기 멈춤을 넣고 S2·S4를 다시 잴지(약 $15, 저장소 API 키로). 제작 쪽 질문 2는 돌리지 않음(상한 7~28%, `docs/EXP-JUDGEBATCH-2026-12-19.ko.md`).
7. (12-19 사용자 승인) Standard 바이트 예산 4.66MB에서 +0.63MB OK: box3d compat판 싣기에 씀(④(a)).
8. (12-19 허브 13) 3D를 브라우저 빌드에 실을 때 box3d wasm이 두 판(스레드판 0.64MB, compat 0.62MB). 결정 7(+0.63MB)로는 compat만(브라우저 1스레드, Rapier 대비 3.2~4.6배)이라 그것으로 진행 중. 두 판 모두(격리 페이지 4스레드) 실으려면 Standard 예산 4.66 → 약 5.96MB(+1.30MB)로 올릴지.
9. (12-20 사용자) Kiln Forge 계획 승인 `docs/FORGE-PLAN-2026-12-20.ko.md`(결정 1~16): 이번 주 카드 26개, API 최대 약 $77, 네이티브 런타임 안 함, 이슈 열기·X 게시·npm 게시·공개 배포는 다시 묻는다. 대기열이 비면·예약분은 `docs/HUB.ko.md`.
10. (12-21 허브 13) Forge F0: Bob 바이너리(v0.1.10 공식, SHA-256 일치) 실행이 작업자 세션의 auto mode 분류기에 거부됨(`bob eval`부터). 우회 안 함, PR #297은 GLB 3개만 없음. (A) 서준이 그 세션에서 거부된 호출 허용 (B) 서준이 리눅스에서 `KILN_BOB=… node scripts/forge.ts --write`로 GLB를 만들어 브랜치에 커밋 (C) F0를 미룸(F1·관문·X 데모도 밀림).

11. (12-21 허브 14) 이슈 초안 6개(`docs/issues-draft/`, #303 병합 `d8f629f`)를 공개 저장소에 실제 이슈로 열지. 열면 바로 보인다(결정 5: 따로 묻는다). 추천: 연다(초안 하나는 독립 에이전트가 질문 없이 끝냄).
12. (12-21 허브 15) OS별 zip(#314, Node판 38~48MB·Electron판 164~197MB, 서명 없음 → 첫 실행 경고)을 GitHub Releases에 올릴지. 올리면 공개. 추천: v0.1.x 태그와 함께 올리되 README에 "서명 없음" 안내.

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
