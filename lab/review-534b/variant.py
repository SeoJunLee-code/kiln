# A throwaway Box2D tree of #534: a taut link gets more inertia only where the pull is too fast for its inertia about the joint (its own and m r^2). python3 variant.py TREE COEFFICIENT
import sys
p=sys.argv[1]+'/src/joint.c'; c=sys.argv[2]; s=open(p).read()
i=s.index("	float over = h * impulse"); j=s.index("	if ( over > 1.0f )",i)
s=s[:i]+f"""	float r = b2Length( b2Sub( anchor, sim->localCenter ) );
	float pull = {c}f * h * impulse * r;
	bool fast = sim->invInertia > 0.0f && pull > 1.0f / sim->invInertia + r * r * body->mass;
	float over = fast ? pull * sim->invInertia : 0.0f;
"""+s[j:]
open(p,'w').write(s)
