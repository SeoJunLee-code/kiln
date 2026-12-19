// The build without threads (kbox2d-compat.wasm): no workers, so a world never asks for these.
#include "box2d/box2d.h"

void* kbEnqueue( b2TaskCallbackFcn* fcn, void* context, void* user )
{
	(void)user;
	fcn( context );
	return NULL;
}

void kbFinish( void* handle, void* user )
{
	(void)handle;
	(void)user;
}

__attribute__( ( export_name( "kb_worker" ) ) ) void kb_worker( void )
{
}
