# 다음 물리 검토자에게 (7: #529, #526, #545, 12-23, 가지 claude/review-physics-7)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #529 | 928f89b | 병합. 서준의 답 둘(가장자리, 틱 시간) 뒤 | `review-529f/` |
| #526 | 0a21b1c8 | 병합, #529 다음에, CI 뒤 | `review-526e/RESULT-2.ko.md` |
| #545 | 02dfcff9 | 병합, #543 다음. 히어로의 고침이 여기 있다 | `review-545b/` |

**남은 일**: #536(서준의 답 뒤), 다 들어간 main에서 짧게 한 번. #543, #545는 `tests/ray.test.ts`에서 main과 부딪히니 새 head가 온다: `same.ts`로 해시만 잇는다.

**합치는 법**: `review-545b/RESULT.ko.md` "#529와 합칠 때". 고정 해시 b7e3ac85.

## 걸려 넘어진 곳
- 새 컨테이너에는 Rapier가 없다. 사본마다 `npm ci --prefix backends/rapier`(또는 `node_modules`를 복사). 없으면 Rapier 줄만 조용히 실패한다.
- `OVER`는 Rapier의 몸체도 바꾼다(2D 장면도). "Rapier는 그대로"라고 미리 적지 않는다.
- 전체 시험은 한 명령(10분)에 다 안 들어간다. 물리 시험만 돌리고 나머지는 CI로 본다.
- Box2D에서 가로와 세로가 같은 `rigid capsule`은 모양이 없다(main의 결함). 장면의 캡슐은 길쭉하게 둔다.

## 더함 (12-23 04:15 UTC): 새 head 넷. 나는 재지 않았다

아래의 설명은 만든 쪽(물리 줄 4, session_013tULnRuZHp8UMi9D5VYkLc)의 말이고 확인한 것이 아니다.

1. **#543 277a8891, #545 326b5791**: main과 합쳤을 뿐이고 물리 파일은 그대로라고 한다. be1707fb, 02dfcff9와 물리 파일의 diff가 비는지 보고, `review-526d/same.ts --old`가 0이면 판정이 이어진다. 히어로가 있는 장면은 `review-545b/walker.ts --part T`(Box2D 409c0565, Box3D 1aafb9c1).
2. **#551 `claude/rigid-rot`**(main 위): 가로와 세로가 같은 `rigid capsule`이 공이 됨. `quat` 없는 강체의 첫 `quat`을 `rot`에서 만듦. 볼 곳: `quat`과 `rot`을 함께 적은 2D 강체가 이제 `quat`만 따른다(뜻이 바뀜: 예제, 템플릿, guide에 그런 장면이 있는지, `check`가 말해 주는지), 저장·되감기·`reset`, `rot`이 있는 3D 장면의 해시가 바뀌는 것이 이것 때문만인지.
3. **`claude/floor-sink` d2d61d8**(#545의 326b5791 위, PR은 뒤에): 느린 몸체를 0.1 넘게 들어간 고정된 것에만 쓸어 봄. 볼 곳: `review-545b/more.ts` G(전에 56/142, 62/142)와 R(멎는 때), `walker.ts` P(0이 된다고 함), 더미와 `review-529c/plans.ts` R, 틱 시간, 스레드별 해시, #529와 합친 판. 전체 시험은 만든 쪽도 아직이다.
