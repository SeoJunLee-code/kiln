// Kiln's C interface to Box2D v3 for WebAssembly (no Emscripten): flat functions of numbers only, so the
// JavaScript side (backends/box2d/index.ts) calls them directly from the module's exports.
//
// Ids: a body, shape or joint id is (index1, world0 | generation << 16), two int32 arguments. Functions that
// return an id or more than one number write them into the float64 scratch block (kb_scratch).
// Bodies, shapes and joints are made exactly as the box2d3-wasm embind glue made them (same defaults, the
// same float32 conversions of the JavaScript numbers), so a scene steps to the same bits.
#include "box2d/box2d.h"
#include "box2d/collision.h"
#include "box2d/math_functions.h"
#include "physics_world.h"

#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define KB_EXPORT( name ) __attribute__( ( export_name( #name ) ) )

void* kbEnqueue( b2TaskCallbackFcn* fcn, void* ctx, void* user );
void kbFinish( void* handle, void* user );

static double g_scratch[512] __attribute__( ( aligned( 16 ) ) );

KB_EXPORT( kb_scratch ) double* kb_scratch( void )
{
	return g_scratch;
}

KB_EXPORT( kb_alloc ) void* kb_alloc( int bytes )
{
	return malloc( (size_t)bytes );
}

KB_EXPORT( kb_free ) void kb_free( void* p )
{
	free( p );
}

static inline b2BodyId kbBody( int index1, int wg )
{
	return ( b2BodyId ){ index1, (uint16_t)( wg & 0xFFFF ), (uint16_t)( (uint32_t)wg >> 16 ) };
}

static inline b2JointId kbJoint( int index1, int wg )
{
	return ( b2JointId ){ index1, (uint16_t)( wg & 0xFFFF ), (uint16_t)( (uint32_t)wg >> 16 ) };
}

static inline b2WorldId kbWorld( int w )
{
	return ( b2WorldId ){ (uint16_t)( w & 0xFFFF ), (uint16_t)( (uint32_t)w >> 16 ) };
}

static inline void kbPutId( int index1, uint16_t world0, uint16_t generation )
{
	g_scratch[0] = index1;
	g_scratch[1] = world0;
	g_scratch[2] = generation;
}

// ---------------------------------------------------------------------------------------------------------
// World

/// Threads given to a world that asks for them (kb_world_threads); the host starts that many - 1 workers.
static int g_threads = 1;

KB_EXPORT( kb_set_threads ) void kb_set_threads( int n )
{
	g_threads = n < 1 ? 1 : ( n > B2_MAX_WORKERS ? B2_MAX_WORKERS : n );
}

/// Box2D times every stage of a step unless told not to: each reading is a call out to the host's clock.
static int g_profile = 0;

KB_EXPORT( kb_set_profile ) void kb_set_profile( int on )
{
	g_profile = on;
}

KB_EXPORT( kb_world_create ) int kb_world_create( float gx, float gy, int threaded )
{
	b2WorldDef def = b2DefaultWorldDef();
	def.gravity = ( b2Vec2 ){ gx, gy };
	// A contact is a spring: a body under a load sinks in by the load over mass times (2 pi hertz)^2, so a tower of ten crates stood 31 mm
	// low at Box2D's 30 Hz. 60 needs the contacts pushed three times a sub-step (box2d.patch, solver.c ITERATIONS).
	def.contactHertz = 60.0f;
	if ( threaded && g_threads > 1 )
	{
		def.workerCount = g_threads;
		def.enqueueTask = kbEnqueue;
		def.finishTask = kbFinish;
	}
	else
	{
		def.workerCount = 1;
	}
	b2WorldId id = b2CreateWorld( &def );
	b2World_EnableProfiling( id, g_profile != 0 );
	return id.index1 | ( id.generation << 16 );
}

/// Solve this world's steps on the threads from now on (the same results: Box2D's are the same for any count).
KB_EXPORT( kb_world_threads ) void kb_world_threads( int w )
{
	if ( g_threads < 2 )
	{
		return;
	}
	b2World* world = b2GetWorldFromId( kbWorld( w ) );
	world->enqueueTaskFcn = kbEnqueue;
	world->finishTaskFcn = kbFinish;
	world->userTaskContext = NULL;
	world->useScheduler = false;
	b2World_SetWorkerCount( kbWorld( w ), g_threads );
}

