// Is the back `twoSided` (glue.c) gives a sheet the one Box3D makes of the same triangles the other way about?   bash lab/tile-mesh/check.sh sheet
#include "../../backends/box3d/k3/glue.c"
#include "shape.h"
#include <stdio.h>
static unsigned seed = 9;
static double rnd( void ) { seed = seed * 1103515245u + 12345u; return ( seed >> 8 ) / 16777216.0; }
int main( void )
{
	int edges = 0, wrongEdges = 0, corners = 0, wrongCorners = 0, wrongFront = 0, missing = 0, notSheet = 0;
	for ( int it = 0; it < 300; ++it )
	{
		// A piece of ground with holes, flats, slopes, now and then a fin: three triangles by one edge.
		int n = 2 + (int)( rnd() * 9 ), nt = 0, nv = ( n + 1 ) * ( n + 1 ); b3Vec3 v[200]; int32_t ix[1000]; double rough = rnd() < 0.3 ? 0.0 : rnd();
		for ( int i = 0; i < nv; ++i ) v[i] = (b3Vec3){ (float)( i % ( n + 1 ) ), (float)( (int)( rnd() * 3 ) * rough ), (float)( i / ( n + 1 ) ) };
		for ( int b = 0; b < n; ++b ) for ( int a = 0; a < n; ++a ) if ( rnd() < 0.85 ) { int p = b * ( n + 1 ) + a, q[6] = { p, p + n + 1, p + n + 2, p, p + n + 2, p + 1 }; memcpy( ix + 3 * nt, q, sizeof( q ) ); nt += 2; }
		if ( nt == 0 ) continue;
		if ( rnd() < 0.3 ) { v[nv] = (b3Vec3){ 1.3f, 2.0f, 1.2f }; int q[3] = { ix[0], ix[1], nv++ }; memcpy( ix + 3 * nt++, q, sizeof( q ) ); }
		b3MeshDef def = { .vertices = v, .indices = ix, .vertexCount = nv, .triangleCount = nt, .identifyEdges = true, .weldVertices = true, .weldTolerance = 1e-4f };
		b3MeshData* front = b3CreateMesh( &def, NULL, 0 ); def.clockWiseWinding = true; b3MeshData* back = b3CreateMesh( &def, NULL, 0 );
		notSheet += !isSheet( front );
		b3MeshData* both = twoSided( front ); b3Mesh m[3] = { { both, { 1, 1, 1 } }, { front, { 1, 1, 1 } }, { back, { 1, 1, 1 } } };
		const b3Vec3* bv = b3GetMeshVertices( both ); const b3MeshTriangle* bt = b3GetMeshTriangles( both );
		for ( int side = 1; side < 3; ++side ) for ( int j = 0; j < m[side].data->triangleCount; ++j )
		{
			const b3Vec3* w = b3GetMeshVertices( m[side].data ); const int* y = &b3GetMeshTriangles( m[side].data )[j].index1; int found = 0;
			for ( int i = 0; i < both->triangleCount && !found; ++i ) for ( int r = 0; r < 3 && !found; ++r )
			{
				const int* x = &bt[i].index1;
				if ( b3DistanceSquared( bv[x[r]], w[y[0]] ) + b3DistanceSquared( bv[x[( r + 1 ) % 3]], w[y[1]] ) + b3DistanceSquared( bv[x[( r + 2 ) % 3]], w[y[2]] ) > 1e-9f ) continue;
				found = 1;
				for ( int e = 0; e < 3; ++e )
				{
					int is = b3GetMeshEdgeAngles( both )[3 * i + ( r + e ) % 3], as = b3GetMeshEdgeAngles( m[side].data )[3 * j + e], bad = 0;
					edges++; if ( is != as ) { wrongEdges++; if ( wrongEdges < 4 ) printf( "edge %d %d\n", is, as ); }
					for ( int d = 0; d < 60; ++d ) { b3Vec3 dir = b3Normalize( (b3Vec3){ (float)( rnd() - 0.5 ), (float)( rnd() - 0.5 ) * 2.0f, (float)( rnd() - 0.5 ) } ); bad += b3IsInMeshVertexRing( m, i, ( r + e ) % 3, dir, 0.0175f ) != b3IsInMeshVertexRing( m + side, j, e, dir, 0.0175f ); }
					int flags = b3GetMeshVertexFlag( m, i, ( r + e ) % 3 ) != b3GetMeshVertexFlag( m + side, j, e );
					corners++; if ( bad > 3 || flags ) // (Of 60: the code of a direction is rounded.)
						 { wrongCorners++; wrongFront += side == 1; if ( wrongCorners < 4 ) printf( "corner side %d: %d of 60, flags %d\n", side, bad, flags ); }
				}
			}
			missing += !found;
		}
		b3DestroyMesh( front ), b3DestroyMesh( back ), b3DestroyMesh( both );
	}
	printf( "triangles missing %d; edges %d, with another angle %d; corners %d, that let other directions through %d (front %d); not taken for a sheet %d\n", missing, edges, wrongEdges, corners, wrongCorners, wrongFront, notSheet );
	return missing || wrongEdges || wrongCorners || notSheet;
}
