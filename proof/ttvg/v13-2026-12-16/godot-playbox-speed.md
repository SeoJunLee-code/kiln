# TTVG play box: Godot side speed (measured 2026-12-16)

Machine: 4 CPUs (`nproc`), no GPU. Godot 4.7.2-stable official (SHA-512 matched SHA512-SUMS.txt).
Godot fell back from Vulkan to OpenGL Compatibility on **Mesa llvmpipe (software)**; V-Sync could not be set; dummy audio.
Each CLI call = 2 imports (empty "noise" project + game) + 1 empty-project run (end 1000) + game run.
"Run" = the game's Godot process alone under xvfb-run (timed by a wrapper around the binary).
All plays rc=0, all shots produced, "errors and warnings: none".

| series | plan | end (ms) | shots | pngs | CLI wall (s) | wall/end | game run (s) | run/end | 2 imports (s) | empty run (s) |
|---|---|---|---|---|---|---|---|---|---|---|
| S1-godot-1 | p5 | 5000 | 4 | 4 | 12.25 | 2.45 | 2.17 | 0.43 | 8.81 | 0.97 |
| S1-godot-1 | p7 | 20000 | 18 | 18 | 13.57 | 0.68 | 6.44 | 0.32 | 6.31 | 0.58 |
| S1-godot-1 | p3 | 46000 | 22 | 22 | 23.04 | 0.50 | 14.17 | 0.31 | 8.01 | 0.62 |
| S1-godot-1 | p13 | 66000 | 30 | 30 | 25.07 | 0.38 | 17.52 | 0.27 | 6.77 | 0.55 |
| S1-godot-2 | j5 | 8000 | 11 | 11 | 10.29 | 1.29 | 2.61 | 0.33 | 6.88 | 0.59 |
| S1-godot-2 | j4 | 20000 | 17 | 17 | 13.16 | 0.66 | 5.98 | 0.30 | 6.42 | 0.54 |
| S1-godot-2 | j10 | 32000 | 24 | 24 | 18.19 | 0.57 | 10.83 | 0.34 | 6.62 | 0.55 |
| S1-godot-2 | p2 | 50000 | 23 | 23 | 22.27 | 0.45 | 14.83 | 0.30 | 6.69 | 0.52 |
| S4-godot-1 | p1 | 2000 | 1 | 1 | 9.31 | 4.66 | 1.15 | 0.57 | 7.43 | 0.53 |
| S4-godot-1 | p3 | 8000 | 11 | 11 | 10.55 | 1.32 | 3.16 | 0.39 | 6.60 | 0.60 |
| S4-godot-1 | p5 | 13000 | 26 | 26 | 11.98 | 0.92 | 4.78 | 0.37 | 6.41 | 0.58 |
| S4-godot-1 | p4 | 17200 | 32 | 32 | 13.28 | 0.77 | 5.92 | 0.34 | 6.59 | 0.55 |
| **kiln** S1-kiln-3 | q5 | 46000 | 36 | 36 | 51.09 | **1.11** | – | – | – | – |

Medians (Godot, 12 plays): CLI wall/end **0.73**; game run/end **0.335** (≈3x real time, ~200–225 frames/s at fixed 60 fps on llvmpipe);
fixed overhead per CLI call ≈ 7–9.5 s (two `--import` at 3.2–4.8 s each, empty run ~0.55 s).
