// SRP draft codec, versions 0.8 to 0.11: thinning, display points, near-neighbour attributes, points in time order. Lossless. Build: see build.sh
// Display points of a node come in segments. Block A of a segment says where the new points sit among the known ones (a count for every gap,
// then the place inside the gap). Block B has height and colour, predicted from the three nearest points of earlier segments, so the points
// of one segment do not depend on each other. Only the first segment of a node, which has nothing earlier, looks at its own last points.
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef signed char i8; typedef long long i64;
#define PB 11
#define TOT (1u << PB)
#define LOW (1u << 16)
#define NSYM 64
#define EX(name) __attribute__((export_name(#name))) name
#define IN static inline __attribute__((always_inline))
IN int width(u32 v) { return v ? 32 - __builtin_clz(v) : 0; }
IN int width64(u64 v) { return v ? 64 - __builtin_clzll(v) : 0; }
IN int max(int a, int b) { return a > b ? a : b; }
IN int min(int a, int b) { return a < b ? a : b; }
static u8 MAG[256]; static u32 WGT[4096], PBASE[64], CBASE[64], S2[1024], S3[1024]; static u8 PBITS[64], CBITS[64]; static int ready;
void EX(init)(void) { if (ready) return; ready = 1;
  for (int v = 0; v < 256; v++) { int d = (i8)v; if (d < 0) d = -d; MAG[v] = d == 0 ? 0 : d < 3 ? 1 : d < 6 ? 2 : d < 12 ? 3 : d < 24 ? 4 : d < 48 ? 5 : 6; }
  for (u32 d = 0; d < 4096; d++) WGT[d] = 65536 / (2 * d + 1);
  for (int i = 0; i < 1024; i++) for (int b = 0; b < 10; b++) if (i >> b & 1) { S2[i] |= 1u << 2 * b; S3[i] |= 1u << 3 * b; }
  for (int t = 0; t < 64; t++) { int k = t >> 1, r = k > 2 ? k - 2 : 0; PBITS[t] = r; PBASE[t] = k < 2 ? k : (u32)(2 | (t & 1)) << r; int q = t >= 12 ? (t - 12) / 4 + 1 : 0; CBITS[t] = q; CBASE[t] = t < 12 ? t : (u32)(4 | (t & 3)) << q; } }
IN u32 weight(u32 d) { if (d < 4096) return WGT[d]; u32 w = 65536 / (2 * d + 1); return w ? w : 1; }

// contexts of the display model. Planar nodes: key = 20 bits (a, b), height h apart. Cubic nodes: key = 30 bits (a, b, h)
enum { FIRST = 0, INGAP = 31, GAPS = 62, CUBIC = 155, HGT = 310, HGT0 = 337, COL = 338, COL0 = 422 };
// contexts of the attribute model
enum { RANK = 0, SAME = 18, MULT = 20, REST = 30, FINE_ = 34, INTY = 40, CLS = 70, PRED = 80, PRR = 93, JN = 94, JS = 95, JE = 98, JR = 101,
  GRP = 102, LOWG = 110, LOWR = 162, LOWB = 210 }; // from GRP on: version 0.11

// ---- bits and tokens
static u64 bb; static int bn; static u8 *bp;
static void put(u32 v, int k) { bb |= (u64)v << bn; bn += k; while (bn >= 8) { *bp++ = (u8)bb; bb >>= 8; bn -= 8; } }
static void put64(u64 v, int k) { if (k > 24) { put((u32)(v & 0xffffff), 24); put64(v >> 24, k - 24); } else put((u32)v & ((1u << k) - 1), k); }
static void openRaw(u8 *raw) { bb = 0; bn = 0; bp = raw; }
static int closeRaw(u8 *raw) { if (bn) *bp++ = (u8)bb; return (int)(bp - raw); }
static u16 posTok(u32 dl, int ctx) { int w = width(dl), t = w * 2 + (w > 1 ? dl >> (w - 2) & 1 : 0); if (w > 2) put64(dl & ((1u << (w - 2)) - 1), w - 2); return (u16)(ctx << 6 | t); }
static u16 numTok(u32 z, int ctx) { if (z < 12) return (u16)(ctx << 6 | z); int k = width(z) - 1; put(z & ((1u << (k - 2)) - 1), k - 2); return (u16)(ctx << 6 | (12 + (k - 3) * 4 + (z >> (k - 2) & 3))); }
IN u32 zig(int s) { return (u32)s << 1 ^ (u32)(s >> 31); } IN int zag(u32 z) { return (int)(z >> 1) ^ -(int)(z & 1); }

// ---- looking around. pt: points of a node in stored order. The points of earlier segments are kept row by row in a small grid,
// so the cells around a point are a few short runs in memory. In the first segment of a node the last OWN points of the segment are looked at.
// The neighbour rules are part of the format; the variants that were measured: git show 44bb396:research/v0.7/codec_knobs.c
typedef struct { short a, b, h, _; u32 c; } Pt; // c: g, r - g, b - g
#define OWN 8
#define CAP 4096 // points of the grid looked at, at most
static int *CS, *CI; static Pt *CP; static int GS, GB, KN; // start of every cell, stored index and copy of the points in grid order
static void grid(const Pt *pt, int q, int *cs, Pt *cp, int *ci) { CS = cs; CP = cp; CI = ci; KN = q; GS = GB = 3; while (GS + GB < 20 && (1 << (20 - GS - GB)) > q) if (GB > GS) GS++; else GB++; const int S = 10 - GS, n = 1 << (20 - GS - GB); for (int i = 0; i <= n + 1; i++) cs[i] = 0;
#define CELL_(p) (((p).b >> GB << S) + ((p).a >> GS))
  for (int i = 0; i < q; i++) cs[CELL_(pt[i]) + 2]++; for (int i = 2; i <= n + 1; i++) cs[i] += cs[i - 1]; for (int i = 0; i < q; i++) { int k = cs[CELL_(pt[i]) + 1]++; cp[k] = pt[i]; ci[k] = i; } }
