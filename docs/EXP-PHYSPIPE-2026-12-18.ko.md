# 실험 원장: 물리 파이프라인 재설계 (결정 A, 2026-12-18)

시작점: PR #271 보고서(`docs/PHYSBACKEND-2026-12-18.ko.md`, `docs/EXP-PHYSBACKEND-2026-12-18.ko.md`). Box2D WASM 자체는
빠르지만 Kiln 쪽 틱 작업(바디 동기화, 고정소수점 변환, 2D 평면 보정)만으로 10배 예산을 넘었다.

## 0. 임무 카드 (사용자 지시, 측정 전에 적음)

- 목표: 물리 엔진 교체가 아니라 물리 처리 파이프라인 전체를 새 구조로 바꿔 Kiln 전체 틱을 줄인다.
- 완료 정의: 결정론 검사(3개 OS, 1·4스레드 해시 동일) 통과 + 6개 장면 모두 Kiln 전체 틱 p95가 현재(main 6c08eca)보다 10배 빠름. 도전 30배.
- 규칙: 단계별로 재고 비율 상위 3개만 고친다(전체 5% 미만 단계는 무시). 3회 반복 중앙값. 잡음(지난 실험 최대 15%)보다 큰 차이만 개선.
- 상한: API $0, 5시간 구간 2개, 12/21(월) 밤까지. 못 넘으면 이 원장과 IMPOSSIBLE.md에 원인을 적고 멈춘다.

## 1. 측정 형식 (효율 감사 틀)

- `scripts/audit.ts`: 작업 단계 한 줄(`begin STAGE` / `end STAGE` → `bench/audit.jsonl`): 시작, 끝, 분, 도구 호출 수, 토큰(이 세션 기록에서), usd.
- `bench/physbench/stages.ts`: 같은 줄 형식으로 틱 단계(`input … rules`, 백엔드 원 스텝 `solver`, 그 둘레 `flatfix`, `rest`)마다 중앙값, p95, 평균, 몫, 그리고 `slow`(가장 느린 10% 틱에서의 평균: p95를 만드는 틱). `--ticks`는 틱마다 상위 세 단계.
- `bench/physbench/backend.ts run --base DIR`: `kiln-base`(DIR의 Kiln, 곧 main)를 기준으로 같은 기계에서 번갈아 잰다. 보고(`report`)는 `kiln-base`가 있으면 그것을 기준으로 배수를 낸다.

## 2. 기준선: 단계별 몫 (main, Rapier, 3회 중앙값, `results/stages-rapier-2026-12-18.jsonl`)

| 장면 | solver | read | flatfix | sync | 나머지 전부 |
|---|---:|---:|---:|---:|---:|
| pyramid | 82.7% | 6.9% | 5.1% | 4.7% | <0.5% |
| many_pyramids | 79.3% | 8.6% | 5.9% | 5.8% | <0.5% |
| smash | 77.7% | 9.4% | 4.8% | 7.3% | <0.6% |
| spinner | 86.8% | 4.9% | 4.1% | 3.6% | <0.5% |
| tumbler | 85.9% | 5.3% | 4.2% | 4.0% | <0.3% |
| small-e100 | 73.3% | 7.8% | 8.0% | 8.1% | <3% |

상위 3개: **solver, read, sync**(flatfix는 sync와 비슷하지만 solver 카드가 함께 없앤다). 그 밖의 단계는 모두 5% 미만이라 손대지 않는 것이 규칙이지만, 상위 셋을 고친 뒤 몫이 바뀌어 5%를 넘은 단계(index, multi-world의 query)만 다음 차례로 다뤘다(카드 4·5).

## 3. 원장 카드

### 카드 1. solver: Rapier 3D + 평면 보정 → Box2D v3 2D 백엔드 (`backends/box2d`, `physics=box2d`)
- 기준선: tick의 73–87%(Rapier 3D 스텝) + flatfix 4–8%.
- 예상 절감: #271 실측 Box2D WASM t1 대 Kiln: 15–30배(스텝만). flatfix는 2D 백엔드에서 0(깊이·z 고정이 필요 없음).
- 구현 비용: 백엔드 약 440줄(바디·관절·캐스트·스냅샷·상태 블록), 2D 전용 검사(3D 장면은 K104), 시험 7개.
- 실측: 아래 4절. 결정론: 같은 기계 1·4스레드·SIMD 없는 빌드 해시 동일(시험), 세 OS는 physgate CI.

