# 3D 비교의 채점

설계는 `docs/MISSIONS-2026-12-22.ko.md`(결과 전에 고정), 만드는 쪽이 맞출 것은 `CONTRACT.ko.md`, 연습용 말은 `practice.json`이다. 이 폴더의 나머지는 채점하는 쪽의 것이다.

    npm ci --prefix tools/gltf-validator
    KILN_BOB=고정된Bob node bench/compare3d/score.ts --root 체크아웃 --set bench/compare3d/practice.json --out 결과
    KILN_SEAL_KEY=열쇠 KILN_BOB=… node bench/compare3d/score.ts --root 체크아웃 --set bench/compare3d/set1.sealed --out 결과

- ⑥(세 OS): 결과의 `pack/`을 이 가지의 `bench/compare3d/pack/이름/`에 넣고 `[skip ci]` 없이 push하면 `compare3d.yml`이 세 OS에서 돌린다. 세 작업의 로그(`gh api repos/…/actions/jobs/ID/logs`)나 올린 파일로 `node bench/compare3d/score.ts --merge 결과 --os linux.log,macos.log,windows.log --run 이름`. pack에는 말이 드러나므로 그 묶음의 **두 방식이 다 끝난 뒤에만** 올린다.
- 봉인한 말은 `--show` 없이는 화면에 나오지 않는다. `결과/results.json`에는 늘 있으므로 저장소에 넣지 않는다.
- 채점기의 채점: `node --test tests/compare3d.test.ts`.

## 봉인

`bench/sealgame.ts`(판정 A/B 가지의 `1a9c3c83`을 그대로 가져옴)의 AES-256-GCM. 평문의 SHA-256은 `set1.sealed.sha256`, `set2.sealed.sha256`에 있고, 평문에 무작위 소금이 있어 짐작한 말로 해시를 확인할 수 없다.

## 두 묶음의 난도

| | 묶음 1(안 움직임) | 묶음 2(움직임) |
|---|---|---|
| 말 | 10(영어 5, 한국어 5) | 10(영어 5, 한국어 5) |
| 재는 것 | 52(말마다 5~6) | 57(말마다 5~6) |
| 전체 크기 | 20 | 20 |
| 세는 부품 종류(낱개 합) | 10(44) | 10(38) |
| 색(말마다의 합) | 23 | 26 |
| 부품 크기 | 10 | 1 |
| 움직임의 양 | 0 | 10 |

같게 둔 것은 말의 길이와 꼴, 언어, 크기 둘, 세는 부품 한 종류다. 묶음 1의 "부품 크기" 하나가 묶음 2에서는 "움직임" 하나로 바뀐다. 움직임은 장면까지 바꿔야 하므로 묶음 2가 더 어려울 수 있고, 그것은 실제로 돌려 보지 않아 모른다. 비교는 같은 묶음 안에서 두 방식을 견주므로 이 차이는 한쪽에 유리하지 않다. 연습용 말과는 물건, 크기, 각도, 색 붙은 개수가 겹치지 않는다(봉인할 때 스크립트로 확인).

## 재지 못하는 것

- **그럴듯한 모양인지.** 크기·개수·색이 맞는 상자 더미도 통과한다. 이름대로 생겼는지는 사람이 봐야 한다.
- 부품의 자리(다리가 아래에 있는지)와 움직이는 축·방향(문이 옆으로 열리는지 위로 열리는지).
- 조각이 정말 닿았는지: 상자끼리의 틈만 본다. 비스듬히 떨어진 조각은 놓칠 수 있다.
- 움직임의 양은 원래 말에서만 잰다. 바꾼 말로는 `object.glb`만 다시 잰다.
- 도구가 macOS·Windows에서 도는지. ⑥은 장면만 돌린다.
- `solve`가 60초 안에 푸는지는 기계 속도에 달렸다. 네 결과를 같은 기계에서 잰다.
- 가지의 커밋 모양으로 어느 방식인지 짐작할 수 있다.
