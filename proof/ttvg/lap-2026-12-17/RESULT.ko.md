# TTVG S2 Kiln: 바퀴를 못 센 것은 게임인가, 판정자인가 (2026-12-17)

[`../v13-2026-12-16/RESULT.ko.md`](../v13-2026-12-16/RESULT.ko.md) 7절의 S2 Kiln v1.3 재측정은 0/3이었다. 세 회차 모두 마지막 판정에 `fail`이 없었다. 9·12·14·15·16·17번 검사가 모두 `unsure`였다. 판정자가 한 바퀴를 끝내지 못했기 때문이다. 그 기록만으로는 "게임이 바퀴를 셀 수 없다"와 "판정자가 몰지 못했다"를 가를 수 없었다. 이 글이 그것을 가른다.

게임은 [`../v13-s2-2026-12-17/`](../v13-s2-2026-12-17/)의 `S2-kiln-{1,2,3}/run/game`이다. 판정자가 받은 `judged-game`과 같다(`diff -rq`가 세 게임 모두 아무것도 출력하지 않았다). 봉인 파일(`auto-results.json`, `answer.json`)은 열지 않았다.

## 1. 결론

- **세 게임 모두 바퀴를 센다.** 잘 몰면 화면이 `Lap 1/3` → `Lap 2/3` → `Lap 3/3` → `Finished`로 간다. 바퀴 규칙은 게임 코드가 아니라 엔진의 것이다(`src/car.ts` `laps()`). 세 게임 모두 스크립트가 없다.
- **판정자와 도구가 몰지 못했다.** 손으로 짠 키 계획은 화면을 보지 않고 미리 정한 시간에 키를 누른다. 그래서 한 틱만 어긋나도 바퀴를 잃는다. `kiln trial`의 `seek`은 진행 정도를 모르고 위치만 넓게 퍼뜨린다. 그래서 10~13초짜리 한 바퀴를 이어 붙이지 못한다.
- **엔진 결함 하나가 있다.** 판정자가 바퀴를 돌았어도 16번 검사는 떨어졌을 것이다. 장면을 넘길 때 `kept()`가 쓰는 `compLine`이 글자 필드를 첫 칸(공백)에서 자른다. 그래서 완주 화면의 `race.times`에는 첫 바퀴 시간만 남는다. 16번은 "세 바퀴 시간"을 요구한다. 고침은 가지 `claude/keep-text-fields`에 있다(PR은 아직 없다. PR을 만들 때 GitHub이 500을 돌려줬다).
- `seek`을 진행 정도로 고르게 고친 것은 가지 `claude/seek-progress`에서 진행 중이다. 결과는 그 PR 본문.

## 2. 재현 준비

모든 명령은 저장소 뿌리(`/home/user/kiln`)에서 돈다. Node 24가 필요하다.

```
export PATH=/opt/node24/bin:$PATH
G=proof/ttvg/v13-s2-2026-12-17; D=proof/ttvg/lap-2026-12-17
g1=$G/S2-kiln-1/run/game; g2=$G/S2-kiln-2/run/game; g3=$G/S2-kiln-3/run/game
```

아래 출력은 이 폴더로 옮긴 뒤 다시 돌려서 확인한 값이다(2026-12-17, 엔진 `3670351`). `seek`의 벽시계 상한에 걸린 실행만 시도 횟수가 기계마다 다르다(5.3). 다시 돌리지 않은 것은 조사 중에 잰 값이다: 운전기의 겨냥 거리 바꾸기(3.3), `Math.round` 변환(3.2), 끝 벽 좌표(5.1).

## 3. 게임은 바퀴를 센다

### 3.1 바퀴 규칙

`race`는 `gate` 꼬리표가 붙은 개체를 이름 순서로 놓는다. gate1이 결승선이다. 차의 `car.gate`는 1에서 시작한다. gate2, gate3, …, 마지막 문을 차례로 지난 뒤 gate1을 다시 지나야 바퀴가 하나 늘고 `lap` 사건이 난다. 화면의 `{player.car.lap}`은 매 프레임 채워진다. 세 게임 모두 이 엔진 규칙을 그대로 쓴다. 문은 1번 게임 6개, 2·3번 게임 7개다.

### 3.2 증거

