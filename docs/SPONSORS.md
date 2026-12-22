# Sponsors: how the list and the account details are kept

[English](#english) | [한국어](#한국어)

## English

Kiln takes support by bank transfer only (no GitHub Sponsors). Everything shown about it — the account, what donations are used for, and the sponsor list — comes from one file, [website/sponsors.json](../website/sponsors.json). `node scripts/sponsors.ts` writes it into the marked regions of the website ([website/index.html](../website/index.html), [website/ko/index.html](../website/ko/index.html)) and of [README.md](../README.md) and [README.ko.md](../README.ko.md). Do not edit between the `<!-- kiln:... -->` markers by hand: `node scripts/sponsors.ts --check` (run by `tests/sponsors.test.ts` and by the Pages workflow) fails when a file differs from the data.

**Adding a sponsor.** There is no form. The name on the deposit says it: a name that ends in `불꽃` (flame) asks to be listed, as what comes before it (`하늘불꽃` is listed as `하늘`). Any other deposit is entered as `익명` (anonymous), whatever name the bank shows; if someone says otherwise later, what they say goes. The maintainer confirms the deposit in the bank account and adds one line to `sponsors` in `website/sponsors.json`, one per person however much or often they send:

```json
{ "name": "the name they agreed to", "date": "YYYY-MM-DD", "note": "optional, only if they asked for it" }
```

Then run `node scripts/sponsors.ts`, commit the data file together with the regenerated pages and READMEs, and merge to `main`. The `demo` workflow redeploys GitHub Pages, and the site at `/about/` shows the new list. Sponsors are shown oldest first (by date, then by name).

**The sponsor page** ([website/ko/support/](../website/ko/support/index.html), Korean only) shows a climbing kiln with 100 stoke holes, one lit for each entry in `sponsors`. `scripts/sponsors.ts` also writes that picture and the two scenes of its fire (`fire/kiln-wide.kiln`, `fire/kiln-tall.kiln`, from [scripts/kilnfire.ts](../scripts/kilnfire.ts)). The Pages workflow builds them with `kiln build`, and `support.js` has the engine draw the fire over the still picture. After changing a heading of the page, run [scripts/kilnfont.py](../scripts/kilnfont.py): the heading font holds only the letters in use.

**Amounts are not published.** The data has no amount field, and the script rejects an `amount` key or any key it does not know. Do not put a donor's contact details, account number or anything else they did not ask to show into the file: it is public.

**Account details and what donations fund.** While `account.bank`, `account.holder`, `account.number` and `uses.en` / `uses.ko` are empty strings, the pages show "Not filled in yet" in a dashed box and ask people not to send anything yet. To fill them in, put the values in `website/sponsors.json`, run `node scripts/sponsors.ts`, commit and merge, the same way. The account number may hold digits, spaces and dashes.

## 한국어

Kiln은 계좌 이체로만 후원을 받습니다(GitHub Sponsors 없음). 계좌, 후원금을 쓰는 곳, 후원자 목록은 모두 파일 하나, [website/sponsors.json](../website/sponsors.json)에서 나옵니다. `node scripts/sponsors.ts`가 이것을 웹사이트([website/index.html](../website/index.html), [website/ko/index.html](../website/ko/index.html))와 [README.md](../README.md), [README.ko.md](../README.ko.md)의 표시된 구역에 씁니다. `<!-- kiln:... -->` 표시 사이는 손으로 고치지 않습니다. 파일이 데이터와 다르면 `node scripts/sponsors.ts --check`(`tests/sponsors.test.ts`와 Pages 워크플로가 돌린다)가 실패합니다.

**후원자 싣기.** 신청서는 없습니다. 입금자명으로 압니다. `불꽃`으로 끝나는 이름은 실어 달라는 뜻이고, 그 앞부분을 싣습니다(`하늘불꽃`이면 `하늘`). 그 밖의 입금은 은행에 어떤 이름이 보이든 `익명`으로 적습니다. 나중에 본인이 다르게 말하면 그 말을 따릅니다. 관리자가 계좌에서 입금을 확인하고 `website/sponsors.json`의 `sponsors`에 한 줄을 더합니다. 얼마를, 몇 번 보냈든 한 사람에 한 줄입니다.

```json
{ "name": "동의한 이름", "date": "YYYY-MM-DD", "note": "선택, 본인이 원할 때만" }
```

그다음 `node scripts/sponsors.ts`를 돌리고, 데이터 파일과 다시 만든 페이지·README를 함께 커밋해 `main`에 병합합니다. `demo` 워크플로가 GitHub Pages를 다시 배포하면 `/about/`의 사이트에 새 목록이 나옵니다. 후원자는 오래된 순(날짜, 같은 날이면 이름 순)으로 나옵니다.

**후원 페이지**([website/ko/support/](../website/ko/support/index.html))에는 구멍이 100개인 오름가마가 있고, `sponsors` 한 줄마다 구멍 하나에 불이 켜집니다. 이 그림과 불의 장면 파일 둘(`fire/kiln-wide.kiln`, `fire/kiln-tall.kiln`, [scripts/kilnfire.ts](../scripts/kilnfire.ts))도 `scripts/sponsors.ts`가 씁니다. Pages 워크플로가 이 장면을 `kiln build`로 빌드하고, `support.js`가 멈춘 그림 위에 엔진으로 불을 그립니다. 이 페이지의 제목을 고치면 [scripts/kilnfont.py](../scripts/kilnfont.py)를 돌립니다. 제목 글꼴에는 쓰는 글자만 들어 있습니다.

**금액은 공개하지 않습니다.** 데이터에 금액 칸이 없고, 스크립트는 `amount` 키나 모르는 키를 오류로 봅니다. 후원자의 연락처, 계좌번호처럼 본인이 보이기를 원하지 않은 것은 파일에 넣지 않습니다. 이 파일은 공개됩니다.

**계좌 정보와 후원금을 쓰는 곳.** `account.bank`, `account.holder`, `account.number`, `uses.en`·`uses.ko`가 빈 문자열이면 페이지에 점선 상자로 "아직 비어 있음"이 나오고, 아직 보내지 말라는 안내가 붙습니다. 채우려면 `website/sponsors.json`에 값을 넣고 `node scripts/sponsors.ts`를 돌려 같은 방법으로 커밋·병합합니다. 계좌번호에는 숫자, 공백, 대시만 쓸 수 있습니다.
