# 뜻 표 v1 (허브가 고정, 2026-12-22)

> **얼림(2026-12-22 00:42 UTC, 사용자)**: AI 없이 문장을 읽는 프로그램은 더 넓히지 않는다. `read.ts`·`verbs.ts`·`nouns.ts`·`V2.ko.md`는 기록으로 남긴다. 처음 보는 문장 60개에서 잰 값은 `blind/README.ko.md`. 뒤를 잇는 일은 `lab/verify-proof/`.

게임을 만드는 읽기(M1)와 검사를 만드는 읽기(P1)가 같은 문장에서 **각자** 이 표를 만든다. 공유하는 것은 이 형식과 낱말의 뜻뿐이고, 읽는 코드는 서로 보지 않는다. 고정된 뒤에 낱말을 더하려면 허브를 거친다.

## 형식 (JSON)

```json
{ "v": 1, "text": "고양이가 떨어지는 생선을 받아 먹고, 세 번 놓치면 끝나는 게임", "ok": true,
  "things": [
    { "id": "t1", "at": [0,3],  "by": "said", "n": 1,      "who": 1, "move": "keys-x" },
    { "id": "t2", "at": [10,12], "by": "said", "n": "many", "who": 0, "move": "down" } ],
  "place": [],
  "counts": [ { "id": "score", "start": 0 }, { "id": "miss", "start": 0 } ],
  "rules": [
    { "when": ["touch","t1","t2"],     "do": [["gone","t2"],["add","score",1]], "at": [14,18], "by": "said" },
    { "when": ["leave","t2","bottom"], "do": [["add","miss",1]],                "at": [25,28], "by": "said" },
    { "when": ["count","miss",">=",3], "do": [["lose"]],                        "at": [21,32], "by": "said" },
    { "when": ["count","score",">=",null], "do": [["win"]],                     "at": null,    "by": "open" } ],
  "feel": [], "unread": [] }
```

- `at`: 문장(NFC, 앞뒤 빈칸 없음) 안의 자리 `[시작, 끝)`, UTF-16 단위, 조사는 뺀다. **두 표의 같은 것은 이름이 아니라 겹치는 자리로 맞춘다.**
- `by`: `said` 문장에 있음 · `implied` 문장의 낱말이 뜻함(`at`은 그 낱말) · `open` 문장에 없어서 만드는 쪽이 정함(`at`은 null, 정한 수는 `null`).
- `things`: 처음 나온 순서로 t1, t2…. 색으로 갈리면("빨간/초록 사과") 둘이다. 문장에 없는 것은 정해진 이름만: `me shot wall soil exit start`. `n`은 수 또는 `"many"`, `who`는 0(키로 안 움직임)·1·2(누구의 키), `look`은 말한 것만(`{"color":"red"}`), `speed`는 말한 때만 배수로(보통 1, "빠른" 1.5, "느린" 0.6).
- `counts`의 id는 정해진 이름만: `score miss life air time have:tN`. 두 사람이면 `score@1`, `score@2`.
- `rules`: `when` 하나, `if`(없어도 됨) 하나, `do` 여럿. 순서는 뜻이 없다.
- `feel`: 규칙이 아닌 분위기 말(`at`만). `unread`: 못 알아들은 말(`at`, `why`: `word` 모르는 말 · `rule` 말은 알지만 아래 낱말로 못 적음 · `conflict` 서로 어긋남).

## 낱말의 뜻 (화면과 키로 볼 수 있는 것만)

