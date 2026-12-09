# 다른 엔진·오픈소스에서 가져올 것 (담당 모델별)

2026-11-30 클라우드 세션에서 정리했다. 사용자가 준 참고 목록 셋을 이 저장소의 코드와 측정에 대 보고 골랐다. **2026-12-03에 24~43번을 더했다**: 사용자가 준 목록 둘(Godot·Unity·Unreal·Bevy·O3DE의 장점, "Kiln 최적화 구조 18개")과 그 밖의 엔진을 대 본 것이고, 무엇이 이미 있는지는 [`ENGINES-2026-12-03.ko.md`](ENGINES-2026-12-03.ko.md)에 있다.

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
| 3 | **끝(2026-12-03).** 트리거 상자도 격자 색인에 두고 대상마다 색인에 묻는다. 잡고 있는 쌍은 열쇠로 다시 보고, 이벤트는 전과 같은 순서(트리거 id, 대상 id)로 낸다. 모든 장면(예제·fixtures·proof)의 50틱마다 해시가 전과 같다. 잰 값(클라우드 컨테이너 한 번, ms/틱, 전 → 후): 트리거 1만 + 대상 1 2.26 → 0.35, 움직이는 대상 4천 + 움직이는 트리거 400 631 → 2.2(`bench/crowd.ts`의 `coins`·`swarm`). 남은 것: 색인 상자가 지금 상자와 같은지 매 틱 전부 본다. **트리거 공간 분할 + 틱당 할당 줄이기**: 고체용 격자 색인을 트리거에도 쓰고, `query` 결과를 캐시한다. **2026-12-03 확인: 쿼리 캐시와 틱당 할당 0은 됐다(`src/sim.ts`의 `ask`·`find`, `tests/alloc.test.ts`). 트리거 분할이 남았다.** 26과 한 묶음 | **fable** | `src/sim.ts`, `src/world.ts` | Spatial Partitioning, Flecs의 캐시된 쿼리(MIT, 생각만) | 트리거가 매 틱 `트리거 × 대상`을 전부 본다(`src/sim.ts`의 트리거 루프). `HANDOFF.md` (7)의 (가)~(바)와 같은 작업이고, `examples/HASHES`가 한 줄도 안 바뀌는 것이 검사 |
| 4 | **끝(2026-12-03, `src/solve.ts`).** (가) 버튼: 장면 시작에 있는 버튼 가운데 누르면 뜻이 있는 것(`action`, 장면이 기다리는 이벤트, 스크립트)을 선택지에 넣고 답에 `TICK NAME tap` 줄로 낸다(문을 여는 레버 장면: 전 실패 3,268상태 → 114상태로 풀림). (나) 3D 시간 예산: 시계 방식은 앞 방식이 안 쓴 시간을 뒤 방식이 쓰고 시계를 선택지 고리 안에서도 본다(예산 2,000ms가 2,008 → 2,001ms에 끝남). `rounds: N`은 방식마다 N, 2N, 4N… 상태로 돌아 기계 속도와 무관하다(Standard level3: 21,325상태 약 15.7초 → 3,642상태 1.85초, 같은 답). (다) `tune`: 필드 하나의 값을 범위에서 찾아 expect가 다 통과하는(또는 `solve`가 푸는) 구간에서 양쪽 여유가 가장 큰 값을 준다(`ball.vel.x` 0..20 → 12.43, 통과 구간 10.18..14.68, 실행 32회). 길 찾기 격자는 윤곽(`round`, `poly`, 돌린 것)을 상자가 아니라 실제 겹침으로 칠한다(notch 5,882 → 299상태, island3d 8,519 → 134). 예제 34개 중 33개가 풀리고 합계 시간은 기존 31개에서 5,579 → 4,827ms(한 번 잼). 그 뒤 같은 날(Opus 세션): 답이 `at`·`count` 줄도 지키고(alley의 todo가 시험이 됨), 가파른 경사의 입구를 걷고(steep3d 125상태), 스스로 이루어지는 목표를 끌지 않아 `turnstile`이 20만 상태 실패 → 356상태, 스크립트가 나중에 버튼으로 만든 것도 누른다(tap-late: 24,685상태 실패 → 922상태; 시작에 있던 이름만, `test`도 스크립트가 있는 장면에서는 그런 tap을 받는다). 예제 34개가 다 풀린다(합계 6.5초, 한 번 잼). 남은 것: 새 이름으로 만든 버튼, `tune`은 필드 하나·타일 맵이 만든 개체 제외. **`solve` 확장**: 버튼 누르기, 3D 시간 예산, `tune`(장면 숫자 찾기) | **fable** | `src/solve.ts` | Glacier Automated Playtesting / 직접 | 이미 계획(`PLAN-NEXT.ko.md` C). 대기열의 `--step` 결함 먼저 |
| 5 | **끝(2026-11-30, `fuzz`).** **시드 무작위 입력 시험**: 정한 시드로 입력 수백 개를 헤드리스로 돌려 오류·멈춤·`expect` 위반을 보고 | **opus**(명령). 시뮬레이션 API는 있는 그대로 쓴다 | `src/commands.ts`, `src/cli.ts`, `tests/` | Automated Playtesting | 결정론과 헤드리스 덕에 싸고, 재현 입력이 그대로 남는다 |
| 24 | **끝(2026-12-03).** `kiln profile SCENE [INPUT] [--ticks N] [--trace FILE]`(MCP 도구에도): 틱의 단계마다 시간과 개수를 몇 줄로 내고 `--trace`는 Chrome Trace Event JSON을 쓴다. 단계 표시는 `/*play*/` 안이라 빌드된 게임에 없고, 켜고 끈 해시가 틱마다 같다(`tests/profile.test.ts`). 브라우저: 플레이어 State 칸에 프레임이 틱·그리기·GPU(어댑터가 `timestamp-query`를 줄 때)로 나뉘어 나오고, `kiln.stats()`와 `kiln.assets()`(받은 파일마다 바이트·시간)가 같은 값을 시험에 준다(`tests/frames.test.ts`). 확인 안 한 것: 실제 GPU에서 GPU 시계가 드는 값(소프트웨어 WebGPU에서만 봤다). **프로파일러 `profile`**: 틱의 단계마다(입력, `ctrl`, 스크립트 `pre`, 중력, 이동·스윕, 물리 동기화·스텝, 회전, 트리거, 스크립트 `post`, `tally`) 시간과 개수(개체, 고체, 색인 재생성, 트리거 쌍 비교, 할당)를 잰다. 에이전트에게는 몇 줄 요약, 사람에게는 Chrome Trace Event JSON(Perfetto에서 연다). 브라우저 쪽: 프레임을 시뮬레이션·그리기·GPU(`timestamp-query`가 있으면)로 나누고, 에셋마다 받은 바이트·시간 | 나눔: **fable**(`src/sim.ts`의 단계 경계 훅, `src/rigid.ts`·`src/physics.ts`의 동기화·스텝, `web/gpu.ts`의 GPU 시간) / **opus**(명령 `src/commands.ts`·`src/cli.ts`·`src/mcp.ts`, `web/player.ts`, 시험) | 위 | Unreal Insights, Tracy / Chrome Trace Event 형식(생각만, 직접 쓴다) | 점수판 Profiler 행 none. 24~43의 "재는 법"이 모두 이것으로 잰다. 지금 벤치 다섯(`bench/`)은 틱·프레임 전체 시간이고 단계별은 물리 솔버 몫뿐. 검사: 켜고 끈 해시가 같고, 껐을 때 틱당 할당이 0(`tests/alloc.test.ts`) |
| 25 | **끝(2026-12-03).** `solve`: 계획의 방식들을 `worker_threads`에서 돌리고(`src/worker.ts` `solveInThreads`) `solvePick`이 계획 순서에서 앞선 성공을 고른다. 버려진 방식은 멈추거나 시작하지 않는다. 명령의 기본은 `rounds: 2000`(시계 방식은 `--rounds 0`)이라 스레드 1과 N의 입력이 글자까지 같다(`tests/threads.test.ts`: 1·2·4 스레드가 `solve`와 같다). Standard level3: 시계 방식 15.9초 → 약 2초, 같은 입력(3,642상태). 시계 방식에 스레드를 쓰면 오히려 느렸다(1스레드 12.1초, 3스레드 45.4초: 방식마다 시계를 통째로 받는다). 작은 장면은 스레드 이득이 없다(스레드 시작에 0.1~0.3초; arena3d 0.24 → 0.29초). 기본 스레드 수는 쉬는 코어 수까지다. `fuzz`: 실행을 스레드에 나눠 주고 실행 순서로 합친다(1·2·3 스레드의 글이 같다). 600회 roll3d 10.1 → 4.2초, 100회는 이득 없음이라 기본은 100회당 스레드 하나. `test DIR`은 나누지 않았다(34장면 1.3초, 나눠도 같다). `solve`·`fuzz`의 기본 예산은 60 → 45초(60초 도구 시계 안에 재생 검증이 들어가게). 잰 조건: 4코어 클라우드 컨테이너, 다른 에이전트가 도는 중(부하 3.6~4.1). 한가한 기계에서는 재지 않았다. **도구를 여러 스레드로**: `solve`는 지금 차례로 해 보는 설정(3D 걷기의 20 → 10 → 5틱 등)을 `worker_threads`에서 나란히 돌리고, **먼저 끝난 것이 아니라 정한 순서에서 앞선 성공**을 답으로 고른다(스레드 수와 무관하게 같은 답). `fuzz runs=N`과 `test DIR`은 나눠 돌린다 | 나눔: **fable**(`src/solve.ts`: 설정을 따로 돌릴 수 있게, 예산을 시간이 아닌 상태 수로도) / **opus**(`src/worker.ts`·`src/commands.ts`의 일꾼 풀, `src/fuzz.ts`, 시험) | 위 | Unity Jobs, Jolt 작업 시스템(생각만) | 2026-12-02 실측에서 H1 세 번 모두 기본 60초 `solve`가 60초 도구 시계에 잘렸고, 앞 측정의 H1 한 번은 `solve`에 469초를 썼다(`proof/compare/REMEASURE-2026-12-02.md`). Standard level3 풀이 16초. 검사: 스레드 1과 N의 답이 입력 글자까지 같다 |
| 26 | **끝(2026-12-03).** 둘째 축은 장면이 더 넓은 쪽(y나 z)으로 고르고, 색인은 틱을 넘겨 두며 움직인 고체만 칸을 옮긴다(안 움직이는 것과 움직이는 것을 목록으로 가르지 않고 상자를 비교한다). 결과는 id 순으로 돌려줘서 색인 구조와 무관하다. 해시 불변. 잰 값(같은 조건, ms/틱): 안 움직이는 고체 1만 + 발판 1 2.95 → 0.43, 3D 바닥 + 기둥 1천 + body 4천 4.16 → 2.01(`statics`·`floor3d`, `bench/CROWD.md`). **격자 색인을 3D와 움직이는 고체에 맞게**: (가) 칸을 나누는 두 축을 장면에서 고른다(3D 바닥 장면은 x·z). (나) 안 움직이는 고체(`vel`·`push` 없음)의 색인은 구성요소가 붙거나 떨어질 때만 다시 만들고, 움직이는 고체는 작은 목록으로 따로 본다. 3번과 한 묶음 | **fable** | `src/sim.ts`, `src/nav.ts` | Spatial Partitioning, Dirty Flag | `buildIndex`·`cellKey`가 x·y만 쓴다: `plane=xz` 장면은 x가 같은 고체가 z와 무관하게 한 칸에 모인다. `solidIndex`는 상자가 하나라도 움직이면 전체를 다시 만든다(움직이는 발판 하나로 매 틱). 검사: `examples/HASHES` 불변. 24로 `bench/crowd.ts`에 3D 장면과 "안 움직이는 고체 1만 + 발판 1" 장면을 더해 전후 |
| 27 | **끝(2026-12-03; (나)는 WebGPU만).** 상자마다 시야 절두체 6면과 비교해 밖이면 빼고, 해의 그림자 상자 밖이기도 하면 그림자 패스에서도 뺀다(두 렌더러; 돌린 상자는 감싸는 공으로, `clip` 모델과 빛은 거르지 않는다). 기준 이미지 30장과 11장면 × 카메라 6 × 렌더러 2 = 132장이 컬링을 켜고 끈 채 바이트까지 같다. 타일 상자는 맵이 바뀔 때만 다시 만든다. 잰 값(`bench/DRAW3D.md`, 10,310상자 평면도, 클라우드 컨테이너 소프트웨어 GPU, 2회): WebGL2 draw 21.3·20.4 → 1.3·1.0ms, WebGPU 한 프레임 517·608 → 279·243ms, 올리는 양 824,800 → 42,000바이트. level3(75상자)는 차이가 잡히지 않는다. (나) 그 뒤 같은 날: 개체마다 상자를 두고 바뀐 숫자만 고치며, 바뀐 것이 없고 카메라·해 행렬도 같으면 WebGPU는 인스턴스를 다시 만들거나 올리지 않는다(`bench/draw3d.ts --frames 30`, 같은 조건 한 번: 페이지 스레드 0.7 → 0.2ms, 모두 그릴 때 1.3 → 0.2ms, 올리는 양 42,000·824,800 → 0바이트; 3D 빌드 +1,634바이트). 남은 것: WebGL2는 매 프레임 올린다, 하나라도 움직이면 전부 다시 올린다, 실제 GPU에서 재지 않았다. **3D 그리기의 CPU 줄이기**: (가) 절두체 컬링: 인스턴스마다 경계 상자를 시야 절두체와, 그림자 패스는 빛이 닿는 범위와 비교. (나) 안 움직이는 인스턴스는 버퍼에 한 번 올리고 바뀐 것만 다시. (다) 프레임마다 새로 만드는 `Map`·배열을 다시 쓴다 | **fable** | `web/gpu.ts`, `web/view3.ts`, `web/mesh.ts` | Godot RenderingServer 컬링, three.js 인스턴스 컬링(생각만) | 지금 매 프레임 모든 물체를 그림자·본 패스에 다 그리고 인스턴스 버퍼 전체를 다시 올린다(`web/gpu.ts`의 `render`). 검사: 기준 이미지 그대로(컬링이 화소를 바꾸면 안 된다). 24의 브라우저 프레임 시간으로 level3와 큰 상자 장면 전후. Standard 증명 게임 기준 PC 측정(`proof/standard/PLAN.ko.md`)과 같이 |
| 28 | **끝(2026-12-03).** 플레이어의 프레임 고리가 틱 사이 비율(`acc / dt`)로 그린다: 3D는 `view3.draw`에 넘기고, 2D는 플레이어가 개체마다 앞 틱의 자리와 z회전을 두고 섞는다(2D 카메라도 섞인 자리를 따른다; 새 개체, 다른 월드, 뒤로 간 틱, 먼 이동, `pin`은 안 섞는다). `seek`·`runTo`·`shot`·`reset`·`look`은 틱 그대로 그린다. 시험 `tests/frames.test.ts`: 손으로 놓은 중간·4분의 3 자리와 그림이 바이트까지 같다(2D, WebGPU, WebGL2). 확인 안 한 것: 사람 눈에 어떻게 보이는지, 2D 입자(안 섞는다). `view3.draw(world, eye, along)`이 자리, `rot`·`quat`, 빛, 카메라 대상, eye의 `turn`을 앞 틱과 섞는다. 섞지 않는 것: 새 개체, 다른 월드, 뒤로 간 틱, 한 틱에 축당 (크기 + 1유닛)보다 먼 이동, 90도 넘는 `turn`. `along`이 없으면 틱 그대로라 `look`과 기준 이미지는 그대로다. 벽에 당겨지는 카메라는 즉시 들어오고 약 0.2초에 걸쳐 나간다(틱 사이 프레임에서만). 한계: `clip` 자세는 틱 단위, `reset:`은 거리로만 구분, 틱 사이 프레임은 최대 한 틱 늦다. **그리기 보간**: 앞 틱과 이번 틱 사이를 남은 누적 시간의 비율로 섞어 그린다(자리, `rot`, `quat`). 순간 이동(`load:`, `reset:`, 새로 생긴 개체, 한 틱에 칸보다 먼 이동)은 섞지 않는다. 그리기만 바꾼다(해시 무관). `look`과 기준 이미지는 정확한 틱으로 그린다 | 나눔: **opus**(`web/player.ts`: 앞 틱 자리 보관과 비율, 2D) / **fable**(`web/view3.ts`, 3D) | 위 | Glenn Fiedler "Fix Your Timestep", Godot 4의 physics interpolation | 플레이어는 마지막 틱의 상태를 그린다(`web/player.ts`의 프레임 루프). 화면이 틱보다 빠르면 같은 그림이 되풀이된다(끊김 정도는 재지 않았다). 검사: 브라우저 시험(비율 0.5에서 두 틱의 가운데, 순간 이동은 안 섞음), 기준 이미지 불변 |
| 44 | **끝(2026-12-03, 6곳 모두 `find`로, 해시 불변, 속도 변화는 `bench/physics.ts`에서 잡음 안이라 안 보임).** **`src/rigid.ts`의 틱마다 캐시 없는 `w.query` 6번을 `ask`로**(109, 185, 196, 276, 281, 291줄) | **fable** | `src/rigid.ts`, (시험: `tests/alloc.test.ts`는 opus) | 내부 코드 대조 | `docs/BORROW-CANDIDATES-2026-12-03.ko.md` 1절 a. `tests/alloc.test.ts`의 장면 목록에 물리 장면이 없어 이 경로는 검사되지 않는다. 검사: `examples/HASHES` 불변. 물리 장면을 `alloc` 시험에 더하는 것은 opus(**2026-12-05에 더했다**: `tumble3d`, 틱당 약 19,000바이트 → V8이 최적화한 뒤 17) |
| 45 | **끝(2026-12-03, 기준 이미지 불변, 프레임 시간은 미측정). 키는 `World.version`이 아니라 `tiles`·`pos` 필드 비교: 버전은 필드 쓰기를 세지 않아 낡은 타일을 그릴 수 있다.** **안 바뀌는 타일의 `Box3`를 매 프레임 다시 만들지 않기**(`web/view3.ts`) | **fable** | `web/view3.ts` | Bevy 렌더 추출의 작은 판(캐시는 그리기 쪽에만, `World.version` 키) | level3은 인스턴스 약 69개 중 57개가 타일. 검사: 기준 이미지 불변 |
| 46 | **끝(2026-12-04, f7688d5). 프레임 고리만 `keep`을 넘기고, 렌더러에 줄 값(상자, 캔버스 크기·DPR, 눈·당김·안개, 시야, 하늘, 빛, 새 메시)이 그대로면 렌더러를 부르지 않는다: 틱이 아니라 그릴 값으로 비교해 멈춘 동안 패널로 바꾼 값·드래그·틱 사이 움직임은 그린다. 이 컨테이너(소프트웨어 렌더링)에서 arena3d 멈춤 2초: WebGL2 clear 132~148 → 0, WebGPU submit 121 → 0. WebGL2는 상자를 인스턴스로 그리고 바뀐 프레임에만 올린다(200×200 평면도 정지 프레임 23,064 → 0바이트, GL 호출 1,909 → 7). 기준 이미지·12개 3D 예제 `kiln.shot` 바이트 동일. 실제 GPU·144Hz는 미측정.** **틱이 안 돌거나 멈춘 동안 3D `draw()`를 건너뛰기** | **opus**(`web/player.ts`) + fable(`web/view3.ts`) | `web/player.ts:462~470` | 28(보간)과 한 설계 | 144Hz에서 같은 그림을 2~3번 계산. 28을 넣으면 의미가 바뀌므로 같이 설계. 검사: 기준 이미지 불변, 보간 시험 |
| 47 | **끝(2026-12-04, 3401279). `probe.check`(`/*play*/` 안, 빌드된 게임엔 없음): 매 틱 모든 `ask`의 답, 고체·트리거 색인, `rigid.ts`의 `seen`과 잠든 몸 거울을 새로 계산한 것과 비교하고 첫 차이에서 틱과 함께 던진다. 모든 예제·fixtures·audit 장면이 켜고 끈 해시가 같고, 켠 채 전체 시험에서 낡은 캐시 0. `synctest`가 이것을 켜고 돌며 다르면 K164(4da6a02).** **캐시 검증 모드**: 켜면 매 틱 `find` 캐시·`solidIndex`·강체 거울을 처음부터 다시 계산해 비교하고 다르면 오류. 끄면 0 비용 | **fable**(`src/sim.ts`, `src/rigid.ts`) + opus(시험) | 위 | OpenTTD desync 문서의 cache validation | 3·26·29 최적화의 안전망(해시만으로는 캐시 오류를 늦게 본다). 검사: 모든 `examples/`에서 통과 |
| 48 | **끝(2026-12-04, 338ca8c). `kiln synctest SCENE [INPUT] [--rewind N] [--ticks N]`(MCP 도구에도): 매 틱 저장, N틱(기본 4, 1~30) 되감아 다시 돌려 상태 글·사건 비교, 다르면 K163과 개체별 차이. 마지막에 저장 없이 한 번 더 돌려 해시가 같아야 한다. 찾은 구멍: 스냅숏이 `w.origin`(reset:이 돌아갈 장면)을 안 담았다(roll3d가 tick 0에서 실패) → 담는다, 예제 해시 불변. 모든 예제가 전체 입력에서 rewind 1·4·8·30 통과(기본값으로 34개 약 9초).** **SyncTest**: 매 틱 저장 → N틱(2~8) 되감기 → 같은 입력으로 다시 돌려 틱마다 해시 비교, 다르면 그 틱에서 멈춘다 | **fable**(저장·복원) + opus(`src/commands.ts`·`src/cli.ts` 명령, 시험) | 위 | GGRS의 SyncTest(MIT/Apache-2.0, 생각만) | 세 OS 해시와 달리 **한 기계 안에서** 저장·복원 누락과 숨은 상태를 잡는다. 검사: 모든 `examples/` 통과 |
| 49 | **끝(2026-12-04, 3401279): `turnOf`·`jointDesc`·`sync`의 사원수 정규화를 `Math.sqrt(x*x+…)`로. 해시 불변.** **판정 끝(2026-12-03): `src/rigid.ts` 83·180의 `Math.hypot`과 24줄 `turnOf`의 `** 2` 넷은 상태에 닿는다(`src/round.ts:671`의 `cos`·`sin`은 3D 뷰용이라 아님). 남은 일: `Math.sqrt(x*x+…)`·`x * x`로 바꾸기(99줄 주석이 이미 그 규칙), 해시가 바뀌는지 확인.** **엔진 간 달라지는 수학 점검**: `src/rigid.ts:79·176`의 `Math.hypot`, `src/round.ts:671`의 `Math.cos`가 상태·해시에 닿는지 | **fable** | `src/rigid.ts`, `src/round.ts` | Box2D 결정론 글 | `ci.yml`이 Node 24·26뿐이라 Safari·Firefox의 JS 엔진 차이는 못 잡는다. 닿으면 `src/fx.ts`의 고정소수점 표나 `Math.sqrt`로. 검사: 세 OS 해시 |
| 50 | **끝(2026-12-03).** **`scripts/agentcost.ts`가 thinking 비율을 보여 준다** | 아무 모델(`scripts/`) | `scripts/agentcost.ts`, `tests/agentcost.test.ts`(opus) | 결과 줄의 `usage.output_tokens_details.thinking_tokens` | 봉인 실행 15개를 직접 집계하니 출력의 31~73%가 thinking(S2는 69~73%, 가격의 약 34%로 추정) |
| 51 | **끝(2026-12-03, `guide script` 1,172 → 2,409자, 상한 2,500 안: 여유 91자. 절감 효과는 미측정).** **`guide script`에 관용구 4~5개**(상태기계, 풀링, 눌림 감지, 고정소수점 변환, 겹침·난수) | **opus**(`src/guide.ts`) | `src/guide.ts` | 봉인 실행 로그 | S1·S2·S4가 쓰는 코드 바이트의 70~80%가 스크립트이고 되풀이되는 패턴이 이것들. 검사: `ctxbudget`, 예가 실제로 돈다 |