typedef struct { int n; const Pt *p[3]; int i[3]; u32 d[3]; } Near;
// three nearest points; distance at most 65535, ties go to the one that comes first in the grid (first segment: in the segment). Cubic nodes
// measure in 3D, planar ones in (a, b). The grid is looked at in squares of 3, 5, 9 .. cells around the point, row by row, until they hold
// 3 points; at most CAP points are looked at. Four candidates at a time: key = distance << 16 | slot (the number of the candidate), and a small
// min/max network keeps the three smallest of every lane
IN v128_t dist4(const Pt *p, v128_t o, const int cub) { v128_t x = wasm_v128_load64_lane(&p[1], wasm_v128_load64_zero(&p[0]), 1), y = wasm_v128_load64_lane(&p[3], wasm_v128_load64_zero(&p[2]), 1); x = wasm_i16x8_sub(x, o); y = wasm_i16x8_sub(y, o); x = wasm_i32x4_dot_i16x8(x, x); y = wasm_i32x4_dot_i16x8(y, y); v128_t d = wasm_i32x4_shuffle(x, y, 0, 2, 4, 6); return cub ? wasm_i32x4_add(d, wasm_i32x4_shuffle(x, y, 1, 3, 5, 7)) : d; }
static const u32 LANES[4][4] = {{0, 0, 0, 0}, {0, ~0u, ~0u, ~0u}, {0, 0, ~0u, ~0u}, {0, 0, 0, ~0u}};
IN Near near3(const Pt *pt, int i, int a, int b, int h, const int cub) { u32 m[3]; Near r; const v128_t none = wasm_i32x4_const_splat(-1), o = wasm_i64x2_splat((long long)((u64)(u32)(a & 0xffff | b << 16) | (u64)(u32)(h & 0xffff) << 32)), cap = wasm_i32x4_const_splat(65535); v128_t m0 = none, m1 = none, m2 = none, t0, t1, t2;
#define TRY4(P, slot, left) { v128_t d = wasm_u32x4_min(dist4(P, o, cub), cap), v = wasm_v128_or(wasm_v128_or(wasm_i32x4_shl(d, 16), wasm_i32x4_add(wasm_i32x4_splat(slot), wasm_i32x4_const(0, 1, 2, 3))), wasm_v128_load(LANES[(left) < 4 ? (left) : 0])), u; u = wasm_u32x4_max(v, m0); m0 = wasm_u32x4_min(v, m0); v = wasm_u32x4_max(u, m1); m1 = wasm_u32x4_min(u, m1); m2 = wasm_u32x4_min(v, m2); }
#define MERGE(a0, a1, a2, b0, b1, b2) { v128_t r0 = wasm_u32x4_min(a0, b0), r1 = wasm_u32x4_min(wasm_u32x4_min(a1, b1), wasm_u32x4_max(a0, b0)), r2 = wasm_u32x4_min(wasm_u32x4_min(a2, b2), wasm_u32x4_min(wasm_u32x4_max(a1, b0), wasm_u32x4_max(a0, b1))); t0 = r0; t1 = r1; t2 = r2; }
#define SWAP(v, A, B, C, D) wasm_i32x4_shuffle(v, v, A, B, C, D)
#define BEST() { MERGE(m0, m1, m2, SWAP(m0, 2, 3, 0, 1), SWAP(m1, 2, 3, 0, 1), SWAP(m2, 2, 3, 0, 1)) v128_t s0 = t0, s1 = t1, s2 = t2; MERGE(s0, s1, s2, SWAP(s0, 1, 0, 3, 2), SWAP(s1, 1, 0, 3, 2), SWAP(s2, 1, 0, 3, 2)) m[0] = wasm_i32x4_extract_lane(t0, 0); m[1] = wasm_i32x4_extract_lane(t1, 0); m[2] = wasm_i32x4_extract_lane(t2, 0); }
  if (!KN) { const int own = max(0, i - OWN); for (int k = own; k < i; k += 4) TRY4(&pt[k], k - own, i - k) BEST() r.n = (m[0] != ~0u) + (m[1] != ~0u) + (m[2] != ~0u); for (int k = 0; k < r.n; k++) { r.d[k] = m[k] >> 16; r.i[k] = own + (m[k] & 0xffff); r.p[k] = &pt[r.i[k]]; } return r; }
  // slot: grid index from the first one of the square on. Squares that span more grid entries than a slot holds count the candidates
  // instead (same order), with rs, ro: first grid index and first slot of every row
  const int S = 10 - GS, W = 1 << S, V = 1 << (10 - GB), ca = a >> GS, cb = b >> GB; int rs[1 << 7], ro[1 << 7], nr = 0, base = 0, wide = 0;
  for (int R = 1; ; R *= 2) { const int x0 = max(ca - R, 0), x1 = min(ca + R, W - 1), y0 = max(cb - R, 0), y1 = min(cb + R, V - 1); int seen = 0; m0 = m1 = m2 = none; base = CS[(y0 << S) + x0]; wide = CS[(y1 << S) + x1 + 1] - base > 65536 - 64;
    if (!wide) for (int y = y0; y <= y1; y++) { int k = CS[(y << S) + x0], e = min(CS[(y << S) + x1 + 1], k + CAP - seen); for (int j = k; j < e; j += 4) TRY4(&CP[j], j - base, e - j) seen += e - k; }
    else { nr = 0; for (int y = y0; y <= y1; y++) { int k = CS[(y << S) + x0], e = min(CS[(y << S) + x1 + 1], k + CAP - seen); rs[nr] = k; ro[nr++] = seen; for (int j = k; j < e; j += 4) TRY4(&CP[j], seen + j - k, e - j) seen += e - k; } }
    if (seen >= 3 || (!x0 && !y0 && x1 == W - 1 && y1 == V - 1)) break; }
  BEST() r.n = (m[0] != ~0u) + (m[1] != ~0u) + (m[2] != ~0u); for (int k = 0; k < r.n; k++) { int s = m[k] & 0xffff; if (wide) { int q = nr - 1; while (ro[q] > s) q--; s = rs[q] + s - ro[q]; } else s += base; r.d[k] = m[k] >> 16; r.p[k] = &CP[s]; r.i[k] = CI[s]; } return r; }
IN int spreadClass(int d) { return min(width(d), 8); }
IN int predH(const Near *r, int *ctx) { if (!r->n) { *ctx = HGT0; return 512; } u32 s = 0, w = 0; int lo = 1 << 20, hi = 0; for (int k = 0; k < r->n; k++) { u32 q = weight(r->d[k]); int v = r->p[k]->h; s += q * v; w += q; lo = min(lo, v); hi = max(hi, v); } *ctx = HGT + spreadClass(hi - lo) * 3 + (r->d[0] < 20 ? 0 : r->d[0] < 167 ? 1 : 2); return (int)((double)(2 * s + w) / (double)(2 * w)); }
typedef struct { u8 p[3], x[3]; int base; } Col;
// mean of the neighbours, weighted by 65536 / (2 d + 1), rounded to nearest; r - g and b - g are shifted to 0..255 first. d as in near3:
// planar nodes do not use the height of the point, so the colour can be predicted before the height is known
IN Col predC(const Near *r, int a, int b, int h, const int cub) { Col o; if (!r->n) { o.p[0] = 128; o.p[1] = o.p[2] = 0; o.x[0] = o.x[1] = o.x[2] = 0; o.base = -1; return o; } u32 w = 0, dm = ~0u; v128_t s = wasm_i32x4_const_splat(0), lo = wasm_i32x4_const_splat(255), hi = s;
  for (int k = 0; k < r->n; k++) { const Pt *q = r->p[k]; int x = q->a - a, y = q->b - b, z = cub ? q->h - h : 0; u32 d = x * x + y * y + z * z, g = weight(d); if (d < dm) dm = d; w += g; v128_t v = wasm_u32x4_extend_low_u16x8(wasm_u16x8_extend_low_u8x16(wasm_i32x4_splat((int)(q->c ^ 0x808000u)))); v = wasm_v128_and(v, wasm_i32x4_const(255, 255, 255, 0)); s = wasm_i32x4_add(s, wasm_i32x4_mul(v, wasm_i32x4_splat((int)g))); lo = wasm_i32x4_min(lo, v); hi = wasm_i32x4_max(hi, v); }
  v128_t num = wasm_i32x4_add(wasm_i32x4_shl(s, 1), wasm_i32x4_splat((int)w)), den = wasm_f64x2_splat((double)(2 * w)), q0 = wasm_f64x2_div(wasm_f64x2_convert_low_i32x4(num), den), q1 = wasm_f64x2_div(wasm_f64x2_convert_low_i32x4(wasm_i32x4_shuffle(num, num, 2, 3, 2, 3)), den); v128_t i0 = wasm_i32x4_trunc_sat_f64x2_zero(q0), i1 = wasm_i32x4_trunc_sat_f64x2_zero(q1), df = wasm_i32x4_min(wasm_i32x4_sub(hi, lo), wasm_i32x4_const_splat(127));
  o.p[0] = wasm_i32x4_extract_lane(i0, 0); o.p[1] = wasm_i32x4_extract_lane(i0, 1) ^ 128; o.p[2] = wasm_i32x4_extract_lane(i1, 0) ^ 128; o.x[0] = MAG[wasm_i32x4_extract_lane(df, 0)]; o.x[1] = MAG[wasm_i32x4_extract_lane(df, 1)]; o.x[2] = MAG[wasm_i32x4_extract_lane(df, 2)]; o.base = COL + (dm < 8 ? 0 : dm < 30 ? 21 : dm < 120 ? 42 : 63); return o; }

// ---- encoder: tokens of one segment. K: 30-bit sort keys, planar = morton2(a, b) << 10 | h, cubic = morton3(a, b, h)
u32 EX(sortKey)(int a, int b, int h, int cub) { return cub ? S3[a] | S3[b] << 1 | S3[h] << 2 : (S2[a] | S2[b] << 1) << 10 | h; }
#define KEY(k) (cub ? (k) : (k) >> 10)
int EX(tokA)(int cub, int q, const u32 *M, int m, const u32 *K, u16 *tok, u8 *raw, int *count) { openRaw(raw); const u16 *t0 = tok; const int o = cub ? CUBIC : 0; const u32 END = (1u << (cub ? 30 : 20)) - 1;
  if (!q) { u32 pm = 0; int w1 = 12, w2 = 12; for (int i = 0; i < m; i++) { u32 dl = KEY(K[i]) - pm; pm += dl; *tok++ = posTok(dl, o + FIRST + ((w1 + w2 + 1) >> 1)); w2 = w1; w1 = width(dl); } }
  else { int j = 0, pv = 0; for (int i = 0; i <= q; i++) { u32 lo = i ? M[i - 1] : 0, hi = i < q ? M[i] : END; int k = 0; while (j < m && (i == q || KEY(K[j]) < hi)) { k++; j++; } int c = o + GAPS + width(hi - lo) * 3 + min(pv, 2); pv = k; if (k < 63) *tok++ = (u16)(c << 6 | k); else { *tok++ = (u16)(c << 6 | 63); put(k - 63, 24); } } while ((tok - t0) & 3) *tok++ = (o + GAPS) << 6;
    j = 0; for (int i = 0; i <= q; i++) { u32 lo = i ? M[i - 1] : 0, hi = i < q ? M[i] : END; while (j < m && (i == q || KEY(K[j]) < hi)) { u32 k = KEY(K[j++]); *tok++ = posTok(k - lo, o + INGAP + width(hi - lo)); lo = k; } } }
  while ((tok - t0) & 3) *tok++ = (o + (q ? INGAP : FIRST)) << 6; *count = (int)(tok - t0); return closeRaw(raw); }
