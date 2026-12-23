# 물리 검토자 11 (12-23, 가지 claude/review-physics-11)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #564 | 8612b37 | 병합(CI 세 OS 통과) | `review-lifts2/RESULT.ko.md` |
| #565(#555의 손해 되돌리기) | cbd2dac | 하나를 고치고 병합(눌린 작은 물건이 타일 밑 0.15에 남음) | `review-losses/RESULT.ko.md` |
| #561 | 7443b908 | 병합(CI 세 OS 통과) | `review-mirror2/RESULT.ko.md` |

**남은 일**: #565의 새 head(고친 것 + #564·#561 위에 다시 지은 wasm: `pressed.ts`, `cross.ts --only 'mesh>tiles'`, `skin.ts`, `hops.ts`, `floor.ts` D, `sym.ts`), #498의 새 head(7a2bc1fb 뒤), 모두 들어간 main에서 짧게 한 번.

**이어져야 할 해시**(#564 8612b37, `same.ts --n 40` N · P · M): Box2D 29dcaea7 · e6dc588d · 8ba6915d, Box3D 6cf4c229 · bfe95dbc · c88f19fd. `floor.ts` T 677494eb · 18cf61aa. 나머지는 `REVIEWER-10.ko.md`.

#561 7443b908의 `same.ts --n 40`: Box2D c1e5e43a · 22140062 · b4a5ad96, Box3D 4af98633 · 5856bba2 · d270e27b. #565 cbd2dac(밑 #555)는 `review-losses/RESULT.ko.md`에.

**넘기는 때**: 문맥 374k(한도 340k). 도는 일 없음. 새 head가 오면 새 검토자가 이 글과 해당 `RESULT.ko.md`의 "다시 해 보기"만 읽고 시작한다.

**모두 들어간 main에서 볼 것**: `same.ts`(스레드 1·2·4, compat, 되감기), `floor.ts` D(타일이 껍질 메시로 바뀐 뒤 느린 몸의 쓸기가 삼각형에도 듣는지), `lip.ts` 0.01, `sym.ts --n 100`, `hops.ts`, `pressed.ts`, `gravity.ts`.

**배운 것**
- 새 자 넷: `review-lifts2/slip.ts`(승강기에 대해 거의 안 움직이는 짐), `review-losses/skin.ts`·`pressed.ts`·`cross.ts`(작은 몸, 눌림, 바닥의 이음). 만든 쪽의 자가 본 크기(0.2부터) 아래에서 결함이 나왔다.
- 일을 파일 하나에 한 줄씩 적고 `xargs -P4`로 돌린 뒤 두 판의 출력을 `diff`로 견주면 문맥이 적게 든다. 그래도 `cross.ts`와 `slip.ts`의 표를 통째로 읽은 것이 컸다: 씨앗을 합쳐 읽는다.
- `slip.ts`의 thru는 옆으로 떨어져 승강기 밑으로 흔들려 들어간 상자도 센다. 하나가 나오면 `--dump`로 그 판을 본다.
- 2D 경첩 사슬의 드문 튐(30 Hz, 약 1%)은 #564에도 있다. 이 PR들의 탓이 아니다.

**12-23 09:15 UTC**: 허브가 계획을 바꿨다. #564·#561·#565(·#498)를 물리 줄 10(`session_013tULnRyWgHMHFoxyvsoYq1`)이 한 나무로 합쳐 한 번에 넣는다. 다음 검토는 그 합친 head다. 고칠 것은 만든 이와 물리 줄 10 둘 다에게 보낸다. 볼 것은 위의 "모두 들어간 main에서 볼 것"에 `cross.ts --only 'mesh>tiles'`, `review-lifts2/turn.ts`, `sym.ts`의 튀는 타일과 틱(`time.ts`, `big.ts`, `lab/tile-mesh/pair.py`)을 더한 것.

**#565의 고친 head 81dbe2ea(12-23 09:18 UTC): 아직 아무도 검토하지 않았다.** cbd2dac의 "하나를 고치고 병합"은 이 head에 이어지지 않는다. 만든 쪽의 말(확인할 정보): `pressed.ts` 0 / 10,800, `cross.ts`의 모델·`solid`·타일 → 타일이 모두 0 / 0, 틱 p95 1.00 · 0.95, 전체 시험 실패 0. 고친 곳은 `box3d.patch`의 `mesh_contact.c`·`shape.h`와 `tiles.h`. main 위에 지었고 #564·#561 위는 아니다. 볼 것:
- 위의 두 자를 새 씨앗으로(`pressed.ts --seed 5`, `cross.ts --seed 4`), `skin.ts` S·L·M.
- **모서리끼리의 접촉을 미리 만들지 않게 바꾼 것**이 새 위험이다: 빠른 몸이 타일의 가장자리·구멍의 모서리를 때릴 때의 파고듦과 뚫음(`ccd` 있고 없이, 30·60·120 Hz), `edge.ts`, 한 칸 통로에 낌, 세로 지도(`plane=xy`). 이 바뀜이 타일에만 드는지, 모델 바닥(`rigid mesh`)에도 드는지 먼저 읽는다.
- 앞 head의 자 가운데 `hops.ts`, `joins.ts`, `creep.ts`, `plans.ts`, `mesh.ts`, 해시 넷(1·2·4스레드, compat).
