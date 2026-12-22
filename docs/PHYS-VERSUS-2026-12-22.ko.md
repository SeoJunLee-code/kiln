# 물리 비교: Kiln · Godot · Unity (첫 판, 2026-12-22)

기준은 `docs/PHYSICS-GOAL-2026-12-22.ko.md`(허브 20의 제안). 엔진 코드는 고치지 않았다. main `a6b857c`.

**아직 없는 것**: Godot은 한 번도 돌리지 않았다(2D 상대가 그래서 없다). 속도는 3D 상자 더미 셋만 쟀다. Unity는 돌리지 않았고, 3D의 질은 공개 PhysX SDK로 대신 쟀다. **PhysX는 Unity가 아니다.**

## 1. 질: 첫 비교 (3D 장면 13개, 같은 자)

```
bash bench/physversus/setup.sh            # PhysX 5.9.1을 소스에서 빌드(4코어 약 75초)
node bench/physversus/check.ts            # 자가 맞는가
node bench/physversus/compare.ts          # 약 30초
```

원자료 `bench/physversus/results/quality-2026-12-22.{md,jsonl}`. 낮을수록 좋다. 합치지 않는다. "최선"은 돌려 본 PhysX 설정 가운데 **그 줄에서** 가장 나은 것이라 Kiln에게 가장 불리한 견줌이고, 참고용이다.

**합격 규칙(허브 20, 12-22)**: 상대의 기본 설정(PhysX는 Unity 문서의 기본값)과, 모든 장면에 똑같이 쓰는 권장 설정 하나(TGS, 4스텝) **둘 다**보다 나쁘지 않아야 한다. 0.02(mm, %, 도) 안의 차이는 같다고 본다. 이 규칙으로 Kiln 3D는 **41개 가운데 19개 합격**이고, 진 22개의 목록은 원자료 끝에 있다. Kiln 2D는 견줄 상대가 아직 없어 답과의 거리만 적는다.

| 장면 · 오차 | Kiln 2D | Kiln 3D | PhysX SDK 기본 | PhysX Unity 기본값 | PhysX 최선(설정) | Kiln 3D |
|---|---:|---:|---:|---:|---|---|
| 사슬+추 100배 · 관절 벌어짐 최대 mm | 65.9 | **1,060** | 10,100 | 29,900 | 0.00136 (관절체), 관절체 빼면 35.8 (TGS 4스텝) | 기본에 이김, 최선에 짐 |
| 가벼운 사슬 · 관절 벌어짐 최대 mm | 28.5 | **210** | 177 | 165 | 0.00133 (관절체), 빼면 8.7 | **모두에게 짐** |
| 가벼운 사슬 · 없던 에너지 % | 0 | **26.6** | 0 | 0 | 0 | **짐** |
| 진자 · 핀 벌어짐 mm | 0.62 | **102** | 2.02 | 2.02 | 0.00093 | **모두에게 짐** |
| 진자 · 없던 에너지 % | 0.337 | **13.5** | 0 | 0 | 0 | **짐** |
| 진자 · 10초 뒤 각도 오차 도 | 0.31 | 11.8 | 39.8 | 39.8 | 0.327 (TGS 4스텝) | 기본에 이김, 최선에 짐 |
| 탑, 맨 위 100배 · 꼭대기 가라앉음 mm | 791 | 638 | 무너짐 | 무너짐 | 11.8 (TGS 4스텝) | 기본에 이김, 최선에 짐 |
| 탑, 맨 위 100배 · 옆으로 밀림 mm | 9.52 | 30.4 | 무너짐 | 무너짐 | 35.6 (TGS 4스텝) | 이김 |
| 상자 10층 · 가라앉음 mm | 31.5 | 25.1 | 73.2 | 44.7 | 0.552 (TGS 4스텝) | 기본에 이김, 최선에 짐 |
| 상자 10층 · 옆으로 밀림 mm | 6.3 | 7.14 | 629 | 305 | 2.04 (TGS 4스텝) | 기본에 이김, 최선에 짐 |
| 비탈 · 미끄러지기 시작하는 각도 오차 도 | 0.435 | 0.435 | 1.07 | 1.07 | 0 (TGS) | 기본에 이김, 최선에 짐 |
| 비탈 45도 · 가속도 오차 % | 0.0006 | 0.0006 | 0.012 | 0.012 | 0 | 0.001% 이하, 같다고 봄 |
| 튕김 e=1 · 첫 높이 오차 % | 0.33 | 0.269 | 5.08 | 5.08 | 0.417 (TGS 4스텝) | 이김 |
| 튕김 e=0.8 · 첫 높이 오차 % | 0.33 | 0.269 | 3.2 | 3.2 | 0.333 (TGS 4스텝) | 이김 |
| 튕김 e=0.5 / 0.3 % | 0.33 / 0.33 | 0.269 / 0.269 | 0.868 / 0.347 | 0.868 / 0.347 | 0.208 / 0.0145 | 기본에 이김, 최선에 짐 |
| 빠른 공 12개(200m/s), 0.1m 벽 · 뚫은 수 | 0 | 0 | 0 | 0 | 0 | 같음 |

