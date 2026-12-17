# Sponsors: how the list and the account details are kept

[English](#english) | [한국어](#한국어)

## English

Kiln takes support by bank transfer only (no GitHub Sponsors). Everything shown about it — the account, what donations are used for, and the sponsor list — comes from one file, [website/sponsors.json](../website/sponsors.json). `node scripts/sponsors.ts` writes it into the marked regions of the website ([website/index.html](../website/index.html), [website/ko/index.html](../website/ko/index.html)) and of [README.md](../README.md) and [README.ko.md](../README.ko.md). Do not edit between the `<!-- kiln:... -->` markers by hand: `node scripts/sponsors.ts --check` (run by `tests/sponsors.test.ts` and by the Pages workflow) fails when a file differs from the data.

**Adding a sponsor.** The maintainer confirms the deposit in the bank account, then asks the donor how they want to be listed: a name, a nickname, or not at all. Only what the donor agreed to is written. If they want to be listed, add one line to `sponsors` in `website/sponsors.json`:

```json
{ "name": "the name they agreed to", "date": "YYYY-MM-DD", "note": "optional, only if they asked for it" }
```

Then run `node scripts/sponsors.ts`, commit the data file together with the regenerated pages and READMEs, and merge to `main`. The `demo` workflow redeploys GitHub Pages, and the site at `/about/` shows the new list. Sponsors are shown oldest first (by date, then by name).

**Amounts are not published.** The data has no amount field, and the script rejects an `amount` key or any key it does not know. Do not put a donor's contact details, account number or anything else they did not ask to show into the file: it is public.

**Account details and what donations fund.** While `account.bank`, `account.holder`, `account.number` and `uses.en` / `uses.ko` are empty strings, the pages show "Not filled in yet" in a dashed box and ask people not to send anything yet. To fill them in, put the values in `website/sponsors.json`, run `node scripts/sponsors.ts`, commit and merge, the same way. The account number may hold digits, spaces and dashes.

## 한국어

Kiln은 계좌 이체로만 후원을 받습니다(GitHub Sponsors 없음). 계좌, 후원금을 쓰는 곳, 후원자 목록은 모두 파일 하나, [website/sponsors.json](../website/sponsors.json)에서 나옵니다. `node scripts/sponsors.ts`가 이것을 웹사이트([website/index.html](../website/index.html), [website/ko/index.html](../website/ko/index.html))와 [README.md](../README.md), [README.ko.md](../README.ko.md)의 표시된 구역에 씁니다. `<!-- kiln:... -->` 표시 사이는 손으로 고치지 않습니다. 파일이 데이터와 다르면 `node scripts/sponsors.ts --check`(`tests/sponsors.test.ts`와 Pages 워크플로가 돌린다)가 실패합니다.

**후원자 싣기.** 관리자가 계좌에서 입금을 확인한 뒤, 후원자에게 어떻게 실리고 싶은지(이름, 닉네임, 또는 싣지 않음) 묻습니다. 후원자가 동의한 것만 씁니다. 싣기를 원하면 `website/sponsors.json`의 `sponsors`에 한 줄을 더합니다.

```json
{ "name": "동의한 이름", "date": "YYYY-MM-DD", "note": "선택, 본인이 원할 때만" }
```

그다음 `node scripts/sponsors.ts`를 돌리고, 데이터 파일과 다시 만든 페이지·README를 함께 커밋해 `main`에 병합합니다. `demo` 워크플로가 GitHub Pages를 다시 배포하면 `/about/`의 사이트에 새 목록이 나옵니다. 후원자는 오래된 순(날짜, 같은 날이면 이름 순)으로 나옵니다.

**금액은 공개하지 않습니다.** 데이터에 금액 칸이 없고, 스크립트는 `amount` 키나 모르는 키를 오류로 봅니다. 후원자의 연락처, 계좌번호처럼 본인이 보이기를 원하지 않은 것은 파일에 넣지 않습니다. 이 파일은 공개됩니다.

**계좌 정보와 후원금을 쓰는 곳.** `account.bank`, `account.holder`, `account.number`, `uses.en`·`uses.ko`가 빈 문자열이면 페이지에 점선 상자로 "아직 비어 있음"이 나오고, 아직 보내지 말라는 안내가 붙습니다. 채우려면 `website/sponsors.json`에 값을 넣고 `node scripts/sponsors.ts`를 돌려 같은 방법으로 커밋·병합합니다. 계좌번호에는 숫자, 공백, 대시만 쓸 수 있습니다.