void EX(mergeKeys)(int q, const u32 *M, int m, const u32 *P, u32 *M2) { int i = 0, j = 0; while (i < q || j < m) *M2++ = j >= m || (i < q && M[i] <= P[j]) ? M[i++] : P[j++]; }
// points at..at+m of pt are the new ones; the grid is rebuilt for every segment, its cell size follows the number of points
int EX(tokB)(int cub, int at, int m, const Pt *pt, int *hd, Pt *cp, int *ci, u16 *tok, u8 *raw) { openRaw(raw); grid(pt, at, hd, cp, ci);
  for (int i = at; i < at + m; i++) { const Pt *p = &pt[i]; Near r = near3(pt, i, p->a, p->b, p->h, cub); int c = HGT0; if (cub) *tok++ = c << 6; else { int v = predH(&r, &c); *tok++ = numTok(zig(p->h - v), c); }
    Col o = predC(&r, p->a, p->b, p->h, cub); int g = 0; for (int k = 0; k < 3; k++) { i8 e = (i8)((p->c >> 8 * k) - o.p[k]); int x = k ? max(g, o.x[k]) : o.x[0]; *tok++ = numTok(zig(e), o.base < 0 ? COL0 + k : o.base + 7 * k + x); if (!k) { g = MAG[(u8)e]; g = g > 1 ? g : o.x[0] > 0 ? o.x[0] - 1 : 0; } } }
  return closeRaw(raw); }

// ---- rANS, four states in turn, one static model per file
void EX(cumulate)(const u16 *freq, u16 *cum, int nctx) { for (int c = 0; c < nctx; c++) { u32 s = 0; for (int k = 0; k < NSYM; k++) { cum[c * NSYM + k] = (u16)s; s += freq[c * NSYM + k]; } } }
// out: 4 states, word count, words; the raw bits follow. count is a multiple of 4
int EX(encode)(int count, const u16 *tok, const u16 *freq, const u16 *cum, u16 *scratch, u8 *out) { u32 x[4] = {LOW, LOW, LOW, LOW}; int w = 0;
  for (int i = count - 1; i >= 0; i--) { u32 t = tok[i], f = freq[t], *q = &x[i & 3]; if (!f) return -1; if (*q >= (((u64)(LOW >> PB) << 16) * f)) { scratch[w++] = (u16)*q; *q >>= 16; } *q = ((*q / f) << PB) + *q % f + cum[t]; }
  u32 *h = (u32 *)out; for (int k = 0; k < 4; k++) h[k] = x[k]; h[4] = w; u16 *o = (u16 *)(out + 20); for (int k = 0; k < w; k++) o[k] = scratch[w - 1 - k]; return 20 + 2 * w; }
// T: per context 64 words (frequency, start) and 2048 bytes (symbol of every slot): small enough to stay in the cache
#define CTX (NSYM + TOT / 4)
void EX(tables)(const u16 *freq, u32 *T, int nctx) { for (int c = 0; c < nctx; c++) { u32 s = 0, *t = T + c * CTX; u8 *b = (u8 *)(t + NSYM); for (int k = 0; k < NSYM; k++) { u32 f = freq[c * NSYM + k]; t[k] = f | s << 16; for (u32 j = 0; j < f; j++) b[s + j] = (u8)k; s += f; } } }
IN u64 load64(const u8 *p) { u64 v; __builtin_memcpy(&v, p, 8); return v; }
// branch-free: renormalisation and raw bits are data dependent, so branches would mispredict all the time
#define SYM(q, ctx, t) { const u32 *t_ = T + (ctx) * CTX; u32 s_ = q & (TOT - 1); t = ((const u8 *)(t_ + NSYM))[s_]; u32 e = t_[t]; q = (e & 0xffff) * (q >> PB) + s_ - (e >> 16); u32 n_ = q << 16 | *w, l_ = q < LOW; q = l_ ? n_ : q; w += l_; }
#define FILL() { rp += used >> 3; used &= 7; acc = load64(rp) >> used; }
#define OPEN(in) const u32 *h_ = (const u32 *)(in); u32 x0 = h_[0], x1 = h_[1], x2 = h_[2], x3 = h_[3], t; const u16 *w = (const u16 *)((in) + 20); const u8 *rp = (in) + 20 + 2 * h_[4]; u64 acc; int used = 0;
IN u32 posVal(u32 t, u64 *a, int *u) { int r = PBITS[t]; u32 v = PBASE[t] + (u32)(*a & ((1ull << r) - 1)); *a >>= r; *u += r; return v; }
IN u32 numVal(u32 t, u64 *a, int *u) { int r = CBITS[t]; u32 v = CBASE[t] + (u32)(*a & ((1ull << r) - 1)); *a >>= r; *u += r; return v; }

// block A: P gets the keys of the new points in order
void EX(decA)(int cub, int q, int m, const u8 *in, const u32 *T, const u32 *M, u32 *cnt, u32 *P) { OPEN(in) const int o = cub ? CUBIC : 0; const u32 END = (1u << (cub ? 30 : 20)) - 1;
  if (!q) { u32 pm = 0; int w1 = 12, w2 = 12;
#define KEY1(x) if (i < m) { FILL(); SYM(x, o + FIRST + ((w1 + w2 + 1) >> 1), t); w2 = w1; w1 = t >> 1; pm += posVal(t, &acc, &used); P[i++] = pm; }
    for (int i = 0; i < m;) { KEY1(x0) KEY1(x1) KEY1(x2) KEY1(x3) } return; }
  { u32 lo = 0, pv = 0;
#define GAP(x, k) { u32 hi = (k) < q ? M[k] : END; SYM(x, o + GAPS + width(hi - lo) * 3 + min(pv, 2), t); if (t == 63) { FILL(); t += (u32)(acc & 0xffffff); used += 24; } cnt[k] = pv = t; lo = hi; }
    int i = 0; for (; i + 3 <= q; i += 4) { GAP(x0, i) GAP(x1, i + 1) GAP(x2, i + 2) GAP(x3, i + 3) }
    int r = i; if (i <= q) { GAP(x0, i) i++; } if (i <= q) { GAP(x1, i) i++; } if (i <= q) { GAP(x2, i) i++; } if (i > r) for (int k = i - r; k < 4; k++) { u32 *x = k == 1 ? &x1 : k == 2 ? &x2 : &x3; SYM(*x, o + GAPS, t); } }
  // a damaged block may name more points than m: P has room for m only
  u32 xs[4] = {x0, x1, x2, x3}; int n = 0; for (int i = 0; i <= q; i++) { u32 k = cnt[i]; if (k > (u32)(m - n)) k = (u32)(m - n); if (!k) continue; u32 lo = i ? M[i - 1] : 0, hi = i < q ? M[i] : END; do { u32 x = xs[n & 3]; FILL(); SYM(x, o + INGAP + width(hi - lo), t); xs[n & 3] = x; lo += posVal(t, &acc, &used); P[n++] = lo; } while (--k); }
}
IN u32 comp2(u32 v) { v &= 0x55555555; v = (v ^ v >> 1) & 0x33333333; v = (v ^ v >> 2) & 0x0f0f0f0f; v = (v ^ v >> 4) & 0x00ff00ff; return (v ^ v >> 8) & 0xffff; }
IN u32 comp3(u32 v) { v &= 0x09249249; v = (v ^ v >> 2) & 0x030c30c3; v = (v ^ v >> 4) & 0x0300f00f; v = (v ^ v >> 8) & 0xff0000ff; return (v ^ v >> 16) & 0x3ff; }
// block B: adds points at..at+m to pt and writes them for the GPU. ax: the axis of h; pos 10:10:10, rgba 8:8:8:8
// After the first segment, all predictions of a segment come first, in any order (later: several threads, SIMD). They wait in pt (h: height
// and its context, _: colour contexts, c: colour), then the entropy decoder runs alone.
// Planar nodes weigh the neighbours alike for height and colour (weight(d) is 1 for every d >= 32768, so the cap of near3 changes nothing),
// so one set of divisions gives all four means. Same results as predH and predC
IN void wait_(Pt *p, const Near *r, int a, int b, int h, const int cub) { int c = HGT0, v = 0, bc; Col o;
  if (!cub && r->n) { u32 w = 0; int lo = 1 << 20, hi = 0; v128_t s = wasm_i32x4_const_splat(0), cl = wasm_i32x4_const_splat(255), ch = s;
    for (int k = 0; k < r->n; k++) { const Pt *q = r->p[k]; u32 g = weight(r->d[k]); int y = q->h; w += g; lo = min(lo, y); hi = max(hi, y); v128_t u = wasm_u32x4_extend_low_u16x8(wasm_u16x8_extend_low_u8x16(wasm_i32x4_splat((int)(q->c ^ 0x808000u)))); u = wasm_v128_and(u, wasm_i32x4_const(255, 255, 255, 0)); cl = wasm_i32x4_min(cl, u); ch = wasm_i32x4_max(ch, u); u = wasm_i32x4_replace_lane(u, 3, y); s = wasm_i32x4_add(s, wasm_i32x4_mul(u, wasm_i32x4_splat((int)g))); }
    v128_t num = wasm_i32x4_add(wasm_i32x4_shl(s, 1), wasm_i32x4_splat((int)w)), den = wasm_f64x2_splat((double)(2 * w)), i0 = wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_div(wasm_f64x2_convert_low_i32x4(num), den)), i1 = wasm_i32x4_trunc_sat_f64x2_zero(wasm_f64x2_div(wasm_f64x2_convert_low_i32x4(wasm_i32x4_shuffle(num, num, 2, 3, 2, 3)), den)), df = wasm_i32x4_min(wasm_i32x4_sub(ch, cl), wasm_i32x4_const_splat(127));
    const u32 d0 = r->d[0]; v = wasm_i32x4_extract_lane(i1, 1); c = HGT + spreadClass(hi - lo) * 3 + (d0 < 20 ? 0 : d0 < 167 ? 1 : 2); o.p[0] = wasm_i32x4_extract_lane(i0, 0); o.p[1] = wasm_i32x4_extract_lane(i0, 1) ^ 128; o.p[2] = wasm_i32x4_extract_lane(i1, 0) ^ 128; o.x[0] = MAG[wasm_i32x4_extract_lane(df, 0)]; o.x[1] = MAG[wasm_i32x4_extract_lane(df, 1)]; o.x[2] = MAG[wasm_i32x4_extract_lane(df, 2)]; bc = d0 < 8 ? 0 : d0 < 30 ? 1 : d0 < 120 ? 2 : 3; }
  else { if (!cub) v = predH(r, &c); o = predC(r, a, b, h, cub); bc = o.base < 0 ? 4 : (o.base - COL) / 21; }
  if (!cub) p->h = (short)(v | (c - HGT) << 10); p->_ = (short)(bc | o.x[0] << 3 | o.x[1] << 6 | o.x[2] << 9); p->c = o.p[0] | o.p[1] << 8 | o.p[2] << 16; }
