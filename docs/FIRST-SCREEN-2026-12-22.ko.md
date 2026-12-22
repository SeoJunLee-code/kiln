# 첫 화면: 사람이 만든 게임과 무엇이 다른가 (2026-12-22)

목표 10번("첫 화면만 봐서는 AI가 만든 게임인 줄 모른다")을 재는 법과 첫 측정이다. 모델 판정은 쓰지 않았다. API 지출 $0.

## 결론

에이전트가 Kiln으로 만든 게임의 첫 화면은 **열 칸 중 아홉 칸이 아무것도 없는 한 색**이다. 사람이 만든 게임은 설계용에서 0칸, 확인용에서 두 칸 남짓이다.
비교 실험의 게임 26개(H3·S1·S2·S4)는 전부 그림, 소리, 글자 크기 지정, 입자가 0개였다. 엔진에 있는 기능을 에이전트가 쓰지 않은 것이다.

단, 여기서 고정한 "밋밋함" 규칙은 **사람이 만든 게임인지 가려내는 판정기로는 쓸 수 없다**(확인용 사람 게임 21개 중 10개가 걸렸다). 틈의 크기를 재는 데만 쓴다.

## 잣대

`node scripts/firstscreen.ts 이름=폴더 ...`가 PNG의 픽셀만 센다. 모든 화면은 먼저 세로 360으로 줄인다.

| 이름 | 뜻 |
|---|---|
| one | 가장 많은 색 하나가 덮는 넓이 |
| flat | 12x12 칸 중 안이 한 색인 칸 |
| soft | 조금씩 변하는 칸(그러데이션, 옅은 무늬) |
| busy | 뚜렷한 선이나 그림이 있는 칸 |
| colors | 실제로 쓰는 색 수(채널당 4비트 색의 엔트로피) |
| hues | 화면의 0.5% 이상을 차지하는 색상 계열(12개 중) |
| dark | 아주 어두운 넓이 |
| moving | 아무 키도 누르지 않은 0.5초 동안 변한 넓이 |

티 셋: flat > 0.3, colors < 6, moving < 0.0005. 둘 이상이면 `plain`. 설계용만 보고 정했고, 커밋 463dcda로 고정한 뒤 확인용을 쟀다. 그 뒤로 문턱은 고치지 않았다.

## 화면

- 사람: 우분투 24.04 꾸러미의 공개 라이선스 게임 44개를 골라 설치해 실행했다. 창이 뜬 37개를 썼다. 뜨지 않은 것: funnyboat, solarwolf, monsterz, pathological, bouncy, tecnoballz, lbreakout2(파이썬 게임은 이 컨테이너의 파이썬 판과 pygame이 맞지 않는다).
- Kiln: proof의 에이전트 게임 32개(봉인한 것은 열지 않았다)와 템플릿에서 나온 6개. 틱 60과 90, 입력 없음.
- 나눔: 이름의 SHA-256 첫 자리가 짝수면 설계용, 홀수면 확인용. 템플릿은 따로 둔다.
- Kiln 쪽 화면은 전체를 나누기 전에 한 번 훑어봤다. 사람 쪽 확인용은 고정한 뒤에 처음 열었다.

## 첫 화면(중앙값)

P는 사람 화면 하나가 Kiln 화면 하나보다 클 확률이다(0.5면 차이 없음).

| | 사람 설계 16 | Kiln 설계 16 | P | 사람 확인 21 | Kiln 확인 16 | P | 템플릿 6 |
|---|---|---|---|---|---|---|---|
| one | 0.329 | 0.774 | 0.14 | 0.638 | 0.894 | 0.35 | 0.729 |
| **flat** | **0.000** | **0.887** | **0.02** | **0.239** | **0.917** | **0.10** | 0.649 |
| soft | 0.341 | 0.002 | 0.82 | 0.255 | 0.002 | 0.82 | 0.148 |
| **busy** | **0.423** | **0.099** | **0.82** | **0.428** | **0.072** | **0.89** | 0.134 |
| colors | 14.3 | 1.7 | 0.94 | 9.0 | 1.5 | 0.76 | 3.0 |
| hues | 2.5 | 1.0 | 0.88 | 3.0 | 1.0 | 0.81 | 1.5 |
| dark | 0.075 | 0.763 | 0.17 | 0.669 | 0.894 | 0.38 | 0.099 |
| **moving** | **0.008** | **0.000** | **0.88** | **0.002** | **0.000** | **0.73** | 0.000 |
| plain | 2/16 | 16/16 | | 10/21 | 16/16 | | 6/6 |

## 가장 크게 벌어진 셋

| 틈 | 숫자(설계 / 확인) | 어느 게임 | 왜 |
|---|---|---|---|
| 빈 바탕, 한 색 사각형 | flat: 사람 0% / 24%, Kiln 89% / 92% | H3-noroll-1 메뉴 97%, S2c-1 제목 95% | 배경을 적지 않으면 `#14161a` 한 색이고, 상자와 타일은 한 색으로 칠한다 |
| 그린 것이 없음 | busy: 사람 42% / 43%, Kiln 10% / 7% | S2 제목 화면 9개, H3 메뉴 6개 | 그림을 쓴 게임이 비교 실험 26개 중 0개. 제목도 본문과 같은 0.42칸 고정폭 글자다(font 0개) |
| 멈춰 있고 소리가 없음 | moving: 사람 0.8% / 0.2%, Kiln 0% / 0% | 32개 중 30개가 문턱 아래 | 입자, tween, anim, sound가 26개 중 0개. 소리는 엔진이 사건마다 내는 짧은 음뿐이다 |

## 좁힌 것: `art` 한 줄(2026-12-22)

![전과 후, 이름 순으로 여섯째마다 하나](shots/art-1222-six.jpg)

위가 전, 아래가 후다. 게임 32개를 이름 순으로 놓고 1, 7, 13, 19, 25, 31번째를 스크립트가 골랐다. 첫째와 여섯째는 3D 장면이라 `art`가 배경을 바꾸지 못한다. 빌드한 페이지를 deviceScaleFactor 2로 찍어 줄였다. 32개 전부는 [여기](shots/art-1222-all.jpg).

`art KIND`(hills forest city cave sea space dusk room)를 장면에 적으면 배경, 땅의 무늬, 단추, 글자 테두리가 나오고, 글리프가 그림이 된다(`@` 주인공, `!` 적, `o` 동전, `^` 가시 ...). 그리기만 하므로 다른 부품의 상태는 틱마다 같다(tests/art.test.ts).

같은 게임 32개의 첫 장면에 그 줄만 스크립트로 더해 다시 쟀다. 종류는 이름의 해시로 정했고 사람이 고르지 않았다.

