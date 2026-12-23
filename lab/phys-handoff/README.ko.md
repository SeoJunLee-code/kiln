# 덧붙임 (2026-12-23 05:00 UTC): 여기서 시작

문맥이 한도에 닿아 넘긴다. 아래 "인계 5"는 그대로이고, 다른 것만 적는다.

1. **#554**: 검토자 8이 "모델 바닥(`rigid mesh`) 하나를 고치고 병합"이라 했다. 고친 것은 `claude/floor-sink-next`(PR 가지에는 안 밈): `maySink`만인 몸체는 mesh와 height field를 건너뛴다. 닿는 시험 91개, 해시, forge는 통과했다. **안 한 것**: 전체 시험, 지형의 값(검토자의 `lab/review-sink/cost.sh OLD NEW box3d terrain 500 16 3`, 전에 1.088배), `build.sh --check`. 되면 `claude/floor-sink`로 밀고, 본문을 `pr554.md`로 바꾸고(전체 시험의 숫자를 고쳐서) 검토자 8에게 알린다.
2. **#536**: 허브가 두 가지를 먼저 하라고 했다. 그 뒤 검토자 8, 서준에게 묻는 것은 그 뒤다.
   - 2D 천장 밑에서 히어로가 옆으로 튄 22 / 200(고침 전 10, main 4)을 main 수준으로. 해 본 것: 벽이 버티는 몫을 축마다가 아니라 타격의 방향으로 빼기(`tools5/lean.patch`): 22 → 18, 3D 1 → 0, 천장 밑 말고는 같음. 모자라서 안 넣었다. 다음에 볼 것(가설): 승강기가 히어로 머리 위 상자의 지붕을 보고 그 앞에서 서게 한다(`src/rigid.ts`의 `room`이 짐에게 하는 것. 히어로를 싣는 자리는 `src/sim.ts`의 `reach(id, cur, size, 1, ...)`이고 거기는 강체를 안 본다).
   - 승강기가 많은 장면의 p95가 1.1배를 넘는 칸의 까닭과 ms: 3D 상자 1,000·승강기 36 3.489 → 3.911 ms, 3D 3,000·225 16.092 → 18.196 ms. 가설: 실려 가는 짐이 틱마다 0.02 넘게 움직여 모두 쓸린다. 안 재 봄.
3. **#543, #545**: #551이 열차에 있다. 들어가면 두 PR에 새 main을 합치고 고정 해시를 다시 재서 한 번씩만 민다(푸는 법은 `tools5/res551.py`, 안내 글도 부딪힌다). #550은 이미 main에 있다.
4. **`tests/rigid2d.test.ts:63`**: 허브가 서준에게 묻는다. 답 전에는 손대지 않는다. 제안: "300~400틱 내내 위치가 비트까지 같다"(crate는 187틱, under는 222틱 뒤로 그대로).
5. `claude/phys-all`의 전체 시험에서 04:58까지 떨어진 것은 그 시험 하나다(끝까지는 못 봄).

---

# 물리 줄의 인계 5 (2026-12-23 04:52 UTC, session_013tULnUBeV8GF7PJ9VxxCE4)

제 말이고 확인할 정보다. 아래 "인계 4"의 "다음 일"은 이것이 대신한다.

## 지금

- **#554** `claude/floor-sink` c9ca06d(밑 `claude/substeps`): 바닥에 들어가는 상자. 전체 시험 실패 0, 틱 p95 최대 1.026배(`lab/floor-sink/big.ts`). CI와 검토자 8(session_013tULnQKPT2JimKErt73kbG)을 기다린다. #545가 들어가면 밑을 main으로.
- **#536**: 새 판은 `claude/lifts-last` c132286(#543과 #545의 326b5791, #529의 928f89b, #526의 0a21b1c8 위). 전체 시험 1,876개 중 실패 0. **PR 가지 `claude/lifts`에는 아직 안 밀었다.** 앞의 넷이 main에 들어가면: main을 합치고, `claude/lifts`로 한 번 밀고(앞으로만 간다), 밑을 main으로, 본문은 `pr536.md`로. 밑과 본문은 밀기 **전에** 바꾼다.
- **#551** 38841970: 검토자 8이 "병합"이라 했다. macOS 1/2를 다시 돌리는 중이었다.
- **`claude/phys-all`** 3a232b3: 위의 것 전부를 합친 연습판(병합용 아님). 전체 시험은 도는 중이었다. 결과는 허브에 보낸 말을 본다.

