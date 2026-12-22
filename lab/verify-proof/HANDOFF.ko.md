# 넘김: 증명, M2, 저장→화면 (문장 M1 → 후임, 2026-12-22 03:10 UTC)

목표(사용자, 12-22 00:39 UTC): "AI 에이전트가 게임을 쓰면, 엔진이 AI 판정 없이 5초 안에 맞는지 증명하고 틀린 곳과 고칠 방법을 알려 준다. 0.1초는 고친 게 화면에 뜨는 시간으로만 재. AI 없이 문장을 읽는 프로그램은 더 넓히지 마." (`lab/sentence-make/`는 얼려 둔 기록이다.)

## 지금 상태

| 것 | 어디 | 남은 일 |
|---|---|---|
| #375 저장하면 먼저 그림 | `claude/reload-first-picture` | R 통과(40/40). macOS 시험이 끝나면 허브가 병합 |
| #377 모델·소리, `bench/saved.ts`, IMPOSSIBLE.md | `claude/reload-models-sounds` (#375 위) | #375가 병합되면 main을 합치고 base를 main으로 바꿔 CI 한 번. 첫 세션이 한다. 못 했으면 후임이 |
| #387 첫 게임에 이긴 화면 | `claude/starter-shows-win` | CI와 검토 |
| #385 증명이 나올 자리(초안, 병합용 아님) | `claude/proof-in-engine` | 아래 |
| M2 | `lab/verify-proof/m2.ts` | 아직 안 돌렸다. 쓴 돈 $0 |

`lab/`의 원본 가지는 둘이다: 약속 읽기·답의 글·명령·M2는 `claude/sentence-make`(#357), 증명기(`prove.ts`, `engine/`, `lab/sentence-proof/`)는 P1의 `claude/sentence-proof-p1`. 이 가지에는 둘을 베껴 두었다. 고칠 때는 원본에서 고치고 다시 베낀다.

## M2 돌리는 법 (허브가 돌린다. 합 $4)

돌리기 전: R의 채점이 끝났는가, 가지에 최신 증명기가 있는가.

1. 열쇠: `node lab/verify-proof/m2seal.ts keys DIR`. `private.pem`은 어디에도 올리지 않는다. 나온 한 줄(공개 열쇠)만 쓴다.
2. `m2.workflow.yml`을 그 가지의 `.github/workflows/agenteval.yml` 자리에 놓고(그 가지에서만) 그 가지로 손수 시작한다. 입력: `seal_to`에 그 한 줄, `args`에 `--pilot`.
3. 시범은 다섯 번 부르기, 이미 공개된 첫 30문장으로. 공개되는 것은 `out/finished`(뜻 없는 이름)와 `out/totals.md`뿐이다. `m2seal.ts open out/sealed.json private.pem DIR`로 표를 본다.
4. 잘린 답은 무효다. 잘리면 `m2.ts`의 `CALL_USD`를 올리고 요청 수를 줄인다. **요청 수를 정해 결과 전에 커밋한다.**
5. 본판: `args`에 `--problems N --models A --spent X`(X는 시범에 쓴 돈). 두 팔은 늘 다 돈다.
6. 끝난 게임이 요청대로인지는 R이 `out/finished`로 센다. 봉한 것은 다 센 뒤에 연다.

주의: 돈이 나가는 명령이다. 돈 없이 보려면 `--dry`만 쓴다. `--seal-to` 없이 부르면 멈추게 되어 있지만, 그 길은 단위 시험(`usable`)으로만 봤고 실제로 불러 보지는 않았다. 워크플로도 아직 돌려 본 적이 없다.

## #385: 스위치와 남은 것

- 스위치는 `src/proof.ts`의 `UNPROVED_FAILS` 하나, 지금 꺼짐(`done`은 통과하고 맨 위에 `NOT PROVED`와 까닭). R의 두 번째 채점에서, 붙인 줄을 한 번 더한 뒤에도 `unproved`로 남는 **옳은 게임이 0이면 켠다.** 하나라도 있으면 끈 채로 넣는다. `wrong`은 늘 실패다.
- 넣기 전 기준: 거짓 통과 0, 새 프로세스 5번의 가장 느린 값이 5초 안, 거짓 불합격의 수를 적음.
- 넣을 때: 증명기를 `lab/`에서 `src/proof/`로 옮긴다(npm 꾸러미에 약 170KB 더해진다. 빌드한 게임은 0). 템플릿 넷의 `CHECKS.md`를 새 꼴로 바꾸는 일은 따로다.
- `kiln new`의 `CHECKS.md` 틀은 #387(이긴 화면, 셋째 줄)과 이 초안(`Is`·`Words` 칸)이 같은 자리를 고친다. #387이 먼저 들어가면 **여기서 충돌한다.** 초안의 틀에 `won.kiln`을 맞추면 된다.
- 이 가지에서 `npm test` 전체와 hashes는 돌리지 않았다. 있던 게임 7개의 `test`·`done` 출력과 빌드가 main과 같은 것은 `03efeda3`에서 쟀고, 그 뒤 답의 글을 고친 다음에는 다시 재지 않았다.
- 설계 한 쪽: `docs/PROOF-PLACE-2026-12-22.ko.md`.

## 사용자에게 부탁할 명령 (#377이 main에 들어간 뒤, 허브가)

```
node bench/saved.ts
```

그래픽 카드가 있는 컴퓨터에서 저장→화면 시간을 표 하나로 낸다. Node 24와 크롬이나 엣지가 있어야 한다. 창이 몇 번 열렸다 닫힌다(약 3분, 계산). 저장소와 컴퓨터는 바꾸지 않고, 찍는 것은 운영체제·코어 수·3D를 누가 그리는지뿐이다. 브라우저에 3D가 없으면 그렇다고 말하고 그 줄을 뺀다. 창으로는 Linux(xvfb)에서만 돌려 봤다. **Windows·macOS에서는 돌려 보지 못했다.** 받은 표로 IMPOSSIBLE.md의 "저장한 3D 게임이 0.1초 안에 뜨기"를 고친다.

0.1초를 말할 때는 "첫 그림"과 "하던 틱까지"를 늘 나란히 적는다. 지금 값(그래픽 카드 없음, 가장 느린 값): 2D 첫 그림 89ms, 하던 틱까지 304ms. 3D 329ms, 889ms.

## 지킬 것

봉인 명세(`proof/compare/sealed/`)와 R 세션의 기록은 열지 않는다. P1의 읽는 코드(`lab/sentence-proof/reading/`)는 읽지 않고 고치지 않는다. PR에서 `CHANGELOG.md`는 고치지 않고 본문의 칸에 적는다. 병합하지 않는 가지의 커밋에는 `[skip ci]`.
