# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): 오프라인 LOD (넘겨받은 세션)

- **PR #109(병합, b86b5b9)**: `sky lod=N`(N픽셀 오차). `src/lod.ts`(Node 전용, 게임에 안 실림)가 QEM 반쪽 모서리 접기로 glTF 모델 부분을 1/2·1/4·1/8로 줄이고(경계 고정, 이음매는 이음매를 따라서만, 뒤집힘·75도 넘는 기울기·두 면 붙임 금지), `.lod`에는 원본 꼭짓점 번호만(rock.glb 121KB → 52KB). `play`·`look`은 요청 때 만들어 메모리에 두고 `build`가 써 넣는다(부분 이름 `lod`, 모듈 아님). 상자마다 거리²·화면 계수 vs 오차²·크기²로 단계 고름: CPU 루프와 `cull=1` 계산 패스가 같은 식(그림 픽셀까지 같음, frames.test). 새 예제·참조 그림 `boulders3d`(바위 345개, 틱 60에 172만 → 28만 삼각형: 선택식으로 센 값). 3D Lite 117,609 → 118,130(gzip 45,679), cull.js 6,812.
- **확인하지 않은 것**: 실제 GPU 시간, 오차 1px의 눈 판정(켬/끔 차이는 픽셀 약 1%, 대부분 음영), 큰 모델(10만 삼각형 이상)의 단순화 시간과 내용 기준 디스크 캐시(지금은 서버 메모리만).
- **남은 것(사용자)**: 기준 PC 패스 시간(`bench/PROTOCOL.md`; cascades·lamps·cull·lod), 움직이는 장면의 `taa` 잔상.
- **넘김(2026-12-08)**: #109 병합 뒤 `sessioncost --handoff`가 2(문맥 371.7k). 압축 텍스처는 **초안 PR #110(`claude/vram`)에 반쯤**: `src/vram.ts`(BC1/BC3, ETC2 RGB8/RGBA8, 오프라인 밉맵, `.bc`·`.etc2`), gpu.ts 기능 요청·그대로 올리기, view3·serve·build(`SIDE`), 예제 `depot3d`, `tests/blocks.ts`(명세 복호), frames 시험 둘(GPU 복호 = 명세: BC ±1, ETC2·EAC 정확; depot3d 압축/원본 차이 BC 1.2%, ETC2 3.7%).
- **남은 것(Opus)**: ① #110 마무리: `tests/vram.test.ts`(인코더·파일 형식·노멀맵·크기 4배수 아님은 그대로), edition 시험(STANDARD에 depot3d, 부분 `vram`, `.bc`·`.etc2` 씀), HASHES, 참조 그림 `depot3d`(CI 아티팩트로; boulders3d 참조도 이 PC에서 만든 것이라 아티팩트로 바꿀 것, CI는 통과), README 수 43·solve 표, ROADMAP·PARITY·EDITIONS·BORROW 17, 바이트 측정, guide 3d 2,500자. ② borrow 43(KTX2/Basis·meshopt 읽기)은 선택형 디코더라 따로. ③ 엔티티 열 저장(12).

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
