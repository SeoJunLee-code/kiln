// SPDX-License-Identifier: MIT
// Jolt driver for the 3D backend experiment (docs/EXP-PHYS3D-2026-12-19.ko.md). The same flat C ABI as
// box3d_kiln.c, so the JS harness (bench/physbench/phys3d.ts) drives both. Built with Jolt's
// CROSS_PLATFORM_DETERMINISTIC=ON (see build3d.sh). 1 thread = JobSystemSingleThreaded; K threads =
// JobSystemThreadPool with K - 1 workers plus the calling thread, as Jolt's own samples count them.
#include <Jolt/Jolt.h>
#include <Jolt/RegisterTypes.h>
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Physics/PhysicsSettings.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>

#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define KB_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define KB_EXPORT extern "C"
#endif

JPH_SUPPRESS_WARNINGS
using namespace JPH;

namespace
{
constexpr ObjectLayer NON_MOVING = 0, MOVING = 1, NUM_LAYERS = 2;

class ObjectPairs final : public ObjectLayerPairFilter
{
public:
	bool ShouldCollide( ObjectLayer a, ObjectLayer b ) const override { return a == MOVING || b == MOVING; }
};

class BPLayers final : public BroadPhaseLayerInterface
{
public:
	uint GetNumBroadPhaseLayers() const override { return 2; }
	BroadPhaseLayer GetBroadPhaseLayer( ObjectLayer l ) const override { return BroadPhaseLayer( (BroadPhaseLayer::Type)l ); }
#if defined( JPH_EXTERNAL_PROFILE ) || defined( JPH_PROFILE_ENABLED )
	const char* GetBroadPhaseLayerName( BroadPhaseLayer l ) const override { return l.GetValue() == 0 ? "NON_MOVING" : "MOVING"; }
#endif
};

class ObjectVsBP final : public ObjectVsBroadPhaseLayerFilter
{
public:
	bool ShouldCollide( ObjectLayer a, BroadPhaseLayer b ) const override { return a == MOVING || b.GetValue() == MOVING; }
};

struct State
{
	BPLayers bp;
	ObjectVsBP objVsBp;
	ObjectPairs pairs;
	PhysicsSystem system;
	TempAllocatorImpl* temp = nullptr;
	JobSystem* jobs = nullptr;
	std::vector<BodyID> bodies;
	bool sleep = true;
	bool optimized = false;
};

State* g = nullptr;
bool g_registered = false;
} // namespace

KB_EXPORT int kb_create( int workers, float gx, float gy, float gz, int sleep )
{
	if ( !g_registered )
	{
		RegisterDefaultAllocator();
		Factory::sInstance = new Factory();
		RegisterTypes();
		g_registered = true;
	}
	g = new State();
	g->temp = new TempAllocatorImpl( 256 * 1024 * 1024 );
	if ( workers <= 1 )
		g->jobs = new JobSystemSingleThreaded( cMaxPhysicsJobs );
	else
		g->jobs = new JobSystemThreadPool( cMaxPhysicsJobs, cMaxPhysicsBarriers, workers - 1 );
	const uint maxBodies = 65536, mutexes = 0, maxPairs = 262144, maxContacts = 262144;
	g->system.Init( maxBodies, mutexes, maxPairs, maxContacts, g->bp, g->objVsBp, g->pairs );
	g->system.SetGravity( Vec3( gx, gy, gz ) );
	g->sleep = sleep != 0;
	return 0;
}

// kind: 0 static, 1 kinematic, 2 dynamic. shape: 0 box (half extents hx, hy, hz), 1 sphere (radius hx).
KB_EXPORT int kb_add( int kind, int shape, float hx, float hy, float hz, float px, float py, float pz, float density, float friction )
{
	Ref<ConvexShape> s;
	if ( shape == 1 )
		s = new SphereShape( hx );
	else
		s = new BoxShape( Vec3( hx, hy, hz ) );
	s->SetDensity( density );
	EMotionType motion = kind == 2 ? EMotionType::Dynamic : kind == 1 ? EMotionType::Kinematic : EMotionType::Static;
	BodyCreationSettings bs( s, RVec3( px, py, pz ), Quat::sIdentity(), motion, kind == 0 ? NON_MOVING : MOVING );
	bs.mFriction = friction;
	bs.mRestitution = 0.0f;
	bs.mAllowSleeping = g->sleep;
	BodyID id = g->system.GetBodyInterface().CreateAndAddBody( bs, kind == 0 ? EActivation::DontActivate : EActivation::Activate );
	g->bodies.push_back( id );
	return (int)g->bodies.size() - 1;
}

KB_EXPORT void kb_set_vel( int i, float vx, float vy, float vz )
{
	g->system.GetBodyInterface().SetLinearVelocity( g->bodies[i], Vec3( vx, vy, vz ) );
}

KB_EXPORT void kb_step( float dt, int substeps )
{
	if ( !g->optimized )
	{
		// Jolt's advice after adding many bodies at once; done before the first (untimed) step.
		g->system.OptimizeBroadPhase();
		g->optimized = true;
	}
	g->system.Update( dt, substeps < 1 ? 1 : substeps, g->temp, g->jobs );
}

KB_EXPORT int kb_count( void )
{
	return (int)g->bodies.size();
}

KB_EXPORT void kb_read( float* out )
{
	const BodyInterface& bi = g->system.GetBodyInterfaceNoLock();
	for ( size_t i = 0; i < g->bodies.size(); ++i )
	{
		RVec3 p;
		Quat q;
		bi.GetPositionAndRotation( g->bodies[i], p, q );
		float* o = out + 7 * i;
		o[0] = (float)p.GetX(), o[1] = (float)p.GetY(), o[2] = (float)p.GetZ();
		o[3] = q.GetX(), o[4] = q.GetY(), o[5] = q.GetZ(), o[6] = q.GetW();
	}
}

KB_EXPORT int kb_awake( void )
{
	const BodyInterface& bi = g->system.GetBodyInterfaceNoLock();
	int n = 0;
	for ( BodyID id : g->bodies )
		n += bi.IsActive( id ) ? 1 : 0;
	return n;
}

KB_EXPORT void kb_destroy( void )
{
	if ( !g )
		return;
	BodyInterface& bi = g->system.GetBodyInterface();
	for ( BodyID id : g->bodies )
	{
		bi.RemoveBody( id );
		bi.DestroyBody( id );
	}
	delete g->jobs;
	delete g->temp;
	delete g;
	g = nullptr;
}

#ifndef KB_BUILD
#define KB_BUILD "jolt (unlabelled build)"
#endif
KB_EXPORT const char* kb_build( void )
{
	return KB_BUILD;
}
