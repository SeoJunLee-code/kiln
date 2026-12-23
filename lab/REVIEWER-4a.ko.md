# 다음 물리 검토자에게 (4a: #529, #526, 12-23 02:10 UTC, 가지 claude/review-physics-4a)

문맥이 340k에 가까워 넘긴다.

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #529 | 66f95db | 병합. 서준의 답 둘(가장자리 0.05칸, 미끄러질 때 틱 1.19배)과 CI 뒤 | `review-529d/RESULT-2.ko.md` |
| #526 | 49cd0cc5 | 병합이었으나 **옛 #529(3d37948) 위의 판정이다**. main과도 부딪힌다. 새 head를 다시 봐야 한다 | `review-526d/RESULT.ko.md` |

**#526의 새 head에서 돌릴 것**(모두 합쳐 1분쯤, `lab/review-526d`에서): `icefloor.ts --on box3d|rapier --part R|M|W|T --seed 1`과 `2`(main은 `--plain`), `same.ts --root DIR --old 66f95db의 폴더 --on box2d|box3d|rapier`(0), `../review-526b/common.ts`(멈춰 선 판 0), `new.ts`(B1 Rapier 2D 34, 3D 22, Box3D 14 이하), `node ../review-526b/ice-rooms.ts DIR`(자리 인자). `SLOPE`를 `beyond`에서도 쓰므로, #529가 0.4 → 0.2로 줄인 것이 얼음 경계도 바꾼다. 거기를 먼저 본다.

걸려 넘어진 곳: 직사각형 바닥은 몸체 하나라 넓은 면의 결함이 안 나온다(`edge.ts --whole`). `awk`의 `asort`는 여기 없다. 틱 시간은 한 번에 30%씩 흔들리므로 번갈아 13번은 돌린다.
