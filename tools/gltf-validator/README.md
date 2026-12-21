# glTF-Validator (optional)

`kiln check part.glb` checks a 3D part two ways. Its shape (holes K371, edges of three or more
faces K372, faces with no area K373, a face turned against its neighbours K374, separate pieces
K375, inside out K376, and a `mesh` line of sizes) needs nothing installed. The file against the
glTF spec (errors K377, warnings K378) is the Khronos glTF-Validator, which this folder pins:

    npm ci --prefix tools/gltf-validator

It installs exactly one package, [`gltf-validator`](https://github.com/KhronosGroup/glTF-Validator)
2.0.0-dev.3.10 (Apache-2.0), pinned by the lockfile: 0.4 MB unpacked, no dependencies of its own
(JavaScript compiled from Dart, no native code). Without it, `check` says so once (K379) and still
checks the shape. Kiln's core stays without dependencies; like `backends/rapier`, this is the one
optional package for one job.
