# 물리 백엔드 6개 장면 비교 보고서 (2026-12-18)

원장: [`docs/EXP-PHYSBACKEND-2026-12-18.ko.md`](EXP-PHYSBACKEND-2026-12-18.ko.md)(장면·기준·해석은 측정 전에 거기 적었다). 원자료: `bench/physbench/results/backend-2026-12-18*.jsonl`. 모든 수치는 잰 값이고 추정이 아니다.

## 답

1. **Box2D v3 WASM(`box2d3-wasm` 7.0.1)만 관문과 승리 기준을 넘는다.** 세 OS 해시 일치, 1스레드 = 4스레드 해시 일치, 6개 장면 모두 p95가 지금 Kiln보다 11.9~25.8배 빠르다(다시 잰 값 15.1~22.9배). 큰 피라미드 p95 3.61 ms(목표 6 ms 이하).
2. **Rapier 2D 결정론은 승리 기준에서 떨어진다**: 2.7~4.6배. 세 OS 해시는 같지만 JS 빌드에는 4스레드 스텝이 없다.
3. **그러나 백엔드만 갈아 끼우면 게임 틱은 10배가 안 된다.** Kiln 틱에서 백엔드를 뺀 Kiln 층(동기화·고정소수점 거울·`src/flat.ts`)의 p95만으로 다섯 장면에서 10배 예산을 넘고 spinner는 경계다. 10배를 얻으려면 강체 층도 새로 지어야 한다. 이것은 구조 교체라 서준이 정할 일로 원장 "서준 결정" 1에 올렸고, 교체 PR은 만들지 않았다.

## 장면과 후보

| # | 장면 | 몸체 | 잰 스텝 | 잠들기 |
|---|---|---:|---:|---|
| 1 | pyramid (`large_pyramid` 바닥 100) | 5,051 | 499 | off |
| 2 | many_pyramids | 22,001 | 199 | off |
| 3 | smash | 9,601 | 299 | on |
| 4 | spinner | 6,078 | 499 | on |
| 5 | tumbler | 2,027 | 749 | on |
| 6 | small-e100 (작은 피라미드 세계 100개) | 5,600 | 99 | off |

- **kiln**: main `1b12931`의 Kiln 강체(Rapier 3D 결정론 0.21.0 + `src/flat.ts`), Kiln `step` 전체. smash·spinner·tumbler는 Kiln 이식이 근사다(`docs/PHYSBENCH-2026-12-17.ko.md`, 같은 장면이 아님).
- **rapier-det**: `@dimforge/rapier2d-deterministic-compat` 0.21.0, 1스레드.
- **box2d-wasm-t1 / t4**: `box2d3-wasm` 7.0.1 deluxe(Box2D main 1b7aa84, v3.3 개발판), `b2CreateThreadedWorld` + `TaskSystem(4)`이 t4.
- **box2d-native**: Box2D v3.2.0 C, 참고 행(브라우저에서 못 돌아 교체 후보가 아님).

기계: Intel Xeon 2.30 GHz 4코어 클라우드 VM, Linux 6.18.44 x64, Node 24.22.3, 부하 평균 중앙값 1.05. 반복 5번, 매번 새 프로세스, 반복 → 장면 → 엔진 순으로 섞음.

## p95 틱 시간 (ms, 다섯 프로세스 p95의 중앙값 [최소–최대], 괄호는 Kiln p95 / 이 값)

| 장면 | kiln | rapier-det | box2d-wasm-t1 | box2d-wasm-t4 | box2d-native |
|---|---:|---:|---:|---:|---:|
| pyramid | 70.5 [63.6–73.5] | 15.5 (4.6×) | **3.61** [3.41–3.87] (19.5×) | 3.89 (18.1×) | 3.36 (21.0×) |
| many_pyramids | 301 [253–313] | 81.1 (3.7×) | **11.6** [10.7–16.2] (25.8×) | 15.4 (19.5×) | 8.90 (33.8×) |
| smash | 147 [140–162] | 54.5 (2.7×) | **10.8** [9.68–13.8] (13.7×) | 10.7 (13.8×) | 8.30 (17.8×) |
| spinner | 125 [112–137] | 39.5 (3.2×) | **10.5** [9.67–12.7] (11.9×) | 12.2 (10.2×) | 10.4 (11.9×) |
| tumbler | 33.1 [24.6–37.1] | 8.95 (3.7×) | **1.99** [1.85–2.21] (16.6×) | 1.96 (16.9×) | 1.65 (20.1×) |
| small-e100 | 57.2 [56.3–64.8] | 16.6 (3.4×) | **3.73** [3.33–3.90] (15.3×) | 3.99 (14.3×) | 2.43 (23.6×) |

