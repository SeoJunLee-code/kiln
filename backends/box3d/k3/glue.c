// SPDX-License-Identifier: MIT
// Kiln's glue around Box3D (erincatto/box3d, MIT): the flat C functions backends/box3d/index.ts calls.
// Bodies are named by a handle (an index into `bodies`), kept in each body's user data (handle + 1) so that move
// events and contacts can be traced back to it. Every dynamic body has a slot in its world's state block: 16 float32
// values, written after each step from the step's move events (only bodies that moved), which src/rigid.ts reads into
// the components in one pass (`space` there): x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz, awake, 0, 0.
#include "box3d/box3d.h"
#include "box3d/collision.h"
#include "box3d/math_functions.h"

#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define K3 EMSCRIPTEN_KEEPALIVE
#else
#define K3
#endif

#define STRIDE 16

typedef struct World
{
	b3WorldId id;
	int alive;
	// The state block: slot -> handle (-1 free), and the free slots to use again.
	float* data;
	// The same state in Kiln's fixed-point (16.16), rounded as src/rigid.ts rounds (`fxOf`): centre, rotation,
	// velocity, spin in degrees a second; then awake.
	int32_t* fixed;
	int* handleOf;
	int count, cap;
	int* freeSlots;
	int freeCount, freeCap;
} World;

typedef struct Body
{
	b3BodyId id;
	int world;
	int slot; // -1: not dynamic, or gone
	int alive;
} Body;

static World* worlds;
static int worldCount, worldCap;
static Body* bodies;
static int bodyCount, bodyCap;
static int* freeHandles;
static int freeHandleCount, freeHandleCap;

static double scratch[512];

// ---- Kiln's task system for Box3D's step: one pool of threads shared by every world ----------------------------
// The threads use WebAssembly's own atomics only (wait and notify on one counter), never a call out to JavaScript,
// and look for work a while before they sleep: a step hands out a few dozen tasks in quick succession.
#ifdef __EMSCRIPTEN__
#include <pthread.h>
#define K3_TASKS 256
typedef struct Task
{
	b3TaskCallback* fcn;
	void* ctx;
	_Atomic int status; // 0 free, 1 pending, 2 claimed, 3 complete
} Task;
static Task tasks[K3_TASKS];
static _Atomic int taskCount;
// Bumped by every enqueue; sleeping threads wait on it.
static _Atomic int epoch;
static _Atomic int sleepers;
static int poolSize = 1;
#ifndef K3_SPIN
#define K3_SPIN 20000
#endif

static int runOne( void )
{
	int n = taskCount;
	for ( int i = 0; i < n; ++i )
	{
		Task* t = tasks + i;
		int expected = 1;
		if ( t->status != 1 || !__c11_atomic_compare_exchange_strong( &t->status, &expected, 2, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST ) )
			continue;
		t->fcn( t->ctx );
		t->status = 3;
		return 1;
	}
	return 0;
}

static void* threadMain( void* arg )
{
	(void)arg;
	for ( ;; )
	{
		int seen = epoch;
		for ( int spin = 0; spin < K3_SPIN; ++spin )
		{
			if ( runOne() )
			{
				spin = 0;
				seen = epoch;
			}
		}
		sleepers += 1;
		if ( epoch == seen )
			__builtin_wasm_memory_atomic_wait32( (int*)&epoch, seen, -1 );
		sleepers -= 1;
	}
	return NULL;
}

static void* enqueueTask( b3TaskCallback* fcn, void* ctx, void* user, b3TaskType type )
{
	(void)user, (void)type;
	int i = taskCount;
	if ( poolSize <= 1 || i >= K3_TASKS )
	{
		fcn( ctx );
		return NULL;
	}
	Task* t = tasks + i;
	t->fcn = fcn;
	t->ctx = ctx;
	t->status = 1;
	taskCount = i + 1;
	epoch += 1;
	if ( sleepers > 0 )
		__builtin_wasm_memory_atomic_notify( (int*)&epoch, (unsigned)( poolSize - 1 ) );
	return t;
}

static void finishTask( void* userTask, void* user )
{
	(void)user;
	Task* t = (Task*)userTask;
	while ( t->status != 3 )
		runOne();
}

/** Threads for the pool, so that it has `n` with the caller (never fewer than before). */
K3 void k3_threads( int n )
{
	while ( poolSize < n && poolSize < 32 )
	{
		pthread_t th;
		if ( pthread_create( &th, NULL, threadMain, NULL ) != 0 )
			break;
		pthread_detach( th );
		poolSize += 1;
	}
}
#endif
K3 double* k3_scratch( void )
{
	return scratch;
}

