// Minimal libc for Box2D on wasm32 (no emscripten, no WASI): memory, a size-class allocator, stubs.
#include <stddef.h>
#include <stdint.h>
#include <stdarg.h>
extern unsigned char __heap_base;
static uintptr_t brk_ = 0, end_ = 0;
static volatile int lock_ = 0;
static void lock(void) { while (__atomic_exchange_n(&lock_, 1, __ATOMIC_ACQUIRE)) {} }
static void unlock(void) { __atomic_store_n(&lock_, 0, __ATOMIC_RELEASE); }
#ifdef __wasm_atomics__
// V8 checks some instructions against the memory size the calling thread last saw: atomic wait and notify, and in baseline
// code (Liftoff, what every function runs as until it is hot) every atomic access. A thread is told of another's grow at
// its next stack check, but one that is just being handed the memory (a worker starting while a step grows it) can miss it
// and keep the old size until the next grow: an atomic load on the new pages then trapped, the worker died holding a task
// and the step waited for good (physgate, Windows, tick 2, 2026-12-21; bench/physbench/grow2d.ts makes it happen).
// memory.grow by 0 pages brings the calling thread up to date. Asked wherever a thread gets memory it may not have seen:
// here from malloc, and in tasks.c before it runs a task and after it waited for one.
void kbCatchUp(void) {
  if (__atomic_load_n(&end_, __ATOMIC_ACQUIRE) > (uintptr_t)__builtin_wasm_memory_size(0) * 65536) (void)__builtin_wasm_memory_grow(0, 0);
}
#else
static inline void kbCatchUp(void) {}
#endif
static void* morecore(size_t n) {
  if (!brk_) { brk_ = ((uintptr_t)&__heap_base + 31) & ~(uintptr_t)31; end_ = __builtin_wasm_memory_size(0) * 65536; }
  n = (n + 31) & ~(size_t)31;
  if (brk_ + n > end_) {
    size_t need = (brk_ + n - end_ + 65535) / 65536;
    if (__builtin_wasm_memory_grow(0, need) == (size_t)-1) return 0;
    __atomic_store_n(&end_, end_ + need * 65536, __ATOMIC_RELEASE);
  }
  void* p = (void*)brk_; brk_ += n; return p;
}
// Blocks carry a 16-byte header: size class (0..31) or large size. Classes are powers of two from 16 bytes.
typedef struct Hdr { size_t size; size_t cls; size_t pad[6]; } Hdr;
static void* freelist[48];
static int cls_of(size_t n) { int c = 4; while (((size_t)1 << c) < n) c++; return c; }
void* malloc(size_t n) {
  if (!n) n = 1;
  int c = cls_of(n + sizeof(Hdr));
  lock();
  void* p = freelist[c];
  if (p) { freelist[c] = *(void**)p; unlock(); kbCatchUp(); return (char*)p + sizeof(Hdr); }
  Hdr* h = (Hdr*)morecore((size_t)1 << c);
  unlock(); kbCatchUp();
  if (!h) return 0;
  h->size = ((size_t)1 << c) - sizeof(Hdr); h->cls = c;
  return h + 1;
}
void free(void* p) {
  if (!p) return;
  Hdr* h = (Hdr*)p - 1; int c = (int)h->cls;
  lock(); *(void**)h = freelist[c]; freelist[c] = h; unlock();
  // header size/cls are overwritten by the link only in the first word; keep cls in the second word
}
#ifdef __wasm_bulk_memory__
void* memcpy(void* restrict d, const void* restrict s, size_t n) { __builtin_memcpy(d, s, n); return d; }
void* memmove(void* d, const void* s, size_t n) { __builtin_memmove(d, s, n); return d; }
void* memset(void* d, int c, size_t n) { __builtin_memset(d, c, n); return d; }
#else
// The threaded build has no memory.copy or memory.fill (build.sh says why): these are loops, 16 bytes at a time.
// no_builtin keeps clang from turning a loop back into a call to the function it is in.
typedef unsigned char V16 __attribute__((vector_size(16), aligned(1)));
__attribute__((no_builtin)) void* memcpy(void* restrict d, const void* restrict s, size_t n) {
  unsigned char* x = d; const unsigned char* y = s;
  for (; n >= 16; n -= 16, x += 16, y += 16) *(V16*)x = *(const V16*)y;
  for (; n; n--) *x++ = *y++;
  return d;
}
__attribute__((no_builtin)) void* memmove(void* d, const void* s, size_t n) {
  unsigned char* x = d; const unsigned char* y = s;
  if (x <= y || x >= y + n) {
    // Forward: each 16 bytes are read before they are written, and a write never reaches bytes not yet read.
    for (; n >= 16; n -= 16, x += 16, y += 16) { V16 v = *(const V16*)y; *(V16*)x = v; }
    for (; n; n--) *x++ = *y++;
  } else {
    x += n; y += n;
    for (; n >= 16; n -= 16) { x -= 16; y -= 16; V16 v = *(const V16*)y; *(V16*)x = v; }
    for (; n; n--) *--x = *--y;
  }
  return d;
}
__attribute__((no_builtin)) void* memset(void* d, int c, size_t n) {
  unsigned char* x = d; unsigned char b = (unsigned char)c;
  V16 v = (V16){ b, b, b, b, b, b, b, b, b, b, b, b, b, b, b, b };
  for (; n >= 16; n -= 16, x += 16) *(V16*)x = v;
  for (; n; n--) *x++ = b;
  return d;
}
#endif
int memcmp(const void* a, const void* b, size_t n) { const unsigned char *x = a, *y = b; for (size_t i = 0; i < n; i++) if (x[i] != y[i]) return x[i] - y[i]; return 0; }
void* realloc(void* p, size_t n) {
  if (!p) return malloc(n);
  Hdr* h = (Hdr*)p - 1; size_t old = ((size_t)1 << h->cls) - sizeof(Hdr);
  if (n <= old) return p;
  void* q = malloc(n); if (q) { __builtin_memcpy(q, p, old); free(p); } return q;
}
void* calloc(size_t a, size_t b) { void* p = malloc(a * b); if (p) __builtin_memset(p, 0, a * b); return p; }
size_t strlen(const char* s) { size_t n = 0; while (s[n]) n++; return n; }
int strcmp(const char* a, const char* b) { while (*a && *a == *b) { a++; b++; } return (unsigned char)*a - (unsigned char)*b; }
char* strncpy(char* d, const char* s, size_t n) { size_t i = 0; for (; i < n && s[i]; i++) d[i] = s[i]; for (; i < n; i++) d[i] = 0; return d; }
typedef struct FILE FILE;
int printf(const char* f, ...) { (void)f; return 0; }
int fprintf(FILE* s, const char* f, ...) { (void)s; (void)f; return 0; }
int puts(const char* s) { (void)s; return 0; }
int vsnprintf(char* b, size_t n, const char* f, va_list a) { (void)f; (void)a; if (n) b[0] = 0; return 0; }
int snprintf(char* b, size_t n, const char* f, ...) { (void)f; if (n) b[0] = 0; return 0; }
int sprintf(char* b, const char* f, ...) { (void)f; b[0] = 0; return 0; }
_Noreturn void abort(void) { __builtin_trap(); }
_Noreturn void exit(int c) { (void)c; __builtin_trap(); }
void __kb_assert(const char* a, const char* b, int c) { (void)a; (void)b; (void)c; __builtin_trap(); }
// Only the benchmark scene builders use these (not the engine): plain series, deterministic in wasm.
float sinf(float x) { double r = x, t = r, s = r; for (int i = 1; i < 12; i++) { t *= -r * r / ((2 * i) * (2 * i + 1)); s += t; } return (float)s; }
float cosf(float x) { double r = x, t = 1, s = 1; for (int i = 1; i < 12; i++) { t *= -r * r / ((2 * i - 1) * (2 * i)); s += t; } return (float)s; }
float roundf(float x) { return __builtin_roundf(x); }
float atan2f(float y, float x) { (void)y; (void)x; return 0; }
void* aligned_alloc(size_t a, size_t n) { (void)a; return malloc(n); }
FILE* fopen(const char* p, const char* m) { (void)p; (void)m; return 0; }
int fclose(FILE* f) { (void)f; return 0; }
size_t fread(void* b, size_t s, size_t n, FILE* f) { (void)b; (void)s; (void)n; (void)f; return 0; }
size_t fwrite(const void* b, size_t s, size_t n, FILE* f) { (void)b; (void)s; (void)n; (void)f; return 0; }
int fseek(FILE* f, long o, int w) { (void)f; (void)o; (void)w; return -1; }
long ftell(FILE* f) { (void)f; return -1; }
