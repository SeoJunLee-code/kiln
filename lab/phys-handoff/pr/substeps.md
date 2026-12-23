**#543 위에 있다**(밑 가지 `claude/phys-bundle`, 가지 `claude/substeps`).

**만지는 파일**: 두 엔진의 `glue.c`·`index.ts`·wasm, `backends/rapier/index.ts`, `src/strain.ts`(새), `src/{commands,scene,world,rigid,physics,solve,solvethreads,shapes,guide}.ts`, `tests/substeps.test.ts`(새), `tests/rigidmesh.test.ts`, `docs/PHYS-STIFFER-2026-12-23.ko.md`.

## 게임에 무엇이 달라지나

1. 높이 쌓은 것이 눌리거나 긴 사슬이 벌어지는 게임은 `world substeps=8`이라고 적으면 된다(4가 기본, 4~16). 안 적은 게임은 비트까지 그대로다.
2. 에이전트가 그 낱말을 몰라도 된다. `kiln test`가 관절의 벌어짐과 쉬는 몸의 묻힘을 재서 몸 크기의 2%를 넘으면 두 배로 다시 돌려 보고, **나아질 때만** 두 숫자와 낱말을 말한다.
3. 앞뒤를 다 적은 지형 모델에서 공이 걸리지 않고, 안팎이 뒤집혀 저장된 모델에 물건이 들어가지 않는다(#543의 검토에서 나옴).

## 통과 조건

- [x] 안 적은 장면과 `substeps=4`인 장면의 해시가 같다, 세 백엔드
- [x] 상자 열 개의 탑이 8에서 반 아래로 눌린다, 세 백엔드(8.13 → 2.03, 15.85 → 3.98, 16.27 → 4.39 mm)
- [x] 저장하고 되돌려도 같다. 저장한 글에 낱말이 남는다
- [x] 예제와 템플릿에서 `kiln test`가 새 줄을 말하지 않는다
- [x] 새 시험: 메시 셋은 고치기 전에 실패한다
- [x] `build.sh --check`, `hashes.ts --check`
- [ ] `npm test`
- [ ] CI, 다른 세션의 검토

## 치르는 값

서브스텝 6의 틱 p95가 1.13~1.32배다(`docs/PHYS-STIFFER-2026-12-23.ko.md`). `kiln test`는 말할 것이 있는 장면을 한 번 더 돌린다.
**드러낼 것**: 3D의 이어진 막대가 서브스텝을 올리면 드물게 에너지를 얻는다(450판씩: 4, 6, 12는 0, 8은 1(1.07배), 16은 2(1.18배)). 까닭은 찾지 못했다.

## Changelog

- **`world substeps=8`: the physics makes more steps of a tick, and stacks sink a quarter as far** (2026-12-23), on every backend; 4 unless said, to 16. `kiln test` says when a joint opened or a resting body sank by over 2% of its size and twice the sub-steps hold it better, with both numbers.
- **A terrain model with a back to each face, or saved inside out, is met as it is drawn** (2026-12-23).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_013tULnPecpXcuCZCn9dQbKg
