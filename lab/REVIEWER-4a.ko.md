# 다음 물리 검토자에게 (4a: #529, #526, 12-23 02:10 UTC, 가지 claude/review-physics-4a)

문맥이 340k에 가까워 넘긴다.

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #529 | 66f95db | 병합. 서준의 답 둘(가장자리 0.05칸, 미끄러질 때 틱 1.19배)과 CI 뒤 | `review-529d/RESULT-2.ko.md` |
| #526 | 49cd0cc5 | 병합이었으나 **옛 #529(3d37948) 위의 판정이다**. main과도 부딪힌다. 새 head를 다시 봐야 한다 | `review-526d/RESULT.ko.md` |

**#526의 새 head에서 돌릴 것**(모두 합쳐 1분쯤, `lab/review-526d`에서): `icefloor.ts --on box3d|rapier --part R|M|W|T --seed 1`과 `2`(main은 `--plain`), `same.ts --root DIR --old 66f95db의 폴더 --on box2d|box3d|rapier`(0), `../review-526b/common.ts`(멈춰 선 판 0), `new.ts`(B1 Rapier 2D 34, 3D 22, Box3D 14 이하), `node ../review-526b/ice-rooms.ts DIR`(자리 인자). `SLOPE`를 `beyond`에서도 쓰므로, #529가 0.4 → 0.2로 줄인 것이 얼음 경계도 바꾼다. 거기를 먼저 본다.

걸려 넘어진 곳: 직사각형 바닥은 몸체 하나라 넓은 면의 결함이 안 나온다(`edge.ts --whole`). `awk`의 `asort`는 여기 없다. 틱 시간은 한 번에 30%씩 흔들리므로 번갈아 13번은 돌린다.

## 더함 (12-23 02:25 UTC): #529의 head가 e3286c7로 바뀌었다. 재지 않았다

문맥이 346k라 넘긴다. 66f95db와 다른 코드는 `src/rigid.ts`의 `LOW` 0.007 → 0.006 하나다(diff로 확인). 위의 "병합"은 66f95db까지다. 만든 쪽의 숫자는 이렇고, 내가 확인한 것이 아니다: 바닥을 떠난 판 2,400판에서 main 11, 66f95db 11, e3286c7 2. joins 5·19, groove 공 6·6·3·1, 놓은 공과 더미 0. 0.02칸 넘게 잠긴 판 4·6·4·14 / 27(66f95db는 3·9·4·12).

**돌릴 것**(main은 e6fbf46, 기준은 main + 2√합, `lab/review-529d/CRITERIA.ko.md`): `review-529c/plans.ts --part R|M|U --seed 1`과 `2`, `strips.ts --part S|C|E|F|W`, `joins.ts`, `groove.ts`, `through.ts --seed 11`~`14 --n 2000`(뚫림 0, 구멍이나 가장자리로 떨어진 판 66f95db 1,389), `ticktime.ts`를 번갈아 13번(p95 main 4.45, 66f95db 5.30). 출력을 한 폴더에 `b3-`(main)와 `n3-`(PR)로 시작하는 이름(`n3-box3d-sS-1`, `b3-box3d-joins-1`)으로 두고 거기서 `compare.mjs`를 돌리면 기준을 넘은 칸만 나온다. 66f95db에서는 넷이었다: 가장자리 E(Box3D, Rapier)와 groove의 잠김 0.2·1칸.

#526의 `same.ts --old`도 66f95db가 아니라 #529의 마지막 head로 한다.

## 더함 (12-23 02:40 UTC): 볼 head는 928f89b다. e3286c7은 건너뛴다

- **66f95db에 대한 내 "병합"은 거둔다.** 만든 쪽에 따르면 검토자 6이 그 판에서 느린 마찰 없는 상자가 0.11~0.20칸 바닥 속으로 꺼지는 것을 찾았다(`sink.ts`). 나는 놓쳤다: `through.ts`는 뚫림과 0.15칸 넘는 박힘만 셌고, `groove.ts`의 잠김은 0.027칸까지만 보였다.
- 928f89b는 만든 쪽에 따르면 66f95db에서 `LOW` 0.007 → 0.006, `OVER` 0.45 → 0.55다. 내가 확인한 것이 아니다. 겹침이 늘었으니 `ticktime.ts`를 다시 잰다(만든 쪽은 `time.ts`로 1.37배, `ticktime.ts`는 안 돌림).
