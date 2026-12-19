# 원장: 2D 기본 물리 = Box2D, 빌드에 싣기 (2026-12-19)

사용자 결정(HANDOFF 결정 목록 4번, 2026-12-19): 2D 장면의 기본 물리 백엔드를 Box2D로 바꾸고 `kiln build`(브라우저·데스크톱)에 싣는다. 물리 품질(서브스텝 4·반복 수)은 그대로(결정 6). 앞선 원장: `docs/EXP-PHYSPIPE-2026-12-18.ko.md`(#273), `docs/PHYS2D30-2026-12-19.ko.md`(#276).

## 1. 무엇이 기본인가 (규칙)

- world 줄에 `physics=`가 없고, 장면에 `rigid`가 있는 엔티티나 `rigid`를 가진 prefab이 있고, 장면이 2D면(`src/scene.ts` `flatScene`: `eye` 없음, z 중력 없음, 강체 말고는 quat 없음, z ≠ 0에 놓인 고정물·강체 없음) → `box2d`. 판정은 `parseScene` 끝에서 한 번, 백엔드를 미리 싣는 `physicsOf(text)`도 같은 판정(`parseScene`)을 쓴다.
- 2D 판정은 `src/flat.ts`가 첫 틱에 쓰는 것과 같은 함수다(그 파일의 `isFlat`을 `flatScene`으로 옮김). 그래서 정적 판정과 실행 중 판정이 어긋나 box2d가 3D 장면을 받는 일은 없다.
- `rigid`가 없는 장면은 그대로 `physics` 없음: `src/sim.ts`의 빠른 길(`!w.physics`)과 에디션(Lite)이 바뀌지 않는다. 예제 해시가 하나도 바뀌지 않은 이유(4절).
- 스크립트가 실행 중에 붙이는 `rigid`는 판정에 들지 않는다(장면 글에 없으면 지금처럼 백엔드 없음, K316).
- 3D 장면에 `rigid`가 있고 `physics=`가 없으면 지금처럼 백엔드 없음(K316, 힌트 "3D 장면은 physics=rapier"). 3D는 #277 결론대로 Rapier를 유지하고, 3D까지 자동으로 Rapier를 켜면 설치가 필요한 패키지(`backends/rapier`)를 묻지 않고 요구하게 되어 이번 범위에서 뺐다.
- 저장(`serialize`)은 정해진 백엔드를 적는다(`physics=box2d`). 상태 글을 다시 읽을 때 판정을 되풀이하지 않게 하려는 것: 강체가 다 사라진 뒤의 상태도 같은 백엔드로 돌아간다.
- 에디션: 기본으로 정해진 box2d는 `physics=box2d` 줄이 아니라 `'rigid'`(Standard)로 이유를 댄다. `box2d`는 Standard 부품(`STANDARD_PARTS`).

**Rapier 2D는 남긴다.** `physics=rapier`를 적은 2D 장면은 지금처럼 Rapier 3D를 평면에 묶어 돈다. 이유: (1) 3D가 같은 패키지를 쓰므로 지우는 데서 줄어드는 코드가 없다(`src/flat.ts`는 Rapier 2D 경로가 쓰지만 box2d의 2D 판정도 그 파일의 훅을 쓴다), (2) 이미 `physics=rapier`를 적은 2D 게임과 시험(`tests/fixtures/flat/room.kiln` 등)이 그대로 돈다, (3) 벤치의 기준선(`kiln`, `kiln-base`)이 Rapier다.

## 2. 빌드에 싣기

- `src/build.ts`: box2d를 거절하던 줄을 지우고 `BACKEND_FILES.box2d = kbox2d.wasm, kbox2d-compat.wasm, LICENSE`, 작업자 스크립트 `worker.js`(index처럼 squeeze). 매니페스트의 wasm·LICENSE 출처는 `box2d@e79427d (Birch-san/box2d, built by backends/box2d/kb/build.sh)`, 라이선스 MIT(Box2D의 LICENSE를 그 커밋에서 받아 `backends/box2d/LICENSE`로 둠).
- 브라우저(`backends/box2d/index.ts`): 교차 출처 격리(`crossOriginIsolated`)면 SIMD·스레드 빌드, 스레드 수 = `min(4, navigator.hardwareConcurrency)`. 아니면 compat(SIMD·스레드 없음). 격리여도 2 GiB 최대 공유 메모리를 못 잡으면(32비트 브라우저) compat으로 내려간다. 작업자는 PAR_MIN(동적 강체 1,000) 이상인 월드가 처음 생길 때 띄운다(작은 게임은 작업자를 하나도 띄우지 않는다). Node도 같은 규칙(전에는 시작할 때 띄움).
- 데스크톱(`src/launcher.cjs`): 응답마다 `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`. 게임 파일은 모두 같은 서버의 것이라 막히는 것이 없고, 창이 격리되어 스레드 빌드가 돈다.
- `kiln serve`(개발 서버)는 헤더를 바꾸지 않았다: compat으로 돈다. 상태는 같고 속도만 다르다.
- GitHub Pages처럼 헤더를 못 정하는 정적 호스트는 compat.

## 3. 관문

| 관문 | 어떻게 | 결과 |
|---|---|---|
| 세 OS 최종 상태 해시 동일 | physgate CI(`backend.ts gate` → `compare`): `kiln-default`, `-t4`, `-compat` 추가, 짝 비교에 default=t4, default=compat, box2d(이름)=default 추가 | (CI) |
| 1·4스레드 해시 동일 | 같은 gate, 이 기계에서도 6개 장면 모두 같음 | 이 기계 통과 |
| 빌드한 페이지 = 헤드리스 | `tests/browser.test.ts` 새 시험: physics 없이 빌드한 2D 게임, 일반 호스트(compat)와 격리 호스트(스레드, 1,000 강체로 작업자가 실제로 돔)에서 90틱 해시 = Node 1스레드. 세 OS CI에서 돈다 | 이 기계 통과 |
| 6개 장면이 Rapier 기본보다 느려지지 않음 | 4절 표 | (4절) |
| 예제 해시 | `node scripts/hashes.ts --check` | (4절) |

## 4. 측정

(측정 뒤 채움)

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
