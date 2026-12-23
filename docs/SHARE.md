# Sharing a game as a link (`kiln share`)

```
kiln share DIR|SCENE [--out DIR] [--site URL]    a link, or a folder when the game is too big or --out asks
kiln share LINK --out DIR                        the game of a link as a folder: change it, `kiln share DIR` again
kiln share --player DIR                          the page links open, for a site of one's own
```

`https://seojunlee-code.github.io/kiln/play/#1.DATA.k`: the whole game is in `DATA`. A browser does not send what follows `#` to the server, so the host never receives the game. Code: `src/share.ts` (command), `web/link.ts` (format, one file for both sides), `web/share.ts` (the page), `web/shareframe.ts` (the frame). Tests: `tests/share.test.ts`.

## What goes in

The first scene and every file it names, then what those scenes and scripts name, as `kiln build` publishes them (scripts as JavaScript, comments removed; `.lod` and compressed images when the sky asks). Files nothing names are listed as left out. The engine is not in the link: the page has all of it, and fetches the parts a game uses.

Format 1: base64url of a zlib stream of one line of JSON (first scene, parts used, file names and sizes), then the files' bytes. zlib's checksum catches a changed link. The closing `.k` catches a cut one, and gives a chat that drops a trailing `-` or `_` from a link a letter to end on.

## The limit: 32,000 characters, the whole address

