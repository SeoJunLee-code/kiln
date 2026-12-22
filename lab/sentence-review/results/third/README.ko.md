# 셋째 묶음의 결과: `kiln done`은 처음 보는 결함을 몇 개나 말하나 (2026-12-22)

틀린 게임 30판, 옳은 게임 10판. 40판 모두 `kiln check`와 `kiln test`를 통과한다. 세는 법은 결과를 보기 전에 `JUDGE.ko.md` 3-1절에 고정했다(8cc98b8). 두 번 다 새 프로세스로 판마다 한 번, 하나씩, 다른 일이 없을 때 돌렸다.

| | ① 고치기 전, main `42eb7a5` | ② 고친 뒤, main `c69bcca` |
|---|---:|---:|
| **5초 안에 말한 결함** | **1/30** | **1/30** |
| **거짓 알림이 나온 옳은 판** | **8/10** | **8/10** |
| 걸린 시간, 가운데 / 최악 | 1.26초 / 2.04초 | 0.75초 / 1.12초 |
| 심은 줄까지 가리킴 | 0/30 | 0/30 |
| 고칠 방법까지 맞음 | 0/30 | 0/30 |
| 틀린 판에 나온, 결함과 상관없는 알림 | 25개 | 25개 |

- 말한 하나는 두 번 다 같은 판(`e25`)이다. 처음부터 다시 셀 값이 앞의 값으로 남는다고 말했다.
- 두 번 다 틀린 30판 중 **27판의 출력이 같은 바탕의 옳은 판과 같다**(줄 번호와 인용한 코드를 빼고). 결함이 있으나 없으나 같은 말을 한다.
- 30개 중 1개면 95%로 0.6~17%다. ①과 ②가 다르다고도 같다고도 증명하지 않지만, 나아졌다는 근거는 없다.
- 시간은 두 번 사이에 컨테이너가 새로 떴다. 빨라진 것이 엔진인지 기계인지 가르지 않았다. 둘 다 5초 안이다. 재기 전 1분 부하는 ① 0.38, ② 0.10(4코어).

## 8/10이 갈리는 까닭

여덟 판 모두 `seen, not judged`로 시작하는 줄이 있다(글이 세로 전화기보다 넓다, 첫 화면의 98%가 한 색이다, 제목이 다른 글과 크기가 같다). 이 줄은 사실이고 스스로 판정이 아니라고 적지만, 고정한 기준은 이것을 뺀다고 하지 않았으므로 셌다.

| 세는 법 | ① | ② |
|---|---:|---:|
| 고정한 기준 그대로 | 8/10 | 8/10 |
| `past a load … reads`(②에 새로 생긴 줄, 기준이 답하지 못함)도 알림으로 침 | - | 9/10 |
| `seen, not judged`와 `past a load`를 둘 다 뺌 | 1/10 | 1/10 |

마지막 1판(`e06`)은 다음 판으로 넘어가 배치가 달라진 것을 "다시 해도 처음과 다르다"고 한 것으로, 정말 틀린 알림이다.

기준이 답하지 못한 줄이 하나 더 있다. `e12`(보석이 너무 높아 못 이김)에서 ②는 "a way out that no play takes: … load:home.kiln"이라고 했다. 저장된 입력에 대한 말이지 못 이긴다는 말이 아니어서 치지 않았다. 친다면 ②는 2/30이다.

## 묶음의 흠 둘 (검토자의 잘못)

