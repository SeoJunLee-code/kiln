# 증명이 나올 자리 (설계와 초안, 2026-12-22, 병합용 아님)

묻는 것: 에이전트가 새 명령을 외우지 않고 "약속대로인가"의 답을 받으려면 어디에 나와야 하나.

**답: 새 명령을 만들지 않는다. `test DIR`과 `done`에 나온다.** 켜는 것은 `CHECKS.md`의 표에 `Is`·`Words` 칸이 있는 것 하나다. 초안은 `src/proof.ts`하나와 `src/commands.ts`의 몇 군데이고, 증명기는 아직 `lab/`에서 읽는다.

## 1. 자리

| 에이전트가 하는 일 | 지금 | 더해지는 것 |
|---|---|---|
| `kiln new` | `CHECKS.md` 틀 | 같은 파일에 `> request:`와 `Is`·`Words` 칸 |
| `test DIR` | 어느 `expect`가 FAIL인지 | **FAIL일 때만** 그 줄을 정하는 곳(`where`)과 해 본 고침(`fix`). 다 지켜지면 한 줄 |
| `done` | 넘기 전의 문 | 마지막 항목 `proof`. 다른 항목이 모두 통과했을 때만 돌린다. `wrong`이면 `fail done`, `unproved`면 6절의 스위치대로 |
| MCP `kiln` 도구 | `cmd=test`, `cmd=done` | 같은 글. 도구도 인자도 늘지 않는다 |

왜 이렇게 나누나: `test`는 고칠 때마다 부르므로 느려지면 안 된다. 틀렸을 때의 답(`where`·`fix`)은 사본을 거르지 않아 짧고, 약속이 느슨한지는 넘기기 전에 한 번이면 된다. `kiln prove`(화면 판정)는 그대로 두고 이름을 다투지 않는다.

## 2. 답의 모양, 지금과 나란히

작은 게임에서 시간을 2초에서 1초로 망가뜨린 것(`tests/proofplace.test.ts`의 게임, 실제 출력에서 줄임).

```
지금의 test DIR                                      더해지는 줄
check 3 FAIL a.slow.input:2 -- none -> at two        check 3 WRONG -- none -> at two seconds it is over
  seconds it is over                                   where   a.kiln:14  timer 1 lose load:over.kiln
fail scenes=3 cases=1 passed=2 failed=2                saw     lose at 60, load at 60
                                                       fix     a.kiln:14  timer 1 ...  ->  timer 2 ...
                                                               (played: with this every check holds; the cause may be elsewhere)
```

`done`은 `ok   proof: right: ...`, `FAIL proof: wrong: ...`, 또는 6절의 둘 가운데 하나다. 40줄을 넘으면 남은 줄 수를 적는다.

## 3. 5초를 넘길 때

못 돌린 사본의 수를 말하고 `unproved`다. 더 줄 수 있게 `done --budget 30`(이미 있는 인자)을 쓴다. 기본은 5초다. P1이 잰 가장 느린 게임은 S4 4.9초라 여유가 거의 없다. **느린 기계에서는 넘칠 것이다.** 사용자의 기계에서 재기 전에는 기본값을 정하지 않는다.

## 4. 이미 있는 게임

`Is`·`Words`가 없는 `CHECKS.md`나 `CHECKS.md`가 없는 게임은 **한 글자도 달라지지 않는다** [잼: 템플릿 4개와 S1·S2·S4에서 `test`·`done`의 출력과 종료 코드가 main과 같음]. 새 꼴을 권하는 말도 하지 않는다.

## 5. 드는 것 [잼]

| | main | 초안 | |
|---|---:|---:|---|
| `AGENTS.md`(`kiln new`) | 3,765자 | 3,854자 | 늘 읽음 |
| `CHECKS.md` 틀 | 357자 | 553자 | 늘 읽음 |
| `guide` | 6,748자 | 6,748자 | 그대로 |
| `guide checks` | 1,997자 | 2,643자 | 부를 때만 |
| 빌드한 게임 | | | 7개 모두 바이트까지 같음 |
| npm 꾸러미 | | +약 170KB | 소스 그대로 더할 때. 줄이지 않았다 |

늘 읽는 글이 285자 늘어난다. 한 토큰을 4자로 치면 약 70토큰이다 [계산].

## 6. 정한 것 (허브 20, 2026-12-22)

1. **`done`이 `unproved`에서 실패하나: 숫자로 정한다.** 첫 채점에서 옳은 게임 12개 가운데 10개가 `unproved`였으므로 지금 켜면 옳은 게임을 막는다. 두 번째 채점에서, 붙인 줄을 한 번 더한 뒤에도 `unproved`로 남는 옳은 게임이 0이면 실패로 한다. 하나라도 있으면 `done`은 통과하고 맨 위에 `NOT PROVED, and done passes all the same`과 까닭을 적는다. 두 모양이 다 초안에 있고 스위치는 `src/proof.ts`의 `UNPROVED_FAILS` 하나다(지금 꺼짐). `wrong`은 처음부터 실패다.
2. **첫 약속은 `apply`나 `check`가 `CHECKS.md`를 처음 볼 때 적는다.** `~/.kiln/promises`에 적고 `guide checks`가 그렇게 말한다. `kiln new`의 틀은 아무도 말한 약속이 아니라서 세지 않는다. 게임보다 먼저 적었는지는 답에 사실로만 나오고, 판정을 바꾸지 않는다.
3. **`kiln new`의 첫 게임에 이긴 화면을 넣는다.** 지금은 이겨도 화면에 아무것도 안 나온다. 템플릿 넷도 같은 눈으로 보고 따로 작은 PR로 고친다.

**고칠 쪽**: 끝말은 게임을 고칠 일인지 약속을 고칠 일인지를 나눠 말한다. 이겨도 화면에 아무것도 안 나오면 `mend the game: ...`와 할 일이 나오고 "CHECKS.md는 고치지 마라"로 끝난다. 물리 엔진이 없어 못 판정한 것은 어느 쪽 탓도 아니라고 한다.

## 7. 넣기 전의 기준

R의 두 번째 채점에서 거짓 통과 0, 5초 안(새 프로세스 5번의 가장 느린 값), 거짓 불합격의 수. 그때 `lab/`의 증명기를 `src/proof/`로 옮기고 이 초안의 자리를 그대로 쓴다.

재지 않은 것: 에이전트가 이 글을 읽고 실제로 더 빨리 고치는지(M2가 잰다), Windows와 macOS, 사본이 많은 큰 게임에서의 `test DIR`의 시간.
