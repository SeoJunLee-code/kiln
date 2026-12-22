# 이어 갈 자리 (2026-12-22 03:20 UTC, 5시간 한도로 멈춤)

순서: 히어로 쪽(#390) → 승강기 후퇴(#382) → box2d(이 가지). #371은 main을 합쳐 밀었다(e86899e).

1. **#390** (head fea5b6f, `claude/box3d-hero`): 다 됐다. CI와 검토를 기다린다. #371·#390이 들어가면 다음 PR에 main을 합친다(CHANGELOG는 main 것 그대로, 줄은 본문에).
2. **#382** (`claude/mover-push-3d`, b29fea9): 고칠 것. CI의 실패는 `forge/f0`의 답·해시(#297이 main에 넣음)일 것이다. #390이 들어간 뒤 main을 합치고 `node scripts/forge.ts --write`.
   - 지붕에 낀 짐을 눌러 넣음(0 → 105/600): 움직이기 전에 짐이 갈 자리를 물어 갈 수 있는 만큼만 간다(`src/rigid.ts` `sweep`의 짐 갈래).
   - 내려앉는 짐의 겹침: Box3D는 접촉을 틱마다 한 번, 0.02 앞까지만 찾고 연속 충돌은 고정된 몸체만 본다. `bullet`만 켜는 것은 효과가 없었다(37 → 37/100). Rapier는 모든 몸체에 `setSoftCcdPrediction(1)`이 있다. 시험 패치 `box3d-approach.patch`(움직이는 kinematic과 dynamic의 쌍만, 틱 끝 자리에서 한 번 더 찾고 지금 거리를 준다)는 **써 두기만 했고 빌드하지 않았다**. `K3_DEPS`·`K3_OUT`으로 빌드해 `KILN_BOX3D_DIR`로 `drop5.ts`(main 37/100)를 먼저 잰다.
   - `upOf`: 중력의 가장 큰 축을 고른다. `into`: 캡슐·원기둥을 상자로 재는 것. Rapier의 뒤집는 승강기 위 공(48 → 118)은 원인부터. 장면은 가지 `claude/review-movers3d`의 `lab/review-382/scenes.ts`(봉인 파일은 열지 않는다).
3. **box2d** (이 가지, 접촉 충격 + #371 + #382 위의 시험판): 27칸 모두 맞음, 히어로 멈춤 1/1,440(main 1), 0.1 넘게 파묻힘 7(main 825), 짐 실은 판의 멈춤 2/480. 남은 것: `skim` 0.5가 4 → 8/57, 공통 코드(`advance`의 곧은 길 `put`, `SKIN` 기준)를 box3d·Rapier 관문으로 다시 재기, 전체 시험, 해시, 틱 시간.

이 폴더의 다른 파일은 재던 도구다(경로가 스크래치패드로 박혀 있다). PR에는 넣지 않는다.
