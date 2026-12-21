// SPDX-License-Identifier: MIT
// Box3D's allocator in the threaded build (mem.c says why it is not plain aligned_alloc).
#pragma once
#include <stddef.h>
#include <stdint.h>

void* k3Alloc( size_t size, int32_t alignment );
void k3Free( void* p, size_t size );
