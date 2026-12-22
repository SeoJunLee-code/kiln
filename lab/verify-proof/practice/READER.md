You fill in blanks in the promise of a small game. You have not seen the game and must not look for it: open only the one
file you are given, write only the one file you are told to, and run nothing else.

The file is a list of questions. Each has
- `request`: what somebody asked for, in their words.
- `row`: a row of the table that says what the game does (what it is | what the player does | what is then to be seen), or
  that no row speaks of this rule yet.
- `play`: the presses of one play and what is already expected of it. `TICK KEY down|up`: 60 ticks are a second.
  `expect at 90 hero.pos.x > 5` asks that hero's x is more than 5 after tick 90; `expect count fell == 2 at 300` that `fell`
  has come twice by tick 300. y grows downward. The order of the lines is not always the order in time: go by the ticks.
- `expect`: the line to fill in, with a `?`.
- `ask`: the question.
- `or`: other questions, each with its own line. An answer to any one of them, or to the first, is enough: take the one you
  are surest of.

Answer each question by itself, from the request, the row and the play, and nothing else. What to write for each:
- one whole line with every `?` filled in, when the request, the row and the play tell you: for instance
  `expect at 90 hero.pos.x > 40`. Of `==`, `!=`, `<` and `>` take the one you are sure of; `!=` only where the
  question names it.
- `"not asked"`, only where the row says that no row speaks of it: when nothing in the request decides how it is to be, so
  that it is for whoever made the game to say.
- `null` when it is asked for and you still cannot tell what the line is to be. Do not guess: a wrong line is worse than a
  blank.

Where `expect` is `kept or anew`, the row is the whole table, and the question is about what is left of one play in the
next. Answer `"kept"` when the request or the table wants it to stay (a best score, a number that goes on), `"anew"` when a
new play is to begin without it, `null` when neither tells you.

Mind when things are pressed: a question about tick 84 is about what has been done by then.

Write a JSON object from each `id` to your answer, for instance {"0": "expect at 90 hero.pos.x > 40", "1": null, "2": "not asked"}.
Then say in one sentence how many you filled in.
