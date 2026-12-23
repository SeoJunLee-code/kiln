// A tile map's solid cells as triangles (src/rigid.ts `lay`): the skin of a piece of the map, written straight as Box3D's mesh.
//
// Box3D could make the mesh from triangles (`b3CreateMesh`), but it would know of an edge only what this piece holds of it: where the
// wall goes on in the next piece it would see a cliff, and stop a crate there. Here each edge's angle and each corner's directions
// are read from the cells round it, whichever piece they are in, so that what crosses from one piece to the next meets one flat
// face. It is also some ten times faster: nothing has to be welded, sorted or looked up.
//
// Names: a and b go along the cells of a row and down the rows, d into the depth of the map (`layer` 0 and 1: its two broad faces).

/** How far inside the cells the triangles lie: as far as Box3D keeps what touches a triangle off it, so that a crate lies as on a solid. */
#define SKIN_IN B3_MESH_REST_OFFSET
/** How far inside the cells the blocks lie that fill the skin. A triangle holds nothing whose middle is behind it:
 * they do, and up to them the face over it pushes it out (box3d.patch, b3MeshHollow; B3_KILN_CORE there is no less than this). */
#define CORE_IN 0.15f
/** Box3D's code for an edge bent outwards by a right angle; inwards is minus this, and 0 is flat. */
#define SQUARE 64

typedef struct TilePiece
{
	const uint8_t* cells; // 0: empty, else the ground a cell is of. With a border of empty ones all round.
	int wide;			  // cells to a row, with the border
	int a0, b0, n, h;	  // the cells of the piece
	int ground;			  // of these only the ones of this ground
	float size, depth;
	int flat; // the rows go along z (a floor plan), else along y
} TilePiece;

typedef struct TileTriangle
{
	int v[3];
	int8_t angle[3];
	b3Vec3 lo, hi, middle; // (twice the middle)
} TileTriangle;

typedef struct TileRect
{
	int a, b, n, h;
} TileRect;

typedef struct TileMesh
{
	const TilePiece* p;
	int* vertexAt; // of each corner, layer and side of a corner where two cells touch by it alone: its vertex + 1
	b3Vec3* vertices;
	uint8_t* solids; // of each vertex: which of the four cells round it its faces belong to, and its layer (16)
	int vertexCount;
	TileTriangle* triangles;
	int triangleCount, triangleCap;
	b3MeshNode* nodes;
	int nodeCount, height;
} TileMesh;

static inline int cellAt( const TilePiece* p, int a, int b )
{
	return p->cells[b * p->wide + a];
}

/** Which of the four cells round the corner (a, b) are solid: 1 before in both, 2 after in a, 4 after in b, 8 after in both. */
static inline int cornerOf( const TilePiece* p, int a, int b )
{
	return ( cellAt( p, a - 1, b - 1 ) ? 1 : 0 ) | ( cellAt( p, a, b - 1 ) ? 2 : 0 ) | ( cellAt( p, a - 1, b ) ? 4 : 0 ) | ( cellAt( p, a, b ) ? 8 : 0 );
}
/** Whether three of them are: a corner bent inwards. */
static inline int isInner( int solid )
{
	return solid == 7 || solid == 11 || solid == 13 || solid == 14;
}