나중에 더한 다섯 장면(PhysX 권장 = TGS 4스텝):

| 장면 · 오차 | Kiln 2D | Kiln 3D | PhysX 기본(Unity 값) | PhysX 권장 | 합격 |
|---|---:|---:|---:|---:|---|
| 상자 50층 · 꼭대기 가라앉음 mm | 1,110 | 853 | 무너짐 | 16.1 | 권장에 짐 |
| 상자 50층 · 옆으로 밀림 mm | 12.1 | 14.6 | 무너짐 | 490 | **이김** |
| 상자 50층 · 마지막 1초의 움직임 mm/s | 0 | 0 | 무너짐 | 73.5 | **이김** |
| 피라미드 20줄 · 꼭대기 가라앉음 mm | 33.4 | 31.2 | 96.8 | 1.19 | 권장에 짐 |
| 피라미드 20줄 · 옆으로 밀림 mm | 12.1 | 12.6 | 19.2 | 0.693 | 권장에 짐 |
| 10분 두기(15개) · 1분 뒤부터 흘러간 거리 mm | 0 | 0 | 0 | 0 | 같음 |
| 10분 두기 · 꼭대기 가라앉음 mm | 2 | 1.83 | 2.94 | 0.031 | 권장에 짐 |
| 모터 · 속도 오차 % | 0.01 아래 | 0.01 아래 | 0.01 아래 | 0.01 아래 | 같음 |
| 멈춤 30도 · 지나친 각도 도 | 0.145 | 0.223 | 0 | 0.051 | 둘 다에 짐 |

**진 것, 큰 것부터**

1. **3D 관절(box3d)**: 막대 하나를 경첩에 달아 놓기만 해도 핀이 10cm 벌어지고 에너지가 13.5% 는다. 어댑터 탓이 아니다. 같은 장면 글을 `physics=rapier`로 돌리면 0.17mm다. 검토자의 다른 자도 같은 말을 한다(`lab/review-phys/limits.json`의 `probe3`: 진자 0.074, 2D는 0.0038). 원인은 찾지 않았다. `node bench/physversus/pin.ts`(원자료 `results/pin-2026-12-22.md`): 무게·길이·두께를 바꿔도 88~112mm, 틱을 960으로 잘게 하면 6.3mm, 가만히 매달면 0.17mm. 도는 동안에만 생긴다.
2. **무거운 짐 밑의 겹침(2D·3D)**: 100배 짐 밑에서 상자마다 약 6~9cm 눌린 채로 선다.
3. **가벼운 탑의 가라앉음**: 10층에 25~32mm. PhysX TGS 4스텝은 0.6mm.
4. **비탈**: 27도(미끄러져야 함)에서 멈춘다. 0.05m/s보다 느린 것이 0.5초 이어져 잠들기 때문이다.