KB_EXPORT( kb_world_destroy ) void kb_world_destroy( int w )
{
	b2DestroyWorld( kbWorld( w ) );
}

KB_EXPORT( kb_world_step ) void kb_world_step( int w, float dt, int substeps )
{
	// More sub-steps hold a stiffer contact, and it is the stiffness a stack stands by, not the count (kb_world_create: 60 Hz at 4).
	if ( substeps != 4 )
		b2World_SetContactTuning( kbWorld( w ), 15.0f * substeps, 10.0f, 3.0f );
	b2World_Step( kbWorld( w ), dt, substeps );
}

/// Bytes of the world's snapshot; with a buffer (ptr, capacity), writes it.
KB_EXPORT( kb_world_snapshot ) int kb_world_snapshot( int w, uint8_t* image, int capacity )
{
	return b2World_GetSnapshot( kbWorld( w ), image, capacity );
}

KB_EXPORT( kb_world_restore ) int kb_world_restore( int w, const uint8_t* image, int size )
{
	return b2World_RestoreFromSnapshot( kbWorld( w ), image, size ) ? 1 : 0;
}

/// What the next kb_body_filter gives a body, and what a cast is made as: Box2D's category (one bit: the group it is in)
/// and mask (the groups it meets). The host puts Box2D's defaults back after each use.
static uint64_t g_category = B2_DEFAULT_CATEGORY_BITS, g_mask = B2_DEFAULT_MASK_BITS;

KB_EXPORT( kb_filter ) void kb_filter( int categoryLow, int categoryHigh, int maskLow, int maskHigh )
{
	g_category = (uint64_t)(uint32_t)categoryLow | (uint64_t)(uint32_t)categoryHigh << 32;
	g_mask = (uint64_t)(uint32_t)maskLow | (uint64_t)(uint32_t)maskHigh << 32;
}

typedef struct KbCast
{
	double* out;
	int count, capacity;
	double dx, dy, ox, oy, hx, hy;
	// Twice Box2D's linear slop, as a part of the way: 0 for a mover without `body`, which is told what it always was (src/physics.ts `cast`).
	double twice;
	int walker;
} KbCast;

/// The bounds of a dynamic body's shape (a polygon, circle or capsule) as it stands, seen from `at`.
static b2AABB kbShapeBounds( b2ShapeId shapeId, b2BodyId body, b2Pos at )
{
	b2Transform t = b2ToRelativeTransform( b2Body_GetTransform( body ), at );
	b2Polygon p = { 0 };
	b2ShapeType type = b2Shape_GetType( shapeId );
	if ( type == b2_polygonShape )
	{
		p = b2Shape_GetPolygon( shapeId );
	}
	else if ( type == b2_circleShape )
	{
		b2Circle circle = b2Shape_GetCircle( shapeId );
		p.vertices[0] = circle.center;
		p.radius = circle.radius;
		p.count = 1;
	}
	else
	{
		b2Capsule capsule = b2Shape_GetCapsule( shapeId );
		p.vertices[0] = capsule.center1;
		p.vertices[1] = capsule.center2;
		p.radius = capsule.radius;
		p.count = 2;
	}
	b2AABB b = { b2TransformPoint( t, p.vertices[0] ), b2TransformPoint( t, p.vertices[0] ) };
	for ( int i = 1; i < p.count; ++i )
	{
		b2Vec2 v = b2TransformPoint( t, p.vertices[i] );
		b.lowerBound = b2Min( b.lowerBound, v );
		b.upperBound = b2Max( b.upperBound, v );
	}
	b2Vec2 r = { p.radius, p.radius };
	b.lowerBound = b2Sub( b.lowerBound, r );
	b.upperBound = b2Add( b.upperBound, r );
	return b;
}

