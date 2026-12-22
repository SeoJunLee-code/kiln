# make3d 만들기: 나눈 조각과 이음매

약속의 정본은 [`CONTRACT.ko.md`](CONTRACT.ko.md)다. 이 파일은 카드를 나눠 만드는 세션들이 서로 맞물리게 하는 것만 적는다. 약속과 다르면 약속이 이긴다.

## 파일과 담당

| 파일 | 무엇 | 카드 |
|---|---|---|
| `scripts/check3d.ts`, `scripts/make3d/measure.ts` | 폴더 하나를 약속의 항목 1~5로 재는 자와 그 명령. 만드는 쪽 코드를 import하지 않는다 | 1 |
| `bench/compare3d/fresh.json` | 새로 지은 명세(`practice.json`과 같은 꼴) | 1 |
| `scripts/make3d/spec.ts` | 명세 읽기, 틀린 명세의 `E 칸 까닭` | 2 |
| `scripts/make3d/layout.ts`, `scripts/make3d/shapes.ts`, `scripts/make3d/glb.ts` | 자리와 모양(`Plan`), 삼각형, GLB 쓰기 | 2 |
| `scripts/make3d/scene.ts` | `Plan` → `scene.kiln`, 스크립트, 부분 GLB | 3 |
| `scripts/make3d.ts` | 명령. 카드 2는 `object.glb`까지, 카드 3이 장면과 스스로 확인하기를 붙인다 | 2 → 3 |
| `tests/make3d-*.test.ts` | 카드마다 자기 시험 | 모두 |

`src/`는 고치지 않는다(채점은 원래 엔진으로 한다). 의존성을 더하지 않는다. 실행할 때 `node_modules`가 없다. 물건 이름과 role의 낱말을 보고 자리·크기·움직임을 가르지 않는다(모양의 장식도 그렇다). 명세의 칸만 본다. 난수와 시각을 쓰지 않는다: 같은 명세면 같은 바이트.

## Plan (카드 2가 내고 카드 3이 쓴다)

좌표는 glTF 그대로(m, y가 위). 물건 상자는 x·z가 0을 가운데로, y는 0(바닥)에서 높이까지.

```ts
type V3 = [number, number, number];
interface Mesh { pos: number[]; idx: number[] }            // 물건 좌표의 삼각형
interface Piece { role?: string; index: number;            // role이 없으면 명세에 없는 더한 것(이음대 등)
  color: string;                                           // '#rrggbb'
  mesh: Mesh; lo: V3; hi: V3; mover?: number }             // mover가 없으면 안 움직임
interface Mover { kind: 'turn' | 'slide' | 'spin'; axis: 'x' | 'y' | 'z';
  amount: number;                                          // 도 또는 m, spin은 0
  sign: 1 | -1;                                            // glTF 축에서 오른손 방향이 +
  pivot: V3;                                               // turn·spin이 도는 축이 지나는 점(경첩, 굴대)
  lo: V3; hi: V3; roles: string[] }                        // 처음 자리의 상자, 든 부품
interface Plan { name: string; lo: V3; hi: V3; pieces: Piece[]; movers: Mover[] }

layout(spec: Spec): Plan
glb(pieces: Piece[], origin?: V3): Uint8Array              // 고른 조각만 한 GLB로
```

## 정한 읽는 법

- `.with`는 부품 사이의 붙음이다. `A.with = B`이고 둘 중 하나에만 `move`가 있으면 어느 쪽이든 둘이 함께 움직인다(이어진 것도). 둘 다 `move`가 있으면 저마다 움직인다. 붙은 부품의 개수가 움직이는 덩어리 수의 배수면 고르게, 아니면 덩어리마다 하나는 있게 나눈다.
- 덩어리 수는 `count`, `together: true`면 1.
- 붙은 부품의 GLB는 움직이는 부품과 한 파일(`object_moving…` 하나)이다.
- 처음 자리의 `object.glb`가 크기·자리·개수·닿음을 모두 만족한다. 움직인 뒤의 자리는 재지 않지만, 안 움직이는 부품을 뚫고 지나가지 않는 방향과 경첩을 고른다.
- 조각이 서로 닿지 않으면 명세에 나오지 않은 색(읽히는 색 이름으로 견주어)의 이음대를 더한다. 이음대도 물건 상자 안에 있고, 움직이는 덩어리 안의 이음대는 그 덩어리에 넣는다.
- 같은 색 조각 둘이 꼭짓점을 나눠 갖지 않게 한다(개수가 줄어든다).
- 되는 명세를 틀렸다고 하지 않는다. 틀렸다는 것은 약속에 적힌 까닭뿐이다.

## 장면

- 안 움직이는 조각은 `object`(또는 `object_fixed`) 하나, 덩어리마다 `object_moving_N` 하나, 그리고 그림 없이 막기만 하는 `object_block`(물건 상자 전체, `solid`).
- 사람은 `ctrl … plane=xz`로 걸어 왼쪽에서 시작하고, 물건에 부딪힌 뒤 돌아서 오른쪽의 `goal`로 간다. 사람이 물건 앞에 오면 움직임이 시작되고, **가장 짧은 길로 가도 닿기 전에 움직임이 다 끝난다**(solve가 찾은 입력의 끝까지만 잰다).
- 움직임은 `rot`·`quat`·`pos`를 고정소수점 스크립트나 엔진 컴포넌트로. 경첩은 `parent`나 pos와 회전을 함께 쓴다. 엔진은 y가 아래이므로 GLB와 엔진 좌표의 뒤집힘(`web/mesh.ts`)을 확인하고, 처음에 다 모은 그림이 `object.glb`와 같은지 본다.

## 결과 (2026-12-22)

`npm ci --prefix tools/gltf-validator` 한 번, 그다음 `node scripts/check3d.ts --suite bench/compare3d/이름.json`. 항목 1~5를 `spec`과 `alt` 모두 맞아야 통과로 센다. 항목 6(세 OS 해시)은 재지 않았다.

| 묶음 | 지은 때 | 항목 1~5 | 이름만 바꿈 | 틀린 명세 거절 |
|---|---|---|---|---|
| `practice.json` | 약속과 함께(p1 5, p2 5) | 10/10 | 10/10 | 4/4 |
| `fresh.json` | 만드는 코드가 없을 때 | 24/24 | 24/24 | 10/10 |
| `fresh2.json` | 배치 뒤, 배치 코드를 읽기 전 | 30/30 | 30/30 | 12/12 |
| `fresh3.json` | 장면 뒤 | 20/20 | 20/20 | 10/10 |
| `fresh4.json` | 다 고친 뒤(첫 재기 그대로, 그 뒤 코드를 고치지 않음) | 8/8 | 8/8 | 4/4 |

`fresh4.json`의 틀린 명세 `zx1`은 처음에 만들 수 있는 명세를 틀렸다고 적은 것이어서(폭 0.6의 물건에 `long` 0.7은 높이 0.85로 들어간다) 명세를 0.9로 고쳤다. 두 번째 자 `scripts/make3d/judge.ts`도 앞의 네 묶음에서 같은 답을 냈다.