K3 int k3_world_create( float gx, float gy, float gz, int workers )
{
	if ( worldCount == worldCap )
	{
		worldCap = worldCap ? 2 * worldCap : 8;
		worlds = (World*)realloc( worlds, sizeof( World ) * (size_t)worldCap );
	}
	int w = -1;
	for ( int i = 0; i < worldCount; ++i )
		if ( !worlds[i].alive )
		{
			w = i;
			break;
		}
	if ( w < 0 )
		w = worldCount++;
	b3WorldDef def = b3DefaultWorldDef();
	def.gravity = (b3Vec3){ gx, gy, gz };
	def.workerCount = workers < 1 ? 1 : (uint32_t)workers;
#ifdef __EMSCRIPTEN__
	// Kiln's pool (above) runs the tasks; with one worker they run in the enqueue itself.
	def.enqueueTask = enqueueTask;
	def.finishTask = finishTask;
#endif
	World* world = worlds + w;
	memset( world, 0, sizeof( World ) );
	world->id = b3CreateWorld( &def );
	world->alive = 1;
	return w;
}

/** From now on the world's steps run on `workers` threads (the result does not change with it). */
K3 void k3_world_workers( int w, int workers )
{
	b3World_SetWorkerCount( worlds[w].id, workers );
}

K3 void k3_world_destroy( int w )
{
	World* world = worlds + w;
	if ( !world->alive )
		return;
	b3DestroyWorld( world->id );
	for ( int i = 0; i < bodyCount; ++i )
		if ( bodies[i].alive && bodies[i].world == w )
		{
			bodies[i].alive = 0;
			if ( freeHandleCount == freeHandleCap )
			{
				freeHandleCap = freeHandleCap ? 2 * freeHandleCap : 256;
				freeHandles = (int*)realloc( freeHandles, sizeof( int ) * (size_t)freeHandleCap );
			}
			freeHandles[freeHandleCount++] = i;
		}
	free( world->data );
	free( world->fixed );
	free( world->handleOf );
	free( world->freeSlots );
	memset( world, 0, sizeof( World ) );
}

/** JavaScript's Math.round(x * 65536) kept inside what fixed-point holds (NaN 0): the same bits as src/rigid.ts. */
static int32_t fxOf( double x )
{
	double v = x * 65536.0, f = floor( v );
	double r = v - f >= 0.5 ? f + 1.0 : f;
	if ( !( r == r ) )
		return 0;
	if ( r > 2147483647.0 )
		return 2147483647;
	if ( r < -2147483647.0 )
		return -2147483647;
	return (int32_t)r;
}
static const double DEG = 3.141592653589793 / 180.0;

static void writeState( World* world, int slot, b3WorldTransform t, b3Vec3 v, b3Vec3 s, int awake )
{
	float* o = world->data + STRIDE * slot;
	int32_t* x = world->fixed + STRIDE * slot;
	o[0] = (float)t.p.x, o[1] = (float)t.p.y, o[2] = (float)t.p.z;
	o[3] = t.q.v.x, o[4] = t.q.v.y, o[5] = t.q.v.z, o[6] = t.q.s;
	o[7] = v.x, o[8] = v.y, o[9] = v.z;
	o[10] = s.x, o[11] = s.y, o[12] = s.z;
	o[13] = awake ? 1.0f : 0.0f;
	for ( int k = 0; k < 10; ++k )
		x[k] = fxOf( o[k] );
	for ( int k = 10; k < 13; ++k )
		x[k] = fxOf( (double)o[k] / DEG );
	x[13] = awake;
}

static void writeSlot( World* world, int slot, b3BodyId id, int awake )
{
	writeState( world, slot, b3Body_GetTransform( id ), b3Body_GetLinearVelocity( id ), b3Body_GetAngularVelocity( id ), awake );
}

// k3/box3d.patch: Box3D calls this for every body that moved, from its own (parallel) finalize stage. Each body has
// its own slot, so the writes never meet.
extern void ( *b3KilnMoved )( void* userData, const b3WorldTransform* transform, b3Vec3 linearVelocity, b3Vec3 angularVelocity );
static void kilnMoved( void* userData, const b3WorldTransform* transform, b3Vec3 v, b3Vec3 w )
{
	int h = (int)(intptr_t)userData - 1;
	if ( h < 0 )
		return;
	Body* b = bodies + h;
	if ( b->slot >= 0 )
		writeState( worlds + b->world, b->slot, *transform, v, w, 1 );
}