static int tileVertex( TileMesh* m, int a, int b, int layer, int cellA, int cellB )
{
	const TilePiece* p = m->p;
	int solid = cornerOf( p, a, b ), split = 0;
	if ( solid == 6 || solid == 9 )
	{
		// Two cells that touch by this corner alone: each has a vertex of its own.
		split = cellB == b;
		solid = 1 << ( ( cellA == a ? 1 : 0 ) + ( cellB == b ? 2 : 0 ) );
	}
	int* at = m->vertexAt + 4 * ( ( b - p->b0 ) * ( p->n + 1 ) + a - p->a0 ) + 2 * layer + split;
	if ( *at )
		return *at - 1;
	// Drawn in, towards the solid.
	float in = b3MinFloat( SKIN_IN, b3MinFloat( p->size / 8.0f, p->depth / 4.0f ) );
	int da = ( solid & 2 ? 1 : 0 ) + ( solid & 8 ? 1 : 0 ) - ( solid & 1 ? 1 : 0 ) - ( solid & 4 ? 1 : 0 );
	int db = ( solid & 4 ? 1 : 0 ) + ( solid & 8 ? 1 : 0 ) - ( solid & 1 ? 1 : 0 ) - ( solid & 2 ? 1 : 0 );
	float x = (float)( a - 1 ) * p->size + ( da > 0 ? in : da < 0 ? -in : 0.0f );
	float y = (float)( b - 1 ) * p->size + ( db > 0 ? in : db < 0 ? -in : 0.0f );
	float z = layer ? p->depth - in : in;
	m->vertices[m->vertexCount] = p->flat ? (b3Vec3){ x, z, y } : (b3Vec3){ x, y, z };
	m->solids[m->vertexCount] = (uint8_t)( solid | layer * 16 );
	*at = ++m->vertexCount;
	return *at - 1;
}

static void tileTriangle( TileMesh* m, int v1, int v2, int v3, int8_t e1, int8_t e2, int8_t e3 )
{
	if ( m->triangleCount == m->triangleCap )
	{
		m->triangleCap *= 2;
		m->triangles = (TileTriangle*)realloc( m->triangles, sizeof( TileTriangle ) * (size_t)m->triangleCap );
	}
	TileTriangle* t = m->triangles + m->triangleCount++;
	// Seen from outside the corners go round one way; the rows along y instead of z are its mirror image.
	*t = m->p->flat ? (TileTriangle){ { v1, v2, v3 }, { e1, e2, e3 } } : (TileTriangle){ { v1, v3, v2 }, { e3, e2, e1 } };
	b3Vec3 a = m->vertices[v1], b = m->vertices[v2], c = m->vertices[v3];
	t->lo = b3Min( a, b3Min( b, c ) );
	t->hi = b3Max( a, b3Max( b, c ) );
	t->middle = b3Add( t->lo, t->hi );
}

/** The two broad faces of a rectangle of cells. */
static void tileFaces( TileMesh* m, TileRect r )
{
	const TilePiece* p = m->p;
	// Its corners and, along its sides, those where what is beside it changes, and the first after each: only there does the drawing in
	// bend a side, and what lies on the other side of it has the same corners.
	int cap = 2 * ( r.n + r.h ), count = 0;
	int *as = malloc( sizeof( int ) * (size_t)cap * 5 ), *bs = as + cap, *type = as + 2 * cap, *one = as + 3 * cap, *two = as + 4 * cap;
	static const int DA[4] = { 1, 0, -1, 0 }, DB[4] = { 0, 1, 0, -1 };
	int a = r.a, b = r.b;
	for ( int k = 0; k < 4; ++k )
	{
		int length = k & 1 ? r.h : r.n;
		for ( int i = 0; i < length; ++i, a += DA[k], b += DB[k] )
		{
			if ( i > 0 )
			{
				int solid = cornerOf( p, a, b );
				if ( isInner( solid ) == 0 && ( solid != 15 || ( isInner( cornerOf( p, a - DA[k], b - DB[k] ) ) == 0 && isInner( cornerOf( p, a + DA[k], b + DB[k] ) ) == 0 ) ) )
					continue;
			}
			// The cell inside at this step, and the one beside it.
			int ca = k == 0 || k == 3 ? a : a - 1, cb = k < 2 ? b : b - 1;
			as[count] = a, bs[count] = b;
			type[count] = cellAt( p, ca + ( k == 1 ? 1 : k == 3 ? -1 : 0 ), cb + ( k == 0 ? -1 : k == 2 ? 1 : 0 ) ) ? 0 : SQUARE;
			one[count] = tileVertex( m, a, b, 0, ca, cb );
			two[count++] = tileVertex( m, a, b, 1, ca, cb );
		}
	}
	// Cut off corners until three are left: the one with the shortest cut, unless what is left would be a line.
	while ( count >= 3 )
	{
		int best = -1, bestLength = 0;
		for ( int i = 0; i < count; ++i )
		{
			int u = i ? i - 1 : count - 1, w = i + 1 < count ? i + 1 : 0;
			if ( ( as[i] - as[u] ) * ( bs[w] - bs[i] ) == ( as[w] - as[i] ) * ( bs[i] - bs[u] ) )
				continue;
			if ( count > 3 )
			{
				int line = 1;
				for ( int j = 0; j < count && line; ++j )
					line = j == i || ( as[j] - as[u] ) * ( bs[w] - bs[u] ) == ( as[w] - as[u] ) * ( bs[j] - bs[u] );
				if ( line )
					continue;
			}
			int length = ( as[w] - as[u] ) * ( as[w] - as[u] ) + ( bs[w] - bs[u] ) * ( bs[w] - bs[u] );
			if ( best < 0 || length < bestLength )
				best = i, bestLength = length;
		}
		int u = best ? best - 1 : count - 1, w = best + 1 < count ? best + 1 : 0;
		int8_t last = count == 3 ? (int8_t)type[w] : 0;
		tileTriangle( m, one[u], one[best], one[w], (int8_t)type[u], (int8_t)type[best], last );
		tileTriangle( m, two[u], two[w], two[best], last, (int8_t)type[best], (int8_t)type[u] );
		if ( count == 3 )
			break;
		type[u] = 0;
		count -= 1;
		for ( int i = best; i < count; ++i )
			as[i] = as[i + 1], bs[i] = bs[i + 1], type[i] = type[i + 1], one[i] = one[i + 1], two[i] = two[i + 1];
	}
	free( as );
}