| | 게임 1 | 게임 2 | 게임 3 |
|---|---|---|---|
| ① 제작 AI의 `race.input`을 `kiln run --events`로 | 993 `lap player`(입력이 1100틱에서 끝나 한 바퀴뿐) | 880·1505·2129 `lap player`, 2129 `finish player`, 2130 `load finished.kiln` | 823·1428·2032 `lap player`, 2032 `finish player`, 2033 `load finished.kiln` |
| ② 같은 입력을 trial 계획으로(race 장면부터) | `Lap 2/3` 47줄. 첫 줄 t=17000 `"Lap 2/3 14.0 s 2nd 9 km/h"` | `Lap 2/3` 21줄, `Lap 3/3` 22줄, `Finished` 8줄. t=36500 `"Finished" "Place: 1st" "Total: 32.4 s" "Laps: 11.6"` | `Lap 2/3` 20줄, `Lap 3/3` 21줄, `Finished` 12줄. t=34500 `"Finished" "Place: 1st" "Total: 30.8 s" "Laps: 10.7"` |
| ③ 닫힌 고리 운전기의 계획을 trial로(제목 화면부터) | t=15000 `"Lap 2/3 11.1 s 1st 12 km/h"`, t=24000 `"Lap 3/3 20.1 s …"`, t=34000 `"Finished" "Place 1st Total 28.5 s" "Lap times 10.3"` | t=17000 `"Lap 2/3" "13.1 s"`, t=29000 `"Lap 3/3"`, t=41000 `"Finished" "Place: 1st" "Total: 36.2 s" "Laps: 13.0"` | t=15000 `"Lap 2/3" "11.1 s"`, t=25000 `"Lap 3/3"`, t=36000 `"Finished" "Place: 1st" "Total: 31.2 s" "Laps: 10.9"` |
| ④ 운전기의 race 장면 입력을 `kiln run --events`로 | 802·1347·1893 `lap player`, 1893 `finish player` | 965·1660·2355 `lap player`, 2355 `finish player` | 834·1446·2056 `lap player`, 2056 `finish player` |
| ⑤ ①의 키를 ±1틱 흔들면 한 바퀴를 끝내는 사본 | 0/10 | 6/10 | 9/10 |
| ⑥ ±3틱 흔들면 | 0/10 | 2/10 | 0/10 |

세 trial 모두 `errors and warnings: none`이다. ①·④에는 상대 차의 `lap rival` 사건도 있다(게임 2: 1139·2002, 게임 3: 1100·1939).

명령:

```
# ① 제작 AI의 입력
node src/cli.ts run $g2/race.kiln --input $g2/race.input --events
# ② 입력을 계획으로 바꾼 것(plan1~3.json, ms = floor(틱×1000/60))
node $D/toplan.mjs $g2/race.input /tmp/plan2.json 0 40000 500      # plan2.json과 같다
node src/cli.ts trial $g2 --scene race.kiln --plan $D/plan2.json --out /tmp/t2 --no-pictures
# ③ 운전기가 만든 계획(제목에서 Enter부터 완주 화면까지)
node src/cli.ts trial $g2 --plan $D/drive2.trial.json --out /tmp/d2 --no-pictures
# ④ 같은 주행의 race 장면 입력
node src/cli.ts run $g2/race.kiln --input $D/drive2.race.input --events --ticks 2600
# ⑤⑥ 흔들기(씨앗 고정, 결정론)
node $D/jitter.mjs $g2 1 10; node $D/jitter.mjs $g2 3 10
# 운전기 자체(계획과 race 입력을 새로 쓴다. drive3.race.input과 바이트까지 같았다)
node $D/drive.ts $g3 /tmp/drive3.json
```

②의 계획은 처음에 `Math.round`로 바꿨다. 그러면 게임 1의 키 하나가 한 틱 늦어졌다(265 → 266). 그것만으로 게임 1·2가 `Lap 1/3`을 벗어나지 못했다. ⑤⑥이 같은 것을 수로 보여 준다. 제작 AI의 입력은 게임을 증명하지만 한 틱도 어긋나면 안 되는 증명이다.

### 3.3 닫힌 고리 운전기

