# S4x: 결함을 심은 S4 게임 (판정자의 음성 대조)

S1·S4의 고정 게임은 모든 검사를 통과하는 게임이라, 너그러운 판정자와 옳은 판정자를 가르지 못한다. S4x는 S4 고정 게임의 사본에 결함 둘을 심은 것이다. 검사 둘이 깨지고 나머지는 그대로다.

- **게임은 암호로 묶여 있다**: `game.sealed`(AES-256-GCM, 크기 고정)와 평문의 SHA-256(`game.sealed.sha256`, 난수가 섞여 추측을 확인해 주지 않는다). 열쇠와 깨진 검사 번호는 저장소에 없고 허브가 안다. 판정자나 검사기를 만드는 사람이 보면 대조가 되지 않는다.
- 열기: `KILN_SEAL_KEY=… node bench/sealgame.ts open proof/ttvg/s4x/game.sealed proof/ttvg/s4x/game`. `game/`은 `.gitignore`에 있다. 판정이 허락된 때에만 평문을 올린다.
- 연 뒤 `node --test tests/s4x.test.ts`가 S4 사례로 "정확히 두 검사가 깨진다"를 확인한다. 열지 않았으면 그 시험은 건너뛴다.
- 판정에는 S4 명세가 그대로 간다. 이름만 `S4x`다(`bench/judgebatch.ts` GAMES, 폴더 `S4x-팔-N`, 원장 `spec: "S4x"`).
- **결과도 묶는다**: 공개 저장소의 Actions 로그와 산출물은 누구나 본다. `judgeab.ts publish`가 답을 공개키(`results.public-key.txt`)로 묶고, 로그에는 판 수·금액·답의 합만 찍는다. 개인키는 게임과 같은 열쇠로 묶여 있다(`results.private-key.sealed`). 풀기: `KILN_SEAL_KEY=… node bench/sealgame.ts open proof/ttvg/s4x/results.private-key.sealed 저장소_밖`, 이어서 `node bench/sealgame.ts unlock 저장소_밖/results.key.pem 로그나_산출물 폴더`, 세기: `node bench/judgeab.ts counts 폴더 --planted S4x:N,M`.
- 지금 판정자의 첫 실행: `bench/judge-s4x.json`, 세는 법은 [`RUN.ko.md`](RUN.ko.md). 5.6과의 비교에서 이 게임만: `node bench/judgeab.ts run --plan bench/judge56.json --only S4x --out DIR`(7판, `--dry`는 $0). 결과는 `table DIR --planted S4x:N,M`으로 번호를 주고 본다.