/** The sides of the cells that nothing is beside: a face for each straight run of them. */
static void tileSides( TileMesh* m )
{
	const TilePiece* p = m->p;
	for ( int k = 0; k < 4; ++k )
	{
		// The side k of a cell (above, below, left, right), and the way along it.
		int oa = k == 2 ? -1 : k == 3 ? 1 : 0, ob = k == 0 ? -1 : k == 1 ? 1 : 0, along = k < 2, lines = along ? p->h : p->n, length = along ? p->n : p->h;
		for ( int line = 0; line < lines; ++line )
			for ( int i = 0; i < length; ++i )
			{
				int a = p->a0 + ( along ? i : line ), b = p->b0 + ( along ? line : i );
				if ( cellAt( p, a, b ) != p->ground || cellAt( p, a + oa, b + ob ) )
					continue;
				int end = i + 1, ta = along ? 1 : 0, tb = along ? 0 : 1, ea = a, eb = b;
				while ( end < length && cellAt( p, ea + ta, eb + tb ) == p->ground && cellAt( p, ea + ta + oa, eb + tb + ob ) == 0 )
					end += 1, ea += ta, eb += tb;
				// At each end the wall goes on (another piece, or other ground), bends inwards, or ends.
				int8_t before = cellAt( p, a - ta, b - tb ) == 0 ? SQUARE : cellAt( p, a - ta + oa, b - tb + ob ) ? -SQUARE : 0;
				int8_t after = cellAt( p, ea + ta, eb + tb ) == 0 ? SQUARE : cellAt( p, ea + ta + oa, eb + tb + ob ) ? -SQUARE : 0;
				int la = a + ( k == 3 ), lb = b + ( k == 1 ), ra = ea + ( k == 3 ) + ta, rb = eb + ( k == 1 ) + tb;
				int v0 = tileVertex( m, la, lb, 0, a, b ), v1 = tileVertex( m, la, lb, 1, a, b );
				int w0 = tileVertex( m, ra, rb, 0, ea, eb ), w1 = tileVertex( m, ra, rb, 1, ea, eb );
				if ( k == 0 || k == 3 )
				{
					tileTriangle( m, v0, v1, w1, before, SQUARE, 0 );
					tileTriangle( m, v0, w1, w0, 0, after, SQUARE );
				}
				else
				{
					tileTriangle( m, w0, w1, v1, after, SQUARE, 0 );
					tileTriangle( m, w0, v1, v0, 0, before, SQUARE );
				}
				i = end - 1;
			}
	}
}

