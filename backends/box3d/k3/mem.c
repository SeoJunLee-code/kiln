// SPDX-License-Identifier: MIT
// Memory for the threaded build (kbox3d.wasm only; build.sh). The heap is shared and grows while threads run. V8 keeps,
// per thread, the memory size that thread last saw, and until the thread handles the interrupt of another's grow:
//   - memory.copy and memory.fill on the new pages trap "memory access out of bounds" (#326 met it in Box2D);
//   - so do atomic.wait and atomic.notify, and in baseline code (Liftoff) atomic loads, stores and read-modify-writes;
//   - memory.size gives the old size, and Emscripten's sbrk, which compares the break with it, then fails: malloc NULL.
// Plain loads and stores are never affected. A worker that traps dies holding its task and the step waits for good.
// So here: copies and fills are loops of plain loads and stores (build.sh compiles every object without the two
// instructions), sbrk reads the real size, and a thread handed memory beyond what it has seen catches up first.
// memory.grow by 0 pages does that: it returns the real size and brings the calling thread's own up to date.
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#include "mem.h"

#define PAGE 65536
typedef unsigned char V16 __attribute__( ( vector_size( 16 ), aligned( 1 ) ) );

// no_builtin keeps clang from turning a loop back into a call to the function it is in.
__attribute__( ( no_builtin ) ) void* memcpy( void* restrict d, const void* restrict s, size_t n )
{
	unsigned char* x = d;
	const unsigned char* y = s;
	for ( ; n >= 16; n -= 16, x += 16, y += 16 )
		*(V16*)x = *(const V16*)y;
	for ( ; n; n-- )
		*x++ = *y++;
	return d;
}

__attribute__( ( no_builtin ) ) void* memmove( void* d, const void* s, size_t n )
{
	unsigned char* x = d;
	const unsigned char* y = s;
	if ( x <= y || x >= y + n )
	{
		// Forward: each 16 bytes are read before they are written, and a write never reaches bytes not yet read.
		for ( ; n >= 16; n -= 16, x += 16, y += 16 )
		{
			V16 v = *(const V16*)y;
			*(V16*)x = v;
		}
		for ( ; n; n-- )
			*x++ = *y++;
		return d;
	}
	x += n;
	y += n;
	for ( ; n >= 16; n -= 16 )
	{
		x -= 16;
		y -= 16;
		V16 v = *(const V16*)y;
		*(V16*)x = v;
	}
	for ( ; n; n-- )
		*--x = *--y;
	return d;
}

__attribute__( ( no_builtin ) ) void* memset( void* d, int c, size_t n )
{
	unsigned char* x = d;
	unsigned char b = (unsigned char)c;
	V16 v = (V16){ b, b, b, b, b, b, b, b, b, b, b, b, b, b, b, b };
	for ( ; n >= 16; n -= 16, x += 16 )
		*(V16*)x = v;
	for ( ; n; n-- )
		*x++ = b;
	return d;
}

// Emscripten's own copies (its libc, realloc) end in these two for long ranges.
void* _emscripten_memcpy_bulkmem( void* restrict d, const void* restrict s, size_t n )
{
	return memcpy( d, s, n );
}
void* _emscripten_memset_bulkmem( void* d, char c, size_t n )
{
	return memset( d, c, n );
}

/** Emscripten's sbrk asks this whether it must grow (under malloc's lock): the real size, not memory.size's. */
size_t emscripten_get_heap_size( void )
{
	return (size_t)__builtin_wasm_memory_grow( 0, 0 ) * PAGE;
}

void* k3Alloc( size_t size, int32_t alignment )
{
	char* p = aligned_alloc( (size_t)alignment, size );
	// Another thread may have grown the memory this comes from.
	if ( p != NULL && (uintptr_t)( p + size - 1 ) / PAGE >= __builtin_wasm_memory_size( 0 ) )
		(void)__builtin_wasm_memory_grow( 0, 0 );
	return p;
}

void k3Free( void* p, size_t size )
{
	(void)size;
	free( p );
}