`drive.ts`는 판정자가 쓰는 것과 같은 페이지 모형(`src/prove.ts` `Player`)으로 게임을 한다. 제목에서 Enter를 누른다. 그 뒤 매 프레임 플레이어 차의 위치·방향·속도를 읽는다. 상대 차의 `path` 점을 차례로 겨냥한다(3칸 안에 들면 다음 점). 방향 차이가 3°를 넘으면 Left나 Right를 누른 채 둔다. 늘 Up을 누르고, 빠를 때 급히 꺾을 때만 Down을 누른다. 겨냥 거리를 2·4·5로 바꾼 9번도 모두 세 바퀴를 돌았다. 상태를 읽고 키를 고르는 것만으로 세 게임이 다 돈다. 이것이 "게임은 돌 수 있다"의 증거다.

## 4. 엔진 결함: 장면을 넘길 때 글자 필드가 첫 칸에서 잘린다

완주 화면의 `{race.race.times}`는 첫 바퀴 시간만 보인다("Lap times 10.3", "Laps: 13.0", "Laps: 10.9"). race 장면 안의 값은 온전하다. 게임 3을 2033틱에서 보면 `10.7 10.1 10.0`이다. `kept()`(`src/scene.ts`)가 이 값을 `compLine`으로 `times=10.7 10.1 10.0`처럼 따옴표 없이 쓴다. 받는 쪽 `take()`는 칸으로 나눠 읽으므로 `times=10.7`만 남는다.

```
node $D/keep.ts
handed over:
entity race
  race 3 gate 3 finish 0 times=10.7 10.1 10.0 over=1
arrived times = "10.7"
```

16번 검사("세 바퀴 시간이 합계와 맞는다")는 이 결함 때문에 세 게임 모두 떨어졌을 것이다. 순위와 합계는 숫자 하나라 온전히 넘어간다. 고침: 가지 `claude/keep-text-fields`.

## 5. 판정자가 돌지 못한 이유

### 5.1 손으로 짠 계획: 눈을 감고 몬다

판정자는 먼저 시간표대로 키를 누르는 계획을 썼다. 화면을 보고 고치지 않으므로 3.2 ⑤⑥처럼 쉽게 어긋난다. 여기에 벽 함정이 겹친다.

- 벽을 따라 미끄러지면 방향이 벽 축으로 끌려가 정확히 0·90·180·270°가 된다.
- 그 방향으로 벽에 코를 대면 Up만 눌러서는 매 틱 속도가 0으로 돌아간다.
- 차는 움직일 때만 돈다. 속도 0에서 Left나 Right만 누르면 아무 일도 없다.
- 빠져나가려면 Down(후진)을 누르거나, Up과 Left/Right를 함께 눌러야 한다.

점프대 뒤 코너가 이렇게 끝난다. Up만 누르고 가면 끝 벽에 정면으로 박힌다(게임 1 x=43.8, 게임 3 x=45.8, 속도 0). 판정자들이 "점프 뒤 코너에서 멈췄다", "벽 사이를 오갔다"고 쓴 자리다. 1회차 라운드 1의 한 판정자는 이 함정에 빠진 상태(차가 (9.8, z=1)에서 북쪽 벽에 코를 대고 방향 0°, 속도 0)에서 `seek`을 시작했다(`repro-k1-e1.json`).

### 5.2 판정자의 `seek` 호출

판정 로그(`../v13-s2-2026-12-17/S2-kiln-*/judge-*.jsonl`, 재판정은 `S2-kiln-3-rejudge/judge-2/judge.jsonl`)에서 뽑았다. 찾는 글자는 모두 `Lap 2/3`이었고 모두 NOT SEEN이었다. U/L/R은 `["ArrowUp","ArrowLeft","ArrowRight"]`다.