K3 void k3_world_step( int w, float dt, int substeps )
{
	World* world = worlds + w;
#ifdef __EMSCRIPTEN__
	// Every task of the last step has finished: the slots are used again.
	taskCount = 0;
#endif
	// The block follows the bodies that moved, written by Box3D's step itself (kilnMoved); a body asleep did not
	// move, and its slot still holds it.
	b3KilnMoved = kilnMoved;
	b3World_Step( world->id, dt, substeps );
	// One that fell asleep in this step is read again: asleep, it has no speed.
	b3BodyEvents ev = b3World_GetBodyEvents( world->id );
	for ( int i = 0; i < ev.moveCount; ++i )
	{
		const b3BodyMoveEvent* e = ev.moveEvents + i;
		if ( !e->fellAsleep )
			continue;
		int h = (int)(intptr_t)e->userData - 1;
		if ( h < 0 || bodies[h].slot < 0 )
			continue;
		writeSlot( world, bodies[h].slot, e->bodyId, 0 );
	}
}

/** Every slot from the bodies themselves (after a restore, or for the hash). */
K3 void k3_block_update( int w )
{
	World* world = worlds + w;
	for ( int s = 0; s < world->count; ++s )
	{
		int h = world->handleOf[s];
		if ( h >= 0 )
			writeSlot( world, s, bodies[h].id, b3Body_IsAwake( bodies[h].id ) );
	}
}
K3 void k3_block_update_slot( int w, int slot )
{
	World* world = worlds + w;
	int h = world->handleOf[slot];
	if ( h >= 0 )
		writeSlot( world, slot, bodies[h].id, b3Body_IsAwake( bodies[h].id ) );
}
K3 float* k3_block_data( int w )
{
	return worlds[w].data;
}
K3 int32_t* k3_block_fixed( int w )
{
	return worlds[w].fixed;
}
K3 int k3_block_count( int w )
{
	return worlds[w].count;
}

static int addSlot( World* world, int h )
{
	int slot;
	if ( world->freeCount )
		slot = world->freeSlots[--world->freeCount];
	else
	{
		if ( world->count == world->cap )
		{
			world->cap = world->cap ? 2 * world->cap : 256;
			world->data = (float*)realloc( world->data, sizeof( float ) * STRIDE * (size_t)world->cap );
			world->fixed = (int32_t*)realloc( world->fixed, sizeof( int32_t ) * STRIDE * (size_t)world->cap );
			world->handleOf = (int*)realloc( world->handleOf, sizeof( int ) * (size_t)world->cap );
		}
		slot = world->count++;
	}
	world->handleOf[slot] = h;
	memset( world->data + STRIDE * slot, 0, sizeof( float ) * STRIDE );
	memset( world->fixed + STRIDE * slot, 0, sizeof( int32_t ) * STRIDE );
	return slot;
}

// type: 0 static, 1 kinematic, 2 dynamic.
K3 int k3_body_create( int w, int type, float x, float y, float z, float qx, float qy, float qz, float qw, float vx, float vy,
					   float vz, float wx, float wy, float wz, float damp, float spinDamp, int bullet )
{
	int h;
	if ( freeHandleCount )
		h = freeHandles[--freeHandleCount];
	else
	{
		if ( bodyCount == bodyCap )
		{
			bodyCap = bodyCap ? 2 * bodyCap : 1024;
			bodies = (Body*)realloc( bodies, sizeof( Body ) * (size_t)bodyCap );
		}
		h = bodyCount++;
	}
	b3BodyDef def = b3DefaultBodyDef();
	def.type = type == 2 ? b3_dynamicBody : type == 1 ? b3_kinematicBody : b3_staticBody;
	def.position = (b3Pos){ x, y, z };
	def.rotation = (b3Quat){ { qx, qy, qz }, qw };
	def.linearVelocity = (b3Vec3){ vx, vy, vz };
	def.angularVelocity = (b3Vec3){ wx, wy, wz };
	def.linearDamping = damp;
	def.angularDamping = spinDamp;
	def.isBullet = bullet != 0;
	def.userData = (void*)(intptr_t)( h + 1 );
	Body* b = bodies + h;
	b->id = b3CreateBody( worlds[w].id, &def );
	b->world = w;
	b->alive = 1;
	b->slot = type == 2 ? addSlot( worlds + w, h ) : -1;
	if ( b->slot >= 0 )
		writeSlot( worlds + w, b->slot, b->id, 1 );
	return h;
}

K3 int k3_body_slot( int h )
{
	return bodies[h].slot;
}

