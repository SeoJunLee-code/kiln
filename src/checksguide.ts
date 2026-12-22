// The guide's `checks` topic (src/guide.ts registers it): how a spec's pass checks become expects
// that `test` answers for, and which of them stay with a person. src/speccheck.ts reads the comments.
export const CHECKS_TOPIC = {
  about: 'spec checks as expects: what test shows alone, what a person must see',
  text: `The game's pass checks are rows of CHECKS.md in its folder (else SPEC.md there or one up):
  | # | Do | See |
  |---|---|---|
  | 1 | Touch a coin. | It goes; the count is one more. |
A comment above expects says which row they show, in the scene or in a NAME.CASE.input:
  # check 1
  expect at 60 score.tally.n == 0
  expect at 90 score.tally.n == 1
  (a blank line ends it; "# check 1, 2" is both)
  # judge 1: the coin is gold       what of row 1 no state shows: a person looks
test DIR (--spec FILE: another list) then says of each row: pass, part (a judge note is left),
judge, open (no expect says anything of it) or FAIL. N is a row of the game's CHECKS.md: a starter
brings its own rows, so write your spec's rows there first.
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
  a new scene opens     a NAME.CASE.input goes on after a line "scene OTHER.kiln" in the scene
                        that is loaded: ask there what it shows, what is handed on, what is 0 again
A row is shown only when its expects say ALL of it; for the rest write # judge. Always a judge's:
colours and pictures as seen, readable, smooth, fair, fun, how it sounds, "no warning in the window".
A field no one draws is not a text on the screen: check the label, not a flag behind it.
done says first which rows no expect speaks of; one that cannot fail (count X >= 0) is none.
Then break the game once (a rule off) and see that row FAIL: an expect that cannot fail shows nothing.
kiln prove (guide prove) plays screen checks that need more than fixed ticks.
kiln playtest SCENE plays without a model: dead ends, and seconds with nothing to do (quiet).`,
};
