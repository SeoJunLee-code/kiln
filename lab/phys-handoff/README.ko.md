# 물리 줄의 인계 (2026-12-23 01:25 UTC)

앞 세션의 문맥이 찼다(450k). 여기에 있는 것은 제 말이고 확인할 정보다. 임무와 규칙은 허브가 준다.

## 가지와 PR

| 무엇 | 가지 | head | 상태 |
|---|---|---|---|
| #532 캐릭터·3D 쌓기 | `claude/phys-contacts` | c0fa5122 | 검토 끝, 열차에 있다 |
| **#543 묶음**: #533, #534, #535, 메시, pass 63종 | `claude/phys-bundle` | 8a3906ad | 검토자 5가 본다. 밑은 `claude/rigid-pass` |
| **#545**: `world substeps=`, `kiln test`의 권하는 줄, 메시 둘 | `claude/substeps` | ca70f66f | 열었다, 밑은 `claude/phys-bundle`. `npm test` 1,723개 중 실패 0. 검토 전 |
| #536 승강기 | `claude/lifts`(옛 자리 86bfb2e0), **`claude/lifts-last`**(묶음 위로 옮긴 판) | | 검토는 "병합". 기준 하나(승강기와 선반의 겹침 22 → 42 / 6,000)에 서준의 답을 기다린다. 답이 오면 `claude/lifts-last`를 `claude/lifts`로 밀고(앞으로만 간다) 본문은 `pr/536.md`, 밑은 #543의 가지로 |

`claude/lifts-last`는 닿는 시험 68개와 해시 검사만 통과했다. 전체 시험은 안 돌렸다.

## 남은 일 (순서대로)

1. #532와 #520이 main에 들어가면 #543에 main을 합치고 밑을 main으로 바꾼다. 부딪힐 곳: `backends/box2d/index.ts`와 `box3d/index.ts`의 용수철 줄(이쪽 것을 쓰되 `j.length || 0.005`는 #520 것), `docs/PHYSICS-GOAL-2026-12-22.ko.md`. wasm은 합치지 말고 다시 짓는다. #526, #529와도 작게 부딪힌다(`world.groups`와 `fresh`는 이쪽, `maps`와 `tileKey`는 #529). 못 박힌 해시(`tests/ray.test.ts`, `tests/box2d.test.ts`, `tests/hashes/HASHES`)는 다시 잰다.
2. 검토자 5의 판정에 답한다. 강제 밀기는 저장소 규칙으로 막혀 있다.
3. #545의 검토. #543이 들어가면 밑을 main으로 바꾼다.
4. 다 들어가면 새 main에서 다시 잰다: `bench/physversus`의 질과 속도 표(`docs/PHYS-VERSUS-2026-12-22.ko.md`, `results/`), `lab/review-phys/limits.json`, `docs/PARITY.md`의 물리 줄. 속도는 다른 것이 돌지 않을 때.
5. #409, #450, #468, #382는 그때 닫는다(허브에 말해 둠).

## 모르는 것

- 3D의 이어진 막대가 서브스텝 8과 16에서 드물게 에너지를 얻는 까닭(`tools/bars.mjs`). 24 이상에서 더 흔하다.
- 인형이 바닥에 부딪는 순간의 관절 벌어짐(3D 52.5 mm, PhysX 권장 5.30)은 서브스텝으로 거의 줄지 않는다.
- 승강기가 널빤지 위의 두 기둥 가운데 하나에만 지붕이 있을 때 잠깐 낀다(3c의 알림: `room`이 위의 것을 하나만 따라간다).

## 도구

`tools/`의 것은 `/opt/tools`, `/tmp`에 있던 그대로라 경로를 고쳐 써야 한다. 첫 줄에 쓰는 법이 있다. `env.sh`는 Node 24와 커밋 작성자를 맞춘다. 짓기는 `CLANG=clang-18 WASMLD=wasm-ld-18 bash backends/box2d/kb/build.sh`와 `bash backends/box3d/k3/build.sh`(`K3_DEPS`로 받아 둔 트리를 나눠 쓴다). 검토자의 자(`light.ts`, `arms.ts`, `swing.ts`, `mesh.ts`)는 `claude/review-physics-4b`에 있다.
패치를 고치는 법: 트리에 패치를 적용하고, 소스를 고치고, `git diff`를 패치 파일로 저장하고, 다시 짓는다(지을 때마다 트리는 패치로 되돌아간다).
