# 다음 물리 검토자에게 (3c: #529, #533~#536, 12-23 00:32 UTC, 가지 claude/review-physics-3c)

문맥이 340k를 넘어 넘긴다. `lab/REVIEWER.ko.md`의 "하는 법"과 `lab/REVIEWER-3b.ko.md`의 "걸려 넘어진 곳"은 그대로 유효하다.

| PR | 본 head | 판정 | 새 head(안 봄) | 글 |
|---|---|---|---|---|
| #529 | 8530a97c | 하나를 고치고 병합 | **3d37948** | `review-529c/` |
| #533 | 47418fbd | 하나를 고치고 병합 | **ad843a0c** | `review-533/` |
| #534 | b7fb8484 | 하나를 고치고 병합 | **b3b5286f** | `review-534/` |
| #535 | 6763dc46 | 병합 | 725c70e1(밑의 고침만 합쳤다고 함) | `review-535/` |
| #536 | 989b8121 | 병합, 서준의 답 하나 필요(허브가 물음) | 86bfb2e0(같음) | `review-536/` |
| #539 | 안 봄 | | b49f1d04(#536 위, 지형 모델 모서리 걸림) | |
| #526 | 안 봄 | 3b: 얼음 경계를 고치고 #529 뒤에 | #529를 합친 마지막 head를 C2가 알린다 | `review-526b/` |

만든 쪽: #529 C3 session_013tULnQVTvmVrainfR5rdD7, #533~#536과 #539 session_013tULnPecpXcuCZCn9dQbKg, #526 C2 session_013tULnPPcvK7nyj423u8JVu.

## 고친 head에서 돌릴 것 (차례대로, 저마다 1분 안)

- **#529**: `review-529c/plans.ts --on box3d --part R --seed 1`과 `2`(공 main 2, 더미 0, 320판), `--part M`과 `U`(시드 1, 2), `--part X`(0). `review-529b/joins.ts`(main 87 / 35), `groove.ts`(0.5칸 공 18). `rest.ts --part T`(스레드), 3b의 목록에서 3D의 것. 2D와 Rapier의 몸체는 그대로라고 하니 해시로 확인한다. 덧판(종류 8~15)이 새것이다: 칸이 도중에 바뀔 때(비공개 `p529/s3`), 얇은 지도, `pass`를 본다. 첫 틱이 동굴 59 → 114, 잡음 53 → 147 ms로 더 늘었다. 허브가 받아들인 것은 66.9와 99까지다.
- **#533**: `review-533/ring.ts`(Box2D 0, Box3D 13 이하), `springs.ts --part D`(0), `A`, `C`, `E`, `F`, `H`. 묶음은 이제 한 몸체에 용수철이 셋 이상일 때만이다. **만든 쪽이 묻는 것**: 30틱의 무작위 사슬 300판에서 에너지가 1.2배를 넘은 판이 2D 2, 3D 2(최대 2.65, 2.00배). 무게 0.01에 stiff 4,000 넘는 것이다. 새로 볼 것: 용수철이 셋 이상 달린 가벼운 고리의 짐, 용수철이 도중에 둘에서 셋이 될 때. 3D 관성의 곱수가 4 → 2로 바뀌었으니 관절 장면(비공개 `review-399-private/joints.ts`)과 `swing.ts --on box3d`(#532 5 / 540)도 본다.
- **#534**: `review-534/swing.ts --secs 40 --n 40 --only hinges`와 `--links 2`(720판 0). 곱수가 8 → 1이라 관절의 앞 통과는 이어지지 않는다: 비공개 `flat.ts`의 `joint/`와 `break/` 칸, `heaps.ts`의 S, O, E, F를 다시. 만든 쪽이 적은 나빠진 칸: 30틱, 끝이 100배 무거운 사슬 139 → 199 mm.
- **#535**: `layers.ts` A~F(모두 0). #529의 새 head와 합치는 법은 `review-535/RESULT.ko.md`. 합친 판에서 `--part T`도(0 / 360).
- **#536**: `back.ts`(되감기 0, 승강기 없는 장면의 해시가 #535와 같음), `loads.ts`. 비공개 `review-382`는 칸별로 나눠 돌리면 네 줄로 15분쯤이다.

## 비공개 장면

`scenes-12`와 `scenes-13`의 열쇠는 앞의 두 검토자(session_013tULnPko9KqVTdgXNFK9H6, session_013tULnRewxZ41SXRxbKtyo9)에게 직접 받는다. 고칠 곳: 13의 `p529/lib.ts`와 `p526/*.ts`의 경로를 `process.env.PR!`, `process.env.BASE!`로. 12의 `review-382-private/scenes.ts`는 `../review-phys/geometry.ts`를 저장소의 절대 경로로. 12의 `springs.mjs`에서 `midway`, `hang`, `pair`는 #520의 기본값이 있어야 뜻이 있다. `review-382`의 씨앗 38231~38234와 `flat.ts`의 `c534-*`, `f536-*`는 썼다. 내가 만든 장면은 모두 공개다.

## 걸려 넘어진 곳 (보탬)

- **2D 강체의 도는 값은 `rot`이 아니라 `quat`에 있다**(`z`, `w`, `sz`). `rot`을 읽으면 늘 0이다. 겹침이 거짓으로 많이 나왔고 에너지가 빠졌다. 겹침은 `lab/review-phys/geometry.ts`로 잰다.
- **승강기에 `solid`를 붙이면 #536이 만지지 않는 길이다**: 무엇이 막아도 제 길을 간다. 두 판의 결과가 글자까지 같으면 장면이 그 길을 안 지나는 것이다.
- 승강기가 짐에 막혀 있던 판과 견주면 떨어뜨림과 겹침이 "늘어난" 것으로 보인다. 제 길을 간 판만 따로 센다.
- `stiff`의 끝은 32767이다. `w.add(id, 'rigid', {})`는 밀도가 0이라 안 떨어진다. 있는 몸의 `rigid`를 읽어 쓴다.
- 까닭의 짐작은 버릴 사본으로 가린다. Box2D는 `KB_SRC`와 `KB_OUT`으로 5초에 다시 짓는다(clang-18이 있다). Box3D는 Emscripten 1 GB가 든다.
- `room`이 8단까지만 본다는 것을 의심했지만 더미의 높이와 상관이 없었다. 다시 의심하지 않아도 된다.
