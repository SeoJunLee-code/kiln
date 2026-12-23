# The nap edits on whatever solver.c main's box3d.patch gives.
import sys
p=sys.argv[1]; s=open(p).read()
def r(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
r("// Execute a stage, which is an array of solver blocks","""#if defined( __EMSCRIPTEN_PTHREADS__ )
// Kiln (k3/box3d.patch): a worker that has waited this many turns for the next stage (about a tenth of a millisecond) sleeps until it
// comes, so that its core is free for a worker that lost its own while it held a block (k3/glue.c b3KilnNap).
#ifndef KILN_TURNS
#define KILN_TURNS 100000
#endif
extern void b3KilnNap( b3AtomicU32* at, uint32_t seen );
extern void b3KilnRouse( void );
#else
#define b3KilnRouse() (void)0
#endif

// Execute a stage, which is an array of solver blocks""")
r("""		b3AtomicStoreU32( &context->atomicSyncBits, syncBits );
""","""		b3AtomicStoreU32( &context->atomicSyncBits, syncBits );
		b3KilnRouse();
""")
r("""		b3AtomicStoreU32( &context->atomicSyncBits, UINT_MAX );
""","""		b3AtomicStoreU32( &context->atomicSyncBits, UINT_MAX );
		b3KilnRouse();
""")
r("""		int spinCount = 0;
		while ( ( syncBits = b3AtomicLoadU32( &context->atomicSyncBits ) ) == lastSyncBits )
		{
""","""		int spinCount = 0;
#if defined( __EMSCRIPTEN_PTHREADS__ )
		int turns = 0;
#endif
		while ( ( syncBits = b3AtomicLoadU32( &context->atomicSyncBits ) ) == lastSyncBits )
		{
#if defined( __EMSCRIPTEN_PTHREADS__ )
			if ( ++turns > KILN_TURNS )
			{
				turns = 0;
				b3KilnNap( &context->atomicSyncBits, lastSyncBits );
			}
#endif
""")
open(p,'w').write(s)
