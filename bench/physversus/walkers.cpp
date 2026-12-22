// Characters of the physics comparison: PhysX's character controller (CCT), which Unity's CharacterController is built on. It is not Unity.
//   walkers SCENE.txt SHAPE(box|capsule) [CONTACT_OFFSET]   prints the foot's middle x y z after every tick, and the deck's x (0 without one)
// The controller moves by what it is told: walking speed, and the fall this program adds up, as a game does.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <vector>
#include "PxPhysicsAPI.h"
using namespace physx;
struct Ride : PxControllerBehaviorCallback // PhysX does not carry a character unless told so; Unity's does not either
{
	PxControllerBehaviorFlags getBehaviorFlags( const PxShape&, const PxActor& ) override { return PxControllerBehaviorFlag::eCCT_CAN_RIDE_ON_OBJECT; }
	PxControllerBehaviorFlags getBehaviorFlags( const PxController& ) override { return PxControllerBehaviorFlags( 0 ); }
	PxControllerBehaviorFlags getBehaviorFlags( const PxObstacle& ) override { return PxControllerBehaviorFlags( 0 ); }
};
int main( int argc, char** argv )
{
	FILE* in = argc > 2 ? fopen( argv[1], "r" ) : nullptr;
	int ticks, nb; float step, slope, start[3];
	if ( !in || fscanf( in, "%d %d %f %f %f %f %f", &ticks, &nb, &step, &slope, start, start + 1, start + 2 ) != 7 ) return 2;
	static PxDefaultAllocator alloc; static PxDefaultErrorCallback err;
	PxFoundation* fnd = PxCreateFoundation( PX_PHYSICS_VERSION, alloc, err );
	PxPhysics* px = PxCreatePhysics( PX_PHYSICS_VERSION, *fnd, PxTolerancesScale() );
	PxSceneDesc d( px->getTolerancesScale() );
	d.gravity = PxVec3( 0, -10, 0 ); d.cpuDispatcher = PxDefaultCpuDispatcherCreate( 0 ); d.filterShader = PxDefaultSimulationFilterShader;
	PxScene* sc = px->createScene( d );
	PxMaterial* m = px->createMaterial( 0.5f, 0.5f, 0 );
	PxRigidDynamic* deck = nullptr; float deckV = 0, deckX = 0; PxVec3 deckAt( 0 );
	for ( int i = 0; i < nb; i++ )
	{
		int kind; float h[3], p[3], turn, v;
		if ( fscanf( in, "%d %f %f %f %f %f %f %f %f", &kind, h, h + 1, h + 2, p, p + 1, p + 2, &turn, &v ) != 9 ) return 2;
		const PxTransform at( PxVec3( p[0], p[1], p[2] ), PxQuat( turn, PxVec3( 0, 0, 1 ) ) ); const PxBoxGeometry g( h[0], h[1], h[2] );
		if ( kind == 0 ) { sc->addActor( *PxCreateStatic( *px, at, g, *m ) ); continue; }
		PxRigidDynamic* b = PxCreateDynamic( *px, at, g, *m, 1 );
		b->setSolverIterationCounts( 6, 1 );
		if ( kind == 2 ) { b->setRigidBodyFlag( PxRigidBodyFlag::eKINEMATIC, true ); deck = b; deckV = v; deckAt = at.p; }
		sc->addActor( *b );
	}
	PxControllerManager* cm = PxCreateControllerManager( *sc );
	Ride ride; PxController* c;
	auto fill = [&]( PxControllerDesc& q ) { q.material = m; q.stepOffset = step; q.slopeLimit = cosf( slope ); q.behaviorCallback = &ride; /* the SDK's own is 0.1; Unity's manual advises a skin width of 10% of the radius: 0.03 */ if ( argc > 3 ) q.contactOffset = (float)atof( argv[3] ); };
	if ( !strcmp( argv[2], "box" ) ) { PxBoxControllerDesc q; q.halfHeight = 0.9f; q.halfSideExtent = q.halfForwardExtent = 0.3f; fill( q ); c = cm->createController( q ); }
	else { PxCapsuleControllerDesc q; q.radius = 0.3f; q.height = 1.2f; fill( q ); c = cm->createController( q ); }
	c->setFootPosition( PxExtendedVec3( start[0], start[1], start[2] ) );
	float fall = 0;
	for ( int t = 0; t < ticks; t++ )
	{
		float vx, vz;
		if ( fscanf( in, "%f %f", &vx, &vz ) != 2 ) return 2;
		const float dt = 1.0f / 60;
		if ( deck ) { deckX += deckV * dt; deck->setKinematicTarget( PxTransform( deckAt + PxVec3( deckX, 0, 0 ) ) ); }
		sc->simulate( dt ); sc->fetchResults( true );
		fall -= 10 * dt;
		const PxControllerCollisionFlags f = c->move( PxVec3( vx * dt, fall * dt, vz * dt ), 0, dt, PxControllerFilters() );
		if ( f & PxControllerCollisionFlag::eCOLLISION_DOWN ) fall = -3; // on the ground a game presses down, or the character hops down slopes: enough for 45 degrees at 3 m/s
		const PxExtendedVec3 p = c->getFootPosition();
		printf( "%.9g %.9g %.9g %.9g\n", p.x, p.y, p.z, deck ? deckAt.x + deckX : 0 );
	}
	return 0;
}
