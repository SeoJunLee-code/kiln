# 다른 엔진·오픈소스에서 가져올 것 (담당 모델별)

2026-11-30 클라우드 세션에서 정리했다. 사용자가 준 참고 목록 셋을 이 저장소의 코드와 측정에 대 보고 골랐다.

- 리버싱·모딩 도구: FModel, UE4SS, AssetRipper, Cpp2IL, GDRE Tools
- 엔진 일곱: Unreal(렌더링·에디터·월드 관리), RAGE(오픈월드 시뮬레이션), Decima(환경 렌더링·지형), Frostbite(대규모 시스템·파괴), id Tech(GPU 최적화), Godot(모듈식 구조), RE Engine(캐릭터·환경 렌더링)
- AI 최적화 여섯(AI LOD, 업데이트 빈도 조절, 사건 중심 AI, 공간 분할, 행동 계층, 애니메이션 LOD)과 Glacier 제작 도구 열하나

담당은 `.claude/model-routes.json`을 따른다. **fable**은 시뮬레이션·월드·장면·`solve`·물리·백엔드·렌더러, **opus**는 MCP·CLI·플레이어·인스펙터·`look`·`build`·glTF 리더·테스트, 어느 경로에도 없는 파일(`docs/`, `bench/`, `proof/`, `hashes.ts`·`images.ts` 말고 `scripts/`)은 **아무 모델**이다. 한 일에 두 쪽 파일이 섞이면 "나눔"으로 적고 각자 몫을 적었다.

## 받는 규칙

1. **코어(`src/`, `web/`)에 남의 코드를 넣지 않는다**(`THIRD-PARTY.md`). 외부 라이브러리는 Rapier처럼 `backends/NAME`의 선택형 백엔드로, 버전 고정, 쓰는 게임만 싣는다.
2. **게임 상태를 바꾸는 것(물리, 길찾기, AI)은 세 OS에서 같은 해시가 나와야 받는다.** 그리기만 하는 것(조명, LOD, 지형 그림, 애니메이션 자세)은 이 제약이 없다.
3. 라이선스: MIT·Apache-2.0·zlib·BSD만. GPL은 받지 않는다. Unreal 소스는 열람 조건이 붙어 있어 구조·동작·수치만 참고한다. RAGE·Decima·Frostbite·최신 id Tech·RE Engine·Glacier는 비공개라 발표 자료의 생각만 가져온다.
4. **카메라 거리로 시뮬레이션을 바꾸지 않는다.** 카메라는 그리기용이고 2인 대전에서는 플레이어마다 다르다. 거리로 무엇을 정하려면 시뮬레이션 상태(예: 주인공 개체와의 거리)로 정하고, 빈도를 줄이는 것은 `tick`과 개체 번호로만 정하며 장면에 적는다(엔진이 몰래 켜지 않는다).

## 지금

