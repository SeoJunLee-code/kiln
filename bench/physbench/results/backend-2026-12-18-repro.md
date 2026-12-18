Machine: Intel(R) Xeon(R) Processor @ 2.30GHz, 4 cores, Linux 6.18.44-fc-v2836 x64, Node v24.22.3, Kiln 859962f, 2026-12-18T06:41:40.044Z. Repeats 3, each a fresh process.

### p95 tick time (ms): median of per-process p95 [min–max]; (×) = Kiln p95 / this p95

| scene | bodies | kiln | rapier-det | box2d-wasm-t1 | box2d-wasm-t4 |
|---|---:|---:|---:|---:|---:|
| pyramid | 5051 | 68.6 [62.4–70.7] | 15.1 [14.7–17.1] (4.5×) | 3.08 [2.96–3.90] (22.3×) | 2.91 [2.84–3.92] (23.5×) |
| many_pyramids | 22001 | 283 [262–302] | 74.4 [59.5–84.6] (3.8×) | 12.3 [10.8–16.1] (22.9×) | 14.9 [10.2–16.3] (19.0×) |
| smash | 9601 | 158 [144–178] | 49.3 [47.5–52.8] (3.2×) | 10.1 [9.94–11.8] (15.7×) | 10.0 [9.98–13.6] (15.8×) |
| spinner | 6078 | 140 [135–143] | 42.9 [37.4–47.8] (3.3×) | 9.27 [9.26–9.77] (15.1×) | 9.21 [9.19–10.8] (15.3×) |
| tumbler | 2027 | 34.0 [32.3–35.6] | 8.06 [7.87–8.12] (4.2×) | 1.86 [1.80–2.21] (18.2×) | 1.95 [1.89–2.20] (17.4×) |
| small-e100 | 5600 | 57.0 [55.9–60.9] | 17.8 [17.3–19.4] (3.2×) | 3.67 [3.59–3.94] (15.6×) | 4.01 [3.43–4.39] (14.2×) |

### Win check: every scene ≥ 10× faster than Kiln at p95 (1-thread value)

| engine | pyramid | many_pyramids | smash | spinner | tumbler | small-e100 | all ≥ 10× |
|---|---:|---:|---:|---:|---:|---:|---|
| rapier-det | 4.5× | 3.8× | 3.2× | 3.3× | 4.2× | 3.2× | no |
| box2d-wasm-t1 | 22.3× | 22.9× | 15.7× | 15.1× | 18.2× | 15.6× | yes |
| box2d-wasm-t4 | 23.5× | 19.0× | 15.8× | 15.3× | 17.4× | 14.2× | yes |

### Determinism on this machine: distinct final hashes over repeats (1 = all repeats equal)

| scene | kiln | rapier-det | box2d-wasm-t1 | box2d-wasm-t4 | wasm t1 = t4 |
|---|---|---|---|---|---|
| pyramid | 1 (7fa57d60) | 1 (752415e3) | 1 (c3af4b9f) | 1 (c3af4b9f) | yes |
| many_pyramids | 1 (e05249dc) | 1 (09920221) | 1 (b1c91fd6) | 1 (b1c91fd6) | yes |
| smash | 1 (a68198b3) | 1 (62a49c4c) | 1 (752022fc) | 1 (752022fc) | yes |
| spinner | 1 (4d06e673) | 1 (c31b4e05) | 1 (889186c8) | 1 (889186c8) | yes |
| tumbler | 1 (6e6ed37b) | 1 (4dad6ba6) | 1 (0843a2d5) | 1 (0843a2d5) | yes |
| small-e100 | 1 (8d16812d) | 1 (027f88de) | 1 (3629e2bc) | 1 (3629e2bc) | yes |

Load average (1 min) during runs: median 1.06, max 1.31.