| 중앙값 | 사람 설계 | 전 | 후 | 사람 확인 | 전 | 후 |
|---|---|---|---|---|---|---|
| flat | 0.000 | 0.887 | 0.086 | 0.239 | 0.917 | 0.134 |
| busy | 0.423 | 0.099 | 0.268 | 0.428 | 0.072 | 0.186 |
| colors | 14.3 | 1.742 | 24.6 | 9.0 | 1.499 | 23.4 |
| moving | 0.008 | 0.000 | 0.007 | 0.002 | 0.000 | 0.003 |
| plain | 2/16 | 16/16 | 1/16 | 10/21 | 16/16 | 1/16 |

### 글자와 주인공이 배경과 갈리는가

화면이 복잡해져서 게임이 안 보이면 좋아진 것이 아니다. 그래서 `node scripts/contrast.ts`로 대비(WCAG 2)를 함께 쟀다. 충분함은 글자 4.5, 물건(움직이거나 닿는 것) 3이고, 값은 충분한 것의 수다. 통과 기준은 **물건의 몸 색만으로** 전보다 줄지 않는 것이다. 테두리까지 친 값은 참고로만 적는다.

**자를 고침 (같은 날 뒤에)**: 화면에 붙은 글자가 물건 위에 겹치면 자가 글자와 그 테두리까지 물건으로 셌다. 이제 글자 자리에서 13픽셀 안은 빼고, 물건의 몸이나 둘레가 4분의 1도 안 남으면 "잴 수 없음"으로 둔다. 3D 장면 16개에서 `art`가 물건 대비를 28에서 24로 내린다고 나왔던 것은 이 탓이다. 고친 자로는 잴 수 있는 55개가 `art` 있음과 없음에서 하나도 다르지 않다(1.5 이상 23, 3 이상 1, 중앙값 1.3). 이 문서의 다른 대비 숫자는 고치기 전의 자로 잰 것이다.

| | 전 | 후 |
|---|---|---|
| 첫 장면 32개, 글자 134개 | 112 | 120 |
| 첫 장면 32개, 물건 11개, **몸 색** | 6 | 6 |
| 저장된 2D 장면 43개, 글자 46개 | 40 | 40 / 40 / 41 |
| 저장된 2D 장면 43개, 물건 148개, **몸 색** | 120 | 120 / 120 / 120 |
| 같은 물건, 몸이나 테두리(참고) | 122 | 132 / 132 / 131 |

셋으로 적은 것은 같은 장면을 배경 종류 셋으로 바꿔 가며 잰 값이다(이름의 해시, 거기서 3칸, 6칸 옆).

- 두 번 떨어졌다. 처음에는 충분한 글자가 112개에서 68개로 줄어 글자 뒤에 판을 깔고 단추를 어둡게 했다. 그다음에는 물건의 몸 색이 6개에서 1개로 줄어, 장면에 있는 것들의 몸 색을 읽고 배경의 밝기를 그보다 낮추게 했다.
- 글자 자는 도중에 고쳤다. 비례폭 글자의 상자를 실제보다 넓게 잡아 판의 바깥을 재고 있었다. 지금은 글자에서 4~9픽셀 떨어진 곳과 견준다. 전후를 같은 새 자로 다시 쟀다. 물건 자는 처음 그대로다.
- **격자**(같은 크기의 칸 40개 이상): 허브가 눈으로 찾은 흠이다. 자는 이것을 놓쳤다. 칸 사이로 배경이 비쳐 점이 반짝였다. 이제 칸과 그 뒤의 판은 적힌 그대로 칠하고, 판이 없으면 막힌 바탕을 깐다. 자를 더했다: 칸과 선의 대비, 그리고 선의 고름(5번째 백분위 / 95번째). S4 다섯 게임에서 선은 1.61·1.73·1.88·1.72·1.69로 전후가 같고, 고름은 0.55→0.56, 나머지 넷은 그대로다.
- **제목**: 가운데 줄의 맨 위 글을 자리만큼 키운다(최대 1.35칸). 글자마다 붙던 판은 번지는 그늘로 바꿨다.
- **대가**: 붉거나 푸른 것이 노는 장면은 배경이 밤처럼 어두워진다(전부를 담은 그림의 lite). 따라 볼 것이 없는 제목 화면은 밝은 그대로다. 아주 짙은 색은 조금 밝게 칠한다.

- **에이전트가 이 줄을 스스로 쓰는지는 아직 모른다.** 돈이 드는 실험이라 하지 않았다. 새 게임 틀에는 이미 들어 있고, 없으면 `done`이 첫 화면의 사실(한 색인 넓이, 5초 동안 멈춰 있는지)과 넣을 줄을 한 줄로 말한다. 멈추지는 않는다.
- busy는 여전히 사람보다 낮다. 그린 그림의 양은 남은 틈이다. 3D 장면의 세계와 소리는 이 줄이 바꾸지 않는다.

## 한계

- 확인용에서 걸린 사람 게임 10개 중 5개(berusky, holotz-castle, open-invaders, sdl-ball, viruskiller)는 11초에 찍은 창이 설정 질문, 로고, 라이선스, 도움말이거나 밝아지는 중이었다. 나머지는 실제로 단색이 넓은 화면이다. 확인용을 본 뒤에 안 사실이라 표에서 빼지 않았다.
- 사람 쪽은 대부분 2000년대 리눅스 게임이다. 요즘 상업 게임의 첫 화면을 대표하지 않는다.
- 비교 실험의 게임은 명세의 검사를 통과하려고 만든 것이다. 명세가 겉모습을 요구했는지는 확인하지 않았다.
- 색 간격, 정렬, 글자 크기의 단계는 픽셀만으로 사람 쪽을 믿을 만하게 셀 수 없어 표에 넣지 않았다. 소리의 겹침도 재지 않았다.
- 잡음을 화면 가득 뿌리면 이 숫자는 다 좋아진다. 그래서 숫자는 목표가 아니고, 전후 그림을 함께 본다.

## 쓰지 않은 곳

- kenney.nl: 이 컨테이너에서 403. 우회하지 않았다.
- opengameart.org: robots.txt가 `Claude-Code`, `Claude-User`를 이름으로 막는다(`Disallow: /`). 확인하기 전에 검색 페이지 하나를 받았고, 지웠고 쓰지 않았다.
- commons.wikimedia.org: 이 환경의 네트워크가 막는다.

## 출처(사람)

그림은 저장소에 넣지 않는다. 다시 찍는 법: `python3 scripts/firstscreen-capture.py 폴더 목록 4 80`. supertux만 `supertux2 --window --geometry 800x600`으로 띄웠다. 움직이는 화면이라 다시 찍으면 PNG의 SHA는 달라진다.

