# 이 저장소에서 일하는 세션에게

Kiln 엔진을 고치는 세션용이다. **목표·100배 지표·개발 원칙의 정본은 `docs/CHARTER-2026-12-09.ko.md`다**(기존 아키텍처를 지키는 최적화 반복은 멈춘다, 옛 예제 해시 값은 지키지 않는다, 결정론·세 OS 일치는 지킨다). Kiln으로 게임을 만드는 에이전트용 안내는 `node src/cli.ts guide`와 `kiln new`가 쓰는 `AGENTS.md`다.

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

## PR (2026-12-18 사용자 지시, 12-09 규칙을 고침)

- **자동 병합**: 일을 시작하기 전에 통과 조건(시험, 해시, 사이트는 데스크톱·모바일 스크린숏과 링크, 성능 상한)을 PR 본문에 적고, CI 전체 통과·충돌 없음·헌장과 맞음·범위 일치면 묻지 않고 squash 병합. 코드·사이트·README 모두. 큰 구조 교체는 다른 세션의 검증 뒤.
- **사용자 확인**: 저장소 밖 공개(새 저장소 공개 전환, DOI, 커뮤니티 게시), 후원 계좌 칸, 돈 쓰는 일, 되돌리기 어려운 삭제. 기준으로 못 가르는 판단은 HANDOFF "결정 목록"에 모아 하루 한 번.
- 확인 예약(`send_later`)은 걸지 않는다. CI 결과는 GitHub 알림으로 받는다.

## 긴 세션 (2026-12-07 사용자 지시)

- **2026-12-18 사용자 지시(고침)**: 세션은 맡은 일 카드가 닫힐 때까지 이어 간다. 자동 압축은 넘길 이유가 아니다(`--handoff` 기본 340k). 다음 세션은 `HANDOFF.md` 맨 위 "여기서 시작"(30줄 이내)만 읽고 시작한다.
- PR 병합마다 `node scripts/sessioncost.ts --handoff`. 종료 코드 2면 새 일을 시작하지 않고 HANDOFF를 적어 병합한 뒤 `create_session`(`source_url` 이 저장소)으로 새 세션을 연다. PR을 하나도 병합하지 못한 채 다시 넘기려 하면 멈추고 묻는다. **2026-12-09 사용자 지시(고침)**: `create_new_session_on_fire` 예약 작업으로는 넘기지 않는다. 그렇게 열린 세션은 저장소 접근(`add_repo`, push, `gh api`)이 없어 두 번 다 일을 잃었다. 연쇄 한도(lineage depth 8 of 8)에 걸리면 허브 세션을 깨우는 예약 작업(`persistent_session_id`)으로 새 연쇄를 연다. 넘겨받은 세션은 일을 시작하기 전에 push가 되는지 확인하고, 안 되면 바로 멈추고 알린다. 절차는 `docs/STATE.md` "작업 규칙".

## 모델 분담 훅

- **12-19**: 허브도 Opus, 모델 실험은 API 키(`docs/HUB.ko.md`).
- **12-16 사용자**: 허브는 일을 나누고 작업자를 열고 검토·병합(코드는 안 고침), 작업자는 Opus 자식 세션. 작업자는 중요한 결정만 허브에 묻는다. 5시간 한도 전 자기 깨우기 예약. 동시 작업자 최대 5개, effort는 일의 종류로(훅, `scripts/hub.ts`). 정본 `docs/HUB.ko.md`.
- **조언자(12-19 사용자)**: `advisorModel: fable`, 정해진 네 경우에만(`docs/HUB.ko.md`).
- 작업은 전부 Opus(2026-12-03·12-05 사용자 지시). 세션·서브에이전트는 Opus(`model: opus`, `effort: high`). 예전 Fable 몫(코어·물리·렌더링)에서 막히면 Fable을 어드바이저로만(읽기·조언, 편집은 Opus). 경로표는 `.claude/model-routes.json`.
- 훅은 셸 명령에 다른 모델의 경로와 `>`·`rm`·`cp` 같은 쓰기가 함께 있으면 막고 대기열에 줄을 넣는다. heredoc 대신 Write 도구로 파일을 쓴 뒤 실행한다. 잘못 들어간 줄과 `.claude/handoff/` 제안 파일은 지운다.

## 비용

- 수치 집계·로그 분석·비교는 모델이 읽지 말고 스크립트로: `scripts/agentcost.ts`(`--attribute`, `--cache`), `scripts/ledger.ts report`, `bench/mcpsession.ts`.
- 넓은 탐색은 가벼운 탐색 에이전트에 맡기고 결론만 받는다. 이 세션의 모델은 설계와 고치는 일에 쓴다.
- 에이전트 실행은 묻지 않고 막지 않는다(2026-12-16 사용자 지시: 구독 한도에서 나감, 월 $100 상한 해제). 기록은 그대로 남긴다. `scripts/agentrun.ts --dry`로 먼저 보고, 지출은 `scripts/ledger.ts`에 남기고 HANDOFF에 누계를 적는다.
- 효과는 재서 말한다. 절감률을 추정으로 쓰지 않는다(`docs/COST-2026-12-01.ko.md`).