/** The tree over `count` of the triangles, those `order` holds from `from` on, which it puts in the tree's order. */
static int tileNode( TileMesh* m, int* order, int from, int count, int depth )
{
	int at = m->nodeCount++;
	m->height = b3MaxInt( m->height, depth );
	b3MeshNode* node = m->nodes + at;
	const TileTriangle* first = m->triangles + order[from];
	if ( count <= 4 )
	{
		b3Vec3 lo = first->lo, hi = first->hi;
		for ( int i = from + 1; i < from + count; ++i )
		{
			const TileTriangle* t = m->triangles + order[i];
			lo = b3Min( lo, t->lo ), hi = b3Max( hi, t->hi );
		}
		node->lowerBound = lo, node->upperBound = hi;
		node->data.asLeaf.type = 3;
		node->data.asLeaf.triangleCount = (uint32_t)count;
		node->triangleOffset = (uint32_t)from;
		return at;
	}
	// In two where the middles lie furthest apart.
	b3Vec3 lo = first->middle, hi = lo;
	for ( int i = from + 1; i < from + count; ++i )
	{
		b3Vec3 c = m->triangles[order[i]].middle;
		lo = b3Min( lo, c ), hi = b3Max( hi, c );
	}
	b3Vec3 size = b3Sub( hi, lo );
	int axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
	float half = 0.5f * ( ( &lo.x )[axis] + ( &hi.x )[axis] );
	int left = 0;
	for ( int i = from; i < from + count; ++i )
	{
		int t = order[i];
		order[i] = order[from + left];
		order[from + left] = t;
		left += ( &m->triangles[t].middle.x )[axis] < half;
	}
	if ( left == 0 || left == count )
		left = count / 2;
	tileNode( m, order, from, left, depth + 1 );
	const b3MeshNode *one = node + 1, *two = m->nodes + tileNode( m, order, from + left, count - left, depth + 1 );
	node->lowerBound = b3Min( one->lowerBound, two->lowerBound );
	node->upperBound = b3Max( one->upperBound, two->upperBound );
	node->data.asNode.axis = (uint32_t)axis;
	node->data.asNode.childOffset = (uint32_t)( two - node );
	return at;
}

static inline float coreIn( const TilePiece* p )
{
	return b3MinFloat( CORE_IN, b3MinFloat( p->size / 5.0f, p->depth / 4.0f ) );
}

