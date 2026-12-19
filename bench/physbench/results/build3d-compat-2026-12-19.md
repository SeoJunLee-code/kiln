# 3D backend p95 step (ms), median of 5 fresh processes

machine: Intel(R) Xeon(R) Processor @ 2.10GHz x4, linux x64, node v24.22.3, commit afed26c

| engine | large_pyramid | many_pyramids |
|---|---:|---:|
| kiln-rapier | 65.79 (61.60–87.18) | 126.44 (123.88–138.75) |
| kiln-box3d-t4 | 6.43 (5.80–7.72) | 11.70 (9.13–13.32) |
| kiln-box3d-compat | 15.07 (14.38–16.11) | 28.77 (23.84–35.04) |

## kiln-rapier p95 / candidate p95 (x times faster)

| engine | large_pyramid | many_pyramids | all >= 10x |
|---|---:|---:|---|
| kiln-box3d-t4 | 10.2x | 10.8x | yes |
| kiln-box3d-compat | 4.4x | 4.4x | no |

## Hashes (one per engine and scene means every repeat agreed)

| engine | large_pyramid | many_pyramids |
|---|---|---|
| kiln-rapier | 914f7b73eaba9e22 | a8720e9b18924b89 |
| kiln-box3d-t4 | 463dd0aad62dcbd8 | 61e6f0e8b99fd367 |
| kiln-box3d-compat | 463dd0aad62dcbd8 | 61e6f0e8b99fd367 |

mean y of the dynamic bodies at the end (same scene check): large_pyramid: —; many_pyramids: —

bodies: large_pyramid 5051, many_pyramids 10781; load1 median 1.06
