# #561 새 head 7443b908의 기준 (재기 전에 적음, 12-23, 검토자 11)

선은 `lab/review-mirror/CRITERIA.ko.md`(M 거울, Q 품질, 결정론, 시간, 시험)를 그대로 쓴다. 견줄 것: 밑 #564 8612b37(b), 앞 판정의 head e98b804c(q).

- **M**: `sym.ts` 200판, 새 씨앗. q보다 나빠지지 않고, 3D 상자·공·캡슐과 2D 모두 치우침이 표준오차 3배 안(칸이 100을 넘으므로 우연히 3을 조금 넘는 한 칸은 다른 씨앗으로 다시 본다).
- **Q**: `stand.ts`, `floor.ts` D·G·J, `lossless.ts`, `swing.ts`, `heaps.ts`: b보다, 그리고 q보다 더 나쁘지 않다.
- **#564와 함께**: `lip.ts`, `aside.ts`, `meet.ts` down, `hero.ts`, `ties.ts`, `gravity.ts`, `slip.ts`가 b보다 더 나쁘지 않다. `shove.ts`가 q와 같다.
- **결정론**: `same.ts`가 1·2·4스레드와 compat에서 같고 되감기 0.
- **시간**: 쏟아짐과 쌓임에서 b의 1.05배 안(p95).
- **시험**: 이 head의 CI 세 OS.