| # | 일 | 담당 | 파일 | 출처(아이디어 / 구현) | 근거 |
|---|---|---|---|---|---|
| 1 | **끝(2026-11-30, `set`·`save`·`watch NAME`, 플레이어 패널).** **실행 중 값 보기·고치기**: 틱에서 멈추고, 개체 값을 읽고 고치고, 이어서 돌리고, 원하면 장면 파일에 쓴다 | 나눔: **opus 주도**. fable은 `World`·`api.ts`에 새 진입점이 필요할 때만 | `src/mcp.ts`, `src/worker.ts`, `src/commands.ts`, `web/inspect.ts`, `web/player.ts` / (`src/api.ts`, `src/world.ts`) | UE4SS 실행 중 편집, Unreal 플레이 중 편집, Glacier Live Editing / 직접 구현(저장·복원과 장면 왕복이 이미 있다) | H3에서 Kiln 턴이 Godot의 2~3배, 값을 읽으려고 실패하는 `expect`를 썼다(`PLAN-NEXT.ko.md`) |
| 2 | **Khronos 끝(2026-11-30, 18개, `tests/gltf-samples/`). Blender는 남음.** **다른 도구가 내보낸 glTF 검증**: Khronos 샘플 중 CC0만, Blender | **opus**. 그려지는 모양이 틀리면 fable(`web/gpu.ts`) | `web/gltf.ts`, `tests/gltf.test.ts`, `examples/ASSETS.md` | FModel·AssetRipper가 뽑는 glTF도 같은 경로 | `HANDOFF.md` "다른 도구의 glTF": Godot 내보내기만 확인, Khronos 미시험. 내려받기 전에 파일·출처·크기를 사용자에게 확인 |
| 3 | **트리거 공간 분할 + 틱당 할당 줄이기**: 고체용 격자 색인을 트리거에도 쓰고, `query` 결과를 캐시한다 | **fable** | `src/sim.ts`, `src/world.ts` | Spatial Partitioning, Flecs의 캐시된 쿼리(MIT, 생각만) | 트리거가 매 틱 `트리거 × 대상`을 전부 본다(`src/sim.ts`의 트리거 루프). `HANDOFF.md` (7)의 (가)~(바)와 같은 작업이고, `examples/HASHES`가 한 줄도 안 바뀌는 것이 검사 |
| 4 | **`solve` 확장**: 버튼 누르기, 3D 시간 예산, `tune`(장면 숫자 찾기) | **fable** | `src/solve.ts` | Glacier Automated Playtesting / 직접 | 이미 계획(`PLAN-NEXT.ko.md` C). 대기열의 `--step` 결함 먼저 |
| 5 | **끝(2026-11-30, `fuzz`).** **시드 무작위 입력 시험**: 정한 시드로 입력 수백 개를 헤드리스로 돌려 오류·멈춤·`expect` 위반을 보고 | **opus**(명령). 시뮬레이션 API는 있는 그대로 쓴다 | `src/commands.ts`, `src/cli.ts`, `tests/` | Automated Playtesting | 결정론과 헤드리스 덕에 싸고, 재현 입력이 그대로 남는다 |

## 측정한 뒤 정한다

| # | 일 | 담당 | 정하는 측정 | 측정 담당 |
|---|---|---|---|---|
| 6 | **선언형 상태 기계**(행동 계층): 상태마다 `pace`·`nav`·속도, 사건·시간·거리로 넘어감. 행동 트리가 아니라 상태 기계(텍스트로 짧고 상태가 해시에 들어간다) | **fable** (`src/world.ts`, `src/rules.ts`, `src/scene.ts`, `src/solve.ts`) | H1·H3 보관 게임의 스크립트를 줄 단위로 적 행동 / 게임 규칙 / 물리 조정 / 기타로 나눈다. 적 행동이 큰 덩어리면 넣고 작으면 넣지 않는다 | **아무 모델**(`proof/compare/`, 읽기만) |
| 7 | **디버그 겹층**: 충돌 상자, 트리거 영역, 길찾기 경로, 속도를 `look`·`play`에 겹쳐 그린다 | 나눔: **opus**(`src/look.ts`, `web/player.ts`, 2D) / **fable**(`web/gpu.ts`, `web/view3.ts`, 3D) | 1번 뒤 H3를 다시 돌려 `look` 호출 수(지금 12~19번)가 줄어드는지 | 아무 모델 |

## Standard 게이트 (증명 게임: 다른 도구의 glTF 캐릭터, 조명, 밀리는 상자, 쫓는 적)

| # | 일 | 담당 | 파일 | 가져올 곳 | 확인할 것 |
|---|---|---|---|---|---|
| 8 | **환경광(IBL)** | **fable**(셰이더) + 아무 모델(사전 필터 스크립트) | `web/gpu.ts`, `scripts/` | RE Engine·Decima / Khronos glTF-Sample-Viewer 셰이더, glTF-IBL-Sampler | 둘의 라이선스 원본(미러에서는 Apache-2.0) |
| 9 | **애니메이션 블렌딩 + 2본 IK** | 나눔: **opus**(자세 계산이 `web/gltf.ts`에 있다) / **fable**(`clip` 구성요소와 장면 문법, `src/world.ts`·`src/scene.ts`) | 위 | RE Engine / ozz-animation(MIT) 설계: 로컬 공간에서 섞고 그 뒤에 IK | 분량이 작아 직접 짠다 |
| 10 | **클러스터드 라이팅, 점광원·캐스케이드 그림자** | **fable** | `web/gpu.ts` | id Tech / three.js ClusteredLighting(MIT) | toji 샘플은 라이선스 미확인이라 읽기만 |
| 11 | **내비메시와 서로 피하기** | **fable** | `src/nav.ts`, `backends/recast/` | RAGE / recast-navigation-js(MIT, WASM, Crowd) | 원본 Recast 라이선스(zlib로 알려짐), 세 OS 해시 |
| 12 | **아키타입 ECS**(10만 개체) | **fable** | `src/world.ts` | Frostbite·Unity DOTS / Flecs(MIT) 설계 | 3번 뒤. `bench/CROWD.md` 기준 |

