# What this game must do

Each row is "do this, see that". The expect lines under a `# check N` comment (in the scenes and the
`.input` files) show row N, so `kiln test` on this folder answers for it; `# judge N: why` leaves it to a person
(`kiln guide checks`). When you change the game, change its rows and its expects together.

| # | Do | See |
|---|---|---|
| 1 | Start it. | A board, the buttons, `Generation 0`, 5 a second, the keys. |
| 2 | Click a cell; drag over cells. | The cell flips; every cell passed over becomes what the first became. |
| 3 | Move the pointer. | `Cell` shows the column and row under it, from 0,0. |
| 4 | Press Step with three in a line. | They turn upright (the Life rule); one generation more. |
| 5 | Press Play; press it again. | Generations run and the button reads `Pause`; then they stop. |
| 6 | Press Slower and Faster to the ends. | 1, 2, 5, 10, 30 a second and no further. |
| 7 | Press Clear; press Random. | No cell alive, generation 0; then about a third alive. |
| 8 | Press Undo. | The last change by hand or button is taken back. |
| 9 | Look, listen, play. | The pictures, the sounds and the text go together and can be read; it feels right to play. |