**PhysX에게 불리하게 하지 않았다는 근거**: SDK 기본, Unity 문서의 기본값(반복 6·1, PGS), Unity 문서가 무거운 짐과 관절에 권하는 TGS, Kiln과 같은 4스텝, 관절체까지 모두 돌렸다. 처음에 각속도 상한을 풀어 둔 것과 관절체의 관절 마찰(기본 0.05)이 PhysX에 불리해서 고쳤다. 마찰 쌍은 두 면을 모두 0.5로 해서 섞는 법이 달라도 0.5가 된다. 다른 점: Unity의 기본 고정 틱은 0.02초(50Hz)다(https://docs.unity3d.com/6000.3/Documentation/ScriptReference/MonoBehaviour.FixedUpdate.html, 검색 요약으로 읽음). 여기서는 같은 시간 간격에서 견주려고 양쪽 모두 1/60초로 돌렸다. 0.02초에서의 값은 재지 않았다. 감쇠는 장면의 뜻대로 0이다(PhysX 기본 0.05). 관절체 1스텝은 사슬에서 속도가 터진다(스텝을 나누면 답으로 모인다).

**자가 틀리지 않았다는 확인**(`check.ts`, 전부 통과): 손으로 쓴 정답은 모든 오차가 0으로 읽히고(1e-12 이하), 조금 휜 답 11개(마찰 2%, 튕김 2%, 중력 0.2%, 관절 2mm, 상자마다 0.5mm 등)는 계산한 만큼 읽힌다. 일부러 나쁘게 한 PhysX(반복 1번)는 비탈·사슬·탑에서 나빠지지만 진자·튕김·빠른 공은 기본과 같다. 그 세 장면과 모터·멈춤·10분 두기의 흐름은 반복 수를 못 가린다. 2D의 공은 원판이라 관성이 달라서, 모터 바퀴는 상자로 했다. 사슬의 추는 공이라 2D의 에너지 값은 추의 회전만큼 어긋날 수 있다. 사슬은 카오스라 궤적은 재지 않고 관절과 에너지만 잰다.

### 속도: 상자가 담장 안으로 무너질 때 (3D, 300틱)

`node bench/physversus/speed.ts`(약 10분), 원자료 `results/speed-2026-12-22.{md,jsonl}`. 번갈아 새 프로세스로 5번, 가운데 값(가장 작은 것~큰 것), ms. **Kiln은 Node의 WASM이고 자기 층까지 더한 틱 전체, PhysX는 네이티브다.** 질을 잰 바로 그 설정. **세 쪽 모두 몸체가 전부 깨어 있는 같은 틱만** 견준다(1,000개는 처음 230틱, 나머지는 전부).

| 상자 · 스레드 | Kiln p95 | PhysX 기본 p95 | PhysX 권장 p95 | Kiln 가장 느린 틱 | PhysX 기본 | PhysX 권장 |
|---|---:|---:|---:|---:|---:|---:|
| 1,000 · 1 | 1.56 (1.31~1.80) | 1.83 (1.75~2.02) | 6.68 | 2.57 | 2.26 | 8.38 |
| 1,000 · 4 | 1.51 (1.36~2.27) | 1.62 (1.45~1.65) | 6.22 | 3.74 (2.65~4.67) | 2.69 (1.94~2.95) | 7.34 |
| 4,800 · 1 | 6.38 (6.04~7.15) | 9.95 (8.77~10.0) | 31.8 | 8.98 | 10.7 | 38.6 |
| 4,800 · 4 | 3.97 (3.37~4.53) | 6.88 (6.24~7.32) | 17.6 | 8.97 (8.17~14.0) | 8.83 (7.67~11.0) | 20.9 |
| 10,000 · 1 | 15.5 (14.4~15.7) | 35.4 (33.1~42.5) | 78.9 | 19.2 | 40.4 | 111 |
| 10,000 · 4 | 6.47 (5.77~7.67) | 17.2 (16.4~18.2) | 36.2 | 10.1 | 20.7 | 41.3 |

- **이긴 것**: p95는 4,800개에서 PhysX 기본의 1/1.6~1/1.7, 10,000개에서 1/2.3~1/2.7. 가장 느린 틱은 10,000개에서 약 1/2.
- **진 것·못 가른 것**: 가장 느린 틱은 1,000개에서 Kiln이 더 크고(범위는 겹침), 4,800개 4스레드는 같다. 1,000개의 p95도 범위가 겹쳐 가르지 못한다.
- **빠른 값과 질을 함께 봐야 한다**: 끝에 바닥으로 파고든 깊이는 Kiln 0.9~1.5mm, PhysX 기본 0.8~5.4mm, 권장 0.02~0.05mm. 권장은 훨씬 느리고 훨씬 정확하다.
- **PhysX에 불리하지 않은가**: 공식 release 구성(`-O3`, 디버그·PVD 없음, SDK 기본 SSE2), CCD는 원하는 몸체가 있을 때만. 4,800개로 넓은 단계 PABP(기본)·ABP·SAP, 일꾼 3개와 4개, AVX2·FMA 빌드를 3번씩 돌려 봤고 기본보다 흔들림 밖으로 빠른 것은 없었다(이 시험의 원자료는 남기지 않았다. 앞의 셋은 `PHYSX_BROAD`, `PHYSX_WORKERS`로 다시 할 수 있다). 4스레드는 일꾼 4개에 기다리는 주 스레드 하나다.
- **한계**: Kiln에는 잠들기를 끄는 스위치가 없어 끈 값은 없다. 첫 틱(몸체를 만듦)은 뺐다. 상자 더미뿐이고 관절·쌓기 장면의 속도는 없다. 기계 하나.
- 처음 낸 표(커밋 `3da12ed`)는 버렸다. 드라이버가 CCD를 늘 켜서 PhysX에 불리했고, 재는 동안 push가 섞였다.

## 2. 기능 표

Kiln 칸은 `node bench/physversus/features.ts`가 돌린 결과다(원자료 `bench/physversus/results/features-2026-12-22.tsv`). 장면마다 상태를 읽는 검사가 있다. "됨"은 대부분 그 기능을 뺀 장면에서 검사가 떨어지는 것까지 봤다(예외 셋: 잠들기, 빠른 물체, 스크립트 줄). **스크립트** = 게임이 직접 코드를 써야 됨. **모름** = 돌려 보지 않았거나 문서에서 확인 못 함. Kiln의 "안 됨"은 검사가 떨어졌거나, 장면 말(`schema`의 부품과 관절 6가지)과 스크립트가 부를 수 있는 것(`World`의 메서드, `src/api.ts`)에 그런 것이 없다는 뜻이다.

Godot·Unity 칸은 공식 문서를 **검색 결과의 요약으로** 읽은 것이다. 이 컨테이너에서 두 문서 사이트가 열리지 않아 전문을 보지 못했다. 그래서 **빠짐없이 뽑은 표가 아니다.** 근거가 없는 칸은 "모름"이고 "없음"이 아니다. 주소는 표 아래.

| 기능 | Godot 2D | Godot 3D | Unity 2D | Unity 3D | Kiln 2D | Kiln 3D |
|---|---|---|---|---|---|---|
| 상자·공·캡슐 | 됨 [G1] | 됨 [G2] | 됨 [U1] | 됨 [U2] | 됨 | 됨 |
| 원기둥·원뿔 | - | 모름 | - | 모름 | - | 됨 |
| 다각형·볼록 껍질 | 됨 [G1] | 됨 [G2] | 됨 [U1] | 됨 [U3] | 됨(L자까지) | 됨(`tests/rigidmesh.test.ts`) |
| 고정된 삼각형 메시 | - | 됨 [G3] | - | 됨 [U3] | - | 됨(`tests/rigidmesh.test.ts`) |
| 높이맵 지형 | - | 됨 [G4] | - | 됨 [U2] | - | 안 됨(메시로 대신) |
| 타일맵 충돌 | 모름 | 모름 | 됨 [U1] | 모름 | 됨 | 됨 |
| 몸체의 마찰·튕김 | 됨 [G5] | 됨 [G5] | 됨 [U4] | 됨 [U5] | 됨 | 됨 |
| **땅의 마찰·튕김(얼음, 트램펄린)** | 됨 [G5] | 됨 [G5] | 됨 [U4] | 됨 [U5] | **안 됨**(0.5와 0 고정) | **안 됨** |
| 섞는 법 고르기 | 됨(rough, absorbent) [G5] | 됨 [G5] | 됨 [U4] | 됨 [U5] | 안 됨 | 안 됨 |
| 힘·충격·치우친 힘 | 됨 [G6] | 됨 [G7] | 모름 | 모름 | 됨 | 됨 |
| 감쇠 | 됨 [G8] | 모름 | 모름 | 모름 | 됨 | 됨 |
| **몸체마다 중력 배수** | 모름 | 됨 [G7] | 됨 [U6] | 모름 | 스크립트(200틱에 0.2 흐름) | 스크립트 |
| **축·회전 잠그기** | 됨(회전) [G6] | 됨(회전), 축은 모름 [G7] | 됨 [U6] | 됨 [U7] | **안 됨** | **안 됨** |
| 무게중심 정하기 | 됨 [G6] | 모름 | 모름 | 됨 [U7] | 안 됨 | 안 됨 |
| 잠들기 | 모름 | 됨 [G7] | 됨 [U6] | 모름 | 됨 | 됨 |
| 빠른 물체(CCD) | 됨 [G6] | 모름 | 됨 [U6] | 됨(4가지) [U8] | 됨 | 됨 |
| **층과 마스크** | 됨 [G9] | 모름 | 됨 [U9] | 됨 [U9] | **안 됨** | **안 됨** |
| 감지 영역: 들어옴 | 됨 [G9] | 모름 | 모름 | 됨 [U10] | 됨 | 됨 |
| **감지 영역: 나감** | 됨 [G9] | 모름 | 모름 | 됨 [U10] | **안 됨**(말이 없음) | **안 됨** |
| 몸체끼리 닿음 사건 | 됨 [G6] | 모름 | 모름 | 모름 | 됨(상자 겹침으로) | 됨 |
| 영역의 중력·감쇠·부력 | 됨 [G8] | 모름 | 됨(효과기 5가지) [U11] | 모름 | 스크립트 | 스크립트 |
| **광선·모양 쏘기** | 모름 | 됨 [G10] | 됨 [U12] | 됨 [U13] | **안 됨**(스크립트에도 부를 것이 없음) | **안 됨** |
| 한쪽 막힌 발판: 캐릭터 | 됨 [G11] | 모름 | 됨 [U11] | 모름 | 모름(안내에는 있음, 안 돌림) | 모름 |
| 한쪽 막힌 발판: 강체 | 됨 [G11] | 모름 | 됨 [U11] | 모름 | **안 됨**(밑에서 막힘) | 안 됨 |
| 움직이는 발판이 강체를 나름 | 됨 [G12] | 됨 [G12] | 모름 | 모름 | 됨 | 됨 |
| 캐릭터(턱·비탈) | 됨 [G13] | 됨 [G13] | 모름 | 됨 [U14] | 턱은 됨, 비탈은 안 돌림 | 턱은 됨 |
| 관절: 핀·한계·모터 | 됨 [G14] | 됨 [G15] | 됨 [U15] | 됨 [U16] | 됨 | 됨(질은 위) |
| 관절: 용접 | 모름 | 모름 | 됨 [U15] | 됨 [U16] | 됨 | 됨 |
| 관절: 홈·슬라이더 | 됨 [G14] | 됨 [G15] | 됨 [U15] | 모름 | 됨 | 됨 |
| 관절: 공(볼) | - | 됨 [G15] | - | 됨 [U16] | - | 됨 |
| 관절: 원뿔 한계(어깨) | - | 됨 [G15] | - | 됨 [U16] | - | 안 됨 |
| 관절: 용수철 | 됨 [G16] | 모름 | 됨 [U15] | 됨 [U16] | `stiff=`를 쓰면 됨, 안 쓰면 힘이 0 | 같음 |
| 관절: 밧줄·거리 | 모름 | 모름 | 됨 [U15] | 모름 | 됨 | 됨 |
| 관절: 6자유도 | - | 됨 [G15] | - | 됨 [U16] | - | 안 됨 |
| 관절: 바퀴(서스펜션) | 모름 | - | 됨 [U15] | - | 안 됨(모터 바퀴는 됨) | 안 됨 |
| 관절: 마우스·상대·마찰 | 모름 | - | 됨 [U15] | 모름 | 안 됨 | 안 됨 |
| 관절이 끊어짐 | 모름 | 모름 | 모름 | 됨 [U16] | 됨 | 됨 |
| **한 몸체에 관절 둘(양 끝 고정 다리)** | 모름 | 모름 | 모름 | 모름 | **안 됨**(중복 오류) | **안 됨** |
| 탈것 | - | 됨 [G17] | 바퀴 관절 [U15] | 됨 [U2] | - | 모름(`car`가 있으나 안 돌림) |
| **천·부드러운 몸** | 모름 | 됨 [G18] | 모름 | 됨(천) [U17] | 안 됨 | **안 됨** |
| 인형(ragdoll) | 모름 | 됨 [G19] | 모름 | 됨 [U16] | 모름 | 부품은 관절로, 어깨 한계 없음 |
| 관절체(축소 좌표) | - | 모름 | - | 됨 [U18] | - | 안 됨 |
| 화면 보간 | 됨 [G20] | 됨 [G20] | 됨 [U6] | 됨 [U7] | 모름 | 모름 |
| 접촉 고치기 | 모름 | 모름 | 모름 | 됨 [U19] | 안 됨 | 안 됨 |
| 물리 세계 여럿 | 모름 | 모름 | 됨 [U12] | 모름 | 모름 | 모름 |

### 진 칸, 게임에서 자주 쓰이는 순서

순서는 **내 판단이다. 사용 빈도를 잰 자료가 없다.** 기준은 셋: ① 여러 장르의 기본 규칙에 들어가는가 ② 게임 쪽에서 돌아갈 길이 없는가 ③ 두 엔진 모두 문서의 기본 기능인가.

1. 광선·모양 쏘기(총, 시야, 땅 확인. 돌아갈 길 없음)
2. 층과 마스크(내 총알이 나를 안 맞힘, 유령)
3. 땅의 마찰과 튕김(얼음, 트램펄린)
4. 회전·축 잠그기(서 있는 강체 캐릭터)
5. 영역에서 나갔다는 사건
6. 강체가 밑에서 지나가는 발판
7. 몸체마다 중력 배수
8. 한 몸체에 관절 둘(다리, 닫힌 고리)
9. `joint spring`에 `stiff=`가 없으면 조용히 아무 힘도 없는 것
10. 영역의 중력·물·바람(지금은 스크립트)
11. 서스펜션 있는 바퀴와 탈것
12. 어깨 한계(인형)와 6자유도
13. 천·부드러운 몸
14. 무게중심, 섞는 법, 높이맵, 접촉 고치기, 관절체

### 문서 주소

Godot(`https://docs.godotengine.org/en/stable/` 아래): [G1] tutorials/physics/collision_shapes_2d.html · [G2] tutorials/physics/collision_shapes_3d.html · [G3] classes/class_concavepolygonshape3d.html · [G4] classes/class_heightmapshape3d.html · [G5] classes/class_physicsmaterial.html · [G6] classes/class_rigidbody2d.html · [G7] classes/class_rigidbody3d.html · [G8] classes/class_area2d.html · [G9] tutorials/physics/physics_introduction.html · [G10] tutorials/physics/ray-casting.html, classes/class_physicsdirectspacestate3d.html · [G11] classes/class_collisionshape2d.html · [G12] classes/class_animatablebody2d.html, classes/class_animatablebody3d.html · [G13] classes/class_characterbody2d.html, classes/class_characterbody3d.html · [G14] classes/class_pinjoint2d.html, [4.2] classes/class_groovejoint2d.html · [G15] tutorials/physics/using_jolt_physics.html(4.6), classes/class_joint3d.html · [G16] classes/class_dampedspringjoint2d.html · [G17] classes/class_vehiclebody3d.html · [G18] tutorials/physics/soft_body.html · [G19] tutorials/physics/ragdoll_system.html · [G20] tutorials/physics/interpolation/using_physics_interpolation.html

Unity(`https://docs.unity3d.com/` 아래): [U1] 6000.6/Documentation/Manual/2d-physics/collider/collider-2d-landing.html · [U2] 6000.0/Documentation/Manual/collider-shapes.html · [U3] 6000.6/Documentation/Manual/class-MeshCollider.html · [U4] Manual/2d-physics/physics-material-2d-reference.html · [U5] 6000.3/Documentation/Manual/class-PhysicsMaterial.html · [U6] 6000.3/Documentation/Manual/2d-physics/rigidbody/body-types/dynamic/dynamic-body-type-reference.html · [U7] Manual/class-Rigidbody.html · [U8] 6000.1/Documentation/Manual/choose-collision-detection-mode.html · [U9] ScriptReference/Physics.IgnoreLayerCollision.html, ScriptReference/Physics2D.html · [U10] Manual/CollidersOverview.html, 6000.6/Documentation/Manual/class-MeshCollider.html · [U11] 6000.0/Documentation/Manual/2d-physics/effectors/effectors-2d-landing.html · [U12] 6000.3/Documentation/ScriptReference/Physics2D.html, 6000.3/Documentation/ScriptReference/PhysicsScene2D.html · [U13] 6000.4/Documentation/ScriptReference/Physics.Raycast.html · [U14] 6000.4/Documentation/Manual/class-CharacterController.html · [U15] 6000.6/Documentation/Manual/2d-physics/joints/2d-joints-landing.html · [U16] Manual/Joints.html, Manual/class-CharacterJoint.html, Manual/class-ConfigurableJoint.html · [U17] Manual/class-Cloth.html · [U18] Manual/PhysicsOverview.html · [U19] 6000.0/Documentation/ScriptReference/Physics.ContactModifyEvent.html. PhysX 설정(반복 6·1, PGS 기본, TGS 권장): Manual/class-PhysicsManager.html, 6000.6/Documentation/ScriptReference/Physics.html

## 3. 고정한 판

| | 판 | 확인 |
|---|---|---|
| Kiln | main `a6b857c`, box2d·box3d 기본(4스텝) | 저장소 |
| PhysX | 5.9.1, 태그 `110.3-omni-and-physx-5.9.1`, 커밋 `4f5f47733d72bc0966af6b1e469eb76acbae7d69` | 깃 커밋(SHA-1). 우리 드라이버 실행 파일의 SHA-256은 빌드마다 `.deps/BUILD-INFO.txt`에 |
| 컴파일러 | gcc 13.3.0, `-O3`, release, CPU만 | |

기계: Xeon 2.10GHz 4코어 클라우드 VM, Node 24.24.0. 질의 값은 두 번 돌려 바이트까지 같을 때만 적는다.

## 4. 남은 것

Godot(2D 물리, Jolt, Godot Physics)과 브라우저 비교, 나머지 속도 칸, 나머지 장면(굴러가는 모터 바퀴, 인형, 이동체와 승강기), 문서 전문을 보고 "모름" 칸 채우기.
