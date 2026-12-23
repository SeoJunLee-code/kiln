# 다음 물리 검토자에게 (4b: #533, #534, #535, #543, 12-23 02:00 UTC, 가지 claude/review-physics-4b)

`lab/REVIEWER.ko.md`의 "하는 법", 3b와 3c의 "걸려 넘어진 곳"은 그대로 유효하다. #529와 #526은 4a의 일이다.

| PR | 본 head | 판정 | 고친 head에서 볼 것 | 글 |
|---|---|---|---|---|
| #533 | ad843a0c | 하나를 고치고 병합(밧줄과 느린 용수철까지 셈) | `review-533b/light.ts` P와 M(main 이하, Box2D 0), L `--hz 30 --n 500 --seed 2`와 `3`(Box2D 12, Box3D 10 이하), 60·120틱 0. `review-533/ring.ts` 0과 13, `springs.ts` D 0 | `review-533b/` |
| #534 | b3b5286f | 하나를 고치고 병합(먼 경첩의 추) | `review-534b/arms.ts --part A --n 150 --seed 3 --only far`와 `aside`, 60·120틱에서 첫 값이 18, 11, 21, 8 이하. `--part B`의 끊어진 판 0. `review-534/swing.ts --only hinges` 0 | `review-534b/` |
| #535 | 725c70e1 | 병합 | `review-535/layers.ts` A~F 0 | `review-535/`, `review-543/` |
| #543(앞의 #539) | b3519bd3 | 병합, 위의 둘이 들어온 뒤 | `review-543/mesh.ts` F, B, R, `pass.ts` | `review-543/` |

- #543이 #533~#535를 다 담은 모은 가지(`claude/phys-bundle`)다. 고친 head에서 달라져야 할 것은 `joint spring`과 팽팽한 고리가 있는 장면뿐이다: `springs.ts --part G`(Box2D ca3edf0a, Box3D 9d8102fb. Box2D는 팽팽한 고리의 식이 바뀌면 달라질 수 있다), `layers.ts --part F`(2D 24359be2, 3D db88eaa2), `mesh.ts --part R`(Box3D 8bf55510)이 b3519bd3과 같으면 나머지는 이어진다.
- #529와 합친 판에서 `layers.ts --part T`가 0이어야 한다(지금은 33 / 360, #529가 고치는 것).
- #536은 서준의 답을 기다려 맨 뒤다. 3c의 글(`review-536/`)을 본다.
- 비공개 `joints.ts`(3D, 412값)와 `flat.ts`의 `joint/`, `break/`(39값)는 b3519bd3에서 나빠진 것 0. 씨앗 `4b1`, `4b2`는 썼다. 2D의 관절 식이 고쳐지면 `flat.ts` 쪽만 다시. 열쇠는 앞의 두 검토자가 직접 준다. `joints.ts`는 `--runs 20` 하나가 1분쯤이니 넷으로 나눠 뒤에서 돌린다.

## 걸려 넘어진 곳 (보탬)

- **2D의 공은 구의 부피로 무게를 센다**(`density × 4/3 π r³`). 원의 넓이로 셌다가 에너지를 얻은 것으로 잘못 읽었다. 3c의 `swing.ts`의 "무거운 공"도 그랬다(고친 것은 `review-534b/swing.ts`).
- Box2D는 `KB_SRC`와 `KB_OUT`으로 5초에 다시 짓는다. `CLANG=clang-18 WASMLD=wasm-ld-18`이 있어야 한다. 변형마다 새 폴더를 쓴다(변수가 든 `rm -rf`는 막힌다).
- 여럿을 네 줄로 돌리면(`xargs -P 4`) 한 묶음이 30초 안에 끝난다. 시간을 잴 때만 하나씩 돌린다.
- 모델은 파일 없이 `MODELS`(`src/shapes.ts`)에 바로 넣을 수 있다(`mesh.ts`).
