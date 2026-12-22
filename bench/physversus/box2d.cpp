// The 2D opponents of the physics comparison: Box2D 2.4 (built with -DV2), for Unity's Rigidbody 2D, and Box2D 3, for the
// low-level 2D API of Unity 6.3. These are the engines under Unity's 2D physics. They are not Unity.
//   box2d2 SCENE.txt VELOCITY_ITERATIONS POSITION_ITERATIONS STEPS_A_TICK SKIN_MM [THREADS]
// SKIN_MM: Box2D 2.4 keeps polygons about 15 mm apart (each has a skin of 10 mm, less the 5 mm it lets them overlap), so crates that
// touch at the start push each other off. 7.5 makes each box smaller by that much on every side, its mass kept: they then rest where drawn.
//   box2d3 SCENE.txt SUBSTEPS [THREADS]
// Reads and prints what physx.cpp does (z and the turns about x and y are 0). A body weighs what its 3D shape does, as in Kiln.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>
#ifdef V2
#include "box2d/box2d.h"
typedef b2Body* Body;
#else
#include "box2d/box2d.h"
typedef b2BodyId Body;
#endif
struct B { int dyn, ball; float h[3], p[3], turn, density, e, v[3]; int ccd, axis; float lo, hi, speed; };
struct H { int a, b, kind; float p[3], limit, speed, torque, length, stiff; }; // kind: 0 pin, 1 ball (a pin here), 2 rope, 3 spring