K3 void k3_body_destroy( int h )
{
	Body* b = bodies + h;
	if ( !b->alive )
		return;
	World* world = worlds + b->world;
	if ( b->slot >= 0 )
	{
		world->handleOf[b->slot] = -1;
		memset( world->data + STRIDE * b->slot, 0, sizeof( float ) * STRIDE );
		memset( world->fixed + STRIDE * b->slot, 0, sizeof( int32_t ) * STRIDE );
		if ( world->freeCount == world->freeCap )
		{
			world->freeCap = world->freeCap ? 2 * world->freeCap : 64;
			world->freeSlots = (int*)realloc( world->freeSlots, sizeof( int ) * (size_t)world->freeCap );
		}
		world->freeSlots[world->freeCount++] = b->slot;
	}
	b3DestroyBody( b->id );
	b->alive = 0;
	b->slot = -1;
	if ( freeHandleCount == freeHandleCap )
	{
		freeHandleCap = freeHandleCap ? 2 * freeHandleCap : 256;
		freeHandles = (int*)realloc( freeHandles, sizeof( int ) * (size_t)freeHandleCap );
	}
	freeHandles[freeHandleCount++] = h;
}

static b3ShapeDef shapeDef( float density, float friction, float bounce )
{
	b3ShapeDef sd = b3DefaultShapeDef();
	sd.density = density;
	sd.baseMaterial.friction = friction;
	sd.baseMaterial.restitution = bounce;
	return sd;
}

K3 void k3_shape_box( int h, float hx, float hy, float hz, float density, float friction, float bounce )
{
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3BoxHull box = b3MakeBoxHull( hx, hy, hz );
	b3CreateHullShape( bodies[h].id, &sd, &box.base );
}

K3 void k3_shape_sphere( int h, float r, float density, float friction, float bounce )
{
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3Sphere s = { { 0.0f, 0.0f, 0.0f }, r };
	b3CreateSphereShape( bodies[h].id, &sd, &s );
}

/** A capsule standing along y between (0, -l, 0) and (0, l, 0), radius r. */
K3 void k3_shape_capsule( int h, float l, float r, float density, float friction, float bounce )
{
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3Capsule c = { { 0.0f, -l, 0.0f }, { 0.0f, l, 0.0f }, r };
	b3CreateCapsuleShape( bodies[h].id, &sd, &c );
}

/** The hull of `count` points (x, y, z) in the scratch buffer. 0 when they make no hull. */
K3 int k3_shape_hull( int h, int count, float density, float friction, float bounce )
{
	b3Vec3 pts[170];
	if ( count > 170 )
		count = 170;
	for ( int i = 0; i < count; ++i )
		pts[i] = (b3Vec3){ (float)scratch[3 * i], (float)scratch[3 * i + 1], (float)scratch[3 * i + 2] };
	b3HullData* hull = b3CreateHull( pts, count, 64 );
	if ( hull == NULL )
		return 0;
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3CreateHullShape( bodies[h].id, &sd, hull );
	b3DestroyHull( hull );
	return 1;
}

K3 void k3_body_set_transform( int h, float x, float y, float z, float qx, float qy, float qz, float qw )
{
	b3Body_SetTransform( bodies[h].id, (b3Pos){ x, y, z }, (b3Quat){ { qx, qy, qz }, qw } );
}

K3 void k3_body_set_target( int h, float x, float y, float z, float qx, float qy, float qz, float qw, float dt )
{
	b3WorldTransform t = { { x, y, z }, { { qx, qy, qz }, qw } };
	b3Body_SetTargetTransform( bodies[h].id, t, dt, true );
}

K3 void k3_body_set_velocity( int h, float vx, float vy, float vz )
{
	b3Body_SetLinearVelocity( bodies[h].id, (b3Vec3){ vx, vy, vz } );
}

K3 void k3_body_set_spin( int h, float wx, float wy, float wz )
{
	b3Body_SetAngularVelocity( bodies[h].id, (b3Vec3){ wx, wy, wz } );
}

K3 void k3_body_set_awake( int h, int awake )
{
	b3Body_SetAwake( bodies[h].id, awake != 0 );
}

K3 int k3_body_awake( int h )
{
	return b3Body_IsAwake( bodies[h].id ) ? 1 : 0;
}

K3 float k3_body_mass( int h )
{
	return b3Body_GetMass( bodies[h].id );
}

/** Centre (3), rotation (4), velocity (3), spin (3) into the scratch buffer. */
K3 void k3_body_state( int h )
{
	b3BodyId id = bodies[h].id;
	b3WorldTransform t = b3Body_GetTransform( id );
	b3Vec3 v = b3Body_GetLinearVelocity( id ), s = b3Body_GetAngularVelocity( id );
	float o[13] = { (float)t.p.x, (float)t.p.y, (float)t.p.z, t.q.v.x, t.q.v.y, t.q.v.z, t.q.s, v.x, v.y, v.z, s.x, s.y, s.z };
	for ( int i = 0; i < 13; ++i )
		scratch[i] = o[i];
}

