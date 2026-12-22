// PhysX driver of the physics comparison (public SDK, CPU only). This is PhysX, the engine under Unity's 3D physics. It is not Unity.
//   physx SCENE.txt SOLVER(pgs|tgs) POSITION_ITERATIONS VELOCITY_ITERATIONS SUBSTEPS ARTICULATE(0|1|2: and its hinges without friction) [THREADS]
// THREADS given: prints the milliseconds of every tick on one line, how many bodies were awake after it on the next, then the last state. 1 is the calling thread, more are workers beside it.
// Reads scenes.ts `plain`, prints the 13 numbers of each dynamic body after every tick, a line a tick.
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include "PxPhysicsAPI.h"
using namespace physx;

struct B { int dyn, ball; float h[3], p[3], turn, density, e, v[3]; int ccd, axis; float lo, hi, speed; };
struct H { int a, b, kind; float p[3], limit, speed, torque, length, stiff; }; // kind: 0 pin about z, 1 ball, 2 rope, 3 spring
static PxFilterFlags filter( PxFilterObjectAttributes a0, PxFilterData d0, PxFilterObjectAttributes a1, PxFilterData d1, PxPairFlags& flags, const void* c, PxU32 n )
{
	PxFilterFlags f = PxDefaultSimulationFilterShader( a0, d0, a1, d1, flags, c, n );
	flags |= PxPairFlag::eDETECT_CCD_CONTACT; // sweeps only for bodies that ask for it
	return f;
}
int main( int argc, char** argv )
{
	if ( argc < 7 ) return 2;
	FILE* in = fopen( argv[1], "r" );
	if ( !in ) return 2;
	int ticks, every, nb, nh; float mu;
	if ( fscanf( in, "%d %d %f %d %d", &ticks, &every, &mu, &nb, &nh ) != 5 ) return 2;
	std::vector<B> bs( nb ); std::vector<H> hs( nh );
	for ( B& b : bs )
		if ( fscanf( in, "%d %d %f %f %f %f %f %f %f %f %f %f %f %f %d %d %f %f %f", &b.dyn, &b.ball, b.h, b.h + 1, b.h + 2, b.p, b.p + 1, b.p + 2, &b.turn, &b.density, &b.e, b.v, b.v + 1, b.v + 2, &b.ccd, &b.axis, &b.lo, &b.hi, &b.speed ) != 19 ) return 2;
	for ( H& h : hs )
		if ( fscanf( in, "%d %d %f %f %f %f %f %f %d %f %f", &h.a, &h.b, h.p, h.p + 1, h.p + 2, &h.limit, &h.speed, &h.torque, &h.kind, &h.length, &h.stiff ) != 11 ) return 2;
	const bool tgs = !strcmp( argv[2], "tgs" ), artic = atoi( argv[6] ) && nh;
	const PxU32 pos = atoi( argv[3] ), vel = atoi( argv[4] );
	const int sub = atoi( argv[5] ), threads = argc > 7 ? atoi( argv[7] ) : 0;

	static PxDefaultAllocator alloc; static PxDefaultErrorCallback err;
	PxFoundation* fnd = PxCreateFoundation( PX_PHYSICS_VERSION, alloc, err );
	PxPhysics* px = PxCreatePhysics( PX_PHYSICS_VERSION, *fnd, PxTolerancesScale() );
	PxInitExtensions( *px, nullptr );
	PxSceneDesc d( px->getTolerancesScale() ); // everything not set below is the SDK's default
	d.gravity = PxVec3( 0, -10, 0 );
	d.cpuDispatcher = PxDefaultCpuDispatcherCreate( getenv( "PHYSX_WORKERS" ) ? atoi( getenv( "PHYSX_WORKERS" ) ) : threads > 1 ? threads : 0 );
	bool ccd = false; // the SDK leaves it off: it costs time, so only a scene with a body that asks for it pays
	for ( const B& b : bs ) ccd |= b.ccd != 0;
	d.filterShader = ccd ? filter : PxDefaultSimulationFilterShader;
	// For trying what suits PhysX best: PHYSX_BROAD=sap|abp|pabp, PHYSX_WORKERS=N. Unset: the SDK's own.
	if ( const char* b = getenv( "PHYSX_BROAD" ) ) d.broadPhaseType = !strcmp( b, "sap" ) ? PxBroadPhaseType::eSAP : !strcmp( b, "abp" ) ? PxBroadPhaseType::eABP : PxBroadPhaseType::ePABP;
	d.solverType = tgs ? PxSolverType::eTGS : PxSolverType::ePGS;
	if ( ccd ) d.flags |= PxSceneFlag::eENABLE_CCD;
	PxScene* sc = px->createScene( d );

	std::vector<PxRigidActor*> as( nb, nullptr );
	PxArticulationReducedCoordinate* art = artic ? px->createArticulationReducedCoordinate() : nullptr;
	if ( art ) { art->setSolverIterationCounts( pos, vel ); art->setArticulationFlag( PxArticulationFlag::eFIX_BASE, true ); }
	PxArticulationLink* root = art ? art->createLink( nullptr, PxTransform( PxIdentity ) ) : nullptr;
	if ( root ) PxRigidBodyExt::setMassAndUpdateInertia( *root, 1.0f );
	std::vector<PxTransform> pose( nb );
	for ( int i = 0; i < nb; i++ )
	{
		const B& b = bs[i];
		pose[i] = PxTransform( PxVec3( b.p[0], b.p[1], b.p[2] ), PxQuat( b.turn, PxVec3( 0, 0, 1 ) ) );
		PxMaterial* m = px->createMaterial( mu, mu, b.e );
		PxShape* s = b.ball ? px->createShape( PxSphereGeometry( b.h[0] ), *m, true ) : px->createShape( PxBoxGeometry( b.h[0], b.h[1], b.h[2] ), *m, true );
		const H* h = nullptr;
		for ( const H& x : hs ) if ( x.a == i ) h = &x;
		if ( !b.dyn ) as[i] = px->createRigidStatic( pose[i] );
		else if ( art )
		{
			PxArticulationLink* up = h->b < 0 ? root : as[h->b]->is<PxArticulationLink>();
			PxArticulationLink* l = art->createLink( up, pose[i] );
			const PxTransform at( PxVec3( h->p[0], h->p[1], h->p[2] ), PxQuat( -PxHalfPi, PxVec3( 0, 1, 0 ) ) ); // x onto z
			PxArticulationJointReducedCoordinate* j = l->getInboundJoint();
			j->setJointType( PxArticulationJointType::eREVOLUTE );
			j->setMotion( PxArticulationAxis::eTWIST, PxArticulationMotion::eFREE );
			j->setParentPose( ( h->b < 0 ? PxTransform( PxIdentity ) : pose[h->b] ).transformInv( at ) );
			if ( atoi( argv[6] ) == 2 ) j->setFrictionCoefficient( 0 ); // a free hinge, as the scenes say; the SDK's default is 0.05
			j->setChildPose( pose[i].transformInv( at ) );
			as[i] = l;
		}
		else as[i] = px->createRigidDynamic( pose[i] );
		as[i]->attachShape( *s );
		if ( !b.dyn ) { sc->addActor( *as[i] ); continue; }
		PxRigidBody* r = as[i]->is<PxRigidBody>();
		PxRigidBodyExt::updateMassAndInertia( *r, b.density );
		r->setAngularDamping( 0 ); // the scenes have none (PhysX's own default is 0.05)
		r->setLinearDamping( 0 );
		if ( b.dyn == 2 ) r->setRigidBodyFlag( PxRigidBodyFlag::eKINEMATIC, true );
		if ( b.ccd ) r->setRigidBodyFlag( PxRigidBodyFlag::eENABLE_CCD, true );
		if ( art ) continue;
		PxRigidDynamic* y = as[i]->is<PxRigidDynamic>();
		y->setSolverIterationCounts( pos, vel );
		sc->addActor( *y );
		if ( b.dyn == 1 ) y->setLinearVelocity( PxVec3( b.v[0], b.v[1], b.v[2] ) );
	}
	if ( art ) sc->addArticulation( *art );
	else for ( const H& h : hs )
	{
		const PxTransform at( PxVec3( h.p[0], h.p[1], h.p[2] ), PxQuat( -PxHalfPi, PxVec3( 0, 1, 0 ) ) );
		if ( h.kind > 1 ) // Unity's Spring Joint is this one
		{
			PxDistanceJoint* j = PxDistanceJointCreate( *px, as[h.b], PxTransform( PxIdentity ), as[h.a], PxTransform( PxIdentity ) );
			j->setMaxDistance( h.length );
			if ( h.kind == 3 ) { j->setMinDistance( h.length ); j->setDistanceJointFlag( PxDistanceJointFlag::eMIN_DISTANCE_ENABLED, true ); j->setStiffness( h.stiff ); j->setDamping( 0 ); j->setDistanceJointFlag( PxDistanceJointFlag::eSPRING_ENABLED, true ); }
			else j->setDistanceJointFlag( PxDistanceJointFlag::eMIN_DISTANCE_ENABLED, false );
			j->setTolerance( 0 );
			j->setConstraintFlag( PxConstraintFlag::eCOLLISION_ENABLED, false );
			continue;
		}
		if ( h.kind )
		{
			PxSphericalJointCreate( *px, h.b < 0 ? nullptr : as[h.b], h.b < 0 ? at : pose[h.b].transformInv( at ), as[h.a], pose[h.a].transformInv( at ) );
			continue;
		}
		PxRevoluteJoint* j = PxRevoluteJointCreate( *px, h.b < 0 ? nullptr : as[h.b], h.b < 0 ? at : pose[h.b].transformInv( at ), as[h.a], pose[h.a].transformInv( at ) );
		if ( h.limit ) { j->setLimit( PxJointAngularLimitPair( -h.limit, h.limit ) ); j->setRevoluteJointFlag( PxRevoluteJointFlag::eLIMIT_ENABLED, true ); }
		if ( h.torque )
		{
			j->setConstraintFlag( PxConstraintFlag::eDRIVE_LIMITS_ARE_FORCES, true ); // a torque, not an impulse a step
			j->setDriveForceLimit( h.torque ); j->setDriveVelocity( h.speed ); j->setRevoluteJointFlag( PxRevoluteJointFlag::eDRIVE_ENABLED, true );
		}
	}
	std::vector<PxTransform> seen( nb );
	std::vector<int> awake;
	for ( int t = 0; t < ticks; t++ )
	{
		const auto t0 = std::chrono::steady_clock::now();
		for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn == 2 )
		{
			B& b = bs[i]; // turns at an end, as Kiln's `pace` does: looked at once a tick, before it moves
			if ( b.p[b.axis] >= b.hi - 1e-5f ) b.v[b.axis] = -b.speed;
			else if ( b.p[b.axis] <= b.lo + 1e-5f ) b.v[b.axis] = b.speed;
		}
		for ( int k = 0; k < sub; k++ )
		{
			for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn == 2 )
			{
				B& b = bs[i];
				b.p[b.axis] += b.v[b.axis] / 60.0f / sub;
				as[i]->is<PxRigidDynamic>()->setKinematicTarget( PxTransform( PxVec3( b.p[0], b.p[1], b.p[2] ) ) );
			}
 sc->simulate( 1.0f / 60.0f / sub ); sc->fetchResults( true ); }
		if ( threads )
		{
			for ( int i = 0; i < nb; i++ ) seen[i] = as[i]->getGlobalPose(); // a game reads them too, as Kiln's tick does
			printf( "%.6g ", std::chrono::duration<double, std::milli>( std::chrono::steady_clock::now() - t0 ).count() );
			int n = 0;
			for ( PxRigidActor* a : as ) if ( PxRigidDynamic* y = a->is<PxRigidDynamic>() ) n += !y->isSleeping();
			awake.push_back( n );
			if ( t < ticks - 1 ) continue;
			printf( "\n" );
			for ( int k : awake ) printf( "%d ", k );
			printf( "\n" );
		}
		if ( !threads && ( t + 1 ) % every ) continue;
		for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn )
		{
			const PxTransform p = as[i]->getGlobalPose(); const PxRigidBody* r = as[i]->is<PxRigidBody>();
			const PxVec3 v = r->getLinearVelocity(), w = r->getAngularVelocity();
			printf( "%.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g ", p.p.x, p.p.y, p.p.z, p.q.x, p.q.y, p.q.z, p.q.w, v.x, v.y, v.z, w.x, w.y, w.z );
		}
		printf( "\n" );
	}
	return 0;
}