IN void decB_(const int cub, int at, int m, const u8 *in, const u32 *T, const u32 *P, Pt *pt, int *hd, Pt *cp, int *ci) { OPEN(in) grid(pt, at, hd, cp, ci);
  if (at) {
    for (int i = at; i < at + m; i++) { u32 k = P[i - at]; int a, b, h; if (cub) { a = comp3(k); b = comp3(k >> 1); h = comp3(k >> 2); } else { a = comp2(k); b = comp2(k >> 1); h = 0; } Near r = near3(pt, i, a, b, h, cub); pt[i].a = a; pt[i].b = b; pt[i].h = h; wait_(&pt[i], &r, a, b, h, cub); }
    for (int i = at; i < at + m; i++) { const u32 q = (u16)pt[i].h, w2 = (u16)pt[i]._, pc = pt[i].c, bc = w2 & 7; const int z = bc == 4, base = COL + 21 * (int)bc, m0 = w2 >> 3 & 7, m1 = w2 >> 6 & 7, m2 = w2 >> 9 & 7; int h = pt[i].h, g; u32 e, c; FILL();
      if (cub) { SYM(x0, HGT0, t); } else { SYM(x0, HGT + (q >> 10), t); h = ((int)(q & 1023) + zag(numVal(t, &acc, &used))) & 1023; }
      SYM(x1, z ? COL0 : base + m0, t); e = zag(numVal(t, &acc, &used)); c = ((pc & 255) + e) & 255; g = MAG[(u8)e]; g = g > 1 ? g : m0 > 0 ? m0 - 1 : 0;
      SYM(x2, z ? COL0 + 1 : base + 7 + max(g, m1), t); c |= (((pc >> 8 & 255) + zag(numVal(t, &acc, &used))) & 255) << 8; SYM(x3, z ? COL0 + 2 : base + 14 + max(g, m2), t); c |= (((pc >> 16) + zag(numVal(t, &acc, &used))) & 255) << 16;
      pt[i].h = h; pt[i]._ = 0; pt[i].c = c; }
    return; }
  for (int j = 0; j < m; j++) { u32 k = P[j]; int a, b, h; if (cub) { a = comp3(k); b = comp3(k >> 1); h = comp3(k >> 2); } else { a = comp2(k); b = comp2(k >> 1); h = 0; } int i = at + j; Near r = near3(pt, i, a, b, h, cub); FILL();
    if (cub) { SYM(x0, HGT0, t); } else { int c, v = predH(&r, &c); SYM(x0, c, t); h = (v + zag(numVal(t, &acc, &used))) & 1023; }
    Col o = predC(&r, a, b, h, cub); int z = o.base < 0; u32 e, c; int g; SYM(x1, z ? COL0 : o.base + o.x[0], t); e = zag(numVal(t, &acc, &used)); c = (o.p[0] + e) & 255; g = MAG[(u8)e]; g = g > 1 ? g : o.x[0] > 0 ? o.x[0] - 1 : 0;
    SYM(x2, z ? COL0 + 1 : o.base + 7 + max(g, o.x[1]), t); c |= ((o.p[1] + zag(numVal(t, &acc, &used))) & 255) << 8; SYM(x3, z ? COL0 + 2 : o.base + 14 + max(g, o.x[2]), t); c |= ((o.p[2] + zag(numVal(t, &acc, &used))) & 255) << 16;
    pt[i].a = a; pt[i].b = b; pt[i].h = h; pt[i]._ = 0; pt[i].c = c; } }
void EX(decB)(int cub, int ax, int at, int m, const u8 *in, const u32 *T, const u32 *P, Pt *pt, int *hd, Pt *cp, int *ci, u32 *pos, u32 *rgba) { if (cub) decB_(1, at, m, in, T, P, pt, hd, cp, ci); else decB_(0, at, m, in, T, P, pt, hd, cp, ci);
  const int sa = ax == 0 ? 10 : 0, sb = ax == 2 ? 10 : 20, sh = 10 * ax; for (int j = 0; j < m; j++) { const Pt *p = &pt[at + j]; u32 c = p->c, g = c & 255; pos[j] = (u32)p->a << sa | (u32)p->b << sb | (u32)p->h << sh; rgba[j] = ((g + (c >> 8)) & 255) | g << 8 | ((g + (c >> 16)) & 255) << 16 | 0xff000000u; } }
// fills pt from positions that are already decoded, for the attribute decoders
void EX(fillPt)(int n, int ax, const u32 *pos, Pt *pt) { const int sa = ax == 0 ? 10 : 0, sb = ax == 2 ? 10 : 20, sh = 10 * ax; for (int j = 0; j < n; j++) { pt[j].a = pos[j] >> sa & 1023; pt[j].b = pos[j] >> sb & 1023; pt[j].h = pos[j] >> sh & 1023; pt[j]._ = 0; pt[j].c = 0; } }

