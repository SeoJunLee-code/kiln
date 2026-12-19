// SPDX-License-Identifier: MIT
// Native reference driver of the 3D backend experiment: reads a scene written by `phys3d.ts --spec FILE`, builds it
// through the flat ABI (linked with box3d_kiln.c or jolt_kiln.cpp), steps it and prints the same JSON line as the
// JS harness. Reference rows only (Kiln can ship WASM, not native code); also how the drivers are debugged without
// Emscripten. Usage: phys3d-<engine>-native SPEC.bin THREADS SUBSTEPS
#define _POSIX_C_SOURCE 199309L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

int kb_create( int workers, float gx, float gy, float gz, int sleep );
int kb_add( int kind, int shape, float hx, float hy, float hz, float px, float py, float pz, float density, float friction );
void kb_set_vel( int i, float vx, float vy, float vz );
void kb_step( float dt, int substeps );
int kb_count( void );
void kb_read( float* out );
int kb_awake( void );
void kb_destroy( void );

static double now_ms( void )
{
	struct timespec t;
	clock_gettime( CLOCK_MONOTONIC, &t );
	return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

int main( int argc, char** argv )
{
	if ( argc < 4 )
	{
		fprintf( stderr, "usage: %s SPEC.bin THREADS SUBSTEPS\n", argv[0] );
		return 2;
	}
	FILE* f = fopen( argv[1], "rb" );
	if ( !f )
		return 2;
	fseek( f, 0, SEEK_END );
	long n = ftell( f ) / 8;
	fseek( f, 0, SEEK_SET );
	double* s = (double*)malloc( (size_t)n * 8 );
	if ( fread( s, 8, (size_t)n, f ) != (size_t)n )
		return 2;
	fclose( f );
	int threads = atoi( argv[2] ), substeps = atoi( argv[3] );
	int steps = (int)s[5], nb = (int)s[7], nm = (int)s[8];
	double dt = s[6];
	kb_create( threads, (float)s[1], (float)s[2], (float)s[3], (int)s[4] );
	const double* b = s + 9;
	for ( int i = 0; i < nb; ++i, b += 10 )
		kb_add( (int)b[0], (int)b[1], (float)b[2], (float)b[3], (float)b[4], (float)b[5], (float)b[6], (float)b[7], (float)b[8], (float)b[9] );
	const double* m = b;
	double* x = (double*)calloc( (size_t)nm + 1, 8 );
	double* v = (double*)calloc( (size_t)nm + 1, 8 );
	for ( int k = 0; k < nm; ++k )
	{
		x[k] = s[9 + 10 * (int)m[4 * k] + 5];
		v[k] = m[4 * k + 3];
	}
	double* ms = (double*)malloc( sizeof( double ) * (size_t)steps );
	for ( int step = 0; step < steps; ++step )
	{
		double t0 = now_ms();
		for ( int k = 0; k < nm; ++k )
		{
			// Pacer.next in scenes3d.ts
			if ( x[k] >= m[4 * k + 2] )
				v[k] = -m[4 * k + 3];
			else if ( x[k] <= m[4 * k + 1] )
				v[k] = m[4 * k + 3];
			kb_set_vel( (int)m[4 * k], (float)v[k], 0.0f, 0.0f );
			x[k] += v[k] * dt;
		}
		kb_step( (float)dt, substeps );
		ms[step] = now_ms() - t0;
	}
	int count = kb_count();
	float* out = (float*)malloc( sizeof( float ) * 7 * (size_t)count );
	kb_read( out );
	uint64_t h = 0xcbf29ce484222325ull;
	const unsigned char* p = (const unsigned char*)out;
	for ( size_t i = 0; i < sizeof( float ) * 7 * (size_t)count; ++i )
		h = ( h ^ p[i] ) * 0x100000001b3ull;
	printf( "{\"bodies\":%d,\"steps\":%d,\"warm\":1,\"awake\":%d,\"hash\":\"%016llx\",\"stepMs\":[", count, steps, kb_awake(), (unsigned long long)h );
	for ( int step = 1; step < steps; ++step )
		printf( "%s%.4f", step > 1 ? "," : "", ms[step] );
	printf( "]}\n" );
	kb_destroy();
	return 0;
}
