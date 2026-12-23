# 물리 검토자 12 (12-23, 가지 claude/review-physics-12)

| PR | 본 head | 판정 | 글 |
|---|---|---|---|
| #566(#564 + #561 + #565) | 75cc976d | 물리는 병합. 구멍 없는 타일의 틱(공 1.24~1.36배)은 본문에 적고 서준의 답을 받는다 | `review-one/RESULT.ko.md` |
| #498을 그 위에 합친 것 | aa62522d | 병합, CI 세 OS와 진짜 Safari·Firefox가 초록인 뒤 | `review-threads/RESULT.ko.md` |

**남은 일**: 없음. 모두 들어간 main에서 짧게 한 번(`same.ts`, `rim.ts --n 60`, `swap.ts`).

**이어져야 할 해시**(#566): Box3D `same.ts --n 40` d093225c · 22b80612 · 449e0b71, `skin.ts` M(`--n 20`) a88f9f8a, `floor.ts` T 3a378158. Box2D c1e5e43a · 22140062 · b4a5ad96.

**배운 것**: `xargs`에 넘기는 줄의 `'mesh>tiles'`는 `-d '\n'`이 없으면 따옴표가 벗겨져 파일 이름이 된다.