// ---- intensity and class, in stored order, from the same three neighbours
IN int predI(const u16 *I, const Near *r, const Pt *p, int *ctx) { if (!r->n) { *ctx = INTY + 29; return 0; } u64 s = 0, w = 0; u32 dm = ~0u; int lo = 65536, hi = 0; for (int k = 0; k < r->n; k++) { const Pt *q = r->p[k]; int x = q->a - p->a, y = q->b - p->b, z = q->h - p->h; u32 d = x * x + y * y + z * z, g = weight(d); dm = d < dm ? d : dm; int v = I[r->i[k]]; s += (u64)g * v; w += g; lo = min(lo, v); hi = max(hi, v); } *ctx = INTY + min(width(hi - lo), 8) * 3 + (dm < 20 ? 0 : dm < 167 ? 1 : 2); return (int)((2 * s + w) / (2 * w)); }
// base, mark: the contexts, and the value that has a set of its own
IN int predK(const u8 *C, const Near *r, int *ctx, const int base, const int mark) { if (!r->n) { *ctx = base; return mark - 1; } int a = C[r->i[0]], b = r->n > 1 ? C[r->i[1]] : a, c = r->n > 2 ? C[r->i[2]] : b, v = b == c ? b : a, same = (a == v) + (b == v) + (c == v); *ctx = base + same + (v == mark ? 4 : 0); return v; }
int EX(tokStyle)(int cub, int nseg, const int *cnt, const Pt *pt, const u16 *I, const u8 *C, int *hd, Pt *cp, int *ci, u16 *tok, u8 *raw, int *count) { openRaw(raw); const u16 *t0 = tok; int at = 0;
  for (int s = 0; s < nseg; s++) { grid(pt, at, hd, cp, ci); for (int e = at + cnt[s]; at < e; at++) { Near r = near3(pt, at, pt[at].a, pt[at].b, pt[at].h, cub); int c; if (I) { int v = predI(I, &r, &pt[at], &c); *tok++ = numTok(zig((short)(I[at] - v)) & 0xffff, c); } if (C) { int v = predK(C, &r, &c, CLS, 2); if (C[at] == v) *tok++ = (u16)(c << 6); else if (C[at] < 62) *tok++ = (u16)(c << 6 | (2 + C[at])); else { *tok++ = (u16)(c << 6 | 1); put(C[at], 8); } } } }
  while ((tok - t0) & 3) *tok++ = CLS << 6; *count = (int)(tok - t0); return closeRaw(raw); }
#define NEXT(ctx) { u32 x_ = xs[ti & 3]; FILL(); SYM(x_, ctx, t); xs[ti++ & 3] = x_; }
void EX(decStyle)(int cub, int nseg, const int *cnt, const u8 *in, const u32 *T, const Pt *pt, u16 *I, u8 *C, int *hd, Pt *cp, int *ci) { OPEN(in) u32 xs[4] = {x0, x1, x2, x3}; int ti = 0, at = 0;
  for (int s = 0; s < nseg; s++) { grid(pt, at, hd, cp, ci); for (int e = at + cnt[s]; at < e; at++) { Near r = near3(pt, at, pt[at].a, pt[at].b, pt[at].h, cub); int c; if (I) { int v = predI(I, &r, &pt[at], &c); NEXT(c) I[at] = (u16)(v + zag(numVal(t, &acc, &used))); } if (C) { int v = predK(C, &r, &c, CLS, 2); NEXT(c) if (!t) C[at] = v; else if (t > 1) C[at] = t - 2; else { FILL(); C[at] = (u8)acc; used += 8; } } } } }

// ---- version 0.11: the scanner of every point, and its intensity from neighbours of the same scanner. Two scanners over one place measure on
// different scales, so a neighbour of the other one tells nothing. Step after step: the scanners of its points, then scanner after scanner the
// intensities. I: numbers in the list of values of the scanner (null: none). ng = 1: one scanner, nothing is said about it.
// Q, J: room for the points of one scanner
IN int only(const Pt *pt, const u16 *I, const u8 *G, int k, int at, int end, Pt *Q, u16 *J, int *known) { int m = 0; for (int i = 0; i < end; i++) { if (i == at) *known = m; Q[m] = pt[i]; J[m] = I[i]; m += G[i] == k; } if (at >= end) *known = m; return m; }
int EX(tokScan)(int cub, int nseg, const int *cnt, const Pt *pt, const u16 *I, const u8 *G, int ng, int *hd, Pt *cp, int *ci, Pt *Q, u16 *J, u16 *tok, u8 *raw, int *count) { openRaw(raw); const u16 *t0 = tok; int at = 0;
  for (int s = 0; s < nseg; s++) { const int end = at + cnt[s]; if (ng > 1) { grid(pt, at, hd, cp, ci); for (int i = at; i < end; i++) { Near r = near3(pt, i, pt[i].a, pt[i].b, pt[i].h, cub); int c, v = predK(G, &r, &c, GRP, 1); *tok++ = (u16)(c << 6 | (G[i] == v ? 0 : 1 + G[i])); } }
    if (I) for (int k = 0; k < ng; k++) { int q = at, m = end; const Pt *p = pt; const u16 *V = I; if (ng > 1) { m = only(pt, I, G, k, at, end, Q, J, &q); p = Q; V = J; } if (q == m) continue; grid(p, q, hd, cp, ci);
      for (int i = q; i < m; i++) { Near r = near3(p, i, p[i].a, p[i].b, p[i].h, cub); int c, v = predI(V, &r, &p[i], &c); *tok++ = numTok(zig((short)(V[i] - v)) & 0xffff, c); } }
    at = end; }
  while ((tok - t0) & 3) *tok++ = GRP << 6; *count = (int)(tok - t0); return closeRaw(raw); }
// returns 0 if a scanner is not one of the ng
int EX(decScan)(int cub, int nseg, const int *cnt, const u8 *in, const u32 *T, const Pt *pt, u16 *I, u8 *G, int ng, int *hd, Pt *cp, int *ci, Pt *Q, u16 *J) { OPEN(in) u32 xs[4] = {x0, x1, x2, x3}; int ti = 0, at = 0;
  for (int s = 0; s < nseg; s++) { const int end = at + cnt[s]; if (ng > 1) { grid(pt, at, hd, cp, ci); for (int i = at; i < end; i++) { Near r = near3(pt, i, pt[i].a, pt[i].b, pt[i].h, cub); int c, v = predK(G, &r, &c, GRP, 1); NEXT(c) v = t ? (int)t - 1 : v; if (v >= ng) return 0; G[i] = (u8)v; } }
    if (I) for (int k = 0; k < ng; k++) { int q = at, m = end; const Pt *p = pt; u16 *V = I; if (ng > 1) { m = only(pt, I, G, k, at, end, Q, J, &q); p = Q; V = J; } if (q == m) continue; grid(p, q, hd, cp, ci);
      for (int i = q; i < m; i++) { Near r = near3(p, i, p[i].a, p[i].b, p[i].h, cub); int c, v = predI(V, &r, &p[i], &c); NEXT(c) V[i] = (u16)(v + zag(numVal(t, &acc, &used))); }
      if (ng > 1) for (int i = at, j = q; i < end; i++) if (G[i] == k) I[i] = J[j++]; }
    at = end; }
  return 1; }

// ---- version 0.11: the lower 2 bits of the colours, from the whole colours of the same three neighbours. The upper bits are known, so the context
// says where the predicted colour lies from the first of the four that are left. pt.c: r, g, b as 8:8:8; the decoder adds the low bits as it goes.
// L: r | g << 2 | b << 4
typedef struct { int r, b, sr, sb; } Diff;
IN int clampTo(int v, int lo, int hi) { return min(max(v, lo), hi) - lo; }
IN Diff diffs(const Near *n) { Diff o = { 0, 0, 3, 3 }; if (!n->n) return o; u32 w = 0, sr = 0, sb = 0; int r0 = 512, r1 = 0, b0 = 512, b1 = 0; for (int k = 0; k < n->n; k++) { const u32 c = n->p[k]->c, g = weight(n->d[k]); const int y = (int)(c >> 8 & 255) - 256, r = (int)(c & 255) - y, b = (int)(c >> 16 & 255) - y; w += g; sr += g * (u32)r; sb += g * (u32)b; r0 = min(r0, r); r1 = max(r1, r); b0 = min(b0, b); b1 = max(b1, b); }
  o.r = (int)((2 * (u64)sr + w) / (2 * (u64)w)) - 256; o.b = (int)((2 * (u64)sb + w) / (2 * (u64)w)) - 256; o.sr = min(width(r1 - r0), 3); o.sb = min(width(b1 - b0), 3); return o; }
// the contexts of the three. hr, hg, hb: the upper bits; g, r: the whole values, once they are known
IN int lowG(const Diff *d, int hr, int hg, int hb) { return LOWG + clampTo((hr - d->r + hb - d->b - 2 * hg + 1) >> 1, -6, 6) * 4 + max(d->sr, d->sb); }
IN int lowR(const Diff *d, int hr, int g) { return LOWR + clampTo(g + d->r - hr, -4, 7) * 4 + d->sr; }
IN int lowB(const Diff *d, int hb, int g, int r) { const int e = r - g - d->r; return LOWB + clampTo(g + d->b + (e > 0) - (e < 0) - hb, -4, 7) * 4 + d->sb; }
#define UPPER(c) const int hr = (c) & 252, hg = (c) >> 8 & 252, hb = (c) >> 16 & 252;
int EX(tokLow)(int cub, int nseg, const int *cnt, const Pt *pt, int *hd, Pt *cp, int *ci, u16 *tok) { const u16 *t0 = tok; int at = 0;
  for (int s = 0; s < nseg; s++) { grid(pt, at, hd, cp, ci); for (int e = at + cnt[s]; at < e; at++) { Near n = near3(pt, at, pt[at].a, pt[at].b, pt[at].h, cub); const Diff d = diffs(&n); const u32 c = pt[at].c; UPPER(c) const int r = c & 255, g = c >> 8 & 255;
    *tok++ = (u16)(lowG(&d, hr, hg, hb) << 6 | (g & 3)); *tok++ = (u16)(lowR(&d, hr, g) << 6 | (r & 3)); *tok++ = (u16)(lowB(&d, hb, g, r) << 6 | (c >> 16 & 3)); } }
  while ((tok - t0) & 3) *tok++ = LOWG << 6; return (int)(tok - t0); }
