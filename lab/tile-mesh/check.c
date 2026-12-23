// Is the skin tiles.h makes the one Box3D would make itself? Random maps, in pieces, against `b3CreateMesh` of the same triangles of the whole map.
//   bash lab/tile-mesh/check.sh
#include "../../backends/box3d/k3/glue.c"
#include "shape.h"
#include <stdio.h>
static unsigned seed = 5;
static double rnd( void ) { seed = seed * 1103515245u + 12345u; return ( seed >> 8 ) / 16777216.0; }
int main( void )
{
	int maps = 1500, edges = 0, wrongEdges = 0, seams = 0, corners = 0, wrongCorners = 0, bareCorners = 0; double worst = 0.0; int open = 0;
	for ( int it = 0; it < maps; ++it )
	{
		int W = 1 + (int)( rnd() * 14 ), H = 1 + (int)( rnd() * 14 ), wide = W + 2, flat = rnd() < 0.5, piece = 2 + (int)( rnd() * 9 ), grounds = rnd() < 0.5 ? 1 : 2;
		double full = rnd();
		float size = (float[]){ 0.25f, 1.0f, 3.0f }[(int)( rnd() * 3 )], depth = (float[]){ 0.1f, 1.0f, 4.0f }[(int)( rnd() * 3 )];
		uint8_t* cells = calloc( (size_t)( wide * ( H + 2 ) ), 1 );
		double solid = 0;
		for ( int b = 1; b <= H; ++b ) for ( int a = 1; a <= W; ++a ) if ( rnd() < full ) cells[b * wide + a] = (uint8_t)( 1 + (int)( rnd() * grounds ) ), solid += 1;
		// Every piece's triangles, in one list with the corners welded by place: with a map that has no two cells touching by a corner alone, Box3D sees each edge.
		b3Vec3* vs = malloc( sizeof( b3Vec3 ) * 40000 ); int32_t* ix = malloc( sizeof( int32_t ) * 120000 ); int nv = 0, nt = 0; double volume = 0;
		b3MeshData* meshes[600]; int firsts[600], count = 0, diagonal = 0;
		for ( int b = 1; b <= H + 1; ++b ) for ( int a = 1; a <= W + 1; ++a ) { int s = ( cells[( b - 1 ) * wide + a - 1] ? 1 : 0 ) | ( cells[( b - 1 ) * wide + a] ? 2 : 0 ) | ( b <= H && cells[b * wide + a - 1] ? 4 : 0 ) | ( b <= H && cells[b * wide + a] ? 8 : 0 ); if ( s == 6 || s == 9 ) diagonal = 1; }
		for ( int b = 1; b <= H; b += piece ) for ( int a = 1; a <= W; a += piece ) for ( int g = 1; g <= grounds; ++g )
		{
			TilePiece p = { cells, wide, a, b, b3MinInt( piece, W + 1 - a ), b3MinInt( piece, H + 1 - b ), g, size, depth, flat };
			TileRect* r; int n; b3MeshData* m = tileSkin( &p, &r, &n );
			for ( int i = 0; i < n; ++i ) { b3BoxHull c = tileCore( &p, r[i] ); (void)c; }
			free( r );
			if ( !m ) continue;
			const b3Vec3* v = b3GetMeshVertices( m ); const b3MeshTriangle* t = b3GetMeshTriangles( m );
			for ( int i = 0; i < m->triangleCount; ++i ) { volume += b3Dot( v[t[i].index1], b3Cross( v[t[i].index2], v[t[i].index3] ) ) / 6.0; ix[3 * nt] = nv + t[i].index1, ix[3 * nt + 1] = nv + t[i].index2, ix[3 * nt + 2] = nv + t[i].index3; nt++; }
			memcpy( vs + nv, v, sizeof( b3Vec3 ) * (size_t)m->vertexCount ); firsts[count] = nv; meshes[count++] = m; nv += m->vertexCount;
		}
		// (Drawn in, the volume is less: what is asked is that the drawing in is all that is missing.)
		double cell = (double)size * size * depth, in = fmin( 0.005, fmin( size / 8.0, depth / 4.0 ) );
		double missing = solid * cell - volume, most = solid * ( cell - ( size - 2 * in ) * ( size - 2 * in ) * ( depth - 2 * in ) ), least = solid * size * size * 2 * in;
		if ( solid && ( missing > most * 1.01 + 1e-3 * cell || missing < least * 0.99 - 1e-3 * cell ) ) open++, worst = missing / cell;
		if ( solid && !diagonal )
		{
			b3MeshDef def = { .vertices = vs, .indices = ix, .vertexCount = nv, .triangleCount = nt, .weldVertices = true, .weldTolerance = 1e-5f, .identifyEdges = true };
			b3MeshData* whole = b3CreateMesh( &def, NULL, 0 );
			const b3Vec3* wv = b3GetMeshVertices( whole ); const b3MeshTriangle* wt = b3GetMeshTriangles( whole ); const int8_t* wa = b3GetMeshEdgeAngles( whole );
			b3Mesh wm = { whole, { 1, 1, 1 } };
			for ( int k = 0; k < count; ++k )
			{
				b3MeshData* m = meshes[k]; b3Mesh mm = { m, { 1, 1, 1 } };
				const b3Vec3* v = b3GetMeshVertices( m ); const b3MeshTriangle* t = b3GetMeshTriangles( m ); const int8_t* ga = b3GetMeshEdgeAngles( m );
				for ( int i = 0; i < m->triangleCount; ++i ) for ( int j = 0; j < whole->triangleCount; ++j )
				{
					const int *x = &t[i].index1, *y = &wt[j].index1;
					#define SAME( p, q ) ( b3DistanceSquared( v[x[p]], wv[y[q]] ) < 1e-9f )
					if ( !SAME( 0, 0 ) || !SAME( 1, 1 ) || !SAME( 2, 2 ) ) continue;
					for ( int e = 0; e < 3; ++e )
					{
						int8_t is = ga[3 * i + e], as = wa[3 * j + e];
						if ( as == B3_BOUNDARY_EDGE_ANGLE ) { seams++; } else { edges++; if ( abs( is - as ) > 1 ) { if ( wrongEdges++ < 5 ) printf( "edge %d %d\n", is, as ); } }
						// What a corner lets through: the same, for directions of all kinds, where Box3D sees all round it (no edge of it is a boundary to it).
						int bare = 0; for ( int q = 0; q < whole->triangleCount && !bare; ++q ) for ( int c = 0; c < 3; ++c ) { if ( ( ( &wt[q].index1 )[c] == y[e] && wa[3 * q + c] == B3_BOUNDARY_EDGE_ANGLE ) || ( ( &wt[q].index1 )[( c + 1 ) % 3] == y[e] && wa[3 * q + c] == B3_BOUNDARY_EDGE_ANGLE ) ) bare = 1; }
						if ( bare ) { bareCorners++; continue; }
						corners++;
						int bad = 0;
						for ( int d = 0; d < 40; ++d ) { b3Vec3 dir = { (float)( (int)( rnd() * 5 ) - 2 ), (float)( (int)( rnd() * 5 ) - 2 ), (float)( (int)( rnd() * 5 ) - 2 ) }; if ( b3Length( dir ) < 0.5f ) continue; dir = b3Normalize( dir ); bad += b3IsInMeshVertexRing( &mm, i, e, dir, 0.0175f ) != b3IsInMeshVertexRing( &wm, j, e, dir, 0.0175f ); }
						bad += b3GetMeshVertexFlag( &mm, i, e ) != b3GetMeshVertexFlag( &wm, j, e );
						if ( bad && wrongCorners++ < 5 ) printf( "corner: %d of 40, flags %d %d\n", bad, b3GetMeshVertexFlag( &mm, i, e ), b3GetMeshVertexFlag( &wm, j, e ) );
					}
				}
			}
			b3DestroyMesh( whole );
		}
		for ( int k = 0; k < count; ++k ) b3DestroyMesh( meshes[k] );
		free( vs ), free( ix ), free( cells );
	}
	printf( "%d maps: volume wrong in %d (%.3f cells); edges Box3D sees both sides of %d, with another angle %d, that it does not see over %d; corners it sees all round %d, that let other directions through %d, others %d\n", maps, open, worst, edges, wrongEdges, seams, corners, wrongCorners, bareCorners );
	return open || wrongEdges || wrongCorners;
}