전체 표(범위 포함): `bench/physbench/results/backend-2026-12-18.md`.

**승리 기준(6개 모두 ≥ 10×)**: rapier-det 아니오, box2d-wasm-t1 예, box2d-wasm-t4 예(spinner 10.2×로 경계). 가장 좁은 곳은 spinner(11.9×).

**4스레드는 빠르지 않다**: Box2D WASM t4는 t1과 같거나 느리다(many_pyramids 15.4 대 11.6). 일은 실제로 풀에 간다(마지막 스텝 Box2D 계수기: t1 작업 3·대기열 0, t4 작업 12·대기열 9). WASM 스레드 풀의 비용이 이득보다 크다고 보지만 원인은 재지 않았다.

## 관문: 해시

**세 OS** (GitHub Actions `physgate` 실행 50237898316, ubuntu-latest·macos-latest·windows-latest, 장면마다 마지막 상태 해시)

| 후보 | 6개 장면 세 OS 일치 | 1스레드 = 4스레드 |
|---|---|---|
| box2d-wasm | 6/6 | 6/6 (세 OS 모두) |
| rapier-det | 6/6 | 4스레드 실행 수단 없음 |

같은 기계 다섯 프로세스 사이: 다섯 엔진 모두 장면마다 해시 하나. 다시 잰 세 번도 같은 해시.

참고: spinner는 Box2D 네이티브(v3.2)와 WASM(v3.3 개발판)의 해시가 다르다. 5스텝까지는 같고 20스텝에서 갈라진다: 이식은 정확하고 버전 차이다. 다른 다섯 장면은 두 빌드가 같은 해시다.

## 백엔드만 바꾸면: Kiln 층

Kiln 틱 = Rapier 3D 스텝 + Kiln 층. 백엔드를 바꿔도 Kiln 층은 남는다. 세 번 잰 p95(장면별 중앙값):

| 장면 | Kiln 틱 p95 | Rapier 3D 스텝 p95 | Kiln 층 p95 | 10배 예산(Kiln p95 / 10) | 층 > 예산 |
|---|---:|---:|---:|---:|---|
| pyramid | 64.1 | 54.7 | 10.2 | 7.05 | 예 |
| many_pyramids | 249 | 202 | 47.9 | 30.1 | 예 |
| smash | 141 | 124 | 19.3 | 14.7 | 예 |
| spinner | 115 | 103 | 12.6 | 12.5 | 경계 |
| tumbler | 31.3 | 27.4 | 4.01 | 3.31 | 예 |
| small-e100 | 60.8 | 45.5 | 15.8 | 5.72 | 예 |

틱은 층보다 짧을 수 없으므로, 층이 지금 그대로면 이 예산 안에 들지 못한다. 피라미드 프로파일 한 번(`node --cpu-prof`, 200스텝)에서 층 약 2.2 s 중 평면 되돌리기 `src/flat.ts fix`가 약 0.54 s(약 4분의 1)였다. 2D 백엔드면 이 몫은 없어지겠지만 나머지만으로도 피라미드 예산을 넘을 것으로 본다(재지 않았다).

## 다시 돌리기 (재현 명령)