44~51은 2026-12-03 `BORROW-CANDIDATES-2026-12-03.ko.md` 1절의 "지금"에서 왔다. 그 문서가 근거와 원자료의 전문이다.

## 측정한 뒤 정한다

| # | 일 | 담당 | 정하는 측정 | 측정 담당 |
|---|---|---|---|---|
| 6 | **선언형 상태 기계**(행동 계층): 상태마다 `pace`·`nav`·속도, 사건·시간·거리로 넘어감. 행동 트리가 아니라 상태 기계(텍스트로 짧고 상태가 해시에 들어간다) | **fable** (`src/world.ts`, `src/rules.ts`, `src/scene.ts`, `src/solve.ts`) | H1·H3 보관 게임의 스크립트를 줄 단위로 적 행동 / 게임 규칙 / 물리 조정 / 기타로 나눈다. 적 행동이 큰 덩어리면 넣고 작으면 넣지 않는다 | **아무 모델**(`proof/compare/`, 읽기만) |
| 7 | **디버그 겹층**: 충돌 상자, 트리거 영역, 길찾기 경로, 속도를 `look`·`play`에 겹쳐 그린다. 2026-12-03 더함: `play` 패널에 사건·트리거 겹침·타이머를 틱 축에 늘어놓은 시간 막대(Unreal Rewind Debugger) | 나눔: **opus**(`src/look.ts`, `web/player.ts`, `web/inspect.ts`, 2D와 시간 막대) / **fable**(`web/gpu.ts`, `web/view3.ts`, 3D) | 1번 뒤 H3를 다시 돌려 `look` 호출 수(지금 12~19번)가 줄어드는지 | 아무 모델 |
| 29 | **바뀐 것만 보기**: (가) 쉬는 이동체(속도 0, 땅에 있음, 발밑 색인이 그대로)는 이동 질의를 건너뛴다(Factorio의 쉬는 개체, Box2D의 잠). 결과 해시는 같아야 한다. (나) 스크립트가 쓴 구성요소를 표시해(Bevy `Changed<T>`) 강체 동기화가 그것만 거울과 비교 | **fable** (`src/sim.ts`, `src/world.ts`, `src/api.ts`, `src/rigid.ts`) | 24로 `fall` 10만 개체(77.8ms, `bench/CROWD.md`)의 단계별 시간과, 잠든 강체 2000개에서 남은 1.7ms 중 비교의 몫(`docs/OPTIMIZE-2026-11-29.md` 4절). (나)는 스크립트가 객체를 직접 고치므로 표시하는 방법(프록시는 느리다)의 비용을 먼저 잰다 | 아무 모델(`bench/`) |
| 30 | **기본 동작 더하기**(Construct·GameMaker의 behaviors를 후보 목록으로): Kiln에 없는 것 중 한쪽 발판(Jump-thru), 화면 감싸기(Wrap), 흔들림(Sine), 각도 직진(Bullet), 겨냥(Turret), 시야(Line of sight) | **fable** (`src/world.ts`, `src/sim.ts`, `src/lint.ts`) | 6번과 같은 측정(보관 게임 스크립트를 줄 단위로 나눔)에서 이 동작들이 차지하는 바이트. 큰 것만 넣는다(`timer`·`when`·`reset:`를 넣을 때와 같은 기준, `PRETEST-RESULT.ko.md`) | 아무 모델(`proof/compare/`, 읽기만) |
| 31 | **자동 타일**: `tiles`의 칸 그림을 이웃 8칸으로 고른다(16장·47장 규칙). 에이전트가 `#`만 써도 벽 모서리·이음이 맞게 그려진다. 그리기만 바꾼다 | 나눔: **fable**(`src/world.ts`의 `tiles` 필드, `web/view3.ts` 3D) / **opus**(`web/player.ts` 2D) | 사람 화면 판정(H1~H3)에서 "보기에 나쁘다"가 실패 이유로 나오는지. Godot TileSet 지형, LDtk 자동 층, Tiled Wang 세트를 참고(생각만) | 사용자 판정 뒤, 아무 모델 |
| 32 | **`follow REF dx dy dz`**: 다른 개체에 붙어 다닌다(칼, 횃불의 빛, 머리 위 막대). 트리 없이 구성요소 하나이고 상태라 해시에 들어간다 | **fable** (`src/world.ts`, `src/sim.ts`) | 보관 게임 스크립트에서 "A의 자리를 B에 복사"하는 줄의 바이트. Flecs `ChildOf`, Construct `Pin`, Godot 자식 노드 참고(`docs/GODOT-NOTES.md` 12번: 트리는 안 한다) | 아무 모델 |
| 33 | **장면 사이 공유 프리팹 파일**: 장면이 다른 `.kiln`의 `prefab` 블록을 읽는다. 개체는 여전히 평평하고 오류는 그 파일의 `파일:줄`. `map`·`build`·세션 다이제스트가 그 파일을 의존성으로 안다 | 나눔: **fable**(`src/scene.ts`) / **opus**(`src/gamemap.ts`, `src/build.ts`, `src/session.ts`, `src/guide.ts`, 시험) | Standard 증명 게임은 `prefab gem`을 세 레벨에 복사했고 세 레벨 모두에 똑같은 줄이 46줄이다(빈 줄 빼고 345줄 중). 보관 게임들에서 장면 사이에 되풀이된 바이트와, 그것이 에이전트 출력 토큰(가격의 45~53%)에서 차지하는 몫. Godot PackedScene·Resource, Unity 프리팹 에셋 참고. 20번(중첩·변형)보다 먼저 | 아무 모델 |
| 34 | **2D 안 바뀌는 타일 층 캐시**: 바뀌지 않는 `tiles`를 화면 밖 캔버스에 한 번 그려 두고 통째로 그린다 | **opus** (`web/player.ts`) | 200×200 타일 장면의 2D 그리기 시간(24의 브라우저 쪽). Lite 증명 게임은 이미 60fps(`proof/lite/FPS.md`)라 큰 맵에서 느릴 때만. 기준 이미지가 허용 오차 안인지(지금 칸을 0.5px 겹쳐 그린다) | 아무 모델(`bench/`) |
| 35 | **다음 장면 미리 받기**: `load:FILE`은 장면 글에 적혀 있으니, 플레이 중에 그 장면 글과 에셋을 미리 받는다(Defold 컬렉션 프록시의 작은 판) | **opus** (`web/player.ts`) | `load:` 사건부터 다음 장면 첫 프레임까지의 시간(`bench/start.ts`를 늘린다). 짧으면 안 한다 | 아무 모델 |
| 52 | **`fuzz` 확장**: 실패 입력 자동 축소(ddmin), 임의 틱에 `save`→`load`를 끼우는 퍼저, 구성요소별 부분 해시(`before`가 어느 구성요소가 처음 달랐는지 말함) | **opus**(`src/fuzz.ts`, `src/before.ts`) + fable(구성요소별 해시를 내는 곳) | 순서: 47·48 뒤. 숨은 상태가 실제로 나온 뒤에 가치가 커진다 | 아무 모델 |
| 53 | **필수 구성요소 선언**(`requires: [pos, box]`와 기본값, 하나를 붙이면 필요한 것이 붙음, Bevy `#[require]`) | **fable**(`src/world.ts`, `src/lint.ts`) | 보관 게임에서 되풀이되는 구성요소 묶음의 바이트(에이전트 출력 토큰 몫) | 아무 모델(`proof/compare/`, 읽기만) |
| 54 | **스크립트가 쓰는 흔한 패턴을 헬퍼·컴포넌트로**: `w.pressed(action)`, 평범한 숫자로 쓰는 setter, `k.overlap`, `k.hash`, 상태 전환·풀·스크롤 월드 | **fable**(`src/world.ts`, `src/api.ts`, `src/rules.ts`) + opus(`src/guide.ts`) | 15개 로그의 스크립트를 패턴으로 분류해 바이트가 큰 것만(H3는 컴포넌트로 풀려 스크립트 0이고 가장 쌌다). 6·30번과 같은 측정 | 아무 모델 |
| 55 | **에이전트 도구의 턴 수 줄이기**: 수정 뒤 자동 검사 훅(`kiln new`가 사용자 게임 폴더에 쓰는 설정), `.mcp.json`의 `alwaysLoad`, `guide`에 여러 주제, `apply`에 `then`, 레시피 복사 | **opus**(`src/new.ts`, `src/commands.ts`, `src/mcp.ts`, `src/guide.ts`) | 실제 `kiln new` 세션에서 첫 호출 전 도구 검색 턴이 생기는지, 훅이 "Edit 다음 run" 두 턴을 한 턴으로 줄이는지(봉인 실행 로그에서는 안 보였다: 추정) | 아무 모델 |
| 56 | **effort low·Haiku 측정**: 같은 봉인 명세를 `--models sonnet:low`·`haiku:medium`으로 3회씩 | 아무 모델(`scripts/agentrun.ts`) | 기록된 모든 측정이 effort medium이다. **에이전트 실행이라 사용자가 측정 예산을 정한 뒤**(`PLAN-NEXT.ko.md` "사용자가 정할 것") | 아무 모델 |
| 57 | **번들 글꼴 + MSDF 글자**: OS 글꼴(`fillText`)이 아니라 번들한 글꼴의 거리장 아틀라스로. 세 OS 기준 이미지가 같아진다 | **opus**(`web/player.ts`) + fable(`web/gpu.ts`) | `images.yml`의 세 OS 결과에서 글자 때문에 실제로 차이가 나는지 | 아무 모델 |
| 58 | **`look`·`run` 답 줄이기**: 개체 중심 확대, 3D low에 평면도 동봉, `run` 답을 이전과의 차이로, 오류의 `fix:` 줄 | **opus**(`src/look.ts`, `src/commands.ts`) | 에이전트가 `look`에서 직접 `detail=full`을 골랐다(S2 2는 6번 중 5번). 이미지는 가격의 1.4%라 이득이 작을 수 있다. `fix:`는 실패 호출 수(실행당 2~8)가 줄어드는지 | 아무 모델 |

