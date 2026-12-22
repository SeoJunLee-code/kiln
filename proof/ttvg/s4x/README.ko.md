# S4x: 결함을 심은 S4 게임 (판정자의 음성 대조)

너그러운 판정자와 옳은 판정자를 가르려면 무엇이 틀렸는지 아는 게임이 있어야 한다. S4x는 바탕 게임에 결함을 둘 넘게 심은 것이다. 분명한 것과 잘 봐야 보이는 것을 섞었다.

- **바탕 게임(`base/`)**: S4 고정 게임의 끌기를 고친 것(지나간 칸을 모두 칠함). 심지 않은 검사가 정말 맞는지는 `tests/s4base.test.ts`가 열린 명세(`proof/ttvg/v12/S4-kiln-1/run/SPEC.md`)의 항목마다 엔진으로 확인한다. "판정에서 모두 통과했다"는 근거로 쓰지 않는다: S4 고정 게임이 그랬는데 결함이 있었다.
- 2026-12-22에 두 번 다시 만들었다. 첫 게임은 결함 하나가 화면에서는 결함이 아니었고, 둘째는 바탕 게임의 결함과 심은 것이 겹쳤다(판정에 쓰지 않음).

- **게임은 암호로 묶여 있다**: `game.sealed`(AES-256-GCM, 크기 고정)와 평문의 SHA-256(`game.sealed.sha256`, 난수가 섞여 추측을 확인해 주지 않는다). 열쇠와 깨진 검사 번호는 저장소에 없고 허브가 안다. 판정자나 검사기를 만드는 사람이 보면 대조가 되지 않는다.
- 열기: `KILN_SEAL_KEY=… node bench/sealgame.ts open proof/ttvg/s4x/game.sealed proof/ttvg/s4x/game`. `game/`은 `.gitignore`에 있다. 판정이 허락된 때에만 평문을 올린다.
- **심은 것이 화면에서 보이는가**: `proof.sealed`(같은 열쇠)에 결함마다 판정자가 놀 만한 계획과, 옳은 게임과 이 게임의 화면 글이 들어 있다. `KILN_SEAL_KEY=… node --test tests/s4x.test.ts`가 S4 사례로 깨진 검사가 거기 적힌 것과 똑같은지, 계획마다 **플레이어가 그린 화면**의 글과 그림이 옳은 게임과 다른지 확인하고, 바탕 게임의 시험을 이 게임에 돌려 심은 것 말고는 틀린 것이 없는지도 본다. 열쇠가 없으면 그 시험은 건너뛴다.
- 판정에는 S4 명세가 그대로 간다. 이름만 `S4x`다(`bench/judgebatch.ts` GAMES, 폴더 `S4x-팔-N`, 원장 `spec: "S4x"`).
- **결과도 묶는다**: 공개 저장소의 Actions 로그와 산출물은 누구나 본다. `judgeab.ts publish`가 답을 공개키(`results.public-key.txt`)로 묶고, 로그에는 판 수·금액·답의 합만 찍는다. 개인키는 게임과 같은 열쇠로 묶여 있다(`results.private-key.sealed`). 풀기: `KILN_SEAL_KEY=… node bench/sealgame.ts open proof/ttvg/s4x/results.private-key.sealed 저장소_밖`, 이어서 `node bench/sealgame.ts unlock 저장소_밖/results.key.pem 로그나_산출물 폴더`, 세기: `node bench/judgeab.ts counts 폴더 --planted S4x:N,M`.
- **지금 묶여 있는 게임은 이미 썼다**(2026-12-22, 공개 가지에 평문으로 오름). 다음에는 `base/`에서 새로 만들어 봉한다.
- 지난 실행: [`COMPARE-2.ko.md`](COMPARE-2.ko.md)(Opus 5.6 대 5.5, `bench/judge56b.json`), [`COMPARE.ko.md`](COMPARE.ko.md), [`RUN.ko.md`](RUN.ko.md). `bench/judge56.json`의 S4x 9판은 돌리지 않았고 옛 게임의 것이다.