void EX(decLow)(int cub, int nseg, const int *cnt, const u8 *in, const u32 *T, Pt *pt, u8 *L, int *hd, Pt *cp, int *ci) { OPEN(in) (void)rp; (void)acc; (void)used; u32 xs[4] = {x0, x1, x2, x3}; int ti = 0, at = 0;
#define NEXTLOW(ctx) { u32 x_ = xs[ti & 3]; SYM(x_, ctx, t); xs[ti++ & 3] = x_; t &= 3; }
  for (int s = 0; s < nseg; s++) { grid(pt, at, hd, cp, ci); for (int e = at + cnt[s]; at < e; at++) { Near n = near3(pt, at, pt[at].a, pt[at].b, pt[at].h, cub); const Diff d = diffs(&n); const u32 c = pt[at].c; UPPER(c)
    NEXTLOW(lowG(&d, hr, hg, hb)) const int g = hg | (int)t; NEXTLOW(lowR(&d, hr, g)) const int r = hr | (int)t; NEXTLOW(lowB(&d, hb, g, r)) const int b = hb | (int)t; pt[at].c = (u32)(r | g << 8 | b << 16); L[at] = (u8)((r & 3) | (g & 3) << 2 | (b & 3) << 4); } } }
// pt.c from the colours of decB, for decLow. v: RGBA with the upper 6 bits of every colour
void EX(fillColor)(int n, const u32 *v, Pt *pt) { for (int i = 0; i < n; i++) pt[i].c = (v[i] & 0x3f3f3f) << 2; }

// ---- time order. The next point in time is named by its rank: how many unused points lie closer to the place where the scan is expected to be.
// Times are steps of a clock (unit, found by the converter; 0 = steps of the last bit) and a multiple of the pulse period plus a small rest
#define REACH 12
#define CELL 1 // the cells are 2^CELL times as wide as those of GS
#define DIST(j) ((u64)((pt[j].a - a) * (pt[j].a - a) + (pt[j].b - b) * (pt[j].b - b)) << 32 | (u32)(j))
// The coder asks for ranks only. Cells are twice as wide as GS says, which is what the reach goes by: E holds
// the points of every cell side by side, pv the end of every cell, nx the place of every point, -1 once it is taken. Cells that lie wholly inside or outside the circle
// are not looked into
static void gridRank(int n, const Pt *pt, int *hd, int *nx, int *pv, Pt *E) { GS = 3; while (GS < 9 && (1 << 2 * (10 - GS)) * 2 > n) GS++; const int G = GS + CELL; int c = 1 << 2 * (10 - G); for (int i = 0; i < c; i++) pv[i] = 0; for (int i = 0; i < n; i++) pv[(pt[i].b >> G << (10 - G)) + (pt[i].a >> G)]++; for (int i = 0, at = 0; i < c; i++) { hd[i] = at; at += pv[i]; pv[i] = hd[i]; } for (int i = 0; i < n; i++) { int k = pv[(pt[i].b >> G << (10 - G)) + (pt[i].a >> G)]++; E[k] = pt[i]; E[k].c = i; nx[i] = k; } }
IN void takeRank(const Pt *pt, int i, int *nx, int *pv, Pt *E) { const int G = GS + CELL; int k = nx[i], e = --pv[(pt[i].b >> G << (10 - G)) + (pt[i].a >> G)]; E[k] = E[e]; nx[E[k].c] = k; nx[i] = -1; }
static int rankOf(const Pt *pt, int a, int b, int i, const int *hd, const int *pv, const Pt *E) { u32 d = (u32)(DIST(i) >> 32), lim = (u32)(REACH - 1) << GS; if (d >= lim * lim) return -1; const int G = GS + CELL; int S = 10 - G, W = 1 << S, last = (1 << G) - 1, q = (int)__builtin_sqrt((double)d) + 1; int r = 0;
  for (int y = max(b - q, 0) >> G; y <= min(b + q, 1023) >> G; y++) { int y0 = (y << G) - b, y1 = y0 + last, yn = max(max(y0, -y1), 0), yf = max(-y0, y1); for (int x = max(a - q, 0) >> G; x <= min(a + q, 1023) >> G; x++) { int x0 = (x << G) - a, x1 = x0 + last, xn = max(max(x0, -x1), 0), xf = max(-x0, x1), j = hd[(y << S) + x], e = pv[(y << S) + x]; if ((u32)(xn * xn + yn * yn) > d) continue; if ((u32)(xf * xf + yf * yf) < d) r += e - j; else for (; j < e; j++) { int u = E[j].a - a, v = E[j].b - b; u32 f = u * u + v * v; r += (f < d) | ((f == d) & ((int)E[j].c < i)); } } if (r >= 512) return -1; } return r; }
// The decoder finds the point with that rank in the same kind of grid: it widens a square of cells until nothing outside of it can be closer. Low ranks
// keep a sorted list of the closest points; for higher ones a histogram of the distances says between which two the point lies, and only those are sorted.
// cand: room for 512 and some more
IN int insert(u64 *cand, int n, int most, u64 v) { int k = n < most ? n : v < cand[most - 1] ? most - 1 : -1; if (k < 0) return n; while (k && cand[k - 1] > v) { cand[k] = cand[k - 1]; k--; } cand[k] = v; return n < most ? n + 1 : n; }
#define RING(DO) for (int y = max(cb - R, 0); y <= min(cb + R, W - 1); y++) { const int step = y == cb - R || y == cb + R || !R ? 1 : 2 * R; for (int x = ca - R; x <= ca + R; x += step) if (x >= 0 && x < W) for (int j = hd[(y << S) + x], e = pv[(y << S) + x]; j < e; j++) { const int u = E[j].a - a, v = E[j].b - b; const u32 d = (u32)(u * u + v * v); DO } }
#define KEYOF ((u64)d << 32 | E[j].c)
static int byRank(int a, int b, int r, const int *hd, const int *pv, const Pt *E, int left, u64 *cand) { const int G = GS + CELL, S = 10 - G, W = 1 << S, ca = a >> G, cb = b >> G; int n = 0;
#define EDGE() const int e0 = min(min(a - ((ca - R) << G), b - ((cb - R) << G)), min(((ca + R + 1) << G) - a, ((cb + R + 1) << G) - b)); const u32 edge = (u32)(e0 * e0);
  if (r >= left) return -1;
  if (r < 12) { for (int R = 0; R < W; R++) { RING(n = insert(cand, n, r + 1, KEYOF);) EDGE() if (n > r && (u32)(cand[r] >> 32) < edge) break; } return (int)(u32)cand[r]; }
  int h[256], R = 0, sh = 0, seen = 0; for (int i = 0; i < 256; i++) h[i] = 0;
  // how far the square must reach at least, from the numbers of points in the cells
  for (; R < W && seen <= r; R++) for (int y = max(cb - R, 0); y <= min(cb + R, W - 1); y++) { const int step = y == cb - R || y == cb + R || !R ? 1 : 2 * R; for (int x = ca - R; x <= ca + R; x += step) if (x >= 0 && x < W) seen += pv[(y << S) + x] - hd[(y << S) + x]; }
  const int R1 = R; while ((((u32)(R1 + 1) << G) * ((u32)(R1 + 1) << G)) >> sh > 255) sh++;
  for (R = 0; R < W; R++) { RING(h[min((int)(d >> sh), 255)]++;) if (R + 1 < R1) continue; EDGE() int q = 0, below = 0; while (q < 256 && below + h[q] <= r) below += h[q++]; if (q == 256 || (R + 1 < W && (u32)q << sh >= edge)) continue;
    const int last = R, most = r - below + 1; n = 0; for (R = 0; R <= last; R++) RING(if (min((int)(d >> sh), 255) == q) n = insert(cand, n, most, KEYOF);) R = last; if ((u32)(cand[most - 1] >> 32) < edge || R + 1 == W) return (int)(u32)cand[most - 1]; }
  return -1; }
