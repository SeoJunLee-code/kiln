# Kiln 인수인계

## 여기서 시작 (30줄 이내, 이것만 읽고 일을 시작할 수 있어야 한다)

- **지금**: main `b0a5722` 이후(v0.1.0 포함, 태그는 아직 없음: 클라우드 세션은 태그를 push하지 못한다(403), 사용자가 GitHub Releases에서 `v0.1.0`을 `6929192`에 만든다). Kiln은 사용자가 배정한 5시간 구간에만 돈다. 사용자가 다시 말하기 전에는 아무것도 시작하지 않는다.
- **API 키**: 판정 Batch(#265)·사용성 측정(#266)·워크스페이스 헤더(#268) 병합. 첫 실행은 400(키가 워크스페이스에 묶이지 않음)으로 $0. 사용자가 secret `ANTHROPIC_WORKSPACE_ID`를 넣거나 워크스페이스 키로 바꾸면 Actions에서 judge(H3, $2)·agenteval($10)을 돌린다(작업자 세션의 auto mode는 dispatch를 막는다). 계획 `docs/APIKEY-2026-12-18.ko.md`.
- **자동 병합 범위(2026-12-18 사용자)**: 코드·사이트·README는 통과 조건을 먼저 적고 CI가 통과하면 병합(사이트 #267 병합). 사용자 확인은 외부 공개·후원 계좌·돈·되돌리기 어려운 삭제뿐, 외부 공개는 짧은 보고. CI 검사 `prbody`(PR 본문 "통과 조건" 절, 사이트·README는 스크린숏·링크 항목)와 되돌린 비율 `node scripts/reverts.ts`(#270, 55개 중 0)가 지킨다.
- **바로 할 일**: 아래 세션 요약의 "남은 일" ①부터. 사용자 몫은 "사용자 답 대기".
- **push 전에**: `export GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com`(저장소가 서명 확인을 요구, 환경은 작성자를 사용자 계정으로 둠). Node 24: `export PATH=/opt/node24/bin:$PATH`.
- **검증**: `npm run test:affected` → push 전 `npm test`, `node scripts/hashes.ts --check`.
- **허브 규칙**: `docs/HUB.ko.md`(작업자 최대 5, `node scripts/hub.ts`). 주간 한도 10%는 남긴다(사용자 2026-12-18).
- **한도 안의 습관(2026-12-18 사용자 지시)**: 남은 한도는 새 기능보다 포장(태그·CHANGELOG·README·재현 명령)에 먼저 쓴다.
- **세션 길이(2026-12-18 사용자 지시, 2026-12-07 규칙을 고침)**: 세션은 맡은 일 카드 하나가 닫힐 때까지 이어 간다. 자동 압축 뒤에도 그대로 이어 가고, 넘기는 것은 `sessioncost --handoff`가 2(문맥 340k 초과)일 때, 연쇄 한도, 사용자 지시뿐이다. 넘길 때는 이 블록만 고쳐도 다음 세션이 시작할 수 있게 쓴다.
- 더 필요할 때만: 목표·결정·한계 `docs/STATE.md`(`grep -n "^## "`), 지난 기록 `docs/history/`(`grep`), 코드는 `node scripts/repomap.ts`.

## 결정 목록 (사용자, 하루 한 번)

1. solve 5초 목표: 지금 구조로 안 닿음(상한 실험 둘 다 미달). 새 구조를 열지, 목표를 바꿀지.
2. API 키: secret `ANTHROPIC_WORKSPACE_ID` 등록 또는 워크스페이스 키로 교체, 태그 `v0.1.0`을 Releases에서.
3. `prbody` 검사를 저장소 필수 검사(ruleset)로 둘지. 지금은 실패해도 병합 버튼이 막히지 않는다.

## 이 파일을 쓰는 규칙

- 맨 위 "여기서 시작"은 30줄 이내, 다음 세션이 그것만으로 일을 시작할 수 있게(지금 상태, 도는 것, 바로 할 일, 지켜야 할 규칙). 세션을 끝낼 때 반드시 고친다.
- 그 아래 세션 요약 절은 하나(2,000자 이하: 한 일은 PR·커밋, 확인하지 않은 것, 남은 것). 전에 있던 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로. 코드 설명은 커밋·PR 본문에. 크기는 `node scripts/ctxbudget.ts --check`.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-18 허브 10 세션 요약(Opus, 허브): 병합 여섯, 5시간 구간 하나만

- **조건(사용자)**: 5시간 구간 하나(02:13~07:13Z), 작업자 06:45Z 멈춤, 깨우기 예약 없음, 주간 한도 10% 남김(이 세션은 퍼센트를 못 보고 처음부터 `allowed_warning`). 끝나면 사용자가 다시 말할 때까지 쉰다.
- **병합(main `8485eba`)**: #260(solve 틱 단축), #261(중복 World 생략, #250·#253·#254 닫음), #256(oneway·pause, 누수 고침), #259(CI 차가운 브라우저 시작, `ERR_NO_BUFFER_SPACE`), #262(`heard`), #263(field 줄바꿈·휠/드래그 스크롤·드래그 선택). 작업자 여섯 전부 done.
- **solve 속도**: 이 컨테이너(1.4배 느림)에서 dodge 전체 4스레드 11.76 → 9.42s, 15k 4스레드 4.20 → 3.46s. 프로파일 평평. 중복 자식을 접촉 판정 전에 버리는 상한 0.81배(기준 0.75)로 버림, B 상한도 0.97배: **5s 목표는 지금 구조로 안 닿는다**, 다음은 사용자·허브가 새 구조를 정할 일.
- **API 키(사용자, $100/월, secret `ANTHROPIC_API_KEY`)**: 계획 `docs/APIKEY-2026-12-18.ko.md`(판정 Batch와 에이전트 사용성 측정에 $100 전부). 작업자 둘("Kiln API judge batch run", "Kiln API agent usability eval")은 처음에 auto mode가 막았고, 04:46Z 사용자 지시(주간 80% 사용)로 열었다.
- **push**: 저장소가 서명 확인을 요구하는데 환경이 GIT_AUTHOR/COMMITTER를 사용자 계정으로 둔다. 커밋 전에 `GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com`(COMMITTER도). 브랜치 `claude/ci-flake-browser-measure`는 지울 수 없어(규칙) 남김.
- **남은 일**: ① API 작업자 둘의 PR과 첫 실행 ② CI: Windows `Page.navigate` 정지·ciframes 30초(재현 안 됨) ③ `heard`: 다른 use 스크립트의 pre 시스템 이벤트 ④ field: wrap 없는 긴 줄 가로 스크롤 ⑤ 사람이 해 볼 것: Platformer(oneway·pause), field 데모. 허브 9의 "사용자 답 대기" ①~⑤ 그대로.
- **포장(사용자 지시 "남은 한도는 포장에 먼저")**: v0.1.0, `CHANGELOG.md`, README 첫 화면 숫자 셋(새 체크아웃 `8485eba`에서 재현: hashes 46개 일치, Platformer 1레벨 30,623상태, 큰 피라미드 Kiln 60.0·Rapier 14.1·Box2D 2.45 ms), 웹사이트 `/kiln/`·`/kiln/about/` 200(04:47Z, about은 main `website/index.html`과 같은 바이트). 세션 길이 규칙을 고쳐 맨 위 "여기서 시작"을 둠(기대 효과는 재지 않았다).
- **확인 안 함**: 작업자 PR의 코드 전부(CI·보고·작은 diff만 봄).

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