static float kbCastHit( b2ShapeId shapeId, b2Pos point, b2Vec2 normal, float fraction, void* context )
{
	(void)point;
	KbCast* c = context;
	b2BodyId body = b2Shape_GetBody( shapeId );
	// Only dynamic bodies stop the box; one it already overlaps only if it moves further in. Both are
	// skipped (-1: go on, the sweep not shortened), as backends/box2d/index.ts did before the glue.
	if ( b2Body_GetType( body ) != b2_dynamicBody )
	{
		return -1.0f;
	}
	if ( fraction == 0.0f )
	{
		double into = -( (double)normal.x * c->dx + (double)normal.y * c->dy );
		if ( c->walker && normal.x == 0.0f && normal.y == 0.0f )
		{
			// Box2D gives an overlap at the start no normal. The box is unturned: the axis on which it overlaps the body's
			// bounds least is the one they meet across, and the box moves further in only if it goes along that axis
			// towards the body (as backends/box3d/k3/glue.c castHit).
			b2AABB b = kbShapeBounds( shapeId, body, ( b2Pos ){ c->ox, c->oy } );
			double lx = ( c->hx < b.upperBound.x ? c->hx : b.upperBound.x ) - ( -c->hx > b.lowerBound.x ? -c->hx : b.lowerBound.x );
			double ly = ( c->hy < b.upperBound.y ? c->hy : b.upperBound.y ) - ( -c->hy > b.lowerBound.y ? -c->hy : b.lowerBound.y );
			into = lx < ly ? ( (double)b.lowerBound.x + b.upperBound.x ) * c->dx : ( (double)b.lowerBound.y + b.upperBound.y ) * c->dy;
		}
		if ( into <= 0.0 )
		{
			return -1.0f;
		}
	}
	// Box2D stops a cast its linear slop short of a polygon, but that far inside anything round (b2ShapeCast's target): there it is given
	// back twice, along the way, and the row says for every shape how far the box is from touching less one slop.
	b2ShapeType type = b2Shape_GetType( shapeId );
	double at = fraction;
	if ( fraction > 0.0f && ( type == b2_circleShape || type == b2_capsuleShape ) )
	{
		double head = -( (double)normal.x * c->dx + (double)normal.y * c->dy );
		at -= c->twice / ( head > 0.1 ? head : 0.1 );
		if ( at < 0.0 )
		{
			at = 0.0;
		}
	}
	if ( c->count < c->capacity )
	{
		double* row = c->out + 6 * c->count;
		row[0] = body.index1;
		row[1] = body.generation;
		row[2] = (double)b2Body_GetType( body );
		row[3] = at;
		row[4] = normal.x;
		row[5] = normal.y;
		c->count += 1;
	}
	// The sweep goes on only a little past this hit: nearer ones may still come, and a round one is found later than it is met.
	double on = at + 2.0 * c->twice;
	return on < 1.0 ? (float)on : 1.0f;
}

/// A box (half extents hx, hy, no turn) swept from (ox, oy) by (tx, ty): the dynamic bodies' shapes it hits
/// (each hit shortens the sweep to it), as rows of (body index1, generation, body type, fraction, normal x,
/// normal y) in the scratch block. (dx, dy): the unit direction of the sweep. `walker`: a
/// mover with `body` asks (see kbCastHit). Returns the count; the caller takes the nearest.
KB_EXPORT( kb_world_cast_box )
int kb_world_cast_box( int w, float hx, float hy, float ox, float oy, float tx, float ty, double dx, double dy, int walker )
{
	b2ShapeProxy proxy = { 0 };
	proxy.points[0] = ( b2Vec2 ){ -hx, -hy };
	proxy.points[1] = ( b2Vec2 ){ hx, -hy };
	proxy.points[2] = ( b2Vec2 ){ hx, hy };
	proxy.points[3] = ( b2Vec2 ){ -hx, hy };
	proxy.count = 4;
	proxy.radius = 0.0f;
	KbCast c = { g_scratch, 0, (int)( sizeof( g_scratch ) / sizeof( double ) / 6 ), dx, dy, ox, oy, hx, hy, 0.0, walker };
	double way = b2Length( ( b2Vec2 ){ tx, ty } );
	if ( walker && way > 0.0 )
	{
		c.twice = 2.0 * B2_LINEAR_SLOP / way;
	}
	b2QueryFilter filter = { g_category, g_mask };
	b2World_CastShape( kbWorld( w ), ( b2Pos ){ ox, oy }, &proxy, ( b2Vec2 ){ tx, ty }, filter, kbCastHit, &c );
	return c.count;
}

// ---------------------------------------------------------------------------------------------------------
// Bodies and shapes

