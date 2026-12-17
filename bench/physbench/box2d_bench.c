// Native Box2D v3 harness for bench/physbench. Spec: SCENES.md.
// Built by setup.sh against the unmodified Box2D library (.deps/box2d-build/src/libbox2d.a) and
// Box2D's own shared/benchmarks.c, so named scenes use Box2D's exact Create*/Step* functions.
//
// usage: box2d_bench --scene NAME [--base B] [--envs N] [--steps S] [--warm W] [--json]
//   NAME: large_pyramid (with --base B: our parametric copy of CreateLargePyramid),
//         small (pyramid base 10, sleep off), or any Box2D benchmark name below.
// Output (one JSON line): per-step ms after warm-up, bodies, FNV-1a 64 hash of float32 x,y,c,s of
// every body in body-slot order (= creation order when no body was destroyed).

#define _POSIX_C_SOURCE 199309L

#include "benchmarks.h"

#include "box2d/box2d.h"
#include "box2d/constants.h"
#include "box2d/math_functions.h"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef b2Capacity CapacityFcn( void );
typedef void CreateFcn( b2WorldId worldId );
typedef float StepFcn( b2WorldId worldId, int stepCount );

typedef struct Scene
{
	const char* name;
	CapacityFcn* capacityFcn;
	CreateFcn* createFcn;
	StepFcn* stepFcn;
	int totalStepCount;
} Scene;

// Same table as benchmark/main.c:157-167 (physics scenes only)
static const Scene g_scenes[] = {
	{ "compounds", GetCompoundsCapacity, CreateCompounds, NULL, 500 },
	{ "joint_grid", GetJointGridCapacity, CreateJointGrid, NULL, 500 },
	{ "junkyard", GetJunkyardCapacity, CreateJunkyard, StepJunkyard, 800 },
	{ "large_pyramid", GetLargePyramidCapacity, CreateLargePyramid, NULL, 500 },
	{ "many_pyramids", GetManyPyramidsCapacity, CreateManyPyramids, NULL, 200 },
	{ "rain", GetRainCapacity, CreateRain, StepRain, 1000 },
	{ "smash", GetSmashCapacity, CreateSmash, NULL, 300 },
	{ "spinner", GetSpinnerCapacity, CreateSpinner, StepSpinner, 500 },
	{ "tumbler", GetTumblerCapacity, CreateTumbler, NULL, 750 },
	{ "washer", GetWasherCapacity, CreateWasher, NULL, 500 },
	{ "sleep", GetSleepCapacity, CreateSleep, StepSleep, 300 },
};

static double NowMs( void )
{
	struct timespec ts;
	clock_gettime( CLOCK_MONOTONIC, &ts );
	return (double)ts.tv_sec * 1000.0 + (double)ts.tv_nsec / 1.0e6;
}

// Parametric copy of CreateLargePyramid (shared/benchmarks.c:116-158) with a variable base.
static int g_base = 100;
static void CreatePyramidBase( b2WorldId worldId )
{
	b2World_EnableSleeping( worldId, false );
	int baseCount = g_base;
	{
		b2BodyDef bodyDef = b2DefaultBodyDef();
		bodyDef.position = (b2Pos){ 0.0f, -1.0f };
		b2BodyId groundId = b2CreateBody( worldId, &bodyDef );
		b2Polygon box = b2MakeBox( 100.0f, 1.0f );
		b2ShapeDef shapeDef = b2DefaultShapeDef();
		b2CreatePolygonShape( groundId, &shapeDef, &box );
	}
	b2BodyDef bodyDef = b2DefaultBodyDef();
	bodyDef.type = b2_dynamicBody;
	b2ShapeDef shapeDef = b2DefaultShapeDef();
	shapeDef.density = 1.0f;
	float a = 0.5f;
	b2Polygon box = b2MakeSquare( a );
	float shift = 1.0f * a;
	for ( int i = 0; i < baseCount; ++i )
	{
		float y = ( 2.0f * i + 1.0f ) * shift;
		for ( int j = i; j < baseCount; ++j )
		{
			float x = ( i + 1.0f ) * shift + 2.0f * ( j - i ) * shift - a * baseCount;
			bodyDef.position = (b2Pos){ x, y };
			b2BodyId bodyId = b2CreateBody( worldId, &bodyDef );
			b2CreatePolygonShape( bodyId, &shapeDef, &box );
		}
	}
}

static uint64_t Fnv( uint64_t h, const void* data, size_t n )
{
	const unsigned char* p = (const unsigned char*)data;
	for ( size_t i = 0; i < n; ++i )
	{
		h ^= p[i];
		h *= 0x100000001b3ull;
	}
	return h;
}

// Walk body slots 1..count. Slot generations start at 1 and grow by one per re-creation, so probe.
static uint64_t HashWorld( b2WorldId worldId, uint64_t h, int* bodyCountOut )
{
	b2Counters counters = b2World_GetCounters( worldId );
	int remaining = counters.bodyCount;
	*bodyCountOut = counters.bodyCount;
	uint16_t world0 = (uint16_t)( worldId.index1 - 1 );
	for ( int index1 = 1; remaining > 0 && index1 < 100000000; ++index1 )
	{
		for ( int gen = 1; gen < 4096; ++gen )
		{
			b2BodyId id = { index1, world0, (uint16_t)gen };
			if ( b2Body_IsValid( id ) )
			{
				b2Pos p = b2Body_GetPosition( id );
				b2Rot q = b2Body_GetRotation( id );
				float v[4] = { (float)p.x, (float)p.y, q.c, q.s };
				h = Fnv( h, v, sizeof( v ) );
				remaining -= 1;
				break;
			}
		}
	}
	return h;
}

