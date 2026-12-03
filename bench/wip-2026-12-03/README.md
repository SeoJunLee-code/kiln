# 2026-12-03에 멈춘 Fable 에이전트 셋의 작업 자료

Fable 사용 한도(12-07까지)로 멈춘 세 에이전트의 검사 스크립트와 결과다. 2026-12-03 사용자 지시로 경로가 정해진 파일은 이제 모두 Opus 몫이고, 이 일은 다음 Opus 세션이 이어받는다. sim과 solve의 코드 변경은 같은 날 PR #37 브랜치에 "진행 중" 커밋으로 올렸다(그 트리에서 `npm test`는 바이트 예산 둘만 실패, 해시 그대로). **render의 변경은 브랜치에 없고 `render/wip.patch`에만 있다**: 그 패치를 얹으면 `tests/browser.test.ts`의 둘이 실패한다("rotation changes what is drawn, in 2D and by WebGPU": orrery3d에서 회전이 그림을 바꾸지 않는다; "clip poses a model by the tick": clip 없이 모델이 쉬고 있다). 개체 상자 캐시가 회전·`clip` 자세가 바뀐 것을 놓치는 것으로 보인다(확인 안 함). `git apply bench/wip-2026-12-03/render/wip.patch`로 얹는다. **여기 값을 시험에 고정하면 이 폴더는 지운다(main에 병합하기 전에).** 스크립트는 `node FILE [ROOT]`로 돌고 ROOT 기본값은 `/home/user/kiln`이다.

## sim: `src/round.ts`, `src/sim.ts` (에이전트 보고 그대로, 다시 재지 않았다)

- **끝.** `src/sim.ts`의 TS2365(`shove`의 `pos`를 `Vals`로 읽는다). 돌린 이동체 대 다른 윤곽: `rot`으로 돌고 상대 윤곽과 같은 평면이면 자기 네 모서리로 공·다각형(홈 있는 것 포함)·`rot`으로 돈 solid를 만난다. 멈춘 x 전 → 후(정답): 공 3.9228 → 4.5787(4.5787), 쐐기 4.5858 → 5.2929, 돌린 solid 3.3787 → 3.7787, 밀린 돌린 상자 4.5858 → 5.2929, 공 위로 떨어짐 y 3.7929 → 3.8389. 시험에 고정할 값(고정소수점, `sim/turnedmeets.ts`): I x=300067, II 346875, III·IV 247639, VII 상자 346875·걷는 것 300534, VIII y=251589, XI y=753664. V(221424)와 VI(267304)는 그대로여야 한다. 무작위 2,000건(`sim/turnedfuzz.ts`): 멈춘 자리의 틈 최대 0.77 → 0.00003, 안으로 0.00001 넘게 들어간 것 없음. 다각형 이동체가 쐐기 끝을 지나가던 옛 버그도 고쳐졌다(y 17.0까지 가던 것이 11.5에서 멈춘다).
- **동작하지만 고칠 것: 빠른 회전 쓸기.** 한 틱의 회전이 먼 끝을 두께의 반보다 멀리 옮기면 그 회전을 최대 32조각으로 나눠 오래된 것부터 본다(`swept`, `posed`). 느린 회전은 비트까지 같다(고정 해시 9389a6f8 그대로). 막대가 퍽을 지나간 횟수(30, 60, −45도/틱): 4, 79, 60 → 0(`sim/fastspin.ts`; `rot` 1800은 (6.004, 4.040), 해시 77c2d3a7). 무작위 400건 띠별 4/9,754/19,497/1,028 → 2/4/5/0(`sim/spinmany.ts`). 비용(퍽 6 + 40도/틱 막대): `rot` 5.5 → 22.2µs/틱, `quat` 3.9 → 23.6µs/틱. **`quat` 막대의 틱당 할당이 약 870 → 4,500바이트로 늘었다**(`quatBox`, `pushed`; `node sim/spinalloc.ts ROOT quat`). `rot` 막대는 1,511 → 4바이트(옛 `OU.fill(0)`이 할당했다). 빌드 `round.js` 26,336 → 27,583바이트.
- **안 한 것.** `quat`으로 돌았거나 다른 축으로 돈 이동체 대 윤곽(원·각기둥에 대한 3D 스윕이 필요하다). 색인이 매 틱 모든 상자를 확인하는 것.
- `sim/corpus.ts`: 백엔드 없이 도는 examples·tests/fixtures·proof 장면을 900틱까지 50틱마다 해시한다(바뀐 것이 없는지 볼 때 두 트리를 비교).

## solve: `src/solve.ts` (보고 없이 멈췄다: 아래는 diff와 남은 결과 파일에서 읽은 것)

- `at`·`count` 줄도 답이 지키게 했다: 목표를 채운 런은 키를 놓고 마지막으로 읽는 틱까지 돌려 보고(놓아서 실패하면 쥔 채로도 본다), 이른 틱을 읽는 줄이 런을 끊었는데 답이 없으면 틱을 상태에 넣어 한 번 더 찾는다. 가파른 경사의 입구와 머리(`ends`). 스스로 이루어지는 목표(날아가는 볼트, 쓸려 들어가는 퍽)는 조종하는 것이 닿아야 할 목표가 열려 있는 동안 끌지 않는다(`ours`): `turnstile`이 20만 상태 실패 → 356상태 0.12초. `solvePick` 문서에 "버린 방식의 결과는 넘기지 말 것".
- 결과 파일: 예제 34개 모두 풀리고 `test` 통과, 합계 6.5초(`solve/sweep-final.txt`). 시험이 고정한 값은 그대로(`solve/pins-final.txt`).
- **안 한 것·확인 안 한 것.** 나중에 spawn되는 버튼(`solve/tap-late.*`는 재현 장면뿐). `tests/solveway.test.ts`의 alley todo가 이제 통과하는지. `solve/steep3d.kiln`은 경사 입구 재현 장면.

## render: `web/view3.ts`, `web/gpu.ts`, `web/mesh.ts`, `bench/draw3d.ts` (보고 없이 멈췄다)

- 개체 상자를 프레임마다 새로 만들지 않고 바뀐 숫자만 쓴다. 모든 것이 앞 프레임과 같으면 인스턴스 버퍼를 올리지 않는다(멈춘 프레임 올리는 양 0바이트, `render/p2-things-still.log`). `rot` 한 축의 회전은 쿼터니언이 아니라 각도로 섞는다(`ease`의 `turn`). `bench/draw3d.ts --step`: 프레임마다 한 틱 진행하고 반쯤 섞어 그린다.
- 마지막 검사 기록: `tests/frames.test.ts` 실패 0, `render/verify2.ts` 모두 ok(`render/v2-new.log`).
- **안 한 것·확인 안 한 것.** 위아래 스틱(`stick`의 y), 바이트 측정, `scripts/images.ts`, `bench/draw3d.ts` 전후 비교 표.
