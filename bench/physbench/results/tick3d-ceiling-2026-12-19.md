# 3D backend p95 step (ms), median of 5 fresh processes

machine: Intel(R) Xeon(R) Processor @ 2.10GHz x4, linux x64, node v24.22.3, commit fc0491c

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids |
|---|---:|---:|---:|---:|
| rapier3d | 8.03 (6.94–8.34) | 15.24 (14.78–15.67) | 47.89 (46.08–52.23) | 103.76 (100.62–106.54) |
| box3d-t1 | 2.93 (2.71–3.31) | 5.22 (5.19–5.58) | 13.18 (11.32–13.70) | 26.35 (23.39–29.16) |
| box3d-t4 | 2.38 (2.32–2.64) | 3.35 (3.27–3.63) | 4.76 (4.64–5.12) | 7.92 (7.76–9.39) |
| box3d-native | 1.71 (1.60–2.22) | 3.99 (3.69–4.06) | 9.86 (9.52–10.15) | 20.79 (19.38–21.40) |
| box3d-native-t4 | 1.53 (1.45–1.58) | 2.40 (2.31–2.59) | 3.52 (3.35–3.78) | 6.23 (5.93–6.68) |
| kiln-rapier | 8.26 (8.04–8.70) | 15.78 (15.40–16.80) | 56.85 (55.74–60.51) | 117.34 (115.55–121.77) |

## kiln-rapier p95 / candidate p95 (x times faster)

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids | all >= 10x |
|---|---:|---:|---:|---:|---|
| rapier3d | 1.0x | 1.0x | 1.2x | 1.1x | no |
| box3d-t1 | 2.8x | 3.0x | 4.3x | 4.5x | no |
| box3d-t4 | 3.5x | 4.7x | 11.9x | 14.8x | no |
| box3d-native | 4.8x | 4.0x | 5.8x | 5.6x | no |
| box3d-native-t4 | 5.4x | 6.6x | 16.2x | 18.8x | no |

## Hashes (one per engine and scene means every repeat agreed)

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids |
|---|---|---|---|---|
| rapier3d | 010cbaee6b114ce2 | 1aeb0468e5ebde47 | a0a747039be2b774 | b6abf1baf384325b |
| box3d-t1 | eb45f73d0982bdb5 | 4fc21169def24da4 | 51c2af2c244f22a1 | e88943b14f084628 |
| box3d-t4 | eb45f73d0982bdb5 | 4fc21169def24da4 | 51c2af2c244f22a1 | e88943b14f084628 |
| box3d-native | eb45f73d0982bdb5 | 4fc21169def24da4 | 51c2af2c244f22a1 | e88943b14f084628 |
| box3d-native-t4 | eb45f73d0982bdb5 | 4fc21169def24da4 | 51c2af2c244f22a1 | e88943b14f084628 |
| kiln-rapier | 483937743b372302 | 02c7c01338e38bce | 914f7b73eaba9e22 | a8720e9b18924b89 |

mean y of the dynamic bodies at the end (same scene check): dummy1000: rapier3d -1.026, box3d-t1 -1.022, box3d-t4 -1.022, box3d-native undefined, box3d-native-t4 undefined, kiln-rapier undefined; dummy2000: rapier3d -1.079, box3d-t1 -1.078, box3d-t4 -1.078, box3d-native undefined, box3d-native-t4 undefined, kiln-rapier undefined; large_pyramid: rapier3d 33.181, box3d-t1 33.179, box3d-t4 33.179, box3d-native undefined, box3d-native-t4 undefined, kiln-rapier undefined; many_pyramids: rapier3d 3.497, box3d-t1 3.497, box3d-t4 3.497, box3d-native undefined, box3d-native-t4 undefined, kiln-rapier undefined

bodies: dummy1000 1009, dummy2000 2009, large_pyramid 5051, many_pyramids 10781; load1 median 1.2