int main( int argc, char** argv )
{
	const char* sceneName = "large_pyramid";
	int base = -1, envs = 1, steps = -1, warm = 1;
	for ( int i = 1; i < argc; ++i )
	{
		const char* a = argv[i];
		const char* v = i + 1 < argc ? argv[i + 1] : "";
		if ( strcmp( a, "--scene" ) == 0 ) { sceneName = v; ++i; }
		else if ( strcmp( a, "--base" ) == 0 ) { base = atoi( v ); ++i; }
		else if ( strcmp( a, "--envs" ) == 0 ) { envs = atoi( v ); ++i; }
		else if ( strcmp( a, "--steps" ) == 0 ) { steps = atoi( v ); ++i; }
		else if ( strcmp( a, "--warm" ) == 0 ) { warm = atoi( v ); ++i; }
		else if ( strcmp( a, "--json" ) == 0 ) { }
		else { fprintf( stderr, "unknown option %s\n", a ); return 2; }
	}

	Scene scene = { 0 };
	if ( strcmp( sceneName, "small" ) == 0 )
	{
		g_base = 10;
		scene = (Scene){ "small", NULL, CreatePyramidBase, NULL, 500 };
		if ( base < 0 ) base = 10;
	}
	else if ( strcmp( sceneName, "large_pyramid" ) == 0 && base > 0 )
	{
		g_base = base;
		scene = (Scene){ "large_pyramid", NULL, CreatePyramidBase, NULL, 500 };
	}
	else
	{
		int found = 0;
		for ( size_t i = 0; i < sizeof( g_scenes ) / sizeof( g_scenes[0] ); ++i )
		{
			if ( strcmp( g_scenes[i].name, sceneName ) == 0 )
			{
				scene = g_scenes[i];
				found = 1;
			}
		}
		if ( !found ) { fprintf( stderr, "unknown scene %s\n", sceneName ); return 2; }
		if ( strcmp( sceneName, "large_pyramid" ) == 0 ) base = 100;
	}
	if ( envs > 1 && scene.stepFcn != NULL )
	{
		fprintf( stderr, "--envs needs a scene without global step state\n" );
		return 2;
	}
	if ( envs > B2_MAX_WORLDS ) { fprintf( stderr, "envs %d > B2_MAX_WORLDS %d\n", envs, B2_MAX_WORLDS ); return 2; }
	if ( steps < 0 ) steps = scene.totalStepCount;
	if ( warm >= steps ) warm = steps - 1;

	b2WorldId* worlds = malloc( sizeof( b2WorldId ) * (size_t)envs );
	for ( int e = 0; e < envs; ++e )
	{
		b2WorldDef worldDef = b2DefaultWorldDef();
		worldDef.enableContinuous = true; // main.c:219,369
		worldDef.workerCount = 1;		  // single thread, no task callbacks
		if ( scene.capacityFcn != NULL )
		{
			worldDef.capacity = scene.capacityFcn();
		}
		worlds[e] = b2CreateWorld( &worldDef );
		scene.createFcn( worlds[e] );
	}

	const float timeStep = 1.0f / 60.0f; // main.c:389
	const int subStepCount = 4;			 // main.c:390
	int timed = steps - warm;
	double* stepMs = malloc( sizeof( double ) * (size_t)( timed > 0 ? timed : 1 ) );
	double totalMs = 0.0;
	for ( int s = 0; s < steps; ++s )
	{
		double t0 = NowMs();
		for ( int e = 0; e < envs; ++e )
		{
			if ( scene.stepFcn != NULL )
			{
				scene.stepFcn( worlds[e], s );
			}
			b2World_Step( worlds[e], timeStep, subStepCount );
		}
		double dt = NowMs() - t0;
		if ( s >= warm )
		{
			stepMs[s - warm] = dt;
			totalMs += dt;
		}
	}

	uint64_t h = 0xcbf29ce484222325ull;
	int bodies = 0;
	for ( int e = 0; e < envs; ++e )
	{
		int n = 0;
		h = HashWorld( worlds[e], h, &n );
		bodies += n;
	}

	printf( "{\"engine\":\"box2d-native\",\"scene\":\"%s\",\"base\":%d,\"envs\":%d,\"steps\":%d,\"warm\":%d,\"bodies\":%d,", sceneName,
			base, envs, steps, warm, bodies );
	printf( "\"totalMs\":%.6f,\"msPerStep\":%.6f,\"envStepsPerSec\":%.3f,\"hash\":\"%016llx\",", totalMs,
			timed > 0 ? totalMs / timed : 0.0, totalMs > 0 ? (double)envs * timed / ( totalMs / 1000.0 ) : 0.0,
			(unsigned long long)h );
	printf( "\"avx2\":%s,\"maxWorlds\":%d,\"stepMs\":[", b2IsAVX2Available() ? "true" : "false", B2_MAX_WORLDS );
	for ( int i = 0; i < timed; ++i )
	{
		printf( i ? ",%.4f" : "%.4f", stepMs[i] );
	}
	printf( "]}\n" );

	for ( int e = 0; e < envs; ++e )
	{
		b2DestroyWorld( worlds[e] );
	}
	free( worlds );
	free( stepMs );
	return 0;
}
