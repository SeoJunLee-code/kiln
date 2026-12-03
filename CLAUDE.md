# 이 저장소에서 일하는 세션에게

Kiln 엔진을 고치는 세션용이다. Kiln으로 게임을 만드는 에이전트용 안내는 `node src/cli.ts guide`와 `kiln new`가 쓰는 `AGENTS.md`다.

## 먼저 읽을 것 (이 순서, 여기까지)

1. `HANDOFF.md` 전체(약 2.8k자: 대기열, 최근 세션 요약, 다음 일). 목표·결정·작업 규칙·현재 상태·알려진 한계는 `docs/STATE.md`에 있고 필요할 때만 `grep -n "^## "`로 절을 찾아 연다. 시작 읽기 크기는 `node scripts/ctxbudget.ts --check`가 지킨다.
   - 세션 절을 쓸 때: 맨 위에 요약 하나(2,000자 이하), 전에 있던 절은 전문 그대로 `docs/history/`로. 코드 변경 설명은 커밋·PR 본문에 쓴다.
   - 이 저장소 밖에서 깔리는 시작 문맥(시스템·도구·스킬 목록)이 대화형에서 약 90k토큰이다(계정 플러그인은 `.claude/settings.json`에서 꺼 둠: 헤드리스 −10.7k). 킬른 문서는 그중 약 3~6k. `node scripts/sessioncost.ts`로 이 세션의 실제 값을 본다.
   - `docs/COST-2026-12-01.ko.md`, `PLAN-NEXT.ko.md`는 통째로 읽지 않는다(각 약 10k·20k토큰). 필요한 절만 `grep`.
2. 지난 기록 `docs/history/`는 처음부터 읽지 않는다. `grep`으로 찾는다.
3. 코드는 파일을 통째로 열기 전에 `node scripts/repomap.ts`(파일마다 한 줄: 줄 수, 담당 모델, 내보내는 것, import)와 `node scripts/repomap.ts --symbol NAME`(정의와 쓰는 줄)으로 찾는다.

## 검증

- 고친 뒤 첫 실행은 `npm run test:affected`(바뀐 파일이 닿는 시험만). push 전에는 `npm test`, `node scripts/hashes.ts --check`, 그리는 것을 고쳤으면 `node scripts/images.ts`.
- Node 24 이상이 필요하다. 클라우드 컨테이너에서는 `export PATH=/opt/node24/bin:$PATH`(없으면 `npm i --prefix /opt/node24 node@24`).

## 모델 분담 훅

- 파일마다 고칠 수 있는 모델이 정해져 있다(`.claude/model-routes.json`). 2026-12-02 사용자 지시: 세션 모델이 다른 모델 몫의 파일을 고쳐야 하면 **그 모델의 Agent 서브에이전트에 맡긴다.** Fable 세션에 오퍼스 몫이 생기면 Agent 도구로 `model: opus`, `effort: high`의 에이전트를 띄워 그 변경을 시킨다. 서브에이전트의 트랜스크립트가 훅이 읽는 모델이라 통과한다. 반대 방향(오퍼스 세션에 Fable 몫)도 같은 식으로 `model: fable`에 맡긴다. 에이전트를 띄울 수 없을 때만 `HANDOFF.md` 대기열에 이유를 적는다.
- 훅은 셸 명령 글에 다른 모델의 경로와 `>`·`rm`·`cp` 같은 쓰기가 함께 있으면 읽기만 하는 명령도 막고 대기열에 줄을 넣는다. 셸 heredoc으로 스크립트를 만들지 말고 Write 도구로 파일을 쓴 뒤 실행한다. 잘못 들어간 줄과 `.claude/handoff/` 제안 파일은 지운다.

## 비용

- 수치 집계·로그 분석·비교는 모델이 읽지 말고 스크립트로: `scripts/agentcost.ts`(`--attribute`, `--cache`), `scripts/ledger.ts report`, `bench/mcpsession.ts`.
- 넓은 탐색은 가벼운 탐색 에이전트에 맡기고 결론만 받는다. 이 세션의 모델은 설계와 고치는 일에 쓴다.
- 에이전트 실행은 돈이 든다. `scripts/agentrun.ts --dry`로 명령을 먼저 보고, 실제 실행은 사용자가 측정 예산을 정한 뒤에만 한다(`PLAN-NEXT.ko.md` "사용자가 정할 것").
- 효과는 재서 말한다. 절감률을 추정으로 쓰지 않는다(`docs/COST-2026-12-01.ko.md`).
