# glTF files other tools wrote

Eighteen models from Khronos's [glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets)
(`Models/NAME/`, the `main` branch, fetched 2026-11-30). Each one's `metadata.json` gives
**CC0-1.0** as its only licence; models that also carry CC-BY or a trademark notice were left
out. The files are byte for byte as published. `tests/gltfsamples.test.ts` reads them.

| File | Variant | Bytes | What it tries |
|---|---|---|---|
| `Triangle.gltf` | glTF-Embedded | 1,122 | one triangle, buffer as a data URI |
| `TriangleWithoutIndices.gltf` | glTF-Embedded | 804 | the same with no index list |
| `SimpleMeshes.gltf` | glTF-Embedded | 1,489 | one mesh used by two nodes |
| `SimpleMaterial.gltf` | glTF-Embedded | 1,333 | metallic-roughness factors |
| `SimpleTexture.gltf` | glTF-Embedded | 6,044 | an inline PNG, mirrored wrapping |
| `SimpleSkin.gltf` | glTF-Embedded | 3,566 | a skin and its animation |
| `SimpleMorph.gltf` | glTF-Embedded | 3,000 | morph targets and their animation |
| `AnimatedTriangle.gltf` | glTF-Embedded | 2,182 | a turning node |
| `MultipleScenes.gltf` | glTF-Embedded | 2,075 | two scenes; `scene` names the second |
| `Cameras.gltf` | glTF-Embedded | 1,691 | cameras in the file (Kiln's `eye` decides the view) |
| `MeshPrimitiveModes.gltf` | glTF-Embedded | 4,374 | points, lines, strips, fans (points and lines drawn as small solids) |
| `BoxVertexColors.glb` | glTF-Binary | 1,924 | vertex colours |
| `InterpolationTest.glb` | glTF-Binary | 7,952 | step, linear and cubic keys |
| `TextureCoordinateTest.glb` | glTF-Binary | 14,232 | which way texture coordinates run |
| `TextureEncodingTest.glb` | glTF-Binary | 21,612 | eight textures, two wrap modes |
| `TextureLinearInterpolationTest.glb` | glTF-Binary | 13,468 | emissive textures, a masked material |
| `AnimatedMorphCube.glb` | glTF-Binary | 6,752 | morph animation |
| `Unicode❤♻Test.glb` | glTF-Binary | 5,488 | a file name that is not ASCII |

## Reference pictures (2026-12-16)

`scripts/images.ts` draws each model alone (`look MODEL`, WebGPU; tick 15, a quarter second in, if
it has an animation, else tick 0; lit all around by a light room, `examples/viewer.env.png`, which
is not drawn behind it: `sky backdrop=0`) and on the reference environment (Linux CI) fails when a picture
drifts from its reference in `tests/images/gltf/` (more than 0.2% of pixels off by more than 8 of
255). `tests/gltfsamples.test.ts` holds one reference to each model.

A reference only says the picture has not changed. Whether it is *right* was judged once, by an
agent that had not written the code, against Khronos's own screenshot of each model
(`Models/NAME/screenshot/`, first frame for animated ones). Camera, background and light differ
by design; geometry, colours, texture orientation and material were judged.

| Model | Against Khronos's picture |
|---|---|
| SimpleMaterial | match (2026-12-16, with the light room): a polished pale gold that reflects the room and a card; paler than Khronos's orange gold (mean sRGB 199,180,132 against 167,130,58). Before, with only the sun, it read as dull khaki (127,116,80) |
| the other 17 | match: shape, colours, which corner and label is where, text not mirrored. SimpleMorph and AnimatedMorphCube were judged while their morph targets were still dropped (their first frames have the targets at weight 0); the targets now move the vertices, and the new pictures (a quarter second in) were judged again on 2026-12-16 by an agent that had not written the code, against Khronos's screenshots and the file's weights (SimpleMorph's corner measured at about (0.73, 0.75) where (0.75, 0.75) is due; the cube about 6% flatter) (`tests/gltfsamples.test.ts` checks SimpleMorph's moving corner at 0, ½, 1 and 2 s) |

So all 18 are right within tolerance of a reference. BoxVertexColors and MeshPrimitiveModes were redrawn on
2026-12-16 when vertex colours, points and lines came in, and judged by an agent that had not written the code
against Khronos's screenshots: each corner's colour is its position (an RGB cube, the black corner hidden), and
the 7 points, the 6 lines, the closed loop and the open strip are all there and in place. Points and
lines are small solids (an octahedron, a three-sided tube) 1/150 of the model across, not one pixel wide as Godot
draws them.