/// type: 0 static, 1 kinematic, 2 dynamic (b2BodyType). Writes the id (index1, world0, generation) to scratch.
KB_EXPORT( kb_body_create )
void kb_body_create( int w, int type, float x, float y, float c, float s, float vx, float vy, float spin, float damp,
					 float spinDamp, int bullet, int walker, double userData )
{
	b2BodyDef bd = b2DefaultBodyDef();
	bd.type = (b2BodyType)type;
	bd.position = ( b2Pos ){ x, y };
	bd.rotation = ( b2Rot ){ c, s };
	if ( type == b2_dynamicBody )
	{
		bd.linearVelocity = ( b2Vec2 ){ vx, vy };
		bd.angularVelocity = spin;
		if ( damp != 0.0f )
		{
			bd.linearDamping = damp;
		}
		if ( spinDamp != 0.0f )
		{
			bd.angularDamping = spinDamp;
		}
		if ( bullet )
		{
			bd.isBullet = true;
		}
	}
	// A walker's contacts are found afresh every step: Box2D keeps the contact of two bodies that hardly moved, and a hero that comes over the
	// edge of a crate a few millimetres a tick went on being pushed off it sideways.
	bd.enableContactRecycling = walker == 0;
	bd.userData = (void*)(uintptr_t)userData;
	b2BodyId id = b2CreateBody( kbWorld( w ), &bd );
	kbPutId( id.index1, id.world0, id.generation );
}

KB_EXPORT( kb_body_destroy ) void kb_body_destroy( int i, int wg )
{
	b2DestroyBody( kbBody( i, wg ) );
}

/// Gives every shape of the body the filter of kb_filter. What touched it is woken first: a body asleep on something
/// that no longer holds it has to fall.
KB_EXPORT( kb_body_filter ) void kb_body_filter( int i, int wg )
{
	b2BodyId id = kbBody( i, wg );
	int touching = b2Body_GetContactCapacity( id ), count = b2Body_GetShapeCount( id );
	b2ContactData* data = malloc( sizeof( b2ContactData ) * (size_t)( touching + 1 ) );
	touching = b2Body_GetContactData( id, data, touching );
	for ( int k = 0; k < touching; ++k )
	{
		b2Body_SetAwake( b2Shape_GetBody( data[k].shapeIdA ), true );
		b2Body_SetAwake( b2Shape_GetBody( data[k].shapeIdB ), true );
	}
	free( data );
	b2ShapeId* shapes = malloc( sizeof( b2ShapeId ) * (size_t)( count + 1 ) );
	count = b2Body_GetShapes( id, shapes, count );
	for ( int k = 0; k < count; ++k )
	{
		b2Filter filter = b2Shape_GetFilter( shapes[k] );
		filter.categoryBits = g_category;
		filter.maskBits = g_mask;
		b2Shape_SetFilter( shapes[k], filter );
	}
	free( shapes );
}

static b2ShapeDef kbShapeDef( float density, float friction, float restitution )
{
	b2ShapeDef sd = b2DefaultShapeDef();
	sd.material.friction = friction;
	sd.material.restitution = restitution;
	sd.density = density;
	return sd;
}

KB_EXPORT( kb_shape_box ) void kb_shape_box( int i, int wg, float hx, float hy, float density, float friction, float restitution )
{
	b2ShapeDef sd = kbShapeDef( density, friction, restitution );
	b2Polygon box = b2MakeBox( hx, hy );
	b2CreatePolygonShape( kbBody( i, wg ), &sd, &box );
}

KB_EXPORT( kb_shape_circle ) void kb_shape_circle( int i, int wg, float r, float density, float friction, float restitution )
{
	b2ShapeDef sd = kbShapeDef( density, friction, restitution );
	b2Circle circle = { { 0.0f, 0.0f }, r };
	b2CreateCircleShape( kbBody( i, wg ), &sd, &circle );
}

KB_EXPORT( kb_shape_capsule )
void kb_shape_capsule( int i, int wg, float x1, float y1, float x2, float y2, float r, float density, float friction,
					   float restitution )
{
	b2ShapeDef sd = kbShapeDef( density, friction, restitution );
	b2Capsule capsule = { { x1, y1 }, { x2, y2 }, r };
	b2CreateCapsuleShape( kbBody( i, wg ), &sd, &capsule );
}

