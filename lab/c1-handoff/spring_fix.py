# the spring joint's force by its stiffness, whatever hangs on it. args: TREE(box3d or box2d source) 3|2 INDEXTS
import sys
tree,d,idx=sys.argv[1:4]
p=f'{tree}/src/distance_joint.c';t=open(p).read()
a=f"	joint->distanceSoftness = b{d}MakeSoft( joint->hertz, joint->dampingRatio, context->h );\n"
assert t.count(a)==1
t=t.replace(a,f"""	// Kiln (box{d}d.patch): the frequency and the damping ratio are those of a mass of 1; what the spring moves is lighter or heavier by k, the
	// turning of both bodies counted. So a spring pulls with its stiffness times its stretch, whatever hangs on it.
	float rootK = sqrtf( k );
	joint->distanceSoftness = b{d}MakeSoft( rootK * joint->hertz, rootK * joint->dampingRatio, context->h );
""")
open(p,'w').write(t)
t=open(idx).read();import re
v='s' if d=='3' else 'h'
i=t.index("// Kiln's stiffness and damping (per unit of length and of speed) as Box"); print(t[i-60:i+520])
