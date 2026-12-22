# turns the per-joint inertia into one per body and tick; run in a tree with the per-joint version. argv: 2 or 3
import sys,re
d=sys.argv[1]; P='b2' if d=='2' else 'b3'; U=P.upper(); k='kb/box2d.patch' if d=='2' else 'k3/box3d.patch'
def sub(p,*rs):
    t=open(p).read()
    for a,b in rs:
        assert t.count(a)==1,(p,t.count(a),a); t=t.replace(a,b)
    open(p,'w').write(t)
p='src/joint.c'; t=open(p).read()
i=t.index(f"// Kiln ({k}): a link of a taut chain"); j=t.index(f"void {P}PrepareJoint( {P}JointSim* joint",i)
head=f"""// Kiln ({k}): a link of a taut chain, pulled at `r` from its centre by `impulse` a sub-step at either end, swings across the pull at
// a rate of w^2 = 2 pull |r| / inertia. Past what a sub-step of `h` follows (w h = 2) it gains energy until the chain flies apart, however
// well the joints are solved: short light links, strong gravity, a heavy end. Such a link, and only such, is taken for this step to have
// as much inertia as keeps (w h)^2 at a half (geometric stiffness, Andrews et al. 2017), by its joints and by what it touches alike: by
// its joints alone, a hand caught between a doll's legs whirled it round.
"""
if d=='2':
    body="""static void b2SteadyLink( b2World* world, b2SolverSet* awakeSet, int bodyId, b2Vec2 anchor, float impulse, float h )
{
	b2Body* body = b2Array_Get( world->bodies, bodyId );
	if ( body->setIndex != b2_awakeSet )
	{
		return;
	}

	b2BodySim* sim = b2Array_Get( awakeSet->bodySims, body->localIndex );
	float over = 4.0f * h * impulse * b2Length( b2Sub( anchor, sim->localCenter ) ) * sim->invInertia;
	if ( over > 1.0f )
	{
		// b2FinalizeBodiesTask gives it its own back.
		sim->invInertia /= over;
		sim->flags |= b2_steadied;
	}
}
"""
else:
    body="""static void b3SteadyLink( b3World* world, b3SolverSet* awakeSet, int bodyId, b3Vec3 anchor, float impulse, float h )
{
	b3Body* body = b3Array_Get( world->bodies, bodyId );
	if ( body->setIndex != b3_awakeSet )
	{
		return;
	}

	b3BodySim* sim = b3Array_Get( awakeSet->bodySims, body->localIndex );
	b3Vec3 r = b3Sub( anchor, sim->localCenter );
	float length = b3Length( r );
	float pull = 4.0f * h * impulse * length;
	b3Matrix3 m = sim->invInertiaWorld;
	if ( length < B3_LINEAR_SLOP || pull * ( m.cx.x + m.cy.y + m.cz.z ) <= 1.0f )
	{
		return;
	}

	b3Vec3 a = b3MulSV( 1.0f / length, b3RotateVector( sim->transform.q, r ) );
	b3Vec3 u = b3Perp( a );
	b3Vec3 v = b3Cross( a, u );
	float over = pull * b3MaxFloat( b3Dot( u, b3MulMV( m, u ) ), b3Dot( v, b3MulMV( m, v ) ) );
	if ( over <= 1.0f )
	{
		return;
	}

	// S I^-1 S, with S = c + (1 - c) a a^T: less by c^2 across a, the same about it. b3FinalizeBodiesTask makes the matrix anew.
	float c = 1.0f / sqrtf( over );
	m.cx = b3MulAdd( b3MulSV( c, m.cx ), ( 1.0f - c ) * b3Dot( a, m.cx ), a );
	m.cy = b3MulAdd( b3MulSV( c, m.cy ), ( 1.0f - c ) * b3Dot( a, m.cy ), a );
	m.cz = b3MulAdd( b3MulSV( c, m.cz ), ( 1.0f - c ) * b3Dot( a, m.cz ), a );
	b3Vec3 ma = b3MulMV( m, a );
	sim->invInertiaWorld.cx = b3MulAdd( b3MulSV( c, m.cx ), ( 1.0f - c ) * a.x, ma );
	sim->invInertiaWorld.cy = b3MulAdd( b3MulSV( c, m.cy ), ( 1.0f - c ) * a.y, ma );
	sim->invInertiaWorld.cz = b3MulAdd( b3MulSV( c, m.cz ), ( 1.0f - c ) * a.z, ma );
}
"""
types="joint->type == b2_revoluteJoint" if d=='2' else None
if d=='2':
    pick="""			if ( joint->type != b2_revoluteJoint )
			{
				continue;
			}

			float impulse = b2Length( joint->revoluteJoint.linearImpulse );
"""
else:
    pick="""			if ( joint->type != b3_sphericalJoint && joint->type != b3_revoluteJoint )
			{
				continue;
			}

			float impulse =
				b3Length( joint->type == b3_sphericalJoint ? joint->sphericalJoint.linearImpulse : joint->revoluteJoint.linearImpulse );
"""
loop=f"""
void {P}SteadyLinks( {P}World* world, float h )
{{
	{P}SolverSet* awakeSet = {P}Array_Get( world->solverSets, {P}_awakeSet );
	for ( int colorIndex = 0; colorIndex < {U}_GRAPH_COLOR_COUNT; ++colorIndex )
	{{
		{P}JointSim* joints = world->constraintGraph.colors[colorIndex].jointSims.data;
		int jointCount = world->constraintGraph.colors[colorIndex].jointSims.count;
		for ( int i = 0; i < jointCount; ++i )
		{{
			{P}JointSim* joint = joints + i;
{pick}			{P}SteadyLink( world, awakeSet, joint->bodyIdA, joint->localFrameA.p, impulse, h );
			{P}SteadyLink( world, awakeSet, joint->bodyIdB, joint->localFrameB.p, impulse, h );
		}}
	}}
}}

"""
t=t[:i]+head+body+loop+t[j:]
open(p,'w').write(t)
t=open('src/joint.h').read()
t=re.sub(r"void b[23]SteadyJoint\([^;]*;\n",f"void {P}SteadyLinks( {P}World* world, float h );\n",t); t=t.replace("the inertia a joint sees of a body that swings too fast for a sub-step","links that swing too fast for a sub-step get more inertia for this step"); open('src/joint.h','w').write(t)
if d=='2':
    sub('src/revolute_joint.c',("""	b2SteadyJoint( base, joint->frameA.p, joint->frameB.p, joint->linearImpulse, context->h );
	float k = base->invIA + base->invIB;
""","""	float k = iA + iB;
"""))
    sub('src/body.h',("""	b2_bodyEnableContactRecycling = 0x00001000,
""","""	b2_bodyEnableContactRecycling = 0x00001000,

	// Kiln (kb/box2d.patch): this link has more inertia than its own in this step (joint.c b2SteadyLinks). Only on b2BodySim.
	b2_steadied = 0x00002000,
"""))
    sub('src/solver.c',("""		body->bodyMoveIndex = simIndex;
""","""		body->bodyMoveIndex = simIndex;
		if ( sim->flags & b2_steadied )
		{
			sim->invInertia = 1.0f / body->inertia;
			sim->flags &= ~b2_steadied;
		}
"""))
else:
    for f in ('spherical','revolute'):
        q=f'src/{f}_joint.c'; t=open(q).read(); t,n=re.subn(r"	b3SteadyJoint\([^;]*;\n","",t); assert n==1; open(q,'w').write(t)
t=open('src/physics_world.c').read(); a=f"				{P}BeginCollide( context );\n"; assert t.count(a)==1
t=t.replace(a,f"""				if ( context->h > 0.0f )
				{{
					{P}SteadyLinks( world, context->h );
				}}
"""+a)
open('src/physics_world.c','w').write(t)