/// A convex polygon from the hull of `count` points (x, y float64 pairs in scratch). 0 when the hull is empty.
KB_EXPORT( kb_shape_hull )
int kb_shape_hull( int i, int wg, int count, float density, float friction, float restitution )
{
	b2Vec2 pts[B2_MAX_POLYGON_VERTICES];
	if ( count > B2_MAX_POLYGON_VERTICES )
	{
		count = B2_MAX_POLYGON_VERTICES;
	}
	for ( int k = 0; k < count; ++k )
	{
		pts[k] = ( b2Vec2 ){ (float)g_scratch[2 * k], (float)g_scratch[2 * k + 1] };
	}
	b2Hull hull = b2ComputeHull( pts, count );
	if ( hull.count == 0 )
	{
		return 0;
	}
	b2ShapeDef sd = kbShapeDef( density, friction, restitution );
	b2Polygon polygon = b2MakePolygon( &hull, 0.0f );
	b2CreatePolygonShape( kbBody( i, wg ), &sd, &polygon );
	return 1;
}

KB_EXPORT( kb_body_set_transform ) void kb_body_set_transform( int i, int wg, float x, float y, float c, float s )
{
	b2Body_SetTransform( kbBody( i, wg ), ( b2Pos ){ x, y }, ( b2Rot ){ c, s } );
}

KB_EXPORT( kb_body_set_target )
void kb_body_set_target( int i, int wg, float x, float y, float c, float s, float dt, int wake )
{
	b2WorldTransform target;
	target.p = ( b2Pos ){ x, y };
	target.q = ( b2Rot ){ c, s };
	b2Body_SetTargetTransform( kbBody( i, wg ), target, dt, wake != 0 );
}

KB_EXPORT( kb_body_set_velocity ) void kb_body_set_velocity( int i, int wg, float vx, float vy )
{
	b2Body_SetLinearVelocity( kbBody( i, wg ), ( b2Vec2 ){ vx, vy } );
}

KB_EXPORT( kb_body_set_spin ) void kb_body_set_spin( int i, int wg, float spin )
{
	b2Body_SetAngularVelocity( kbBody( i, wg ), spin );
}

KB_EXPORT( kb_body_set_awake ) void kb_body_set_awake( int i, int wg, int awake )
{
	b2Body_SetAwake( kbBody( i, wg ), awake != 0 );
}

KB_EXPORT( kb_body_is_awake ) int kb_body_is_awake( int i, int wg )
{
	return b2Body_IsAwake( kbBody( i, wg ) ) ? 1 : 0;
}

KB_EXPORT( kb_body_type ) int kb_body_type( int i, int wg )
{
	return (int)b2Body_GetType( kbBody( i, wg ) );
}

KB_EXPORT( kb_body_mass ) float kb_body_mass( int i, int wg )
{
	return b2Body_GetMass( kbBody( i, wg ) );
}

/// x, y, cos, sin, vx, vy, spin, awake (1, 0, or -1 for no body): the BodyStateBuffer record, as float64.
static void kbWriteState( double* out, b2BodyId id )
{
	if ( B2_IS_NULL( id ) || !b2Body_IsValid( id ) )
	{
		for ( int k = 0; k < 8; ++k )
		{
			out[k] = 0;
		}
		out[7] = -1;
		return;
	}
	b2WorldTransform xf = b2Body_GetTransform( id );
	b2Vec2 v = b2Body_GetLinearVelocity( id );
	out[0] = (double)xf.p.x;
	out[1] = (double)xf.p.y;
	out[2] = xf.q.c;
	out[3] = xf.q.s;
	out[4] = v.x;
	out[5] = v.y;
	out[6] = b2Body_GetAngularVelocity( id );
	out[7] = b2Body_IsAwake( id ) ? 1 : 0;
}

KB_EXPORT( kb_body_state ) void kb_body_state( int i, int wg )
{
	kbWriteState( g_scratch, kbBody( i, wg ) );
}

KB_EXPORT( kb_body_impulse )
void kb_body_impulse( int i, int wg, float ix, float iy, float px, float py, int wake )
{
	b2Body_ApplyLinearImpulse( kbBody( i, wg ), ( b2Vec2 ){ ix, iy }, ( b2Pos ){ px, py }, wake != 0 );
}

KB_EXPORT( kb_body_impulse_center ) void kb_body_impulse_center( int i, int wg, float ix, float iy, int wake )
{
	b2Body_ApplyLinearImpulseToCenter( kbBody( i, wg ), ( b2Vec2 ){ ix, iy }, wake != 0 );
}