## 나중

| # | 일 | 담당 | 언제 |
|---|---|---|---|
| 13 | 두 번째 물리 백엔드: Jolt(3D, MIT), Box2D v3(2D 강체, MIT) | **fable** (`backends/`, `src/physics.ts`, `src/rigid.ts`) | 강체 목표(10,000개)를 다시 잡을 때. Jolt는 WASM을 `CROSS_PLATFORM_DETERMINISTIC`으로 직접 빌드해야 할 수 있고, Box2D WASM이 네이티브와 같은지는 아무도 재지 않았다 |
| 14 | 파괴: 미리 쪼갠 조각, 지지 그래프, 끊어지는 조인트 | **fable**(`src/rigid.ts`, 백엔드) + 아무 모델(조각 생성 스크립트) | 13 근처. NVIDIA Blast는 라이선스 미확인이라 생각만 |
| 15 | 높이맵 지형: 고정소수점 높이 충돌 + 클립맵 그리기 | **fable** (`src/sim.ts`, `web/gpu.ts`) | 오픈월드 증명 게임이 생길 때. Hoppe의 GPU 클립맵, bevy-clipmap(MIT) 참고 |
| 16 | `.tscn` → `.kiln` 가져오기(2D 단순 장면) | **opus** (새 파일. `--check`가 통과하도록 경로를 opus에 등록) | 외부 사람 사용자를 모을 때. 첫 시험은 `bench/godot/maze.tscn` |
| 17 | 무거운 에셋 파이프라인: 오프라인 LOD(meshoptimizer, MIT), 텍스처 압축 | 아무 모델(`scripts/`) + **opus**(`src/build.ts`) | Ultra. 내용 기준 증분(`docs/EDITIONS.md`). Lite의 "빌드 단계 없음"은 지킨다 |
| 18 | AI LOD, 업데이트 빈도 조절 | **fable** | AI 시스템이 틱 시간을 차지한다는 측정(아무 모델, `bench/`)이 나올 때. 규칙 4번 |
| 19 | 애니메이션 LOD | **opus**(`web/gltf.ts`의 자세 계산) | 몇 캐릭터까지 버티는지 잰 뒤. Ultra 목표는 100캐릭터 |
| 20 | 중첩 프리팹·변형 | **fable** (`src/scene.ts`) | 실제 게임에서 장면 중복이 비용으로 잡힐 때 |
| 21 | 사람용 레벨 에디터 | **opus** (`web/`) | 외부 사람 사용자가 생길 때. 1번(실행 중 편집 + 장면 쓰기) 위에 얹는다 |
| 22 | 월드 스트리밍 | **fable** | Ultra. 장면 64개 한도(K132)와 같이 다시 본다 |
| 23 | **끝(2026-11-30).** 모델 하나 미리보기(`look model.glb`) | **opus** (`src/look.ts`) | 여유가 있을 때 |

동적 GI(Lumen급), GPU 구동 컬링(Nanite급)은 외장 GPU 기계가 생길 때까지 손대지 않는다. Bevy의 미트렛 렌더러는 64비트 아토믹을 써서 WebGPU에서 돌지 않는다.

## 넣지 않는 것

| 기술 | 이유 |
|---|---|
| Visual Scripting | 텍스트 우선·에이전트 우선과 반대 방향. 같은 목적(코드 없이 규칙)은 장면 줄(`when`, `timer`, `reset:`)로 하고 있다 |
| Data-driven Design, ECS를 "새로" 도입 | 이미 엔진의 구조다(텍스트 장면, `defineComponent`) |
| 사건 중심 AI를 기능으로 | `trigger`·`when`·`timer`·`tally`가 이미 사건으로 움직인다. 내부의 매 틱 조회를 줄이는 것만 3번에 들어간다 |
| 엔진 수준 절차적 생성 | 에이전트가 레벨을 텍스트로 바로 쓴다. 결정론적 `rand()`·`world seed`가 있어서 생성한 레벨을 `solve`로 확인하는 것은 지금 스크립트로도 된다 |
| Cpp2IL, GDRE식 복원 | Kiln 빌드는 장면 원문과 타입만 벗긴 JS를 싣는다. 되살릴 것이 없다 |

