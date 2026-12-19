#pragma once
#include <stddef.h>
#define EXIT_FAILURE 1
#define EXIT_SUCCESS 0
void* malloc(size_t n); void free(void* p); void* realloc(void* p, size_t n); void* calloc(size_t a, size_t b);
_Noreturn void exit(int c); _Noreturn void abort(void);
static inline int abs(int x){return x<0?-x:x;}
void* aligned_alloc(size_t a, size_t n);
