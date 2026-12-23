# 다음 물리 검토자에게 (5: #543, 모두 합친 판, #545, 12-23 01:40 UTC, 가지 claude/review-physics-5)

`lab/REVIEWER.ko.md`의 "하는 법"과 3b, 3c, 4b의 "걸려 넘어진 곳"은 그대로 유효하다. 물리 줄의 작업자는 session_013tULnStTbfXC7Ngj5Kgrcv(허브 말).

| 무엇 | 본 head | 판정 | 고친 head에서 볼 것 | 글 |
|---|---|---|---|---|
| #543 | be1707fb(덧붙임) | 고침은 풀림, Box3D M이 선을 1 넘어 서준의 답 | 이 head로 합친 판, 비공개 장면. 또 바뀌면: `review-543b/after.ts --part C --n 600` Box2D 14, Box3D 94 이하. `light.ts` P, M(Box3D M은 틀린 판 8 이하), L(씨앗 2, 3), `ring`, `springs` D. `layers` F(24359be2, db88eaa2)와 `springs` G(2ac95313, 9d8102fb)는 같아야 한다 | `review-543b/` |
| 합친 판 | 위 + #520 #529 #526 | 새 결함 없음, 시험 하나가 선에 걸림 | `movergate.ts --only rooms`(허브: 선은 안 옮기고 원인을 고친다). `together.ts` 전부 | `review-together/` |
| #545 | ca70f66f | 병합, #543의 고침 뒤에 | `review-545/sub.ts` S, R, O | `review-545/` |

- 남은 일: #543의 고친 head, #529의 3D 시간(C3), 히어로가 상자에 묻히는 원인의 고침, #536(서준의 답), 다 들어간 main에서 한 번 더.
- 합치는 법은 `review-together/RESULT.ko.md` 2절. 합친 판은 버릴 사본이었고 올리지 않았다.
- 비공개 장면의 열쇠는 앞의 두 검토자가 직접 준다. `flat.ts`(`joint/`, `break/`)와 `joints.ts`의 씨앗 `r5a`는 썼다.

## 걸려 넘어진 곳 (보탬)

- 문턱을 앞 검토자의 장면에 맞춰 고른 고침은 못 본 값으로 다시 잰다. #543의 1.5라디안이 그랬다.
- 60판에서 본 "인형 9 → 20"은 200판에서 사라졌다. 작은 차이는 씨앗을 늘린 뒤에 말한다.
- 모델은 읽는 길(`readShape`)에서 y가 뒤집힌다. `MODELS`에 바로 넣는 것과 다르다.
- 저마다의 CI가 통과해도 합치면 떨어지는 시험이 있다. 합친 판에서 전체 시험을 꼭 돌린다(네 줄로 15분 안).
