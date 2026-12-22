# 재는 도구가 붙는 자리 (검토자 → 만드는 쪽)

둘째 판(2026-12-22): 목표가 바뀌어 문장 창의 자리(`data-sentence` 등)는 없앴다.

**창** (`shown.ts`): 표시를 달 필요가 없다. 게임 파일 하나를 받아 켜지고 주소를 표준 출력에 찍으면 된다(지금의 `kiln play FILE --port PORT`가 그렇다). 도구가 파일을 고쳐 화면에 없던 색을 넣고, 그 색이 처음 그려진 프레임까지 잰다. `window.kiln.world.tick`이 있으면 하던 자리에서 이어졌는지도 적는다.

**답** (`answer.ts`): 켜진 MCP 서버의 `kiln` 도구를 한 번 부른다. 기본은 `{"cmd":"test","file":"GAME"}`이고 다르면 `--call`로 준다. 읽는 줄은 `lab/verify-proof/PROMISE.ko.md` 3절 그대로다:

```
check N shown|FAIL|loose …
  where  FILE:LINE …            여럿이면 줄마다 하나
  saw    …
  replay …
  fix    FILE:LINE 'A' -> 'B' …
rule nobody promises …
words nobody took …
ok | fail                       맨 끝 줄
```

`where`와 `fix`의 파일 이름은 게임 폴더에서부터의 경로여야 한다. 끝줄이 `ok`나 `fail`로 시작하지 않으면 답 없음으로 센다.
