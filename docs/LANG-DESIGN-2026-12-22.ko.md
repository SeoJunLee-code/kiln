# 번역 자원(`lang`) 설계

2026-12-22. 데모와 코드를 읽고 쓴 설계다. 만들거나 재 본 것은 없다. 순서는 허브 20이 정했다: 번역 자원 다음에 3D 안의 글자·그림.

## 무엇이 열리나

`docs/GODOT-DEMOS.ko.md`에서 번역 자원에만 막힌 데모 셋이다.

| 데모 | 하는 일 | 필요한 것 |
|---|---|---|
| `gui/translation` | 단추로 말을 바꾸면 글, 그림, 소리가 바뀐다 | 글 표, 파일 바꿔 끼우기. 개수에 따른 복수형(콘솔 출력에만 쓴다) |
| `gui/ui_mirroring` | 아랍어로 바꾸면 메뉴의 좌우가 뒤집힌다 | 배치 뒤집기 |
| `gui/pseudolocalization` | 글자에 악센트, 겹모음, 앞뒤 글을 붙여 본다 | 글자를 바꾸는 규칙. **지금도 스크립트로 될 수 있다** |

## 먼저 할 일

`gui/pseudolocalization`을 `field`, `button`, 스크립트로 지금 만들 수 있는지 작은 장면으로 확인한다. 되면 표에서 그 줄을 "가능"으로 고친다. 그러면 이 일이 새로 여는 데모는 둘이다.

## 에이전트가 쓰는 말

```
entity game
  lang en words.csv
entity play
  pin left 1 0
  box 4 1.2
  label @play
  button play
entity ko
  pin bottom
  label 한국어
  button ko lang:ko
expect at 30 game.lang.now == ko
```

`words.csv`:

```
key,en,ko,ar
play,Play,시작,ابدأ
hello.wav,hello.en.wav,hello.ko.wav,hello.ar.wav
dir,ltr,ltr,rtl
```

- `label @키`는 고른 말의 글을 보인다.
- 키가 파일 이름인 줄은 그림과 소리를 바꿔 끼운다(Godot의 remap).
- `dir`이 `rtl`이면 `pin`의 왼쪽·오른쪽과 `grid`의 열 순서가 뒤집힌다.
- 동작 `lang:말`이 말을 바꾼다. 고른 말은 상태라 저장되고 해시에 들어간다.
- 복수형은 첫 판에서 뺀다.

`@`, `words.csv`, `lang:`은 제안이다. `sound`에서는 `@`가 이미 소리 크기를 뜻하므로 소리에는 `@키`를 쓰지 않고 파일 이름 줄로만 바꾼다.

## 만지는 파일

- 새로: `src/lang.ts`, `tests/lang.test.ts`
- `src/sim.ts`: 라벨의 글을 만드는 함수 끝(1880줄 근처, `labels.fill` 옆)
- `src/ui.ts`: 글자 맞춤과 `grid` 열 순서
- `src/screen.ts`: `pin` 자리(170줄 근처)
- `web/player.ts`, `web/audio.ts`: 파일 바꿔 끼우기
- `src/build.ts`: 부품 표시(`MARKED`, `NAMED`)와 csv 싣기
- 장면 읽기와 `check`: 없는 키, 빈 칸, 없는 파일 경고
- 안내문 `menus`

줄 번호는 2026-12-22의 main(`c810306`) 기준이다.

## 위험

- **배치가 상태에 닿는다.** `grid`는 상자 없는 글의 길이로 칸 크기를 정하고, 화살표 초점은 그 배치를 따른다. 말이 바뀌면 초점이 가는 곳도 달라질 수 있다. 표는 첫 틱 전에 읽혀야 하고, 헤드리스와 브라우저가 같은 표를 써야 한다.
- **해시.** `lang`을 쓰지 않는 게임의 해시는 그대로여야 한다.
- **크기.** 훅은 부품 표시로 감싸, 쓰지 않는 빌드에는 0바이트가 목표다. 부품의 크기는 재지 않았다.
- **글꼴.** 아랍어처럼 이어 쓰는 글은 캔버스가 그리지만, 글꼴에 글자가 있어야 하고 기계마다 그림이 다를 수 있다. 그림 비교에 쓰지 않는다.

## 통과 조건(안)

- 말을 바꾸면 글, 그림, 소리, 배치가 바뀌는 브라우저 시험
- 그 재생이 헤드리스와 같은 해시에 닿고, 세 OS에 고정한 해시가 있다
- 빠진 키, 빈 칸, 없는 파일을 `check`가 알린다
- `lang`을 쓰지 않는 빌드의 바이트가 그대로고 `node scripts/hashes.ts --check`가 통과한다
- `gui/translation`과 `gui/ui_mirroring`을 새 그림과 소리로 다시 만든 작은 장면 둘
- `docs/GODOT-DEMOS.ko.md`의 줄과 순서 표를 고친다