| Where | Longest | Source |
|---|---:|---|
| Discord message | 2,000 | Discord support forum (4,000 with Nitro, third-party) |
| Telegram message | 4,096 | third-party limit tables |
| Slack message | 40,000, then cut | [Slack changelog, 2018](https://docs.slack.dev/changelog/2018-truncating-really-long-messages) |
| WhatsApp message | 65,536 | third-party limit tables |
| Safari address | about 80,000 | second-hand |
| Firefox address | 1 MiB | [Mozilla bug 1135354](https://bugzilla.mozilla.org/show_bug.cgi?id=1135354) |
| Chrome address | 2 MB | second-hand; sources disagree |

32,000 is under every browser figure in the table and under Slack's cut, with room for words around the link. No single number suits every chat, so the command says which ones a link of that length fits: 2,000 and 4,096 are the two steps. KakaoTalk was not found. Only Chrome was tried here, and no messenger was.

Measured 2026-12-21 (`shareLink` on each file of `examples/`, address included):

| Length | Examples (of 46) |
|---|---:|
| at most 2,000 (Discord) | 33 (72%) |
| at most 4,096 (Telegram) | 36 (78%) |
| at most 32,000 (a link) | 43 (93%) |

Median 936. Over the limit: depot3d 54,420, gallery3d 55,687, boulders3d 140,343, each for its `.glb`/`.gltf` models and PNG. Templates: editor 6,016, runner 19,704, race 20,996, platformer 24,483 (mostly WAV).

## Whose code runs

Opening a link and pressing Play runs JavaScript written by whoever made it. Every project page of a GitHub account shares one origin, so without a wall that code could read and change what any of them stores. What stands in the way:

1. **Nothing of the link runs before Play.** The page checks the link, says what it holds (first scene, files, scripts, size) and whose code it is. The frame below is already there, with Kiln's engine and nothing of the game; the page hands it the game on Play.
2. **A frame with no origin**: `<iframe sandbox="allow-scripts allow-pointer-lock">`, without `allow-same-origin`. Cookies, `localStorage`, `sessionStorage` and the page around it throw `SecurityError`. It also has no forms, pop-ups, downloads, full screen (a game could cover the bar above it and draw a false browser) or way to move the page. Chosen over a second domain (nothing to buy or run; the same separation) and over a worker (the player needs a canvas and the DOM).
3. **The frame's own address refuses to run outside that sandbox**: `frame.html` opened directly has the site's origin, so it goes to the page with the Play button instead.
4. **A content security policy in the frame** lets it load only from `/play/` and from the link itself, so a script cannot send anything out with `fetch`, an image or a font (WebRTC can: below). The outer page's policy keeps the frame from moving to another site. What the frame says to the page (it is ready, a change was taken or refused, the game stopped) is taken as a stranger's word: it can have the page hand it the game it has, or show a line of text.
5. **The link is checked input**: names are plain relative paths of known types, sizes must add up, at most 300 files and 4 MB unpacked (stopped while unpacking, so a small link cannot fill memory).

What this does not stop: a game can draw anything inside its frame, a false login included (the bar above it says not to type a password), and keep the processor busy. **It can reach any host through WebRTC**: the policy does not cover it, and a script that names STUN or TURN servers (`iceServers`) sends UDP and TCP to hosts of its choosing (found in the review of 2026-12-21). So it can tell its maker the player's IP address and whatever is typed into the game. Replacing `RTCPeerConnection` in the frame does not help: a script takes a fresh one from a `srcdoc` child frame. **An iframe the game makes to another site loads nothing, but Chrome opens a connection to that host before it refuses** (found 2026-12-22): the host learns the IP address and the moment, and a name looked up can carry a few words. The frame's policy already forbids it, and a script can always make an iframe. `webrtc 'block'` in the policy was tried and Chrome 159 does not heed it. The other ways tried (some twenty: fetch, beacon, WebSocket, images, styles, fonts, prefetch, preload, speculation rules, workers, forms, links, opening or leaving the page) send nothing: `tests/share.test.ts`. A browser bug in sandboxing would undo it. A second AI session reviewed the isolation (2026-12-21); no person outside the project has.

## Changing a game and sending it on

On the page, **Change** opens the game's text (scenes and scripts) beside the game. A tenth of a second after the last key the frame takes the new text the way `kiln play` takes a saved file: the input so far runs again on the new text up to the tick the game was at, and the game goes on, nothing loaded again. The address of the page becomes the link of the changed game, and **Copy new link** copies it. Text that does not load leaves the game, and the address, as they were, and the page says why. A game that stops on an error of its own starts again with the next change.

By command: `kiln share LINK --out DIR` writes the game as a folder (LINK may be a `.txt` that holds it, also just what `kiln share` printed), any command changes and checks it, `kiln share DIR` prints the new link. An unchanged game gives the same link. Scripts come as they were built: JavaScript without comments, in `.ts` files. Nothing is run by opening, but `check`, `run` and `play` run a game's scripts on your machine with no sandbox: read a stranger's first.

Scripts that import each other in a circle need a browser of 2025 or later (Chrome 133, Safari 18.4), on the page only.

## From the press to playing

`node bench/linkplay.ts` measures it: a new browser, a phone's screen, a processor four times slower, Chrome's "Fast 4G" and "Slow 4G". "Played" is the first tick whose state the player's finger changed; Play and the first button are pressed the moment they are there, so a person's reading and reaching come on top.

2026-12-22, 4-core cloud machine without a graphics card, the middle of 5 (Slow 4G: 3), ms to "played". Before is main without this page, that morning; now is with #525 and #528 merged in:

| Game | Fast 4G, before | now | Slow 4G, before | now |
|---|---:|---:|---:|---:|
| maze (2D) | 2785 | 1040 | 8227 | 3070 |
| crate pushed (2D, Box2D) | 3667 | 1151 | 11391 | 3275 |
| platformer template's level (2D, sounds) | 3314 | 1332 | 9703 | 3298 |
| arena3d | 4186 | 1452 | 12194 | 3500 |
| glow3d (models) | 4427 | 1574 | 12357 | 3834 |
| roll3d on Box3D | did not start | 1791 | did not start | 4751 |
| tumble3d (Rapier) | 7128 | 2819 | over 20 s | 10264 |
| the longest link (Rapier, about 32,000 characters) | 7027 | 2888 | over 20 s | 10469 |

Every example and template whose game fits in a link and answers the pad was measured on Fast 4G (49 games with these): the slowest is quarry3d on Rapier, 2947. Single runs of the Rapier games go a little over 3 s (3035 the longest): Rapier's 1.18 MB is 1.2 s on Fast 4G and 6.6 s on Slow 4G; a new 3D game gets Box3D, which is a fifth of it. The browser slows neither its workers nor what draws; with the worker held back another 200 ms, as on a processor four times slower, two Rapier games took no longer (measured before the merge). No real phone, no graphics card, no WebGPU, no Safari or Firefox was measured, and the throttling leaves out finding the server and shaking hands with it.

What made it slow and what was done:

- The player's modules were asked for one after another, each a trip to the server (15 modules for a 2D game, 21 for a 3D one). The frame now asks for all of them at once, before Play; which a game needs beyond the usual is read from its text.
- The WebAssembly of the physics, the largest thing a game waits for (a file of its own also for Rapier since #525), is asked for by the page before the frame is there, and handed over as it comes.
- A 3D game ran on unseen while its view was being made, and its ticks held the view back. The view is made while the physics arrives (#528), and no tick is played until it has drawn once.
- The first step of Rapier stood still while the browser compiled it (65 ms on a desktop). A worker steps a small world first; what it compiled, the page has too.

A start that hangs: the page keeps its steps (`performance.getEntriesByType('mark')`: frame, ready, play, running, lost, stopped). A frame or a file of the player that does not arrive is asked for once more half a second later, in a new frame; after that the page says so. Until 2026-12-22 a lost `frame.html` or `page/frame.js`, and no other of the twenty files, left the page standing after Play without a word.

## What a shared game does without

- `save` lasts until the page closes (no storage).
- Files on other sites and network play do not load; a game that names a file on another site gets a folder instead.
- A link has no version of the engine in it: it plays on the one the site has that day. The scene's `kiln N` line and a script's `api` still pick the grammar and API it was written for.
- A link cannot be taken back, and anyone who has it can read the scenes and scripts.
