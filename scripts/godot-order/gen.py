# How docs/GODOT-DEMOS.ko.md of #384 was written, kept for whoever turns it into a script that reads the
# document's own rows. Not part of the engine; nothing runs it. The rows (G, more) and costs (COST) are typed here.
#   python3 -I scripts/godot-order/gen.py scripts/godot-order/head.md     (from the repository's root; writes the document)
# Needs godot-demo-projects 64e8cd6 at `root` below: it checks that every demo is listed once.
# facts.py FOLDER prints the nodes, resources and calls each demo uses.
import collections,sys
C,B,U='가능','막힘','모름'
R=lambda p:f'지음 [`{p}`](../{p}/README.md)'
sh='사용자 셰이더'; vp='화면 속 화면'; xr='XR'; t3='3D 안의 글자·그림'; l2='2D 조명'; tex='실행 중 그림에 그리기'; win='창·운영체제 다루기'; tr='번역 자원'; mt='여러 손가락'; aud='소리 효과·분석·입력'
G=[
('2D 게임',[
('2d/dodge_the_creeps','피하기 게임',C,R('proof/demos/dodge')),
('mono/dodge_the_creeps','위와 같은 게임, C#',C,R('proof/demos/dodge')),
('2d/platformer','옆에서 보는 플랫포머',C,R('proof/demos/platformer')+', 분할 화면은 뺌'),
('2d/role_playing_game','격자 이동, 대화, 차례 싸움',C,R('proof/demos/rpg')+', 바람 셰이더는 뺌'),
('2d/pong','탁구',C,'읽음: 움직임, 트리거, 스크립트'),
('mono/pong','위와 같은 게임, C#',C,'GDScript판을 읽음'),
('2d/kinematic_character','걷기·점프, 움직이는 발판, 한쪽 발판',C,'읽음: `ctrl`, `pace`, `oneway`'),
('2d/instancing','누른 자리에 공 떨어뜨리기',C,'읽음, 작은 장면으로 돌려 봄: 스크립트가 `rigid`를 만듦'),
('2d/navigation','누른 자리로 길 찾아가기',C,'읽음, 작은 장면으로 돌려 봄: `nav`가 가는 개체를 스크립트가 옮김'),
('2d/bullet_shower','탄 500개와 마우스를 따르는 주인공',C,'읽음: 움직임, 원 겹침, `w.pointer`'),
('2d/hexagonal_map','육각 타일 위 걷기',B,'육각·마름모 타일'),
('2d/isometric','마름모 타일, 앞뒤 가림, 2D 조명',B,'육각·마름모 타일'),
('2d/navigation_astar','격자 길 찾기와 부드러운 조향, 길을 선으로 그림',U,'스크립트가 찾은 길을 읽을 수 있는지'),
('2d/navigation_mesh_chunks','조각으로 나눈 길 찾기 면',U,'실행 중 조각을 잇는 일'),
('2d/finite_state_machine','상태 기계 캐릭터',U,'스크립트로 될 듯하나 상태 파일을 읽지 않음'),
('2d/physics_platformer','강체 주인공, 시소, 적 타기',U,'강체를 걷는 주인공으로 쓰는 일'),
('2d/physics_tests','2D 물리 시험 모음',U,'시험이 많아 하나씩 봐야 함'),
('2d/dynamic_tilemap_layers','숨은 방 타일 층이 옅어짐',U,'타일 층 하나의 투명도와 충돌 끄기'),
('2d/tween','트윈 모음',U,'곡선을 따라가는 트윈'),
('misc/2.5d','2D와 3D를 섞은 2.5D',U,'읽지 않음'),
('mono/2.5d','위와 같음, C#',U,'읽지 않음'),
]),
('2D 그리기',[
('2d/custom_drawing','선·호·글자를 스크립트로 그리기',B,'스크립트로 그리기'),
('2d/drawable_textures','그림에 칠하기',B,tex),
('2d/glow','2D 화면의 빛 번짐',B,'2D 후처리'),
('2d/light2d_as_mask','2D 빛으로 가리기',B,l2),
('2d/lights_and_shadows','2D 빛과 그림자',B,l2),
('2d/screen_space_shaders','화면 전체 셰이더',B,sh),
('2d/sprite_shaders','스프라이트 셰이더',B,sh),
('2d/skeleton','2D 뼈대 캐릭터',B,'2D 뼈대'),
('2d/particles','2D 입자 모음',U,'입자끼리의 모양·꼬리·충돌 하나씩'),
('2d/polygons_lines','다각형과 선, 안티에일리어싱',U,'굵기가 변하는 선과 무늬'),
]),
('3D 게임',[
('3d/squash_the_creeps','밟기 게임',C,'읽음, 작은 장면으로 돌려 봄: 밟으면 사라지고 튀어 오름'),
('mono/squash_the_creeps','위와 같은 게임, C#',C,'GDScript판을 읽음'),
('3d/kinematic_character','3D 걷기·점프',C,'읽음: `ctrl plane=xz`, `eye`, `tiles plane=xz`'),
('3d/navigation','누른 자리로 3D 길 찾기',B,'3D에서 가리킨 곳'),
('3d/ragdoll_physics','래그돌',B,'래그돌'),
('3d/soft_body_physics','천과 말랑한 물체',B,'소프트바디'),
('3d/truck_town','바퀴와 서스펜션 트럭, 견인',B,'바퀴 차량 물리'),
('3d/waypoints','3D 물체를 따라다니는 이름표',B,t3),
('misc/large_world_coordinates','아주 먼 좌표',B,'큰 좌표'),
('3d/platformer','3D 플랫포머',U,'읽지 않음(586줄)'),
('3d/rigidbody_character','강체 주인공과 떨어지는 상자',U,'강체를 걷는 주인공으로 쓰는 일'),
('3d/navigation_mesh_chunks','조각으로 나눈 3D 길 찾기 면',U,'실행 중 조각을 잇는 일'),
('3d/ik','역운동학 네 장면',U,'`ik` 하나로 네 장면이 다 되는지'),
('3d/physics_interpolation','물리 보간, 1인칭 시점',U,'1인칭 시점'),
('3d/physics_tests','3D 물리 시험 모음',U,'시험이 많아 하나씩 봐야 함'),
('3d/voxel','마인크래프트식 복셀',U,'1인칭 시점, 실행 중 메시 만들기'),
]),
('3D 그리기',[
('3d/csg','도형 더하고 빼기',B,'CSG'),
('3d/decals','데칼',B,'데칼'),
('3d/global_illumination','전역 조명',B,'전역 조명'),
('3d/labels_and_texts','3D 글자',B,t3),
('3d/sprites','3D 안의 2D 그림',B,t3),
('3d/lights_and_shadows','면광원, 번지는 그림자, 물리 하늘',B,'면광원·물리 하늘'),
('3d/occlusion_culling_mesh_lod','가린 물체 빼기와 LOD',B,'차폐 컬링'),
('3d/particles','끌개·꼬리·SDF 충돌 입자',B,'3D 입자 끌개·꼬리'),
('3d/trails','3D 꼬리',B,'3D 입자 끌개·꼬리'),
('3d/physical_light_camera_units','실제 단위의 빛과 카메라',B,'물리 단위 빛'),
('3d/procedural_materials','셰이더로 만드는 재질',B,sh),
('3d/sky_shaders','셰이더 구름 하늘',B,sh),
('3d/tonemap_color_correction','톤매퍼 고르기, 3D LUT',B,'톤매퍼 고르기·LUT'),
('3d/variable_rate_shading','가변 음영률',B,'가변 음영률'),
('3d/volumetric_fog','부피 안개',B,'부피 안개'),
('compute/heightmap','컴퓨트 셰이더 지형',B,sh),
('compute/post_shader','컴퓨트 후처리',B,sh),
('compute/texture','컴퓨트 텍스처 물결',B,sh),
('misc/hdr_output','HDR 화면 출력',B,'HDR 출력'),
('3d/antialiasing','안티에일리어싱 비교',U,'`taa` 말고 무엇이 꼭 필요한지'),
('3d/graphics_settings','그래픽 설정 메뉴',U,'실행 중 바꿀 수 있는 설정'),
('3d/material_testers','재질 구슬',U,'재질마다 확인해야 함'),
('3d/visibility_ranges','거리마다 다른 메시',U,'자동 `lod`로 대신할 수 있는지'),
('misc/noise_viewer','잡음 무늬 보기',U,'읽지 않음'),
]),
('화면 나누기와 뷰포트',[
('viewport/2d_in_3d','3D 안의 2D 화면',B,vp),
('viewport/3d_in_2d','2D 안의 3D 화면',B,vp),
('viewport/gui_in_3d','3D 안의 메뉴',B,vp),
('viewport/dynamic_split_screen','움직이는 분할 화면',B,vp),
('viewport/split_screen_input','분할 화면 입력',B,vp),
('viewport/3d_scaling','3D만 낮은 해상도로',U,'`taa`의 화면 비율로 되는지'),
('viewport/screen_capture','게임 안에서 화면 찍기',U,'스크립트가 화면을 읽을 수 있는지'),
]),
('소리',[
('audio/audio_effects','울림·필터 같은 효과',B,'소리 효과'),
('audio/spectrum','주파수 막대',B,'소리 분석'),
('audio/generator','소리 만들어 내기',B,'소리 만들어 내기'),
('audio/mic_record','마이크 녹음',B,'마이크'),
('audio/midi_piano','MIDI 건반',B,'MIDI'),
('audio/device_changer','소리 장치 고르기',B,'소리 장치 고르기'),
('audio/text_to_speech','글 읽어 주기',B,'글 읽어 주기'),
('audio/bpm_sync','박자 맞추기',U,'틱과 소리의 어긋남'),
('audio/rhythm_game','리듬 게임',U,'틱과 소리의 어긋남'),
]),
('메뉴와 글자',[
('gui/gd_paint','그림판',B,tex),
('gui/translation','여러 언어',B,tr),
('gui/pseudolocalization','가짜 번역 시험',B,tr),
('gui/ui_mirroring','오른쪽에서 왼쪽으로 놓는 메뉴',B,tr),
('gui/accessibility','화면 읽기 프로그램 지원',B,'화면 읽기 지원'),
('gui/bidi_and_font_features','양방향 글자와 글꼴 기능',B,'글꼴 세부 설정(가변 글꼴·양방향 덮어쓰기)'),
('gui/control_gallery','컨트롤 모음',B,'색 고르기 칸, 코드 편집 칸, 끌어서 나누는 틀'),
('gui/custom_splash_screen','시작 화면',C,'읽음: `tween`이 끝나면 `when`으로 `load:`'),
('gui/drag_and_drop','색 끌어다 놓기',B,'색 고르기 칸'),
('gui/input_mapping','키 바꾸기 메뉴',B,'키 다시 묶기'),
('gui/msdf_font','확대해도 또렷한 글자',B,'글자 테두리'),
('gui/multiple_resolutions','여러 화면 비율',B,'화면 늘이기 방식 고르기'),
('gui/regex','정규식 놀이터',C,'읽음, 작은 장면으로 돌려 봄: 스크립트의 `RegExp`와 `field` (도움말의 바깥 링크는 못 엶)'),
('gui/rich_text_bbcode','꾸민 글자',B,'꾸민 글자의 표·그림·효과'),
('gui/theming_override','실행 중 메뉴 색 바꾸기',C,'읽음, 작은 장면으로 돌려 봄: 스크립트가 `sprite`와 `theme`의 색을 바꿈 (테두리는 뒤에 깐 상자로)'),
]),
('장면과 저장',[
('loading/scene_changer','장면 바꾸기',C,'읽음: `button`과 `load:`'),
('loading/autoload','장면을 넘어 남는 개체로 장면 바꾸기',C,'읽음: `global`과 `load:`'),
('loading/serialization','저장과 불러오기',C,'읽음: `save` (파일 형식 ini·JSON은 고를 수 없음)'),
('loading/runtime_save_load','실행 중 파일 열기',B,'파일 고르기'),
('loading/load_threaded','뒤에서 불러오기',U,'읽지 않음'),
('loading/threads','스레드로 그림 불러오기',U,'읽지 않음'),
('misc/pause','멈춤',U,'멈춘 동안에도 움직이는 개체를 따로 정하기'),
]),
('여럿이 하기',[
('networking/multiplayer_pong','둘이 하는 탁구',C,'읽음: `players=2`와 릴레이 (주소 대신 방으로 만남)'),
('mono/multiplayer_pong','위와 같은 게임, C#',C,'GDScript판을 읽음'),
('networking/webrtc_minimal','WebRTC 연결',B,'WebRTC'),
('networking/webrtc_signaling','WebRTC 신호 서버',B,'WebRTC'),
('networking/multiplayer_bomber','여럿이 하는 폭탄 게임',U,'읽지 않음(469줄)'),
('networking/websocket_chat','채팅',U,'게임이 글을 주고받을 수 있는지'),
('networking/websocket_minimal','웹소켓 연결',U,'게임이 소켓을 직접 여는 일'),
('networking/websocket_multiplayer','웹소켓 여럿이 하기',U,'읽지 않음'),
]),
('기기와 운영체제',[
('mobile/multitouch_cubes','두 손가락 몸짓',B,mt),
('mobile/multitouch_view','누른 점 모두 보기',B,mt),
('mobile/sensors','기울기·자이로',B,'기울기 센서'),
('mobile/android_iap','앱 안 결제',B,'앱 안 결제'),
('mono/android_iap','앱 안 결제, C#',B,'앱 안 결제'),
('misc/graphics_tablet_input','펜 압력',B,'펜 압력'),
('misc/multiple_windows','여러 창',B,'창 다루기'),
('misc/window_management','창 다루기',B,'창 다루기'),
('misc/os_test','운영체제 정보',B,'운영체제 정보'),
('misc/joypads','패드 시험 도구',U,'정해지지 않은 단추·축 보기'),
('misc/custom_logging','게임 안 기록 창',U,'읽지 않음'),
]),
('XR',[(f'xr/{n}',d,B,xr) for n,d in [('mobile_vr_interface_demo','휴대전화 VR'),('openxr_binding_modifier_demo','조작 묶음'),('openxr_character_centric_movement','캐릭터 중심 이동'),('openxr_composition_layers','합성 층'),('openxr_hand_tracking_demo','손 추적'),('openxr_origin_centric_movement','원점 중심 이동'),('openxr_passthrough','바깥 보기'),('openxr_render_models','조종기 모델'),('openxr_spectator_view','관전 화면'),('webxr','웹 XR')]]),
('편집기',[
('plugins','편집기 플러그인 넷',B,'편집기 플러그인'),
('misc/matrix_transform','편집기 안에서만 보는 행렬 놀이터',U,'실행하는 데모가 아님'),
]),
]
more={
'2d/isometric':[l2],'2d/drawable_textures':[vp],'gui/gd_paint':['파일 고르기','색 고르기 칸'],'misc/graphics_tablet_input':['색 고르기 칸'],
'3d/navigation':['실행 중 메시 만들기'],'3d/ragdoll_physics':['전역 조명'],'3d/truck_town':['데칼'],'misc/large_world_coordinates':[t3],
'3d/decals':['반사 프로브'],'3d/global_illumination':['반사 프로브','데칼'],'3d/labels_and_texts':[sh],'3d/sprites':[sh],
'3d/particles':['데칼'],'3d/trails':[sh,t3],'3d/procedural_materials':[vp,'반사 프로브'],'3d/sky_shaders':[t3],
'3d/tonemap_color_correction':['색 고르기 칸',sh,t3,'반사 프로브'],'3d/variable_rate_shading':[xr],'3d/volumetric_fog':[sh],'misc/hdr_output':[sh,vp],
'viewport/dynamic_split_screen':[sh,t3],'viewport/gui_in_3d':['3D에서 가리킨 곳'],'loading/runtime_save_load':[vp],'mobile/multitouch_cubes':[vp],
'xr/openxr_binding_modifier_demo':[vp],'xr/openxr_character_centric_movement':[sh],'xr/openxr_composition_layers':[vp,sh],
'xr/openxr_hand_tracking_demo':[t3],'xr/openxr_origin_centric_movement':[sh],'xr/openxr_passthrough':[sh,t3],'xr/openxr_spectator_view':[vp,sh]}
for _,g in G:
    for i,r in enumerate(g):
        if r[0] in more: assert r[2]==B,r; g[i]=(*r[:3],', '.join([r[3]]+more.pop(r[0])))
