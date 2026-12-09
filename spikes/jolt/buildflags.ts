// Is the npm jolt-physics build compiled with JPH_CROSS_PLATFORM_DETERMINISTIC?
//   node buildflags.ts
//
// A behavioural probe. With the define, Jolt writes negation as `0.0f - x` (which gives +0 for x = +0);
// without it, as `-x` (which gives -0). Vec3::GetNormalizedPerpendicular uses it on the scalar path
// (Jolt/Math/Vec3.inl, 5.7.0): for v = (0, 0, 1) it returns (0, 1, -y) / 1, so its z is
//   -0  when the define is OFF,   +0  when it is ON.
// The multithread builds are compiled with -msimd128, which turns on Jolt's SSE path; that path
// always uses `0 - v` (_mm_sub_ps), so the probe cannot tell the two apart there: "inconclusive".
const BUILDS = ['wasm', 'wasm-compat', 'asm', 'wasm-multithread', 'wasm-compat-multithread'];
for (const build of BUILDS) {
  const Jolt = await (await import('jolt-physics/' + build)).default();
  const v = new Jolt.Vec3(0, 0, 1);
  const z = v.GetNormalizedPerpendicular().GetZ();
  const simd = build.includes('multithread');
  const verdict = simd ? 'inconclusive (SIMD path)' : Object.is(z, -0) ? 'OFF' : 'ON';
  console.log(`${build}: perpendicular(0,0,1).z = ${Object.is(z, -0) ? '-0' : String(z)} -> JPH_CROSS_PLATFORM_DETERMINISTIC ${verdict}`);
}
process.exit(0);