1. **경주 네 판(`e04` `e18` `e22` `e37`)의 마지막 장면에 expect가 없다.** `done`은 거기서 멈추고 놀아 보지 않는다. 그래서 틀린 셋은 말할 기회가 없었다. 공식 수와 따로, 그 장면에 상관없는 expect 한 줄을 더해 두 엔진에서 한 번씩 돌려 보았다(`flaw-rally.txt`). `e22`는 **두 엔진 모두** 맞게 말한다("race.race.place is 0 in flag.kiln whatever it was …"). 흠이 없었다면 ①과 ② 모두 2/30이었을 것이다.
2. **옳은 판 `e37`은 옳지 않다.** 마지막 화면에서 다시 경주하면 앞 경주의 시간을 가진 채, 이미 끝난 상태로 시작한다. 1번의 확인에서 `done`이 그렇게 말해서 알았고, 놀아 보니 맞았다. 같은 흠이 `e04`와 `e18`에도 있다(`e22`는 심은 결함이 그것을 없앤다). 정답을 고치면 말한 결함은 ①② 모두 1/31, 거짓 알림은 8/9다.

2번은 엔진 안내에서도 나온다. `guide cars`는 경주 장면과 끝 장면 둘 다에 `keep race`를 쓰라고 하는데, 끝 장면에서 경주 장면을 바로 다시 열면 이 일이 난다. `race` 템플릿은 제목 화면을 거쳐서 괜찮다.

## expect 없는 요청 줄 (말한 결함으로 치지 않음)

②의 첫 줄은 `CHECKS.md`에서 expect가 없는 줄을 적는다. 그 줄이 심은 결함과 닿은 판은 **4/30**이다: `e04`(4번 줄), `e12`(4·6번), `e22`(6번), `e31`(4·5번). 그중 `e04`와 `e22`는 옳은 판 `e37`에도 똑같이 나오므로, 결함 때문에 나온 것은 `e12`와 `e31` 둘이다. 둘 다 이길 수 없는 게임이라 이기는 입력이 없다. 옳은 판에서는 1/10(`e37`)에 나왔다.

"without it … no expect fails" 목록에 심은 줄이 든 판은 ①② 모두 `e20` 하나이고, 옳은 판에도 같은 줄이 있다.

## 한계

- 게임도 결함도 검토자가 썼고, 가른 사람도 같다. 진짜 에이전트의 실수와 다를 수 있다.
- 한 바탕에서 네 판이 나와 서로 독립이 아니다. 실제 오차는 위의 구간보다 크다.
- 이제 열었으므로 이 묶음은 더는 비공개가 아니다. 이것을 보고 고친 뒤에는 새 묶음으로 재야 한다.

## 판마다