### 카드 2. read: 바디마다 read()+뷰 쓰기 → 상태 블록 한 번 읽어 열(column)에 바로 쓰기 (`src/rigid.ts` mirrorPlane)
- 기준선: tick의 4.9–9.4%. 바디마다 백엔드 호출 13값 + 뷰 객체 4개 쓰기.
- 예상 절감: 바디당 호출 0, 잠든 바디는 건너뜀. 3–5배.
- 구현 비용: Box2D `BodyStateBuffer`(스텝 뒤 move event로 한 번에 갱신) + float32 블록 뷰, 반각 쿼터니언은 sqrt·나눗셈만(결정론).
- 실측(단독 실행, tumbler): read 0.31 ms. 아래 4절의 단계 표.

### 카드 3. sync: 매 틱 전체 비교 → 구조가 바뀐 틱에만 다시 훑기 + 열 비교 (`rescan` 도장, syncPlane)
- 기준선: tick의 3.6–8.1%.
- 예상 절감: 구조(누가 어떤 컴포넌트를 가졌나)가 안 바뀐 틱은 BOXES·제거 훑기를 건너뛰고, 2D 바디는 미러가 쓴 7값과 열을 비교만.
- 구현 비용: 도장 = [w.version, changes.n, rigid·poly·quat·rot 테이블 쓰기 수]. 키네마틱 목록 캐시(`movingOf`, 클로저 없이: alloc 시험 353 B/틱 유지).
- 실측: pyramid sync 1.0 → 0.17 ms(단독).

### 카드 4. multi-world: 질의 답과 고체 색인을 월드마다 따로 (`src/sim.ts` find의 swap, `solids`)
- 기준선(카드 1–3 뒤 small-e100 프로파일): `again`(질의 다시 찾기) 자기 시간 10%, move 0.37 ms. 질의(`Ask`)와 색인이 모듈 하나라 100개 월드를 번갈아 돌리면 매 월드·매 틱 다시 계산.
- 예상 절감: small-e100 Kiln 층 10–20%. 한 월드 경로는 그대로(분기 하나).
- 구현 비용: Ask 상태를 월드별로 보관·교환(WeakMap, 할당 없음), 색인은 "돌아온 월드"에만 자기 것.
- 실측: `again` 프로파일 상위에서 사라짐, move 0.37 → 0.12 ms(small-e100, 단독). main의 Rapier 경로도 같은 이득을 받으므로 기준선은 `kiln-base`(main 체크아웃)로 잰다.

### 카드 5. index: 아무도 묻지 않는 틱엔 색인을 갱신하지 않음 (`asksIndex`)
- 기준선: small-e100 index 0.3 ms/틱(5500 바디), 물리 장면에서 색인을 묻는 것은 이동체·떠밀리는 고체·윤곽뿐.
- 예상 절감: 이동체 없는 물리 장면에서 index 단계 ≈ 0.
- 구현 비용: 이동체 한 바퀴 검사. 다음에 물을 때 `current`가 확인(캐시 검사 `probe.check` 그대로).
- 실측: 4절.

### 카드 6. 스레드: 큰 월드만 스레드로 (`PAR_MIN` 1000 동적 바디, 스냅샷으로 옮김)
- 기준선: 4스레드가 큰 월드(many_pyramids 19.0 → 15.3 ms)에선 빠르고 작은 월드 100개(small-e100)에선 느림(9.7 → 10.6 ms).
- 구현 비용: 첫 스텝에 바디가 PAR_MIN 이상이면 스냅샷을 스레드 월드로 복원(정확), id의 world 번호 갱신, 상태 블록 슬롯 순서 유지(바디가 떠난 적 없을 때만).
- 결정론: 1스레드·4스레드·4스레드+PAR_MIN=1 해시 동일(시험).

### 시도했지만 채택 안 함
- Box2D 잠들기 끄기: 중앙값·평균이 나빠지고 p95는 같음 → 켜 둠(Box2D 기본).
- 반올림 매직넘버: 미세 벤치에서 차이가 잡음 안.

