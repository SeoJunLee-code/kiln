// The guide's `checks` topic (src/guide.ts registers it): how a spec's pass checks become expects
// that `test` answers for, and which of them stay with a person. src/speccheck.ts reads the comments.
export const CHECKS_TOPIC = {
  about: 'spec checks as expects: what test shows alone, what a person must see',
  text: `The game's pass checks are rows of CHECKS.md in its folder (else SPEC.md there or one up):
  > request: what was asked, word for word       > no lose: why   (or no win), when there is none
  | # | Is | Do | See | Words |
  |---|---|---|---|---|
  | 1 | rule | Touch a coin. | It goes; the count is one more. | take the coins |
Is: control, rule, thing, win or lose (control, win and lose must be there). Do: none, when nothing is
done. Words: those of the request the row stands for, or (decided). With Is and Words done proves the
rows in 5 s (--budget S): right; wrong: change the game, at the line it names; unproved: a row would hold
for a broken game too, or a rule has no row: change the rows and expects. apply and check
keep the rows as first seen (~/.kiln/promises, on this machine), and a later change shows. A table of only Do and See is not proved, only tested.
A comment above expects says which row they show, in the scene or in a NAME.CASE.input:
  # check 1
  expect at 60 score.tally.n == 0
  expect at 90 score.tally.n == 1
  (a blank line ends it; "# check 1, 2" is both)
  # judge 1: the coin is gold       what of row 1 no state shows: a person looks
test DIR (--spec FILE: another list) then says of each row: pass, part (a judge note is left),
judge, open (no expect says anything of it) or FAIL.
Do -> keys in the input; See -> expects on state, on both sides of the act:
  a text shows          at N who.label.text == Run_over    (spaces are _; a {who.comp.field}
                        label keeps its braces: check the field)
  goes up / one more    the value at two ticks around it
  stops, pauses         the same pos or value at two ticks, then another after going on
  disappears            gone #coin by N, or count EVENT == 1 at N
  passes / never passes event NAME by N, reach A B by N / never A B
  a colour changes      who.sprite.color at two ticks (that it is drawn so: a judge)
  a limit               at N of a long press, and once more later
  twice the same        two NAME.CASE.input files with the same expects
  a new scene opens     event of the button or trigger that loads it
A row is shown only when its expects say ALL of it; for the rest write # judge. Always a judge's:
colours and pictures as seen, readable, smooth, fair, fun, how it sounds, "no warning in the window".
A field no one draws is not a text on the screen: check the label, not a flag behind it.
Then break the game once (a rule off) and see that row FAIL: an expect that cannot fail shows nothing.
kiln prove (guide prove) plays screen checks that need more than fixed ticks.`,
};