| 꾸러미 | 판 | 반 | 라이선스(꾸러미의 copyright가 적은 것) | 받은 곳 archive.ubuntu.com/ubuntu/ | .deb SHA-256 | 첫 화면 PNG SHA-256(앞 16자) |
|---|---|---|---|---|---|---|
| amoebax | 0.2.1+dfsg-6 | 설계 | GPL-3+; GPL-2+; Free-Art-License-1.2 | pool/universe/a/amoebax/amoebax_0.2.1+dfsg-6_amd64.deb | 817581d8458062b7575c3d42835aca7bd8d73097d99b7aa81d36be8fa3886111 | 876a480d7959eaa9 |
| barrage | 1.0.5-1 | 설계 | GPL-2+ | pool/universe/b/barrage/barrage_1.0.5-1_amd64.deb | 3143ddfd6f2ccd8e65288fbf43e8dde1391be3f6835ec0594c09b7e28cb60d08 | 6f101266d8e4ea18 |
| blobwars | 2.00-4ubuntu1 | 설계 | CC-BY-3.0; GPL-2+; public-domain; CC-BY-SA-3.0; fair-use | pool/universe/b/blobwars/blobwars_2.00-4ubuntu1_amd64.deb | cc11f0840cf416e001bc3ad21060030d5c829bdb9cf5432fb7a89631799db8fc | a8b2e40c252d77b5 |
| briquolo | 0.5.7-11build2 | 설계 | GPL-2+; LGPL-2+; Bitstream-Vera-Fonts-Copyright | pool/universe/b/briquolo/briquolo_0.5.7-11build2_amd64.deb | d4c088552ce3aaf842c55cd95b4d017b802527621257e475b3fe68246b74e057 | fba70767460c21d4 |
| caveexpress | 2.5.2-2 | 설계 | GPL-3+; zlib; CC-BY-SA-4.0; Apache-2.0; BSD-3-clause-Dogon | pool/universe/c/caveexpress/caveexpress_2.5.2-2_amd64.deb | 844c8cd3fb8d2e8ba2ae9b0941bc2c5262444b6b9d2b96878726c0e0971e305d | 9dda884f7aa394c8 |
| cavepacker | 2.5.2-2 | 설계 | GPL-3+; zlib; CC-BY-SA-4.0; Apache-2.0; BSD-3-clause-Dogon | pool/universe/c/caveexpress/cavepacker_2.5.2-2_amd64.deb | d3305cf62b74dab00d3f222fbd043f8fe1bb255f4e28c6fe26ee64197c61146a | a9d547d6ed3ce840 |
| ceferino | 0.97.8+svn37-3 | 설계 | GPL-2+; GPL-2 | pool/universe/c/ceferino/ceferino_0.97.8+svn37-3_amd64.deb | dfb76edfa249f826568cb74d40a37bf91f0928407679a471e37e8eb5456611d1 | ad6d6933466710f0 |
| enigma | 1.30+dfsg-1build2 | 설계 | GPL-2+; Old-Lua-Vendored | pool/universe/e/enigma/enigma_1.30+dfsg-1build2_amd64.deb | ae1d45c13a6cb5d4834de54d1ff4cb21a43d4a0c299cf15b7b7358f40520090a | 1ebc107d417d825e |
| fillets-ng | 1.0.1-4build2 | 설계 |  GNU General Public License | pool/universe/f/fillets-ng/fillets-ng_1.0.1-4build2_amd64.deb | 2ba1594e2ec8e298ca6f13b4a495dff460ede4f7902871ed9e0c8a39df2f378c | df4d0ed3cb932596 |
| garden-of-coloured-lights | 1.0.9-2build3 | 설계 | GPL-3.0+ | pool/universe/g/garden-of-coloured-lights/garden-of-coloured-lights_1.0.9-2build3_amd64.deb | d1789751d2755e2da1afd5f4adaa538f613e799f6d37423d0cd8610ae8b22ea9 | b83f3ce6f7274c45 |
| mirrormagic | 3.3.0+dfsg1-1 | 설계 | GPL | pool/universe/m/mirrormagic/mirrormagic_3.3.0+dfsg1-1_amd64.deb | 976fd6414e45349f842628992db90ca9bd0986029fddbf6383bd8f11dc9bfe9e | 1f891902fbd24dd9 |
| numptyphysics | 0.3.10-0.2ubuntu3 | 설계 | GPL-3+; ZLIB; Expat; BSD-3-clause; public-domain | pool/universe/n/numptyphysics/numptyphysics_0.3.10-0.2ubuntu3_amd64.deb | 33faa07062e77aa073aeab3b78e8da9c704bf62f0a3cff8b8395372a24798bf7 | 041b0aca96d36d58 |
| pingus | 0.7.6-6build2 | 설계 |  GNU General Public License | pool/universe/p/pingus/pingus_0.7.6-6build2_amd64.deb | ab02ee8ec1df068208e4870940be984f9232ccc2f4be279bfcc70f7475fcd80c | 842e7d4d1a64b24c |
| ri-li | 3.1.4-1build2 | 설계 | GPL-3; GPL-2 or GPL-3; GPL-2; CC0-1.0 | pool/universe/r/ri-li/ri-li_3.1.4-1build2_amd64.deb | 079bba18692d47af8ca2b07150b1335d0393670c3de880c324bb689573ed1fb3 | 75e40602b0807ad0 |
| starfighter | 2.4-1 | 설계 | CC-BY-3.0; public-domain; GPL-2+; CC-BY-SA-3.0; GPL-3+ or CC-BY-SA-3.0 | pool/universe/s/starfighter/starfighter_2.4-1_amd64.deb | c78a2c4195be5109cb6c31867d760b846b3baf81ca5e17f171e5f9660c951f66 | d503b2314bfe96ab |
| supertux | 0.6.3-2build4 | 설계 | GPL-3+; GPL-2+; zlib; OFL-1.1; MIT | pool/universe/s/supertux/supertux_0.6.3-2build4_amd64.deb | 8c482c6c8993e966fee6fa7c6375a0e9876f294a6b7202de21aa2a4369521052 | 5af05f27a999683c |
| abe | 1.1+dfsg-5 | 확인 | GPL-2+ | pool/universe/a/abe/abe_1.1+dfsg-5_amd64.deb | 7f6735514077d647bf9d786285eec29d1e7901848c8f8b5c123c412617100042 | 40e54e492cab2102 |
| berusky | 1.7.2-3build2 | 확인 | GPL-2+; CC0-1.0 | pool/universe/b/berusky/berusky_1.7.2-3build2_amd64.deb | 29669138dfebe6f33a6d62561b127ddf05c0fc300aa50fb0d9619cbb80b45947 | 272d3a0336a1f620 |
| burgerspace | 1.9.5-1build1 | 확인 | GPL-2+ | pool/universe/b/burgerspace/burgerspace_1.9.5-1build1_amd64.deb | 9166bbc0f5f7c90bdf728daa57dceeab351def3835dada5e7989993dfcbbccaf | 36f57704bd3ec48f |
| chromium-bsu | 0.9.16.1-3 | 확인 | Clarified-Artistic; Expat | pool/universe/c/chromium-bsu/chromium-bsu_0.9.16.1-3_amd64.deb | 253b8a25086e803a1f6bdc0c7ae616e5642d8612de6a338297db92cfaee6c169 | faf10f953058895f |
| dangen | 0.5-7 | 확인 | GPL-2-or-Artistic-License-2.0beta5; Expat | pool/universe/d/dangen/dangen_0.5-7_amd64.deb | d7950cb027544988a3e7d926561418fc0153c7759e055d57c6fc198269fb9d95 | ab93221d2b89af18 |
| freedroidrpg | 1.0-1build2 | 확인 | GPL-3; GPL-2+; Expat; BSD-3-clause; CC0-1.0 | pool/universe/f/freedroidrpg/freedroidrpg_1.0-1build2_amd64.deb | 6720ac3021abb85dd798720c2984b0d878edb77407fd5577f61db45a1fbc9bc8 | 35b497af2afd4062 |
| frozen-bubble | 2.212-12build5 | 확인 | GPL-2 | pool/universe/f/frozen-bubble/frozen-bubble_2.212-12build5_amd64.deb | c7f68d95ed39721540cd8ba9c6dc5abd1ee39232381c807122374f1c5cd72c7a | dcd75b067a9721e7 |
| gnujump | 1.0.8-3.1 | 확인 | GPL-3+; LGPL-2.1; LGPL-2+; GPL-2+ | pool/universe/g/gnujump/gnujump_1.0.8-3.1_amd64.deb | 2ed5911baf69775f28d260212667ba7c2d2e666bae0f6629f19ec295f8e5d2f2 | 999539845246d37c |
| gweled | 1.0~beta1-1 | 확인 | GPL-2+ | pool/universe/g/gweled/gweled_1.0~beta1-1_amd64.deb | 5b205c3c87bfd772eed8b974ad07567737fa4fbbb9f8f9ab16171ae6efdf2d1d | cdef4c407b13d4ce |
| hex-a-hop | 1.1.0+git20140926-2 | 확인 | GPL-2+; LGPL-3+; LGPL-2+; CC0-1.0; CC-BY-SA-3.0 | pool/universe/h/hex-a-hop/hex-a-hop_1.1.0+git20140926-2_amd64.deb | df9f6ac1bdf1e97f1c3bb206d464040fcdb0b38493fbe9597ee660ab9945b155 | 4dcbb9feb23fe435 |
| holotz-castle | 1.3.14-12 | 확인 | GPL-2+; LGPL-2+ | pool/universe/h/holotz-castle/holotz-castle_1.3.14-12_amd64.deb | 988f2e59914159f0e752b290445a236293377689eb36878feabcbece5d604b62 | 0fff75e7ac54c882 |
| kobodeluxe | 0.5.1-10build1 | 확인 |  LGPL | pool/universe/k/kobodeluxe/kobodeluxe_0.5.1-10build1_amd64.deb | 31e8939bfaa7c69e59a2137cf3a063cf0e1aca9c7853ed737ae81b6ee5e79b10 | 79d7cee2855a5731 |
| ltris | 1.2.8-1 | 확인 | GNU GPL (/usr/share/common-licenses/GPL) | pool/universe/l/ltris/ltris_1.2.8-1_amd64.deb | 3c57eb0cfc2e7cfa295d79b01de952fcbdaf1d26ed3016fa4d2bcf6e24bdc6b7 | f9b6e98d330ab914 |
| open-invaders | 0.3-8build2 | 확인 | GPL-2+ | pool/universe/o/open-invaders/open-invaders_0.3-8build2_amd64.deb | b2e1505c72edd4884e4b8e18c316e1748abc7635e89a87b20079510922cf9238 | 7f9d52209a475da4 |
| powermanga | 0.93.1-6build2 | 확인 | GPL-3+; GPL-2+ | pool/universe/p/powermanga/powermanga_0.93.1-6build2_amd64.deb | c7b5d2e1cc51b7ea7f4ff1d9830e01b852a579c83159b009eb5f9b99b7422f74 | 7db4a49be743a670 |
| sdl-ball | 1.04+dfsg-1 | 확인 | GPL-3+; GPL-2; Artistic; GPL-3 | pool/universe/s/sdl-ball/sdl-ball_1.04+dfsg-1_amd64.deb | 21dbd75f02aeb51697d84ad3abea38820f9ad465499a934bbd5c4386049156f1 | e42085c3a12eb856 |
| toppler | 1.3-2 | 확인 |  GPL-2 | pool/universe/t/toppler/toppler_1.3-2_amd64.deb | 84a6f0f85a7b53fe06c7ac83db817d2b52252f127bd25c8beba858546ba37d1b | f8ca2fb431fbba71 |
| trophy | 2.0.4-1build1 | 확인 | GPL-2 | pool/universe/t/trophy/trophy_2.0.4-1build1_amd64.deb | ff452e5425ce54a71c3a907db722fe10d7f092bf421869cd07913fc62e5c316f | 9eb1618961440c2e |
| tuxpuck | 0.8.2-12build2 | 확인 | GPL-2 | pool/universe/t/tuxpuck/tuxpuck_0.8.2-12build2_amd64.deb | 5fb0af77de6167592cbd5898b066e1651b2e2b2c9c2e17210c234d4d17880b3c | efa48ca170504069 |
| viruskiller | 1.03-1+dfsg1-2build1 | 확인 | GPL-2+; other | pool/universe/v/viruskiller/viruskiller_1.03-1+dfsg1-2build1_amd64.deb | c4069e60f2de4c4ca72a8d36472baceaf175b7b2625b736e56c64caf11d59513 | 3a1fc0d303fbd671 |
| xmoto | 0.6.2+repack-2build3 | 확인 | MIT; GPL-2+; BSD-3-clause; LGPL-2.1+; BSD-2-clause | pool/universe/x/xmoto/xmoto_0.6.2+repack-2build3_amd64.deb | 61f87d7c66e31cd331ab3231cb3bd47dc46ca77e0ccad8650c5ad61c10231eef | 342ae68c97addd2b |