## 4. 결과 (main 대비, 같은 기계에서 번갈아, 3회 중앙값의 p95)

공식 값: `bench/physbench/results/pipe-2026-12-18.jsonl`(커밋 df7abbf, 2026-12-18 11:50Z, Xeon 2.1GHz 4코어 VM, Node 24.22).
`kiln-base` = main 6c08eca 체크아웃(Rapier), 각 실행은 새 프로세스, 첫 틱은 재지 않음(#271과 같은 규칙).

| 장면 | 바디 | main p95 ms | box2d 1스레드 | 배수 | box2d 4스레드 | 배수 |
|---|---:|---:|---:|---:|---:|---:|
| pyramid | 5,051 | 118 | 5.36 | **22.1×** | 6.38 | 18.6× |
| many_pyramids | 22,020 | 365 | 16.4 | **22.3×** | 15.5 | 23.5× |
| smash | 9,601 | 185 | 13.3 | **13.9×** | 14.2 | 13.0× |
| spinner | 6,437 | 153 | 13.6 | **11.2×** | 13.2 | 11.7× |
| tumbler | 2,029 | 54.4 | 3.82 | **14.2×** | 3.39 | 16.1× |
| small-e100 | 5,600 | 103 | 9.45 | **10.9×** | 9.60 | 10.7× |

- 완료 정의(6개 장면 모두 10배): 이 실행에서 **충족**(1·4스레드 둘 다). 도전 30배: **못 미침**(최고 22–23배).
- 결정론(이 기계): 장면마다 세 번의 해시가 같고, 1스레드 = 4스레드(표 아래 `report`의 해시 표). 세 OS는 physgate CI.
- 여유가 작은 두 장면: 같은 코드 이전 단계까지 포함한 네 번의 번갈아 실행에서 small-e100은 9.9× / 9.4× / 12.6×(5회) / 10.9×, spinner는 10.6× / 11.4× / 11.1× / 11.2×. 기준(main)의 p95가 실행마다 ±20% 흔들린다(small-e100 70–116 ms). 이 둘은 **잡음 폭 안에서 10배 선 위**다: 10배는 넘었지만 "잡음보다 큰 여유"는 아니다.
- 단계 하네스(`stages.ts`, 마커 비용 포함, 첫 틱 포함, 기준선은 다른 시간대에 잰 것)로는 spinner 9.3×, small-e100 8.1×로 나온다. 공식 판정은 #271과 같은 `backend.ts`(번갈아, 첫 틱 제외)로 한다.

### 단계별 전후 (`stages.ts report stages-rapier… stages-box2d…`, 3회 중앙값, ms/틱)

| 장면 | solver | read | flatfix | sync | index |
|---|---|---|---|---|---|
| pyramid | 63.1 → 3.82 | 4.91 → 0.54 | 3.50 → 0.003 | 3.29 → 0.09 | 0.09 → 0.03 |
| many_pyramids | 245 → 0.01(대부분 잠듦; solver p95 13.6) | 25.2 → 0.13 | 16.9 → 0 | 16.5 → 0.38 | 0.33 → 0.13 |
| smash | 63.7 → 7.25 | 9.15 → 1.02 | 4.30 → 0 | 6.07 → 0.18 | 0.19 → 0.06 |
| spinner | 92.2 → 9.45 | 5.14 → 0.71 | 4.27 → 0 | 3.85 → 0.12 | 0.25 → 0.03 |
| tumbler | 29.7 → 2.45 | 1.64 → 0.26 | 1.33 → 0 | 1.27 → 0.05 | 0.05 → 0.01 |
| small-e100 | 45.2 → 0.33(solver p95 6.5) | 4.78 → 0.17 | 4.68 → 0.03 | 5.06 → 0.25 | 0.38 → 0.14 |

새 틱에서 solver(Box2D 자신)가 61–91%다. 30배에 닿지 못한 원인: Box2D 단독(#271의 box2d-wasm-t1)과 main의 비가 spinner·smash에서 12–15배뿐이라, Kiln 층을 0으로 해도 그 위로 못 간다.

### 감사 기록 (`node scripts/audit.ts report --card physpipe`)

| 단계 | 분 | 도구 호출 | 토큰 입력(캐시 포함) | 토큰 출력 | usd |
|---|---:|---:|---:|---:|---:|
| baseline | 12.8 | 66 | 15.8M | 72.4k | 0 |
| measure(카드 1–6, 실행 네 번) | 123.5 | 190 | 43.7M | 126k | 0 |

## 5. 재현

```
export PATH=/opt/node24/bin:$PATH
npm ci --prefix backends/box2d && npm ci --prefix backends/rapier && (cd bench/physbench && npm ci)
git worktree add /tmp/kiln-base 6c08eca && cp -r backends/rapier/node_modules /tmp/kiln-base/backends/rapier/ && cp -r bench/physbench/node_modules /tmp/kiln-base/bench/physbench/
node bench/physbench/backend.ts run --base /tmp/kiln-base --engines kiln-base,kiln-box2d,kiln-box2d-t4 --repeats 3 --out pipe.jsonl
node bench/physbench/backend.ts report pipe.jsonl
node bench/physbench/stages.ts all --repeats 3 --backend box2d --out after.jsonl
node bench/physbench/stages.ts report bench/physbench/results/stages-rapier-2026-12-18.jsonl after.jsonl
```

## 6. 알려진 한계

- `physics=box2d`는 2D 장면만(3D는 K104). `build`는 아직 싣지 않는다(오류로 알림): 브라우저용 compat 빌드 싣기는 다음 일.
- 4스레드 풀은 Node와 cross-origin-isolated 페이지에서만.
- small-e100의 p95는 시작 직후 틱(JIT 데우기, 첫 접촉)과 100개 월드가 함께 잠드는 틱이 정한다.
- 검증 세션이 찾은 것: physgate에서 macOS만 회전 있는 장면(smash, spinner, tumbler)의 벤치 해시가 달랐다. 원인은 시뮬레이션이 아니라 벤치 해시 함수가 각도를 `Math.atan2`로 만든 것이었다(JS 초월함수는 OS마다 비트가 같지 않다). 해시를 쿼터니언 z·w 그대로 바꾸고, Kiln 자체 상태 해시(`/kiln` 키)도 게이트에 넣고, compare가 불일치면 잡을 실패시키게(`pipefail`) 고쳤다. 뒤로 세 OS 모두 두 해시 같음, 1=4스레드.
- CI가 찾은 것: 월드별 질의 답 보관(`swap`)이 solver가 상태마다 만드는 복사 월드에도 새 보관 칸을 만들어, platformer 데모 solve가 21초→36초(macOS CI에서 90초 예산 초과). 한 번 이상 스텝된 월드에만 보관하고, 새 월드가 질의를 이어받으면 밀려난 월드의 보관 칸(질의와 배열을 함께 씀)을 버리게 고쳤다. solve 22초, 전체 시험 통과.

## 7. 산출 보고

지금 내보낼 자신이 있는 것 **8개** / 만든 것 **9개**:

1. 감사 한 줄 형식 `scripts/audit.ts` — 있음.
2. 틱 단계 분해 `bench/physbench/stages.ts`(`slow`, `--ticks`) — 있음.
3. main과 번갈아 재기 `backend.ts --base`(`kiln-base`) — 있음.
4. 2D Box2D 백엔드 `physics=box2d`(run·test·bench; 시험 7개, physgate 세 OS) — 있음. 빌드에는 아직 안 실림.
5. 상태 블록 미러(mirrorPlane·syncPlane) — 있음(`probe.check`가 백엔드와 대조).
6. sync의 rescan 도장 — 있음(Rapier 경로에도 적용, 시험 전부 통과).
7. 월드별 질의 답·고체 색인 — 있음(`probe.check`의 캐시 검사가 그대로 확인).
8. 큰 월드만 스레드(스냅샷으로 옮김) — 있음(1·4·4+PAR_MIN=1 해시 동일, physgate의 kiln-box2d-t4가 세 OS에서 옮겨진 월드를 돈다).
9. 묻지 않는 틱의 색인 생략(`asksIndex`) — **덜 확실**: 새 불변식(물리 장면에서 이동체가 없으면 아무도 색인을 묻지 않는다)을 전용 시험 없이 전체 시험으로만 확인했다.

10배 판정은 산출물이 아니라 결과다: 여섯 장면 모두 넘었지만 spinner·small-e100은 잡음 폭 안의 여유다(4절).
