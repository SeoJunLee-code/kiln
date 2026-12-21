# 원장: 데스크톱 포장 = Electron, 웹은 HTML5 zip (2026-12-21)

카드 "배포 포장"(`docs/FORGE-PLAN-2026-12-20.ko.md` 표, 결정 7·12). `kiln desktop`을 넓혀 브라우저 엔진을 함께 싣는 실행 파일을 세 OS용으로 만들고, 웹 빌드는 itch.io가 받는 HTML5 zip으로 낸다. 스토어 업로드·서명·공개 배포는 하지 않는다.

## 고른 것: Electron

| 기준 | Electron 45.6.1 | Tauri 2 |
|---|---|---|
| 브라우저 엔진을 함께 싣는가 | 싣는다(Chromium 156) | 싣지 않는다: OS의 웹뷰(Windows WebView2 = Edge 엔진, macOS WKWebView, Linux WebKitGTK) |
| Chrome·Edge 없는 곳 | 돈다 | Windows는 WebView2 런타임(Edge 엔진)이 있어야 하고, Linux는 WebKitGTK 4.1이 깔려 있어야 한다 |
| 같은 상태 해시 | 같다(아래) | Linux WebKitGTK에서도 같다(JS 엔진이 달라도 결정론 유지) |
| 스레드(SharedArrayBuffer) | 된다(격리 페이지) | Linux WebKitGTK: `crossOriginIsolated`는 참인데 SharedArrayBuffer가 없다 → Box2D가 1스레드 compat판으로 내려감 |
| WebGPU | API 있음(러너에 GPU 없어 어댑터 null) | Linux WebKitGTK: 없음 |
| 크기 | 큼(zip 약 120~160MB) | 작음(실행 파일 약 3.6MB, 엔진은 OS 것) |

근거: 카드의 조건이 "브라우저 엔진을 함께 싣는다"와 "Chrome·Edge가 없는 환경"이다. Tauri는 엔진을 싣지 않으므로 Windows에서는 Edge 엔진(WebView2)에 기대고, 플랫폼마다 엔진이 달라 스레드·WebGPU가 OS에 따라 갈린다. 크기만 Tauri가 이긴다. 3D·물리 스레드를 같은 조건으로 돌리려면 Electron이다.

## 잰 값 (`node spikes/tauri/measure.ts EXE`, 장면: Box2D 상자 12개, 300틱)

시작 = 실행부터 페이지가 `window.kiln` 준비를 알리고 300틱까지 돌린 보고가 나올 때까지, 3회 중앙값. Tauri는 서버가 이미 떠 있고, Electron은 자기 서버를 띄우는 시간까지 포함.

| OS | 후보 | 산출물 크기 | 시작 중앙값 | 해시 = headless | 격리 | SAB | WebGPU |
|---|---|---|---|---|---|---|---|
| Linux x64 (클라우드 컨테이너, xvfb) | Electron | zip 124.4MB, 풀면 288.4MB | 323ms | 예 | 예 | 예 | API만(어댑터 없음) |
| Linux x64 (클라우드 컨테이너, xvfb) | Tauri | 실행 파일 3.57MB(+시스템 WebKitGTK) | 472ms | 예 | 예 | 아니오 | 아니오 |
| windows-latest, macos-latest, ubuntu-latest | 둘 다 | CI `desktopspike` 결과로 채움(PR 본문) | | | | | |

다른 플랫폼 zip 크기(maze, 같은 Electron): win32-x64 160.7MB, darwin-arm64 122.3MB.

## 만든 것

- `kiln desktop SCENE --engine electron [--platform win32-x64|darwin-arm64|darwin-x64|linux-x64|...] --out FILE.zip`: Electron 공식 zip(GitHub Releases, 버전과 SHA-256은 `src/package.ts`에 고정, 캐시 `~/.cache/kiln` 또는 `KILN_CACHE`)의 항목을 바이트 그대로 옮기고 게임을 `resources/app/`(macOS는 `X.app/Contents/Resources/app/`)에 넣는다. 어느 OS에서나 세 OS용을 만든다(npm 의존성 없음).
- 창: `src/launcher.cjs`가 같은 서버(127.0.0.1, COOP/COEP)를 띄우고 Electron 안에서는 설치된 브라우저를 찾지 않고 `src/window.cjs`의 BrowserWindow를 연다. `--report FILE --hash N`은 숨은 창에서 N틱까지 돌린 해시와 격리·WebGPU를 파일에 적는다.
- `kiln build SCENE --out FILE.zip`: 빌드를 zip 하나로, `index.html`이 루트. 같은 입력이면 같은 바이트.
- 시험 `tests/package.test.ts`: zip 왕복(모드·심볼릭 링크), HTML5 zip 구조, 플랫폼 배치, 그리고 `KILN_ELECTRON_TEST=1`일 때 Electron으로 4장면(2D, Box2D 스레드, Rapier 3D, Box3D)을 headless와 같은 해시로. CI `desktop` 잡이 세 OS에서 돌린다.

## 한계·확인하지 않은 것

- 서명 없음. macOS는 게임을 넣으면 Electron 서명이 깨져 ad hoc 서명이 필요하다(시험이 `codesign --deep -s -`를 한다). 받은 사람은 첫 실행 경고를 본다.
- Linux zip은 chrome-sandbox의 setuid를 지킬 수 없어, setuid가 아니면 `--no-sandbox`로 돈다(창은 이 게임의 로컬 서버만 연다). root로 실행하면 사용자가 `--no-sandbox`를 붙여야 한다(Electron이 앱 코드 전에 멈춤).
- itch.io 제한(파일 수·크기)은 이 컨테이너에서 itch.io에 닿지 않아 확인하지 못했다. 시험은 1000개 미만만 본다. itch.io의 격리 설정(기억으로는 "SharedArrayBuffer support" 선택 칸, 확인 못 함)을 켜지 않으면 Box2D는 compat판(1스레드)으로 돈다.
- GPU가 있는 기계에서의 WebGPU는 재지 않았다(러너에 GPU 없음).
