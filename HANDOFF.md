# Kiln 인수인계

세션을 시작할 때 읽는 **짧은** 파일이다: 대기열, 가장 최근 세션 요약, 다음 일. 이 파일의 시작 읽기 예산은 `node scripts/ctxbudget.ts`가 지킨다(상한을 넘으면 실패).

- 목표·확정된 결정·작업 규칙·현재 상태·알려진 한계는 [`docs/STATE.md`](docs/STATE.md)(필요할 때만, `grep -n "^## "`로 절 먼저).
- 지난 세션 기록 전문은 [`docs/history/`](docs/history/)(처음부터 읽지 말고 `grep`).
- **새 세션 절을 쓰는 규칙(2026-12-03, 크기 기준)**: 맨 위에 요약 절 하나만 둔다(1,800자 이하: 한 일은 PR·커밋을 가리키는 줄, 확인하지 않은 것, 남은 것). 전에 있던 세션 절은 전문 그대로 `docs/history/HANDOFF-YYYY-MM.md` 맨 앞으로 옮긴다. 코드 변경의 설명은 커밋·PR 본문에 쓰고 여기에 다시 적지 않는다.

## 모델 작업 대기열

담당이 아닌 모델이 고치려다 훅에 막힌 일. 담당 모델은 세션을 시작하면 자기 줄을 처리하고(제안 파일은 참고용, 그대로 적용할 필요 없음) 줄과 제안 파일을 지운다.

(비어 있음)

## 2026-12-09 로컬 세션 요약(Opus): `kiln import` 1단계, Godot 4 2D (넘겨받을 일 있음)

- **이 PR(브랜치 `claude/kiln-import`)**: `node src/cli.ts import SRC --out DIR`. 엔진마다 reader가 공통 중간 표현(`src/import/ir.ts`)을 만들고 writer 하나(`write.ts`)가 장면·이미지·스크립트 스텁·`IMPORT.md`를 쓴 뒤 `check`를 돌린다(실패하면 exit 1). Godot 4 reader(`godot.ts`, 텍스트 파서 `variant.ts`): 바디·모양(사각·원·다각·돌린 사각=poly)·Sprite2D·TileMap/TileMapLayer(아틀라스에서 타일을 잘라 `paint`)·Camera2D·Label·그룹·입력 맵·인스턴스 장면. 노드와 남은 속성마다 moved/close/not moved 메모(`--json`). 스크립트는 번역하지 않고 원문을 스텁 주석에. `guide import` 주제(코어 가이드 바이트는 그대로). 설계·지원표 `docs/IMPORT.md`, 시험 `tests/import.test.ts`(직접 만든 원본 `tests/fixtures/import/godot2d`), PARITY 행 1개(일부 게이트, 63행).
- **확인하지 않은 것**: 실제 Godot 편집기가 저장한 프로젝트(원본은 손으로 썼다), Godot 4.4+ `uid://`만 있는 참조(코드는 있으나 시험 없음). 로컬 전체 시험에서 브라우저 2개·`demo dodge`(90초 시간 초과)가 실패했는데 이 변경과 닿지 않는다(CI로 확인).
- **남은 것(Opus, 다음 세션)**: 2) Godot 3D(Node3D, MeshInstance3D·glTF, 3D 모양, Camera3D→`eye`, 빛). 축: Godot y-up·미터 → Kiln y-down. `web/view3.ts`의 glTF 축 처리는 메인 체크아웃 훅이 막으니 `repomap --symbol`로 읽는다. 3) Tiled(`.tmx`/`.tmj`)와 LDtk → `tiles`(reader 하나씩, `READERS`에 추가). 4) Unity·GameMaker·Defold·Construct·Unreal(내보낸 glTF/FBX만) 조사를 `docs/IMPORT.md` "Next readers"에. 끝나면 사용자에게 PR 번호·지원 범위·못 옮기는 것 목록 보고.

## 다음 일

**2026-12-02 정리. 이 목록이 현재 순서다.** 모델 몫의 할 일은 여기에 다시 적지 않는다: 맨 위 "모델 작업 대기열"이 정본이고, 그다음은 담당 모델의 가장 최근 세션 절 "남은 것"이다. 끝난 일은 지운다.

0. **야망(2026-12-08, 12-09 개정)**: 목표는 [`docs/AMBITION-2026-12-08.ko.md`](docs/AMBITION-2026-12-08.ko.md)의 A·B·C이고 거기 적힌 기법은 열린 조사다(정해진 구현 아님). 실패는 [`IMPOSSIBLE.md`](IMPOSSIBLE.md)에.
1. **사용자**: H1·H2·H3 화면 판정(판정 전에는 `auto-results.json`·`answer.json`을 열지 않는다), `PRETEST-RESULT.ko.md` "사용자가 정할 것" 중 남은 것.
2. **모델**: 대기열의 자기 줄 → 자기 몫의 가장 최근 세션 절 "남은 것". 분담은 `docs/STATE.md`의 "작업 규칙".
3. **그 뒤**: 봉인 S1·S2·S4의 Godot 쪽 실행(Kiln 쪽은 2026-12-03에 했다), 사람 판정 뒤 자동 판정 일치율, `solve` 남은 한계, `docs/PARITY.md`의 남은 행. 외부에 보이는 순서와 완료 조건은 `ROADMAP.md`(2026-12-04)이고, 단계를 마치면 같은 PR에서 그 줄을 고친다.
4. **문맥 비용**: 2026-12-03에 계정 플러그인 23개를 프로젝트 `.claude/settings.json`에서 껐다(헤드리스 첫 호출 50,020 → 39,277토큰, `docs/CONTEXT-2026-12-03.ko.md`). `node scripts/sessioncost.ts`로 새 세션의 첫 호출을 보고 대화형 값을 기록한다.
5. **엔진 구조(2026-12-03)**: `docs/BORROW.ko.md` 24 → 25 → 3+26 → 27·28(프로파일러, 병렬 도구, 격자, 3D 컬링, 보간). 무엇이 이미 있는지는 `docs/ENGINES-2026-12-03.ko.md`.

CI: `demo`의 Pages 배포 오류는 `--failed` 재실행이 아니라 `gh workflow run demo`로 새로 돌린다. `spikes`에서 Windows 소프트웨어 WebGPU 조합은 2026-11-30에 뺐다(`spikes/RESULTS.md`의 알려진 실패).