```
export PATH=/opt/node24/bin:$PATH
bash bench/physbench/setup.sh                       # Box2D v3.2 빌드, Rapier·box2d3-wasm 설치
npm ci --prefix backends/rapier                      # Kiln의 Rapier 3D
# 1) 시간: 6장면 × 5엔진 × 5번 (이 기계 약 22분) → 표
node bench/physbench/backend.ts run --repeats 5 --out b.jsonl
node bench/physbench/backend.ts report b.jsonl
# 2) Kiln 층 (약 9분)
node bench/physbench/backend.ts layer --repeats 3 --out l.jsonl
node bench/physbench/backend.ts layerreport l.jsonl b.jsonl
# 3) 해시 관문: 각 OS에서 gate, 한 곳에서 compare (CI: .github/workflows/physgate.yml)
node bench/physbench/backend.ts gate --out gate-$(uname).json
node bench/physbench/backend.ts compare gate-*.json
# 이 보고서의 표를 원자료에서 그대로 다시 만들기
node bench/physbench/backend.ts report bench/physbench/results/backend-2026-12-18.jsonl
node bench/physbench/backend.ts layerreport bench/physbench/results/backend-layer-2026-12-18.jsonl bench/physbench/results/backend-2026-12-18.jsonl
```

**재현 확인(2026-12-18, 같은 컨테이너, 첫 측정이 끝나고 약 10분 뒤)**: 1)을 `--repeats 3`으로 다시 돌렸다(`results/backend-2026-12-18-repro.md`). 판정은 같다: box2d-wasm-t1 15.1~22.9×(6개 모두 ≥ 10×), rapier-det 3.2~4.5×. 피라미드 p95 kiln 68.6 / rapier-det 15.1 / box2d-wasm-t1 3.08 ms. 해시는 첫 측정과 장면·엔진마다 같았다. 시간은 VM이라 수 % ~ 15 % 움직인다: 같은 숫자는 원자료의 `report`가 정확히 다시 낸다.

## 한계

- 한 기계(공유일 수 있는 클라우드 VM)의 시간이다. 세 OS는 해시만 쟀고 시간은 재지 않았다.
- Kiln의 smash·spinner·tumbler는 근사 이식이라 그 세 장면의 배수는 같은 일의 비교가 아니다. Kiln 2D는 몸체를 재우지 않는다(잠들기 on 장면에서 Kiln이 손해).
- Box2D WASM 빌드는 세계 128개가 한도다(`bench/physbench/BLOCKED.md`). Kiln의 탐색이 세계를 많이 만들면 걸린다.
- p95는 프로세스 하나 안의 스텝별 시간이다. 첫 스텝은 재지 않았다(Kiln은 첫 스텝에 몸체를 만든다).

## 만든 것과 내보낼 자신

만든 것 **M = 7**, 지금 내보낼(main에 병합할) 자신이 있는 것 **N = 6**. 저장소 밖 공개는 하지 않는다.

| # | 만든 것 | 자신 | 이유 |
|---|---|---|---|
| 1 | 실험 원장 `docs/EXP-PHYSBACKEND-2026-12-18.ko.md` | 예 | 측정 전 기준을 먼저 적었고 결과를 덧붙임 |
| 2 | 이 보고서 | 예 | 표는 원자료에서 명령으로 다시 나옴, 다시 잰 판정 같음 |
| 3 | `bench/physbench/backend.ts`(run·report·gate·compare·layer·layerreport) | 예 | 실제로 세 번 돌림, CI에서 세 OS로 돎 |
| 4 | `box2d-wasm.ts`의 `--threads K`와 spinner 이식 | 예 | spinner가 네이티브와 5스텝까지 같은 해시, 4스레드는 계수기로 확인 |
| 5 | `.github/workflows/physgate.yml` | 예 | 한 번 통과(세 OS), `bench/physbench/**`를 고친 PR에서만 돎 |
| 6 | `kiln.ts --solver-steps` | 예 | 출력 필드만 더함, 플래그 없으면 동작 같음 |
| 7 | `IMPOSSIBLE.md` 항목 초안 "물리 백엔드만 바꿔서 게임 틱 10배"(원장 4절) | 아니오 | 결론(층 > 예산)은 잰 값이지만 "평면 되돌리기 약 4분의 1"은 프로파일 한 번뿐이고, 이기는 백엔드가 있는데 실패 목록에 넣을지는 서준 결정 1에 달림. 그래서 `IMPOSSIBLE.md`에는 넣지 않고 원장에만 둠 |