assert not more,more
rows=[r for _,g in G for r in g]
import subprocess,os
root='/home/user/godotengine/godot-demo-projects'
have={os.path.relpath(d,root) for d,_,f in os.walk(root) if 'project.godot' in f}
names=[r[0] for r in rows]
assert len(names)==len(set(names)); assert set(names)==have,(have-set(names),set(names)-have)
n=lambda g,s:sum(r[2]==s for r in g)
out=[]
for t,g in G:
    out.append(f'\n### {t}\n\n| 데모 | 내용 | 지금 | 근거, 막는 기능, 또는 볼 것 |\n|---|---|---|---|')
    out+= [f'| `{a}` | {b} | {c} | {d} |' for a,b,c,d in sorted(g,key=lambda r:[C,B,U].index(r[2]))]
need={r[0]:set(r[3].split(', ')) for r in rows if r[2]==B}
bl=collections.Counter(k for v in need.values() for k in v)
alone=collections.Counter(next(iter(v)) for v in need.values() if len(v)==1)
summ='| 종류 | 가능 | 막힘 | 모름 | 데모 |\n|---|---|---|---|---|\n'+'\n'.join(f'| {t} | {n(g,C)} | {n(g,B)} | {n(g,U)} | {len(g)} |' for t,g in G)+f'\n| 모두 | {n(rows,C)} | {n(rows,B)} | {n(rows,U)} | {len(rows)} |'
have2=set();left=dict(need);order=[];tot=0
while left:
    opens={k:sum(v-have2=={k} for v in left.values()) for k in bl if k not in have2}
    if len(opens)>1: opens.pop(xr,None)
    if max(opens.values())==0 and xr not in have2 and not any(xr not in v for v in left.values()): opens={xr:1}
    k=max(opens,key=lambda k:(opens[k],sum(k in v for v in left.values()),k))
    have2.add(k); now=[d for d,v in left.items() if v<=have2]; tot+=len(now); order.append((k,len(now),tot))
    for d in now: del left[d]
