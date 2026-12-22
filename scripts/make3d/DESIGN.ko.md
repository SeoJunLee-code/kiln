# make3d: 나눈 틀

약속은 `bench/compare3d/CONTRACT.ko.md`가 정본이다. 이 글은 여러 세션이 따로 만들어 합치기 위한 모듈의 경계만 적는다. 이번 범위는 **안 움직이는 물건**이다.

    명세 JSON → spec.ts(읽기, 틀린 칸) → layout.ts(자리와 모양) → glb.ts(object.glb) → scene.ts(scene.kiln)
                                              ↑ 안 맞으면 다른 배치 ← measure.ts(약속대로 재기)

| 파일 | 하는 일 | 내보내는 것 |
|---|---|---|
| `scripts/make3d/spec.ts` | 명세 읽기와 틀린 칸 찾기. 다른 make3d 파일을 import하지 않는다 | `Spec`, `Part`, `Place`, `parseSpec(json: unknown): { spec?: Spec; errors: { field: string; why: string }[] }` |
| `scripts/make3d/measure.ts` | GLB의 삼각형만 읽어 약속대로 잰다. `layout.ts`·`glb.ts`를 import하지 않는다(만든 쪽의 생각을 물려받지 않으려고) | `wantOf(spec): Want[]`(형식은 practice.json의 `want`와 같다), `measure(glb: Uint8Array): Measured`, `judge(m: Measured, want: Want[]): { want: Want; ok: boolean; got: string }[]`, `gaps(m): number`(조각들이 다 이어지게 하는 가장 큰 틈 ÷ 가장 긴 변) |
| `scripts/make3d/layout.ts` | 명세에서 부품 하나하나의 상자와 모양을 정한다. 같은 명세와 같은 `attempt`면 같은 답 | `layout(spec, attempt = 0): Solid[]` |
| `scripts/make3d/glb.ts` | 닫힌 다면체들을 GLB로 쓴다 | `Solid`, `writeGlb(solids: Solid[]): Uint8Array` |
| `scripts/make3d/scene.ts` | 장면 글을 쓴다 | `sceneOf(size: [number, number, number], spec: Spec): string` |
| `scripts/make3d.ts` | 명령. 위를 잇고, 낸 것을 스스로 확인한다 | |
| `bench/compare3d/grade.ts` | 여섯 항목을 명세 묶음에 돌리는 연습 채점기 | |

```ts
export type Axis = 'x' | 'y' | 'z';
export interface Place { word: string; of?: string; along?: Axis; about?: Axis }
export interface Part { role: string; count: number; color: string; size?: Partial<Record<'width' | 'height' | 'depth' | 'thick' | 'long', number>>; place?: Place[]; move?: { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean }; with?: string }
export interface Spec { name: string; size: Partial<Record<'width' | 'height' | 'depth', number>>; parts: Part[] }
/** 한 조각. 부품 하나(count의 하나)는 Solid 하나. 명세에 없는 것(이음대)은 part가 없고 명세에 없는 색을 쓴다. */
export interface Solid { part?: number; color: string; positions: number[]; triangles: number[] }
```

## 정한 것

- 의존은 Node 24와 저장소에 커밋된 것뿐이다. 도는 동안 네트워크, `node_modules`, 바깥 프로그램을 쓰지 않는다. glTF-Validator는 연습 채점기만 쓴다(`npm ci --prefix tools/gltf-validator`).
- 약속의 여유(5% 등)는 **재는 쪽의 것**이다. 만드는 쪽은 여유 없이 맞는 자리를 노린다. 숫자는 명세의 값 그대로다.
- 물건 이름과 부품 이름으로 갈라지지 않는다. 모양은 칸(개수, 크기, 자리 낱말)으로만 고른다.
- 맞는 명세를 틀렸다고 하는 것이 가장 나쁘다. 확실히 불가능한 것만 `E`로 말한다.
- 종료 코드: 0 만들었고 스스로 확인한 것이 다 맞음 / 1 틀린 명세(`E 칸 까닭`, 아무것도 안 씀) / 2 만들었지만 확인에서 안 맞은 것이 있음(무엇이 안 맞는지 적음, 파일은 남김) / 3 아직 못 하는 명세(움직이는 물건).
- 어느 OS에서나 같은 바이트가 나오게 한다: `Math.sin`·`cos` 결과는 정해진 자리에서 반올림하고, 시각·난수·순회 순서에 기대지 않는다.