/// The body's contacts (at most 63) as rows of (body A index1, body B index1, type A, type B, normal x, normal y,
/// sum of the normal impulses in the last sub-step, the same over the whole step) in scratch, and after the last of them how far the deepest
/// point of any is in (0 or more). Returns the count.
KB_EXPORT( kb_body_contacts ) int kb_body_contacts( int i, int wg )
{
	b2ContactData data[63];
	int n = b2Body_GetContactData( kbBody( i, wg ), data, 63 );
	float deep = 0.0f;
	for ( int k = 0; k < n; ++k )
	{
		b2BodyId a = b2Shape_GetBody( data[k].shapeIdA ), b = b2Shape_GetBody( data[k].shapeIdB );
		const b2Manifold* m = &data[k].manifold;
		double* row = g_scratch + 8 * k;
		row[0] = a.index1;
		row[1] = b.index1;
		row[2] = (double)b2Body_GetType( a );
		row[3] = (double)b2Body_GetType( b );
		row[4] = m->normal.x;
		row[5] = m->normal.y;
		double last = 0, total = 0;
		for ( int p = 0; p < m->pointCount; ++p )
		{
			last += m->points[p].normalImpulse;
			total += m->points[p].totalNormalImpulse;
			deep = -m->points[p].separation > deep ? -m->points[p].separation : deep;
		}
		row[6] = last;
		row[7] = total;
	}
	g_scratch[8 * n] = deep;
	return n;
}

// ---------------------------------------------------------------------------------------------------------
// Joints: body A is (ai, awg), body B (bi, bwg); frames are (x, y, cos, sin) in each body.

static void kbFrame( b2JointDef* base, int ai, int awg, int bi, int bwg, const double* f )
{
	base->bodyIdA = kbBody( ai, awg );
	base->bodyIdB = kbBody( bi, bwg );
	base->localFrameA.p = ( b2Vec2 ){ (float)f[0], (float)f[1] };
	base->localFrameA.q = ( b2Rot ){ (float)f[2], (float)f[3] };
	base->localFrameB.p = ( b2Vec2 ){ (float)f[4], (float)f[5] };
	base->localFrameB.q = ( b2Rot ){ (float)f[6], (float)f[7] };
	base->collideConnected = false;
	// As stiff as a step carries, which box2d.patch says (joint.c b2PrepareJoint: 120 Hz at 60 ticks a second),
	// at half Box2D's damping ratio of 2.
	base->constraintHertz = 240.0f;
	base->constraintDampingRatio = 1.0f;
}

/// kind: 0 weld, 1 prismatic, 2 revolute, 3 distance. The frames are scratch[0..7]; a distance joint reads
/// scratch[8..11]: length, then 1 for a rope (a spring of 0 Hz with the length as its upper limit) or 2 for a
/// spring of scratch[10] Hz and damping ratio scratch[11]. Every other field keeps Box2D's default.
KB_EXPORT( kb_joint_create ) void kb_joint_create( int w, int kind, int ai, int awg, int bi, int bwg )
{
	double f[12];
	memcpy( f, g_scratch, sizeof( f ) );
	b2JointId id = { 0 };
	if ( kind == 0 )
	{
		b2WeldJointDef d = b2DefaultWeldJointDef();
		kbFrame( &d.base, ai, awg, bi, bwg, f );
		id = b2CreateWeldJoint( kbWorld( w ), &d );
	}
	else if ( kind == 1 )
	{
		b2PrismaticJointDef d = b2DefaultPrismaticJointDef();
		kbFrame( &d.base, ai, awg, bi, bwg, f );
		id = b2CreatePrismaticJoint( kbWorld( w ), &d );
	}
	else if ( kind == 2 )
	{
		b2RevoluteJointDef d = b2DefaultRevoluteJointDef();
		kbFrame( &d.base, ai, awg, bi, bwg, f );
		id = b2CreateRevoluteJoint( kbWorld( w ), &d );
	}
	else
	{
		b2DistanceJointDef d = b2DefaultDistanceJointDef();
		kbFrame( &d.base, ai, awg, bi, bwg, f );
		d.length = (float)f[8];
		d.enableSpring = true;
		if ( f[9] == 1 )
		{
			d.hertz = 0.0f;
			d.enableLimit = true;
			d.minLength = 0.0f;
			d.maxLength = (float)f[8];
		}
		else
		{
			d.hertz = (float)f[10];
			d.dampingRatio = (float)f[11];
		}
		id = b2CreateDistanceJoint( kbWorld( w ), &d );
	}
	kbPutId( id.index1, id.world0, id.generation );
}

