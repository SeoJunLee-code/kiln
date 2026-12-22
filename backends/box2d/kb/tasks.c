// Box2D's task system on WebAssembly threads. The workers are other instances of this module on the same
// shared memory (backends/box2d/index.ts starts them); each calls kb_worker and never returns. The thread
// that steps a world enqueues Box2D's tasks into a ring; idle workers claim them; kbFinish runs queued tasks
// itself until the one it waits for is done, so a world steps even when no worker is running.
//
// Which thread runs a task never changes what Box2D computes (its results are the same for any worker count),
// so the state hash does not depend on the number of threads.
#include "box2d/box2d.h"

#include <stdint.h>

typedef struct KbTask
{
	b2TaskCallbackFcn* fcn;
	void* context;
	int done;
} KbTask;

enum
{
	KB_RING = 1024
};

/// Brings this thread's idea of the memory's size up to date (libc.c).
void kbCatchUp( void );

static KbTask g_ring[KB_RING];
// Counts that only grow (they wrap after 2^32 tasks, which unsigned arithmetic allows).
static unsigned g_head __attribute__( ( aligned( 64 ) ) );
static unsigned g_tail __attribute__( ( aligned( 64 ) ) );
static int g_wake __attribute__( ( aligned( 64 ) ) );

static inline int kbLoad( int* p )
{
	return __atomic_load_n( p, __ATOMIC_ACQUIRE );
}

static inline unsigned kbLoadU( unsigned* p )
{
	return __atomic_load_n( p, __ATOMIC_ACQUIRE );
}

/// Whether a task is queued: tail ahead of head, wrap or not.
static inline int kbQueued( void )
{
	return (int)( kbLoadU( &g_tail ) - kbLoadU( &g_head ) ) > 0;
}

/// Runs one queued task if there is one. Returns 0 when the ring was empty.
static int kbRunOne( void )
{
	unsigned h = kbLoadU( &g_head );
	if ( (int)( kbLoadU( &g_tail ) - h ) <= 0 )
	{
		return 0;
	}
	if ( __atomic_compare_exchange_n( &g_head, &h, h + 1, 0, __ATOMIC_ACQ_REL, __ATOMIC_ACQUIRE ) )
	{
		KbTask* t = g_ring + ( h & ( KB_RING - 1 ) );
		// What the task reads may be in memory another thread has grown since.
		kbCatchUp();
		t->fcn( t->context );
		__atomic_store_n( &t->done, 1, __ATOMIC_RELEASE );
	}
	return 1;
}

/// Box2D's enqueue callback. Only the stepping thread enqueues, and every task is finished within the step,
/// so the ring never holds more than one step's tasks (Box2D caps them at B2_MAX_TASKS).
void* kbEnqueue( b2TaskCallbackFcn* fcn, void* context, void* user )
{
	(void)user;
	unsigned i = g_tail;
	KbTask* t = g_ring + ( i & ( KB_RING - 1 ) );
	t->fcn = fcn;
	t->context = context;
	t->done = 0;
	__atomic_store_n( &g_tail, i + 1, __ATOMIC_RELEASE );
	__atomic_fetch_add( &g_wake, 1, __ATOMIC_ACQ_REL );
	__builtin_wasm_memory_atomic_notify( &g_wake, 0x7fffffff );
	return t;
}

void kbFinish( void* handle, void* user )
{
	(void)user;
	KbTask* t = handle;
	while ( !kbLoad( &t->done ) )
	{
		kbRunOne();
	}
	// And what the task left.
	kbCatchUp();
}

/// A worker's loop: run tasks while there are any, spin a while for the next batch (a step enqueues several
/// in quick succession), then sleep until an enqueue wakes it.
__attribute__( ( export_name( "kb_worker" ) ) ) void kb_worker( void )
{
	for ( ;; )
	{
		int seen = kbLoad( &g_wake );
		for ( int idle = 0; idle < 20000; )
		{
			idle = kbRunOne() ? 0 : idle + 1;
		}
		if ( !kbQueued() )
		{
			__builtin_wasm_memory_atomic_wait32( &g_wake, seen, -1 );
		}
	}
}
