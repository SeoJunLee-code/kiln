# S2형 최소 게임 (2026-12-16, 갈래 ① "진 곳 해결")

TTVG v1.2(`../RESULT-2026-12-10-v12.ko.md`)에서 Kiln은 S2(3D 랩 레이스)를 0/3으로 졌다. 원인은 엔진 쪽 두 가지였다. 이 폴더는 그 두 가지를 없앤 엔진 기능으로 만든 S2형 게임과 그 증거다. 봉인 명세 `proof/compare/sealed/S2.md`의 "The game" 본문만 보고 만들었고, 봉인 검사 목록은 열지 않았다. 다만 v1.2 판정 기록(`../v12/S2-kiln-*/run/JUDGE-FEEDBACK.md`)에 검사 몇 개의 문장이 들어 있어서 그것은 보았다.

## 고친 것

1. **시작 장면**: 게임 폴더의 `kiln.json` `{"start": "title.kiln"}`가 시작 장면을 정한다. `run`·`play`·`build`·`desktop`·`look`·`prove`·`done`·`map`에 폴더를 주면 그 장면에서 시작한다. `kiln.json`이 없으면 장면이 하나일 때 그것을 쓰고, 여럿일 때는 아무 장면도 load하지 않는 장면을 고르며 그중 이름이 main·menu·title…인 것을 먼저 고른다. 판정기 `scripts/judge.ts`의 `firstScene`과 play box도 같은 규칙을 따른다. 그래서 v1.2의 S2 Kiln 게임 세 개도 이제 `main.kiln`으로 시작한다. `kiln new`가 `kiln.json`을 쓰고, guide와 AGENTS.md에 한 줄씩 넣었다.
2. **차량 주행**: `car` 부품(`src/car.ts`, `guide cars`)이 하는 일은 다음과 같다.
   - 위로 가속, 아래로 제동했다가 후진, 좌우는 움직일 때만 조향한다. 키를 놓으면 감속해 멈추고, 최고 속도가 있다.
   - `#road` 밖에서는 최고 속도가 `top*off`가 된다.
   - 벽에 부딪히면 그 축 속도를 잃고 벽 방향으로 돌아선다. 벽을 뚫거나 박히지 않는다.
   - 강체(콘)는 튕겨 낸다.
   - `low`/`back`: 아래로 떨어지면 1초 뒤 `back` 엔티티 자리에 정지 상태로 놓인다.
   - `path`: 컴퓨터가 점들을 따라 몬다.
   - `eye`는 진행 방향을 따라가고, 모델(`rot axis=y`)도 그 방향을 본다.

   `race`는 카운트다운(3, 2, 1, Go. Go 전에는 어떤 차도 움직이지 않는다), 순서대로 지나야 하는 게이트, 랩, 순위, 랩 시간·총 시간을 맡는다. 라벨 `{NAME.comp.field}`(`:1` 소수, `:th` 순위)로 HUD를 스크립트 없이 그린다. 모두 고정소수점이고 id 순서대로 처리한다.
3. **조작이 틀렸던 진짜 원인**: 브라우저 플레이어가 `eye turn`만큼 화살표 키를 돌렸다(`web/view3.ts`). `turn=270`이면 Left가 Up으로 바뀐다. 헤드리스 시험은 키를 돌리지 않아서 게임의 expect가 이 오류를 잡지 못했다. 이제 키는 `ctrl`·`drive`가 걷는 장면에서만, 그리고 eye의 주인이 `car`가 아닐 때만 돈다.

## 잰 것: S2형 게임을 쓰는 데 필요한 줄 수

| | 파일 | 줄 수(장면+스크립트) | 그중 스크립트 |
|---|---|---|---|
| 전: v1.2 S2 Kiln 1 | main·title·race.kiln, race.ts | 427 | 214 |
| 전: v1.2 S2 Kiln 2 | 〃 | 573 | 311 |
| 전: v1.2 S2 Kiln 3 | 〃 | 540 | 311 |
| 후: 이 폴더 | title·race·finished.kiln, kiln.json | 206 | 0 |

후의 206줄 중 48줄은 바닥 평면도 두 장(벽, 도로)이다. 주행과 레이스를 맡는 줄은 `car` 두 줄, `race` 한 줄, HUD 라벨 두 줄이다. 전에는 같은 일을 스크립트 214~311줄이 했다. 이 게임은 엔진을 아는 사람(이 작업자)이 썼으므로 제작 AI가 쓰면 줄 수는 다를 수 있다. TTVG 재측정은 이 임무 밖이다(비용 승인 필요).

## 증거 (CI의 `tests/drive.test.ts`, `tests/start.test.ts`)

- `node src/cli.ts done proof/ttvg/s2-min/game`: check 경고 0, title → race → finished → title로 한 바퀴 돈다. 녹화 입력 `race.input`으로 플레이어가 세 랩을 1위로 끝낸다(13.2 + 12.5 + 12.5 = 38.2 s). `race.alone.input`에서는 아무도 키를 누르지 않아도 컴퓨터 차가 세 랩을 마친다(약 48 s).
- `node src/cli.ts prove proof/ttvg/s2-min/game proof/ttvg/s2-min/checks.ts`: 명세 본문에서 이 작업자가 쓴 화면 검사 7행이 모두 통과한다. 1행은 엔진의 보통 실행으로 제목과 Press Enter가 나오고 경고가 없는지 본다. 나머지는 카운트다운, 가속과 최고 속도, HUD, 키를 놓았을 때의 감속, 제동 뒤 후진, 정지 상태의 조향 무시와 주행 중 조향, 도로 밖 최고 속도 절반이다.
- 헤드리스 시험으로 확인하는 것:
  - 벽: 정면이면 멈추고, 비스듬하면 벽을 따라 돈다. 뚫지 않는다.
  - 램프와 틈: 빠르면 넘고, 느리면 떨어져 약 1초 뒤 램프 앞에 정지 상태로 놓인다.
  - 콘: 튕겨 나간 뒤 멈춘 자리에 머문다.
  - 랩: 거꾸로 선을 넘었다가 다시 넘어도 랩이 아니다. 랩 시간을 더하면 총 시간이 된다.
  - 두 차는 겹치지 않는다.
- 세 OS 일치: 녹화 레이스의 2400틱 해시(`8c539a84`, 콘은 rapier)를 `tests/drive.test.ts`에 고정했고, CI가 Linux·macOS·Windows에서 이 해시를 확인한다. `synctest race.kiln race.input --ticks 900`과 `fuzz --runs 20`도 통과했다. (`examples/`에 넣지 않은 이유: 예제는 모두 `solve`로 풀려야 하는데, 세 바퀴 레이스는 solve의 범위 밖이다.)

`drive.ts`는 `race.input`을 찾는 데 쓴 운전자다. 한 틱마다 화면 상태를 보고 키를 고른다. 증거는 그 결과물인 입력 파일이다.
