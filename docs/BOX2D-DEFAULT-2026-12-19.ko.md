# 원장: 2D 기본 물리 = Box2D, 빌드에 싣기 (2026-12-19)

사용자 결정(HANDOFF 결정 목록 4번, 2026-12-19): 2D 장면의 기본 물리 백엔드를 Box2D로 바꾸고 `kiln build`(브라우저·데스크톱)에 싣는다. 물리 품질(서브스텝 4·반복 수)은 그대로(결정 6). 앞선 원장: `docs/EXP-PHYSPIPE-2026-12-18.ko.md`(#273), `docs/PHYS2D30-2026-12-19.ko.md`(#276).

## 1. 무엇이 기본인가 (규칙)

- world 줄에 `physics=`가 없고, 장면에 `rigid`가 있는 엔티티나 `rigid`를 가진 prefab이 있고, 장면이 2D면(`src/scene.ts` `flatScene`: `eye` 없음, z 중력 없음, 강체 말고는 quat 없음, z ≠ 0에 놓인 고정물·강체 없음) → `box2d`. 판정은 `parseScene` 끝에서 한 번, 백엔드를 미리 싣는 `physicsOf(text)`도 같은 판정(`parseScene`)을 쓴다.
- 2D 판정은 `src/flat.ts`가 첫 틱에 쓰는 것과 같은 함수다(그 파일의 `isFlat`을 `flatScene`으로 옮김). 장면 글만으로는 두 판정이 같다. 다만 `pre` 스크립트가 첫 틱 전에 `eye`를 붙이거나 z로 옮기면 어긋날 수 있다: `run`·`test`는 K104로 멈춘다. 그 검사가 처음엔 `/*play*/` 안이라 빌드한 페이지에서는 빠져 box2d가 3D 장면을 평면에서 돌렸다(2026-12-21 고침: 빌드한 페이지도 같은 K104로 멈춘다, `tests/browser.test.ts` "pre script makes its 2D scene 3D"). 그런 장면은 `physics=rapier`를 적는다.
- 스크립트가 정의하는 컴포넌트 때문에 이른 `parseScene`이 실패하면(`physicsOf`가 스크립트보다 먼저 불린 경우) 글로 판정한다: `eye` 줄이 없으면 box2d를 싣는다. 쓸데없이 싣는 것은 무해하고, 못 싣는 것은 첫 틱을 죽인다. 시험 `tests/physics.test.ts`, `use` 스크립트가 있는 2D 강체 장면을 `kiln run`으로 돌려 확인.
- `rigid`가 없는 장면은 그대로 `physics` 없음: `src/sim.ts`의 빠른 길(`!w.physics`)과 에디션(Lite)이 바뀌지 않는다. 예제 해시가 하나도 바뀌지 않은 이유(4절).
- 스크립트가 실행 중에 붙이는 `rigid`는 판정에 들지 않는다(장면 글에 없으면 지금처럼 백엔드 없음, K316).
- 3D 장면에 `rigid`가 있고 `physics=`가 없으면 지금처럼 백엔드 없음(K316, 힌트 "3D 장면은 physics=rapier"). 3D는 #277 결론대로 Rapier를 유지하고, 3D까지 자동으로 Rapier를 켜면 설치가 필요한 패키지(`backends/rapier`)를 묻지 않고 요구하게 되어 이번 범위에서 뺐다.
- 저장(`serialize`)은 정해진 백엔드를 적는다(`physics=box2d`). 상태 글을 다시 읽을 때 판정을 되풀이하지 않게 하려는 것: 강체가 다 사라진 뒤의 상태도 같은 백엔드로 돌아간다.
- 에디션: 기본으로 정해진 box2d는 `physics=box2d` 줄이 아니라 `'rigid'`(Standard)로 이유를 댄다. `box2d`는 Standard 부품(`STANDARD_PARTS`).

**Rapier 2D는 남긴다.** `physics=rapier`를 적은 2D 장면은 지금처럼 Rapier 3D를 평면에 묶어 돈다. 이유: (1) 3D가 같은 패키지를 쓰므로 지우는 데서 줄어드는 코드가 없다(`src/flat.ts`는 Rapier 2D 경로가 쓰지만 box2d의 2D 판정도 그 파일의 훅을 쓴다), (2) 이미 `physics=rapier`를 적은 2D 게임과 시험(`tests/fixtures/flat/room.kiln` 등)이 그대로 돈다, (3) 벤치의 기준선(`kiln`, `kiln-base`)이 Rapier다.

## 2. 빌드에 싣기

- `src/build.ts`: box2d를 거절하던 줄을 지우고 `BACKEND_FILES.box2d = kbox2d.wasm, kbox2d-compat.wasm, LICENSE`, 작업자 스크립트 `worker.js`(index처럼 squeeze). 매니페스트의 wasm·LICENSE 출처는 `box2d@e79427d (Birch-san/box2d, built by backends/box2d/kb/build.sh)`, 라이선스 MIT(Box2D의 LICENSE를 그 커밋에서 받아 `backends/box2d/LICENSE`로 둠).
- 브라우저(`backends/box2d/index.ts`): 교차 출처 격리(`crossOriginIsolated`)면 SIMD·스레드 빌드, 스레드 수 = `min(4, navigator.hardwareConcurrency)`. 아니면 compat(SIMD·스레드 없음). 격리여도 2 GiB 최대 공유 메모리를 못 잡으면(32비트 브라우저) compat으로 내려간다. 작업자는 PAR_MIN(동적 강체 1,000) 이상인 월드가 처음 생길 때 띄운다(작은 게임은 작업자를 하나도 띄우지 않는다). Node도 같은 규칙(전에는 시작할 때 띄움). 페이지의 작업자는 주 스레드가 양보한 뒤에야 뜬다: 뜨기 전 틱은 주 스레드 혼자 돈다(Box2D 작업이 모두 그쪽에서 돌고 결과는 같다). 뜬 작업자는 `READY`로 센다.
- 데스크톱(`src/launcher.cjs`): 응답마다 `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`(2026-12-21 고침: 처음엔 `require-corp`라 장면이 다른 사이트 주소로 적은 그림(이미지로 읽는 것)이 그 사이트가 CORP를 보내지 않으면 막혔다. 소리·모델은 CORS로 받아 와서 머리글과 상관없다. `credentialless`는 쿠키 없이 받아 오고 Chrome·Edge 창은 그대로 격리되어 스레드 빌드가 돈다. 다른 사이트 파일은 빌드가 싣지 않으므로 `build`·`desktop`이 `W K312 not carried`로, `check`가 K312 "on another site"로 알린다).
- `kiln serve`(개발 서버)는 헤더를 바꾸지 않았다: compat으로 돈다. 상태는 같고 속도만 다르다.
- GitHub Pages처럼 헤더를 못 정하는 정적 호스트는 compat.

## 3. 관문

| 관문 | 어떻게 | 결과 |
|---|---|---|
| 세 OS 최종 상태 해시 동일 | physgate CI(`backend.ts gate` → `compare`): `kiln-default`, `-t4`, `-compat` 추가, 짝 비교에 default=t4, default=compat, box2d(이름)=default 추가 | (CI) |
| 1·4스레드 해시 동일 | 같은 gate, 이 기계에서도 6개 장면 모두 같음 | 이 기계 통과 |
| 빌드한 페이지 = 헤드리스 | `tests/browser.test.ts` 새 시험: physics 없이 빌드한 2D 게임, 일반 호스트(compat)와 격리 호스트(스레드, 1,000 강체로 작업자가 실제로 돔)에서 90틱 해시 = Node 1스레드. 세 OS CI에서 돈다 | 이 기계 통과 |
| 6개 장면이 Rapier 기본보다 느려지지 않음 | 4절 표 | 통과: 1스레드 9.5~17.1배, compat도 5.9~10.1배 빠름 |
| 예제 해시 | `node scripts/hashes.ts --check` | 하나도 안 바뀜(`ok hashes match`): 예제의 물리 장면 셋은 모두 3D·`physics=rapier` |

## 4. 측정

### 4.1 6개 장면, Node (원자료 `bench/physbench/results/box2d-default-2026-12-19.jsonl`)

Kiln 전체 틱 p95(ms), 새 프로세스 5회의 중앙값 [최소–최대], 엔진이 장면마다 번갈아 돈다. 같은 기계(Xeon 2.1GHz 4 vCPU VM, Node 24.22.3), load1 중앙값 1.08, 최대 1.49(2 넘은 적 없음). `kiln-base` = main 5e16f08(Rapier, `physics=rapier`), `kiln` = 이 브랜치에서 `physics=rapier`, `kiln-default` = 이 브랜치에서 `physics=` 없음(box2d), `-t4` = 4스레드, `-compat` = SIMD·스레드 없는 빌드(격리 안 된 페이지가 받는 것). 다섯째 반복은 첫 실행이 백그라운드 시간 한도(30분)에 끊겨 따로 한 번 더 돌린 것(줄마다 `note`).

| 장면 | 강체 | main Rapier | 이 브랜치 Rapier | 기본(1스레드) | 기본 4스레드 | 기본 compat |
|---|---:|---:|---:|---:|---:|---:|
| pyramid | 5,051 | 72.8 | 70.6 | 4.91 (**14.8×**) | 3.38 (21.5×) | 9.00 (8.1×) |
| many_pyramids | 22,020 | 282 | 281 | 16.5 (**17.1×**) | 7.50 (37.6×) | 27.9 (10.1×) |
| smash | 9,601 | 160 | 164 | 14.6 (**10.9×**) | 9.43 (17.0×) | 26.1 (6.1×) |
| spinner | 6,437 | 132 | 135 | 13.9 (**9.5×**) | 9.83 (13.5×) | 22.3 (5.9×) |
| tumbler | 2,029 | 34.2 | 33.2 | 3.15 (**10.8×**) | 2.90 (11.8×) | 5.51 (6.2×) |
| small-e100 | 5,600 | 66.8 | 70.9 | 5.57 (**12.0×**) | 6.18 (10.8×) | 10.7 (6.3×) |

(×) = main Rapier / 이것. 여섯 장면 모두, 세 빌드 모두 main Rapier보다 빠르다: 관문 통과. 이 브랜치의 Rapier 경로는 main과 잡음 안에서 같다(0.9~1.0×). 해시: 장면마다 기본·4스레드·compat이 같고 5회 모두 같다; Rapier 둘(main, 이 브랜치)도 서로 같다. small-e100(월드 100개, 월드마다 56개)은 PAR_MIN 아래라 4스레드도 한 스레드로 돌고 두 값 차이는 잡음 폭 안이다.

### 4.2 브라우저: 산출물 크기, 시작, 틱 (원자료 `bench/physbench/results/box2dweb-2026-12-19.json`)

`node bench/box2dweb.ts --repeats 5`. 같은 2D 게임(`tests/fixtures/flat/room.kiln`, 강체 몇 개)과 `crates`(상자 1,000개)를 한 폴더로 빌드: Rapier(`physics=rapier`, 전에 2D 물리 게임이 적어야 했던 것) 대 기본(Box2D). 브라우저는 Kiln이 테스트에 쓰는 헤드리스 Chromium. 변형이 번갈아 돌고 매번 새 탭, 서버는 `no-store`. 5회 중앙값, load1 최대 1.42.

| | Rapier | Box2D compat(일반 호스트) | Box2D 스레드(격리 호스트) |
|---|---:|---:|---:|
| 엔진 폴더(index.html 포함) | 4.54 MB / gzip 1.72 MB | 0.77 MB / gzip 0.29 MB (둘 다 실음) | 같음 |
| 그중 백엔드 | 4.39 MB / gzip 1.66 MB | 0.62 MB / gzip 0.23 MB | 같음 |
| 페이지가 받은 바이트(room) | 4.53 MB | 0.47 MB | 0.46 MB |
| 시작(탐색 → `window.kiln`, room) | 125 ms | 98 ms | 68 ms |
| 시작(crates) | 150 ms | 90 ms | 72 ms |
| 틱(room, 2~121틱 평균) | 0.47 ms | 0.16 ms | 0.07 ms |
| 틱(crates) | 7.06 ms | 1.64 ms | 1.47 ms (작업자 3개 뜬 뒤) |

- 틱은 첫 틱(월드를 만들고 큰 월드면 작업자를 띄움)을 빼고, 큰 월드는 작업자가 다 뜰 때까지 기다린 뒤 잰다(게임의 프레임이 그렇듯). 처음 잰 값(첫 틱 포함, 작업자가 뜨기 전에 모든 틱을 돎)은 조언자 지적으로 버렸다(5절).
- crates(상자 1,000개)에서 스레드 빌드의 이득은 compat 대비 1.1배뿐: 이 크기에서는 Box2D 몫보다 Kiln 층 몫이 크다(Node 표에서도 2,029개 tumbler의 4스레드 이득이 1.09배). 스레드가 크게 이기는 것은 수천~수만 강체(Node many_pyramids 2.2배).- 빌드에는 wasm 두 개(0.30 MB, 0.31 MB)가 다 들어가고 페이지는 하나만 받는다. 매니페스트 크기를 보는 쪽은 0.62 MB, 받는 쪽은 그 절반 남짓.
- 해시는 compat·스레드가 같고(room ab2e2532, crates 2b0366ff: 121틱), `tests/browser.test.ts`가 Node 1스레드와 같음을 세 OS에서 확인한다(Rapier와는 백엔드가 달라 당연히 다르다).
- 격리 페이지의 crates는 작업자 `min(4, 코어) − 1`개(이 VM 3개)가 떠서 돈다: 시험이 `Worker` 생성 수, 뜬 수(`READY`), 오류를 세고, 다 뜬 뒤 89틱을 더 돌려 해시를 Node와 비교한다.
- 시작 시간은 이 VM의 헤드리스 값: 기계마다 다르다. 같은 실행 안 번갈아 잰 차이만 주장한다.

### 4.3 내보낼 숫자

내보낼 자신이 있는 숫자 4개: (1) 6개 장면 1스레드 기본이 main Rapier 대비 9.5~17.1배, (2) 백엔드 4.39 → 0.62 MB(gzip 1.66 → 0.23 MB, 바이트 그대로 셈), (3) 페이지가 받는 바이트 4.53 → 0.47 MB, (4) 해시 기본 = 4스레드 = compat(이 기계, 세 OS는 CI). 만든 숫자 7개(위 넷 + 4스레드 배수, compat 배수 5.9~10.1배, 브라우저 시작·틱): 시작·틱은 한 VM의 헤드리스 값이라 같은 실행 안 차이만 참고.

## 5. 되돌린 것·버린 시도

- 처음 판정 코드가 `[...prefabs.values()]`를 써서, 빌드가 `/*play*/` 안 코드가 새지 않았는지 보는 검사(`\.prefabs\b`)에 걸렸다: 펼침 연산자의 점. `Array.from`으로 바꿈.
- `guide physics` 2,500자 상한에 걸려 문구를 두 번 줄였고, 핵심 안내(6,510자 상한)에 걸려 world 줄 문법의 `physics=box2d|rapier`를 `physics=rapier`로 되돌림(2D는 적을 것이 없다).
- 조언자(완료 전 확인) 지적 두 가지를 받아 고침: (1) 브라우저 시험·벤치가 `runTo`를 동기로 돌려 작업자가 뜨기 전에 모든 틱이 끝났다(생성 수만 셌다). 작업자가 `ready`를 보내고 `READY`로 세게 했고, 시험·벤치는 첫 틱 뒤 작업자가 다 뜨기를 기다린다. 첫 브라우저 표는 버리고 다시 쟀다. (2) `physicsOf`가 파싱 실패를 ''로 삼켜 스크립트 컴포넌트가 있는 2D 강체 장면이 백엔드 없이 시작할 수 있었다: 글 판정으로 바꿈. K130의 box2d 힌트도 고침(설치할 것 없음).
- 되돌린 커밋 0. 버린 측정 1(위 브라우저 표).

## 재현

```
export PATH=/opt/node24/bin:$PATH
npm ci --prefix backends/rapier && (cd bench/physbench && npm ci)
git worktree add /tmp/kiln-base 5e16f08
cp -r backends/rapier/node_modules /tmp/kiln-base/backends/rapier/ && cp -r bench/physbench/node_modules /tmp/kiln-base/bench/physbench/
node bench/physbench/backend.ts run --base /tmp/kiln-base --engines kiln-base,kiln,kiln-default,kiln-default-t4,kiln-default-compat --repeats 5 --out r.jsonl
node bench/physbench/backend.ts report r.jsonl
node bench/box2dweb.ts --repeats 5 --out web.json      # 브라우저: 산출물 크기, 시작, 틱
node bench/physbench/backend.ts gate --engines kiln-box2d,kiln-box2d-t4,kiln-default,kiln-default-t4,kiln-default-compat --out g.json && node bench/physbench/backend.ts compare g.json
```