int main( int argc, char** argv )
{
#ifdef V2
	const int fixed = 6;
#else
	const int fixed = 3;
#endif
	FILE* in = argc >= fixed ? fopen( argv[1], "r" ) : nullptr;
	int ticks, every, nb, nh; float mu;
	if ( !in || fscanf( in, "%d %d %f %d %d", &ticks, &every, &mu, &nb, &nh ) != 5 ) return 2;
	std::vector<B> bs( nb ); std::vector<H> hs( nh );
	for ( B& b : bs )
		if ( fscanf( in, "%d %d %f %f %f %f %f %f %f %f %f %f %f %f %d %d %f %f %f", &b.dyn, &b.ball, b.h, b.h + 1, b.h + 2, b.p, b.p + 1, b.p + 2, &b.turn, &b.density, &b.e, b.v, b.v + 1, b.v + 2, &b.ccd, &b.axis, &b.lo, &b.hi, &b.speed ) != 19 ) return 2;
	for ( H& h : hs )
		if ( fscanf( in, "%d %d %f %f %f %f %f %f %d %f %f", &h.a, &h.b, h.p, h.p + 1, h.p + 2, &h.limit, &h.speed, &h.torque, &h.kind, &h.length, &h.stiff ) != 11 ) return 2;
	const int threads = argc > fixed ? atoi( argv[fixed] ) : 0;
	std::vector<Body> as( nb );
	const float dt = 1.0f / 60.0f;
#ifdef V2
	const int vi = atoi( argv[2] ), pi = atoi( argv[3] ), sub = atoi( argv[4] ); const float skin = (float)atof( argv[5] ) / 1000;
	b2World world( b2Vec2( 0, -10 ) );
	bool ccd = false; // Unity's Rigidbody 2D is Discrete unless asked; Box2D's own default sweeps every body, one after another, which takes most of the time of a big heap
	for ( const B& b : bs ) ccd |= b.ccd != 0;
	world.SetContinuousPhysics( ccd );
#else
	const int sub = atoi( argv[2] );
	b2WorldDef wd = b2DefaultWorldDef(); wd.gravity = { 0, -10 }; wd.workerCount = threads > 1 ? threads : 1; // v3.2 brings its own scheduler
	b2WorldId world = b2CreateWorld( &wd );
#endif
	for ( int i = 0; i < nb; i++ )
	{
		const B& b = bs[i];
		const float rho = b.ball ? b.density * 4.0f / 3.0f * b.h[0] : b.density * 2 * b.h[2]; // the 3D mass over the 2D area
#ifdef V2
		b2BodyDef d; d.type = b.dyn == 1 ? b2_dynamicBody : b.dyn == 2 ? b2_kinematicBody : b2_staticBody;
		d.position.Set( b.p[0], b.p[1] ); d.angle = b.turn; d.linearVelocity.Set( b.v[0], b.v[1] ); d.bullet = b.ccd;
		as[i] = world.CreateBody( &d );
		b2PolygonShape box; b2CircleShape ball; box.SetAsBox( b.h[0] - skin, b.h[1] - skin ); ball.m_radius = b.h[0];
		b2FixtureDef f; f.shape = b.ball ? (b2Shape*)&ball : &box; f.density = b.ball ? rho : rho * b.h[0] * b.h[1] / ( ( b.h[0] - skin ) * ( b.h[1] - skin ) ); f.friction = mu; f.restitution = b.e;
		as[i]->CreateFixture( &f );
#else
		b2BodyDef d = b2DefaultBodyDef(); d.type = b.dyn == 1 ? b2_dynamicBody : b.dyn == 2 ? b2_kinematicBody : b2_staticBody;
		d.position = { b.p[0], b.p[1] }; d.rotation = { cosf( b.turn ), sinf( b.turn ) }; /* b2MakeRot is an approximation, off by enough to tilt a slope */ d.linearVelocity = { b.v[0], b.v[1] }; d.isBullet = b.ccd;
		as[i] = b2CreateBody( world, &d );
		b2ShapeDef s = b2DefaultShapeDef(); s.density = rho; s.material.friction = mu; s.material.restitution = b.e;
		if ( b.ball ) { b2Circle c = { { 0, 0 }, b.h[0] }; b2CreateCircleShape( as[i], &s, &c ); }
		else { b2Polygon p = b2MakeBox( b.h[0], b.h[1] ); b2CreatePolygonShape( as[i], &s, &p ); }
#endif
	}
#ifdef V2
	b2BodyDef gd; Body ground = world.CreateBody( &gd );
#else
	b2BodyDef gd = b2DefaultBodyDef(); Body ground = b2CreateBody( world, &gd );
#endif
	for ( const H& h : hs )
	{
		Body up = h.b < 0 ? ground : as[h.b];
		if ( h.kind > 1 )
		{
#ifdef V2
			b2DistanceJointDef d; d.bodyA = up; d.bodyB = as[h.a]; d.length = d.maxLength = h.length;
			if ( h.kind == 2 ) d.minLength = 0; else { d.minLength = 0; d.maxLength = b2_maxFloat; d.stiffness = h.stiff; }
			world.CreateJoint( &d );
#else
			b2DistanceJointDef d = b2DefaultDistanceJointDef(); d.base.bodyIdA = up; d.base.bodyIdB = as[h.a]; d.length = h.length; d.enableSpring = true;
			const float ma = b2Body_GetMass( up ), mb = b2Body_GetMass( as[h.a] ), w = ( ma > 0 ? 1 / ma : 0 ) + ( mb > 0 ? 1 / mb : 0 );
			if ( h.kind == 2 ) { d.hertz = 0; d.enableLimit = true; d.minLength = 0; d.maxLength = h.length; }
			else { d.hertz = sqrtf( h.stiff * w ) / 6.2831853f; d.dampingRatio = 0; }
			b2CreateDistanceJoint( world, &d );
#endif
			continue;
		}
#ifdef V2
		b2RevoluteJointDef d; d.Initialize( up, as[h.a], b2Vec2( h.p[0], h.p[1] ) );
		if ( h.limit ) { d.enableLimit = true; d.lowerAngle = -h.limit; d.upperAngle = h.limit; }
		if ( h.torque ) { d.enableMotor = true; d.motorSpeed = h.speed; d.maxMotorTorque = h.torque; }
		world.CreateJoint( &d );
#else
		b2RevoluteJointDef d = b2DefaultRevoluteJointDef(); d.base.bodyIdA = up; d.base.bodyIdB = as[h.a];
		d.base.localFrameA.p = b2Body_GetLocalPoint( up, { h.p[0], h.p[1] } ); d.base.localFrameB.p = b2Body_GetLocalPoint( as[h.a], { h.p[0], h.p[1] } );
		d.base.localFrameA.q = b2InvMulRot( b2Body_GetRotation( up ), b2Rot_identity ); d.base.localFrameB.q = b2InvMulRot( b2Body_GetRotation( as[h.a] ), b2Rot_identity );
		if ( h.limit ) { d.enableLimit = true; d.lowerAngle = -h.limit; d.upperAngle = h.limit; }
		if ( h.torque ) { d.enableMotor = true; d.motorSpeed = h.speed; d.maxMotorTorque = h.torque; }
		b2CreateRevoluteJoint( world, &d );
#endif
	}
	std::vector<int> awake; float sum = 0;
	for ( int t = 0; t < ticks; t++ )
	{
		const auto t0 = std::chrono::steady_clock::now();
		for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn == 2 )
		{
			B& b = bs[i]; // as physx.cpp and Kiln's `pace`: looked at once a tick
			if ( b.p[b.axis] >= b.hi - 1e-5f ) b.v[b.axis] = -b.speed;
			else if ( b.p[b.axis] <= b.lo + 1e-5f ) b.v[b.axis] = b.speed;
			b.p[b.axis] += b.v[b.axis] * dt;
#ifdef V2
			as[i]->SetLinearVelocity( b2Vec2( b.v[0], b.v[1] ) );
#else
			b2Body_SetLinearVelocity( as[i], { b.v[0], b.v[1] } );
#endif
		}
#ifdef V2
		for ( int k = 0; k < sub; k++ ) world.Step( dt / sub, vi, pi );
#else
		b2World_Step( world, dt, sub );
#endif
		int up = 0;
		if ( threads )
		{
			for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn )
#ifdef V2
				sum += as[i]->GetPosition().x;
#else
				sum += b2Body_GetPosition( as[i] ).x;
#endif
			printf( "%.6g ", std::chrono::duration<double, std::milli>( std::chrono::steady_clock::now() - t0 ).count() );
			for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn )
#ifdef V2
				up += as[i]->IsAwake();
#else
				up += b2Body_IsAwake( as[i] );
#endif
			awake.push_back( up );
			if ( t < ticks - 1 ) continue;
			printf( "\n" );
			for ( int k : awake ) printf( "%d ", k );
			printf( "\n" );
		}
		else if ( ( t + 1 ) % every ) continue;
		for ( int i = 0; i < nb; i++ ) if ( bs[i].dyn )
		{
#ifdef V2
			const b2Vec2 p = as[i]->GetPosition(), v = as[i]->GetLinearVelocity(); const float a = as[i]->GetAngle(), w = as[i]->GetAngularVelocity();
#else
			const b2Vec2 p = b2Body_GetPosition( as[i] ), v = b2Body_GetLinearVelocity( as[i] ); const float a = b2Rot_GetAngle( b2Body_GetRotation( as[i] ) ), w = b2Body_GetAngularVelocity( as[i] );
#endif
			printf( "%.9g %.9g 0 0 0 %.9g %.9g %.9g %.9g 0 0 0 %.9g ", p.x, p.y, sinf( a / 2 ), cosf( a / 2 ), v.x, v.y, w );
		}
		printf( "\n" );
	}
	return sum == 12345.678f;
}