| 회차·라운드 | 시작 | 키·옵션 | 끝난 까닭 |
|---|---|---|---|
| 1·0 | t=4800 | U/L/R | 벽시계 상한, 28,491번, 가장 긴 것 79.6초 |
| 1·1 | t=4800 | U/L/R | 상한, 35,110번, 96.8초 |
| 1·1 | t=15000(벽 함정 안) | U/L/R | 상한, 28,811번, 90.5초 |
| 1·2 | t=4700 | U/L/R | 상한, 26,840번, 75.2초 |
| 2·0 | t=4600 | U/L/R, `avoid` Finished | 상한, 10,142번, 31.6초 |
| 2·0 | t=4600, Up을 누른 채 | L/R, step 500 | 게임 시간 끝(124.6초) |
| 2·1 | t=4600 | U/L/R, `avoid` Finished | 상한, 12,491번, 37.6초 |
| 2·1 | t=4600, Up을 누른 채 | L/R, step 500, within 180000 | 게임 시간 끝(185.1초) |
| 2·2 | t=5000 | U/L/R, within 180000 | 상한, 13,010번, 39.5초 |
| 3·0 | t=4800 | U/L/R | 상한, 32,326번, 89.6초 |
| 3·0 | t=4800 | U/L/R, step 500 | 상한, 17,990번, 99.3초 |
| 3·1 | t=6000 | U/L/R | 상한, 29,936번, 84.5초 |
| 3·2 | – | `seek` 없음 | – |
| 3 재판정 | t=4800 | U/L/R | 상한, 32,843번, 90.8초 |
| 3 재판정 | t=5500, Up을 누른 채 | U/L/R, `avoid` "Speed [0-2]$", within 60000 | 게임 시간 끝(65.75초) |
| 3 재판정 | t=5800, Up을 누른 채 | U/L/R/Down, step 500, within 90000 | 상한(기계 120.3초) |

`choices`·`width`·`tries`를 쓴 판정자는 없다. 판정 안내에 나오지 않는다. 판정자들은 "가장 긴 시도가 N ms까지 갔다"와 시도 횟수를 증거로 답에 적었다.

### 5.3 `seek`이 하는 일과 못 하는 일 (`src/trial.ts` `seek`)

- 묶음(beam) 탐색이다. 한 걸음(기본 250 ms)마다 남은 시도 하나하나에 선택지를 하나씩 더 해 본다. 기본 선택지는 "아무것도 안 누름"과 키 하나씩이다. `choices`를 주지 않으면 **두 키를 함께 누르지 못한다**(Up+Left 없음).
- 같은 자리(움직이는 개체의 위치를 1/4칸으로 반올림)와 같은 선택지는 하나만 둔다.
- 24개(`width`)가 넘으면 위치 순서로 늘어놓고 고르게 24개를 남긴다. **진행 정도는 보지 않는다.** 결승선에 가까운지, 문을 몇 개 지났는지 모른다. 목표 글자는 맞았는지만 본다. 그래서 24개 가운데 앞으로 나간 것은 한두 개뿐이고 나머지는 트랙 여기저기에 흩어진다.
- 한도는 셋이다. 시도 40,000번, 게임 시간 `within` 120초, 벽시계 120초. 120초 게임 시간을 다 쓰려면 약 46,000번이 필요하다. 그래서 **벽시계 상한이 늘 먼저 걸린다.** 그 결과 시도 횟수가 기계 속도와 그때의 부하에 따라 다르다. 같은 계획(`repro-k1-p3.json`, 판정자의 것)이 판정자 기계에서는 26,840번이었다. 이 컨테이너에서는 한 번은 27,294번, 다시 돌리니 29,011번이었다.
- 못 찾으면 **게임 시간으로 가장 오래 간 시도**를 돌려준다. 트랙에서 가장 멀리 간 시도가 아니다.

도구 그대로 다시 돌린 것:

```
node src/cli.ts trial $g1 --plan $D/repro-k1-p3.json --out /tmp/r --no-pictures
seek "Lap 2/3" from t=4700: NOT SEEN (stopped at the 120 s safety cap after 29011 plays; the longest play lasted to 80700 ms); …
plan stopped after the seek: "Lap 1/3 76.1 s 2nd 0 km/h"
```

멈춘 자리의 화면은 `0 km/h`다. 76초를 달렸지만 아직 첫 바퀴이고 서 있다.

두 키를 함께 누르는 선택지 일곱 개(`seek-choices.json`)를 줘도 게임 1에서 찾지 못했다(상한, 26,115번. 다시 돌리니 25,975번, 가장 긴 것 43,700 ms, 화면 `"Lap 1/3 39.1 s 2nd 2 km/h"`).

