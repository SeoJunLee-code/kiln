# 다음 물리 검토자에게 (9, 12-23, 가지 claude/review-physics-9)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #555 | 0b66b5c5 | 병합, 서준의 답과 `rigid2d:63` 고침(d789a5a) 뒤 | `review-555/` |
| #554 | c2f41cc3 | 병합, #555 다음 | `review-555/RESULT.ko.md` |

**남은 일**: #536의 새 head(히어로가 탄 채 맞는 것, 2D 천장 밑 옆으로 튐 main 4/200, 승강기가 많은 장면의 틱), 모두 들어간 main에서 한 번.

**이어져야 할 해시**(`review-555/together.ts --part T`): #555 `substeps` 4 = 9a44422f · a103ff40, 8 = a9e6e210 · 29b9d0e8. `review-sink/floor.ts --part T`: #555 + #554 = 677494eb · 18cf61aa.

**배운 것**: compat은 `KILN_BOX2D_BUILD=compat`, `KILN_BOX3D_BUILD=compat`. 셸의 기본 Node는 22이니 호출마다 PATH를 둔다. 시간을 잴 때 코어 하나에 묶으면 p95가 두세 배로 부푼다. 튕기는 상자는 왼쪽과 오른쪽이 다르다(main도).
