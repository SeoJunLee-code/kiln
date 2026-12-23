// SPDX-License-Identifier: MIT
// Kiln's glue around Box3D (erincatto/box3d, MIT): the flat C functions backends/box3d/index.ts calls.
// Bodies are named by a handle: the world's index times 2^20 plus the body's index in that world (its user data in
// Box3D is that index + 1, so that move events, contacts and casts lead back to it, and a saved world restored as
// another keeps it). Every dynamic body has a slot in its world's state block: 16 values, as float32 and in Kiln's
// fixed-point, written from Box3D's own finalize stage (only bodies that moved), which src/rigid.ts reads into the
// components in one pass (`space` there): x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz, awake, 0, 0.
#include "box3d/box3d.h"
#include "box3d/collision.h"
#include "box3d/math_functions.h"

// Box3D's own snapshot of a world (src/world_snapshot.c), for saving and restoring one.
#include "core.h"
#include "physics_world.h"
#include "recording.h"
#include "replay.h"
#include "shape.h"
#include "world_snapshot.h"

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

typedef struct Body
{
	b3BodyId id;
	int slot; // -1: not dynamic, or gone
	int alive;
} Body;

typedef struct World
{
	b3WorldId id;
	int alive;
	// Bodies by their index in this world, and the indices free to use again.
	Body* bodies;
	int bodyCount, bodyCap;
	int* freeBodies;
	int freeBodyCount, freeBodyCap;
	// Joints, the same way.
	b3JointId* joints;
	int jointCount, jointCap;
	// The state block: slot -> handle (-1 free), and the free slots to use again.
	float* data;
	// The same state in Kiln's fixed-point (16.16), rounded as src/rigid.ts rounds (`fxOf`): centre, rotation,
	// velocity, spin in degrees a second; then awake.
	int32_t* fixed;
	int* handleOf;
	int count, cap;
	int* freeSlots;
	int freeCount, freeCap;
	// The meshes made for each body here, which go with it (Box3D keeps a pointer to them only). Not in an image: what a world is put back
	// with is the registry's (`k3_world_save`).
	struct Kept** kept;
	int keptCap;
} World;

typedef struct Kept
{
	b3MeshData* mesh;
	struct Kept* next;
} Kept;

static World* worlds;
static int worldCount, worldCap;
#define HANDLE_BITS 20
#define LOCAL_MASK ( ( 1 << HANDLE_BITS ) - 1 )
static inline World* worldOf( int h )
{
	return worlds + ( h >> HANDLE_BITS );
}
static inline Body* bodyOf( int h )
{
	return worlds[h >> HANDLE_BITS].bodies + ( h & LOCAL_MASK );
}
static inline b3BodyId idOf( int h )
{
	return bodyOf( h )->id;
}
/** The handle of a Box3D body of world w, from its user data (-1: none of ours). */
static inline int handleOf( int w, b3BodyId id )
{
	int local = (int)(intptr_t)b3Body_GetUserData( id ) - 1;
	return local < 0 ? -1 : ( w << HANDLE_BITS ) | local;
}
static void pushInt( int** a, int* n, int* cap, int v )
{
	if ( *n == *cap )
	{
		*cap = *cap ? 2 * *cap : 64;
		*a = (int*)realloc( *a, sizeof( int ) * (size_t)*cap );
	}
	( *a )[( *n )++] = v;
}

static double scratch[512];

// ---- Kiln's task system for Box3D's step: one pool of threads shared by every world ----------------------------
// The threads use WebAssembly's own atomics only (wait and notify on one counter), never a call out to JavaScript,
// and look for work a while before they sleep: a step hands out a few dozen tasks in quick succession.
#ifdef __EMSCRIPTEN_PTHREADS__
#include "mem.h"
#include "platform.h"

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
// Threads the world now stepping runs on. With one, a task runs in its enqueue: the pool, there for other worlds or for
// this one's busier steps, is not woken.
static int stepWorkers = 1;
#ifndef K3_SPIN
#define K3_SPIN 20000
#endif

// The thread in the step: on a page the main one, which may not wait.
static pthread_t stepThread;
// Workers asleep between two stages of the solver, and the word they sleep on, bumped to wake them. (Not the solver's own word: that
// is in memory a worker may not have seen grow, where a wait traps, mem.c.)
static _Atomic int nappers;
static _Atomic int stages;

/** k3/box3d.patch: a solver worker that waited long for `at` to change sleeps until b3KilnRouse. One that lost its core with a block in
 * hand keeps all others waiting, and gets a core back sooner when they do not all hold theirs. */
void b3KilnNap( b3AtomicU32* at, uint32_t seen )
{
	if ( pthread_equal( pthread_self(), stepThread ) )
		return;
	nappers += 1;
	int stage = stages;
	// (A change after this look finds a napper counted, and bumps `stages`.)
	if ( b3AtomicLoadU32( at ) == seen )
		__builtin_wasm_memory_atomic_wait32( (int*)&stages, stage, -1 );
	nappers -= 1;
}

/** The solver's word has changed. */
void b3KilnRouse( void )
{
	if ( nappers > 0 )
	{
		stages += 1;
		__builtin_wasm_memory_atomic_notify( (int*)&stages, 32 );
	}
}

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
	if ( stepWorkers <= 1 || poolSize <= 1 || i >= K3_TASKS )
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
#ifdef __EMSCRIPTEN_PTHREADS__
	b3SetAllocator( k3Alloc, k3Free );
#endif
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
	// A contact is a spring: a body under a load W sinks in by W / (mass * (2 pi hertz)^2), so a tower of ten crates stood 25 mm low at
	// Box3D's 30 Hz. 45 needs the contacts pushed twice a sub-step (box3d.patch, solver.c ITERATIONS).
	def.contactHertz = 45.0f;
	def.workerCount = workers < 1 ? 1 : (uint32_t)workers;
#ifdef __EMSCRIPTEN_PTHREADS__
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

/** Mesh `mesh` goes when body h does. */
static void keep( int h, b3MeshData* mesh )
{
	World* world = worldOf( h );
	int local = h & LOCAL_MASK;
	if ( local >= world->keptCap )
	{
		int cap = b3MaxInt( 2 * world->keptCap, local + 64 );
		world->kept = (Kept**)realloc( world->kept, sizeof( Kept* ) * (size_t)cap );
		memset( world->kept + world->keptCap, 0, sizeof( Kept* ) * (size_t)( cap - world->keptCap ) );
		world->keptCap = cap;
	}
	Kept* k = (Kept*)malloc( sizeof( Kept ) );
	*k = (Kept){ mesh, world->kept[local] };
	world->kept[local] = k;
}
static void letGo( World* world, int local )
{
	if ( local >= world->keptCap )
		return;
	for ( Kept *k = world->kept[local], *next; k != NULL; k = next )
	{
		next = k->next;
		b3DestroyMesh( k->mesh );
		free( k );
	}
	world->kept[local] = NULL;
}