| 칸 | 낱말 |
|---|---|
| `move` | `keys-x` `keys-y` `keys-xy` 누르는 동안 그쪽으로 · `keys-jump` 좌우와 뛰기 · `keys-step` 한 번에 한 칸 · `keys-turn` 늘 나아가고 키는 방향만 · `down` `up` `left` `right` `across` 스스로 그쪽으로(across: 좌우 어느 쪽이든) · `bounce` 부딪히면 튄다 · `roam` 정한 목표 없이 돌아다님 · `to:tN` tN 쪽으로 · `still` |
| `place` | `maze` 벽 사이 길 · `lanes` 나란한 길 `n`개 · `river` 양옆이 막힌 흐름 · `under` 땅속 · `from-top` `from-sides`(+`of`: 어느 것이 거기서 나오나) |
| `when` | `touch A B` 겹치기 시작 · `touch-self A` · `leave A 쪽` 화면 밖으로(쪽: top bottom left right any) · `key 하는일` 키를 누름(하는일: shoot push jump dig) · `every 초` · `after 초` 시작부터 · `count 이름 비교 수` · `none A` A가 하나도 없음 · `cover A B` 모든 B 위에 A |
| `if` | `count 이름 비교 수` |
| `do` | `gone A` · `make A` 새로 생김 · `add 이름 수` · `push A` 닿은 쪽에서 밀려남 · `block A` 못 지나감 · `open A` 지나갈 수 있게 됨 · `grow A` 길어짐 · `faster A` · `back A` 처음 자리로 · `win` `lose`(두 사람이면 `win 1`) |

초·개수처럼 문장에 없는 수는 `null`이다.

## 규칙

1. **못 읽은 말은 숨기지 않는다.** 기능어(조사, a·the·게임 같은 정해진 목록)를 뺀 모든 낱말은 어떤 `at`에 들거나 `unread`에 들어야 한다. 못 알아들은 비율 = `unread` 낱말 수 ÷ 기능어를 뺀 낱말 수.
2. **게임이 안 되는 문장**: `ok: false`이고 나머지는 빈다. `said`인 규칙이 하나도 없거나, 키로 움직일 것이 없거나, 못 알아들은 비율이 절반을 넘을 때.
3. **이김과 짐**: 표에는 `win`과 `lose`가 적어도 하나씩 있다. 문장에 없으면 `open`. 두 사람이면 `win 1`과 `win 2`가 서로의 짐이다. 지는 일이 없는 놀이라고 문장이 말하면 `lose` 없이 `"noLose": [자리]`.
4. **고치는 문장**은 새 표가 아니라 바꿀 칸이다: `{ "edit": [["set","t2.move",…] | ["add","rules",…] | ["drop","rules",…]] }`. "더 느리게"는 `["scale","t2.speed",0.6]`처럼 배수다.

## 만드는 쪽이 표와 함께 내는 것 (P1은 믿지 않고 확인한다)

`{ table, scene, script, bind, look, says, chosen, keys, win, lose }` (폴더의 `table.json`, `about.json`, `game.kiln`, `parts.ts`, `game.win.input`, `game.lose.input`)
- `look`: 문장의 자리 → 화면의 그림 글자와 색+모양. `says`: 점수·목숨·시간·승패 글의 꼴(`{n}`이 수). P1은 `bind`를 판정에 쓰지 않는다.
- `bind`: 표의 id → 게임의 엔티티 이름이나 `#tag`. 시작 화면의 설명 줄에도 같은 낱말과 그림이 나온다.
- `chosen`: `open`과 `null`에 정한 값. 화면에 글로 보인다("10마리 받으면 이김"). P1은 값이 무엇인지가 아니라 **보이는 글과 실제 행동이 같은지**를 본다.
- `keys`: 키마다 무엇을 하는지. `win`, `lose`: Kiln 입력 파일 형식. 끝에 이벤트 `win`·`lose`와 화면의 끝 글.

**두 표가 다른 것만으로는 떨어뜨리지 않는다. 다른 수만 적는다. 합격과 불합격은 검사 쪽(P1)의 표와 화면으로만 정한다**(허브가 고정한 약속 2).

## 이 형식이 못 막는 것

- **두 읽기가 같은 오해를 하면** 통과한다. 형식을 같이 쓰므로, 낱말에 없는 뜻은 둘 다 놓치기 쉽다. 그래서 억지로 가까운 낱말에 넣지 말고 `unread`(`why: rule`)로 적는다.
- `implied`는 상식이다("차에 닿으면 목숨이 준다"). 두 읽기가 여기서 가장 많이 갈릴 것이다. 갈린 수를 따로 센다.
- 연습 문장 12개를 손으로 대입해 모두 적을 수 있음을 봤다. 봉인 문장에 맞는지는 모른다. P1의 읽기에 영향을 주지 않으려고 위의 1번 말고는 답을 적지 않았다.