같은 알고리즘을 계측한 사본(`seekx.ts`, 남은 시도의 바퀴·문·위치·속도를 적는다)으로 보면, 게임 1에서 29,918번 동안 남은 시도가 모두 gate2 앞이었다(다시 돌리니 26,790번, 같은 결과: `{"L1g1":6700}`). 가장 나간 것은 점프대 뒤 틈에 떨어지는 중이었다. 남은 시도의 평균 속도는 0.1~1.4였다. 게임 2는 왼쪽 위 구석에 속도 0으로 몰렸다. 게임 3은 18,004번 동안 gate2를 하나 지난 것이 가장 멀었다. 명령은 5.4의 것에서 `"select"`와 `"metric"`을 뺀 것이다. 빼면 도구와 같이 위치로 고른다.

### 5.4 진행 정도로 고르면 찾는다

`seekx.ts`에서 남길 24개를 위치 대신 경주 자신의 순위 기준으로 골랐다. 기준은 `laps()`가 순위를 매길 때 이미 계산하는 값이다: (바퀴, 지난 문 수, 다음 문까지의 거리). 키는 판정자와 같은 U/L/R 하나씩이다.

| 조건 | 게임 | 결과 |
|---|---|---|
| 위치로 고름(= 도구) | 1 | 못 찾음, 29,918번·26,790번(상한, 두 번) |
| 순위 기준, U/L/R | 1 (t=4700) | **3,765번에 찾음**, 게임 15,283 ms |
| 순위 기준, U/L/R | 2 (t=4600) | **4,534번에 찾음**, 게임 17,350 ms |
| 순위 기준, U/L/R | 3 (t=4800) | **3,505번에 찾음**, 게임 14,800 ms |
| 순위 기준, 함정 안에서 시작(t=15000), U/L/R | 1 | 못 찾음: 묶음이 한 자리 4개로 줄었다, 7,668번 뒤 게임 시간 끝 |
| 같은 시작, U/L/R/Down | 1 | 3,236번에 찾음 |
| 같은 시작, U/L/R + Up+L, Up+R | 1 | 3,948번에 찾음 |

```
node $D/seekx.ts $g1 '{"at":4700,"seek":{"see":"Lap 2/3","keys":["ArrowUp","ArrowLeft","ArrowRight"]},"select":"progress","metric":"gate"}'
FOUND after 3765 plays at 15283 ms (13.7 s wall)
```

게임 2·3은 `$g2`·`"at":4600`, `$g3`·`"at":4800`. 함정 안 시작은 판정자의 계획(`repro-k1-e1.json`)을 따라 `"pre":[[4800,"down","ArrowUp"],[7400,"down","ArrowRight"],[7650,"up","ArrowRight"]],"at":15000`을 넣는다. 시작 상태는 `{"lap":1,"gate":1,"x":9.8,"z":1,"speed":0,"dir":0}`이다. 키는 `"keys":[…,"ArrowDown"]` 또는 `"choices":[[],["ArrowUp"],["ArrowLeft"],["ArrowRight"],["ArrowUp","ArrowLeft"],["ArrowUp","ArrowRight"]]`로 바꾼다. 찾은 시도 하나를 평범한 계획(`replay-found.json`, 키 사건 31개)으로 바꿔 진짜 도구로 돌렸다:

```
node src/cli.ts trial $g1 --plan $D/replay-found.json --out /tmp/rf --no-pictures
shot t=14833 tick=793 hash=bc4037cb "Lap 2/3 10.2 s 1st 12 km/h" | most #d7dbe2 | 17 shapes
errors and warnings: none
```

같은 게임, 같은 키, 같은 묶음 크기다. 남길 시도를 고르는 기준만 바꿨다. 그러자 세 게임 모두 3.5~4.5천 번에 `Lap 2/3`이 나왔다. 도구가 못 찾은 것은 게임 탓이 아니라 탐색 기준 탓이다.

## 6. 원인별 다음 걸음

**(a) 엔진.** `kept()`가 글자 필드를 첫 칸에서 자르는 것을 고친다. 가지 `claude/keep-text-fields`.

**(b) 도구(`kiln trial` `seek`).** 가지 `claude/seek-progress`(진행 중). 세 가지다. 경주가 있으면 순위 기준으로 남길 시도를 고른다. 벽시계가 아닌 시도 횟수로 끝을 정해 어느 기계에서나 같은 답이 나오게 한다. 못 찾으면 가장 오래 간 시도 대신 가장 멀리 간 시도를 돌려주고 알린다. 결과는 그 PR 본문.