static void freeWorld( World* world )
{
	for ( int i = 0; i < world->keptCap; ++i )
		letGo( world, i );
	free( world->kept );
	free( world->bodies );
	free( world->freeBodies );
	free( world->joints );
	free( world->data );
	free( world->fixed );
	free( world->handleOf );
	free( world->freeSlots );
	memset( world, 0, sizeof( World ) );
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
	freeWorld( world );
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

/** fxOf of a float32 value: x * 65536 is exact in a double, so x + 0.5 is too and floor of it is JavaScript's Math.round. */
static inline int32_t fxOfFloat( float x )
{
	double r = floor( (double)x * 65536.0 + 0.5 );
	if ( !( r == r ) )
		return 0;
	if ( r > 2147483647.0 )
		return 2147483647;
	if ( r < -2147483647.0 )
		return -2147483647;
	return (int32_t)r;
}

/** Only the fixed-point block, from a step (the float32 block is written when the hash asks for it: k3_block_update). */
static void writeFixed( World* world, int slot, const b3WorldTransform* t, b3Vec3 v, b3Vec3 s )
{
	int32_t* x = world->fixed + STRIDE * slot;
	x[0] = fxOfFloat( (float)t->p.x ), x[1] = fxOfFloat( (float)t->p.y ), x[2] = fxOfFloat( (float)t->p.z );
	x[3] = fxOfFloat( t->q.v.x ), x[4] = fxOfFloat( t->q.v.y ), x[5] = fxOfFloat( t->q.v.z ), x[6] = fxOfFloat( t->q.s );
	x[7] = fxOfFloat( v.x ), x[8] = fxOfFloat( v.y ), x[9] = fxOfFloat( v.z );
	x[10] = fxOf( (double)s.x / DEG ), x[11] = fxOf( (double)s.y / DEG ), x[12] = fxOf( (double)s.z / DEG );
	x[13] = 1;
}

// k3/box3d.patch: Box3D calls this for every body that moved, from its own (parallel) finalize stage. Each body has
// its own slot, so the writes never meet.
extern void ( *b3KilnMoved )( void* userData, const b3WorldTransform* transform, b3Vec3 linearVelocity, b3Vec3 angularVelocity );
// The world being stepped (one at a time).
static World* stepping;
static void kilnMoved( void* userData, const b3WorldTransform* transform, b3Vec3 v, b3Vec3 w )
{
	int local = (int)(intptr_t)userData - 1;
	if ( local < 0 )
		return;
	Body* b = stepping->bodies + local;
	if ( b->slot >= 0 )
		writeFixed( stepping, b->slot, transform, v, w );
}

K3 void k3_world_step( int w, float dt, int substeps )
{
	World* world = worlds + w;
#ifdef __EMSCRIPTEN_PTHREADS__
	// Every task of the last step has finished: the slots are used again.
	taskCount = 0;
	stepThread = pthread_self();
	stepWorkers = b3World_GetWorkerCount( world->id );
#endif
	// The block follows the bodies that moved, written by Box3D's step itself (kilnMoved); a body asleep did not
	// move, and its slot still holds it.
	b3KilnMoved = kilnMoved;
	stepping = world;
	// More sub-steps hold a stiffer contact, and it is the stiffness a stack stands by, not the count (k3_world_create: 45 Hz at 4).
	if ( substeps != 4 )
		b3World_SetContactTuning( world->id, 11.25f * substeps, 10.0f, 3.0f );
	b3World_Step( world->id, dt, substeps );
	// One that fell asleep in this step is read again: asleep, it has no speed.
	b3BodyEvents ev = b3World_GetBodyEvents( world->id );
	for ( int i = 0; i < ev.moveCount; ++i )
	{
		const b3BodyMoveEvent* e = ev.moveEvents + i;
		if ( !e->fellAsleep )
			continue;
		int local = (int)(intptr_t)e->userData - 1;
		if ( local < 0 || world->bodies[local].slot < 0 )
			continue;
		writeSlot( world, world->bodies[local].slot, e->bodyId, 0 );
	}
}

/** Every slot from the bodies themselves (after a restore, or for the hash). */
K3 void k3_block_update( int w )
{
	World* world = worlds + w;
	for ( int s = 0; s < world->count; ++s )
	{
		int local = world->handleOf[s];
		if ( local >= 0 )
			writeSlot( world, s, world->bodies[local].id, b3Body_IsAwake( world->bodies[local].id ) );
	}
}
K3 void k3_block_update_slot( int w, int slot )
{
	World* world = worlds + w;
	int local = world->handleOf[slot];
	if ( local >= 0 )
		writeSlot( world, slot, world->bodies[local].id, b3Body_IsAwake( world->bodies[local].id ) );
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

static int addSlot( World* world, int local )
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
	world->handleOf[slot] = local;
	memset( world->data + STRIDE * slot, 0, sizeof( float ) * STRIDE );
	memset( world->fixed + STRIDE * slot, 0, sizeof( int32_t ) * STRIDE );
	return slot;
}

/** A rotation as Box3D takes it: of length 1 within its tolerance (Kiln's come from fixed-point, a little off), the
 * identity for one of no length or not a number. */
static b3Quat unitQuat( float x, float y, float z, float w )
{
	double n = sqrt( (double)x * x + (double)y * y + (double)z * z + (double)w * w );
	if ( !( n > 0.0 ) || !( n < 1e30 ) )
		return b3Quat_identity;
	return (b3Quat){ { (float)( x / n ), (float)( y / n ), (float)( z / n ) }, (float)( w / n ) };
}

// type: 0 static, 1 kinematic, 2 dynamic. -1 when Box3D refuses the body (a position or speed not a number).
K3 int k3_body_create( int w, int type, float x, float y, float z, float qx, float qy, float qz, float qw, float vx, float vy,
					   float vz, float wx, float wy, float wz, float damp, float spinDamp, int bullet, int walker )
{
	World* world = worlds + w;
	int local;
	if ( world->freeBodyCount )
		local = world->freeBodies[--world->freeBodyCount];
	else
	{
		if ( world->bodyCount == world->bodyCap )
		{
			world->bodyCap = world->bodyCap ? 2 * world->bodyCap : 256;
			world->bodies = (Body*)realloc( world->bodies, sizeof( Body ) * (size_t)world->bodyCap );
		}
		local = world->bodyCount++;
	}
	b3BodyDef def = b3DefaultBodyDef();
	def.type = type == 2 ? b3_dynamicBody : type == 1 ? b3_kinematicBody : b3_staticBody;
	def.position = (b3Pos){ x, y, z };
	def.rotation = unitQuat( qx, qy, qz, qw );
	def.linearVelocity = (b3Vec3){ vx, vy, vz };
	def.angularVelocity = (b3Vec3){ wx, wy, wz };
	def.linearDamping = damp;
	def.angularDamping = spinDamp;
	def.isBullet = bullet != 0;
	// A walker's contacts are found afresh every step: Box3D keeps the contact of two bodies that hardly moved, and a hero that comes over the
	// edge of a crate a few millimetres a tick went on being pushed off it sideways.
	def.enableContactRecycling = walker == 0;
	def.userData = (void*)(intptr_t)( local + 1 );
	Body* b = world->bodies + local;
	b->id = b3CreateBody( world->id, &def );
	if ( !b3Body_IsValid( b->id ) )
	{
		b->alive = 0;
		b->slot = -1;
		pushInt( &world->freeBodies, &world->freeBodyCount, &world->freeBodyCap, local );
		return -1;
	}
	b->alive = 1;
	b->slot = type == 2 ? addSlot( world, local ) : -1;
	if ( b->slot >= 0 )
		writeSlot( world, b->slot, b->id, 1 );
	return ( w << HANDLE_BITS ) | local;
}

K3 int k3_body_slot( int h )
{
	return bodyOf( h )->slot;
}

K3 void k3_body_destroy( int h )
{
	World* world = worldOf( h );
	Body* b = bodyOf( h );
	if ( !b->alive )
		return;
	if ( b->slot >= 0 )
	{
		world->handleOf[b->slot] = -1;
		memset( world->data + STRIDE * b->slot, 0, sizeof( float ) * STRIDE );
		memset( world->fixed + STRIDE * b->slot, 0, sizeof( int32_t ) * STRIDE );
		pushInt( &world->freeSlots, &world->freeCount, &world->freeCap, b->slot );
	}
	b3DestroyBody( b->id );
	letGo( world, h & LOCAL_MASK );
	b->alive = 0;
	b->slot = -1;
	pushInt( &world->freeBodies, &world->freeBodyCount, &world->freeBodyCap, h & LOCAL_MASK );
}

/** What the next k3_body_filter gives a body, and what a cast is made as: Box3D's category (one bit: the group it is
 * in) and mask (the groups it meets). The host puts Box3D's defaults back after each use. */
static uint64_t filterCategory = B3_DEFAULT_CATEGORY_BITS, filterMask = B3_DEFAULT_MASK_BITS;

K3 void k3_filter( int categoryLow, int categoryHigh, int maskLow, int maskHigh )
{
	filterCategory = (uint64_t)(uint32_t)categoryLow | (uint64_t)(uint32_t)categoryHigh << 32;
	filterMask = (uint64_t)(uint32_t)maskLow | (uint64_t)(uint32_t)maskHigh << 32;
}

/** Gives every shape of the body the filter of k3_filter. What touched it is woken first: a body asleep on something
 * that no longer holds it has to fall. */
K3 void k3_body_filter( int h )
{
	b3BodyId id = idOf( h );
	int touching = b3Body_GetContactCapacity( id ), count = b3Body_GetShapeCount( id );
	b3ContactData* data = malloc( sizeof( b3ContactData ) * (size_t)( touching + 1 ) );
	touching = b3Body_GetContactData( id, data, touching );
	for ( int k = 0; k < touching; ++k )
	{
		b3Body_SetAwake( b3Shape_GetBody( data[k].shapeIdA ), true );
		b3Body_SetAwake( b3Shape_GetBody( data[k].shapeIdB ), true );
	}
	free( data );
	b3ShapeId* shapes = malloc( sizeof( b3ShapeId ) * (size_t)( count + 1 ) );
	count = b3Body_GetShapes( id, shapes, count );
	for ( int k = 0; k < count; ++k )
	{
		b3Filter filter = b3Shape_GetFilter( shapes[k] );
		filter.categoryBits = filterCategory;
		filter.maskBits = filterMask;
		b3Shape_SetFilter( shapes[k], filter, true );
	}
	free( shapes );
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
	b3CreateHullShape( idOf( h ), &sd, &box.base );
}

K3 void k3_shape_sphere( int h, float r, float density, float friction, float bounce )
{
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3Sphere s = { { 0.0f, 0.0f, 0.0f }, r };
	b3CreateSphereShape( idOf( h ), &sd, &s );
}

/** A capsule standing along y between (0, -l, 0) and (0, l, 0), radius r. */
K3 void k3_shape_capsule( int h, float l, float r, float density, float friction, float bounce )
{
	b3ShapeDef sd = shapeDef( density, friction, bounce );
	b3Capsule c = { { 0.0f, -l, 0.0f }, { 0.0f, l, 0.0f }, r };
	b3CreateCapsuleShape( idOf( h ), &sd, &c );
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
	b3CreateHullShape( idOf( h ), &sd, hull );
	b3DestroyHull( hull );
	return 1;
}

K3 void k3_body_set_transform( int h, float x, float y, float z, float qx, float qy, float qz, float qw )
{
	b3Body_SetTransform( idOf( h ), (b3Pos){ x, y, z }, unitQuat( qx, qy, qz, qw ) );
}

K3 void k3_body_set_target( int h, float x, float y, float z, float qx, float qy, float qz, float qw, float dt )
{
	b3WorldTransform t = { { x, y, z }, unitQuat( qx, qy, qz, qw ) };
	b3Body_SetTargetTransform( idOf( h ), t, dt, true );
}

K3 void k3_body_set_velocity( int h, float vx, float vy, float vz )
{
	b3Body_SetLinearVelocity( idOf( h ), (b3Vec3){ vx, vy, vz } );
}

K3 void k3_body_set_spin( int h, float wx, float wy, float wz )
{
	b3Body_SetAngularVelocity( idOf( h ), (b3Vec3){ wx, wy, wz } );
}

K3 void k3_body_set_awake( int h, int awake )
{
	b3Body_SetAwake( idOf( h ), awake != 0 );
}

K3 int k3_body_awake( int h )
{
	return b3Body_IsAwake( idOf( h ) ) ? 1 : 0;
}

K3 float k3_body_mass( int h )
{
	return b3Body_GetMass( idOf( h ) );
}

/** Centre (3), rotation (4), velocity (3), spin (3) into the scratch buffer. */
K3 void k3_body_state( int h )
{
	b3BodyId id = idOf( h );
	b3WorldTransform t = b3Body_GetTransform( id );
	b3Vec3 v = b3Body_GetLinearVelocity( id ), s = b3Body_GetAngularVelocity( id );
	float o[13] = { (float)t.p.x, (float)t.p.y, (float)t.p.z, t.q.v.x, t.q.v.y, t.q.v.z, t.q.s, v.x, v.y, v.z, s.x, s.y, s.z };
	for ( int i = 0; i < 13; ++i )
		scratch[i] = o[i];
}

K3 void k3_body_impulse( int h, float ix, float iy, float iz, float px, float py, float pz, int center )
{
	if ( center )
		b3Body_ApplyLinearImpulseToCenter( idOf( h ), (b3Vec3){ ix, iy, iz }, true );
	else
		b3Body_ApplyLinearImpulse( idOf( h ), (b3Vec3){ ix, iy, iz }, (b3Pos){ px, py, pz }, true );
}

/**
 * The body's touching contacts into the scratch buffer, 8 values each: the handle of A, of B, the body type of A, of
 * B (0 static, 1 kinematic, 2 dynamic), the normal (A to B) and the sum of the normal impulses of all its points.
 * After the last of them, how far the deepest point of any is in (0 or more).
 */
K3 int k3_body_contacts( int h )
{
	int w = h >> HANDLE_BITS;
	b3ContactData data[56];
	int n = b3Body_GetContactData( idOf( h ), data, 56 ), k = 0;
	float deep = 0.0f;
	for ( int i = 0; i < n && k < 63; ++i )
	{
		b3BodyId a = b3Shape_GetBody( data[i].shapeIdA ), b = b3Shape_GetBody( data[i].shapeIdB );
		for ( int m = 0; m < data[i].manifoldCount && k < 63; ++m )
		{
			const b3Manifold* man = data[i].manifolds + m;
			float sum = 0.0f;
			for ( int p = 0; p < man->pointCount; ++p )
			{
				sum += man->points[p].totalNormalImpulse;
				deep = -man->points[p].separation > deep ? -man->points[p].separation : deep;
			}
			double* o = scratch + 8 * k++;
			o[0] = (double)handleOf( w, a );
			o[1] = (double)handleOf( w, b );
			o[2] = (double)b3Body_GetType( a );
			o[3] = (double)b3Body_GetType( b );
			o[4] = man->normal.x, o[5] = man->normal.y, o[6] = man->normal.z;
			o[7] = sum;
		}
	}
	scratch[8 * k] = deep;
	return k;
}

typedef struct Cast
{
	int world, count, capacity;
	double dx, dy, dz;
	// The box (centre, half sizes): an overlap at the start says no normal, and the box against the body's bounds says which way they meet.
	double ox, oy, oz, hx, hy, hz;
	// Twice Box3D's linear slop, as a part of the way.
	double twice;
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
	if ( fraction == 0.0f )
	{
		// Box3D gives an overlap at the start (closer than its linear slop) no normal. The box is unturned: the axis on
		// which it overlaps the body's bounds least is the one they meet across, and the box moves further in only if
		// it goes along that axis towards the body.
		double into;
		if ( normal.x == 0.0f && normal.y == 0.0f && normal.z == 0.0f )
		{
			b3AABB b = b3Body_ComputeAABB( body );
			const double lo[3] = { b.lowerBound.x, b.lowerBound.y, b.lowerBound.z }, hi[3] = { b.upperBound.x, b.upperBound.y, b.upperBound.z };
			const double o[3] = { c->ox, c->oy, c->oz }, h[3] = { c->hx, c->hy, c->hz }, d[3] = { c->dx, c->dy, c->dz };
			int axis = 0;
			double least = 1e300;
			for ( int k = 0; k < 3; ++k )
			{
				double shared = ( o[k] + h[k] < hi[k] ? o[k] + h[k] : hi[k] ) - ( o[k] - h[k] > lo[k] ? o[k] - h[k] : lo[k] );
				if ( shared < least )
				{
					least = shared;
					axis = k;
				}
			}
			double side = 0.5 * ( lo[axis] + hi[axis] ) - o[axis];
			into = side * d[axis];
		}
		else
			into = -( (double)normal.x * c->dx + (double)normal.y * c->dy + (double)normal.z * c->dz );
		if ( into <= 0.0 )
			return -1.0f;
	}
	// Box3D stops a cast its linear slop short of a hull, but that far inside anything round (b3ShapeCast's target): there it is given
	// back twice, along the way, and the row says for every shape how far the box is from touching less one slop.
	b3ShapeType type = b3Shape_GetType( shapeId );
	double at = fraction;
	if ( fraction > 0.0f && ( type == b3_sphereShape || type == b3_capsuleShape ) )
	{
		double head = -( (double)normal.x * c->dx + (double)normal.y * c->dy + (double)normal.z * c->dz );
		at -= c->twice / ( head > 0.1 ? head : 0.1 );
		if ( at < 0.0 )
			at = 0.0;
	}
	if ( c->count < c->capacity )
	{
		double* row = scratch + 2 * c->count++;
		row[0] = (double)handleOf( c->world, body );
		row[1] = at;
	}
	// The sweep goes on only a little past this hit: nearer ones may still come, and a round one is found later than it is met.
	double on = at + 2.0 * c->twice;
	return on < 1.0 ? (float)on : 1.0f;
}

/** An unturned box (half extents) swept from (ox, oy, oz) by (tx, ty, tz): the dynamic bodies it hits, (handle, fraction) each. */
K3 int k3_world_cast_box( int w, float hx, float hy, float hz, float ox, float oy, float oz, float tx, float ty, float tz, double dx,
						  double dy, double dz )
{
	b3Vec3 pts[8];
	for ( int i = 0; i < 8; ++i )
		pts[i] = (b3Vec3){ ( i & 1 ) ? hx : -hx, ( i & 2 ) ? hy : -hy, ( i & 4 ) ? hz : -hz };
	b3ShapeProxy proxy = { pts, 8, 0.0f };
	double way = sqrt( (double)tx * tx + (double)ty * ty + (double)tz * tz );
	Cast c = { w, 0, 256, dx, dy, dz, ox, oy, oz, hx, hy, hz, way > 0.0 ? 2.0 * B3_LINEAR_SLOP / way : 0.0 };
	b3QueryFilter filter = b3DefaultQueryFilter();
	filter.categoryBits = filterCategory;
	filter.maskBits = filterMask;
	b3World_CastShape( worlds[w].id, (b3Pos){ ox, oy, oz }, &proxy, (b3Vec3){ tx, ty, tz }, filter, castHit, &c );
	return c.count;
}


// ---- Meshes (a fixed body's triangles) ---------------------------------------------------------------------------
// Box3D keeps a pointer to the mesh it is given: `keep` holds it as long as the body.

static int byEdge( const void* a, const void* b )
{
	uint64_t x = *(const uint64_t*)a, y = *(const uint64_t*)b;
	return ( x > y ) - ( x < y );
}

/** Whether some edge of the mesh belongs to one triangle alone: a sheet, not the skin of a solid. */
static bool isSheet( const b3MeshData* mesh )
{
	// Box3D has marked each edge that does not lie between two triangles: between more there may be, or by one alone.
	const b3MeshTriangle* triangles = b3GetMeshTriangles( mesh );
	const int8_t* angles = b3GetMeshEdgeAngles( mesh );
	int marked = 0;
	for ( int i = 0; i < 3 * mesh->triangleCount; ++i )
		marked += angles[i] == B3_BOUNDARY_EDGE_ANGLE;
	uint64_t* edges = malloc( sizeof( uint64_t ) * (size_t)( marked + 1 ) );
	int count = 0;
	for ( int i = 0; i < mesh->triangleCount; ++i )
	{
		int v[3] = { triangles[i].index1, triangles[i].index2, triangles[i].index3 };
		for ( int k = 0; k < 3; ++k )
		{
			if ( angles[3 * i + k] != B3_BOUNDARY_EDGE_ANGLE )
				continue;
			uint32_t a = (uint32_t)v[k], b = (uint32_t)v[( k + 1 ) % 3];
			edges[count++] = a < b ? (uint64_t)a << 32 | b : (uint64_t)b << 32 | a;
		}
	}
	qsort( edges, (size_t)count, sizeof( uint64_t ), byEdge );
	bool sheet = false;
	for ( int i = 0; i < count && !sheet; )
	{
		int n = 1;
		while ( i + n < count && edges[i + n] == edges[i] )
			n += 1;
		sheet = n == 1;
		i += n;
	}
	free( edges );
	return sheet;
}

/** The code of the opposite direction of a ring's (Box3D's eight bits each way of a direction folded on a square). */
static uint16_t opposite( uint16_t code )
{
	float x = (float)( code & 0xFF ) * ( 2.0f / 255.0f ) - 1.0f, y = (float)( code >> 8 ) * ( 2.0f / 255.0f ) - 1.0f;
	// Folded over along the diagonals, and through the middle.
	float u = -( 1.0f - b3AbsFloat( y ) ) * ( x >= 0.0f ? 1.0f : -1.0f ), v = -( 1.0f - b3AbsFloat( x ) ) * ( y >= 0.0f ? 1.0f : -1.0f );
	int a = b3ClampInt( (int)( 127.5f * ( u + 1.0f ) + 0.5f ), 0, 255 ), b = b3ClampInt( (int)( 127.5f * ( v + 1.0f ) + 0.5f ), 0, 255 );
	return (uint16_t)( a | b << 8 );
}

/**
 * The mesh of a sheet with its other side: Box3D's triangles stop what comes at their front alone, so each is there twice, the second time
 * the other way about. The tree holds the first ones only; what is behind one of them meets the second, as many on in the list (box3d.patch,
 * b3MeshBackOffset). The two sides know nothing of each other: the second has corners of its own, and each edge that bends out on the
 * one bends in on the other.
 */
static b3MeshData* twoSided( const b3MeshData* m )
{
	const uint8_t* from = (const uint8_t*)m;
	const int* starts = (const int*)( from + m->vertexRingOffset );
	int nv = m->vertexCount, nt = m->triangleCount, ringBytes = starts[nv] - starts[0];
#define UP8( x ) ( ( ( x ) + 7 ) & ~7 )
	int triangleOffset = m->vertexOffset + UP8( 2 * nv * (int)sizeof( b3Vec3 ) ), materialOffset = triangleOffset + UP8( 2 * nt * (int)sizeof( b3MeshTriangle ) );
	int flagsOffset = materialOffset + UP8( 2 * nt ), angleOffset = flagsOffset + UP8( 2 * nt ), vertexFlagOffset = angleOffset + UP8( 6 * nt );
	int ringOffset = vertexFlagOffset + UP8( 2 * nv ), firstRing = ringOffset + UP8( ( 2 * nv + 1 ) * (int)sizeof( int ) ), byteCount = firstRing + UP8( 2 * ringBytes );
#undef UP8
	uint8_t* to = (uint8_t*)b3Alloc( (size_t)byteCount );
	memset( to, 0, (size_t)byteCount );
	memcpy( to, from, (size_t)m->vertexOffset );
	b3MeshData* out = (b3MeshData*)to;
	out->byteCount = byteCount;
	out->vertexCount = 2 * nv, out->triangleCount = 2 * nt;
	out->degenerateCount = B3_TWO_SIDED;
	out->triangleOffset = triangleOffset, out->materialOffset = materialOffset, out->flagsOffset = flagsOffset;
	out->edgeAngleOffset = angleOffset, out->vertexFlagOffset = vertexFlagOffset, out->vertexRingOffset = ringOffset;
	memcpy( to + m->vertexOffset, from + m->vertexOffset, sizeof( b3Vec3 ) * (size_t)nv );
	memcpy( to + m->vertexOffset + sizeof( b3Vec3 ) * (size_t)nv, from + m->vertexOffset, sizeof( b3Vec3 ) * (size_t)nv );
	const b3MeshTriangle* triangles = b3GetMeshTriangles( m );
	const int8_t* angles = b3GetMeshEdgeAngles( m );
	b3MeshTriangle* outTriangles = (b3MeshTriangle*)( to + triangleOffset );
	int8_t* outAngles = (int8_t*)( to + angleOffset );
	for ( int one = 0; one < nt; ++one )
	{
		b3MeshTriangle t = triangles[one];
		const int8_t* a = angles + 3 * one;
		int two = nt + one;
		outTriangles[one] = t;
		outTriangles[two] = (b3MeshTriangle){ nv + t.index1, nv + t.index3, nv + t.index2 };
		for ( int e = 0; e < 3; ++e )
		{
			outAngles[3 * one + e] = a[e];
			outAngles[3 * two + e] = a[2 - e] == B3_BOUNDARY_EDGE_ANGLE ? B3_BOUNDARY_EDGE_ANGLE : (int8_t)-a[2 - e];
			// (A corner some edge of which bends in: Box3D's `b3_concaveVertex`.)
			if ( outAngles[3 * two + e] < 0 && outAngles[3 * two + e] != B3_BOUNDARY_EDGE_ANGLE )
			{
				to[vertexFlagOffset + ( &outTriangles[two].index1 )[e]] |= b3_concaveVertex;
				to[vertexFlagOffset + ( &outTriangles[two].index1 )[e < 2 ? e + 1 : 0]] |= b3_concaveVertex;
			}
		}
	}
	const uint8_t* vertexFlags = b3GetMeshVertexFlags( m );
	int* outStarts = (int*)( to + ringOffset );
	for ( int i = 0; i < nv; ++i )
	{
		to[vertexFlagOffset + i] = vertexFlags[i];
		to[vertexFlagOffset + nv + i] |= vertexFlags[i] & b3_flatVertex;
		int at = starts[i] - starts[0], bytes = starts[i + 1] - starts[i];
		outStarts[i] = firstRing + at;
		outStarts[nv + i] = firstRing + ringBytes + at;
		memcpy( to + firstRing + at, from + starts[i], (size_t)bytes );
		memcpy( to + firstRing + ringBytes + at, from + starts[i], (size_t)bytes );
		// Its edges go the same ways; where the sheet ends, down its side is the other way.
		uint16_t* ring = (uint16_t*)( to + firstRing + ringBytes + at );
		for ( int k = bytes / 2 - ( bytes ? ring[0] : 0 ); k < bytes / 2; ++k )
			ring[k] = opposite( ring[k] );
	}
	outStarts[2 * nv] = firstRing + 2 * ringBytes;
	out->hash = 0;
	out->hash = b3Hash64NonZero( to, byteCount );
	return out;
}

/** Whether the triangles of a closed mesh face inwards: the volume they enclose, signed, is under 0. */
static bool insideOut( const b3MeshData* mesh )
{
	const b3MeshTriangle* triangles = b3GetMeshTriangles( mesh );
	const b3Vec3* points = b3GetMeshVertices( mesh );
	double sum = 0.0;
	for ( int i = 0; i < mesh->triangleCount; ++i )
	{
		// From a corner of the mesh, so that one far from the origin loses nothing by it.
		b3Vec3 a = b3Sub( points[triangles[i].index1], points[0] ), b = b3Sub( points[triangles[i].index2], points[0] ), c = b3Sub( points[triangles[i].index3], points[0] );
		sum += b3Dot( a, b3Cross( b, c ) );
	}
	return sum < 0.0;
}

/** A triangle mesh of `vertexCount` points (x, y, z float32 at `vertices`) and `triangleCount` triangles (three int32
 * corner indices each at `indices`) as the shape of body h. 0 when the mesh could not be made. */
K3 int k3_shape_mesh( int h, const float* vertices, int vertexCount, const int32_t* indices, int triangleCount, float friction, float bounce )
{
	b3MeshDef def = { 0 };
	def.vertices = (b3Vec3*)vertices;
	def.stride = sizeof( b3Vec3 );
	def.indices = (int32_t*)indices;
	def.vertexCount = vertexCount;
	def.triangleCount = triangleCount;
	// What touches the edge between two faces that lie flat, or bend inwards, is not to be stopped by it: a ball over a floor of triangles was
	// thrown off at every one. A model's file has a corner once for each face that is shaded apart: those are one corner here.
	def.identifyEdges = true;
	def.weldVertices = true;
	def.weldTolerance = 1.0e-4f;
	// Where the triangles are much of a size, as those of a terrain, the tree is as good made the quick way.
	float longest = 0.0f, sum = 0.0f;
	for ( int i = 0; i < triangleCount; ++i )
	{
		b3Vec3 a = def.vertices[indices[3 * i]], b = def.vertices[indices[3 * i + 1]], c = def.vertices[indices[3 * i + 2]];
		b3Vec3 size = b3Sub( b3Max( a, b3Max( b, c ) ), b3Min( a, b3Min( b, c ) ) );
		float side = b3MaxFloat( size.x, b3MaxFloat( size.y, size.z ) );
		longest = b3MaxFloat( longest, side );
		sum += side;
	}
	def.useMedianSplit = longest * (float)triangleCount < 4.0f * sum;
	b3MeshData* mesh = b3CreateMesh( &def, NULL, 0 );
	if ( mesh == NULL )
		return 0;
	b3ShapeDef sd = shapeDef( 1.0f, friction, bounce );
	bool sheet = isSheet( mesh );
	// The skin of a solid saved inside out is drawn as any other, and let everything in.
	if ( sheet == false && insideOut( mesh ) )
	{
		b3DestroyMesh( mesh );
		def.clockWiseWinding = true;
		mesh = b3CreateMesh( &def, NULL, 0 );
		if ( mesh == NULL )
			return 0;
	}
	// A sheet (a bowl, a piece of ground) has no inside to say which side of it is the front, and what came at the other side fell through.
	if ( sheet )
	{
		b3MeshData* both = twoSided( mesh );
		b3DestroyMesh( mesh );
		mesh = both;
	}
	b3CreateMeshShape( idOf( h ), &sd, mesh, (b3Vec3){ 1.0f, 1.0f, 1.0f } );
	keep( h, mesh );
	return 1;
}

#include "tiles.h"

/** Body h gets the shape of n by h cells of a tile map from the cell (a0, b0) on, those of ground `ground` (tiles.h): 0 if there are none. */
K3 int k3_shape_tiles( int h, const uint8_t* cells, int wide, int a0, int b0, int n, int deep, int ground, float size, float depth, int flat, float friction, float bounce )
{
	TilePiece piece = { cells, wide, a0, b0, n, deep, ground, size, depth, flat };
	TileRect* rects;
	int count;
	b3MeshData* mesh = tileSkin( &piece, &rects, &count );
	b3ShapeDef sd = shapeDef( 1.0f, friction, bounce );
	sd.updateBodyMass = false;
	if ( mesh != NULL )
	{
		b3CreateMeshShape( idOf( h ), &sd, mesh, (b3Vec3){ 1.0f, 1.0f, 1.0f } );
		keep( h, mesh );
	}
	for ( int i = 0; i < count; ++i )
	{
		b3BoxHull core = tileCore( &piece, rects[i] );
		sd.explosionScale = -coreIn( &piece ); // (box3d.patch b3CoreDepth: what falls stops at the skin, not at the block)
		b3CreateHullShape( idOf( h ), &sd, &core.base );
	}
	free( rects );
	return count;
}

/** The triangles of body h, for tests: 12 floats each into memory of the caller's to free, three corners from the body and Box3D's code of
 * the angle at each side; how many in the scratch buffer. */
K3 float* k3_body_triangles( int h )
{
	scratch[0] = 0.0;
	b3ShapeId all[300]; // (A piece of a map has a block for each two cells at most.)
	int count = b3Body_GetShapes( idOf( h ), all, 300 );
	for ( int k = 0; k < count; ++k )
	{
		if ( b3Shape_GetType( all[k] ) != b3_meshShape )
			continue;
		const b3MeshData* mesh = b3Shape_GetMesh( all[k] ).data;
		const b3Vec3* v = b3GetMeshVertices( mesh );
		const b3MeshTriangle* t = b3GetMeshTriangles( mesh );
		const int8_t* angles = b3GetMeshEdgeAngles( mesh );
		float *out = (float*)malloc( sizeof( float ) * 12 * (size_t)mesh->triangleCount ), *o = out;
		for ( int i = 0; i < mesh->triangleCount; ++i, o += 12 )
		{
			b3Vec3 p[3] = { v[t[i].index1], v[t[i].index2], v[t[i].index3] };
			memcpy( o, p, sizeof( p ) );
			for ( int e = 0; e < 3; ++e )
				o[9 + e] = angles == NULL ? 0.0f : angles[3 * i + e];
		}
		scratch[0] = mesh->triangleCount;
		return out;
	}
	return NULL;
}

// ---- Joints ------------------------------------------------------------------------------------------------------
// The other body (or the world's ground body) is Box3D's A and the joint's own body its B, as the Rapier and box2d
// backends do, so that angles, distances and motors read as the body's own. Frames: a hinge turns about z of its
// frame and a slider moves along x; Kiln's frame takes x to the joint's axis, so a hinge's is turned a quarter about y.

static b3Transform frameOf( const double* f )
{
	return (b3Transform){ { (float)f[0], (float)f[1], (float)f[2] }, unitQuat( (float)f[3], (float)f[4], (float)f[5], (float)f[6] ) };
}

/**
 * A joint between bodies a (the other, -1: none) and b (the joint's own). Kind: 0 fixed, 1 ball, 2 hinge, 3 slider,
 * 4 rope, 5 spring. The scratch buffer holds frame A (anchor x, y, z, quaternion x, y, z, w), frame B, then length,
 * spring hertz and damping ratio. `ground`: a static body of the world for a joint with no other body.
 */
K3 int k3_joint_create( int w, int kind, int a, int b, int ground )
{
	World* world = worlds + w;
	// Over Box3D's own defaults: a base made of zeros says no stiffness either, and the joint then lets what it holds drift away (a bar on a
	// hinge opened its pin by 102 mm in 10 s; until 2026-12-22). As stiff as a step carries, which box3d.patch says (joint.c b3PrepareJoint:
	// 90 Hz at 60 ticks a second, 120 for a slider or a rope), at half Box3D's damping ratio of 2.
	b3JointDef base = b3DefaultWeldJointDef().base;
	base.constraintHertz = 240.0f;
	base.constraintDampingRatio = 1.0f;
	base.bodyIdA = idOf( a >= 0 ? a : ground );
	base.bodyIdB = idOf( b );
	base.localFrameA = frameOf( scratch );
	base.localFrameB = frameOf( scratch + 7 );
	float length = (float)scratch[14], hertz = (float)scratch[15], ratio = (float)scratch[16];
	b3JointId id;
	if ( kind == 0 )
	{
		b3WeldJointDef def = b3DefaultWeldJointDef();
		def.base = base;
		id = b3CreateWeldJoint( world->id, &def );
	}
	else if ( kind == 1 )
	{
		b3SphericalJointDef def = b3DefaultSphericalJointDef();
		def.base = base;
		id = b3CreateSphericalJoint( world->id, &def );
	}
	else if ( kind == 2 )
	{
		// z of the frame along Kiln's axis (x of its frame).
		b3Quat r = { { 0.0f, 0.70710678f, 0.0f }, 0.70710678f };
		base.localFrameA.q = b3MulQuat( base.localFrameA.q, r );
		base.localFrameB.q = b3MulQuat( base.localFrameB.q, r );
		b3RevoluteJointDef def = b3DefaultRevoluteJointDef();
		def.base = base;
		id = b3CreateRevoluteJoint( world->id, &def );
	}
	else if ( kind == 3 )
	{
		b3PrismaticJointDef def = b3DefaultPrismaticJointDef();
		def.base = base;
		id = b3CreatePrismaticJoint( world->id, &def );
	}
	else
	{
		b3DistanceJointDef def = b3DefaultDistanceJointDef();
		def.base = base;
		def.length = length;
		def.enableSpring = true;
		if ( kind == 4 )
		{
			// A rope: no pull until it is taut, then no further.
			def.hertz = 0.0f;
			def.enableLimit = true;
			def.minLength = 0.0f;
			def.maxLength = length;
		}
		else
		{
			def.hertz = hertz;
			def.dampingRatio = ratio;
		}
		id = b3CreateDistanceJoint( world->id, &def );
	}
	if ( world->jointCount == world->jointCap )
	{
		world->jointCap = world->jointCap ? 2 * world->jointCap : 64;
		world->joints = (b3JointId*)realloc( world->joints, sizeof( b3JointId ) * (size_t)world->jointCap );
	}
	world->joints[world->jointCount] = id;
	return ( w << HANDLE_BITS ) | world->jointCount++;
}

static b3JointId jointOf( int j )
{
	return worlds[j >> HANDLE_BITS].joints[j & LOCAL_MASK];
}

K3 void k3_joint_destroy( int j )
{
	b3JointId id = jointOf( j );
	if ( b3Joint_IsValid( id ) )
		b3DestroyJoint( id, true );
}

/** Limits (none when lo >= hi) and a motor (none when power is 0) of a hinge (radians) or slider; any joint is woken. */
K3 void k3_joint_drive( int j, int kind, float lo, float hi, float speed, float power )
{
	b3JointId id = jointOf( j );
	if ( kind == 2 )
	{
		b3RevoluteJoint_EnableLimit( id, lo < hi );
		if ( lo < hi )
			b3RevoluteJoint_SetLimits( id, lo, hi );
		b3RevoluteJoint_EnableMotor( id, power > 0.0f );
		b3RevoluteJoint_SetMotorSpeed( id, speed );
		b3RevoluteJoint_SetMaxMotorTorque( id, power > 0.0f ? power : 0.0f );
	}
	else if ( kind == 3 )
	{
		b3PrismaticJoint_EnableLimit( id, lo < hi );
		if ( lo < hi )
			b3PrismaticJoint_SetLimits( id, lo, hi );
		b3PrismaticJoint_EnableMotor( id, power > 0.0f );
		b3PrismaticJoint_SetMotorSpeed( id, speed );
		b3PrismaticJoint_SetMaxMotorForce( id, power > 0.0f ? power : 0.0f );
	}
	b3Joint_WakeBodies( id );
}

// ---- Saving and restoring a world ----------------------------------------------------------------------------------
// Box3D's own snapshot (src/world_snapshot.c: every set, contact, island and cache, so that a restored world steps
// exactly as the saved one would have) followed by this file's tables. Shape geometry is kept once, in one registry
// for the whole module, which every image refers to.

static b3Recording* keeper;

static void putBytes( uint8_t** p, const void* src, size_t n )
{
	memcpy( *p, src, n );
	*p += n;
}
static void getBytes( const uint8_t** p, void* dst, size_t n )
{
	memcpy( dst, *p, n );
	*p += n;
}

/** The world's image, malloc'd; its size in scratch[0], its address returned (free it with free). */
K3 uint8_t* k3_world_save( int w )
{
	World* world = worlds + w;
	if ( keeper == NULL )
		keeper = b3CreateRecording( 0 );
	b3RecBuffer buf = { 0 };
	int imageSize = b3SerializeWorld( b3GetWorldFromId( world->id ), &buf, keeper );
	int32_t head[8] = { imageSize, world->bodyCount, world->freeBodyCount, world->jointCount, world->count, world->freeCount, 0, 0 };
	size_t size = sizeof( head ) + (size_t)imageSize + sizeof( Body ) * (size_t)world->bodyCount + sizeof( int ) * (size_t)world->freeBodyCount +
				  sizeof( b3JointId ) * (size_t)world->jointCount +
				  ( sizeof( float ) * STRIDE + sizeof( int32_t ) * STRIDE + sizeof( int ) ) * (size_t)world->count +
				  sizeof( int ) * (size_t)world->freeCount;
	uint8_t* out = (uint8_t*)malloc( size );
	uint8_t* p = out;
	putBytes( &p, head, sizeof( head ) );
	putBytes( &p, buf.data, (size_t)imageSize );
	putBytes( &p, world->bodies, sizeof( Body ) * (size_t)world->bodyCount );
	putBytes( &p, world->freeBodies, sizeof( int ) * (size_t)world->freeBodyCount );
	putBytes( &p, world->joints, sizeof( b3JointId ) * (size_t)world->jointCount );
	putBytes( &p, world->data, sizeof( float ) * STRIDE * (size_t)world->count );
	putBytes( &p, world->fixed, sizeof( int32_t ) * STRIDE * (size_t)world->count );
	putBytes( &p, world->handleOf, sizeof( int ) * (size_t)world->count );
	putBytes( &p, world->freeSlots, sizeof( int ) * (size_t)world->freeCount );
	b3Free( buf.data, (size_t)buf.capacity );
	scratch[0] = (double)size;
	return out;
}

/** A new world from an image `k3_world_save` made; -1 when the image does not fit this build. */
K3 int k3_world_restore( const uint8_t* image, int size )
{
	(void)size;
	const uint8_t* p = image;
	int32_t head[8];
	getBytes( &p, head, sizeof( head ) );
	int w = k3_world_create( 0.0f, 0.0f, 0.0f, 1 );
	World* world = worlds + w;
	// Box3D's reader, given the registry's geometry as its slots.
	b3RecReader rdr = { 0 };
	b3GeometryRegistry* reg = &keeper->registry;
	int slotCount = reg->entries.count;
	b3RegistrySlot* slots = (b3RegistrySlot*)malloc( sizeof( b3RegistrySlot ) * (size_t)( slotCount ? slotCount : 1 ) );
	for ( int i = 0; i < slotCount; ++i )
	{
		b3GeometryEntry* e = reg->entries.data + i;
		slots[e->id] = (b3RegistrySlot){ e->kind, e->byteCount, e->bytes };
	}
	rdr.slots = slots;
	rdr.slotCount = slotCount;
	rdr.ok = true;
	bool ok = b3DeserializeIntoShell( p, head[0], b3GetWorldFromId( world->id ), &rdr );
	free( slots );
	if ( !ok )
	{
		k3_world_destroy( w );
		return -1;
	}
	p += head[0];
	world->bodyCount = world->bodyCap = head[1];
	world->freeBodyCount = world->freeBodyCap = head[2];
	world->jointCount = world->jointCap = head[3];
	world->count = world->cap = head[4];
	world->freeCount = world->freeCap = head[5];
	world->bodies = (Body*)malloc( sizeof( Body ) * (size_t)( head[1] ? head[1] : 1 ) );
	world->freeBodies = (int*)malloc( sizeof( int ) * (size_t)( head[2] ? head[2] : 1 ) );
	world->joints = (b3JointId*)malloc( sizeof( b3JointId ) * (size_t)( head[3] ? head[3] : 1 ) );
	world->data = (float*)malloc( sizeof( float ) * STRIDE * (size_t)( head[4] ? head[4] : 1 ) );
	world->fixed = (int32_t*)malloc( sizeof( int32_t ) * STRIDE * (size_t)( head[4] ? head[4] : 1 ) );
	world->handleOf = (int*)malloc( sizeof( int ) * (size_t)( head[4] ? head[4] : 1 ) );
	world->freeSlots = (int*)malloc( sizeof( int ) * (size_t)( head[5] ? head[5] : 1 ) );
	getBytes( &p, world->bodies, sizeof( Body ) * (size_t)head[1] );
	getBytes( &p, world->freeBodies, sizeof( int ) * (size_t)head[2] );
	getBytes( &p, world->joints, sizeof( b3JointId ) * (size_t)head[3] );
	getBytes( &p, world->data, sizeof( float ) * STRIDE * (size_t)head[4] );
	getBytes( &p, world->fixed, sizeof( int32_t ) * STRIDE * (size_t)head[4] );
	getBytes( &p, world->handleOf, sizeof( int ) * (size_t)head[4] );
	getBytes( &p, world->freeSlots, sizeof( int ) * (size_t)head[5] );
	// The same bodies and joints in the new world (its own index), and each body's user data again (a snapshot drops it).
	uint16_t world0 = (uint16_t)( world->id.index1 - 1 );
	for ( int i = 0; i < world->bodyCount; ++i )
	{
		Body* b = world->bodies + i;
		b->id.world0 = world0;
		if ( b->alive )
			b3Body_SetUserData( b->id, (void*)(intptr_t)( i + 1 ) );
	}
	for ( int i = 0; i < world->jointCount; ++i )
		world->joints[i].world0 = world0;
	return w;
}

/** How many constraints each graph colour holds (24; the last ones are the overflow, solved on one thread). */
K3 void k3_world_colors( int w )
{
	b3Counters c = b3World_GetCounters( worlds[w].id );
	for ( int i = 0; i < 24; ++i )
		scratch[i] = c.colorCounts[i];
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
