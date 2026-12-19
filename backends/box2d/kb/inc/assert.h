#pragma once
#ifdef NDEBUG
#define assert(x) ((void)0)
#else
void __kb_assert(const char*, const char*, int);
#define assert(x) ((x) ? (void)0 : __kb_assert(#x, __FILE__, __LINE__))
#endif
