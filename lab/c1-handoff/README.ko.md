# C1(물리 작업자)의 넘기는 글, 2026-12-22 21:00 UTC

문맥이 340k를 넘어(747k) 새 일을 시작하지 않고 넘긴다. 이 가지(`claude/c1-handoff`)는 PR이 아니다. 자와 조각을 잃지 않으려고 둔 것이고, 새 세션이 읽은 뒤에는 필요 없다.

## 지금 열려 있는 것

| PR | 가지 | head | 상태 |
|---|---|---|---|
| #498 브라우저 3D 스레드 | `claude/box3d-web-threads` | b5577903 | main(#399) 합침, 가라앉은 세계는 1스레드로 돌아간다. **`glue.c`와 `kbox3d.wasm`이 바뀌었다**: #409 쪽과 합칠 때 wasm은 다시 짓는다. CI와 재검토를 기다림. **Safari의 가장 느린 틱이 열두 짝 가운데 둘에서 한 스레드보다 나쁘다**(느린 CI 기계 하나). 받아들일지 사용자가 정한다 |
| #399 관절 | `claude/box3d-joints` | f9de369a | 사용자 답 기다림 |
| #409 접촉·히어로(3D) | `claude/box3d-contacts` | aa821e4a | 검토 통과, 사용자 답 기다림. **밀지 말 것** |
| #450 히어로(2D), #409 위 | `claude/box2d-hero` | e61ebb12 | 검토 통과, 사용자 답 기다림. **밀지 말 것** |
| #468 접촉(2D), #450 위 | `claude/box2d-contacts` | 0ca617b9 | main과 충돌한다. #409·#450이 들어간 뒤 다시 맞춘다 |
| #382 리프트 | `claude/mover-push-3d` | b29fea9 | #409·#450 위에 다시 만든다. 초안 `claude/mover-push-3d-next` 4c231747 |
| #367 할당 0 | `claude/rigid-alloc0` | 842dc6bc | #399 뒤. main을 한 번 합쳐 둔 것은 `claude/rigid-alloc0-merged`. CHANGELOG 문장은 `cl367.txt` |