K3 void k3_body_impulse( int h, float ix, float iy, float iz, float px, float py, float pz, int center )
{
	if ( center )
		b3Body_ApplyLinearImpulseToCenter( bodies[h].id, (b3Vec3){ ix, iy, iz }, true );
	else
		b3Body_ApplyLinearImpulse( bodies[h].id, (b3Vec3){ ix, iy, iz }, (b3Pos){ px, py, pz }, true );
}

/**
 * The body's touching contacts into the scratch buffer, 8 values each: the handle of A, of B, the body type of A, of
 * B (0 static, 1 kinematic, 2 dynamic), the normal (A to B) and the sum of the normal impulses of all its points.
 */
K3 int k3_body_contacts( int h )
{
	b3ContactData data[56];
	int n = b3Body_GetContactData( bodies[h].id, data, 56 ), k = 0;
	for ( int i = 0; i < n && k < 63; ++i )
	{
		b3BodyId a = b3Shape_GetBody( data[i].shapeIdA ), b = b3Shape_GetBody( data[i].shapeIdB );
		for ( int m = 0; m < data[i].manifoldCount && k < 63; ++m )
		{
			const b3Manifold* man = data[i].manifolds + m;
			float sum = 0.0f;
			for ( int p = 0; p < man->pointCount; ++p )
				sum += man->points[p].totalNormalImpulse;
			double* o = scratch + 8 * k++;
			o[0] = (double)( (intptr_t)b3Body_GetUserData( a ) - 1 );
			o[1] = (double)( (intptr_t)b3Body_GetUserData( b ) - 1 );
			o[2] = (double)b3Body_GetType( a );
			o[3] = (double)b3Body_GetType( b );
			o[4] = man->normal.x, o[5] = man->normal.y, o[6] = man->normal.z;
			o[7] = sum;
		}
	}
	return k;
}

typedef struct Cast
{
	int count, capacity;
	double dx, dy, dz;
} Cast;

static float castHit( b3ShapeId shapeId, b3Pos point, b3Vec3 normal, float fraction, uint64_t material, int triangle, int child,
					  void* context )
{
	(void)point, (void)material, (void)triangle, (void)child;
	Cast* c = (Cast*)context;
	b3BodyId body = b3Shape_GetBody( shapeId );
	// Only dynamic bodies stop the box; one it already overlaps only if it moves further in (-1: skipped, the sweep
	// not shortened), as the box2d backend's glue.
	if ( b3Body_GetType( body ) != b3_dynamicBody )
		return -1.0f;
	if ( fraction == 0.0f && (double)normal.x * c->dx + (double)normal.y * c->dy + (double)normal.z * c->dz >= 0.0 )
		return -1.0f;
	if ( c->count < c->capacity )
	{
		double* row = scratch + 2 * c->count++;
		row[0] = (double)( (intptr_t)b3Body_GetUserData( body ) - 1 );
		row[1] = fraction;
	}
	// The sweep goes on only up to this hit: nearer ones may still come.
	return fraction;
}

/** An unturned box (half extents) swept from (ox, oy, oz) by (tx, ty, tz): the dynamic bodies it hits, (handle, fraction) each. */
K3 int k3_world_cast_box( int w, float hx, float hy, float hz, float ox, float oy, float oz, float tx, float ty, float tz, double dx,
						  double dy, double dz )
{
	b3Vec3 pts[8];
	for ( int i = 0; i < 8; ++i )
		pts[i] = (b3Vec3){ ( i & 1 ) ? hx : -hx, ( i & 2 ) ? hy : -hy, ( i & 4 ) ? hz : -hz };
	b3ShapeProxy proxy = { pts, 8, 0.0f };
	Cast c = { 0, 256, dx, dy, dz };
	b3World_CastShape( worlds[w].id, (b3Pos){ ox, oy, oz }, &proxy, (b3Vec3){ tx, ty, tz }, b3DefaultQueryFilter(), castHit, &c );
	return c.count;
}

/** Box3D's own timings of the last step (ms, the 23 fields of b3Profile) into the scratch buffer. */
K3 void k3_world_profile( int w )
{
	b3Profile p = b3World_GetProfile( worlds[w].id );
	const float* f = (const float*)&p;
	for ( int i = 0; i < (int)( sizeof( p ) / sizeof( float ) ); ++i )
		scratch[i] = f[i];
}

#ifndef K3_BUILD
#define K3_BUILD "box3d (unlabelled build)"
#endif
K3 const char* k3_build( void )
{
	return K3_BUILD;
}
