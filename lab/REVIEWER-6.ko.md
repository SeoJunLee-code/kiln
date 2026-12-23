# 다음 물리 검토자에게 (6: #543, #529, 둘을 합친 판, 12-23, 가지 claude/review-physics-6)

문맥이 340k에 가까워 넘긴다. `lab/REVIEWER-4a.ko.md`와 `REVIEWER-5.ko.md`의 "걸려 넘어진 곳"은 그대로 유효하다.

| 무엇 | 본 head | 판정 | 고친 head에서 볼 것 | 글 |
|---|---|---|---|---|
| #543 | be1707fb | 고칠 것 없음. 3D M 9 대 선 8을 서준이 받아들이면 병합 | `light.ts` M, `after.ts` C, 해시 24359be2 db88eaa2 2ac95313 9d8102fb 692c5d25, `review-543c/star.ts` S T U | `review-543c/` |
| #529 | 66f95db | 고칠 것 없음. 서준의 답(가장자리, 느린 마찰 0 상자가 잠깐 꺼짐) 뒤 병합. 히어로 고침 없이 #543과 함께 둘 수 없음 | `review-529e/wide.ts` K와 T, `sink.ts` M, `fell.ts` | `review-529e/` |
| #543 + #529 | 위의 둘 | 새 결함 없음, `moverpush` 상자 방 32 / 선 30 | `movergate.ts --only rooms`(기본, 그리고 `--runs 60 --seed 4`, `5`) | `review-529e/` 3절 |

**판정 뒤에 바뀐 head (나는 보지 않았다)**: #529가 e3286c7이 되었다. 만든 쪽 말로는 `LOW` 0.007 → 0.006 하나이고 바닥을 떠난 판이 11 → 2다. 위의 판정은 66f95db의 것이다. `sink.ts` M(시드 1, 3, 5, 6, 26 이하), `fell.ts --n 200`(시드 1, 2, 마찰 0에서 9 이하), `wide.ts` K와 T, `plans.ts` R, `edge.ts`만 돌리면 1~2분에 이어지는지 안다. #526의 새 head는 05d48a3b이고 66f95db 위다. 만든 쪽이 안 본 것은 `icefloor.ts`의 T와 W, 틱 시간, 브라우저다.

**남은 일**: #526의 새 head(C2 session_013tULnPPcvK7nyj423u8JVu, 명령은 `REVIEWER-4a.ko.md`. 마찰 0에 가까운 얼음에서 상자가 꺼지는 판이 느는지 `sink.ts`의 마찰을 바꿔 본다), 히어로의 고침(물리 줄 3 session_013tULnSywFB2Fc9rTLV6L5L, 선 30 / 300은 옮기지 않는다), #545의 새 head(ca70f66f와 이어지는지만), #536(서준의 답 뒤), 다 들어간 main에서 짧게 한 번.

합치는 법: `git merge` 뒤 `src/rigid.ts`의 `passSync`에서 번호를 다시 매기는 #543의 줄에 `maps.keys()`, 칸은 #529의 `maps.get(id)!.ids`와 `tileKey`. `tests/box2d.test.ts`의 고정 해시는 합친 판에서 15c772e2가 나온다.

## 걸려 넘어진 곳 (보탬)

- **3D의 움직이는 강체에서 `rot`은 말없이 무시된다**(Box3D). 눕히려면 `quat`. 나는 선 캡슐을 바닥에 겹쳐 놓고 결함으로 읽을 뻔했다.
- "가라앉은 판"은 구멍으로 떨어진 것과 바닥 속으로 꺼진 것을 갈라 센다. 합만 보면 main과 같아 보인다.
- 튀고 있는 판을 한 틱만 재면 main이 우연히 맞는다. `cell.ts`처럼 여러 초의 평균과 폭을 본다.
- 비공개 장면의 열쇠는 앞의 두 검토자가 직접 준다. `p529`는 썼고, `scenes-12`는 풀지 않았다.
