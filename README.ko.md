# Kiln

[![ci](https://github.com/SeoJunLee-code/kiln/actions/workflows/ci.yml/badge.svg)](https://github.com/SeoJunLee-code/kiln/actions/workflows/ci.yml)

[English](README.md) | 한국어

사람이 아니라 **AI 에이전트가 1급 사용자**인 오픈소스 게임 엔진입니다.

**[브라우저에서 예제 플레이하기](https://seojunlee-code.github.io/kiln/)** — 이 저장소를 `kiln build`로 빌드한 결과입니다. 메뉴에서 장면을 고를 수 있고, 휴대폰에서는 화면 버튼이 나옵니다. **[진행도](https://seojunlee-code.github.io/kiln/progress/)**: 점수판, 로드맵, 외부 사람들이 한 일, Kiln으로 만든 게임.

## 숫자와 직접 다시 내는 법 (v0.1.0)

| 무엇 | 숫자 | 새 체크아웃에서 돌릴 것(Node 24) |
|---|---|---|
| 어느 기계에서나 같은 결과 | 예제 장면 46개가 Linux·macOS·Windows에서 같은 마지막 상태 해시로 재생된다(CI). 내 기계에서는 `ok hashes match`가 나와야 한다 | `node scripts/hashes.ts --check` |
| 엔진이 자기 레벨을 깬다 | `kiln solve`가 Platformer 데모 1레벨을 상태 30,623개 만에 335틱에서 깬다. 스레드 1개든 4개든 같다 | `node src/cli.ts solve proof/demos/platformer/level1.kiln` |
| 2D 물리, 전체 틱 | `physics=box2d`(Kiln이 직접 WebAssembly로 빌드한 Box2D v3, 4스레드)의 Kiln 전체 틱을 전의 Rapier Kiln(main 6c08eca)과 비교, 틱 p95, 4코어 클라우드 VM(Intel Xeon 2.10 GHz, Linux, Node 24) 한 대에서 번갈아 새 프로세스 5회 중앙값. 2026-12-21 재현 두 번(Kiln f9ef7e9, 94b6e97), 4스레드 대 kiln-base: Box2D 벤치 6개 장면 10.1~35.5배(몸체 22,020개 many_pyramids 35.5배, 몸체 5,051개 pyramid 22.5배)와 12.5~37.8배(37.8배, 23.9배), 모든 장면에서 5번 모두 해시 같음. 시간은 기계마다 다르고 주장하는 것은 배수다 | `npm ci --prefix backends/rapier && node bench/physbench/backend.ts run --base <6c08eca 체크아웃> --engines kiln-base,kiln-box2d,kiln-box2d-t4 --repeats 5 --out p.jsonl && node bench/physbench/backend.ts report p.jsonl` ([절차](docs/PHYS2D30-2026-12-19.ko.md)) |
| 2D 물리, 기본과 빌드 | `physics=`가 없는 2D 강체 장면이 Box2D로 돌고, 빌드한 게임도 같다. Box2D 벤치 6개 장면, main의 Rapier(5e16f08) 대비 같은 p95 방법: 1스레드 9.5~17배, 교차 출처 격리가 없는 페이지가 받는 1스레드 compat 빌드 5.9~10배. 빌드한 2D 물리 게임의 백엔드: Rapier 4.39 MB(gzip 1.66) → Box2D 0.62 MB(gzip 0.23), 페이지가 받는 바이트 4.53 → 0.47 MB | `npm ci --prefix backends/rapier && node bench/physbench/backend.ts run --base <5e16f08 체크아웃> --engines kiln-base,kiln-default,kiln-default-t4,kiln-default-compat --repeats 5 --out d.jsonl && node bench/physbench/backend.ts report d.jsonl`; `node bench/box2dweb.ts` ([절차](docs/BOX2D-DEFAULT-2026-12-19.ko.md)) |
| 3D 물리 백엔드(실패한 결과) | Kiln의 3D 백엔드 Rapier 3D 결정론을 WASM으로 빌드한 Box3D·Jolt(교차 플랫폼 결정론)와 4개 장면(`bench/physics.ts` 더미 1,000·2,000, Box3D 큰 피라미드·피라미드 여럿)에서 비교했다. 백엔드 스텝 p95, 4코어 클라우드 VM 한 대에서 새 프로세스 5회의 중앙값이다. 세 엔진 모두 Linux·macOS·Windows와 1·4스레드에서 같은 해시를 냈다. 1스레드에서 Box3D는 2.5~3.3배, Jolt는 0.5~1.9배 빨라 측정 전에 정한 10배에 못 미쳤고, 3D는 Rapier를 유지한다. 네이티브 Box3D도 3.3~3.9배라 백엔드만 바꿔서는 10배가 안 된다 | `npm ci --prefix bench/physbench && node bench/physbench/backend3d.ts run --repeats 5 --out p3.jsonl && node bench/physbench/backend3d.ts report p3.jsonl` ([결과](docs/PHYS3D-2026-12-19.ko.md)) |

바뀐 것은 [CHANGELOG.md](CHANGELOG.md)에 있다.

기존 게임 엔진은 사람이 에디터 화면을 보는 것을 전제로 합니다. 에이전트가 쓰면 그만큼 비용이 듭니다. 씬 파일이 장황하고, 결과를 화면을 봐야만 확인할 수 있고, 실행할 때마다 결과가 달라집니다. Kiln은 반대로 설계했습니다.

- **전부 텍스트.** 씬은 짧고 diff가 되는 파일입니다. 에디터가 필요 없습니다.
- **결정론 코어.** 고정 틱, 고정소수점 연산, 고정된 시스템 순서. 같은 씬과 입력이면 같은 상태 해시가 나오고, CI가 Linux·macOS·Windows에서 이를 확인합니다.
- **헤드리스 검증.** `kiln test`가 창 없이 씬을 돌려, 씬 안에 쓴 `expect` 줄을 검사합니다.
- **값싼 관측.** 스크린샷 대신 ASCII 그림과 엔티티당 한 줄.
- **기계가 읽는 오류.** 오류마다 코드, `파일:줄`, 수정 힌트가 붙고 한 번에 전부 보고합니다. 불러와지지만 아무 일도 하지 않는 부분(속도 없는 조작, 아무도 없는 이름을 가리키는 트리거)은 `check`가 경고합니다.
- **엔진이 자기 레벨을 직접 플레이.** `kiln solve`가 목표를 만족하는 입력을 탐색해, 아무도 플레이하지 않아도 레벨을 깰 수 있음을 보여 줍니다.
- **MCP 도구 하나.** 에이전트가 MCP로 연결하면 엔진 전체가 도구 하나로 들어옵니다. 같은 파일에 같은 호출은 기억으로 답하고, 그림은 반 크기와 바뀐 부분부터 보내며, `done` 한 번으로 게임이 끝났는지 알려 줍니다([docs/COST-2026-12-01.ko.md](docs/COST-2026-12-01.ko.md)).

![브라우저 플레이어의 3D 예제](docs/arena3d.jpg)

## 현재 수준

2026년 11월 말에 시작한 젊은 프로젝트입니다. 장기 목표는 에이전트가 프로토타입부터 출시까지 끌고 갈 수 있는 엔진, 즉 사람 팀에게 Godot가 하는 역할입니다. 지금은 2D에서 상자·원·다각형, 3D에서 상자와 메시 세계를 위한 작은 코어이고, 모델·머티리얼·강체의 첫 단계까지 됩니다.

모든 기능은 [점수판](docs/PARITY.md)에서 Godot·Unity와 행마다 비교하고, CI 검사가 깨짐을 잡아 주는 기능만 셉니다. 2026-12-17 기준 64행: **전부 게이트 42, 일부 게이트 12**(검사는 있지만 기준 엔진만큼은 아님), **검사 없이 되는 것 6**, **없는 것 3**. 예제 46개를 `solve`가 입력 없이 전부 깹니다. 다음에 무엇을 하고 언제 끝났다고 보는지는 [로드맵](ROADMAP.md)(영문)에 있습니다.

| 지금 되는 것 | 아직 안 되는 것 |
|---|---|
| 텍스트 씬, 내장 구성요소 48개, 글자 격자로 그리는 레벨, 프리팹 | 사용자 셰이더, 애니메이션 블렌딩·IK, 점광원 그림자 |
| x·y·z 고정소수점 시뮬레이션, 스윕 충돌, 다각형(`poly`, 안으로 꺾여도 된다), 원(`round`)의 막힘·겹침·구르기, 튀기(`bounce`)와 마찰(`friction`), `rot`이나 `quat`으로 돌린 대로 만나는 solid·트리거·이동체·밀리는 상자(`poly turned`), 제자리에서 돌며 닿은 것을 쓸어 미는 solid, 돌린 이동체(`rot`이나 `quat`, 어느 축이든)가 원·다각형·돌린 solid를 돌린 채로 만남, 트리거, 순찰하는 적, 탄 것을 싣고 옆의 것을 밀고 돌면 탄 것을 돌려 나르는 움직이는 발판, 계단과 경사를 오르는 캐릭터(`body step=H`) | 돌리지 않은 원·다각형 이동체 대 `quat`으로 돈 solid(감싸는 상자로 만남), 스스로 교차하는 다각형 |
| 회전(각도 `rot`, 사원수 `quat`): 2D와 WebGPU가 그림 | 부모-자식 변환 |
| 강체(상자·공·캡슐·원기둥·원뿔)와 조인트 6종(선택형 백엔드 Rapier 결정론 빌드): 세 OS에서 같은 해시, 캐릭터를 막고 밀며 `solve`도 통과 | 2D 강체 |
| 격자 경로 찾기(`nav`): 벽을 돌아 목표까지 | 내비메시, 서로 피하기 |
| 롤백 네트워크 대전(`world players=2`, 64명까지)과 중계 서버, 로비, 재접속, 게임을 직접 돌리는 권위 서버(`kiln relay --scene`) | 부정 행위 피어에게 상태 숨기기 |
| 2D: 스프라이트와 스프라이트 애니메이션, 타일 문자별 색·이미지, 글자 라벨, 버튼, 화면 고정, 파티클(그리기만, 재생할 때마다 같음) | 배치 컨테이너, 글자 입력 |
| 이벤트별 소리 파일, 반복 음악 한 곡 | 위치 음향, 페이드 |
| 키보드, 터치, 게임패드 | 키 다시 배정, 아날로그 값 |
| 레벨 이동, 점수·목숨 넘기기(`tally`, `keep`) | 디스크 저장 |
| 실패 이유를 설명하는 `expect` 검사, 결정론 검사가 붙은 TypeScript 스크립트 | 에셋 파이프라인 |
| 브라우저 플레이어(2D, 그림자 있는 3D, OBJ 메시). 3D는 WebGPU로 그리고 없으면 WebGL2 | 3D 화면의 이미지·글리프·라벨 |
| glTF 2.0 모델과 PBR 머티리얼·텍스처(WebGPU). Godot가 내보낸 파일과 Khronos 샘플 모델 18개로 시험 | 모프 타깃, 정점 색, 환경광. Blender가 내보낸 파일은 시험하지 않음 |
| `look`: 헤드리스 브라우저로 그린 화면을 에이전트에게 그림으로 돌려줌. `profile`: 틱 단계별 시간·개수, Chrome 트레이스 파일 | 사람용 에디터(플레이어 패널은 값만 바꿈), 스크립트 함수 단위 프로파일러 |
| `set`: 어느 틱에서 값을 바꾸고 이어 돌리기(헤드리스나 플레이어 패널), 씬에 써 넣기. `fuzz`: 시드로 무작위 키를 눌러 무엇이 깨지는지 | 실행 중 월드 설정(중력) 바꾸기 |
| `solve`: 레벨을 깨는 입력 자동 탐색(스크립트가 읽는 키와 화면 버튼도 누름) | 키를 정한 틱 수만큼 누름(`--step`), 2D에서 거리 추정이 중력을 무시함 |
| `build`(정적 웹 내보내기), `desktop`(설치된 Chrome·Edge 창에서 여는 단일 실행 파일, 서명 없음), `new`, MCP 서버, CLI | 모바일 내보내기, 서명된 데스크톱 설치본 |

Claude Code가 MCP 서버로 연결해 게임을 만든 실행 기록이 있습니다([proof/lite](proof/lite/RUN.md), [proof/compare](proof/compare/README.md)). 보류용 명세로 Godot와 비교하는 중이며 승패는 아직 없습니다. 사람이 직접 플레이 테스트한 적은 아직 없습니다. 자세한 상태는 [점수판](docs/PARITY.md)이고, 관리자의 작업 기록과 알려진 한계는 [docs/STATE.md](docs/STATE.md)에 있습니다.

## 내려받기

**[최신 릴리스 받기](https://github.com/SeoJunLee-code/kiln/releases/latest)**: 풀어서 바로 실행합니다. Node가 들어 있어 따로 설치할 것이 없습니다.

| 내 컴퓨터 | Kiln과 Node | 그리기 엔진 포함 |
|---|---|---|
| Windows (x64) | `kiln-버전-win32-x64.zip`, 38MB | `kiln-버전-win32-x64-engine.zip`, 197MB |
| macOS (Apple 실리콘) | `kiln-버전-darwin-arm64.zip`, 43MB | `kiln-버전-darwin-arm64-engine.zip`, 164MB |
| Linux (x64) | `kiln-버전-linux-x64.zip`, 48MB | `kiln-버전-linux-x64-engine.zip`, 172MB |

Chrome이나 Edge가 있으면 작은 쪽을 받으면 됩니다. 브라우저는 그림을 그리는 명령(`look`, `trial`)에만 필요합니다. `-engine`에는 그때 쓸 Electron이 들어 있습니다. Intel Mac과 arm64 Windows·Linux용 zip은 없으니 저장소를 받아 쓰세요([써 보기](#써-보기)). 푼 폴더에서(Windows는 `./kiln` 대신 `.\kiln.cmd`):

```
./kiln new mygame
./kiln solve mygame/game.kiln --out mygame/game.input
./kiln test mygame
```

**Kiln은 서명되어 있지 않아** 처음 실행할 때 운영체제가 막을 수 있습니다.

- **Windows**: "Windows의 PC 보호" 창에서 추가 정보, 실행을 차례로 누릅니다. 또는 풀기 전에 zip을 오른쪽 클릭해 속성에서 차단 해제를 켭니다.
- **macOS**: 푼 곳에서 `xattr -dr com.apple.quarantine kiln-*`를 한 번 실행합니다.
- **Linux**: 경고가 없습니다. `unzip`으로 풀면 실행 권한이 유지됩니다.

받은 zip이 릴리스의 것과 같은지 보려면 SHA-256을 릴리스에 있는 `SHA256SUMS.txt`의 해당 줄과 견줍니다.

- Windows (PowerShell): `Get-FileHash kiln-*.zip`
- macOS: `shasum -a 256 kiln-*.zip`
- Linux: `sha256sum --ignore-missing -c SHA256SUMS.txt` (OK가 나옵니다)

## 써 보기

Node 24 이상이 필요합니다. 의존성도 빌드 단계도 없습니다. (2D 장면의 강체는 Box2D로 돌고 설치할 것이 없습니다. `physics=rapier` 장면, 곧 모든 3D 물리 장면에는 선택 패키지 하나가 필요합니다: `npm ci --prefix backends/rapier`.)

```
git clone https://github.com/SeoJunLee-code/kiln
cd kiln
npm test
node src/cli.ts solve examples/vault.kiln
node src/cli.ts play examples/platformer.kiln
```

`play`가 열어 주는 페이지에서 사람이 에이전트가 한 일을 확인합니다. `,`와 `.`로 실행을 한 틱씩 앞뒤로 넘기고, 개체를 눌러 컴포넌트를 읽고, 어느 틱에서 값을 바꿔 씬에 저장합니다. `play SCENE --before OLD.kiln`(또는 `--before HEAD` 같은 git 리비전)은 바꾸기 전 게임을 지금 게임 옆에 놓고 같은 입력으로 돌리며 다른 점을 적어 줍니다.

## 에이전트로 게임 시작하기

```
node src/cli.ts new ../mygame
```

시작 씬, 에이전트용 작업 안내(`AGENTS.md`, `CLAUDE.md`), 엔진을 MCP 도구로 연결하는 `.mcp.json`이 만들어집니다. 그 폴더를 Claude Code로 열고 게임을 만들어 달라고 하면 됩니다. 엔진 전체 설명서는 `node src/cli.ts guide` 한 번으로 나옵니다(약 5,900자).

**클론 없이 한 줄로(아직 npm에 올리지 않음).** 패키지를 올리면(관리자 승인 뒤) `npx kiln-engine new mygame` 한 줄이 됩니다. 그 전에는 묶은 파일로 같은 일을 할 수 있고, CI가 리눅스·macOS·윈도에서 돌립니다([scripts/npxcheck.ts](scripts/npxcheck.ts)).

```
npm pack                                  # 체크아웃에서: kiln-engine-0.1.0.tgz, 약 1.8MB
npx --yes ./kiln-engine-0.1.0.tgz new mygame
npx --yes ./kiln-engine-0.1.0.tgz solve mygame/game.kiln --out mygame/game.input
npx --yes ./kiln-engine-0.1.0.tgz test mygame
```

이렇게 만든 `AGENTS.md`·`.mcp.json`은 설치된 사본을 `node`로 시작합니다. 이 설치에는 Rapier 백엔드가 없어 `physics=rapier`와 3D 물리 씬은 아직 체크아웃에서 `npm ci --prefix backends/rapier`가 필요합니다. 2D 물리(Box2D)는 설치할 것이 없습니다.

## 씬 예시

```
prefab coin
  box 0.5 0.5
  tag coin
  trigger hero coin despawn-self

entity map
  pos 0 0
  tiles spawn=@:hero,o:coin,D:door
    #########
    #@..#..o#
    #.#.#.#.#
    #o#...#D#
    #########

expect gone #coin by 600
```

## 엔진이 레벨을 깰 수 있음을 증명하기

실행은 씬과 입력으로 완전히 정해지므로 엔진이 입력 공간을 탐색할 수 있습니다. 찾은 답은 평소의 실행 경로로 다시 돌려 확인한 뒤 보고하고, 못 찾으면 어느 목표가 남았는지와 가장 멀리 간 시도를 그려 줍니다.

예제 46개 모두 `solve`가 입력 없이 깨고, `tests/solveall.test.ts`가 이를 지킵니다. 2026-12-04에 클라우드 컨테이너(4코어, Node 24, 한 번, 기본 옵션)에서 가장 오래 걸린 것은 `ferry` 1.9초(7,056상태)였고 나머지는 1초 안이었습니다. 예제별 표는 [영문 README](README.md#let-the-engine-prove-a-level-can-be-finished)에 있고, `node scripts/solveall.ts`가 자기 기계에서 같은 표를 찍습니다. 탐색은 목표에 가까워지는 입력부터 시도하며, 조작 캐릭터 하나와 작은 레벨에서만 확인했습니다. `at` 조건은 탐색하지 않습니다.

## 정말 더 짧은가

측정은 지금까지 하나입니다. 미로 예제(플레이 기록과 검사 포함)가 Kiln으로 729자, 손으로 쓴 Godot 4 대응 구현으로 4,937자입니다. 게임 하나뿐이고, Godot 파일은 Godot에서 실행해 보지 않았으며, 실제 토크나이저로 토큰을 세지 않았습니다. 자세한 내용은 [bench/](bench/README.md)에 있습니다.

## 얼마나 빠른가

자기 기계를 다른 사람과 같은 방법으로 재려면 **KilnBench v0.1**을 돌립니다. 장면 넷(움직이는 개체 10만, 떨어지는 몸체 10만, 모든 예제의 `solve`, 빌드한 게임의 바이트), 어느 기계에서나 같아야 하는 셈과 같은 조건끼리만 비교하는 시간을 나눠 기록합니다. 규칙과 명령, 첫 결과는 [bench/KILNBENCH.md](bench/KILNBENCH.md)(영문)에 있고, 결과는 "Benchmark result" 이슈 양식으로 공유합니다. 다른 엔진과의 비교는 [bench/PROTOCOL.md](bench/PROTOCOL.md)를 따릅니다: 같은 장면, 같은 설정, 같은 기계.

## 로드맵

목표는 Godot의 기능을 에이전트가 쓰고 검사할 수 있는 형태로 갖추는 것입니다. [docs/PARITY.md](docs/PARITY.md)가 점수판이고, [ROADMAP.md](ROADMAP.md)가 일을 Now·Next·Later로 나눠 단계마다 완료 조건을 적고 물리·렌더링·탐색의 Engineering Challenges를 둡니다.

공통 코어 하나 위의 에디션 둘로 냅니다. 작은 게임이 큰 게임의 짐을 지지 않게 하려는 것입니다. **Lite**(WebGPU 없이, 의존성 없이 돈다. 기준은 2D에서 Godot, 휴대폰에서 Unity)와 **Standard**(WebGPU가 있는 내장 GPU. 기준은 3D에서 Godot). 씬 형식과 에이전트 도구는 둘이 같습니다. 언리얼급 세 번째 에디션(Ultra)은 2026-12-02에 계획에서 뺐습니다. `check`가 게임에 필요한 에디션과 이유를 알려 주고(`--edition lite`면 넘는 것이 오류), `build`는 게임이 쓰는 부품만 바이트 예산 안에서 싣습니다. 2D Lite 게임의 엔진은 79,998바이트(gzip 27,976), 3D Lite는 120,454바이트입니다.

두 게이트가 선 곳([docs/PARITY.md](docs/PARITY.md) "Gates"):

- **Lite.** 증명 게임 Gem Vault를 에이전트가 사람 도움 없이 만들었고([proof/lite/RUN.md](proof/lite/RUN.md)), Windows 노트북 한 대에서 GPU가 있든 없든 60fps를 훨씬 넘습니다([proof/lite/FPS.md](proof/lite/FPS.md)). 남은 것: 게이트가 정한 Godot 2D 데모 셋을 다시 만들며 부품이 없어 뺀 것(2026-12-05에 새 에셋으로 다시 만들었고 각각 `solve`가 이김, [proof/demos](proof/demos); 읽은 것은 [docs/DEMOS.md](docs/DEMOS.md)), 휴대폰 측정, 메모리와 첫 화면 시간의 상한, Godot와의 보류 명세 비교의 판정(실행은 끝났고 화면 판정이 남음).
- **Standard.** 증명 게임(3인칭 수집·점프, 세 레벨)의 참조 구현이 제목부터 끝까지 헤드리스로 돕니다([proof/standard](proof/standard/SPEC.md)). 남은 것: 에이전트가 명세로 만들기, 다른 도구에서 만든 캐릭터, 60fps 측정, 움직이는 강체·경로 찾기·네트워크의 틱당 할당 0(멈춘 강체는 0), 아직 없는 행(후처리, 2D 강체, 병렬 시뮬레이션).

## 후원

Kiln은 무료 오픈소스입니다. 후원은 계좌 이체로 받습니다(GitHub Sponsors는 열지 않았습니다). 계좌, 후원금을 쓰는 곳, 후원자 목록은 [Kiln 웹사이트](https://seojunlee-code.github.io/kiln/about/ko/)에도 있습니다.

<!-- kiln:support:start -->
계좌 정보를 아직 넣지 않았습니다. 여기에 올라오기 전에는 보내지 말아 주세요.

- **은행:** _(아직 비어 있음)_
- **예금주:** _(아직 비어 있음)_
- **계좌번호:** _(아직 비어 있음)_

**후원금을 쓰는 곳:** _(아직 비어 있음)_
<!-- kiln:support:end -->

후원자는 본인이 동의한 형태(이름, 닉네임, 또는 싣지 않음)로만 싣습니다. 금액은 공개하지 않습니다. 후원자를 싣는 절차: [docs/SPONSORS.md](docs/SPONSORS.md).

## 후원자

<!-- kiln:sponsors:start -->
_아직 후원자가 없습니다._
<!-- kiln:sponsors:end -->

## 기여

이슈와 풀 리퀘스트를 환영합니다. [CONTRIBUTING.md](CONTRIBUTING.md)(영문)에 환경 설정, 풀 리퀘스트가 통과해야 할 검사, 이슈 난이도가 있고, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)가 엔진 구조를 설명합니다. [good first issue](https://github.com/SeoJunLee-code/kiln/labels/good%20first%20issue) 라벨이 붙은 이슈는 재현 방법과 완료 조건을 적어 두었습니다. 더 큰 미해결 문제는 [ROADMAP.md](ROADMAP.md)의 Engineering Challenges입니다. CI가 못 하는 것(휴대폰, 실제 게임패드, 다른 브라우저, 사람의 플레이)은 "Test result" 이슈 양식으로 알려 주세요. 이슈는 한국어로 써도 됩니다.

## 라이선스

MIT 또는 Apache-2.0 중 원하는 쪽으로 씁니다([LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE), [LICENSE](LICENSE)).
