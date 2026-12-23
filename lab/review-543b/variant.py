# A throwaway Box2D tree (patched as at 8a3906ad): a spring with real damping is not counted among those that shake a body. python3 variant.py TREE [0.05]
# Then: CLANG=clang-18 WASMLD=wasm-ld-18 KB_SRC=TREE KB_OUT=DIR bash backends/box2d/kb/build.sh, and DIR/*.wasm over backends/box2d/ of a throwaway checkout.
import sys
p = sys.argv[1] + '/src/distance_joint.c'; s = open(p).read(); z = sys.argv[2] if len(sys.argv) > 2 else '0.05'
a = "	return h * 2.0f * B2_PI * sqrtf( k ) * sim->distanceJoint.hertz > 1.5f;"
assert a in s
open(p, 'w').write(s.replace(a, f"	if ( sqrtf( k ) * sim->distanceJoint.dampingRatio > {z}f ) return false;\n" + a.replace('1.5f', '1.0f')))