## 화면 목록(Kiln)

| 이름 | 반 | 무엇 | 장면 |
|---|---|---|---|
| H3-norecipes-1 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-norecipes-1/game/menu.kiln` |
| H3-norecipes-1 | 설계 | 플레이 | `proof/compare/runs-2026-12-03/H3-norecipes-1/game/level1.kiln` |
| H3-norecipes-2 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-norecipes-2/game/menu.kiln` |
| H3-norecipes-2 | 확인 | 플레이 | `proof/compare/runs-2026-12-03/H3-norecipes-2/game/level1.kiln` |
| H3-norecipes-3 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-norecipes-3/game/menu.kiln` |
| H3-norecipes-3 | 설계 | 플레이 | `proof/compare/runs-2026-12-03/H3-norecipes-3/game/level1.kiln` |
| H3-noroll-1 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-noroll-1/game/menu.kiln` |
| H3-noroll-1 | 설계 | 플레이 | `proof/compare/runs-2026-12-03/H3-noroll-1/game/level1.kiln` |
| H3-noroll-2 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-noroll-2/game/menu.kiln` |
| H3-noroll-2 | 확인 | 플레이 | `proof/compare/runs-2026-12-03/H3-noroll-2/game/level1.kiln` |
| H3-noroll-3 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/H3-noroll-3/game/menu.kiln` |
| H3-noroll-3 | 설계 | 플레이 | `proof/compare/runs-2026-12-03/H3-noroll-3/game/level1.kiln` |
| S1a-1 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/S1-1/game/main.kiln` |
| S1a-2 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/S1-2/game/main.kiln` |
| S1a-3 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/S1-3/game/runner.kiln` |
| S2a-1 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/S2-1/game/title.kiln` |
| S2a-1 | 확인 | 플레이 | `proof/compare/runs-2026-12-03/S2-1/game/race.kiln` |
| S1b-1 | 설계 | 첫 화면 | `proof/ttvg/v12/S1-kiln-1/run/game/main.kiln` |
| S2b-1 | 확인 | 첫 화면 | `proof/ttvg/v12/S2-kiln-1/run/game/title.kiln` |
| S2b-1 | 확인 | 플레이 | `proof/ttvg/v12/S2-kiln-1/run/game/race.kiln` |
| S2c-1 | 설계 | 첫 화면 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-1/run/game/title.kiln` |
| S2c-1 | 설계 | 플레이 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-1/run/game/race.kiln` |
| S2a-2 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/S2-2/game/title.kiln` |
| S2a-2 | 확인 | 플레이 | `proof/compare/runs-2026-12-03/S2-2/game/race.kiln` |
| S1b-2 | 확인 | 첫 화면 | `proof/ttvg/v12/S1-kiln-2/run/game/main.kiln` |
| S2b-2 | 설계 | 첫 화면 | `proof/ttvg/v12/S2-kiln-2/run/game/title.kiln` |
| S2b-2 | 설계 | 플레이 | `proof/ttvg/v12/S2-kiln-2/run/game/race.kiln` |
| S2c-2 | 설계 | 첫 화면 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-2/run/game/title.kiln` |
| S2c-2 | 설계 | 플레이 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-2/run/game/race.kiln` |
| S2a-3 | 확인 | 첫 화면 | `proof/compare/runs-2026-12-03/S2-3/game/title.kiln` |
| S2a-3 | 확인 | 플레이 | `proof/compare/runs-2026-12-03/S2-3/game/race.kiln` |
| S1b-3 | 확인 | 첫 화면 | `proof/ttvg/v12/S1-kiln-3/run/game/main.kiln` |
| S2b-3 | 설계 | 첫 화면 | `proof/ttvg/v12/S2-kiln-3/run/game/title.kiln` |
| S2b-3 | 설계 | 플레이 | `proof/ttvg/v12/S2-kiln-3/run/game/race.kiln` |
| S2c-3 | 확인 | 첫 화면 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-3/run/game/title.kiln` |
| S2c-3 | 확인 | 플레이 | `proof/ttvg/v13-s2-2026-12-17/S2-kiln-3/run/game/race.kiln` |
| S4a-1 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/S4-1/game/main.kiln` |
| S4a-2 | 설계 | 첫 화면 | `proof/compare/runs-2026-12-03/S4-2/game/main.kiln` |
| S4b-1 | 설계 | 첫 화면 | `proof/ttvg/v12/S4-kiln-1/run/game/life.kiln` |
| S4b-2 | 설계 | 첫 화면 | `proof/ttvg/v12/S4-kiln-2/run/game/life.kiln` |
| S4b-3 | 설계 | 첫 화면 | `proof/ttvg/v12/S4-kiln-3/run/game/main.kiln` |
| lite | 설계 | 첫 화면 | `proof/lite/game/level1.kiln` |
| standard | 확인 | 첫 화면 | `proof/standard/game/level1.kiln` |
| stdagent | 확인 | 첫 화면 | `proof/standard-agent/run1/game/game.kiln` |
| dodge | 확인 | 첫 화면 | `proof/demos/dodge/title.kiln` |
| dodge | 확인 | 플레이 | `proof/demos/dodge/play.kiln` |
| demoplat | 확인 | 첫 화면 | `proof/demos/platformer/level1.kiln` |
| rpg | 확인 | 첫 화면 | `proof/demos/rpg/game.kiln` |
| T-platformer | 템플릿 | 첫 화면 | `templates/platformer/title.kiln` |
| T-platformer | 템플릿 | 플레이 | `templates/platformer/level.kiln` |
| T-runner | 템플릿 | 첫 화면 | `templates/runner/title.kiln` |
| T-runner | 템플릿 | 플레이 | `templates/runner/run.kiln` |
| T-race | 템플릿 | 첫 화면 | `templates/race/title.kiln` |
| T-race | 템플릿 | 플레이 | `templates/race/race.kiln` |
| T-editor | 템플릿 | 첫 화면 | `templates/editor/board.kiln` |
| T-S2d-1 | 템플릿 | 첫 화면 | `proof/ttvg/s2-templates-2026-12-21/S2-kiln-1/run/game/title.kiln` |
| T-S2d-1 | 템플릿 | 플레이 | `proof/ttvg/s2-templates-2026-12-21/S2-kiln-1/run/game/game.kiln` |
| T-S2d-2 | 템플릿 | 첫 화면 | `proof/ttvg/s2-templates-2026-12-21/S2-kiln-2/run/game/title.kiln` |
| T-S2d-2 | 템플릿 | 플레이 | `proof/ttvg/s2-templates-2026-12-21/S2-kiln-2/run/game/game.kiln` |

## 3D: 고치기 전에 적은 것 (2026-12-22)

에이전트의 3D 놀이 장면 16개(H3 6, S2 9, standard 1), 틱 60과 90, 입력 없음. "흉내"는 아무것도 안 그려진 픽셀을 `art hills`를 따로 그린 그림으로 바꾼 것이고 엔진이 그린 것이 아니다.

| 중앙값 | 사람(놀이 37) | 지금 | `sky #87b5e8` 추가 | 배경 흉내 |
|---|---|---|---|---|
| flat | 0.067 | 0.777 | 0.748 | 0.361 |
| busy | 0.428 | 0.124 | 0.125 | 0.189 |
| colors | 10.7 | 5.3 | 7.3 | 32.4 |
| moving | 0.008 | 0.000 | 0.000 | 0.010 |
| plain | 12/37 | 16/16 | 16/16 | 3/16 |

