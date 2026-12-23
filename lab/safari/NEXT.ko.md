# #498을 물리 PR 셋(#554+#536, #561) 뒤에 마저 합치는 법 (2026-12-23)

가지 `claude/box3d-web-threads`의 7a2bc1fb 에서 이어 간다. #555까지 합쳐져 있다.

1. main을 합친다. 부딪힐 것: `k3/box3d.patch`, `kbox3d.mjs`, `kbox3d.wasm`, 두 `index.ts`.
2. `box3d.patch`는 main의 것을 쓰고 이 PR의 것(`b3KilnNap`, `b3KilnRouse`)을 다시 얹는다. `k3/.deps/box3d`를 깨끗이 하고(`git reset --hard`), main의 패치를 `git apply --index`, `python3 nap.py k3/.deps/box3d/src/solver.c`, `git diff HEAD > box3d.patch`, 다시 `git reset --hard`. (.deps가 없으면 `build.sh`를 한 번 돌리면 생긴다.)
3. `build.sh`, 이어서 `build.sh --check`. compat 두 파일은 main과 바이트까지 같아야 한다.
4. 두 `cast`는 배열을 마지막 `filterBy()` 뒤에 받는다(지금 그렇다). 물리 줄이 모듈을 부르는 곳을 더하면 `SHAKE=1 KILN_BOX3D_BUILD=alone node tests/fixtures/shaken.ts box3d`와 `SHAKE=1 KILN_BOX2D_BUILD=compat ... box2d`가 잡는다. 새 기능이 있으면 그 장면에 더한다.
5. `npm test`, `hashes.ts --check`, `[skip ci]` 없이 push. CI의 `browsers`가 Safari와 Firefox를 잰다(한 스레드와 번갈아 세 번). 그 숫자를 PR 본문에 적고 허브에 알린다(wasm이 바뀌었으니 검토가 필요하다).

측정: `run.ts`(판과 스레드를 번갈아, `ARGS`), `off.d`·`off.ts`(느린 틱마다 코어를 쥔 것), `rule.py`(멈춤 뒤 한 스레드 규칙), `sim.mjs`(스레드 고르는 규칙). 실행: 51268709565, 51270148749, 51271760204, 51272932553, 51274366050, 51275258736.
