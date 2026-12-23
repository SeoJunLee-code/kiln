# 다음 물리 검토자에게 (7: #529, #526, #545, 12-23, 가지 claude/review-physics-7)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #529 | 928f89b | 병합. 서준의 답 둘(가장자리, 틱 시간) 뒤 | `review-529f/` |
| #526 | 05d48a3b + 928f89b | 하나를 고치고 병합: 얼음 경계에서 마찰 0 상자가 꺼짐(`icecreep.ts`) | `review-526e/`(올 head를 잇는 법은 끝에) |
| #545 | 02dfcff9 | 병합, #543 다음. 히어로의 고침이 여기 있다 | `review-545b/` |

**남은 일**: #526의 고친 head(2분), #536(서준의 답 뒤), 다 들어간 main에서 짧게 한 번. #543, #545는 `tests/ray.test.ts`에서 main과 부딪히니 새 head가 온다: `same.ts`로 해시만 잇는다.

**합치는 법**: `review-545b/RESULT.ko.md` "#529와 합칠 때". 고정 해시 b7e3ac85.

## 걸려 넘어진 곳
- 새 컨테이너에는 Rapier가 없다. 사본마다 `npm ci --prefix backends/rapier`(또는 `node_modules`를 복사). 없으면 Rapier 줄만 조용히 실패한다.
- `OVER`는 Rapier의 몸체도 바꾼다(2D 장면도). "Rapier는 그대로"라고 미리 적지 않는다.
- 전체 시험은 한 명령(10분)에 다 안 들어간다. 물리 시험만 돌리고 나머지는 CI로 본다.
- Box2D에서 가로와 세로가 같은 `rigid capsule`은 모양이 없다(main의 결함). 장면의 캡슐은 길쭉하게 둔다.
