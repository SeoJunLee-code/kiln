## What changed

<!-- One or two sentences: what is true now that was not before. One topic per pull request. -->

## Pass conditions

<!-- Written before the work: what makes this PR mergeable without asking (CLAUDE.md "PR").
     One "- " line each: tests, hashes, a performance bound. A PR that changes website/ or a README
     also lists a screenshot item (desktop and mobile) and a link item (where to see it).
     CI (prbody) fails without this section. "## 통과 조건" works too. -->

- 

## Why

<!-- The issue it closes (Closes #N), the scoreboard row, or the reason. -->

## How it was checked

<!-- The commands you ran and what they said. Tick what applies. -->

- [ ] `npm test`
- [ ] `node scripts/hashes.ts --check`
- [ ] `node scripts/images.ts` (only if something drawn changed)
- [ ] a new or changed test fails without this change: `tests/...`
- [ ] other: <!-- for example node scripts/solveall.ts, bench/kilnbench.ts before and after -->

## What moved

<!-- Write "none" where nothing did. -->

- Scoreboard row (docs/PARITY.md):
- Example hashes (examples/HASHES), and why each moved:
- Reference pictures (tests/images, from the CI artifact), and what changed in them:
- Engine bytes of a built game (tests/edition.test.ts):

## CHANGELOG

<!-- What a user of Kiln notices, one "- " line each, or "none". Do not edit CHANGELOG.md itself:
     scripts/changelog.ts gathers these lines before a release. -->

- 

## Not checked

<!-- What you could not run or did not look at: a GPU, a phone, Windows, a person playing. -->

<!-- If an AI agent wrote part of this, say so here. The same rules apply. -->
