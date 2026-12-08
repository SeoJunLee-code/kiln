# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): 압축 텍스처, meshopt 읽기 (넘겨받은 세션)

- **PR #110(병합, 3b46163)**: `sky vram=1`. `src/vram.ts`(Node 전용)가 BC1/BC3·ETC2 RGB8/RGBA8과 밉맵(색은 선형 빛)을 만들어 `.bc`·`.etc2`로(노멀맵·4배수 아님·8비트 PNG 아님은 그대로). 렌더러·3D 보기·gltf의 해당 코드는 `/*vram*/ ... /*/vram*/` 표시(build `MARKED`)로 이 부분을 쓰는 게임에만 실린다: 3D Lite 118,108 → 118,157(쓰면 118,969). 예제·참조 그림 `depot3d@20`, `tests/vram.test.ts`. boulders3d 참조는 CI가 다시 그려도 바이트까지 같았다. macOS GPU는 BC 단계를 2까지 다르게 반올림(frames 허용 2).
- **PR #112(병합, b498c8f)**: `EXT_/KHR_meshopt_compression` 읽기. `web/meshopt.ts`(의존성 0, 명세에서: 정점 v0·v1, 삼각형·인덱스, 필터 넷+COLOR)는 부분 `meshopt`로 그런 모델이 있는 게임에만(7,883바이트). 픽스처 `examples/rock.meshopt.glb`(npm `meshoptimizer@1.2.0`으로 `scripts/meshopt.ts`가 만듦, 의존성 아님). `src/lod.ts`도 읽는다.
- **확인하지 않은 것**: 실제 GPU의 메모리·프레임 시간, 폰의 ETC2, meshopt 모델의 브라우저 실행, gltfpack 파일, 큰 모델 디코드 속도.
- **남은 것(사용자)**: 기준 PC 패스 시간(`bench/PROTOCOL.md`; cascades·lamps·cull·lod·vram), 움직이는 장면의 `taa` 잔상. **정할 것**: KTX2/Basis 읽기(borrow 43 나머지)의 트랜스코더. 공식 Basis 트랜스코더는 npm에 없다(`basis_universal` 패키지는 제3자의 CLI 포장). 후보: three.js가 싣는 공식 빌드를 `backends/`식으로 고정, 직접 TS로(ETC1S→ETC1/BC1부터), 또는 미룸.
- **남은 것(Opus)**: ③ 엔티티 열 저장(borrow 12, `src/world.ts`: `pos`·`vel`·`box`를 Int32Array 열로, 스크립트가 받는 객체 모양은 지킴, `bench/CROWD.md` 기준으로 먼저 잰다). 코어라 Fable 몫으로 분류된 파일: 막히면 Fable 어드바이저.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
