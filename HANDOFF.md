# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-04 클라우드 세션 요약(Opus): 기여자가 길을 잃지 않게: 점수판·로드맵·기여 안내·KilnBench

사용자 지시: 기능 추가가 아니라 외부 기여자용 정리. 설명은 PR 본문과 커밋.

- **한 것**: 코드의 `'ultra'` 제거(`--edition`은 lite·standard). `docs/PARITY.md` 재검증·재집계: 62행(전부 23, 일부 25, works 7, none 6). Ultra 5행 중 후처리·프로파일러는 Standard로, Nanite·Lumen·스트리밍은 집계 밖 "Left with Ultra" 표로. `tests/parity.test.ts`가 행이 대는 시험 파일·예제·기준 이미지·링크의 존재와 gated 행의 검사 칸을 본다. `ROADMAP.md`(Now/Next/Later, 완료 조건, Engineering Challenges), `CONTRIBUTING.md`, 이슈 양식 넷과 PR 양식, README 영·한, `EDITIONS.md`·`STATE.md` 동기화. `scripts/solveall.ts`와 `tests/solveall.test.ts`(예제 34개 모두 solve). KilnBench v0.1(`bench/KILNBENCH.md`, `bench/kilnbench.ts`, `tests/kilnbench.test.ts`). Good first issue 11개 등록(#39~#49), 라벨 `kilnbench`·`test result`·`engineering challenge` 만듦.
- **확인한 것**: 이 컨테이너는 root라 Chrome에 `--no-sandbox`가 필요하다: `CI=1` 없이 돌리면 브라우저 시험이 실패하고 `tests/chromeload.test.ts`가 멈춘다(#39, 시험이 끝나지 않는 것은 #40). `CI=1`로 `npm test` 전부 통과.
- **확인하지 않은 것**: 행 재검증은 시험 이름과 내용을 읽은 것이다(행마다 시험을 일부러 깨 보지는 않았다). KilnBench 시간은 공유 컨테이너 한 번이라 crowd가 두 배 가까이 흔들린다.
- **남은 것(사용자)**: H1~H3 화면 판정. Lite 데모 셋 읽기(라이선스, 쓰는 행)는 아무 모델이나 할 수 있다(`ROADMAP.md` Now).

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
