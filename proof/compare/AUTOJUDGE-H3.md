# Automatic judge, first run on H3 (2026-11-29)

A development measurement. It decides nothing: the H3 verdicts stay with the person's screen
checks (`scripts/judge.ts`), and agreement can only be computed once those exist.

## The judge command

`scripts/judgewith.ts` (tests: `tests/judgewith.test.ts`). One headless Claude Code call per
packet. The pictures go in on stdin as image blocks, and the call has no tools (`--tools ""`),
so the judge cannot open files, the game's source, or the engine. Isolated like the
comparison runs: `--setting-sources ""`, `--strict-mcp-config` with no servers, no slash
commands, no saved session. Model: Sonnet 5.5.

Blinding: the packet title (it names the run, so the engine) is replaced, pictures are
numbered instead of named (`godot00000060.png`), `.kiln` is cut from scene names. What
still tells the engines apart: how each picture was taken (Kiln: scenes replayed through
the agent's own input; Godot: the first 3 s with no key pressed) and how each engine draws.

The reply is the JSON object first, then one line per `pass` or `fail` naming the picture
that shows it. Only the JSON goes to `autojudge`; the whole reply is kept as `answer.json`
beside the packet, so a person can check each answer against its picture.

Command, from the repository folder:

```
node scripts/autojudge.ts ../_archive/kiln-compare --spec H3 --judge ../_archive/kiln-compare/auto-packets-H3 --with "node scripts/judgewith.ts --claude CLAUDE.exe"
```

## Result (packets built on 2026-11-29 from the archive, engine `1f50d8d` for Kiln games)

| Game | Checks answered (of 16) | Price |
|---|---|---|
| godot-file-1, -2 | 0 | $0.032, $0.034 |
| godot-file-3 | 1 (check 1 pass) | $0.032 |
| godot-mcp-1, -2, -3 | 0 | $0.034, $0.037, $0.033 |
| kiln-1 | 3 | $0.069 |
| kiln-2 | 2 (5 pass, 6 fail) | $0.096 |
| kiln-3 | 4 | $0.101 |

Total about $0.47 and under 3 minutes. Answers are in `_archive/kiln-compare/auto-results.json`.

What this shows:

- **Coverage is lopsided by construction.** A Godot game is seen only as it starts, so only
  check 1 (the menu) is reachable; a Kiln game is seen through its own recorded input. Any
  agreement figure has to be read with this beside it, as `--agree` already does.
- **Check 1 is not answerable from pictures.** It also asks for "no error or warning where the
  game was started", which is a console, not a screen. Five of six Godot judgments said so and
  answered `unsure`; one answered `pass`. A check that pictures cannot settle makes the judge
  inconsistent.
- **The judge wobbles between runs.** kiln-2 was judged three times: {1 pass, 5 pass, 6 fail,
  13 pass}, then {5 pass, 6 fail} twice. Checks 5 and 6 held; 1 and 13 did not.
- **One fail checked by hand and it holds as a reading of the pictures.** kiln-2, check 6
  ("roll off an edge ... back at the start, the timer near 60"): at `level3@300` the score is
  3, lives 3, time 55; at `level3@450` lives 2, score 0, time 53 and the level is gone from the
  screen. Whether that game really fails the check is the person's screen check to decide.

## Not done

- Agreement with the person (`--agree`): there is no `judge-results.json` yet. **Judge the
  nine games before opening `auto-results.json` or any `answer.json`**, so the automatic
  answers cannot lead the person's.
- Judging H1 and H2 the same way: no packets built for them yet.
- Measuring the wobble properly (several runs per packet) and a cheaper model.
