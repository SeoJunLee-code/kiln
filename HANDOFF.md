# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-08 클라우드 세션 요약(Opus): 렌더 그래프, 톤 매핑, IBL (넘겨받은 세션)

- **렌더 그래프 적용**(#81): `web/gpu.ts`의 그림자·주 패스가 `web/graph.ts` `plan`의 순서로 돈다. 슬롯마다 텍스처 하나를 풀에 두고, N10 단계(그림자 크기·해상도)나 캔버스 크기가 종류를 바꿀 때만 새로 만든다. 그림자 슬롯 텍스처가 바뀌면 주 패스 바인드 그룹을 다시 만든다. GPU 시계는 첫 패스 시작~마지막 패스 끝 그대로. `scripts/images.ts`: WebGPU 그림 전부 통과(2D level1·title 두 장은 이 컨테이너에서 main도 똑같이 실패, 이 변경과 무관).
- **IBL**(borrow 8 뒤 절반, 이 PR): `scripts/envmap.ts`(스튜디오 또는 .hdr → GGX 거칠기 줄 5개 + 난반사 줄, RGBM PNG), `sky env=FILE`, `gpu.ts` `env`(Karis 근사, LUT 없음). gallery3d에 `examples/studio.env.png`(해시·WebGPU 기준 그림 바뀜). 예산 3D 129,800 / 46,300, 2D 전송 29,050(`env` 필드 21바이트). `tests/envmap.test.ts`.
- **톤 매핑**(#82): PBR 재질 끝을 1에서 자르기 대신 Khronos PBR Neutral(`gpu.ts` `neutral`). PBR 그림 넷(gallery3d·tumble3d·rig3d·lamps3d)의 WebGPU 기준을 새로 씀. 3D 127,706(gzip 45,670), 예산 127,800 / 45,700.
- **3D Lite 예산**(#81): graph.js 1,796바이트 + gpu.js +443 → 127,379(gzip 45,538), 예산 127,400 / 45,600. `docs/EDITIONS.md`에 기록. `tests/edition.test.ts` 3D 파일 목록에 graph.js.
- **확인하지 않은 것**: 실제 GPU에서 단계가 바뀔 때 풀이 텍스처를 바꾸는 모습(소프트웨어 WebGPU, 가짜 시계만). 지금은 텍스처 종류가 셋 다 달라 슬롯 공유가 일어나지 않는다(패스가 늘면 생김).
- **남은 것(사용자)**: 기준 PC에서 단계 0~4의 패스 시간 측정(`bench/PROTOCOL.md`, `?quality=N`).
- **남은 것(Opus)**: ROADMAP의 후처리 체인(블룸; 렌더 그래프 패스로). IBL의 남은 한계: 환경 맵을 배경으로 그리지 않음, 없는 `sky env` 파일을 lint가 잡지 않음, 실제 .hdr로는 시험하지 않음(읽기만 구현). 새 패스는 `gpu.ts`의 `PASSES`에 넣는다. 그 전 세션들의 남은 것(성질 시험 B7·B13~B16·B18·B20~B25)은 `docs/history/HANDOFF-2026-12.md`.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
