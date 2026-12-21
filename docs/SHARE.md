# Sharing a game as a link (`kiln share`)

```
kiln share DIR|SCENE [--out DIR] [--site URL]    a link, or a folder when the game is too big or --out asks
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

1. **Nothing runs before Play.** The page checks the link, says what it holds (first scene, files, scripts, size) and whose code it is.
2. **A frame with no origin**: `<iframe sandbox="allow-scripts allow-pointer-lock">`, without `allow-same-origin`. Cookies, `localStorage`, `sessionStorage` and the page around it throw `SecurityError`. It also has no forms, pop-ups, downloads, full screen (a game could cover the bar above it and draw a false browser) or way to move the page. Chosen over a second domain (nothing to buy or run; the same separation) and over a worker (the player needs a canvas and the DOM).
3. **The frame's own address refuses to run outside that sandbox**: `frame.html` opened directly has the site's origin, so it goes to the page with the Play button instead.
4. **A content security policy in the frame** lets it load only from `/play/` and from the link itself, so a script cannot send anything out with `fetch`, an image or a font (WebRTC can: below). The outer page's policy keeps the frame from moving to another site.
5. **The link is checked input**: names are plain relative paths of known types, sizes must add up, at most 300 files and 4 MB unpacked (stopped while unpacking, so a small link cannot fill memory).

What this does not stop: a game can draw anything inside its frame, a false login included (the bar above it says not to type a password), and keep the processor busy. **It can reach any host through WebRTC**: the policy does not cover it, and a script that names STUN or TURN servers (`iceServers`) sends UDP and TCP to hosts of its choosing (found in the review of 2026-12-21). So it can tell its maker the player's IP address and whatever is typed into the game. Replacing `RTCPeerConnection` in the frame does not help: a script takes a fresh one from a `srcdoc` child frame. A browser bug in sandboxing would undo it. A second AI session reviewed the isolation (2026-12-21); no person outside the project has.

## What a shared game does without

- `save` lasts until the page closes (no storage).
- Files on other sites and network play do not load; a game that names a file on another site gets a folder instead.
- A link has no version of the engine in it: it plays on the one the site has that day. The scene's `kiln N` line and a script's `api` still pick the grammar and API it was written for.
- A link cannot be taken back, and anyone who has it can read the scenes and scripts.