IN i64 bitsOf(double v) { i64 b; __builtin_memcpy(&b, &v, 8); return b; } IN double ofBits(i64 b) { double v; __builtin_memcpy(&v, &b, 8); return v; }
IN i64 roundd(double v) { return (i64)__builtin_floor(v + .5); }
IN int farClass(double dist, double per) { double m = per > 0 ? dist / per : 0; return per <= 0 ? 0 : 1 + (m < 1 ? 0 : m < 2 ? 1 : m < 3 ? 2 : m < 5 ? 3 : m < 8 ? 4 : m < 14 ? 5 : m < 30 ? 6 : m < 80 ? 7 : 8); }
static void wide(u64 z, int ctx, u16 **tok) { if (z < 1u << 30) *(*tok)++ = posTok((u32)z, ctx); else { int w = width64(z); *(*tok)++ = (u16)(ctx << 6 | 63); put(w, 7); put64(z, w); } }
IN u64 zig64(i64 s) { return (u64)s << 1 ^ (u64)(s >> 63); } IN i64 zag64(u64 z) { return (i64)(z >> 1) ^ -(i64)(z & 1); }
// scan lines (line: the scan period in the units of k, 0 if none): the planar speed of the scan, learned from short gaps, predicts a gap from the distance;
// a gap longer than a quarter of the period is a jump to another line, coded as whole periods plus the offset of one of the 3 last jumps (they repeat in a zigzag scan)
typedef struct { double vx, vy; int vn; i64 rho[3]; } Track; typedef struct { int on, pc; i64 bq; double dt; } Guess;
// The learned speed is an average and can come close to 0 (a zigzag turns it round): then the guess has no limit, and roundd would overflow.
// A guess beyond 2^52 (exact in a double, far beyond any real gap) is no guess: the gap is coded as without the model, in the coder and the decoder alike
#define GLIM 4503599627370496.0
IN Guess guess(const Track *s, int dx, int dy, double line, double period) { Guess g = { 0, 0, 0, 0 }; double v2 = s->vx * s->vx + s->vy * s->vy; if (line > 0 && s->vn > 3 && v2 > 0) { double dt = (dx * s->vx + dy * s->vy) / v2, q = (dt > 0 ? dt : 0) / (period > 0 ? period : 1); if (!(dt >= -GLIM && dt <= GLIM && q <= GLIM)) return g; g.on = 1; g.dt = dt; g.bq = roundd(q); g.pc = min(12, width64((u64)g.bq)); } return g; }
IN void learn(Track *s, i64 k, int dx, int dy, double line) { if (line > 0 && k > 0 && (double)k < line / 50) { double sx = dx / (double)k, sy = dy / (double)k; if (!s->vn) { s->vx = sx; s->vy = sy; } else { s->vx = .5 * (s->vx + sx); s->vy = .5 * (s->vy + sy); } s->vn++; } }
IN u64 dist64(i64 a, i64 b) { return a > b ? (u64)a - (u64)b : (u64)b - (u64)a; }
IN void keep(Track *s, int sl, i64 rr) { for (int q = sl; q > 0; q--) s->rho[q] = s->rho[q - 1]; s->rho[0] = rr; }
// ord: stored index of every point in time order; time: null if there is none. ranks: n words. They do not depend on unit, period and line:
// the first call for a node (known = 0) counts them, further calls that try another line (known = 1) read them, which saves most of the time
int EX(tokPath)(int known, int *ranks, int n, const Pt *pt, const int *ord, const double *time, double unit, double period, double line, int *hd, int *nx, int *pv, Pt *cp, u16 *tok, u8 *raw, int *count) { openRaw(raw); const u16 *t0 = tok; if (!known) gridRank(n, pt, hd, nx, pv, cp); int a = 512, b = 512, pa = 0, pb = 0, c = 17, same = 0, ib = width(n - 1); double per = 0; Track S = { 0, 0, 0, { 0, 0, 0 } };
  for (int j = 0; j < n; j++) { int i = ord[j], r = known ? ranks[j] : (ranks[j] = j ? rankOf(pt, a, b, i, hd, pv, cp) : -1); if (r < 0) { *tok++ = (u16)((RANK + c) << 6 | 63); put(i, ib); } else *tok++ = numTok(r, RANK + c); if (!known) takeRank(pt, i, nx, pv, cp); int x = pt[i].a, y = pt[i].b;
    if (time) { if (!j) put64(bitsOf(time[0]), 64); else { double t1 = time[j], tp = time[j - 1]; int s = t1 == tp && bitsOf(t1) == bitsOf(tp); *tok++ = (u16)((SAME + same) << 6 | s); same = s; if (!s) { i64 k = unit > 0 ? roundd((t1 - tp) / unit) : bitsOf(t1) - bitsOf(tp); double dist = __builtin_sqrt((double)((x - pa) * (x - pa) + (y - pb) * (y - pb))); i64 m = period > 0 && k > 0 ? roundd((double)k / period) : 0; if (m < 1 && period > 0 && k > 0) m = 1;
          Guess g = guess(&S, x - pa, y - pb, line, period); int c0 = g.on ? PRED + g.pc : !(period > 0) ? MULT : MULT + farClass(dist, per);
          if (line > 0 && (double)k > line / 4) { *tok++ = (u16)(c0 << 6 | 62); i64 nn = roundd(((double)k - g.dt) / line); if (nn < 0) nn = 0; i64 rr = k - roundd((double)nn * line + g.dt); int sl = 0; for (int q = 1; q < 3; q++) if (dist64(rr, S.rho[q]) < dist64(rr, S.rho[sl])) sl = q; i64 e = rr - S.rho[sl];
            wide((u64)nn, JN, &tok); *tok++ = (u16)((JS + (nn < 2 ? (int)nn : 2)) << 6 | sl); if (period > 0) { i64 eq = roundd((double)e / period); wide(zig64(eq), JE + sl, &tok); wide(zig64(e - roundd((double)eq * period)), JR, &tok); } else wide(zig64(e), JE + sl, &tok); keep(&S, sl, rr); m = 20; }
          else if (g.on) { if (period > 0) { wide(zig64(m - g.bq), c0, &tok); wide(zig64(k - roundd((double)m * period)), PRR, &tok); } else { wide(zig64(k - g.bq), c0, &tok); m = 0; } }
          else if (!(period > 0)) { wide(zig64(k), MULT, &tok); m = 0; } else if (m < 1 || m >= 1 << 28) { u64 z = zig64(k); int w = width64(z); *tok++ = (u16)((MULT + farClass(dist, per)) << 6 | 63); put(w, 7); put64(z, w); m = 0; } else { *tok++ = posTok((u32)(m - 1), MULT + farClass(dist, per)); wide(zig64(k - roundd((double)m * period)), REST + (m < 2 ? 0 : m < 4 ? 1 : m < 10 ? 2 : 3), &tok); if (r >= 0) per = per > 0 ? per * .9 + .1 * dist / (double)m : dist / (double)m; }
          learn(&S, k, x - pa, y - pb, line); if (unit > 0) wide(zig64(bitsOf(t1) - bitsOf(tp + (double)k * unit)), FINE_ + (m < 1 ? 0 : m < 4 ? 1 : m < 20 ? 2 : 3), &tok); } } }
    if (r < 0) { a = x; b = y; c = 17; } else { a = min(max(2 * x - pa, 0), 1023); b = min(max(2 * y - pb, 0), 1023); c = min(r, 16); } pa = x; pb = y; }
  while ((tok - t0) & 3) *tok++ = SAME << 6; *count = (int)(tok - t0); return closeRaw(raw); }
