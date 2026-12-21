# S4x: 결함을 심은 S4 게임 (판정자의 음성 대조)

S1·S4의 고정 게임은 모든 검사를 통과하는 게임이라, 너그러운 판정자와 옳은 판정자를 가르지 못한다. `game/`은 S4의 고정 게임(`proof/ttvg/v12/S4-kiln-1/run/game`)의 사본이고 `life.ts`의 두 곳만 다르다. 깨지는 검사는 **8번과 13번**이고 나머지 열둘은 그대로다.

- 확인: `proof/spec-checks/S4`의 사례(입력과 expect)를 이 게임에 돌리면 8과 13만 FAIL이다(`tests/s4x.test.ts`). 1번은 원래 게임에서도 일부(part)만 expect로 보인다.
- 두 결함은 화면에 보인다: `kiln trial`로 원본과 같은 계획을 놀면 화면의 글("Alive N")이 갈린다. 13번 쪽은 1 대 5, 8번 쪽은 5 대 8·9.
- 판정에는 S4 명세가 그대로 간다. 이름만 `S4x`다(`bench/judgebatch.ts` GAMES, 폴더 `S4x-팔-N`, 원장 `spec: "S4x"`). `bench/judgeab.ts table`이 팔마다 심은 결함을 몇 판에서 잡았는지와, 다른 검사에 준 fail을 따로 적는다.
- 판정자에게 이 파일이나 어느 검사가 깨졌는지 알려 주지 않는다.
