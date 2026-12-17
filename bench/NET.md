# Many players on an authoritative server

Measured by `node bench/net.ts --seconds 10` on 2026-12-16 (Node v24.22.3, Intel Xeon @ 2.30GHz,
4 threads, nothing else running). Measured, not gated: CI checks what the server does
(`tests/net.test.ts`, `tests/netserver.test.ts`), not how fast.

The relay runs the game itself, as `kiln relay --scene` does (`src/relay.ts`, `Authority` in
`src/net.ts`), on the wall clock at the world's 60 ticks a second, in this process. Every player is
the page's own code (`join` of `web/netplay.ts`, a `Session` in server mode) over its own
WebSocket, all of them in three child processes that run frames at 60 a second, as a browser
does. Each player changes what it holds about three times a second (a random choice of the four
arrows). The scene (`arena` in `bench/net.ts`): four walls, a runner for each player and two coins
each that the runners pick up. With a lag, every message of every player waits that long each way
(40 ms each way: 80 ms there and back). Measured over 10 seconds after one to warm up.

| players | lag each way | server ticks a second | server tick ms (mean / p99 / max) | Authority.step alone, µs | bytes out a tick (all players) | bytes in a tick | down / up a player, bytes/s | late inputs | hashes checked, differed | page ms a frame | rollbacks / ticks run again a second, a page |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 16 | 0 ms | 60.0 | 0.221 / 0.672 / 0.87 | 25.2 | 291 | 461 | 1090 / 1730 | 0.00% | 352, 0 | 0.238 | 30.9 / 261 |
| 16 | 40 ms | 59.9 | 0.194 / 0.552 / 0.97 | 19.8 | 292 | 462 | 1093 / 1731 | 0.00% | 336, 0 | 0.198 | 31.6 / 269 |
| 64 | 0 ms | 60.1 | 0.455 / 1.959 / 5.15 | 77.2 | 2047 | 1876 | 1922 / 1761 | 0.00% | 1408, 0 | 0.730 | 23.9 / 366 |
| 64 | 40 ms | 60.0 | 0.457 / 2.325 / 4.45 | 72.8 | 2096 | 1876 | 1965 / 1759 | 0.14% | 1344, 0 | 0.640 | 31.9 / 341 |

- **Server tick**: what one tick of the clock costs the server: deciding the tick, running the game
  and writing the decision to every socket. With 64 players it is under half a millisecond on
  average and under 2.5 ms at the 99th percentile, of the 16.7 ms a tick has; the clock kept 60
  ticks a second in every run. `Authority.step alone` is the deciding and the game without sockets.
- **Bytes**: a decision is the tick and only the inputs that changed (`{"t":1234,"d":[5,3]}`), so a
  player receives about 2 KB a second with 64 players and 1 KB with 16. Each player sends its input
  every tick (about 29 bytes with the frame), about 1.7 KB a second. WebSocket headers are counted.
- **Late inputs**: inputs that reached the server after their tick ran, and so counted as nothing
  held. A page keeps 8 ticks (133 ms) ahead of the server's last decision, so at 80 ms there and back
  0.14% are late with 64 players and none with 16.
- **Hashes**: every page sends the hash of its state every 30 ticks once it is sure of it; the
  server compared 1,344 to 1,408 of them a run with 64 players and none differed, so no page was
  given the server's state and none was out of step.
- **Pages**: a page's own cost a frame, rollbacks included: 0.2 ms with 16 players, 0.6 to 0.7 ms with 64.
  With 64 players something changes nearly every tick, so a page goes back about 30 times a second
  and runs some 350 ticks a second again.

## Against Godot

Godot 4's high-level multiplayer (`MultiplayerAPI` over ENet, WebSocket or WebRTC) has an
authoritative server in the sense that the server owns the nodes and sends their state
(`MultiplayerSynchronizer`, `MultiplayerSpawner`, RPCs); an ENet server takes 32 clients unless told
otherwise (`ENetMultiplayerPeer.create_server(port, max_clients = 32)`). It has no lobby, no
rejoin and no rollback of its own: those are left to the game. Kiln's server here runs the game,
decides every tick and corrects a page whose state goes wrong, with a lobby and rejoin, and was
measured at twice Godot's default count of clients. Godot was not run here: the comparison is of
what each offers, not of times.

## What this does not say

Everything ran on one machine over the loopback, so there is no loss, no jitter and no real
network; the lag is the same for every message. One room. The players share the three other
threads, so the page cost is a page among many, not one in a browser. The scene is 2D, with no
physics backend: with `physics=rapier` a page that comes back or goes wrong replays every decision
from the start, which this does not time. The 64-player cap is the scene format's
(`world players=` up to 64).