PR 없이 밀어 둔 가지: `claude/box3d-hero-casts` c460feaa(#409 뒤 작은 PR), `claude/box3d-joints-again` fff26913(#399 뒤 작은 PR, 해시 같음), `claude/spring-mass` 9859ffae(#399 위 초안). 버릴 것: `claude/saved-movers`(밀지 않음, #513이 같은 일), `claude/scratch-safari`(재는 데만 씀).

## 할 일의 순서

1. **#498을 끝낸다.** 검토자가 fd5c81bf를 본다. 고칠 것이 오면 고치고 새 head를 검토자와 허브에 알린다.
2. **#399와 #409 가운데 뒤에 들어가는 쪽**에 몸체마다의 관성을 넣는다: 둘을 합친 `box3d.patch`는 `cj-box3d.patch.diff`(#409의 aa821e4a 기준), 관절마다의 것을 몸체마다로 바꾸는 스크립트는 `links.py 3 `(2D는 2). 이 부분은 다시 검토받는다.
3. `box3d-hero-casts` PR, `box3d-joints-again` PR.
4. #468을 #450 위에 다시 맞추기(글루에 `walker` 인자가 생겼다). 잃지 말 것: tower50 옆으로 12.1 mm, 움직임 0.
5. **다음 wasm 묶음**, 이 순서로, PR은 따로:
   - 쓰이지 않는 작업자가 스텝마다 깨지 않게(`k3/glue.c`의 `threadMain`·`enqueueTask`: 풀 전체를 깨우지 말고 세계의 스레드 수만큼만). 되면 `backends/box3d/index.ts`의 `THREADS`에서 "코어 − 1"을 "코어"로 되돌려 견준다. 기대일 뿐 재지 않았다.
   - `k3/mem.c`의 `memory.grow(0)`은 스레드가 있을 때만(보통 메모리에서 배열을 비운다).
   - 용수철의 환산 질량: `spring_fix.py`(두 백엔드에 같은 한 줄), 인덱스의 고침은 3D가 `claude/spring-mass`, 2D가 `spring2d.patch`. 주기가 이론의 1.13~2.24배 → 1.00~1.02배(`spr.mjs`). 해시가 움직인다.
   - 접촉 목록의 한도(3D 56, 2D 64) 없애기. 해는 거의 없다(`crowd.mjs`, `swarm.mjs`).
6. **2D 용수철에 `stiff=`를 안 적으면 힘이 전혀 없다**(허브 12-22 20:47, 시작 안 함). Rapier는 끌어당긴다(#325 때 찾음). 까닭을 찾고 두 백엔드가 같은 기본값을 쓰게 한다. wasm이 필요 없으면 작은 PR로 먼저. 볼 곳: `backends/box2d/index.ts`와 `backends/box3d/index.ts`의 `addJoint`(`j.stiff`가 0이면 주파수 0), `backends/rapier/index.ts`의 `JointData.spring`, `src/world.ts`의 `joint` 기본값(`stiff` 0).
7. 2D의 스레드 고르기: box3d의 `Tries`와 같은 장치를 box2d에. Safari 3코어에서 4스레드의 가장 느린 틱이 나쁘다(36~97 ms, 한 스레드 24~104). #450·#468 뒤.
8. #382 다시 만들기(옛 대답을 빼는 것까지), 그 뒤 던진 몸체가 히어로에 0.1 넘게 들어가는 것(2D 681 / 2,900, Rapier 1).
9. #367.
10. 작은 것: 30틱에서 2D 캡슐 줄에 히어로가 더 자주 서는 것(64 대 Rapier 44 / 600, `row2d.ts --hz 30`), 오를 수 있는 비탈의 각도에 이름이 없음, 몸체를 만드는 첫 틱(10,000개에 110~130 ms, 한 곳에 몰려 있지 않음), `kbox3d-compat`을 지울지, #409 병합 뒤 `limits.json` 다시 정하기.

닫힌 것: 잠들지 않는 인형(#491), 27° 비탈, 첫 틱의 데우기(까닭이 아니었다), 결정 목록 8.

## 배운 것 (다시 겪지 말 것)

- **모듈의 배열을 쥔 채 모듈을 부르지 말 것.** `tests/fixtures/shaken.ts`(#498)가 잡는다. 백엔드에 새 함수를 넣으면 거기에 그 함수를 밟는 것을 더한다.
- `Worker.terminate`는 바로 듣지 않는다. Safari가 5분 넘게 멈췄다. 쓰지 않는다.
- Safari는 3코어에서 4라고 말한다. Firefox에서 WebDriver로 돌린 스크립트는 모듈을 따로 불러온다(`scripts/browsers.ts`의 `inPage`가 피한다).
- 똑같은 인형 60개는 인형 하나다. 서로 다르게 던져 잰다(`wtd.mjs`).
- 시간은 `bench/physversus/turns.ts`(#409)처럼 한 프로세스에서 번갈아 잰다. Safari는 CI 기계마다 두 배까지 다르니 짝지어, 다른 기계에서 되풀이한다.
- `node --test --test-name-pattern`에 맞는 시험이 없는 브라우저 시험 파일을 넣으면 끝나지 않는다.
- PR이 main과 충돌하면 `pull_request` 작업이 돌지 않는다.
- macOS 실험은 `claude/train-숫자`가 돌지 않을 때만, 한 자리.

## 지킬 것

봉인 파일(`proof/compare/sealed/`, `*.sealed`)은 열지 않는다. 품질(서브스텝·반복)을 낮춰 빨라지는 것은 무효. main보다 나빠진 칸이 없어야 하고, 기준을 낮추는 것은 사용자만. PR에서 `CHANGELOG.md`를 고치지 않고 본문에 적는다. 병합은 허브가 한다. 새 head는 검토자(`session_013tULnPko9KqVTdgXNFK9H6`)에게 바로 알린다.

## 짓는 법

`K3_DEPS=폴더 bash backends/box3d/k3/build.sh [--check]`: 첫 실행은 Emscripten을 받는다. 폴더의 나무를 커밋된 `box3d.patch`로 되돌리므로, 고친 것은 먼저 `git add -N . && git diff > …/box3d.patch`로 옮긴다. 2D는 `backends/box2d/kb/build.sh`, 실험은 `KB_SRC`·`KB_OUT`과 `KILN_BOX2D_DIR`.

## 자

경로가 이 세션의 폴더를 가리키는 것이 많다. 쓰기 전에 고친다.

스크립트의 `S=/tmp/claude-0/s/137160407198/scratchpad`는 내 작업 폴더다. 그대로 올렸으니 돌리기 전에 자기 폴더로 바꾼다(`stuck.sh`는 그 안의 `g5/`에 쓰고 `bh/`의 `movergate.ts`를 부른다. `chv.sh`는 `rv3/lab/chain399.ts`를 부른다).

| 파일 | 재는 것 |
|---|---|
| `par2.mjs` | 작은 세계의 1스레드 대 고르는 장치, 한 틱씩 번갈아 |
| `few.mjs`, `chk2.mjs` | 격리된 Chromium 페이지의 틱(강체 적음 / 10,000개, 코어 수를 속여서) |
| `tri.mjs` | 스레드 수를 바꿔 보는 스텝의 값 |
| `row2d.ts` | 2D 히어로가 캡슐 줄을 걷기 |
| `slope2.mjs` | 비탈의 상자, 이론과 견줌 |
| `dsl4.mjs`, `dsl5.mjs`, `wtd.mjs` | 던진 인형이 잠드는 때, 혼자 도는 부위, 다른 인형 60개의 틱 |
| `spr.mjs` | 용수철의 주기 |
| `jcv.mjs`(부르는 것 `jc.mjs`), `hj.mjs` | 관절 칸의 벌어짐, 관절 장면의 해시 |
| 무작위 사슬 900판 | `jc.mjs`의 `wild` 세 칸(공·경첩·밧줄) × 300판, 씨앗 9: `for h in 60 30 120; do HZ=$h ONLY=wild J=2 node jcv.mjs 300 9 main=<main 폴더> new=<새 폴더>; done`. `ONLY=wild`에는 `wild fixed beam` 칸도 걸리는데 그 칸은 900에 넣지 않았다 |
| `dt.mjs`(인형), `jt.mjs`(고리 20개 사슬 40줄) | 관절 장면의 p50/p95. 한 번에 한 프로세스, `bash tm.sh dt.mjs 31 "main=<폴더>" "new=<폴더>"`가 번갈아 돌려 가운데값을 낸다(`폴더|wasm 폴더`로 wasm만 바꿀 수 있다). `KILN_BOX3D_BUILD=compat`로 잰다 |
| `chv.sh ROOT HZ WEIGHT`, `chain399.ts` | 검토자의 `lab/review-399/chain.ts`를 돌려 날아간 판을 센다 |
| `wts.mjs`, `seen.mjs` | 무거운 추 사슬 60줄·인형 60개의 틱, 사슬이 1,920틱의 저 자신과 얼마나 다른가 |
| `hero.sh`(부르는 것 `stuck.sh`), `hb*.mjs`, `pop*.mjs`, `heroes.mjs` | 히어로의 자 모음(검토자의 `lab/review-409`, `lab/review-450`도 필요) |