26·27·3번에는 2026-12-03 코드 대조가 더 있다(`BORROW-CANDIDATES-2026-12-03.ko.md`): 26은 `cellKey`가 x·y만 쓰고 상자 하나가 움직이면 전체를 다시 만드는 것이 맞지만 **BVH는 이 엔진에 없고** 격자뿐이다. 27은 `writeBuffer`가 쓴 인스턴스 수만큼만 올린다(`web/gpu.ts:355`)라 낭비는 안 바뀐 것을 다시 올리는 쪽. 3은 "트리거×대상 전부"가 `#태그` 대상일 때만이다.

## Standard 게이트 (증명 게임: 다른 도구의 glTF 캐릭터, 조명, 밀리는 상자, 쫓는 적)

| # | 일 | 담당 | 파일 | 가져올 곳 | 확인할 것 |
|---|---|---|---|---|---|
| 8 | **환경광(IBL)** (2026-12-08: `scripts/envmap.ts` 사전 필터, `web/gpu.ts` `env`, 톤 매핑 PBR Neutral) | **fable**(셰이더) + 아무 모델(사전 필터 스크립트) | `web/gpu.ts`, `scripts/` | RE Engine·Decima / Khronos glTF-Sample-Viewer 셰이더, glTF-IBL-Sampler | 둘의 라이선스 원본(미러에서는 Apache-2.0) |
| 9 | **애니메이션 블렌딩 + 2본 IK** | 나눔: **opus**(자세 계산이 `web/gltf.ts`에 있다) / **fable**(`clip` 구성요소와 장면 문법, `src/world.ts`·`src/scene.ts`) | 위 | RE Engine / ozz-animation(MIT) 설계: 로컬 공간에서 섞고 그 뒤에 IK | 분량이 작아 직접 짠다 |
| 10 | **클러스터드 라이팅, 점광원·캐스케이드 그림자** | **fable** | `web/gpu.ts` | id Tech / three.js ClusteredLighting(MIT) | toji 샘플은 라이선스 미확인이라 읽기만 |
| 11 | **내비메시와 서로 피하기** | **fable** | `src/nav.ts`, `backends/recast/` | RAGE / recast-navigation-js(MIT, WASM, Crowd) | 원본 Recast 라이선스(zlib로 알려짐), 세 OS 해시 |
| 12 | **보류(2026-12-08, 잰 결과).** `kiln profile`로 crowd 두 장면을 재니 틱의 92~99%가 `move` 단계였다. drift의 느린 곳은 저장 방식이 아니라 `p[P[a]]`처럼 목록에서 읽은 이름으로 값을 읽고 쓰는 것이었다: 같은 고리를 이름으로 풀어 쓰니 7.0 → 1.5ms, Int32Array 열은 2.0ms(작은 시험). 그렇게 고쳐 drift 4.7~5.1 → 2.4~3.4ms/틱(세 번씩, 해시 같음). fall에서 열이 줄일 수 있는 것은 pos·vel·box·body 읽고 쓰기뿐이고 그 상한이 13ms 중 0.6~1.2ms(5~9%)였다. 그것도 뜨거운 고리를 배열을 직접 읽게 고쳐야 얻는다. 객체 대신 배열을 보는 객체를 주면 `net.ts`의 되돌리기와 `solve.ts`의 상태 복사(`{...d}`, `Object.assign`)가 빈 객체를 복사하고, 스크립트가 쓴 소수는 잘려 해시가 바뀐다. 그래서 열 저장은 하지 않았다. fall의 나머지는 충돌 질의(`blockers`·`gather`)다. **2026-12-09 다시 잼(PR #119)**: fall 10만에서 질의 자체(`blockers`·`gather`를 바닥 하나만 보는 식으로 바꿔 봄)는 12.8ms 중 약 1.8ms, 축 고리 전체는 약 6.4ms였고, 같은 객체를 도는 fall 전용 최소 고리는 3.0ms였다. 남은 시간은 메모리가 아니라 일반 경로의 부담(V8 인라인 예산: `--max-inlined-bytecode-size-cumulative=2000`이면 9.8ms)이다. 질의마다 살펴본 후보는 1.3개 이하로 격자는 낭비가 없다. 고친 것: `part`를 나눗셈 대신 1/hz 곱과 표로(fall 13.0 → 12.5ms), 탄 것을 이동자마다 기억(lifts 2만 13.1 → 8.9ms), 축 이름 읽기·멈춤 속도 미리 계산(floor3d 3%). 해 보고 버린 것: 이동자마다 넓은 질의 한 번(fall 20~30% 느려짐), 격자를 Map 대신 열린 주소 표로(floor3d 3%, 모든 게임 +929바이트), 더 작은 `part`(9% 느려짐), `blockers`에서 타일 떼기·`nextDrift` 도장(변화 없음). 열 저장의 근거는 새로 나오지 않았다. **아키타입 ECS**(10만 개체) | **fable** | `src/world.ts` | Frostbite·Unity DOTS / Flecs(MIT) 설계 | 3번 뒤. `bench/CROWD.md` 기준. 2026-12-03: 24로 어느 단계가 느린지 먼저 보고, `pos`·`vel`·`box`의 열 배열(Int32Array)부터. 스크립트가 받는 구성요소 객체의 모양은 지킨다 |
| 36 | **타일 벽 합치기와 칸 가시성**: (가) `plane=xz` 타일의 이웃한 같은 칠의 벽 칸을 큰 상자 몇 개로 합친다(탐욕 합치기, Kiln판 HLOD). (나) 카메라 칸에서 타일 격자로 광선을 던져 안 보이는 덩어리는 그리지 않는다(Kiln판 오클루전). 그리기만 바꾼다 | **fable** | `web/view3.ts`, `web/mesh.ts`, `web/gpu.ts` | Unreal HLOD, 마인크래프트식 탐욕 메시, 포털·PVS(생각만) | 27 뒤. level3·`crypt3d`의 인스턴스 수와 프레임 시간(24). 기준 이미지가 허용 오차 안 |
| 37 | **WebGPU 렌더 번들**: 안 움직이는 그리기 명령을 `GPURenderBundle`에 한 번 기록해 다시 쓴다. 새 파이프라인 종류가 생기면 불러오는 동안 `createRenderPipelineAsync`로 만든다 | **fable** | `web/gpu.ts` | Babylon.js 스냅샷 렌더링(생각만) | 27의 (나) 뒤, 24에서 명령 기록이 프레임의 큰 몫일 때 |

## 나중

| # | 일 | 담당 | 언제 |
|---|---|---|---|
| 13 | 두 번째 물리 백엔드: Jolt(3D, MIT), Box2D v3(2D 강체, MIT) | **fable** (`backends/`, `src/physics.ts`, `src/rigid.ts`) | 강체 목표(10,000개)를 다시 잡을 때. Jolt는 WASM을 `CROSS_PLATFORM_DETERMINISTIC`으로 직접 빌드해야 할 수 있고, Box2D WASM이 네이티브와 같은지는 아무도 재지 않았다 |
| 14 | 파괴: 미리 쪼갠 조각, 지지 그래프, 끊어지는 조인트 | **fable**(`src/rigid.ts`, 백엔드) + 아무 모델(조각 생성 스크립트) | 13 근처. NVIDIA Blast는 라이선스 미확인이라 생각만 |
| 15 | 높이맵 지형: 고정소수점 높이 충돌 + 클립맵 그리기 | **fable** (`src/sim.ts`, `web/gpu.ts`) | 오픈월드 증명 게임이 생길 때. Hoppe의 GPU 클립맵, bevy-clipmap(MIT) 참고 |
| 16 | `.tscn` → `.kiln` 가져오기(2D 단순 장면) | **opus** (새 파일. `--check`가 통과하도록 경로를 opus에 등록) | 외부 사람 사용자를 모을 때. 첫 시험은 `bench/godot/maze.tscn` |
| 17 | 무거운 에셋 파이프라인: 오프라인 LOD(meshoptimizer, MIT), 텍스처 압축 | 아무 모델(`scripts/`) + **opus**(`src/build.ts`) | Ultra. 내용 기준 증분(`docs/EDITIONS.md`). Lite의 "빌드 단계 없음"은 지킨다. **2026-12-08 오프라인 LOD 넣음**: `sky lod=N`(N픽셀 오차). `src/lod.ts`가 Node에서 QEM 단순화(경계 고정, 이음매는 이음매를 따라서만, 뒤집힘·두 면 붙임 금지)로 1/2·1/4·1/8 단계를 만들고 원본 꼭짓점 번호만 `.lod`에 담는다(rock.glb 121KB → .lod 52KB). `play`·`look`은 요청 때 만들고 `build`가 써 넣는다. 고르기는 CPU, `cull=1`이면 계산 패스(같은 식, 같은 그림). 내용 기준 디스크 캐시는 아직 없음(서버 메모리만). **2026-12-08 텍스처 압축 넣음**: `sky vram=1`. `src/vram.ts`가 Node에서 BC1/BC3(주축 끝점 + 최소제곱 한 번)와 ETC2 RGB8/RGBA8(ETC1 블록, EAC 알파)로, 밉맵은 색 이미지면 선형 빛에서 만든다. 노멀맵·4배수가 아닌 크기·8비트 PNG가 아닌 것은 그대로. `build`가 `.bc`·`.etc2`를 둘 다 쓰고 렌더러는 GPU가 가진 쪽을 받는다. 렌더러·3D 보기의 코드는 `/*vram*/` 표시로 이 부분을 쓰는 게임에만 실린다. KTX2/Basis 읽기는 43 |
| 18 | AI LOD, 업데이트 빈도 조절 | **fable** | AI 시스템이 틱 시간을 차지한다는 측정(아무 모델, `bench/`)이 나올 때. 규칙 4번 |
| 19 | 애니메이션 LOD | **opus**(`web/gltf.ts`의 자세 계산) | 몇 캐릭터까지 버티는지 잰 뒤. Ultra 목표는 100캐릭터 |
| 20 | 중첩 프리팹·변형 | **fable** (`src/scene.ts`) | 실제 게임에서 장면 중복이 비용으로 잡힐 때. 장면 사이의 중복은 33이 먼저 잰다 |
| 21 | 사람용 레벨 에디터 | **opus** (`web/`) | 외부 사람 사용자가 생길 때. 1번(실행 중 편집 + 장면 쓰기) 위에 얹는다 |
| 22 | 월드 스트리밍 | **fable** | Ultra. 장면 64개 한도(K132)와 같이 다시 본다 |
| 23 | **끝(2026-11-30).** 모델 하나 미리보기(`look model.glb`) | **opus** (`src/look.ts`) | 여유가 있을 때 |
| 38 | GPU 컬링: 계산 셰이더가 인스턴스를 거르고 `drawIndirect`로 그린다 | **fable** (`web/gpu.ts`) | 인스턴스가 수만이고 27의 CPU 컬링이 프레임의 큰 몫일 때. `indirect-first-instance`는 선택 기능이라 없을 때의 길도 둔다. **2026-12-08 넣음**: `sky cull=1`, 쓰는 게임에만 실리는 부분 `cull`(`web/cull.ts`). 메시 목록 시작은 정점 버퍼 오프셋으로 잡아 그 선택 기능이 필요 없다. 순서를 지키는 세 단계(세기·합·놓기)라 그림이 CPU 컬링과 픽셀까지 같다 |
| 39 | 틱 안 병렬 시뮬레이션: 읽기만 하는 단계(겹침 찾기 등)를 나눠 돌리고 id 순으로 합친다 | **fable** (`src/sim.ts`) | 12 뒤, 24에서 그 단계가 크다고 나올 때. 웹에서 `SharedArrayBuffer`는 교차 출처 격리(COOP/COEP 머리글)가 있어야 하는데 GitHub Pages는 머리글을 정할 수 없다 |
| 40 | 렌더 그래프: 패스와 임시 텍스처를 그래프로 (2026-12-08: `web/graph.ts` `plan`, `web/gpu.ts`가 씀) | **fable** (`web/gpu.ts`) | IBL(8)·캐스케이드(10)·후처리로 패스가 넷을 넘을 때. Frostbite FrameGraph 참고 |
| 41 | **했다(2026-12-08, N6)**. 재생 리로드: `play`가 게임 폴더를 지켜보다 파일이 바뀌면 처음부터 기록한 입력을 새 코드로 다시 돌려 같은 틱에서 잇고, 앞 판과 처음 달라진 틱을 말한다(`before`가 이미 하는 일) | **opus** (`src/serve.ts`, `web/player.ts`) | 21과 같이: 사람이 `play`를 쓰기 시작할 때. Bevy 핫 리로드를 결정론으로 바꾼 것 |
| 42 | 패키지: `use` 스크립트·구성요소·안내문 주제·예제를 한 폴더에 버전과 함께 | **opus** (`src/commands.ts`, `src/new.ts`, `src/guide.ts`) + **fable**(스크립트 구성요소의 주제) | 외부 사용자가 생길 때. 점수판 "Assets and plug-ins made by others". Bevy Plugin, Unity 패키지, O3DE Gem 참고 |
| 43 | 압축 에셋 읽기: KTX2/Basis 텍스처, glTF `EXT_meshopt_compression` | **opus** (`web/gltf.ts`) + 선택형 디코더(`backends/`식, 코어 의존성 0을 지킨다) | 17과 같이 **2026-12-08 meshopt 읽기 넣음**: `web/meshopt.ts`(의존성 없음, 명세의 비트스트림에서 직접 씀)가 ATTRIBUTES(0xA0 v0, KHR이면 0xA1 v1)·TRIANGLES(0xE1)·INDICES(0xD1)와 필터 NONE·OCTAHEDRAL·QUATERNION·EXPONENTIAL(KHR이면 COLOR)을 푼다. 모르는 머리·판·필터는 오류. `KHR_meshopt_compression` 이름도 읽는다. fallback 버퍼는 가져오지 않는다. `gltf.ts`가 그런 모델에서만 `import('./meshopt.ts')`하고, `build`는 모델의 `extensionsUsed`에 있을 때만 부분 `meshopt`(meshopt.js 7,883바이트, gzip 3,250)를 싣는다. 리더 안의 코드는 `/*meshopt*/` 표시라 다른 게임은 0바이트 늘었다. 시험용 `examples/rock.meshopt.glb`(52KB)와 `tests/meshopt.json`은 공식 인코더(npm meshoptimizer 1.2.0, 저장소 밖 설치)로 `scripts/meshopt.ts`가 만든다. KTX2/Basis는 아직 |

동적 GI(Lumen급), GPU 구동 컬링(Nanite급)은 외장 GPU 기계가 생길 때까지 손대지 않는다. Bevy의 미트렛 렌더러는 64비트 아토믹을 써서 WebGPU에서 돌지 않는다.

## 넣지 않는 것

| 기술 | 이유 |
|---|---|
| Visual Scripting | 텍스트 우선·에이전트 우선과 반대 방향. 같은 목적(코드 없이 규칙)은 장면 줄(`when`, `timer`, `reset:`)로 하고 있다 |
| Data-driven Design, ECS를 "새로" 도입 | 이미 엔진의 구조다(텍스트 장면, `defineComponent`) |
| 사건 중심 AI를 기능으로 | `trigger`·`when`·`timer`·`tally`가 이미 사건으로 움직인다. 내부의 매 틱 조회를 줄이는 것만 3번에 들어간다 |
| 엔진 수준 절차적 생성 | 에이전트가 레벨을 텍스트로 바로 쓴다. 결정론적 `rand()`·`world seed`가 있어서 생성한 레벨을 `solve`로 확인하는 것은 지금 스크립트로도 된다 |
| Cpp2IL, GDRE식 복원 | Kiln 빌드는 장면 원문과 타입만 벗긴 JS를 싣는다. 되살릴 것이 없다 |
| 개체 번호를 다시 쓰는 풀(Object Pooling) | 반복이 오름차순 id라 번호를 다시 쓰면 순서와 해시가 바뀐다. 틱당 할당은 이미 0이다. 그리기 쪽 할당만 27에서 |
| Burst식 네이티브·WASM 컴파일 | 빌드 단계 없음과 충돌하고 스크립트 API를 바꿔야 한다. 같은 효과는 V8 위의 열 배열(12)로 먼저 잰다 |
| 임포트 캐시(O3DE Asset Processor, Godot `.import`) | 텍스트 diff에 안 보이는 상태가 장면 곁에 생긴다(`docs/GODOT-NOTES.md` 3절) |
| 화면 안팎으로 정하는 업데이트 LOD(Godot `VisibleOnScreenEnabler` 등) | 받는 규칙 4 |
| Unreal식 HLOD(대리 메시 굽기)와 World Partition | 넓은 월드 목표가 없다(Ultra 삭제). 필요한 부분은 36 || 틱 안 병렬 시뮬레이션을 지금 | 39 참고. 결정론과 충돌하고 웹 배포(GitHub Pages는 COOP/COEP 머리글을 못 정함)도 막힌다. 도구 병렬(25)과는 별개 |
| TAA | 이전 프레임을 쓰므로 `look`의 정확 틱 이미지가 재현되지 않는다. MSAA가 이미 있다 |
| `World.query`를 가장 작은 집합부터 검사 | 틱 안은 이미 캐시된 `find`다. 손볼 곳은 `MOVERS('pos','vel')` 한 줄뿐 |
| ~~clustered lighting을 지금(10)~~ | ~~32개 제한은 사실이지만 현재 장면은 광원 4개 이하라 병목이 아니다~~ 2026-12-08 `ROADMAP.md` "Standard GPU" 순서대로 넣었다: `sky lamps=N`, 쓰는 게임에만 실리는 부분 `cluster`(`web/cluster.ts`) |
| 에이전트에게 "생각을 덜 하라"는 프롬프트, 컨텍스트 편집, 서브에이전트로 시각 검증 분리, PNG 팔레트화 | Sonnet 5.5 문서가 불안정하다고 명시, 평균 문맥(약 48k)이 편집 시작점(100k)에 못 미침, 이미지는 가격의 1.4%이고 비용은 바이트가 아니라 픽셀 조각 수 |

## 담당별 요약

- **opus**: 1(주도), 2, 5, 7(2D·`look`·시간 막대), 9(자세 계산), 16, 17(`build`), 19, 21, 23, 24(명령·플레이어), 25(일꾼 풀), 28(플레이어·2D), 31(2D), 33(지도·빌드·세션), 34, 35, 41, 42, 43, 46(플레이어), 47·48(명령·시험), 51, 52, 54(안내문), 55, 57(2D), 58
- **fable**: 3, 4, 6, 7(3D), 8(셰이더), 9(구성요소), 10, 11, 12, 13, 14, 15, 18, 20, 22, 24(틱 훅·GPU 시간), 25(`solve`), 26, 27, 28(3D), 29, 30, 31(구성요소·3D), 32, 33(장면 읽기), 36, 37, 38, 39, 40, 42(주제), 44, 45, 46(3D), 47, 48(저장·복원), 49, 52(구성요소별 해시), 53, 54, 57(3D). 대기열의 `src/solve.ts` `--step` 결함이 4번보다 먼저다
- **아무 모델**: 6·7의 측정, 8의 사전 필터 스크립트, 14의 조각 생성, 17의 오프라인 도구, 18의 측정, 29~35의 측정, 위 라이선스 확인, 50(`scripts/agentcost.ts`), 56, 52~58의 측정
- **순서(2026-12-03)**: 24 → 25 → 3+26 → 27·28. 이유는 `docs/ENGINES-2026-12-03.ko.md` 5절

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