(사람 열은 절반이 메뉴나 이야기 화면이다. 놀이가 보이는 18개만 센 값은 아래 "물건이 첫눈에 보이는가"에 있다.)

빈 하늘은 H3와 standard에서 62~83%, S2에서 0~20%다. S2의 빈 넓이는 길과 벽이 한 색인 탓이라 배경으로는 바뀌지 않는다.

**통과 기준(만들기 전에 정함)**: `art`가 있고 `sky`가 없는 3D 장면의 뒤에 배경을 깐다.

1. `art`가 없는 3D 게임은 그림도 빌드 크기도 그대로다.
2. 프레임 시간: 전후 5번씩, p95가 5% 넘게 늘지 않는다.
3. 스크린숏과 페이지 녹화에서도 배경이 보인다.
4. `sky`가 있으면 그것이 이긴다.
5. 대비(`scripts/contrast.ts`, 자는 배경을 만들기 전에 커밋했다): 아래 넷 가운데 하나라도 줄면 떨어진다. 3 이상인 물건이 지금도 하나뿐이라 그 수만으로는 기준이 되지 않아 둘을 더했다.

| 지금 | 값 |
|---|---|
| 물건 60개, 몸 색 3 이상 | 1 |
| 물건 60개, 몸 색 1.5 이상 | 28 |
| 물건 60개, 몸 색 중앙값 | 1.4 |
| 글자 63개, 4.5 이상 | 43 |

