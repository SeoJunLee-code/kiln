# 다음 물리 검토자에게 (10, 12-23, 가지 claude/review-physics-10)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #564 (#554 + #536) | 59fcc5d | 병합, 세 OS의 CI 뒤 | `review-both/RESULT.ko.md` |
| #561 (좌우 거울) | 6608b72 | 글 하나를 고치고 병합, #564와 CI 뒤 | `review-mirror/RESULT.ko.md` |

**남은 일**(인계의 3, 4): #555의 손해를 되돌리는 PR(session_013tULnSQ9W2KMP5ct6GiBFS), #498의 새 head, 모두 들어간 main에서 짧게 한 번.

**이어져야 할 해시**(1·2·4스레드와 compat 같음). `review-536b/same.ts --n 30` N · P(#561): Box2D 698040d5 · 65a883bb, Box3D e31dab0a · 35ea3f96. `--n 40` N · P · M(#564): Box2D 29dcaea7 · 329758bf · 41bfec86, Box3D 6cf4c229 · 4fcca4a5 · 92bafb2a. `review-sink/floor.ts --part T`: #564 677494eb · 18cf61aa, #561 f3e10b79 · c6c2d19d. 물리를 안 바꾼다는 PR은 이것부터 견준다.

**#555가 얻은 것을 잃지 않았나를 볼 자**: `review-555/together.ts`, `review-sink/floor.ts`(D·L·H·G·J), `review-534/heaps.ts`, `review-529c/plans.ts`(2D는 M·R·U가 이 저장소의 지금 문법에서 K104로 멈춘다. 3D만 돈다), `review-545b/walker.ts`, `review-mirror/stand.ts`. 모두 몇 분 안에 끝나고, `diff`로 두 판을 견주면 된다.

**배운 것**: 장면의 중력을 아래로만 두었다가 터지는 것을 놓쳤다(`review-both/gravity.ts`가 다섯 방향을 본다). 새 worktree에는 `npm ci --prefix backends/rapier`를 해야 시험이 돈다(안 하면 55개가 떨어지고 135개를 건너뛴다). 오류가 난 자의 출력은 `grep`으로 걸러서 본다(장면 전체를 찍는다).
