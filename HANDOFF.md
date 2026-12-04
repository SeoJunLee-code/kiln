# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-04 클라우드 세션 요약(Opus): 열린 PR 병합, 남은 것 전부, BORROW 46~49, diamond3d (PR_THIS)

사용자 지시: 전부 병합, 할 일 전부, Fable 몫도 Opus가. 설명은 커밋 본문, 잰 값은 `docs/BORROW.ko.md` 46~49행과 `docs/EDITIONS.md` 끝.

- **한 것**: #33·#34·#37 병합 뒤 main(#38)과 합침. 색인은 스텝이 움직이는 것만 다시 본다·캐시 검사 모드(BORROW 47)·사원수 sqrt(49)(3401279). `quat`·다른 축으로 돈 이동체 대 공·다각형·돌린 solid 3D 스윕(be9efcf), 예제 `diamond3d`(141af8a). solve가 새 이름 버튼을 누름(9041bfc). `synctest`(48, 338ca8c)와 K164 캐시 검사(4da6a02). 3D 같은 그림 건너뛰기·WebGL2 인스턴스(46, f7688d5). 바이트 2D 79,998, 3D 120,454(예산 안). `statics` 할당이 가끔 6.5KB/틱이던 것(공중의 몸마다 `for...of`, main도 3,000틱에서): 인덱스 반복으로(0bd0e12).
- **확인한 것**: `npm test` 통과(V 흔들림 todo 하나), `hashes.ts --check`, `images.ts` 실패 0, `probe.check`를 켠 전체 시험에서 낡은 캐시 0.
- **확인하지 않은 것**: 실제 GPU·144Hz 화면(소프트웨어 렌더링의 호출 수만), `diamond3d`와 새 시험 값의 macOS·Windows 해시(이 PR의 CI가 처음).
- **남은 것**: `ROADMAP.md` Now의 "Lite 데모 셋 읽기"는 이 세션에서 `godot-demo-projects`를 붙이는 것이 거부돼 못 했다(아무 모델이나, 저장소 접근만 있으면). 돌리지 않은 원·다각형 이동체 대 `quat` solid(감싸는 상자), V 흔들림 todo(`tests/shapes.test.ts`). Good first issue #39~#49는 외부 기여자 몫으로 둠.
- 사용자 몫: H1~H3 화면 판정, 봉인 S1·S2·S4의 Godot 쪽.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
