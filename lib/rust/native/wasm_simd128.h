// codec.c is written for WebAssembly. This header gives the few SIMD operations it uses to a native compiler (GCC or clang), so that the
// converter runs the very same source file. x86-64 uses SSE4.1, everything else plain loops, which the compiler turns into its own SIMD.
// SRP_PLAIN forces the plain loops (used to test them)
#ifndef SRP_NATIVE_SIMD
#define SRP_NATIVE_SIMD
#include <string.h>
#define SI static inline __attribute__((always_inline))
#if defined(__SSE4_1__) && !defined(SRP_PLAIN)
#include <smmintrin.h>
typedef __m128i v128_t;
#define PD(v) _mm_castsi128_pd(v)
SI v128_t wasm_i32x4_splat(int v) { return _mm_set1_epi32(v); }
SI v128_t wasm_i64x2_splat(long long v) { return _mm_set1_epi64x(v); }
SI v128_t wasm_f64x2_splat(double v) { return _mm_castpd_si128(_mm_set1_pd(v)); }
#define wasm_i32x4_const(a, b, c, d) _mm_setr_epi32(a, b, c, d)
#define wasm_i32x4_const_splat(a) _mm_set1_epi32(a)
SI v128_t wasm_i32x4_add(v128_t a, v128_t b) { return _mm_add_epi32(a, b); }
SI v128_t wasm_i32x4_sub(v128_t a, v128_t b) { return _mm_sub_epi32(a, b); }
SI v128_t wasm_i32x4_mul(v128_t a, v128_t b) { return _mm_mullo_epi32(a, b); }
SI v128_t wasm_i16x8_sub(v128_t a, v128_t b) { return _mm_sub_epi16(a, b); }
SI v128_t wasm_i32x4_dot_i16x8(v128_t a, v128_t b) { return _mm_madd_epi16(a, b); }
SI v128_t wasm_i32x4_min(v128_t a, v128_t b) { return _mm_min_epi32(a, b); }
SI v128_t wasm_i32x4_max(v128_t a, v128_t b) { return _mm_max_epi32(a, b); }
SI v128_t wasm_u32x4_min(v128_t a, v128_t b) { return _mm_min_epu32(a, b); }
SI v128_t wasm_u32x4_max(v128_t a, v128_t b) { return _mm_max_epu32(a, b); }
#define wasm_i32x4_shl(a, n) _mm_slli_epi32(a, n)
SI v128_t wasm_v128_and(v128_t a, v128_t b) { return _mm_and_si128(a, b); }
SI v128_t wasm_v128_or(v128_t a, v128_t b) { return _mm_or_si128(a, b); }
SI v128_t wasm_v128_load(const void *p) { return _mm_loadu_si128((const __m128i *)p); }
SI v128_t wasm_v128_load64_zero(const void *p) { return _mm_loadl_epi64((const __m128i *)p); }
// codec.c only ever loads lane 1
#define wasm_v128_load64_lane(p, v, lane) _mm_castpd_si128(_mm_loadh_pd(PD(v), (const double *)(const void *)(p)))
#define wasm_i32x4_extract_lane(v, i) _mm_extract_epi32(v, i)
#define wasm_i32x4_replace_lane(v, i, x) _mm_insert_epi32(v, x, i)
// lanes 0 to 3 come from a, 4 to 7 from b. codec.c takes the first two from a and the last two from b, or all four from one vector
#define wasm_i32x4_shuffle(a, b, i, j, k, l) _mm_castps_si128(_mm_shuffle_ps(_mm_castsi128_ps(a), _mm_castsi128_ps(b), _MM_SHUFFLE((l) & 3, (k) & 3, (j) & 3, (i) & 3)))
SI v128_t wasm_u16x8_extend_low_u8x16(v128_t a) { return _mm_cvtepu8_epi16(a); }
SI v128_t wasm_u32x4_extend_low_u16x8(v128_t a) { return _mm_cvtepu16_epi32(a); }
SI v128_t wasm_f64x2_convert_low_i32x4(v128_t a) { return _mm_castpd_si128(_mm_cvtepi32_pd(a)); }
SI v128_t wasm_f64x2_div(v128_t a, v128_t b) { return _mm_castpd_si128(_mm_div_pd(PD(a), PD(b))); }
// the values here are means of small numbers and always fit
SI v128_t wasm_i32x4_trunc_sat_f64x2_zero(v128_t a) { return _mm_cvttpd_epi32(PD(a)); }
#else
typedef union { int i[4]; unsigned u[4]; short s[8]; unsigned short h[8]; unsigned char b[16]; long long l[2]; double d[2]; } v128_t;
#define EACH(n, expr) { v128_t r; for (int k = 0; k < n; k++) expr; return r; }
SI v128_t wasm_i32x4_splat(int v) EACH(4, r.i[k] = v)
SI v128_t wasm_i64x2_splat(long long v) EACH(2, r.l[k] = v)
SI v128_t wasm_f64x2_splat(double v) EACH(2, r.d[k] = v)
SI v128_t make4_(int a, int b, int c, int d) { v128_t r; r.i[0] = a; r.i[1] = b; r.i[2] = c; r.i[3] = d; return r; }
#define wasm_i32x4_const(a, b, c, d) make4_(a, b, c, d)
#define wasm_i32x4_const_splat(a) wasm_i32x4_splat(a)
SI v128_t wasm_i32x4_add(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] + b.u[k])
SI v128_t wasm_i32x4_sub(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] - b.u[k])
SI v128_t wasm_i32x4_mul(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] * b.u[k])
SI v128_t wasm_i16x8_sub(v128_t a, v128_t b) EACH(8, r.h[k] = (unsigned short)(a.h[k] - b.h[k]))
SI v128_t wasm_i32x4_dot_i16x8(v128_t a, v128_t b) EACH(4, r.u[k] = (unsigned)(a.s[2 * k] * b.s[2 * k]) + (unsigned)(a.s[2 * k + 1] * b.s[2 * k + 1]))
SI v128_t wasm_i32x4_min(v128_t a, v128_t b) EACH(4, r.i[k] = a.i[k] < b.i[k] ? a.i[k] : b.i[k])
SI v128_t wasm_i32x4_max(v128_t a, v128_t b) EACH(4, r.i[k] = a.i[k] > b.i[k] ? a.i[k] : b.i[k])
SI v128_t wasm_u32x4_min(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] < b.u[k] ? a.u[k] : b.u[k])
SI v128_t wasm_u32x4_max(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] > b.u[k] ? a.u[k] : b.u[k])
SI v128_t wasm_i32x4_shl(v128_t a, int n) EACH(4, r.u[k] = a.u[k] << n)
SI v128_t wasm_v128_and(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] & b.u[k])
SI v128_t wasm_v128_or(v128_t a, v128_t b) EACH(4, r.u[k] = a.u[k] | b.u[k])
SI v128_t wasm_v128_load(const void *p) { v128_t r; memcpy(&r, p, 16); return r; }
SI v128_t wasm_v128_load64_zero(const void *p) { v128_t r; r.l[1] = 0; memcpy(&r, p, 8); return r; }
SI v128_t wasm_v128_load64_lane(const void *p, v128_t v, int lane) { memcpy(&v.l[lane], p, 8); return v; }
#define wasm_i32x4_extract_lane(v, k) ((v).i[k])
SI v128_t wasm_i32x4_replace_lane(v128_t v, int k, int x) { v.i[k] = x; return v; }
SI int pick_(v128_t a, v128_t b, int k) { return k < 4 ? a.i[k] : b.i[k - 4]; }
#define wasm_i32x4_shuffle(a, b, i, j, k, l) make4_(pick_(a, b, i), pick_(a, b, j), pick_(a, b, k), pick_(a, b, l))
SI v128_t wasm_u16x8_extend_low_u8x16(v128_t a) EACH(8, r.h[k] = a.b[k])
SI v128_t wasm_u32x4_extend_low_u16x8(v128_t a) EACH(4, r.u[k] = a.h[k])
SI v128_t wasm_f64x2_convert_low_i32x4(v128_t a) EACH(2, r.d[k] = a.i[k])
SI v128_t wasm_f64x2_div(v128_t a, v128_t b) EACH(2, r.d[k] = a.d[k] / b.d[k])
SI v128_t wasm_i32x4_trunc_sat_f64x2_zero(v128_t a) { return make4_((int)a.d[0], (int)a.d[1], 0, 0); }
#endif
#endif
