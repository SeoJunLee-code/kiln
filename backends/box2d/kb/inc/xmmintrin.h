// SSE/SSE2 intrinsics used by Box2D, as WebAssembly SIMD128 (the same lane semantics as Emscripten's
// emulation headers, so the same bits as the box2d3-wasm build: min/max are pmin/pmax with swapped operands).
#pragma once
#include <wasm_simd128.h>
typedef float __m128 __attribute__((__vector_size__(16), __aligned__(16)));
typedef float __m128_u __attribute__((__vector_size__(16), __aligned__(1)));
typedef long long __m128i __attribute__((__vector_size__(16), __aligned__(16)));
#define _MM_SHUFFLE(z, y, x, w) (((z) << 6) | ((y) << 4) | ((x) << 2) | (w))
#define _MM_HINT_T0 3
#define _mm_prefetch(p, h) ((void)(p))
#define _mm_pause() ((void)0)
#define K static inline __attribute__((always_inline))
K __m128 _mm_setzero_ps(void) { return (__m128)wasm_f32x4_splat(0.0f); }
K __m128 _mm_set1_ps(float a) { return (__m128)wasm_f32x4_splat(a); }
K __m128 _mm_setr_ps(float a, float b, float c, float d) { return (__m128)wasm_f32x4_make(a, b, c, d); }
K __m128 _mm_load_ps(const float* p) { return *(const __m128*)p; }
K __m128 _mm_loadu_ps(const float* p) { return (__m128)wasm_v128_load(p); }
K void _mm_store_ps(float* p, __m128 a) { *(__m128*)p = a; }
K void _mm_storeu_ps(float* p, __m128 a) { wasm_v128_store(p, (v128_t)a); }
K __m128 _mm_add_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_add((v128_t)a, (v128_t)b); }
K __m128 _mm_sub_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_sub((v128_t)a, (v128_t)b); }
K __m128 _mm_mul_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_mul((v128_t)a, (v128_t)b); }
K __m128 _mm_div_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_div((v128_t)a, (v128_t)b); }
K __m128 _mm_min_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_pmin((v128_t)b, (v128_t)a); }
K __m128 _mm_max_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_pmax((v128_t)b, (v128_t)a); }
K __m128 _mm_and_ps(__m128 a, __m128 b) { return (__m128)wasm_v128_and((v128_t)a, (v128_t)b); }
K __m128 _mm_andnot_ps(__m128 a, __m128 b) { return (__m128)wasm_v128_andnot((v128_t)b, (v128_t)a); }
K __m128 _mm_or_ps(__m128 a, __m128 b) { return (__m128)wasm_v128_or((v128_t)a, (v128_t)b); }
K __m128 _mm_xor_ps(__m128 a, __m128 b) { return (__m128)wasm_v128_xor((v128_t)a, (v128_t)b); }
K __m128 _mm_cmpeq_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_eq((v128_t)a, (v128_t)b); }
K __m128 _mm_cmpgt_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_gt((v128_t)a, (v128_t)b); }
K __m128 _mm_cmplt_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_lt((v128_t)a, (v128_t)b); }
K __m128 _mm_cmple_ps(__m128 a, __m128 b) { return (__m128)wasm_f32x4_le((v128_t)a, (v128_t)b); }
K int _mm_movemask_ps(__m128 a) { return (int)wasm_i32x4_bitmask((v128_t)a); }
K float _mm_cvtss_f32(__m128 a) { return a[0]; }
K __m128 _mm_movehl_ps(__m128 a, __m128 b) { return __builtin_shufflevector(a, b, 6, 7, 2, 3); }
K __m128 _mm_movelh_ps(__m128 a, __m128 b) { return __builtin_shufflevector(a, b, 0, 1, 4, 5); }
K __m128 _mm_unpacklo_ps(__m128 a, __m128 b) { return __builtin_shufflevector(a, b, 0, 4, 1, 5); }
K __m128 _mm_unpackhi_ps(__m128 a, __m128 b) { return __builtin_shufflevector(a, b, 2, 6, 3, 7); }
#define _mm_shuffle_ps(a, b, i) ((__m128)__builtin_shufflevector((__m128)(a), (__m128)(b), (i) & 3, ((i) >> 2) & 3, (((i) >> 4) & 3) + 4, (((i) >> 6) & 3) + 4))
K unsigned int _mm_getcsr(void) { return 0x1f80; }
K __m128i _mm_setzero_si128(void) { return (__m128i)wasm_i32x4_splat(0); }
K __m128i _mm_set1_epi32(int a) { return (__m128i)wasm_i32x4_splat(a); }
K __m128i _mm_setr_epi32(int a, int b, int c, int d) { return (__m128i)wasm_i32x4_make(a, b, c, d); }
K __m128i _mm_load_si128(const __m128i* p) { return *p; }
K __m128i _mm_cmpeq_epi32(__m128i a, __m128i b) { return (__m128i)wasm_i32x4_eq((v128_t)a, (v128_t)b); }
K __m128i _mm_cmplt_epi32(__m128i a, __m128i b) { return (__m128i)wasm_i32x4_lt((v128_t)a, (v128_t)b); }
K __m128i _mm_or_si128(__m128i a, __m128i b) { return (__m128i)wasm_v128_or((v128_t)a, (v128_t)b); }
K __m128i _mm_slli_epi32(__m128i a, int n) { return (__m128i)wasm_i32x4_shl((v128_t)a, n); }
K __m128 _mm_castsi128_ps(__m128i a) { return (__m128)a; }
K __m128i _mm_castps_si128(__m128 a) { return (__m128i)a; }
#undef K
