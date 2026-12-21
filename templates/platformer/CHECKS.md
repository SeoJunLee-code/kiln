# What this game must do

Each row is "do this, see that". The expect lines under a `# check N` comment (in the scenes and the
`.input` files) show row N, so `kiln test` on this folder answers for it; `# judge N: why` leaves it to a person
(`kiln guide checks`). When you change the game, change its rows and its expects together.

| # | Do | See |
|---|---|---|
| 1 | Start the game; press Enter. | The name, the keys, `Press Enter`; then the level opens. |
| 2 | Press Right, Left, Up. | The hero walks each way and stops when let go; jumps and lands. |
| 3 | Touch a coin. | It disappears; one more coin is counted. |
| 4 | Touch a bat. | One life less, and back to the start. |
| 5 | Fall into the pit. | One life less, and back to the start. |
| 6 | Lose three lives. | The game-over screen opens. |
| 7 | Reach the flag. | The winning screen opens. |
| 8 | Press Enter on either end screen. | The title comes back. |
| 9 | Look, listen, play. | The pictures, the sounds and the text go together and can be read; it feels right to play. |
