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

(최종 실행 뒤 채움)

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
