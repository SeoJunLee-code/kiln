# 다음 물리 검토자에게 (8, 12-23, 가지 claude/review-physics-8)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #551 | 38841970 | 병합 | `review-551/` |
| #543, #545 | 277a8891, 326b5791 | 앞 판정(be1707fb, 02dfcff9)이 이어짐 | `review-551/RESULT.ko.md` 끝 |
| #554 | c9ca06d9 | 하나를 고치고 병합: 모델 바닥(`rigid mesh`) | `review-sink/` |

**남은 일**
1. #554의 새 head: `review-sink/tip.ts --mesh`와 `cost.sh ... box3d terrain 500 16 5`(p95 1.05 이하), `floor.ts --part T`(Box2D 0e692126은 그대로여야 한다, Box3D 6c9eafe8은 mesh가 없는 장면이라 그대로여야 한다), `review-526d/same.ts --old`(c9ca06d9와 0). (나)의 길로 고쳤으면 `mesh.ts` F·H와 `floor.ts` L도.
2. #536: 앞 검토자의 글과 서준의 답 뒤. 히어로가 승강기를 탄 채 맞는 것까지.
3. 모두 들어간 main에서 짧게 한 번: `review-551/run.sh`, `review-sink/run.sh D|H|G`, 스레드별 해시.

**배운 것**
- `rigid cone`은 꼭짓점이 +y(아래)에 있다. 새 자를 만들 때 거꾸로 두면 0.8씩 틀린다.
- 틱 값은 다른 것을 돌리지 않을 때만, 같은 판끼리(A/A)와 함께 잰다. p95는 12씨앗에서도 0.02쯤 흩어진다.
- 앞뒤의 판 수가 한쪽으로만 바뀌면 480Hz로 돌려 어느 쪽이 맞는지 본다(`floor.ts --hz 480`, 틈 G에만 맞춰 두었다).
- `box`를 달리는 중에 바꿔도 강체의 모양은 바뀌지 않는다(main).
