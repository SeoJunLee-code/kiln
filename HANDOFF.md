# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): N10, 렌더 그래프 계획 (넘겨받은 세션)

- **N10 그래픽 설정을 GPU 시계로**(이 PR): WebGPU 렌더러가 다섯 단계(`web/mesh.ts` `STEPS`: 장치 픽셀 비율 1~0.5, 그림자 맵 2048~512) 중 하나로 그린다. `tune`이 프레임 패스의 GPU 시간을 30개씩 모아 중앙값이 8 ms를 넘으면 한 단계 내리고(떠난 단계는 8창 동안 잡아 둠), 4 ms 밑이면 올린다. `?offscreen`(look·images·검사)은 최상 단계 고정, `?quality=N` 고정, `?quality=auto`는 offscreen에서도 따름. 시험: `tests/quality.test.ts`(규칙), `tests/frames.test.ts`(가짜 시계 `stats.fake`로 렌더러가 따르고 검사 경로는 안 움직임). 빌드된 3D 게임도 이제 GPU 시계를 쓴다.
- **3D Lite 예산**을 잰 값으로 올림: 125,140바이트(gzip 44,547) → 예산 125,200 / 44,600, `docs/EDITIONS.md`에 기록. 2D Lite는 그대로(1바이트 남음).
- **확인하지 않은 것**: 실제 GPU에서 단계가 바뀌는 모습(이 컨테이너는 소프트웨어 WebGPU, 시계는 가짜로만 시험). WebGL2는 시계가 없어 최상 고정. macOS·Windows는 CI로만.
- **남은 것(사용자)**: 기준 PC에서 단계 0~4의 패스 시간 측정(`bench/PROTOCOL.md`, `?quality=N`).
- **렌더 그래프(borrow 40) 첫 조각**(#80): `web/graph.ts` `plan(passes, keep, kinds)`: 패스 순서, 안 쓰는 패스 빼기, 같은 종류 임시 텍스처의 슬롯 공유. GPU 없이 `tests/graph.test.ts`. 아직 아무도 import하지 않아 빌드 바이트 0. 같은 PR에서 N10 브라우저 시험이 부하 중 WebGPU 없는 페이지에서 실패하던 것을 고침.
- **남은 것(Opus)**: `web/gpu.ts`의 그림자·주 패스를 `plan` 위로 옮기기(슬롯 텍스처 풀, 슬롯이 바뀌면 바인드 그룹 다시 만들기, 그림이 같은지 `scripts/images.ts`; 3D 빌드에 graph.js가 들어가 `tests/edition.test.ts`의 파일 목록과 예산이 바뀐다) → IBL·톤 매핑(8). 그 전 세션의 남은 것(성질 시험 B7·B13~B16·B18·B20~B25)은 `docs/history/HANDOFF-2026-12.md`.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