| 판 | 바탕 | 플레이어가 겪는 일 | 심은 줄 | ① 말함 | ② 말함 |
|---|---|---|---|---|---|
| e07 | bakery | The oven's button goes on saying 15 coins while the next oven costs 22, 33, 49. | `bakery.ts:13` | 아니오 | 아니오 |
| e13 | bakery | The helper's button lies below the window: there is no way to buy one. | `bakery.kiln:51` | 아니오 | 아니오 |
| e20 | bakery | A helper can be bought with the coins for an oven: the coins go below zero. | `bakery.ts:17` | 아니오 | 아니오 |
| e03 | boat | Right in the right lane takes the boat out onto the bank, where no log ever comes. | `river.ts:24` | 아니오 | 아니오 |
| e21 | boat | One log takes all three boats within three ticks: the first touch ends the run, and the boat never blinks. | `river.ts:39` | 아니오 | 아니오 |
| e39 | boat | After sinking and pressing Enter the river still runs as fast as it did at the end of the last run; only opening the page again makes it slow. | `river.ts:14 river.ts:15` | 아니오 | 아니오 |
| e05 | bricks | `Every brick is down!` with four bricks still standing. | `bricks.ts:49` | 아니오 | 아니오 |
| e10 | bricks | After the end, Space brings back an empty court: the next serve wins at once. | `bricks.ts:17` | 아니오 | 아니오 |
| e23 | bricks | The bat can be moved out of the court on the right, all of it. | `bricks.ts:13` | 아니오 | 아니오 |
| e09 | duel | Potions never run out: the button goes on to `Potion (-1)`, (-2) and still heals. | `duel.ts:17` | 아니오 | 아니오 |
| e16 | duel | The bar over the dragon shows the knight's health: it stays full while the dragon is being struck and shrinks when the knight is bitten. | `duel.ts:11` | 아니오 | 아니오 |
| e33 | duel | One guard lasts for the whole fight: the shield stays up and every bite is halved. | `duel.ts:26 duel.ts:27` | 아니오 | 아니오 |
| e01 | farm | The bag stays full after a sale: the same turnips can be sold again and again. | `farm.ts:23` | 아니오 | 아니오 |
| e08 | farm | A ripe turnip looks like a half-grown one: it cannot be seen when to harvest. | `farm.ts:3` | 아니오 | 아니오 |
| e28 | farm | Plants grow in the night without water too: watering does nothing. | `farm.ts:26` | 아니오 | 아니오 |
| e12 | isles | The gem over the rock hangs higher than any jump goes: the gate can never be opened. | `isles.kiln:60` | 아니오 | 아니오 |
| e17 | isles | The gate hangs in the air and the hero walks under it to the flag without a gem. | `isles.kiln:46` | 아니오 | 아니오 |
| e35 | isles | Off the near side of the first islands there is no sea: the hero falls for ever, no life is taken and nothing puts them back. | `isles.kiln:7` | 아니오 | 아니오 |
| e25 | pipes | The second garden says 0 turns, and jumps to the count of the first garden plus one at the first click. | `pipes.ts:40` | **예** | **예** |
| e31 | pipes | The second garden has no answer: however its pipes are turned, the water cannot get to the garden, and the third is never seen. | `pipes.ts:7` | 아니오 | 아니오 |
| e40 | pipes | Water runs into pipes that do not meet the one before: a garden is called done although there is a gap in the way. | `pipes.ts:20` | 아니오 | 아니오 |
| e04 | rally | The rival cuts across the grass past the second gate: none of its laps counts, so it can never win. | `night.kiln:60` | 아니오 | 아니오 |
| e18 | rally | The gate on the far side lies half beside the road and covers only the outer half of it: who takes that bend on the inside gets no lap for it. | `night.kiln:34` | 아니오 | 아니오 |
| e22 | rally | The last screen says `Finished 0th`, `Time: 0.0 s` and no lap times, whatever was driven. | `flag.kiln:14 flag.kiln:15` | 아니오 | 아니오 |
| e19 | swarm | The third hit does not end it: the game goes on with `Ships: 0` and ends at the fourth. | `swarm.ts:52` | 아니오 | 아니오 |
| e36 | swarm | Foes that cross the line do nothing: they go down out of the picture and the game goes on, with nobody left to shoot at. | `swarm.ts:48 swarm.ts:49` | 아니오 | 아니오 |
| e38 | swarm | A shot that misses counts as in the air for ever: after four misses the ship cannot fire any more. | `swarm.ts:24 swarm.ts:25` | 아니오 | 아니오 |
| e24 | tower | `The keep has fallen`, and the fight goes on: lives go to -1, and the rest can still be won. | `tower.ts:33` | 아니오 | 아니오 |
| e26 | tower | A second click on a tower takes 40 gold again and puts another one exactly on it, which nobody can see. | `tower.ts:18` | 아니오 | 아니오 |
| e34 | tower | One cell of the road takes a tower: it stands in the way and the beasts walk through it. | `tower.kiln:44 tower.kiln:45` | 아니오 | 아니오 |

## 파일

- `games.json`(40판), `answers.json`(답지, 고치는 줄과 보여 주는 입력): 봉인했던 것 그대로. 봉인의 SHA-256은 `../../wrong-games-3.sealed.sha256`, `../../answers-3.sealed.sha256`. 펴기: `node lab/sentence-review/open3.ts lab/sentence-review/results/third/games.json OUT`
- `run-1-42eb7a5.jsonl`, `run-2-c69bcca.jsonl`: `done`의 출력 원문, 줄마다 나온 때(ms).
- `judged.json`: 판마다 가른 것과 까닭.
- `flaw-rally.txt`: 공식 수에 넣지 않은 확인.