/** The mesh of the vertices and triangles gathered, as `b3CreateMesh` lays one out. */
static b3MeshData* tileBake( TileMesh* m )
{
	// The directions of the surface from each corner: before and after along a, along b, and into the depth. Box3D's codes of the axes.
	static const uint16_t CODES[6] = { 0x8000, 0x80FF, 0x0080, 0xFF80, 0xFFFF, 0x8080 }; // -x +x -y +y -z +z
	int vertexCount = m->vertexCount, triangleCount = m->triangleCount, flat = m->p->flat;
	m->nodes = (b3MeshNode*)calloc( (size_t)( 2 * triangleCount ), sizeof( b3MeshNode ) );
	int* order = (int*)malloc( sizeof( int ) * (size_t)triangleCount );
	for ( int i = 0; i < triangleCount; ++i )
		order[i] = i;
	tileNode( m, order, 0, triangleCount, 1 );
	int ringBytes = 0;
	for ( int i = 0; i < vertexCount; ++i )
		if ( ( m->solids[i] & 15 ) != 15 )
			ringBytes += 2 * 6;
#define UP8( x ) ( ( ( x ) + 7 ) & ~7 )
	int nodeOffset = UP8( (int)sizeof( b3MeshData ) ), vertexOffset = nodeOffset + UP8( m->nodeCount * (int)sizeof( b3MeshNode ) );
	int triangleOffset = vertexOffset + UP8( vertexCount * (int)sizeof( b3Vec3 ) ), materialOffset = triangleOffset + UP8( triangleCount * (int)sizeof( b3MeshTriangle ) );
	int flagsOffset = materialOffset + UP8( triangleCount ), angleOffset = flagsOffset + UP8( triangleCount ), vertexFlagOffset = angleOffset + UP8( 3 * triangleCount );
	int startsOffset = vertexFlagOffset + UP8( vertexCount ), ringOffset = startsOffset + UP8( ( vertexCount + 1 ) * (int)sizeof( int ) );
	int byteCount = ringOffset + UP8( ringBytes );
#undef UP8
	uint8_t* bytes = (uint8_t*)b3Alloc( (size_t)byteCount );
	memset( bytes, 0, (size_t)byteCount );
	b3MeshData* mesh = (b3MeshData*)bytes;
	mesh->version = B3_MESH_VERSION;
	mesh->byteCount = byteCount;
	mesh->bounds = (b3AABB){ m->nodes[0].lowerBound, m->nodes[0].upperBound };
	mesh->treeHeight = m->height;
	mesh->degenerateCount = B3_SKIN_HOLLOW( coreIn( m->p ) );
	mesh->nodeOffset = nodeOffset, mesh->nodeCount = m->nodeCount;
	mesh->vertexOffset = vertexOffset, mesh->vertexCount = vertexCount;
	mesh->triangleOffset = triangleOffset, mesh->triangleCount = triangleCount;
	mesh->materialOffset = materialOffset, mesh->materialCount = 1;
	mesh->flagsOffset = flagsOffset, mesh->edgeAngleOffset = angleOffset, mesh->vertexFlagOffset = vertexFlagOffset, mesh->vertexRingOffset = startsOffset;
	memcpy( bytes + nodeOffset, m->nodes, sizeof( b3MeshNode ) * (size_t)m->nodeCount );
	memcpy( bytes + vertexOffset, m->vertices, sizeof( b3Vec3 ) * (size_t)vertexCount );
	b3MeshTriangle* triangles = (b3MeshTriangle*)( bytes + triangleOffset );
	int8_t* angles = (int8_t*)( bytes + angleOffset );
	for ( int i = 0; i < triangleCount; ++i )
	{
		const TileTriangle* t = m->triangles + order[i];
		triangles[i] = (b3MeshTriangle){ t->v[0], t->v[1], t->v[2] };
		memcpy( angles + 3 * i, t->angle, 3 );
		b3Vec3 a = m->vertices[t->v[0]];
		mesh->surfaceArea += 0.5f * b3Length( b3Cross( b3Sub( m->vertices[t->v[1]], a ), b3Sub( m->vertices[t->v[2]], a ) ) );
	}
	uint8_t* flags = bytes + vertexFlagOffset;
	int* starts = (int*)( bytes + startsOffset );
	int ring = ringOffset;
	for ( int i = 0; i < vertexCount; ++i )
	{
		int solid = m->solids[i] & 15, layer = m->solids[i] >> 4;
		starts[i] = ring;
		if ( solid == 15 )
		{
			flags[i] = b3_flatVertex;
			continue;
		}
		flags[i] = isInner( solid ) ? b3_concaveVertex : 0;
		uint16_t* out = (uint16_t*)( bytes + ring );
		int count = 1; // (The first says how many of them are cliffs: none.)
		if ( solid & 5 )
			out[count++] = CODES[0];
		if ( solid & 10 )
			out[count++] = CODES[1];
		if ( solid & 3 )
			out[count++] = CODES[flat ? 4 : 2];
		if ( solid & 12 )
			out[count++] = CODES[flat ? 5 : 3];
		out[count++] = CODES[( flat ? 2 : 4 ) + ( layer ? 0 : 1 )];
		ring += 2 * count;
	}
	starts[vertexCount] = ring;
	mesh->hash = b3Hash64NonZero( bytes, byteCount );
	free( order ), free( m->nodes );
	return mesh;
}