KB_EXPORT( kb_joint_destroy ) void kb_joint_destroy( int i, int wg )
{
	b2DestroyJoint( kbJoint( i, wg ) );
}

/// A hinge (revolute, slider 0) or slider (prismatic, slider 1): limits when lo < hi, a motor when power > 0.
/// Any other joint (slider 2) is only woken, with its bodies.
KB_EXPORT( kb_joint_drive ) void kb_joint_drive( int i, int wg, int slider, float lo, float hi, float speed, float power )
{
	b2JointId j = kbJoint( i, wg );
	bool limit = lo < hi;
	if ( slider == 0 )
	{
		b2RevoluteJoint_EnableLimit( j, limit );
		if ( limit )
		{
			b2RevoluteJoint_SetLimits( j, lo, hi );
		}
		b2RevoluteJoint_EnableMotor( j, power > 0 );
		b2RevoluteJoint_SetTargetMotorSpeed( j, speed );
		b2RevoluteJoint_SetMaxMotorTorque( j, power > 0 ? power : 0 );
	}
	else if ( slider == 1 )
	{
		b2PrismaticJoint_EnableLimit( j, limit );
		if ( limit )
		{
			b2PrismaticJoint_SetLimits( j, lo, hi );
		}
		b2PrismaticJoint_EnableMotor( j, power > 0 );
		b2PrismaticJoint_SetTargetMotorSpeed( j, speed );
		b2PrismaticJoint_SetMaxMotorForce( j, power > 0 ? power : 0 );
	}
	b2Joint_WakeBodies( j );
}

// ---------------------------------------------------------------------------------------------------------
// State block: the bodies of a world in slots, each slot 8 float32 (the record of kbWriteState), updated after
// a step from the step's move events in one call.

typedef struct KbBlock
{
	b2BodyId* ids;
	float* data;
	int* slotByIndex;
	int count, capacity, indexCapacity;
} KbBlock;

KB_EXPORT( kb_block_create ) KbBlock* kb_block_create( int capacity )
{
	KbBlock* b = calloc( 1, sizeof( KbBlock ) );
	b->capacity = capacity < 16 ? 16 : capacity;
	b->ids = malloc( sizeof( b2BodyId ) * (size_t)b->capacity );
	b->data = calloc( (size_t)b->capacity * 8, sizeof( float ) );
	return b;
}

KB_EXPORT( kb_block_destroy ) void kb_block_destroy( KbBlock* b )
{
	free( b->ids );
	free( b->data );
	free( b->slotByIndex );
	free( b );
}

KB_EXPORT( kb_block_data ) float* kb_block_data( KbBlock* b )
{
	return b->data;
}

KB_EXPORT( kb_block_count ) int kb_block_count( KbBlock* b )
{
	return b->count;
}

static void kbBlockWrite( KbBlock* b, int slot )
{
	double s[8];
	kbWriteState( s, b->ids[slot] );
	float* out = b->data + 8 * slot;
	for ( int k = 0; k < 8; ++k )
	{
		out[k] = (float)s[k];
	}
}

static void kbBlockMap( KbBlock* b, b2BodyId id, int slot )
{
	if ( B2_IS_NULL( id ) )
	{
		return;
	}
	if ( id.index1 >= b->indexCapacity )
	{
		int cap = b->indexCapacity ? b->indexCapacity : 64;
		while ( cap <= id.index1 )
		{
			cap *= 2;
		}
		int* next = malloc( sizeof( int ) * (size_t)cap );
		for ( int k = 0; k < cap; ++k )
		{
			next[k] = k < b->indexCapacity ? b->slotByIndex[k] : -1;
		}
		free( b->slotByIndex );
		b->slotByIndex = next;
		b->indexCapacity = cap;
	}
	b->slotByIndex[id.index1] = slot;
}