## 담당별 요약

- **opus**: 1(주도), 2, 5, 7(2D·`look`), 9(자세 계산), 16, 17(`build`), 19, 21, 23
- **fable**: 3, 4, 6, 7(3D), 8(셰이더), 9(구성요소), 10, 11, 12, 13, 14, 15, 18, 20, 22. 대기열의 `src/solve.ts` `--step` 결함이 4번보다 먼저다
- **아무 모델**: 6·7의 측정, 8의 사전 필터 스크립트, 14의 조각 생성, 17의 오프라인 도구, 18의 측정, 위 라이선스 확인

## 확인하지 않은 것

- ~~라이선스: toji/webgpu-clustered-shading, NVIDIA Blast, glTF-IBL-Sampler와 glTF-Sample-Viewer 원본, Recast 원본.~~ 2026-11-30에 각 저장소의 라이선스 파일을 직접 읽었다(raw.githubusercontent.com):
  - glTF-IBL-Sampler(`LICENSE`), glTF-Sample-Viewer(`LICENSE.md`): Apache-2.0. 8번에 쓸 수 있다(고지 필요).
  - Recast 원본(`recastnavigation/recastnavigation`의 `License.txt`): zlib. recast-navigation-js(`LICENSE`): MIT. 11번에 쓸 수 있다.
  - NVIDIA Blast: 지금은 `NVIDIA-Omniverse/PhysX` 저장소의 `blast/` 안에 있다. 저장소의 `LICENSE.md`가 BSD-3-Clause이고 `blast/`에는 따로 라이선스 파일이 없다. 저장소 전체 라이선스가 덮는다고 읽었지만(확신 중간), 받기 전에 그 폴더의 파일 머리말을 확인한다.
  - toji/webgpu-clustered-shading: `main`·`master`에 `LICENSE`가 없고 README에도 라이선스 말이 없다. 라이선스 없음 = 모든 권리 보유로 보고 읽기만 한다(지금 표대로).
- Jolt npm 배포판이 결정론 옵션으로 빌드됐는지, Box2D WASM이 네이티브와 같은 결과를 내는지.
- 위 후보 중 내려받거나 돌려 본 것은 없다. 검색 결과와 각 프로젝트 문서만 봤다.

## 출처

- Jolt: [release notes](https://jrouwe.github.io/JoltPhysics/md__docs_2_release_notes.html), [npm](https://npmjs.com/package/jolt-physics)
- Box2D: [Determinism (2024)](https://box2d.org/posts/2024/08/determinism/)
- recast-navigation-js: [npm](https://www.npmjs.com/package/recast-navigation)
- meshoptimizer: [npm](https://npmjs.com/package/meshoptimizer)
- Bevy virtual geometry: [0.14](https://jms55.github.io/posts/2024-06-09-virtual-geometry-bevy-0-14), [0.16](https://jms55.github.io/posts/2025-03-27-virtual-geometry-bevy-0-16)
- three.js [ClusteredLighting](https://threejs.org/docs/pages/ClusteredLighting.html), toji [webgpu-clustered-shading](https://github.com/toji/webgpu-clustered-shading)
- NVIDIA Blast: [low-level API](https://docs.nvidia.com/gameworks/content/gameworkslibrary/blast/1.1/api_docs/files/pagellapi.html)
- ozz-animation: [IK](https://guillaumeblanc.github.io/ozz-animation/documentation/ik)
- 클립맵: [GPU Gems 2 2장](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-2-terrain-rendering-using-gpu-based-geometry), [bevy-clipmap](https://docs.rs/crate/bevy-clipmap/1.0.0/source/README.md)
- Khronos: [glTF-IBL-Sampler](https://github.com/KhronosGroup/glTF-IBL-Sampler)
- Flecs: [README](https://cdn.jsdelivr.net/gh/sandermertens/flecs@master/README.md)
- Godot와 Jolt: [Using Jolt Physics](https://docs.godotengine.org/en/stable/tutorials/physics/using_jolt_physics.html)