#define RAW64(v) { FILL(); v = acc & 0xffffffff; used += 32; FILL(); v |= (acc & 0xffffffff) << 32; used += 32; }
#define LONG(v) { FILL(); int w_ = acc & 127; used += 7; FILL(); v = 0; if (w_ > 32) { v = acc & 0xffffffff; used += 32; FILL(); v |= (acc & ((1ull << (w_ - 32)) - 1)) << 32; used += w_ - 32; } else { v = acc & ((1ull << w_) - 1); used += w_; } }
#define WIDE(ctx, v) { NEXT(ctx) if (t == 63) LONG(v) else v = posVal(t, &acc, &used); }
// stop: stored index of the only point that is wanted (-1: all); nothing after it is decoded. Returns the number of points decoded
int EX(decPath)(int n, int stop, const Pt *pt, const u8 *in, const u32 *T, int timed, double unit, double period, double line, int *hd, int *nx, int *pv, Pt *E, u64 *cand, int *ord, double *time) { OPEN(in) u32 xs[4] = {x0, x1, x2, x3}; int ti = 0; gridRank(n, pt, hd, nx, pv, E); int a = 512, b = 512, pa = 0, pb = 0, c = 17, same = 0, ib = width(n - 1); double per = 0; Track S = { 0, 0, 0, { 0, 0, 0 } };
  for (int j = 0; j < n; j++) { NEXT(RANK + c) int i, r = -1; if (t == 63) { FILL(); i = (int)(acc & ((1ull << ib) - 1)); used += ib; } else { r = numVal(t, &acc, &used); if ((u32)r >= 512) return j; i = byRank(a, b, r, hd, pv, E, n - j, cand); } /* the coder writes higher ranks as indices; cand has room for 520 */ if (i < 0 || i >= n || nx[i] < 0) return j; ord[j] = i; takeRank(pt, i, nx, pv, E); int x = pt[i].a, y = pt[i].b;
    if (timed) { if (!j) { u64 v; RAW64(v) time[0] = ofBits((i64)v); } else { double tp = time[j - 1]; NEXT(SAME + same) same = t; if (same) time[j] = tp; else { double dist = __builtin_sqrt((double)((x - pa) * (x - pa) + (y - pb) * (y - pb))); u64 v; i64 m, k; Guess g = guess(&S, x - pa, y - pb, line, period); NEXT(g.on ? PRED + g.pc : !(period > 0) ? MULT : MULT + farClass(dist, per))
          if (t == 62 && line > 0) { WIDE(JN, v) if (v >= 1ull << 62) return j; i64 nn = (i64)v; NEXT(JS + (v < 2 ? (int)v : 2)) int sl = (int)t; i64 e; if (sl > 2) return j; if (period > 0) { WIDE(JE + sl, v) i64 eq = zag64(v); WIDE(JR, v) e = roundd((double)eq * period) + zag64(v); } else { WIDE(JE + sl, v) e = zag64(v); } i64 rr = S.rho[sl] + e; keep(&S, sl, rr); k = rr + roundd((double)nn * line + g.dt); m = 20; }
          else if (g.on) { if (t == 63) LONG(v) else v = posVal(t, &acc, &used); if (period > 0) { m = g.bq + zag64(v); WIDE(PRR, v) k = roundd((double)m * period) + zag64(v); } else { k = g.bq + zag64(v); m = 0; } }
          else if (!(period > 0)) { if (t == 63) LONG(v) else v = posVal(t, &acc, &used); k = zag64(v); m = 0; } else { if (t == 63) { LONG(v) k = zag64(v); m = 0; } else { m = 1 + (i64)posVal(t, &acc, &used); WIDE(REST + (m < 2 ? 0 : m < 4 ? 1 : m < 10 ? 2 : 3), v) k = roundd((double)m * period) + zag64(v); if (r >= 0) per = per > 0 ? per * .9 + .1 * dist / (double)m : dist / (double)m; } }
          learn(&S, k, x - pa, y - pb, line); if (unit > 0) { WIDE(FINE_ + (m < 1 ? 0 : m < 4 ? 1 : m < 20 ? 2 : 3), v) time[j] = ofBits(bitsOf(tp + (double)k * unit) + zag64(v)); } else time[j] = ofBits(bitsOf(tp) + k); } } }
    if (i == stop) return j + 1;
    if (r < 0) { a = x; b = y; c = 17; } else { a = min(max(2 * x - pa, 0), 1023); b = min(max(2 * y - pb, 0), 1023); c = min(r, 16); } pa = x; pb = y; } return n; }
// ---- thinning, tile by tile: point i gets the first step k at which it keeps a distance of r0 * 2^(-k/2) to every point chosen before.
// A tile is a cube of the octree grid. Tiles that touch never run at the same time, so the result does not depend on the number of cores.
// P: n * (x, y, z), already moved to the lower corner of all points. All scratch memory comes from the caller
typedef struct { int x, y, z; } P3; typedef struct { int x, y, z, st; } PS;
// visiting order: small cells (2^J units) in Morton order inside the tile, random inside a cell. b: bits per axis. e: 8^b + 1 words, key and out: n
void EX(orderTile)(int n, const P3 *P, int J, int b, u32 *e, u32 *key, u32 *out) { const u32 m = (1u << b) - 1, nc = 1u << 3 * b; int bits = 1; while (bits < 31 && (1u << bits) < (u32)n) bits++; const u32 mask = (1u << bits) - 1; for (u32 i = 0; i <= nc; i++) e[i] = 0;
  for (int i = 0; i < n; i++) e[(key[i] = S3[(u32)P[i].x >> J & m] | S3[(u32)P[i].y >> J & m] << 1 | S3[(u32)P[i].z >> J & m] << 2) + 1]++; for (u32 i = 0; i < nc; i++) e[i + 1] += e[i];
  for (u32 q = 0; q <= mask; q++) { u32 x = q * 0x2c1b3c6du & mask; x ^= x >> (bits / 2 + 1); x = x * 0x297a2d39u & mask; x ^= x >> (bits / 2 + 1); if (x < (u32)n) out[e[key[x]]++] = x; } }
// neighbours in x land next to each other in the table. The hash only picks the chain: for the step0 values the converter uses, it does not change which
// points are chosen
IN u32 cellHash(int a, int b, int c, u32 m) { return ((((u32)b * 19349663u ^ (u32)c * 83492791u) * 2654435761u >> 7) + (u32)a) & m; }
static const i8 AROUND[27][3] = {{0,0,0},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1},{1,1,0},{1,-1,0},{-1,1,0},{-1,-1,0},{1,0,1},{1,0,-1},{-1,0,1},{-1,0,-1},{0,1,1},{0,1,-1},{0,-1,1},{0,-1,-1},{1,1,1},{1,1,-1},{1,-1,1},{1,-1,-1},{-1,1,1},{-1,1,-1},{-1,-1,1},{-1,-1,-1}};
// steps k0 to k1 - 1 of one tile. st: 255 = not chosen yet. D: distance to a chosen point, squared. F: nf chosen points of the tiles around it.
// A chosen point of a later step in a neighbouring tile must keep its own spacing too. Scratch: L n, A n, nx nf + n, hd 2^21
void EX(thinTile)(int n, const P3 *P, u8 *st, float *D, int nf, const PS *F, int ox, int oy, int oz, int side, double r0, int k0, int k1, int *L, PS *A, int *nx, int *hd) {
  float lim[64]; double r = r0; for (int k = 0; k < 64; k++) { lim[k] = (float)(r * r); r *= 0.70710678118654752; } r = r0; for (int k = 0; k < k0; k++) r *= 0.70710678118654752;
  int nl = 0, na = 0; for (int i = 0; i < n; i++) if (st[i] == 255) L[nl++] = i; else A[na++] = (PS){P[i].x, P[i].y, P[i].z, st[i]};
#define AT(v) ((int)(((v) + r) * inv))
#define ENTER(q, i) { u32 h_ = cellHash(AT((q).x), AT((q).y), AT((q).z), m); nx[i] = hd[h_]; hd[h_] = i; }
  for (int k = k0; k < k1 && nl && r >= 2; k++, r *= 0.70710678118654752) { const float r2 = lim[k]; const double inv = 1 / r; int bits = 7; while (bits < 21 && (1u << (bits - 1)) < (u32)(2 * (na + nf) + 256)) bits++; const u32 m = (1u << bits) - 1; for (u32 i = 0; i <= m; i++) hd[i] = -1;
    for (int i = 0; i < nf; i++) { double x = (double)F[i].x - ox, y = (double)F[i].y - oy, z = (double)F[i].z - oz; if (x >= -r && x <= side + r && y >= -r && y <= side + r && z >= -r && z <= side + r) ENTER(F[i], i) }
    for (int i = 0; i < na; i++) ENTER(A[i], nf + i)
    int w = 0; for (int j = 0; j < nl; j++) { int i = L[j]; if (D[i] < r2) { L[w++] = i; continue; } int x = P[i].x, y = P[i].y, z = P[i].z, a = AT(x), b = AT(y), c = AT(z), hit = 0; float best = 1e30f;
      for (int q = 0; q < 27 && !hit; q++) for (int g = hd[cellHash(a + AROUND[q][0], b + AROUND[q][1], c + AROUND[q][2], m)]; g >= 0; g = nx[g]) { const PS *t = g < nf ? &F[g] : &A[g - nf]; float dx = x - t->x, dy = y - t->y, dz = z - t->z, d = dx * dx + dy * dy + dz * dz; if (d < (t->st > k ? lim[t->st] : r2)) { hit = 1; if (d < best) best = d; } }
      if (hit) { D[i] = best; L[w++] = i; } else { st[i] = (u8)k; A[na] = (PS){x, y, z, k}; ENTER(A[na], nf + na) na++; } }
    nl = w; } }