**(c) 판정 절차. 제안일 뿐 적용하지 않았다.** `proof/ttvg/JUDGE-TRIAL.md`를 바꾸면 판정 버전이 바뀐다. 버전을 올릴지는 허브가 정한다.

- "tries plays of those keys, each held or not"는 아무 조합이나 되는 것처럼 읽힌다. 실제로는 한 번에 한 키(또는 없음)다. `choices`(함께 누를 키)·`width`·`tries`는 나오지 않는다.
- NOT SEEN은 게임에 대한 증거가 아니다. 진행 신호가 없어 글자가 보일 때까지 눈을 감고 찾는다. 보통 `within`이 아니라 120초 벽시계 상한이 끝낸다. "longest play"는 거리가 아니라 시간이다. 이것이 쓰여 있지 않다.
- `seek` 전에 누른 키는 선택지에 없으면 `seek` 내내 눌린 채 있다. 판정자 넷이 이것에 기댔지만 쓰여 있지 않다.
- 3D 주행 요령이 없다. Up을 계속 누르고, Left/Right는 Up을 누른 채로 누른다. 벽에 코를 댔으면 Down으로 물러나거나 Up과 함께 꺾는다.
- `node src/cli.ts guide`에는 trial이나 `seek` 항목이 없다.
- 더 큰 생각: 판정자에게 실제로 도는 운전 수단(진행으로 고르는 `seek`, 또는 3.3 같은 운전기)을 주면 9·12·14~17번이 판정 가능한 검사가 된다. 엔진의 기능으로 줄지, 판정 키트로 줄지는 `JUDGE-TRIAL.md` "공정성"의 결정과 함께 정해야 한다.

**(d) 게임 만드는 쪽.** 게임 1의 `race.input`은 한 바퀴만 담고 1100틱에서 끝난다. 그래도 `done`이 통과했다. 세 게임의 입력 모두 3.2 ⑤⑥처럼 한두 틱에 깨진다. 다만 이것이 판정 실패의 원인은 아니다. 판정자는 제작 AI의 입력을 쓰지 않았다. 그래서 `AGENTS.md`에 꼭 넣어야 할 구체적인 것은 찾지 못했다. 바꾸지 않았다.

## 7. 하지 않은 것

- TTVG를 다시 재지 않았다. LLM을 부르지 않았다. 원장(`bench/agent-runs.jsonl`)은 그대로다.
- Godot 쪽은 보지 않았다.
- 바퀴가 세어지는 것만 확인했다. 9(콘이 한 바퀴 뒤에도 그 자리)·12(상대 차)·14(거꾸로 선 넘기)·17(코너·콘 수)번이 통과하는지는 따로 보지 않았다. 12번은 `lap rival` 사건이 있다는 것까지만 봤다.
- `src/`, `scripts/ttvg.ts`, `JUDGE-TRIAL.md`는 이 가지에서 고치지 않았다.

## 8. 이 폴더의 파일

| 파일 | 무엇 |
|---|---|
| `drive.ts` | 닫힌 고리 운전기. `node drive.ts GAMEDIR OUT.json [--look N] [--laps N]` |
| `drive{1,2,3}.trial.json` | 운전기의 계획(제목부터 완주 화면까지, 1초마다 줄) |
| `drive{1,2,3}.race.input` | 같은 주행의 race 장면 입력 |
| `toplan.mjs` | kiln 입력(틱)을 trial 계획(ms)으로 |
| `plan{1,2,3}.json` | 제작 AI의 `race.input`을 바꾼 계획 |
| `jitter.mjs` | 흔들기 시험 |
| `keep.ts` | 4절 결함의 최소 재현 |
| `repro-k1-p3.json` | 판정자(1회차 라운드 2)의 `seek` 계획 |
| `repro-k1-e1.json` | 판정자(1회차 라운드 1)의 벽 함정 안 `seek` 계획 |
| `seek-choices.json` | 두 키 조합 일곱 개를 준 `seek` |
| `seekx.ts` | 계측한 `seek` 사본(위치로/순위로 고르기) |
| `replay-found.json` | `seekx.ts`가 찾은 시도를 평범한 계획으로 |