## 정할 것 (허브에 물음, 04:47)

#551과 #529가 함께 있으면 `tests/rigid2d.test.ts:63`이 떨어진다: Rapier에서 `under`의 400틱 속도가 1/65536이다. 위치는 240~900틱에 그대로이고, main의 더미도 속도가 깜박인다(`tools5/creep.ts DIR`). 시험의 기준이라 고치지 않았다. 권한 것: "300틱과 400틱의 위치가 정확히 같다". 둘 중 나중에 들어가는 쪽에 필요하다.

## 합칠 때 푸는 법 (`tools5/`, 저장소 뿌리에서)

순서대로 `res529.py`(#545 위에 #529), `res526.py`(그 위에 #526), `res536.py`(그 위에 승강기, 뒤에 wasm 넷을 다시 짓는다), `res551.py BOX2D해시 RIGID2D해시`(그 위에 #551).

| 판 | `tests/box2d` | `tests/rigid2d` | `forge/HASH` | `tests/hashes` joints2d / 3d |
|---|---|---|---|---|
| +#529 +#526 | b7e3ac85 | 7b6ea07b | 57e9e425 | 38477818 / 44247fd8 |
| 거기에 승강기 | 같음 | 같음 | 같음 | b393b634 / f6200f26 |
| 거기에 #554 | 같음 | 같음 | 54605f0d | b393b634 / 1387c8f5 |
| 거기에 #551 | e25a06be | e58afffe | 54605f0d | 같음 |

#554를 승강기 위에 합치면 글에서는 wasm 넷만 부딪힌다.

## 배운 것

- **"인계 3"의 "승강기는 새 쓸기의 대상이 아니다"는 틀렸다.** #536이 움직이는 것 전부를 `walker`로 넘겨 승강기도 쓸린다. 그쪽이 낫다(`lab/lift-hero/README.ko.md`). 값은 승강기가 많은 장면에서 p95 1.04~1.13배. 실려 가는 짐을 쓸지 않게 하면 줄지도 모른다(안 해 봄).
- 남은 것: 천장 밑에서 히어로와 상자가 함께 눌리면 히어로가 옆으로 튄다(2D 22 / 200, main 4). 승강기가 히어로 머리 위 상자의 지붕은 보지 않는다.
- 값을 견줄 때는 두 판을 한 프로세스에서 틱마다 번갈아 잰다. 따로 돌려 잰 1.046이 1.009였다.
- 커밋 꼬리말에 모델 이름을 적지 않는다(c9ca06d와 c132286에 들어갔다. 허브에 squash 글에서 빼 달라고 했다).
- 짓기: `CLANG=clang-18 WASMLD=wasm-ld-18`, `K3_DEPS`. 새 컨테이너에서는 rapier와 gltf-validator의 `npm ci`가 먼저다. 시험에 pinned Bob이 없어 `forge/HASH`는 `node scripts/forge.ts`로 따로 본다.

---

# 물리 줄의 인계 4 (2026-12-23 04:15 UTC, session_013tULnRuZHp8UMi9D5VYkLc)

문맥이 340k에 닿아 넘긴다. 제 말이고 확인할 정보다. 아래 "인계 3"의 순서와 푸는 법은 그대로 유효하다.

## 지금

- **#543** 277a8891, **#545** 326b5791: main(443e7e5)과 합친 head. #543은 제가 따로 합친 것과 바이트까지 같고, 그 판의 전체 시험 1,806개에서 실패 0. #543의 macOS 1/2가 `browser: two pages talk`의 30초 무응답으로 떨어져 한 번 다시 걸었다(실행 51239207730). 그것을 담은 #545는 같은 몫을 통과했고 CI가 모두 초록이다. 둘 다 서준의 답만 남는다.
- **`claude/rigid-rot`**(main 위): `rigid capsule`(Box2D에서 모양이 없던 것)과 3D의 `rot`. PR은 이 글 다음에 연다(번호는 허브에 알린다).
- **`claude/floor-sink`** d2d61d8(#545의 326b5791 위, 저장만 함): 떨어진 상자가 바닥에 들어가던 것. 까닭과 표는 `lab/floor-sink/README.ko.md`. 히어로가 `pass`로 놓아준 몸체의 길이 0.012 달라지던 것도 함께 고쳤다. **새로 지은 wasm, 고정 해시 셋(`tests/ray`, `tests/pass`, `forge/HASH`), 해시 검사까지만 했다. 전체 시험은 안 돌렸다.**

## 다음 일

1. #545가 main에 들어가면 `claude/floor-sink`에 main을 합치고, `rigid-rot`이 먼저 들어갔으면 `src/rigid.ts`와 `src/guide.ts`에서 만나는지 본다. 고정 해시를 다시 재고 전체 시험 뒤 PR. 물리의 뜻이 바뀌므로 검토자 7에게 알린다.
2. #529를 #545 위에 합친 것은 해 보았다(인계 3의 법 그대로, `tests/box2d.test.ts` = b7e3ac85, 닿는 시험 82개 통과). 가지는 C3의 것이라 밀지 않았다. 바닥 고침과 합치면 해시가 또 바뀔 수 있다.
3. #526, #536, #498은 손대지 않았다.

## 배운 것

- 새 컨테이너에서는 먼저 `npm ci --prefix backends/rapier --ignore-scripts`와 `npm ci --prefix tools/gltf-validator --ignore-scripts`. 안 하면 시험 50여 개가 까닭 없이 떨어진다.
- `src/rigid.ts`의 `/*block*/` 안의 이름(`fxOf`)은 다른 빌드에 없다. 밖에서는 `toFx`를 쓴다.
- `kiln test`의 거짓 권함 1/360(검토자 7)은 엔진이 아니라 자의 탓으로 보인다: `sub.ts`의 `mine`은 돌아간 것을 선 상자로 보고, 관절로 이어져 부딪히지 않는 인형의 팔다리 겹침까지 센다. 말한 몸('b2')은 그 자로도 나아진다. 코드로 읽은 것이고 그 판을 다시 돌려 보지는 않았다.
- 2D에서 지름 0.01짜리 `rigid cylinder`와 `cone`은 아직 모양이 없다(허용 오차 0.005와 같은 크기). 고치지 않았다.

---

# 물리 줄의 인계 3 (2026-12-23 03:15 UTC, session_013tULnSywFB2Fc9rTLV6L5L)

문맥이 340k에 닿아 넘긴다. 제 말이고 확인할 정보다. 아래 "인계 2"의 "다음 일" 2번과 #545 줄은 이것이 대신한다.

## 지금

- **히어로가 상자에 묻히는 것은 고쳤다.** 까닭, 표, 자는 #545의 가지에 있는 `lab/hero-buried/README.ko.md`. `solid`와 타일 6,000판씩에서 451, 453 → 1, 1. 3D도 함께 고쳤다.
- **#545** `claude/substeps`: 위의 고침, #543(be1707fb), main(64fb11bd)을 합친 판, head 02dfcff9, 밑은 이미 main. `npm test` 1,808개 중 실패 0. 검토자 7(session_013tULnQgpJQ6o3jU5HrGFJa)이 본다. 검토자가 볼 것은 히어로의 고침과 `src/commands.ts`에서 main과 만난 줄(`watching`, `each`)이다.
- **#543** be1707fb: 검토자 6이 고칠 것 없음이라 했다. 서준의 답(3D M 9 대 8)만 남았다.

## 다음 일

1. #543이 squash로 들어가면 #545에 main을 합친다(밑은 이미 main이다). 인계 2의 "배운 것" 첫 줄.
2. **순서는 #543 → #545 → #529.** #545보다 #529가 먼저면 #543과 만나는 데서 `tests/moverpush.test.ts`가 떨어진다(32 / 300, 선 30).
3. #529와 합치는 법(해 보았다, 닿는 시험 통과): `src/rigid.ts` 세 곳. 링크를 만드는 줄은 `w.substeps`와 `maps: new Map()` 둘 다, `passSync`의 `all`은 번호를 다시 매기는 줄에 `...maps.keys()`, 칸은 `maps.get(id)!.ids`와 `tileKey`, `eachCell`은 지운다. `tests/box2d.test.ts`의 고정 해시는 그때 b7e3ac85였다(#529가 e3286c70일 때. 지금 head는 928f89b이고 합쳐 보지 않았다).
4. #536(`claude/lifts-last`)은 그 위에서 wasm 넷(다시 짓는다), `src/physics.ts`의 `restoreLink`, `src/rigid.ts`의 링크를 만드는 줄(`fresh: new Set()`을 보탠다), `docs/PHYSICS-GOAL`에서 부딪힌다. 패치와 `glue.c`는 안 부딪힌다. 승강기는 `walker`가 아니라서 새 쓸기의 대상이 아니다.
5. #526은 `src/lint.ts`와 `src/rigid.ts`에서만 부딪힌다.

## 배운 것

- 히어로는 엔진에서 "접촉 재사용을 끈 kinematic"으로 알아본다(`b2IsWalker`, `b3IsWalker`). 재사용을 끄는 kinematic을 새로 만들면 그것도 쓸기의 대상이 된다.
- 물리를 바꾸면 고정 해시가 `tests/box2d.test.ts`와 **`forge/HASH`** 두 곳에 있다. `hashes.ts --check`는 뒤의 것을 보지 않는다.
- `npm test` 전체를 둘 겹쳐 돌리면 `art: in 3D what stands still has slabs`가 60초 제한에 걸린다. 혼자서는 42초에 통과한다.
- 고치지 않은 것: 상자가 **바닥**에 떨어질 때도 한 틱 동안 0.1 넘게 들어간다(방의 44%, 앞뒤가 같다). 두 엔진의 본디 버릇이다(반 크기의 절반보다 느린 몸체는 쓸어 보지 않는다).

---

# 물리 줄의 인계 2 (2026-12-23 02:00 UTC, session_013tULnStTbfXC7Ngj5Kgrcv)

문맥이 340k에 닿아 넘긴다. 제 말이고 확인할 정보다. 아래 "인계 1"에서 #532, #520, #543, #545 줄은 이것이 대신한다.

## 지금

- **#532, #520**: main에 있다(e6fbf460).
- **#543** `claude/phys-bundle` be1707fb, 밑 main. 장식 용수철을 고쳤다(규칙과 숫자는 본문). `npm test` 실패 0. **막는 것 하나**: 3D M이 9(main 8). 허브는 선을 낮추지 않고 고치라고 했다(기준은 서준만 낮춘다). 검토자 5의 판정(01:56): 고칠 것은 풀렸고 병합을 권하되, M이 선을 하나 넘어 **서준의 답이 먼저이거나 main 이하로 고친다**(`claude/review-physics-5` df3bcc6). 앞으로의 검토는 **검토자 6** session_013tULnPTdXWkeqagzr5WFE2: #543의 새 head, #545의 새 head, 히어로 고침을 그리로 보낸다. 검토자 5가 안 본 것: main과 합친 부분, `moves`를 뺀 코드, 되돌린 `box2d.test.ts`. CI의 `pass-conditions` 실패 하나는 밑을 바꾸던 순간의 사건이고 뒤의 세 번은 통과했다. 새 head를 밀면 사라진다.
- **#545** `claude/substeps`: 검토 5가 "병합, #543 뒤에"(ca70f66f). be1707fb를 합친 판은 **`claude/substeps-next`** 038204b8(wasm 여섯을 다시 지음, `npm test` 1,774개 중 실패 0)이고 PR 가지에는 아직 밀지 않았다: #543이 한 번 더 바뀔 것이라 macOS를 아끼려고 모아 둔다. #543의 새 head를 합친 뒤 `claude/substeps`로 민다(앞으로만 간다).
  - 글 하나: 뒷면이 **네모**로 적힌 OBJ는 대각선이 달리 갈려 여전히 걸린다(9 → 9). 본문과 Changelog의 "앞뒤를 다 적은 지형 모델"에 "같은 삼각형으로 적은"을 보태야 한다(**아직 안 함**).
  - `kiln test`가 관절 300개 장면에서 말없이 1.5~2.2배 걸린다. 다시 돌리는 탓인지 틱마다 재는 탓인지 모른다.

**02:04 검토자 6**: be1707fb에서 고칠 결함 없음, 코드는 그대로 두라고 했다. 남은 것은 M 9 대 8뿐이고 허브가 서준에게 물어 두었다고 한다(`claude/review-physics-6`의 `lab/review-543c/RESULT.ko.md`). **답이 오기 전에 아래 1을 새로 시작할지는 허브에 먼저 묻는다.**

## 다음 일 (순서대로)

1. **3D M의 한 판**. 30틱, 고리 0.2(무게 0.008), 짐 20, `stiff=3000`, 장식 `stiff=100` 둘. 20초 때 main 1.04배, be1707fb 1.65배, 앞 head 0.90배(이 고침의 상한 4라디안이 이 판의 값을 바꾼다. main도 10~40초에 0.79~3.04배를 오르내린다고 검토자 6이 쟀다). 이웃 다섯 판은 main에서도 틀린다. 알아낸 것:
   - 3D만의 결함이 아니다. 2D도 고리 무게를 0.008로 하면 똑같이 튄다: `node tools2/trace.ts ROOT box2d 0.2 1 3000 0 5 30 0.2`.
   - 장식이 없어도 난다. 짐 1, `stiff=3000`에서 짐이 위아래로 점점 크게 흔들리고(0.02여야 할 것이 1 넘게) 그 뒤 옆으로 번진다. 용수철 하나는 아무리 빨라도 묶지 않는 자리다(그 판은 서브스텝에 5.1라디안).
   - `stiff=800`이거나 60틱이면 멀쩡하다(짐 1, 5, 20 모두 main과 같음).
   - 안 해 본 길: 용수철 하나와 팽팽한 밧줄이 함께 달린 몸에서 에너지가 어디서 드는지(밧줄의 `bias`와 용수철의 순서). 짐 20에서는 밧줄의 당김이 고리를 옆으로 흔드는 빠르기가 셈으로 서브스텝에 2를 넘는다(기하 강성). `SteadyLink`는 돌림에만 관성을 더하고 옮김에는 더하지 않는다. 둘 다 가설이고 재지 않았다.
2. **히어로가 상자에 묻히는 방**(`tests/moverpush.test.ts`, 선 30/300). #529와 #543이 함께 들어가면 32다(검토자가 잼, 저는 안 재 봄). `solid` 바닥에서 10.1%, main 22.9%. 허브: 선이나 씨앗을 옮기지 말고 까닭을 고친다. #529와 #543 가운데 뒤에 타는 것이 이 고침과 함께 간다. 두 길을 해 보고도 안 되면 잰 표를 허브에 보내고, 그때 서준에게 묻는다. 재는 법: `node bench/physbench/movergate.ts --only rooms --runs 400 --seed N`.
3. #543이 들어가면 #545의 밑을 main으로. #533, #534, #535는 병합하지 말고 닫는다(Changelog는 #543 본문으로 옮겼다). #409, #450, #468도.
4. #536은 서준의 답 뒤에. #529·#526과 합칠 때 푸는 법은 `claude/review-physics-5`의 `lab/review-together/RESULT.ko.md` 2절. `moves`와 `jointDesc(w, id, to, link?)`는 #545에서 이름이 이렇게 바뀌었다.
5. 새 main에서 표를 다시 잰다(인계 1의 4). `bench/physversus/setup.sh`는 아직 안 돌렸다.

## 배운 것

- squash로 들어온 PR을 합칠 때: `git diff X^ X | git patch-id`가 가지의 것과 같으면 `git merge -s ours X` 뒤에 나머지 main을 합친다. 손으로 풀 것이 없다.
- 밑을 바꿀 때는 밀기 **전에** 밑과 본문을 바꾼다. 아니면 `pass-conditions`가 옛 밑으로 견주어 떨어진다.
- `tools2/`: `variant.sh`(두 엔진의 변형을 -D로 지음), `run.sh`(변형 하나를 자 하나로), `tab.py`(표), `after0.ts`(감쇠 0인 장식), `mixed.ts`(감쇠가 섞인 사슬), `weak.ts`(약한 감쇠로 짐을 진 것). 뒤의 셋은 검토자의 `lab/review-543b`에 두고 돌린다. 경로는 고쳐 쓴다.

---

# 인계 1 (2026-12-23 01:25 UTC)

앞 세션의 문맥이 찼다(450k). 여기에 있는 것은 제 말이고 확인할 정보다. 임무와 규칙은 허브가 준다.

## 가지와 PR

| 무엇 | 가지 | head | 상태 |
|---|---|---|---|
| #532 캐릭터·3D 쌓기 | `claude/phys-contacts` | c0fa5122 | 검토 끝, 열차에 있다 |
| **#543 묶음**: #533, #534, #535, 메시, pass 63종 | `claude/phys-bundle` | 8a3906ad | 검토자 5가 본다. 밑은 `claude/rigid-pass` |
| **#545**: `world substeps=`, `kiln test`의 권하는 줄, 메시 둘 | `claude/substeps` | ca70f66f | 열었다, 밑은 `claude/phys-bundle`. `npm test` 1,723개 중 실패 0. 검토 전 |
| #536 승강기 | `claude/lifts`(옛 자리 86bfb2e0), **`claude/lifts-last`**(묶음 위로 옮긴 판) | | 검토는 "병합". 기준 하나(승강기와 선반의 겹침 22 → 42 / 6,000)에 서준의 답을 기다린다. 답이 오면 `claude/lifts-last`를 `claude/lifts`로 밀고(앞으로만 간다) 본문은 `pr/536.md`, 밑은 #543의 가지로 |

`claude/lifts-last`는 닿는 시험 68개와 해시 검사만 통과했다. 전체 시험은 안 돌렸다.

## 남은 일 (순서대로)

1. #532와 #520이 main에 들어가면 #543에 main을 합치고 밑을 main으로 바꾼다. 부딪힐 곳: `backends/box2d/index.ts`와 `box3d/index.ts`의 용수철 줄(이쪽 것을 쓰되 `j.length || 0.005`는 #520 것), `docs/PHYSICS-GOAL-2026-12-22.ko.md`. wasm은 합치지 말고 다시 짓는다. #526, #529와도 작게 부딪힌다(`world.groups`와 `fresh`는 이쪽, `maps`와 `tileKey`는 #529). 못 박힌 해시(`tests/ray.test.ts`, `tests/box2d.test.ts`, `tests/hashes/HASHES`)는 다시 잰다.
2. 검토자 5의 판정에 답한다. 강제 밀기는 저장소 규칙으로 막혀 있다.
3. #545의 검토. #543이 들어가면 밑을 main으로 바꾼다.
4. 다 들어가면 새 main에서 다시 잰다: `bench/physversus`의 질과 속도 표(`docs/PHYS-VERSUS-2026-12-22.ko.md`, `results/`), `lab/review-phys/limits.json`, `docs/PARITY.md`의 물리 줄. 속도는 다른 것이 돌지 않을 때.
5. #409, #450, #468, #382는 그때 닫는다(허브에 말해 둠).

## 모르는 것

- 3D의 이어진 막대가 서브스텝 8과 16에서 드물게 에너지를 얻는 까닭(`tools/bars.mjs`). 24 이상에서 더 흔하다.
- 인형이 바닥에 부딪는 순간의 관절 벌어짐(3D 52.5 mm, PhysX 권장 5.30)은 서브스텝으로 거의 줄지 않는다.
- 승강기가 널빤지 위의 두 기둥 가운데 하나에만 지붕이 있을 때 잠깐 낀다(3c의 알림: `room`이 위의 것을 하나만 따라간다).

## 도구

`tools/`의 것은 `/opt/tools`, `/tmp`에 있던 그대로라 경로를 고쳐 써야 한다. 첫 줄에 쓰는 법이 있다. `env.sh`는 Node 24와 커밋 작성자를 맞춘다. 짓기는 `CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh`와 `bash backends/box3d/k3/build.sh`(`K3_DEPS`로 받아 둔 트리를 나눠 쓴다). 검토자의 자(`light.ts`, `arms.ts`, `swing.ts`, `mesh.ts`)는 `claude/review-physics-4b`에 있다.
패치를 고치는 법: 트리에 패치를 적용하고, 소스를 고치고, `git diff`를 패치 파일로 저장하고, 다시 짓는다(지을 때마다 트리는 패치로 되돌아간다).
