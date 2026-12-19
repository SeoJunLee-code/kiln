# 3D backend p95 step (ms), median of 5 fresh processes

machine: Intel(R) Xeon(R) Processor @ 2.10GHz x4, linux x64, node v24.22.3, commit f4651ad

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids |
|---|---:|---:|---:|---:|
| kiln-rapier | 8.90 (8.35–8.98) | 16.74 (15.95–17.36) | 59.84 (58.64–61.34) | 123.03 (114.69–136.09) |
| kiln-box3d-t1 | 3.16 (2.96–3.35) | 5.88 (5.62–6.12) | 14.97 (14.20–16.34) | 28.96 (28.20–30.58) |
| kiln-box3d-t4 | 3.29 (3.06–3.38) | 5.95 (4.69–6.36) | 6.10 (5.73–6.62) | 10.74 (10.31–12.91) |

## kiln-rapier p95 / candidate p95 (x times faster)

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids | all >= 10x |
|---|---:|---:|---:|---:|---|
| kiln-box3d-t1 | 2.8x | 2.8x | 4.0x | 4.2x | no |
| kiln-box3d-t4 | 2.7x | 2.8x | 9.8x | 11.5x | no |

## Hashes (one per engine and scene means every repeat agreed)

| engine | dummy1000 | dummy2000 | large_pyramid | many_pyramids |
|---|---|---|---|---|
| kiln-rapier | 483937743b372302 | 02c7c01338e38bce | 914f7b73eaba9e22 | a8720e9b18924b89 |
| kiln-box3d-t1 | c4a60abafc5ee04f | 1aa6954b46d277f5 | 463dd0aad62dcbd8 | 61e6f0e8b99fd367 |
| kiln-box3d-t4 | c4a60abafc5ee04f | 1aa6954b46d277f5 | 463dd0aad62dcbd8 | 61e6f0e8b99fd367 |

mean y of the dynamic bodies at the end (same scene check): dummy1000: kiln-rapier undefined, kiln-box3d-t1 undefined, kiln-box3d-t4 undefined; dummy2000: kiln-rapier undefined, kiln-box3d-t1 undefined, kiln-box3d-t4 undefined; large_pyramid: kiln-rapier undefined, kiln-box3d-t1 undefined, kiln-box3d-t4 undefined; many_pyramids: kiln-rapier undefined, kiln-box3d-t1 undefined, kiln-box3d-t4 undefined

bodies: dummy1000 undefined, dummy2000 undefined, large_pyramid undefined, many_pyramids undefined; load1 median 1.78
