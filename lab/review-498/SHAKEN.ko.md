# `tests/fixtures/shaken.ts`가 한 번 10분 멈춘 까닭 (12-22)

**유력: Node의 알려진 결함이고 #498의 것이 아니다. 직접 붙잡지는 못했다.**

- 맞는 점: 계산은 끝났고, CPU 0, V8Worker 넷 가운데 하나만 남아 있었다. Node의 보고와 같은 모습이다. `process.exit()`에서 주 스레드가 V8 작업자를 기다리고(join), 그 작업자는 뒤에서 번역(Maglev, Sparkplug)하다가 주 스레드만 할 수 있는 쓰레기 수거를 기다린다. nodejs/node#64274(24.21에서도, 부하가 크면 90번에 4번), nodejs/node#54918(열려 있음).
- 다시 만들어 보기: v24.24.0, 5개씩 나란히, 부르는 틱 수를 바꿔 가며 336번(alone, SHAKE 없이): 멈춤 0. 그래서 "유력"까지만 말한다.
- 권함: `tests/fixtures/shaken.ts`의 마지막 `process.exit(0)`을 뺀다. 보고에서는 그러면 1,019번에 0번이었고, 여기서도 box2d·box3d, alone·compat 네 가지가 스스로 끝나며 해시가 같다. 그리고 두 시험의 `spawnSync`에 `timeout`을 둔다: 멈추면 CI가 끝없이 기다리지 않고 실패라고 말한다. 병합을 막을 일은 아니다.
- 다른 고정물도 `process.exit(0)`으로 끝나므로 같은 일이 날 수 있다.