/** The skin of the piece as a mesh (NULL: none of it is solid), and into `rects` the rectangles its cells make up, `rectCount` of them. */
static b3MeshData* tileSkin( const TilePiece* p, TileRect** rects, int* rectCount )
{
	int cells = p->n * p->h, corners = ( p->n + 1 ) * ( p->h + 1 );
	*rects = (TileRect*)malloc( sizeof( TileRect ) * (size_t)cells );
	*rectCount = 0;
	uint8_t* taken = (uint8_t*)calloc( (size_t)cells, 1 );
	TileMesh m = { .p = p, .triangleCap = 256 };
	m.vertexAt = (int*)calloc( (size_t)corners * 4, sizeof( int ) );
	m.vertices = (b3Vec3*)malloc( sizeof( b3Vec3 ) * (size_t)corners * 4 );
	m.solids = (uint8_t*)malloc( (size_t)corners * 4 );
	m.triangles = (TileTriangle*)malloc( sizeof( TileTriangle ) * (size_t)m.triangleCap );
	for ( int b = 0; b < p->h; ++b )
		for ( int a = 0; a < p->n; ++a )
		{
#define FREE( a, b ) ( taken[( b ) * p->n + ( a )] == 0 && cellAt( p, p->a0 + ( a ), p->b0 + ( b ) ) == p->ground )
			if ( !FREE( a, b ) )
				continue;
			int n = 1, h = 1;
			while ( a + n < p->n && FREE( a + n, b ) )
				n += 1;
			for ( ; b + h < p->h; ++h )
			{
				int i = 0;
				while ( i < n && FREE( a + i, b + h ) )
					i += 1;
				if ( i < n )
					break;
			}
#undef FREE
			for ( int i = 0; i < h; ++i )
				memset( taken + ( b + i ) * p->n + a, 1, (size_t)n );
			TileRect r = { p->a0 + a, p->b0 + b, n, h };
			( *rects )[( *rectCount )++] = r;
			tileFaces( &m, r );
		}
	b3MeshData* mesh = NULL;
	if ( *rectCount )
	{
		tileSides( &m );
		mesh = tileBake( &m );
	}
	free( m.triangles ), free( m.solids ), free( m.vertices ), free( m.vertexAt ), free( taken );
	return mesh;
}

/** The block inside a rectangle of cells: as big as it, but drawn in where nothing is beside it or past its corners. */
static b3BoxHull tileCore( const TilePiece* p, TileRect r )
{
	float in = coreIn( p ), side[4] = { 0.0f, 0.0f, 0.0f, 0.0f };
	for ( int i = -1; i <= r.n; ++i )
	{
		if ( cellAt( p, r.a + i, r.b - 1 ) == 0 )
			side[0] = in;
		if ( cellAt( p, r.a + i, r.b + r.h ) == 0 )
			side[1] = in;
	}
	for ( int i = -1; i <= r.h; ++i )
	{
		if ( cellAt( p, r.a - 1, r.b + i ) == 0 )
			side[2] = in;
		if ( cellAt( p, r.a + r.n, r.b + i ) == 0 )
			side[3] = in;
	}
	float a0 = (float)( r.a - 1 ) * p->size + side[2], a1 = (float)( r.a - 1 + r.n ) * p->size - side[3];
	float b0 = (float)( r.b - 1 ) * p->size + side[0], b1 = (float)( r.b - 1 + r.h ) * p->size - side[1];
	float u = 0.5f * ( a1 - a0 ), v = 0.5f * ( b1 - b0 ), z = 0.5f * p->depth, x = 0.5f * ( a0 + a1 ), y = 0.5f * ( b0 + b1 );
	return p->flat ? b3MakeOffsetBoxHull( u, z - in, v, (b3Vec3){ x, z, y } ) : b3MakeOffsetBoxHull( u, v, z - in, (b3Vec3){ x, y, z } );
}