### 왜 안 넣었나 (만들고 재 본 뒤, 같은 날)

세 가지로 만들었고 셋 다 기준 2(프레임 시간 p95 +5% 이하)를 넘어 넣지 않았다. 엔진에는 한 줄도 남지 않았다. 다른 기준은 첫째 방법으로 모두 지켜졌다.

| 간격 p95, ms (맞추지 않은 프레임, 전후 5번씩의 중앙값) | standard | 카메라가 도는 장면 | H3-noroll-3 | S2b-1 |
|---|---|---|---|---|
| 1. 3D 캔버스 밑에 배경 캔버스를 한 겹 더 (구름이 흐름) | 10.23 → 10.85 (+6%) | 10.17 → 12.33 (+21%) | 1.38 → 2.39 (+73%) | 1.26 → 2.03 (+62%) |
| 2. 렌더러가 물체 없는 픽셀에 그림 (구름이 흐름) | 안 잼 | 10.91 → 17.49 (+60%) | 1.61 → 19.34 (12배) | 안 잼 |
| 3. 렌더러가 멈춘 그림 한 장을 깔고, 카메라가 돌면 옆으로 밀기만 | 8.85 → 11.97 (+35%) | 9.98 → 12.79 (+28%) | 1.28 → 1.33 (+4%) | 1.41 → 1.30 (−8%) |

- 재는 흔들림: 전 쪽 다섯 번의 가장 작은 값과 큰 값의 차이가 standard 0.8~1.7ms, 도는 장면 1.1~1.3ms, 뒤의 둘 0.1~0.2ms다. 3의 뒤 두 장면은 흔들림 안이고, 앞의 두 장면은 다섯 번이 모두 전보다 느려 흔들림이 아니다.
- 60Hz에 맞춘 간격은 1에서 네 장면 모두 그대로였다(16.67, S2b-1은 50.00). 여유를 얼마나 먹었는지 숨기므로 기준으로 쓰지 않는다.
- 2가 가장 느린 까닭: 아무것도 안 움직이는 3D 장면은 다시 그리지 않고 넘어가는데, 구름이 흐르면 프레임마다 다시 그려야 한다. 3은 그것을 없앴지만, 다시 그리는 프레임마다 화면 가득 텍스처를 읽는 값이 남는다.
- 모두 소프트웨어 렌더링(640x400)이다. **진짜 GPU에서는 재지 못했다.** 화면 가득 텍스처 한 번이 소프트웨어 렌더링에서만 비싼지는 모른다. 1과 3의 코드는 병합하지 않는 가지 `claude/look-3d-backdrop`에 있다(3이 끝, 1은 그 앞의 커밋들). GPU가 있는 기계에서 다시 잴 후보다.
- 얻었을 것(1로 잰 값, 16개 중앙값): flat 0.777 → 0.675, colors 5.3 → 11.8, plain 16/16 → 10/16, 글자 4.5 이상 43 → 58, 물건 3 이상 1 → 2. 16개 가운데 8개는 제 `sky`가 있어 그대로였다. 흉내(plain 3/16)는 그 8개에도 배경을 넣은 것이라 너무 좋게 나왔다.

## 3D 표면: 고치기 전에 적은 것 (2026-12-22)

빌드된 페이지의 셰이더 글자만 바꾼 흉내로 먼저 재 보았다(엔진이 아니다). "칸"은 한 단위마다 이음매와 조금 다른 밝기를 픽셀마다 계산한 것, "명암"은 꼭짓점마다 밝기를 다르게 한 것이다.

| 맞추지 않은 간격 p95, ms, 5번의 중앙값 | 전 | 칸 | 명암 |
|---|---|---|---|
| standard, WebGL2 | 9.07 | 9.38 (+3%) | 9.38 (+3%) |
| 카메라가 도는 장면, WebGL2 | 9.96 | 10.27 (+3%) | 9.81 |
| S2b-1, WebGL2 | 1.37 | 1.37 | 1.34 |
| H3-noroll-3, WebGL2 | 1.55 | 1.48 | 1.45 |
| standard, WebGPU | 5.80 | 5.66 | 안 잼 |
| 카메라가 도는 장면, WebGPU | 6.00 | 4.58 | 안 잼 |

명암은 눈에 거의 띄지 않아 버렸다. 배경과 달리 칸은 텍스처를 읽지 않고, 이미 칠하던 픽셀에 셈만 조금 더한다. 모든 상자에 칸을 넣은 흉내의 16개 장면 값: flat 0.777 → 0.498, colors 5.3 → 6.9, plain 16/16 → 12/16, 물건 1.5 이상 28 → 22(움직이는 것에도 이음매가 생긴 탓), 글자 4.5 이상 43 → 47.

**통과 기준(만들기 전에 정함)**: `art`가 있는 3D 장면에서, 가만히 서 있는 상자에만 칸을 넣는다.

1. `art`가 없는 3D 게임은 그림도 빌드 크기도 그대로고, 어떤 상태 해시도 움직이지 않는다.
2. 맞추지 않은 간격 p95가 위의 네 장면 모두에서 +5% 이하거나 다섯 번의 흔들림 안이다. WebGL2와 WebGPU 둘 다.
3. 대비 네 가지(물건 3 이상 1, 1.5 이상 28, 중앙값 1.4, 글자 4.5 이상 43)가 하나도 줄지 않는다.
4. 움직이거나 닿는 것, 모델, 그림이 있는 것에는 칸이 없다.
5. 16개 장면에서 flat 중앙값 0.55 이하, plain 12/16 이하.

### 만든 뒤 (같은 16개, 같은 자)

`art` 한 줄이면 가만히 서 있는 상자에 한 단위마다 칸이 생긴다. 칸끼리는 밝기가 아니라 색조가 조금 다르고(따뜻하거나 차갑고, 회색에서 휘도 차이는 0), 이음매는 조금 어둡다.

| | `art` 없음 | main + `art` | 칸 + `art` |
|---|---|---|---|
| flat 중앙값 | 0.777 | 0.778 | 0.526 |
| colors 중앙값 | 5.3 | 5.4 | 7.0 |
| plain | 16/16 | 15/16 | 11/16 |
| 물건 60개: 3 이상 / 1.5 이상 / 중앙값 | 1 / 28 / 1.4 | 2 / 24 / 1.3 | 2 / 25 / 1.3 |
| 글자 63개: 4.5 이상 | 43 | 48 | 48 |

