# Godot 공식 데모로 본 목표

목표는 "Godot으로 만들 수 있는 게임은 에이전트가 Kiln으로 혼자 만들 수 있다"이다(사용자, 2026-12-22). 이 표는 그 거리를 Godot 공식 데모로 잰다. 2026-12-22에 [godotengine/godot-demo-projects](https://github.com/godotengine/godot-demo-projects) `64e8cd6`(2026-12-11)의 프로젝트 140개를 모두 적었다.

**가능 21, 막힘 82, 모름 37.** 가능 가운데 4개는 다시 만들어 본 것이고, **17개는 스크립트를 읽고 내린 판단이다**. 모름이 많은 것은 이름만 보고 짐작하지 않았기 때문이다.

## 칸의 뜻

- **가능**: `proof/demos`에 다시 만들었거나(지음), 데모의 스크립트를 읽고 쓰는 기능이 모두 Kiln에 있음을 확인했다(읽음). "읽음"은 아직 만든 것이 아니고, 에이전트가 혼자 만들었다는 뜻도 아니다.
- **막힘**: 데모가 보여 주려는 기능이 Kiln에 없다. 설명과 쓰는 노드로 그 기능을 정한 뒤, `src/`·`web/`과 컴포넌트 목록에서 찾아 없는 것을 확인했다. 장면에 놓인 노드 가운데 Kiln에 없는 것도 함께 적었다. 다른 것으로 바꿔도 되는 노드(CSG로 만든 벽, 절차적 하늘)는 세지 않았다.
- **모름**: 위 둘을 확인하지 못했다. 무엇을 보면 정해지는지 적었다.

데모는 기능을 보여 주는 견본이 많아서 이 수는 "만들 수 있는 게임의 비율"이 아니다.

## 종류별

| 종류 | 가능 | 막힘 | 모름 | 데모 |
|---|---|---|---|---|
| 2D 게임 | 10 | 2 | 9 | 21 |
| 2D 그리기 | 0 | 8 | 2 | 10 |
| 3D 게임 | 3 | 6 | 7 | 16 |
| 3D 그리기 | 0 | 19 | 5 | 24 |
| 화면 나누기와 뷰포트 | 0 | 5 | 2 | 7 |
| 소리 | 0 | 7 | 2 | 9 |
| 메뉴와 글자 | 3 | 12 | 0 | 15 |
| 장면과 저장 | 3 | 1 | 3 | 7 |
| 여럿이 하기 | 2 | 2 | 4 | 8 |
| 기기와 운영체제 | 0 | 9 | 2 | 11 |
| XR | 0 | 10 | 0 | 10 |
| 편집기 | 0 | 1 | 1 | 2 |
| 모두 | 21 | 82 | 37 | 140 |

## 다음 하나를 하면 몇 개가 새로 열리나

한 데모에 필요한 기능이 여럿이면 모두 있어야 열린다. 순서는 매번 새로 열리는 데모가 가장 많은 기능을 고른 것이고, 같으면 걸린 데모가 많은 쪽이다. 비용은 순서에 넣지 않고 옆에 어림으로 적었다(작음, 중간, 큼). 재거나 설계해 본 값이 아니다. 둘 이상에 걸린 기능만 적었다. **XR은 기기 없이 검증할 수 없어 수와 상관없이 맨 뒤에 둔다.**

| 순서 | 기능 | 걸린 데모 | 이것만 하면 열림 | 이 순서로 하면 새로 열림 | 누계 | 비용(어림) |
|---|---|---|---|---|---|---|
| 1 | 사용자 셰이더 | 19 | 5 | 5 | 5 | 큼: 렌더러 둘과 해시 밖의 그림 검사를 함께 늘려야 한다 |
| 2 | 3D 안의 글자·그림 | 10 | 1 | 4 | 9 | 중간: 글자와 그림을 3D 장면의 면으로 두 렌더러에 그린다 |
| 3 | 화면 속 화면 | 13 | 3 | 4 | 13 | 큼: 카메라 하나가 화면 전체를 그리는 짜임을 바꿔야 한다 |
| 4 | 번역 자원 | 3 | 3 | 3 | 16 | 중간: 말마다 글 표를 두는 것은 작지만, 셋을 다 열려면 메뉴 좌우 뒤집기도 필요하다 |
| 5 | 2D 조명 | 3 | 2 | 2 | 18 | 중간: 2D 그림 위에 빛과 그림자 층을 더한다 |
| 6 | 창 다루기 | 2 | 2 | 2 | 20 | 중간: 브라우저가 막는 것이 많아 데스크톱 쪽에서 해야 한다 |
| 7 | 육각·마름모 타일 | 2 | 1 | 2 | 22 | 중간: 타일의 그리기, 충돌, 앞뒤 순서가 모두 네모를 가정한다 |
| 8 | 여러 손가락 | 2 | 1 | 2 | 24 | 작음: 포인터 하나인 입력 줄을 여럿으로 늘린다 |
| 9 | 앱 안 결제 | 2 | 2 | 2 | 26 | 큼: 안드로이드로 내보내기부터 없다 |
| 10 | WebRTC | 2 | 2 | 2 | 28 | 중간: 지금 릴레이 옆에 연결 방식 하나를 더한다 |
| 11 | 색 고르기 칸 | 5 | 1 | 1 | 29 | 작음: 있는 `slider`와 `list` 옆에 칸 하나를 더한다 |
| 12 | 반사 프로브 | 4 | 0 | 1 | 30 | 중간: 환경 맵을 자리마다 굽고 섞는다 |
| 13 | 데칼 | 4 | 0 | 1 | 31 | 중간: 면에 그림을 비추는 단계를 더한다 |
| 14 | 3D 입자 끌개·꼬리 | 2 | 0 | 2 | 33 | 중간: 입자에 힘과 꼬리 모양을 더한다 |
| 15 | 파일 고르기 | 2 | 0 | 1 | 34 | 작음: 고른 파일 내용을 입력으로 기록하는 일이 핵심이다 |
| 16 | 실행 중 그림에 그리기 | 2 | 0 | 2 | 36 | 중간: 그린 그림을 상태로 저장하고 해시해야 한다 |
| 17 | 전역 조명 | 2 | 0 | 1 | 37 | 큼: 빛을 굽거나 실시간으로 계산하는 체계가 새로 필요하다 |
| 18 | 3D에서 가리킨 곳 | 2 | 0 | 1 | 38 | 작음: 감독 도구에 있는 광선 고르기를 게임 입력으로 낸다 |
| 끝 | XR | 11 | 3 | 10 | 81 | 큼: 기기 없이는 검증할 수 없어 맨 뒤에 둔다 |

데모 하나에만 걸린 기능: 화면 읽기 지원, 화면 늘이기 방식 고르기, 편집기 플러그인, 펜 압력, 톤매퍼 고르기·LUT, 키 다시 묶기, 큰 좌표, 차폐 컬링, 운영체제 정보, 실행 중 메시 만들기, 스크립트로 그리기, 소프트바디, 소리 효과, 소리 장치 고르기, 소리 분석, 소리 만들어 내기, 부피 안개, 바퀴 차량 물리, 물리 단위 빛, 면광원·물리 하늘, 마이크, 래그돌, 꾸민 글자의 표·그림·효과, 기울기 센서, 글자 테두리, 글꼴 세부 설정(가변 글꼴·양방향 덮어쓰기), 글 읽어 주기, MIDI, HDR 출력, CSG, 2D 후처리, 2D 뼈대, 코드 편집 칸, 끌어서 나누는 틀, 가변 음영률.

"열림"은 적어 둔 기능이 다 생긴다는 뜻이다. 만들어 보면 다른 이유가 나올 수 있다.

## 일부 줄과의 관계

`docs/PARITY.md`의 원래 일부 12줄 가운데 막힌 데모가 걸린 것은 넷이다: UI(`gui/`의 막힘 가운데 번역과 그림판을 뺀 8개), 후처리(`2d/glow`, `3d/volumetric_fog`, `3d/tonemap_color_correction`, `misc/hdr_output`), 빛과 그림자(`3d/lights_and_shadows`), 데스크톱 실행 파일(`misc/multiple_windows`, `misc/window_management`). IK와 PBR 줄에는 모름인 데모가 걸려 있어 읽어 봐야 순서가 정해진다. 데모를 가장 많이 여는 기능은 12줄 밖에 있어, 그중 다섯(XR, 사용자 셰이더, 화면 속 화면, 3D 글자, 2D 조명)을 점수판에 none으로 더했다.

## 데모마다

### 2D 게임

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `2d/dodge_the_creeps` | 피하기 게임 | 가능 | 지음 [`proof/demos/dodge`](../proof/demos/dodge/README.md) |
| `mono/dodge_the_creeps` | 위와 같은 게임, C# | 가능 | 지음 [`proof/demos/dodge`](../proof/demos/dodge/README.md) |
| `2d/platformer` | 옆에서 보는 플랫포머 | 가능 | 지음 [`proof/demos/platformer`](../proof/demos/platformer/README.md), 분할 화면은 뺌 |
| `2d/role_playing_game` | 격자 이동, 대화, 차례 싸움 | 가능 | 지음 [`proof/demos/rpg`](../proof/demos/rpg/README.md), 바람 셰이더는 뺌 |
| `2d/pong` | 탁구 | 가능 | 읽음: 움직임, 트리거, 스크립트 |
| `mono/pong` | 위와 같은 게임, C# | 가능 | GDScript판을 읽음 |
| `2d/kinematic_character` | 걷기·점프, 움직이는 발판, 한쪽 발판 | 가능 | 읽음: `ctrl`, `pace`, `oneway` |
| `2d/instancing` | 누른 자리에 공 떨어뜨리기 | 가능 | 읽음, 작은 장면으로 돌려 봄: 스크립트가 `rigid`를 만듦 |
| `2d/navigation` | 누른 자리로 길 찾아가기 | 가능 | 읽음, 작은 장면으로 돌려 봄: `nav`가 가는 개체를 스크립트가 옮김 |
| `2d/bullet_shower` | 탄 500개와 마우스를 따르는 주인공 | 가능 | 읽음: 움직임, 원 겹침, `w.pointer` |
| `2d/hexagonal_map` | 육각 타일 위 걷기 | 막힘 | 육각·마름모 타일 |
| `2d/isometric` | 마름모 타일, 앞뒤 가림, 2D 조명 | 막힘 | 육각·마름모 타일, 2D 조명 |
| `2d/navigation_astar` | 격자 길 찾기와 부드러운 조향, 길을 선으로 그림 | 모름 | 스크립트가 찾은 길을 읽을 수 있는지 |
| `2d/navigation_mesh_chunks` | 조각으로 나눈 길 찾기 면 | 모름 | 실행 중 조각을 잇는 일 |
| `2d/finite_state_machine` | 상태 기계 캐릭터 | 모름 | 스크립트로 될 듯하나 상태 파일을 읽지 않음 |
| `2d/physics_platformer` | 강체 주인공, 시소, 적 타기 | 모름 | 강체를 걷는 주인공으로 쓰는 일 |
| `2d/physics_tests` | 2D 물리 시험 모음 | 모름 | 시험이 많아 하나씩 봐야 함 |
| `2d/dynamic_tilemap_layers` | 숨은 방 타일 층이 옅어짐 | 모름 | 타일 층 하나의 투명도와 충돌 끄기 |
| `2d/tween` | 트윈 모음 | 모름 | 곡선을 따라가는 트윈 |
| `misc/2.5d` | 2D와 3D를 섞은 2.5D | 모름 | 읽지 않음 |
| `mono/2.5d` | 위와 같음, C# | 모름 | 읽지 않음 |

### 2D 그리기

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `2d/custom_drawing` | 선·호·글자를 스크립트로 그리기 | 막힘 | 스크립트로 그리기 |
| `2d/drawable_textures` | 그림에 칠하기 | 막힘 | 실행 중 그림에 그리기, 화면 속 화면 |
| `2d/glow` | 2D 화면의 빛 번짐 | 막힘 | 2D 후처리 |
| `2d/light2d_as_mask` | 2D 빛으로 가리기 | 막힘 | 2D 조명 |
| `2d/lights_and_shadows` | 2D 빛과 그림자 | 막힘 | 2D 조명 |
| `2d/screen_space_shaders` | 화면 전체 셰이더 | 막힘 | 사용자 셰이더 |
| `2d/sprite_shaders` | 스프라이트 셰이더 | 막힘 | 사용자 셰이더 |
| `2d/skeleton` | 2D 뼈대 캐릭터 | 막힘 | 2D 뼈대 |
| `2d/particles` | 2D 입자 모음 | 모름 | 입자끼리의 모양·꼬리·충돌 하나씩 |
| `2d/polygons_lines` | 다각형과 선, 안티에일리어싱 | 모름 | 굵기가 변하는 선과 무늬 |

### 3D 게임

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `3d/squash_the_creeps` | 밟기 게임 | 가능 | 읽음, 작은 장면으로 돌려 봄: 밟으면 사라지고 튀어 오름 |
| `mono/squash_the_creeps` | 위와 같은 게임, C# | 가능 | GDScript판을 읽음 |
| `3d/kinematic_character` | 3D 걷기·점프 | 가능 | 읽음: `ctrl plane=xz`, `eye`, `tiles plane=xz` |
| `3d/navigation` | 누른 자리로 3D 길 찾기 | 막힘 | 3D에서 가리킨 곳, 실행 중 메시 만들기 |
| `3d/ragdoll_physics` | 래그돌 | 막힘 | 래그돌, 전역 조명 |
| `3d/soft_body_physics` | 천과 말랑한 물체 | 막힘 | 소프트바디 |
| `3d/truck_town` | 바퀴와 서스펜션 트럭, 견인 | 막힘 | 바퀴 차량 물리, 데칼 |
| `3d/waypoints` | 3D 물체를 따라다니는 이름표 | 막힘 | 3D 안의 글자·그림 |
| `misc/large_world_coordinates` | 아주 먼 좌표 | 막힘 | 큰 좌표, 3D 안의 글자·그림 |
| `3d/platformer` | 3D 플랫포머 | 모름 | 읽지 않음(586줄) |
| `3d/rigidbody_character` | 강체 주인공과 떨어지는 상자 | 모름 | 강체를 걷는 주인공으로 쓰는 일 |
| `3d/navigation_mesh_chunks` | 조각으로 나눈 3D 길 찾기 면 | 모름 | 실행 중 조각을 잇는 일 |
| `3d/ik` | 역운동학 네 장면 | 모름 | `ik` 하나로 네 장면이 다 되는지 |
| `3d/physics_interpolation` | 물리 보간, 1인칭 시점 | 모름 | 1인칭 시점 |
| `3d/physics_tests` | 3D 물리 시험 모음 | 모름 | 시험이 많아 하나씩 봐야 함 |
| `3d/voxel` | 마인크래프트식 복셀 | 모름 | 1인칭 시점, 실행 중 메시 만들기 |

### 3D 그리기

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `3d/csg` | 도형 더하고 빼기 | 막힘 | CSG |
| `3d/decals` | 데칼 | 막힘 | 데칼, 반사 프로브 |
| `3d/global_illumination` | 전역 조명 | 막힘 | 전역 조명, 반사 프로브, 데칼 |
| `3d/labels_and_texts` | 3D 글자 | 막힘 | 3D 안의 글자·그림, 사용자 셰이더 |
| `3d/sprites` | 3D 안의 2D 그림 | 막힘 | 3D 안의 글자·그림, 사용자 셰이더 |
| `3d/lights_and_shadows` | 면광원, 번지는 그림자, 물리 하늘 | 막힘 | 면광원·물리 하늘 |
| `3d/occlusion_culling_mesh_lod` | 가린 물체 빼기와 LOD | 막힘 | 차폐 컬링 |
| `3d/particles` | 끌개·꼬리·SDF 충돌 입자 | 막힘 | 3D 입자 끌개·꼬리, 데칼 |
| `3d/trails` | 3D 꼬리 | 막힘 | 3D 입자 끌개·꼬리, 사용자 셰이더, 3D 안의 글자·그림 |
| `3d/physical_light_camera_units` | 실제 단위의 빛과 카메라 | 막힘 | 물리 단위 빛 |
| `3d/procedural_materials` | 셰이더로 만드는 재질 | 막힘 | 사용자 셰이더, 화면 속 화면, 반사 프로브 |
| `3d/sky_shaders` | 셰이더 구름 하늘 | 막힘 | 사용자 셰이더, 3D 안의 글자·그림 |
| `3d/tonemap_color_correction` | 톤매퍼 고르기, 3D LUT | 막힘 | 톤매퍼 고르기·LUT, 색 고르기 칸, 사용자 셰이더, 3D 안의 글자·그림, 반사 프로브 |
| `3d/variable_rate_shading` | 가변 음영률 | 막힘 | 가변 음영률, XR |
| `3d/volumetric_fog` | 부피 안개 | 막힘 | 부피 안개, 사용자 셰이더 |
| `compute/heightmap` | 컴퓨트 셰이더 지형 | 막힘 | 사용자 셰이더 |
| `compute/post_shader` | 컴퓨트 후처리 | 막힘 | 사용자 셰이더 |
| `compute/texture` | 컴퓨트 텍스처 물결 | 막힘 | 사용자 셰이더 |
| `misc/hdr_output` | HDR 화면 출력 | 막힘 | HDR 출력, 사용자 셰이더, 화면 속 화면 |
| `3d/antialiasing` | 안티에일리어싱 비교 | 모름 | `taa` 말고 무엇이 꼭 필요한지 |
| `3d/graphics_settings` | 그래픽 설정 메뉴 | 모름 | 실행 중 바꿀 수 있는 설정 |
| `3d/material_testers` | 재질 구슬 | 모름 | 재질마다 확인해야 함 |
| `3d/visibility_ranges` | 거리마다 다른 메시 | 모름 | 자동 `lod`로 대신할 수 있는지 |
| `misc/noise_viewer` | 잡음 무늬 보기 | 모름 | 읽지 않음 |

### 화면 나누기와 뷰포트

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `viewport/2d_in_3d` | 3D 안의 2D 화면 | 막힘 | 화면 속 화면 |
| `viewport/3d_in_2d` | 2D 안의 3D 화면 | 막힘 | 화면 속 화면 |
| `viewport/gui_in_3d` | 3D 안의 메뉴 | 막힘 | 화면 속 화면, 3D에서 가리킨 곳 |
| `viewport/dynamic_split_screen` | 움직이는 분할 화면 | 막힘 | 화면 속 화면, 사용자 셰이더, 3D 안의 글자·그림 |
| `viewport/split_screen_input` | 분할 화면 입력 | 막힘 | 화면 속 화면 |
| `viewport/3d_scaling` | 3D만 낮은 해상도로 | 모름 | `taa`의 화면 비율로 되는지 |
| `viewport/screen_capture` | 게임 안에서 화면 찍기 | 모름 | 스크립트가 화면을 읽을 수 있는지 |

### 소리

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `audio/audio_effects` | 울림·필터 같은 효과 | 막힘 | 소리 효과 |
| `audio/spectrum` | 주파수 막대 | 막힘 | 소리 분석 |
| `audio/generator` | 소리 만들어 내기 | 막힘 | 소리 만들어 내기 |
| `audio/mic_record` | 마이크 녹음 | 막힘 | 마이크 |
| `audio/midi_piano` | MIDI 건반 | 막힘 | MIDI |
| `audio/device_changer` | 소리 장치 고르기 | 막힘 | 소리 장치 고르기 |
| `audio/text_to_speech` | 글 읽어 주기 | 막힘 | 글 읽어 주기 |
| `audio/bpm_sync` | 박자 맞추기 | 모름 | 틱과 소리의 어긋남 |
| `audio/rhythm_game` | 리듬 게임 | 모름 | 틱과 소리의 어긋남 |

### 메뉴와 글자

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `gui/custom_splash_screen` | 시작 화면 | 가능 | 읽음: `tween`이 끝나면 `when`으로 `load:` |
| `gui/regex` | 정규식 놀이터 | 가능 | 읽음, 작은 장면으로 돌려 봄: 스크립트의 `RegExp`와 `field` (도움말의 바깥 링크는 못 엶) |
| `gui/theming_override` | 실행 중 메뉴 색 바꾸기 | 가능 | 읽음, 작은 장면으로 돌려 봄: 스크립트가 `sprite`와 `theme`의 색을 바꿈 (테두리는 뒤에 깐 상자로) |
| `gui/gd_paint` | 그림판 | 막힘 | 실행 중 그림에 그리기, 파일 고르기, 색 고르기 칸 |
| `gui/translation` | 여러 언어 | 막힘 | 번역 자원 |
| `gui/pseudolocalization` | 가짜 번역 시험 | 막힘 | 번역 자원 |
| `gui/ui_mirroring` | 오른쪽에서 왼쪽으로 놓는 메뉴 | 막힘 | 번역 자원 |
| `gui/accessibility` | 화면 읽기 프로그램 지원 | 막힘 | 화면 읽기 지원 |
| `gui/bidi_and_font_features` | 양방향 글자와 글꼴 기능 | 막힘 | 글꼴 세부 설정(가변 글꼴·양방향 덮어쓰기) |
| `gui/control_gallery` | 컨트롤 모음 | 막힘 | 색 고르기 칸, 코드 편집 칸, 끌어서 나누는 틀 |
| `gui/drag_and_drop` | 색 끌어다 놓기 | 막힘 | 색 고르기 칸 |
| `gui/input_mapping` | 키 바꾸기 메뉴 | 막힘 | 키 다시 묶기 |
| `gui/msdf_font` | 확대해도 또렷한 글자 | 막힘 | 글자 테두리 |
| `gui/multiple_resolutions` | 여러 화면 비율 | 막힘 | 화면 늘이기 방식 고르기 |
| `gui/rich_text_bbcode` | 꾸민 글자 | 막힘 | 꾸민 글자의 표·그림·효과 |

### 장면과 저장

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `loading/scene_changer` | 장면 바꾸기 | 가능 | 읽음: `button`과 `load:` |
| `loading/autoload` | 장면을 넘어 남는 개체로 장면 바꾸기 | 가능 | 읽음: `global`과 `load:` |
| `loading/serialization` | 저장과 불러오기 | 가능 | 읽음: `save` (파일 형식 ini·JSON은 고를 수 없음) |
| `loading/runtime_save_load` | 실행 중 파일 열기 | 막힘 | 파일 고르기, 화면 속 화면 |
| `loading/load_threaded` | 뒤에서 불러오기 | 모름 | 읽지 않음 |
| `loading/threads` | 스레드로 그림 불러오기 | 모름 | 읽지 않음 |
| `misc/pause` | 멈춤 | 모름 | 멈춘 동안에도 움직이는 개체를 따로 정하기 |

### 여럿이 하기

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `networking/multiplayer_pong` | 둘이 하는 탁구 | 가능 | 읽음: `players=2`와 릴레이 (주소 대신 방으로 만남) |
| `mono/multiplayer_pong` | 위와 같은 게임, C# | 가능 | GDScript판을 읽음 |
| `networking/webrtc_minimal` | WebRTC 연결 | 막힘 | WebRTC |
| `networking/webrtc_signaling` | WebRTC 신호 서버 | 막힘 | WebRTC |
| `networking/multiplayer_bomber` | 여럿이 하는 폭탄 게임 | 모름 | 읽지 않음(469줄) |
| `networking/websocket_chat` | 채팅 | 모름 | 게임이 글을 주고받을 수 있는지 |
| `networking/websocket_minimal` | 웹소켓 연결 | 모름 | 게임이 소켓을 직접 여는 일 |
| `networking/websocket_multiplayer` | 웹소켓 여럿이 하기 | 모름 | 읽지 않음 |

### 기기와 운영체제

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `mobile/multitouch_cubes` | 두 손가락 몸짓 | 막힘 | 여러 손가락, 화면 속 화면 |
| `mobile/multitouch_view` | 누른 점 모두 보기 | 막힘 | 여러 손가락 |
| `mobile/sensors` | 기울기·자이로 | 막힘 | 기울기 센서 |
| `mobile/android_iap` | 앱 안 결제 | 막힘 | 앱 안 결제 |
| `mono/android_iap` | 앱 안 결제, C# | 막힘 | 앱 안 결제 |
| `misc/graphics_tablet_input` | 펜 압력 | 막힘 | 펜 압력, 색 고르기 칸 |
| `misc/multiple_windows` | 여러 창 | 막힘 | 창 다루기 |
| `misc/window_management` | 창 다루기 | 막힘 | 창 다루기 |
| `misc/os_test` | 운영체제 정보 | 막힘 | 운영체제 정보 |
| `misc/joypads` | 패드 시험 도구 | 모름 | 정해지지 않은 단추·축 보기 |
| `misc/custom_logging` | 게임 안 기록 창 | 모름 | 읽지 않음 |

### XR

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `xr/mobile_vr_interface_demo` | 휴대전화 VR | 막힘 | XR |
| `xr/openxr_binding_modifier_demo` | 조작 묶음 | 막힘 | XR, 화면 속 화면 |
| `xr/openxr_character_centric_movement` | 캐릭터 중심 이동 | 막힘 | XR, 사용자 셰이더 |
| `xr/openxr_composition_layers` | 합성 층 | 막힘 | XR, 화면 속 화면, 사용자 셰이더 |
| `xr/openxr_hand_tracking_demo` | 손 추적 | 막힘 | XR, 3D 안의 글자·그림 |
| `xr/openxr_origin_centric_movement` | 원점 중심 이동 | 막힘 | XR, 사용자 셰이더 |
| `xr/openxr_passthrough` | 바깥 보기 | 막힘 | XR, 사용자 셰이더, 3D 안의 글자·그림 |
| `xr/openxr_render_models` | 조종기 모델 | 막힘 | XR |
| `xr/openxr_spectator_view` | 관전 화면 | 막힘 | XR, 화면 속 화면, 사용자 셰이더 |
| `xr/webxr` | 웹 XR | 막힘 | XR |

### 편집기

| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |
|---|---|---|---|
| `plugins` | 편집기 플러그인 넷 | 막힘 | 편집기 플러그인 |
| `misc/matrix_transform` | 편집기 안에서만 보는 행렬 놀이터 | 모름 | 실행하는 데모가 아님 |