/// Adds a body; returns its slot. The data pointer changes when the block grows.
KB_EXPORT( kb_block_add ) int kb_block_add( KbBlock* b, int i, int wg )
{
	if ( b->count == b->capacity )
	{
		int cap = b->capacity * 2;
		b2BodyId* ids = malloc( sizeof( b2BodyId ) * (size_t)cap );
		float* data = calloc( (size_t)cap * 8, sizeof( float ) );
		memcpy( ids, b->ids, sizeof( b2BodyId ) * (size_t)b->count );
		memcpy( data, b->data, sizeof( float ) * 8 * (size_t)b->count );
		free( b->ids );
		free( b->data );
		b->ids = ids;
		b->data = data;
		b->capacity = cap;
	}
	int slot = b->count++;
	b->ids[slot] = kbBody( i, wg );
	kbBlockMap( b, b->ids[slot], slot );
	kbBlockWrite( b, slot );
	return slot;
}

/// Empties a slot (its record reads -1 awake).
KB_EXPORT( kb_block_remove ) void kb_block_remove( KbBlock* b, int slot )
{
	if ( slot < 0 || slot >= b->count )
	{
		return;
	}
	b2BodyId old = b->ids[slot];
	if ( !B2_IS_NULL( old ) && old.index1 < b->indexCapacity && b->slotByIndex[old.index1] == slot )
	{
		b->slotByIndex[old.index1] = -1;
	}
	b->ids[slot] = b2_nullBodyId;
	kbBlockWrite( b, slot );
}

KB_EXPORT( kb_block_update_slot ) void kb_block_update_slot( KbBlock* b, int slot )
{
	if ( slot >= 0 && slot < b->count )
	{
		kbBlockWrite( b, slot );
	}
}

/// Every slot again.
KB_EXPORT( kb_block_update ) void kb_block_update( KbBlock* b )
{
	for ( int slot = 0; slot < b->count; ++slot )
	{
		kbBlockWrite( b, slot );
	}
}

/// The bodies that moved in the world's last step, and those that fell asleep in it.
KB_EXPORT( kb_block_update_moved ) int kb_block_update_moved( KbBlock* b, int w )
{
	b2BodyEvents events = b2World_GetBodyEvents( kbWorld( w ) );
	int updated = 0;
	for ( int k = 0; k < events.moveCount; ++k )
	{
		const b2BodyMoveEvent* e = events.moveEvents + k;
		int index = e->bodyId.index1;
		if ( index >= b->indexCapacity )
		{
			continue;
		}
		int slot = b->slotByIndex[index];
		if ( slot < 0 || !B2_ID_EQUALS( b->ids[slot], e->bodyId ) )
		{
			continue;
		}
		float* out = b->data + 8 * slot;
		out[0] = (float)(double)e->transform.p.x;
		out[1] = (float)(double)e->transform.p.y;
		out[2] = e->transform.q.c;
		out[3] = e->transform.q.s;
		b2Vec2 v = b2Body_GetLinearVelocity( e->bodyId );
		out[4] = v.x;
		out[5] = v.y;
		out[6] = b2Body_GetAngularVelocity( e->bodyId );
		out[7] = e->fellAsleep ? 0.0f : 1.0f;
		updated += 1;
	}
	return updated;
}

/// Pages of the memory now (64 KiB each): the host makes its views again when this grows.
KB_EXPORT( kb_pages ) int kb_pages( void )
{
	return (int)__builtin_wasm_memory_size( 0 );
}

/// The world's profile of its last step (b2Profile, 23 float32 timings in ms) into scratch as float64, and the
/// counters that size it: bodies, shapes, contacts, joints, islands, then the 24 graph color counts.
KB_EXPORT( kb_world_profile ) void kb_world_profile( int w )
{
	b2Profile p = b2World_GetProfile( kbWorld( w ) );
	const float* f = (const float*)&p;
	int n = (int)( sizeof( b2Profile ) / sizeof( float ) );
	for ( int k = 0; k < n; ++k )
	{
		g_scratch[k] = f[k];
	}
	b2Counters c = b2World_GetCounters( kbWorld( w ) );
	g_scratch[n + 0] = c.bodyCount;
	g_scratch[n + 1] = c.shapeCount;
	g_scratch[n + 2] = c.contactCount;
	g_scratch[n + 3] = c.jointCount;
	g_scratch[n + 4] = c.islandCount;
	for ( int k = 0; k < 24; ++k )
	{
		g_scratch[n + 5 + k] = c.colorCounts[k];
	}
}