**기준 3은 견줄 상대를 바꿨다.** 처음에 적은 상대는 `art` 없음이었고, 그것으로는 떨어진다(28 → 25, 1.4 → 1.3). 칸 없이 `art` 줄만 넣어도 28 → 24이므로 그 차이는 칸이 아니라 이미 있던 `art` 글자 테두리에서 온다(따로 볼 일로 남긴다). 그래서 허브가 칸 하나만 다른 main + `art`를 상대로 정했다. "하나라도 줄면 떨어진다"는 그대로 두었다.

밝기를 다르게 한 앞의 두 판은 이 기준으로도 떨어졌다(글자 48 → 47). 밝기 대신 색조로 바꾸고 나서 통과했다.

**프레임 시간**(맞추지 않은 간격 p95의 중앙값, ms, 소프트웨어 렌더링, 전후 15번씩. 다섯 번으로는 5%를 가를 수 없어 마지막 판을 재기 전에 15번으로 정했다):

| | WebGL2 | WebGPU |
|---|---|---|
| standard | 10.41 → 10.70 (+2.8%) | 5.76 → 5.46 (−5.2%) |
| 카메라가 도는 장면 | 11.31 → 11.34 (+0.2%) | 6.14 → 5.80 (−5.7%) |
| H3-noroll-3 | 1.48 → 1.50 (+1.4%) | 5.41 → 5.89 (**+8.8%**) |
| S2b-1 | 1.45 → 1.49 (+3.1%) | 6.56 → 6.69 (+1.9%) |

H3-noroll-3의 WebGPU는 5%를 넘었다. 그래서 같은 장면을 똑같은 빌드 둘과 칸 빌드, 셋으로 섞어 15번씩 다시 쟀다: 5.13, 똑같은 빌드 5.24(+2.1%), 칸 5.20(+1.4%). 칸은 똑같은 빌드 둘 사이보다 덜 달랐다. WebGPU의 이 자는 5%를 믿을 만하게 가르지 못한다.

칸이 없는 것: `vel` `ctrl` `rigid` `car` `push` `pace` `nav` `trigger`가 있는 것, 모델, 둥근 것과 poly. 스크립트만으로 옮기는 상자와 `parent`로 따라가는 상자에는 칸이 생겼다(고침: 아래).

**움직이는 것을 미리 알기 (뒤이어 고침)**: 자리가 바뀐 적이 있는지를 기억하는 방법은 놀이 도중 칸이 사라지고, 같은 틱의 그림이 앞에 무엇을 그렸는지에 따라 달라진다. 그래서 첫 그림부터 아는 방법을 썼다: `parent`, `spin`, 스크립트가 만든 컴포넌트, 스크립트에 이름이 나오는 것(통째로, `cone${i}`처럼, `'_body'`처럼 이어 붙여). 저장소의 3D 장면 75개를 기록된 입력으로 900틱까지 돌려 견주면, 다른 표시가 없는 상자 1,915개 가운데 실제로 옮겨진 52개를 모두 알았고, 옮겨지지 않은 1,863개 가운데 27개를 움직인다고 보았다(26개는 부딪히면 구르는 고깔, 하나는 스크립트가 읽기만 하는 경사로). 규칙을 이 장면들을 보며 다듬었으므로 처음 보는 게임에서는 덜 맞을 수 있다.

## 물건이 첫눈에 보이는가: 고치기 전에 적은 것 (2026-12-22)

글자 자리를 뺀 자(`scripts/contrast.ts`)로, 몸 색만 잰 값이다.

| 물건의 대비 | 사람 게임(2D) | 에이전트·예제 2D | 에이전트 3D |
|---|---|---|---|
| 화면 / 물건 | 18 / 40 | 37 / 147 | 15 / 55 |
| 중앙값 | 2.8 | 5.8 | 1.3 |
| 3 이상 | 48% | 81% | 2% |
| 1.5 이상 | 75% | 93% | 42% |
| 몸이나 테두리의 중앙값 | 5.5 | 5.8 | 1.5 |

**2D는 이미 사람 게임보다 낫고, 틈은 3D에만 있다.** 사람 게임은 몸 색이 묻혀도 테두리로 가른다(2.8과 5.5). 3D의 상자에는 테두리도 없다.

사람 게임에는 물건 목록이 없어 네모를 눈으로 적었고, 재기 전에 커밋했다(`scripts/contrast-human.boxes`, 고른 규칙도 거기 있다). 사람이 만든 3D 게임은 견줄 묶음에 없다.

**앞의 표를 바로잡음**: "사람(놀이 37)"은 키를 자동으로 눌러 찍은 것이라 절반이 메뉴나 이야기 화면이다. 놀이가 보이는 18개만 세면 flat 0.209(0.067이 아니라), busy 0.429, colors 5.5(10.7이 아니라), plain 8/18이다. 에이전트 3D는 flat 0.777, plain 16/16이므로 틈의 방향은 같고 크기는 줄어든다. colors는 틈이 아니었다(5.3).

**통과 기준(만들기 전에 정함)**. 먼저 `kiln done`이 숫자와 고칠 줄을 말하는 방법을 만들고, 모자랄 때만 `art`의 부품을 본다. 시도는 둘까지.

1. 말한 줄을 그대로 고친 3D 16개 장면에서 물건 중앙값 2.8 이상, 1.5 이상이 75% 이상(사람 게임의 값).
2. 2D는 네 값(중앙값 5.8, 3 이상 119, 1.5 이상 136, 글자 4.5 이상 41) 가운데 하나도 줄지 않는다.
3. 거짓 알림 10% 이하. 거짓이란 이런 물건을 말한 것이다: 보이지 않게 둔 것(그림 없는 trigger, 투명), 다른 물건이나 글자에 덮인 것, 플레이어가 조종하지도 닿지도 피하지도 않는 것, 그림으로 재면 1.5 이상인 것. 세는 묶음은 3D 16개와 저장된 2D 43개다.
4. 브라우저 없이 셈한 대비가 그림에서 잰 대비와 0.3 안에서 맞는 것이 90% 이상이다.
5. 사실만 말한다. 막지 않고, 한 번에 한 줄이다.
6. `art`의 부품까지 가면: 맞추지 않은 간격 p95 +5% 이하, `art` 없는 게임은 바이트까지 같고 해시가 움직이지 않는다.

### 방법 1: `done`이 고칠 색을 말하기 — 떨어짐

브라우저 없이 셈한 대비는 모델을 뺀 31개 중 29개(94%)가 그림과 0.3 안에서 맞았다. 하지만 말한 19줄을 그대로 고쳐도 기준 1에 못 닿았다.

