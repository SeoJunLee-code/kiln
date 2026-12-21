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

typedef struct KbCast
{
	double* out;
	int count, capacity;
	double dx, dy;
	float hx, hy;
	double ox, oy;
} KbCast;

/// A hit row: body index1, generation, body type, fraction, normal x, normal y, and the gap at the start (see kbCastHit).
#define KB_CAST_ROW 7

/// The box of a cast (half extents hx, hy, centred at its start, no turn) against a shape that Box2D's cast found it
/// already within its slop and a quarter of (b2CastShape's "initial overlap", which comes with no normal): the contact
/// manifold, its normal from the box to the shape. pointCount 0: no manifold for this kind of shape.
static b2LocalManifold kbStartManifold( const KbCast* c, b2ShapeId shapeId, b2BodyId body )
{
	b2LocalManifold m = { 0 };
	b2Polygon box = b2MakeBox( c->hx, c->hy );
	b2Pos at = b2Body_GetPosition( body );
	b2Transform xf = { { (float)( (double)at.x - c->ox ), (float)( (double)at.y - c->oy ) }, b2Body_GetRotation( body ) };
	switch ( b2Shape_GetType( shapeId ) )
	{
		case b2_polygonShape:
		{
			b2Polygon polygon = b2Shape_GetPolygon( shapeId );
			m = b2CollidePolygons( &box, &polygon, xf );
			break;
		}
		case b2_circleShape:
		{
			b2Circle circle = b2Shape_GetCircle( shapeId );
			m = b2CollidePolygonAndCircle( &box, &circle, xf );
			break;
		}
		case b2_capsuleShape:
		{
			b2Capsule capsule = b2Shape_GetCapsule( shapeId );
			m = b2CollidePolygonAndCapsule( &box, &capsule, xf );
			break;
		}
		default:
			break;
	}
	return m;
}

static float kbCastHit( b2ShapeId shapeId, b2Pos point, b2Vec2 normal, float fraction, void* context )
{
	(void)point;
	KbCast* c = context;
	b2BodyId body = b2Shape_GetBody( shapeId );
	// Only dynamic bodies stop the box. Skipped ones return -1: the sweep goes on, not shortened.
	if ( b2Body_GetType( body ) != b2_dynamicBody )
	{
		return -1.0f;
	}
	// A shape the box starts within Box2D's slop and a quarter of: met (at the gap there, 0 if they overlap) only if
	// the box goes on into it, that is, it lies ahead along the sweep by the contact's own normal (as Rapier meets
	// one). One beside the box, or one it leaves, is passed by.
	double gap = 0.0;
	if ( fraction == 0.0f )
	{
		b2LocalManifold m = kbStartManifold( c, shapeId, body );
		if ( m.pointCount == 0 || (double)m.normal.x * c->dx + (double)m.normal.y * c->dy <= 0.01 )
		{
			return -1.0f;
		}
		gap = m.points[0].separation;
		if ( m.pointCount == 2 && m.points[1].separation < gap )
		{
			gap = m.points[1].separation;
		}
		normal = b2Neg( m.normal );
	}
	if ( c->count < c->capacity )
	{
		double* row = c->out + KB_CAST_ROW * c->count;
		row[0] = body.index1;
		row[1] = body.generation;
		row[2] = (double)b2Body_GetType( body );
		row[3] = fraction;
		row[4] = normal.x;
		row[5] = normal.y;
		row[6] = gap > 0.0 ? gap : 0.0;
		c->count += 1;
	}
	// The sweep goes on only up to this hit: nearer ones may still come. A hit at the start does not shorten it (0 would end
	// the search): of several bodies the box starts at, the caller takes the nearest, whichever Box2D came to first.
	return fraction == 0.0f ? -1.0f : fraction;
}

/// A box (half extents hx, hy, no turn) swept from (ox, oy) by (tx, ty): the dynamic bodies' shapes it hits
/// (each hit shortens the sweep to it), as rows of KB_CAST_ROW (body index1, generation, body type, fraction, normal x,
/// normal y, the gap for a hit at the start) in the scratch block. (dx, dy): the unit direction of the sweep. Returns the
/// count; the caller takes the nearest.
KB_EXPORT( kb_world_cast_box )
int kb_world_cast_box( int w, float hx, float hy, float ox, float oy, float tx, float ty, double dx, double dy )
{
	b2ShapeProxy proxy = { 0 };
	proxy.points[0] = ( b2Vec2 ){ -hx, -hy };
	proxy.points[1] = ( b2Vec2 ){ hx, -hy };
	proxy.points[2] = ( b2Vec2 ){ hx, hy };
	proxy.points[3] = ( b2Vec2 ){ -hx, hy };
	proxy.count = 4;
	proxy.radius = 0.0f;
	KbCast c = { g_scratch, 0, (int)( sizeof( g_scratch ) / sizeof( double ) / KB_CAST_ROW ), dx, dy, hx, hy, ox, oy };
	b2World_CastShape( kbWorld( w ), ( b2Pos ){ ox, oy }, &proxy, ( b2Vec2 ){ tx, ty }, b2DefaultQueryFilter(), kbCastHit,
					   &c );
	return c.count;
}

// ---------------------------------------------------------------------------------------------------------
// Bodies and shapes

/// type: 0 static, 1 kinematic, 2 dynamic (b2BodyType). Writes the id (index1, world0, generation) to scratch.
KB_EXPORT( kb_body_create )
void kb_body_create( int w, int type, float x, float y, float c, float s, float vx, float vy, float spin, float damp,
					 float spinDamp, int bullet, double userData )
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
	bd.userData = (void*)(uintptr_t)userData;
	b2BodyId id = b2CreateBody( kbWorld( w ), &bd );
	kbPutId( id.index1, id.world0, id.generation );
}

KB_EXPORT( kb_body_destroy ) void kb_body_destroy( int i, int wg )
{
	b2DestroyBody( kbBody( i, wg ) );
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

/// Wakes the bodies touching this one or joined to it (before it is put elsewhere: Box2D leaves them asleep where they are).
KB_EXPORT( kb_body_wake_near ) void kb_body_wake_near( int i, int wg )
{
	b2BodyId body = kbBody( i, wg );
	b2Body_WakeTouching( body );
	int n = b2Body_GetJointCount( body );
	if ( n > 0 )
	{
		b2JointId* joints = malloc( n * sizeof( b2JointId ) );
		n = b2Body_GetJoints( body, joints, n );
		for ( int k = 0; k < n; ++k )
		{
			b2Joint_WakeBodies( joints[k] );
		}
		free( joints );
	}
}

/// The body's contacts (at most 64) as rows of (body A index1, body B index1, type A, type B, normal x, normal y,
/// sum of the normal impulses) in scratch. Returns the count.
KB_EXPORT( kb_body_contacts ) int kb_body_contacts( int i, int wg )
{
	b2ContactData data[64];
	int n = b2Body_GetContactData( kbBody( i, wg ), data, 64 );
	for ( int k = 0; k < n; ++k )
	{
		b2BodyId a = b2Shape_GetBody( data[k].shapeIdA ), b = b2Shape_GetBody( data[k].shapeIdB );
		const b2Manifold* m = &data[k].manifold;
		double* row = g_scratch + 7 * k;
		row[0] = a.index1;
		row[1] = b.index1;
		row[2] = (double)b2Body_GetType( a );
		row[3] = (double)b2Body_GetType( b );
		row[4] = m->normal.x;
		row[5] = m->normal.y;
		double sum = 0;
		for ( int p = 0; p < m->pointCount; ++p )
		{
			sum += m->points[p].normalImpulse;
		}
		row[6] = sum;
	}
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
