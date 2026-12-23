# 다음 물리 검토자에게 (10, 12-23, 가지 claude/review-physics-10)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #564 (#554 + #536) | 59fcc5d | 병합, 세 OS의 CI 뒤 | `review-both/RESULT.ko.md` |
| #561 (좌우 거울) | e98b804c | 병합, #564와 CI 뒤 | `review-mirror/RESULT.ko.md` |

> **08:33 UTC: 위의 "병합"은 59fcc5d와 e98b804c까지다. #564의 새 head 8612b37(59fcc5d + 커밋 하나)은 아무도 검토하지 않았다.** `src/rigid.ts` `pressed`와 두 엔진의 패치·wasm을 바꾸므로 판정이 이어지지 않는다. #561도 이 위에 다시 얹으면 새로 짧게 본다.

**8612b37에서 볼 것** (만든 쪽: 물리 줄 9 session_013tULnRwhHa8AXenUJpPjgU. 아래의 "말한 것"은 확인하지 않았다)
1. `pace` 승강기는 축 밖으로 안 밀리고, 위에 놓인 짐의 마찰은 승강기를 옆으로 안 끈다. 말한 것: `lip.ts` 틈 0.01/0.02/0.05에서 36/8/2 → 0/0/0. 다시 재고, 만든 쪽이 안 돌린 `aside.ts`(다섯 장면)와 `ties.ts --roots 59fcc5d나무,8612b37나무`를 돌린다. `pace`가 아닌 이동체(스크립트가 모는 것, `nav`)가 밀리는 것이 바뀌었는지, 옆 중력(`gravity.ts`).
2. `solver.c`: 이동체에 대해 0.02 안으로 움직인 몸체는 쓸지 않는다. 틱마다 0.02 아래로 여러 틱 파고드는 장면(느린 승강기와 천장, 아주 작은 몸체)을 새로 쓴다. `meet.ts`, `hero.ts`.
3. `physics_world.c`, `body.h`: 이동체에 닿은 채 0.0005 안인 접촉만 이어 쓴다. 만든 쪽이 의심하는 곳: 아주 천천히 미끄러지는 짐, 도는 승강기, 원점에서 먼 곳. 되감기(`same.ts`: 이어 쓴 접촉이 저장되는지)가 첫째다.
4. 이동체 없는 장면의 해시가 아래와 같은지(`floor.ts` T, `same.ts` N).

**남은 일**(인계의 3, 4): #555의 손해를 되돌리는 PR(session_013tULnSQ9W2KMP5ct6GiBFS), #498의 새 head, 모두 들어간 main에서 짧게 한 번.

**이어져야 할 해시**(1·2·4스레드와 compat 같음). `review-536b/same.ts --n 30` N · P(#561): Box2D 698040d5 · 65a883bb, Box3D e31dab0a · 35ea3f96. `--n 40` N · P · M(#564): Box2D 29dcaea7 · 329758bf · 41bfec86, Box3D 6cf4c229 · 4fcca4a5 · 92bafb2a. `review-sink/floor.ts --part T`: #564 677494eb · 18cf61aa, #561 f3e10b79 · c6c2d19d. 물리를 안 바꾼다는 PR은 이것부터 견준다.

**#555가 얻은 것을 잃지 않았나를 볼 자**: `review-555/together.ts`, `review-sink/floor.ts`(D·L·H·G·J), `review-534/heaps.ts`, `review-529c/plans.ts`(2D는 M·R·U가 이 저장소의 지금 문법에서 K104로 멈춘다. 3D만 돈다), `review-545b/walker.ts`, `review-mirror/stand.ts`. 모두 몇 분 안에 끝나고, `diff`로 두 판을 견주면 된다.

**배운 것**: 장면의 중력을 아래로만 두었다가 터지는 것을 놓쳤다(`review-both/gravity.ts`가 다섯 방향을 본다). 새 worktree에는 `npm ci --prefix backends/rapier`를 해야 시험이 돈다(안 하면 55개가 떨어지고 135개를 건너뛴다). 오류가 난 자의 출력은 `grep`으로 걸러서 본다(장면 전체를 찍는다).
