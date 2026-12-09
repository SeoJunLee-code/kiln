# 이 저장소에서 일하는 세션에게

Kiln 엔진을 고치는 세션용이다. Kiln으로 게임을 만드는 에이전트용 안내는 `node src/cli.ts guide`와 `kiln new`가 쓰는 `AGENTS.md`다.

## 먼저 읽을 것 (이 순서, 여기까지)

1. `HANDOFF.md` 전체(약 2.8k자: 대기열, 최근 세션 요약, 다음 일). 목표·결정·작업 규칙·현재 상태·알려진 한계는 `docs/STATE.md`에 있고 필요할 때만 `grep -n "^## "`로 절을 찾아 연다. 시작 읽기 크기는 `node scripts/ctxbudget.ts --check`가 지킨다.
   - 세션 절을 쓸 때: 맨 위에 요약 하나(2,000자 이하), 전에 있던 절은 전문 그대로 `docs/history/`로. 코드 변경 설명은 커밋·PR 본문에 쓴다.
   - 이 저장소 밖에서 깔리는 시작 문맥(시스템·도구·스킬 목록)이 대화형에서 약 90k토큰이다(계정 플러그인은 `.claude/settings.json`에서 꺼 둠: 헤드리스 −10.7k). 킬른 문서는 그중 약 3~6k. `node scripts/sessioncost.ts`로 이 세션의 실제 값을 본다.
   - `docs/COST-2026-12-01.ko.md`, `PLAN-NEXT.ko.md`는 통째로 읽지 않는다(각 약 10k·20k토큰). 필요한 절만 `grep`.
2. 지난 기록 `docs/history/`는 처음부터 읽지 않는다. `grep`으로 찾는다.
3. 코드는 파일을 통째로 열기 전에 `node scripts/repomap.ts`(파일마다 한 줄: 줄 수, 담당 모델, 내보내는 것, import)와 `node scripts/repomap.ts --symbol NAME`(정의와 쓰는 줄)으로 찾는다. 고칠 이름이 정해졌으면 `--task NAME`(정의 본문, 쓰는 줄, 그 이름을 부르는 시험과 파일에 닿는 시험, 마지막 커밋)이 한 번에 답한다.

## 검증

- 고친 뒤 첫 실행은 `npm run test:affected`(바뀐 파일이 닿는 시험만). push 전에는 `npm test`, `node scripts/hashes.ts --check`, 그리는 것을 고쳤으면 `node scripts/images.ts`.
- Node 24 이상이 필요하다. 클라우드 컨테이너에서는 `export PATH=/opt/node24/bin:$PATH`(없으면 `npm i --prefix /opt/node24 node@24`).

## PR (2026-12-07 사용자 지시: 조건부 자동 병합)

- **자동 병합 조건**: 다음 다섯 가지가 모두 맞으면 묻지 않고 squash 병합한다(초안이면 준비 상태로 바꾼 뒤).
  1. CI 전체 통과
  2. 충돌 없음
  3. 승인된 방향과 충돌 없음
  4. 변경 범위가 요청한 작업과 일치
  5. 보안·데이터 손실·아키텍처에 중대한 위험 없음
- **묻고 멈춘다** (조건과 무관): 돈이 드는 실행·측정 예산, `PLAN-NEXT.ko.md`의 "사용자가 정할 것", 사람 판정(H1~H3 등), 저장소 밖 공개·공유, 되돌리기 어려운 삭제. 하나라도 있거나 다섯 조건 중 판단이 애매하면 병합하지 않고 보고한다.
- 확인 예약(`send_later`)은 걸지 않는다. CI 결과는 GitHub 알림으로 받는다.
- (폐기됨: 2026-12-07 "자동 병합 중단" 지시, 2026-12-05 "CI 초록이면 묻지 않고 병합" 지시를 이 규칙이 대체한다.)

## 긴 세션 (2026-12-07 사용자 지시)

- PR 병합마다 `node scripts/sessioncost.ts --handoff`. 종료 코드 2면 새 일을 시작하지 않고 HANDOFF를 적어 병합한 뒤 `create_session`으로 이어 갈 새 세션을 연다. PR을 하나도 병합하지 못한 채 다시 넘기려 하면 멈추고 묻는다. `create_session`이 연쇄 한도(lineage depth 8 of 8)로 거절하면 일회성 예약 작업으로 새 세션을 연다(2026-12-08, `docs/STATE.md`). **2026-12-09 사용자 지시: 다음 넘기기부터는 `create_session` 대신 일회성 예약 작업(`create_trigger`, `run_once_at`, `create_new_session_on_fire`)으로 새 세션을 연다.** 절차·멈출 조건은 `docs/STATE.md` "작업 규칙".

## 모델 분담 훅

- **2026-12-05 사용자 지시(지금 규칙)**: Fable/Opus 분류는 그대로 둔다(예전 Fable 몫: 코어 아키텍처·물리·렌더링 파이프라인 — `src/sim.ts`·`world.ts`·`physics.ts`·`rigid.ts`·`scene.ts`·`web/gl.ts`·`gpu.ts`·`mesh.ts`·`view3.ts`·`particles.ts`·`backends/` 등). 그러나 **작업은 전부 Opus가 한다.** Fable 몫으로 분류된 일에서 Opus가 막히면 Fable을 **어드바이저**(Agent `model: fable`, 읽기·조언만, 파일은 Opus가 고친다)로 쓸 수 있다. 진짜 중요한 일이 아니면 Fable을 쓰지 않는다.
- 파일마다 고칠 수 있는 모델이 정해져 있다(`.claude/model-routes.json`). **2026-12-03 사용자 지시: 전부 Opus다.** Fable 목록은 비었고, 경로가 정해진 파일은 모두 Opus 몫이다. 세션과 서브에이전트는 Opus로 띄운다(Agent 도구는 `model: opus`, `effort: high`). Fable 세션이 경로가 정해진 파일을 고쳐야 하면 Opus 서브에이전트에 맡기고, 에이전트를 띄울 수 없을 때만 `HANDOFF.md` 대기열에 이유를 적는다. (그 전, 2026-11-29~12-03에는 코어·물리·렌더링이 Fable 몫이었다.)
- 훅은 셸 명령 글에 다른 모델의 경로와 `>`·`rm`·`cp` 같은 쓰기가 함께 있으면 읽기만 하는 명령도 막고 대기열에 줄을 넣는다. 셸 heredoc으로 스크립트를 만들지 말고 Write 도구로 파일을 쓴 뒤 실행한다. 잘못 들어간 줄과 `.claude/handoff/` 제안 파일은 지운다.

## 비용

- 수치 집계·로그 분석·비교는 모델이 읽지 말고 스크립트로: `scripts/agentcost.ts`(`--attribute`, `--cache`), `scripts/ledger.ts report`, `bench/mcpsession.ts`.
- 넓은 탐색은 가벼운 탐색 에이전트에 맡기고 결론만 받는다. 이 세션의 모델은 설계와 고치는 일에 쓴다.
- 에이전트 실행은 돈이 든다. `scripts/agentrun.ts --dry`로 명령을 먼저 보고, 실제 실행은 사용자가 측정 예산을 정한 뒤에만 한다(`PLAN-NEXT.ko.md` "사용자가 정할 것").
- 효과는 재서 말한다. 절감률을 추정으로 쓰지 않는다(`docs/COST-2026-12-01.ko.md`).
