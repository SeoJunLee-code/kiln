# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): 후처리 체인(블룸), IBL 마무리 (넘겨받은 세션)

- **후처리 체인**(#84): `sky bloom=N`. 새 파트 `web/post.ts`(블룸을 쓰는 게임에만 실림, `src/build.ts` `post`)가 렌더 그래프에 패스를 더한다: main이 톤 매핑 전 선형 빛을 `hdr`(rgba16float)에 쓰고 → `bright`(1 넘는 빛, 절반 크기) → `down2..4` → `up3..1` → `tone`(Khronos PBR Neutral + 감마). main 셰이더는 `gpu.ts` `MAIN`의 마지막 두 줄만 바꿔 쓴다(`linearMain`, 줄이 없어지면 던짐). 일반 재질·하늘은 알파 0으로 써서 `tone`이 톤 매핑하지 않음. Dawn이 `'auto'` 레이아웃 공유를 거부해서 main 파이프라인에 명시적 바인드 그룹 레이아웃을 줌. 예제 `glow3d`(lamps3d의 밤 + bloom=1.5)와 WebGPU 기준 그림, `tests/graph.test.ts`·`tests/edition.test.ts` 시험. PARITY 'Post effects' 행 none → gated in part, ROADMAP 행 갱신.
- **예산**: 3D 130,706(gzip 46,592), 예산 129,800/46,300 → 130,800/46,600(훅 948바이트: 명시적 레이아웃, 계획·패스 루프, view3 로더). 2D+파티클 86,120 → 예산 86,200(`sky bloom` 필드 21바이트). `docs/EDITIONS.md`에 기록. ROADMAP 조건 "쓰지 않는 게임은 3D 예산 안"은 체인 자체는 파트지만 훅 때문에 예산을 올렸으므로 부분 충족으로 적음.
- **IBL 마무리**: 없는 `sky env` 파일을 `check`가 K312로 경고(#85). 환경 맵을 배경으로(#86, 파트 `web/sky.ts`; 3D 130,851 / 예산 130,900·46,700; gallery3d 기준 그림 새로). `.hdr` 읽기를 RGBE 파일(평문·RLE)로 시험(#87). #86·#87은 이 절을 쓸 때 CI 중이었다: 다음 세션은 `gh api repos/seojunlee-code/kiln/pulls/86`·`87`로 병합 여부부터 보고, 열려 있고 CI가 초록이면 CLAUDE.md 조건대로 병합한다.
- **세션을 못 연 이유**: `create_session`이 계보 깊이 한도(8)로 거부됐다. 사용자가 새 세션을 직접 열어야 한다.
- **확인하지 않은 것**: 실제 GPU(소프트웨어 WebGPU만). 스크립트가 블룸을 껐다 켤 때(계획은 바뀌게 했으나 시험 없음). 블룸 패스의 GPU 시간.
- **남은 것(사용자)**: 기준 PC에서 단계 0~4 패스 시간 측정(`bench/PROTOCOL.md`, `?quality=N`).
- **남은 것(Opus)**: 블룸 외 효과(SSAO 등)·temporal upscaling(PARITY 행의 나머지). 훅 948바이트를 되찾을 방법. IBL의 남은 한계(환경 맵을 배경으로 그리지 않음, 실제 .hdr 미시험; 없는 `sky env` 파일은 이어진 PR에서 `check`가 K312로 경고). 그 전 세션들의 남은 것(성질 시험 B7·B13~B16·B18·B20~B25)은 `docs/history/HANDOFF-2026-12.md`.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
