# A throwaway Box2D tree: springs counted for the hold only if each turns past 1 radian a sub-step, ropes not counted. python3 variant.py TREE 3|2 (how many)
import sys
d,need=sys.argv[1],sys.argv[2]; p=d+'/src/distance_joint.c'; s=open(p).read()
a="if ( other->type == b2_distanceJoint && b2GetJointSim( world, other )->distanceJoint.enableSpring )"
assert a in s
s=s.replace(a,"if ( other->type == b2_distanceJoint && b2FastSpring( world, b2GetJointSim( world, other ), h ) )")
s=s.replace("static bool b2ManySprings( b2World* world, const b2JointSim* base )","""static bool b2FastSpring( b2World* world, const b2JointSim* other, float h )
{
	const b2DistanceJoint* d = &other->distanceJoint;
	if ( d->enableSpring == false || d->hertz <= 0.0f ) return false;
	const b2Body* a = b2Array_Get( world->bodies, other->bodyIdA );
	const b2Body* b = b2Array_Get( world->bodies, other->bodyIdB );
	float m = ( a->type == b2_dynamicBody && a->mass > 0.0f ? 1.0f / a->mass : 0.0f ) + ( b->type == b2_dynamicBody && b->mass > 0.0f ? 1.0f / b->mass : 0.0f );
	return h * 2.0f * B2_PI * sqrtf( m ) * d->hertz > 1.0f;
}

static bool b2ManySprings( b2World* world, const b2JointSim* base, float h )""")
s=s.replace("b2ManySprings( context->world, base )","b2ManySprings( context->world, base, context->h )")
if need=='2': s=s.replace("springs < 3;","springs < 2;").replace("springs >= 3 )","springs >= 2 )").replace("body->jointCount < 3","body->jointCount < 2")
open(p,'w').write(s)
