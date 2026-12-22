# Issue drafts

Six tasks written in the form of `.github/ISSUE_TEMPLATE/task.yml` (baseline, to reproduce, done when,
test command). They are files only: opening them as issues is a separate decision
(docs/FORGE-PLAN-2026-12-20.ko.md, decision 5). None of them repeats an open good first issue (#39 to #49).

Baselines were taken on main `e6835af`, Linux, Node 24, in a game made by `kiln new b`
(`kiln` = `node src/cli.ts`).

| File | Title | Size |
|---|---|---|
| [01-option-value.md](01-option-value.md) | An option given without its value is an error that names the option | good first issue |
| [02-unknown-command.md](02-unknown-command.md) | A mistyped command gets one line with the nearest command, not the whole help | good first issue |
| [03-help-command.md](03-help-command.md) | `kiln help CMD` and `kiln CMD --help` print only that command | good first issue |
| [04-example-impulse-force.md](04-example-impulse-force.md) | An example for `impulse` and `force` | good first issue |
| [05-example-nav-links.md](05-example-nav-links.md) | An example for `navcost` and `navlink` | good first issue |
| [06-example-slider-field.md](06-example-slider-field.md) | An example for `slider` and `field` | good first issue |

Every draft's checks need the optional 3D physics backend once per checkout: `npm ci --prefix backends/rapier`.
The first independent trial (PR #303) found that this was not said.

To open one later: the title is the file's first heading, the body is the rest, the label is `task`
plus `good first issue`.
