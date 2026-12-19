// SPDX-License-Identifier: MIT
// Box3D driver for the 3D backend experiment (docs/EXP-PHYS3D-2026-12-19.ko.md). A flat C ABI the JS harness
// (bench/physbench/phys3d.ts) calls: create a world, add boxes and spheres, set kinematic velocities, step, read
// every body's position and rotation. The same ABI is implemented by jolt_kiln.cpp, so one harness drives both.
// Scenes are built by the harness, not here: what Box3D sees is exactly what Jolt and Rapier see.
#include "box3d/box3d.h"
#include "box3d/collision.h"
#include "box3d/math_functions.h"

#include <stdio.h>
#include <stdlib.h>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define KB_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define KB_EXPORT
#endif

static b3WorldId g_world;
static b3BodyId* g_bodies;
static int g_count, g_cap;
static int g_alive;

KB_EXPORT int kb_create( int workers, float gx, float gy, float gz, int sleep )
{
	b3WorldDef def = b3DefaultWorldDef();
	def.workerCount = workers < 1 ? 1 : (uint32_t)workers;
	def.gravity = (b3Vec3){ gx, gy, gz };
	g_world = b3CreateWorld( &def );
	b3World_EnableSleeping( g_world, sleep != 0 );
	g_count = 0;
	g_alive = 1;
	return 0;
}

// kind: 0 static, 1 kinematic, 2 dynamic. shape: 0 box (half extents hx, hy, hz), 1 sphere (radius hx).
KB_EXPORT int kb_add( int kind, int shape, float hx, float hy, float hz, float px, float py, float pz, float density, float friction )
{
	if ( g_count == g_cap )
	{
		g_cap = g_cap ? 2 * g_cap : 1024;
		g_bodies = (b3BodyId*)realloc( g_bodies, sizeof( b3BodyId ) * (size_t)g_cap );
	}
	b3BodyDef bd = b3DefaultBodyDef();
	bd.type = kind == 2 ? b3_dynamicBody : kind == 1 ? b3_kinematicBody : b3_staticBody;
	bd.position = (b3Pos){ px, py, pz };
	b3BodyId id = b3CreateBody( g_world, &bd );
	b3ShapeDef sd = b3DefaultShapeDef();
	sd.density = density;
	sd.baseMaterial.friction = friction;
	sd.baseMaterial.restitution = 0.0f;
	if ( shape == 1 )
	{
		b3Sphere s = { { 0.0f, 0.0f, 0.0f }, hx };
		b3CreateSphereShape( id, &sd, &s );
	}
	else
	{
		b3BoxHull box = b3MakeBoxHull( hx, hy, hz );
		b3CreateHullShape( id, &sd, &box.base );
	}
	g_bodies[g_count] = id;
	return g_count++;
}

KB_EXPORT void kb_set_vel( int i, float vx, float vy, float vz )
{
	b3Body_SetLinearVelocity( g_bodies[i], (b3Vec3){ vx, vy, vz } );
}

KB_EXPORT void kb_step( float dt, int substeps )
{
	b3World_Step( g_world, dt, substeps );
}

KB_EXPORT int kb_count( void )
{
	return g_count;
}

// 7 floats per body in creation order: position x, y, z, rotation x, y, z, w.
KB_EXPORT void kb_read( float* out )
{
	for ( int i = 0; i < g_count; ++i )
	{
		b3Pos p = b3Body_GetPosition( g_bodies[i] );
		b3Quat q = b3Body_GetRotation( g_bodies[i] );
		float* o = out + 7 * i;
		o[0] = (float)p.x, o[1] = (float)p.y, o[2] = (float)p.z;
		o[3] = q.v.x, o[4] = q.v.y, o[5] = q.v.z, o[6] = q.s;
	}
}

KB_EXPORT int kb_awake( void )
{
	int n = 0;
	for ( int i = 0; i < g_count; ++i )
		n += b3Body_IsAwake( g_bodies[i] ) ? 1 : 0;
	return n;
}

KB_EXPORT void kb_destroy( void )
{
	if ( g_alive )
		b3DestroyWorld( g_world );
	g_alive = 0;
	g_count = 0;
}

#ifndef KB_BUILD
#define KB_BUILD "box3d (unlabelled build)"
#endif
KB_EXPORT const char* kb_build( void )
{
	return KB_BUILD;
}