COST={'사용자 셰이더': ('큼', '렌더러 둘과 해시 밖의 그림 검사를 함께 늘려야 한다'), '화면 속 화면': ('큼', '카메라 하나가 화면 전체를 그리는 짜임을 바꿔야 한다'), '3D 안의 글자·그림': ('중간', '글자와 그림을 3D 장면의 면으로 두 렌더러에 그린다'), '번역 자원': ('중간', '말마다 글 표를 두는 것은 작지만, 셋을 다 열려면 메뉴 좌우 뒤집기도 필요하다'), '색 고르기 칸': ('작음', '있는 `slider`와 `list` 옆에 칸 하나를 더한다'), '2D 조명': ('중간', '2D 그림 위에 빛과 그림자 층을 더한다'), '창 다루기': ('중간', '브라우저가 막는 것이 많아 데스크톱 쪽에서 해야 한다'), '육각·마름모 타일': ('중간', '타일의 그리기, 충돌, 앞뒤 순서가 모두 네모를 가정한다'), '여러 손가락': ('작음', '포인터 하나인 입력 줄을 여럿으로 늘린다'), '앱 안 결제': ('큼', '안드로이드로 내보내기부터 없다'), 'WebRTC': ('중간', '지금 릴레이 옆에 연결 방식 하나를 더한다'), '반사 프로브': ('중간', '환경 맵을 자리마다 굽고 섞는다'), '데칼': ('중간', '면에 그림을 비추는 단계를 더한다'), '3D 입자 끌개·꼬리': ('중간', '입자에 힘과 꼬리 모양을 더한다'), '파일 고르기': ('작음', '고른 파일 내용을 입력으로 기록하는 일이 핵심이다'), '실행 중 그림에 그리기': ('중간', '그린 그림을 상태로 저장하고 해시해야 한다'), '전역 조명': ('큼', '빛을 굽거나 실시간으로 계산하는 체계가 새로 필요하다'), '3D에서 가리킨 곳': ('작음', '감독 도구에 있는 광선 고르기를 게임 입력으로 낸다'), 'XR': ('큼', '기기 없이는 검증할 수 없어 맨 뒤에 둔다')}
top='| 순서 | 기능 | 걸린 데모 | 이것만 하면 열림 | 이 순서로 하면 새로 열림 | 누계 | 비용(어림) |\n|---|---|---|---|---|---|---|\n'+'\n'.join(f'| {i+1 if k!=xr else "끝"} | {k} | {bl[k]} | {alone[k]} | {o} | {t} | {COST[k][0]}: {COST[k][1]} |' for i,(k,o,t) in enumerate(order) if bl[k]>1)
one=', '.join(k for k,o,t in order if bl[k]==1)
built=sum(r[2]==C and r[3].startswith('지음') for r in rows)
doc=open(sys.argv[1]).read().replace('@SUM@',summ).replace('@TOP@',top).replace('@ONE@',one).replace('@ROWS@','\n'.join(out).strip()).replace('@BUILT@',str(built)).replace('@READ@',str(n(rows,C)-built)).replace('@N@',str(len(rows))).replace('@C@',str(n(rows,C))).replace('@B@',str(n(rows,B))).replace('@U@',str(n(rows,U)))
open('docs/GODOT-DEMOS.ko.md','w').write(doc)
print(summ);print(top);print(one)
