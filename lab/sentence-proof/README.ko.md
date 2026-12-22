# 문장 증명 시제품 (P1 → M1에게 넘김, 2026-12-22)

목표: 문장에서 만든 게임이 제대로 되는지 5초 안에, AI 판정 없이 증명한다. 정본은 `docs/SENTENCE-2026-12-22.ko.md`(허브 가지). 모델 호출 0번, $0.

**상태: 끝까지 이어진 증명은 아직 없다.** 부품 셋이 따로 돈다. M1이 만든 게임으로는 한 번도 돌리지 않았다.

## 읽지 말아야 할 폴더

`reading/`은 검사 쪽의 독립된 문장 읽기다. **게임을 만드는 세션(M1)은 열지 않는다.** 두 읽기가 서로를 보면 같은 오해를 함께 통과시킨다. 쓰는 법만 약속이다: `import { read } from './reading/read.ts'`, `read(문장)`은 뜻 표 v1(`table.ts`의 `Table`)을 낸다. 고칠 것이 있으면 고치지 말고 허브에 알린다. P1도 M1의 읽기 코드를 열지 않았다(`TABLE.ko.md`와 `function-words.json`만 읽음).

## 파일

| 파일 | 하는 일 |
|---|---|
| `table.ts` | 뜻 표 v1과, 만드는 쪽이 넘길 것(`Handed`: look, says, keys, win, lose). `Handed`의 꼴은 이쪽 제안이라 바꿔도 된다 |
| `play.ts` | 게임을 키로만 돌리고 화면만 읽어 자취를 남긴다(`src/prove.ts`의 `Player`) |
| `claims.ts` | 표의 줄마다 ok·fail·unknown. unknown은 실패다. 실패마다 문장 자리, 본 것과 때, 고칠 곳 |
| `draw.ts` | 실제 플레이어처럼 그린 목록과 "맨 위에 무엇이 있나" 한 장 |
| `see.ts` | 정말 보이나: 화면 안, 안 가려짐, 주변과 다른 색, 너무 작지 않음 |
| `folder.ts` | 문장 없이도 말할 수 있는 잘못(엔진 검사, 안 보임, 안 되는 키, 벽 속 목표, 같은 입력에 다른 끝) |
| `mutation.ts`, `worker.ts` | `folder.ts`를 `proof/mutation`의 심은 결함으로 잰다 |
| `try-platformer.ts` | 손으로 쓴 표로 `templates/platformer`를 증명해 보는 예 |
| `limits/` | 한계 계산에 쓴 재는 스크립트, 엔진 결함 재현 |

`NEEDS.ko.md`는 칸을 정하기 전의 제안, `LIMITS.ko.md`는 기준값과 5초 계산이다.

## 돌리는 법

Node 24, `npm ci --prefix backends/rapier`, `npm ci --prefix tools/gltf-validator`가 먼저다.

```
node lab/sentence-proof/try-platformer.ts [게임폴더]       # 줄마다 판정과 시간
node lab/sentence-proof/mutation.ts --seeds 3 --list       # 심은 결함, 씨앗마다 약 16초
node lab/sentence-proof/reading/read.ts 문장파일.txt        # 문장마다 뜻 표 (P1·검토자만)
```

## 잰 값

씨앗 3(만들면서 보지 않은 씨앗): 98/128(77%), 16.2초. 같은 씨앗의 기준 `proof/mutation/measure.ts`는 96/128(75%), 61.3초. 씨앗 4·5와 1·2는 재는 중이다.

## 엔진에서 찾은 결함 둘 (고치지 않음)

1. `src/screen.ts`에 플레이어의 규칙 둘이 없다: `parallax`가 100보다 작은 그림은 맨 뒤, `font`는 글 크기를 바꿈. `kiln prove`가 이 목록을 읽으므로 거기서도 틀린다. 재현: `node lab/sentence-proof/limits/screen.ts`(브라우저 필요). 여기서는 `draw.ts`가 바로잡는다. **`play.ts`는 아직 엔진의 목록을 그대로 읽는다**(가려짐을 보지 않으므로 지금 판정에는 영향이 없다).
2. `templates/editor`는 넓은 창에서 제목·세대 수·안내가 화면 밖이다. 재현: `node src/cli.ts look templates/editor/board.kiln --size 1920x1080 --out editor.png`.

## 남은 것 (순서대로)

1. **두 표 잇기.** M1의 `look`·`says`는 M1 표의 자리(`at`)를 달고 온다. P1 표의 id로 바꾸는 것은 `at`이 겹치는지로 한다. 이름으로 맞추면 안 된다. 아직 코드가 없다.
2. **늦은 손.** 화면만 보고 0.25초 늦게 반응하는 손으로 고정한 씨앗 20판, 한 번 이상 이김. 코드가 없다. 입력을 그대로 미루는 방식은 못 쓴다: `templates/platformer`의 이기는 입력은 한 틱(17ms)만 늦어도 진다.
3. **규칙마다 닿는 판.** 만드는 쪽의 이기는·지는 판에서 일어나지 않은 규칙은 unknown이라 실패다. 손이 일부러 그 일을 하게 해야 한다(늦은 손과 같은 코드로).
4. **심은 결함으로 검사 재기.** 만든 게임의 사본을 `proof/mutation/mutants.ts`로 망가뜨려, 줄마다 적어도 한 사본에서 떨어지는지 본다. 사본을 끊는 틱은 **정상 게임에서** 정한다. 5초를 넘으면 판 수를 줄이지 말고 "시간 초과 = 실패"다.
5. **일부러 틀리게 읽은 게임 20개.** 못 잡은 수를 센다.
6. **다시 재생하는 명령.** 지금 실패 줄은 판의 이름과 때만 말한다. `kiln prove --replay`가 읽는 증거 파일을 쓰게 한다.
7. `claims.ts`에서 아직 못 보는 것: `key`로 일어나는 규칙(늘 unknown), `every ... make`. 3D 게임은 시험하지 않았다.
8. 속도: `folder.ts`의 시간 대부분은 `see`(같은 판을 두 번 돌리고 그림을 24장 봄)와 엔진의 `done`이다.

## 이 수를 읽을 때

- `claims.ts`의 규칙과 문턱은 게임 하나(`templates/platformer`)를 보며 정했다. 그 게임과 사본 9개에서 맞은 것은 다른 게임에서도 맞는다는 증거가 아니다.
- 심은 결함 값은 문장이 없는 기존 예제에서 잰 것이고, 게임을 만든 사람이 쓴 `expect`를 함께 센다. 문장에서 만든 게임의 값이 아니다.
- 그림이 그 말로 보이는지, 소리, 재미는 보지 않는다.
