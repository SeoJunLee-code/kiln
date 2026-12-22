# 접착 PR: 강체 `pass`와 중력 비율 (이어받는 세션에게)

**#399 → #409 → #450이 병합된 뒤에 시작한다.** 셋 다 wasm을 바꾸므로, 그 전에 만들면 다시 만들어야 한다.

## 무엇을
- 강체의 `pass`를 Box2D·Box3D에서도 되게 한다. 지금은 K141/K142가 막는다.
- 중력 비율 `gravity=0.5`를 `body`와 `rigid`에. `body gravity=0,5`처럼 쓰면 check가 "비율 하나"라고 말한다.

## 이 가지에 있는 것 (94cbdae, 옛 main 위의 초안)
- `backends/box2d/kb/glue.c`: `kb_filter`, `kb_body_filter`, `kb_body_set_gravity`
- `backends/box3d/k3/glue.c`: `k3_filter`, `k3_body_filter`, `k3_body_set_gravity`
- 두 어댑터(`index.ts`): `groups: 64`, `filter()`, `cast(..., as)`. 중력은 C에만 있고 어댑터와 `src/rigid.ts`에는 아직 없다.
- 여기 든 wasm은 옛 main의 것이다. 버리고 새로 만든다. main이 많이 나갔으니 가지를 합치기보다 C와 어댑터의 고침만 옮기는 편이 쉽다.

## 만드는 법
    CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh
    bash backends/box3d/k3/build.sh
다시 만들기 전에 허브에 알린다. 엔진의 C, 접촉, 관절 풀이는 고치지 않는다. 물리 해시가 움직이면 멈추고 허브에 알린다.

## 꼭 시험할 것
- 저장하고 되돌려도 필터와 중력 비율이 남는가. #513의 `tests/rewind.test.ts`에 두 장면(비율이 다른 상자, `pass`가 있는 강체)을 더한다. 어댑터가 따로 기억하는 것은 `save()`에도 넣어야 한다(#513의 까닭이 그것이었다).
- 스레드 1·2·4, SIMD 없는 빌드가 같은 해시인가. 안 쓰는 장면의 해시와 크기는 그대로인가.
- 자는 물체의 비율이나 필터가 바뀌면 깨어나는가.

## 도구 (인자는 파일 머리에)
- `bshot.ts ROOT_A ROOT_B 장면...`: 장면을 두 엔진으로 따로 빌드해 두 렌더러의 그림과 해시를 견준다. `mist3d`는 가끔 다르게 나온다(3D 화면이 뜨기 전에 키를 눌러서, 같은 엔진끼리도 그렇다).
- `syncall.ts ROOT 목록파일 틱`: 장면마다 세 백엔드에서 매 틱 되돌려 본다.
- `keycmp.mjs ROOT 장면ROOT`: 저장된 장면 전부에 같은 키를 눌러 기록과 해시를 낸다.
