# #526, #529의 3d37948을 합친 head (재기 전에 적음, 12-23)

- **R 얼음이 섞인 `plane=xz` 바닥의 멎음**(`icefloor.ts`, Box3D와 Rapier): 공 0.5칸, 상자 0.6칸, 다섯 층 더미 0.7칸을 온전히 찬 자리에 놓고 600틱. 땅이 섞인 지도(칸마다, 덩어리로, 계단)에서 0.05칸 넘게 밀려난 판이, 같은 지도에서 `surface`를 뺀 것 + 2√합 이하. 0.03칸 넘게 가라앉은 판도 같다.
- **M 지나가기**: 마찰 없는 상자 1칸과 공 0.5칸이 두 땅의 경계를 지난다. 갈 길의 80%도 못 간 판이 main(a4c33a7)의 보통 타일 + 2√합 이하.
- **X 얼음 경계**: `review-526b/common.ts`에서 멈춰 선 판 Rapier 0/58. `new.ts`의 B1, 20% 넘게 어긋난 판이 Rapier 2D 34, 3D 22, Box3D 14, Box2D 0에서 2√합 넘게 늘지 않는다.
- **H**: `surface`가 없는 장면의 해시가 3d37948과 같다(다른 판 0). 1·2·4스레드와 compat의 해시가 `surface`가 있는 더미에서도 같다.
- **W**: `surface`가 있는 지도에서 도중에 칸과 `surface`를 바꾸고 되감은 뒤 다른 해시 0.
- `tests/surface.test.ts`, `tests/tileseams.test.ts`, `hashes.ts --check` 통과.