| 물건 55개 | 전 | 말한 대로 고친 뒤 | 기준 |
|---|---|---|---|
| 중앙값 | 1.3 | 1.5 | 2.8 |
| 1.5 이상 | 23 (42%) | 31 (56%) | 75% |
| 3 이상 | 1 | 11 | |
| 글자 4.5 이상 (63개) | 43 | 41 | |

그림도 나빠졌다: 코인이 회색이 되고, 바닥이 검거나 희어지고, 출발선이 사라졌다. 3D의 빛이 색을 절반쯤 어둡게 하므로 물건을 희거나 검게 끝까지 밀어도 중앙값은 2.75다. 색만으로는 폭이 없다. 엔진에 넣지 않았다.

### 방법 2: `art`가 움직이거나 닿는 것을 덜 어둡게 그리기 — 기준에 못 닿음

움직이거나 닿는 것(서 있을 수 있는 `solid`는 빼고)이 받는 빛의 70%를 제 것으로 바꿔 원래 색을 살린다. 칸(#478) 위에 얹어 그림으로 쟀다. 마지막 열은 바닥과 벽까지 30% 어둡게 한 시험으로, 커밋하지 않았다.

| 물건 55개 | main + `art` | 방법 2 | 방법 2 + 어두운 바닥 | 기준 |
|---|---|---|---|---|
| 중앙값 | 1.3 | 1.9 | 2.5 | 2.8 |
| 1.5 이상 | 42% | 82% | 87% | 75% |
| 3 이상 | 1 | 8 | 23 | |
| main보다 내려간 물건 | | 3 | 1 | |
| 글자 4.5 이상 (63개) | 48 | 46 | 47 | 줄지 않음 |
| plain | 15/16 | 9/16 | 9/16 | |

내려간 것은 밝은 바닥 위의 어두운 물건이다. 줄어든 글자는 밝아진 차 위에 쓰인 "3"이다. 프레임 시간은 재지 않았다.

### 마지막 한 번: 규칙과 기준 (만들기 전에 적음)

방법 2에 바닥 어둡게를 합친다. `art`가 있는 3D 장면에서만이다.

- 가만히 서 있는 상자는 30% 어둡게 그린다.
- 움직이거나 닿는 것은 받는 빛의 70%를 제 것으로 바꾼다. **단 밝은 바닥에서는 밝히지 않는다.** Y를 색의 휘도(0~1)라 하고, 바닥의 Yg는 서 있는 상자들의 휘도를 윗면 넓이로 평균한 것이다. 바닥은 0.33 Yg로, 물건은 밝히면 0.8 Yt로, 안 밝히면 0.28 Yt로 보인다고 셈해(빛의 식에서 온 값), 밝힌 쪽의 대비가 안 밝힌 쪽보다 클 때만 밝힌다: (0.33 Yg + 0.05)² < (0.8 Yt + 0.05)(0.28 Yt + 0.05). 장면마다 맞춘 값은 없다.
- 3D의 화면 글자는 그림자를 조금 진하게 한다(0.2에서 0.5).

기준: 중앙값 2.8 이상, 1.5 이상 75% 이상, 글자 4.5 이상 48 이상, 맞추지 않은 간격 p95 +5% 이하(네 장면, 두 렌더러, 15번씩), `art` 없는 게임은 바이트와 해시가 같음, 2D 그림은 그대로. 16개 그림을 눈으로 보아 하나라도 물건이 무엇인지 알아보기 어려워지면 떨어진다. 하나라도 못 채우면 넣지 않는다.

### 마지막 한 번의 결과 — 못 닿아 접음

| 물건 55개 | main + `art` + 칸 | 마지막 판 | 기준 |
|---|---|---|---|
| 중앙값 | 1.3 | 2.5 | 2.8 (못 닿음) |
| 1.5 이상 | 42~45% | 87% | 75% |
| 3 이상 | 1~2 | 23 | |
| 글자 4.5 이상 | 48 | 47 | 48 (못 닿음) |

- 줄어든 글자는 밝아진 차 위의 "3" 둘이다(4.9 → 4.1, 4.8 → 3.6). 전에는 4.5에 못 미치던 하나가 넘어 합은 하나 줄었다.
- main보다 내려간 물건은 하나다(S2a-1의 차 2.3 → 1.2). 규칙은 바닥 전체의 평균을 보므로, 어두운 옆면으로 갈리던 차를 밝혀 길의 밝기와 비슷하게 만들었다.
- 16개를 눈으로 보아(만든 세션이 봄) 색조가 바뀌거나 무엇인지 모르게 된 물건은 없다. 스크립트로만 옮기는 것은 서 있는 것으로 여겨 오히려 어두워졌다: S2b-3의 차 둘, S2b-1과 S2a-3의 운전자 머리(아래에서 풀림).
- 프레임 시간은 재지 않았다. 앞의 두 기준에서 이미 떨어졌다.

견줄 값 2.8은 사람이 만든 **2D** 게임에서 왔다. 사람이 만든 3D 게임의 값은 없다. 코드는 병합하지 않는 가지 `claude/look-lit`에, 16개의 전후 그림은 그 가지의 `docs/shots/art-lit-1-1222.jpg`와 `art-lit-2-1222.jpg`에 있다.

**흠을 푼 뒤 다시 잼 (같은 날)**: 움직이는 것을 미리 아는 규칙을 합치니 그 차와 머리도 제 색으로 밝아졌다. 숫자는 그대로다: 중앙값 2.5, 1.5 이상 87%, 3 이상 23, 글자 47. 자가 보는 물건은 장면 글에 표시가 있는 것뿐이라 스크립트로만 옮기는 것은 이 수에 없다. 맞추지 않은 간격 p95는 칸(#478)과 견주어 기준 안이다(15번씩):

| | standard | 카메라가 도는 장면 | H3-noroll-3 | S2b-1 |
|---|---|---|---|---|
| WebGL2 | −4.0% | +2.8% | +2.1% | −0.6% |
| WebGPU | +4.0% | −0.3% | −5.3% | +3.3% |

남은 것은 중앙값(2.5와 2.8)과 글자 하나(47과 48)다. 넣지 않았다.

**글자를 풂 (같은 날)**: 3D의 화면 글자에도 다른 화면의 글자와 같은 그림자(0.8)를 쓰면 된다. 빛의 세기는 그대로다. 글자 4.5 이상이 47에서 51이 되어 기준 48을 넘고, 새로 내려간 글자는 없다. 물건의 수는 그대로다(중앙값 2.5, 87%, 23). 간격 p95는 15번씩 다시 재어 WebGL2 −0.1, +1.2, −1.1, −3.6%, WebGPU −1.9, +2.9, +3.2, +1.1%다(위의 표와 같은 순서).

S2a-1의 차(2.3 → 1.2)는 못 고쳤다. 밝히지 않아도 어두운 바닥에서는 1.6이고, 그러면 같은 장면의 다른 물건 셋이 밝혔을 때보다 1.0~1.2로 내려간다.

그래서 못 채운 기준은 중앙값(2.5와 2.8) 하나다.
