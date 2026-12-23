# #498을 #566 위에 합친 head aa62522d (12-23, 검토자 12)

**판정: 병합.** 단 CI를 한 번도 돌리지 않은 head(`[skip ci]`)이므로, 세 OS의 CI와 `browsers.yml`(진짜 Safari, Firefox)이 초록인 뒤에. #566 다음에 들어간다. 엔진 코드에서 고칠 것은 없다. 기준은 `CRITERIA.ko.md`(재기 전). one = #566 75cc976d. 앞 검토(`lab/review-498/`)의 겹치기·작업자 시험은 옛 wasm의 것이라, 새 wasm에서 아래를 다시 했다.

## 해시: 모두 #566과 비트까지 같다

| 자 | 설정 |
|---|---|
| `same.ts --n 40` d093225c · 22b80612 · 449e0b71, 되감기 어긋남 0 | 2·3·4스레드(매번 수를 바꾸는 `TRY=2`, 몸 20개부터), `alone`, `compat` |
| `skin.ts` M a88f9f8a, `floor.ts` T 3a378158 | 4스레드 `TRY=2`, `alone` |
| `swap.ts`(새 자: 큰 세계와 작은 세계 여섯을 번갈아 풀고, 저장·되감기·없앰·새로 엶, 칸 바꿈, 속도를 씀) 씨앗 넷 | 1, 4, 8, 16스레드, `alone` |
| `fall.ts`(새 자: 타일 위 4,000개) | 1·2·3·4·8·16스레드 |
| `shaken.ts` 461c8665(box3d) · a8099edb(box2d) | 흔들고, 안 흔들고, `compat` |
| `plain.ts` 1,200개와 300개 0 / 12, `rewind.ts` 네 가지 모두 0 / 80 | `alone`, 기본, `compat`, 4스레드 |
| `page.ts`(새 자: 칸이 바뀌는 타일·관절·히어로·승강기, 40~3,300개, 한 번에 가고 되감아 다시) | Chromium 격리·비격리, 콘솔 오류 0 |

Box2D는 c1e5e43a · 22140062 · b4a5ad96 그대로다.

## 멈춤: 0

- 잠들기를 글로 따라가 보았다: 자는 쪽은 `nappers`를 올린 뒤 낱말을 보고, 깨우는 쪽은 낱말을 쓴 뒤 `nappers`를 본다. wasm의 원자 연산은 모두 순서가 하나라서 둘 다 못 보는 틈이 없다. 주 스레드는 자지 않는다. 자는 낱말은 고정된 자리라, 자란 메모리의 함정도 없다.
- 기다리면 곧바로 자게 지은 판(`KILN_TURNS=1`, 여기서 지음)으로 2·3·4·4·8·16스레드 프로세스 여섯을 4코어에서 한꺼번에 돌렸다: 모두 끝나고 해시가 같다. 가장 느린 스텝 242 ms(37개 스레드가 4코어를 다툼).
- 커밋된 판으로 4·8·16스레드를 나란히: 모두 끝남.

## 빠르기

| | 한 스레드 / #566 | 여기 |
|---|---:|---:|
| 격리 Chromium, 4코어, 10,000개, 네 번씩 번갈아(p50 / p95 / 가장 느린 틱) | 44.4 / 57.8 / 70.4 ms | **24.3 / 31.2 / 36.0** |
| 격리 Chromium, 강체 30개, 새 브라우저 15번씩의 p95 평균(#566은 작업자 없는 판) | 0.74 ms | 0.79(1.06배, 시계의 한 눈금은 0.1) |
| 격리 Chromium, 700개, 새 브라우저 다섯 번씩의 가운데 p95, 묶음마다 | 3.2 · 3.0 · 3.3 ms | 3.2 · 3.4 · 재지 못함 |
| Node, 타일 위 4,000개, 4스레드(p95 / 가장 느린 틱) | #566 4스레드 18.4 / 47.1 | 18.4 / 44.9 |
| 같은 것, 16스레드(코어의 네 배) | #566 84.3 / 110.1 | **56.4 / 73.8** |
| Node 한 스레드, 네 장면의 p95 | 1 | 0.99~1.01 |
| 가라앉은 700개 · 1,500개(`calm.ts`, 한 번 더 돌린 것 1.01 · 1.00) | 1 | 0.98 · 1.03 |

## 그 밖

- `build.sh --check`: 여기서 다시 지은 네 파일이 커밋된 바이트와 같다. compat 둘은 #566과 같다.
- 시험: `npm test` 1,953개 중 1,946 통과, 7 건너뜀, 실패 0(Linux, Rapier 설치).

## 확인하지 못한 것

- 진짜 Safari와 Firefox, 휴대폰. macOS와 Windows. 이 head의 CI가 아직 없다.
- 작업자가 일을 쥔 채 죽는 것, 숨긴 탭과 얼린 페이지, CSP로 막힌 작업자(뒤의 것은 `tests/browser.test.ts`가 본다)를 새 wasm에서 따로 다시 하지 않았다. 앞의 통과는 옛 wasm의 것이다.

## 다시 해 보기

`KILN_PHYS_THREADS=4 KILN_BOX3D_TRY=2 KILN_BOX3D_PAR_MIN=1 node lab/review-threads/swap.ts --root DIR --steps 800 --seed 3`(bdc1b43c), `fall.ts --root DIR`, `PLAYWRIGHT=/opt/node22/lib/node_modules/playwright node lab/review-threads/page.ts --root DIR`와 `chrome.ts --root DIR`(2분씩). 바로 자는 판: `K3_OUT=DIR K3_B3FLAGS="-DB3_NO_TIMER -DKILN_TURNS=1" bash backends/box3d/k3/build.sh`, 그 뒤 `KILN_BOX3D_DIR=DIR`
