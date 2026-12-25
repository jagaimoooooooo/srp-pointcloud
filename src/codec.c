// SRP v0.5 draft core codec: constant-spacing thinning, progressive segments, context-modelled rANS. Lossless. Build: see build.sh
// A node is a list of segments. The first one is coded in Morton order. Every later one is slotted into the points that are
// already there: how many new points fall between two known neighbours, then where, with position and colour predicted from both sides.
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef signed char i8;
#define PB 11
#define TOT (1u << PB)
#define LOW (1u << 16)
#define NCTX 200
#define NSYM 64
#define EX(name) __attribute__((export_name(#name))) name
static inline int width(u32 v) { return v ? 32 - __builtin_clz(v) : 0; }
static u8 MAG[256]; static int ready;
static void init(void) { if (ready) return; for (int v = 0; v < 256; v++) { int d = (i8)v; if (d < 0) d = -d; MAG[v] = d == 0 ? 0 : d < 3 ? 1 : d < 6 ? 2 : d < 12 ? 3 : d < 24 ? 4 : d < 48 ? 5 : 6; } ready = 1; }
static inline int max(int a, int b) { return a > b ? a : b; }
// neighbour prediction for one colour channel: mean of both sides, and how much they disagree
static inline int pred(int a, int b, int chan, int *df) { if (chan) { a = (i8)a; b = (i8)b; } int d = a - b; *df = (d > 127 || d < -127) ? 6 : MAG[(u8)d]; return ((a + b) >> 1) & 255; }

// ---- encoder side: turn one segment into (context, token) pairs plus raw bits
static u64 bb; static int bn; static u8 *bp;
static inline void put(u32 v, int k) { bb |= (u64)v << bn; bn += k; while (bn >= 8) { *bp++ = (u8)bb; bb >>= 8; bn -= 8; } }
static inline u16 posTok(u32 dl, int ctx) { int w = width(dl), t = w * 2 + (w > 1 ? dl >> (w - 2) & 1 : 0); if (w > 2) put(dl & ((1u << (w - 2)) - 1), w - 2); return (u16)(ctx << 6 | t); }
static inline u16 colTok(u8 e, int ctx) { int s = (i8)e; u32 z = ((u32)(s << 1) ^ (u32)(s >> 31)) & 255; if (z < 12) return (u16)(ctx << 6 | z); int k = width(z) - 1; put(z & ((1u << (k - 2)) - 1), k - 2); return (u16)(ctx << 6 | (12 + (k - 3) * 4 + (z >> (k - 2) & 3))); }
// first segment of a node: points in Morton order, one after the other
int EX(first)(int m, const u32 *M, const u32 *C, u16 *tok, u8 *raw) {
  init(); bb = 0; bn = 0; bp = raw; u32 pm = 0, pc = 0; int w1 = 12, w2 = 12, c0 = 2, c1 = 2, c2 = 2;
  for (int i = 0; i < m; i++) { u32 dl = M[i] - pm, c = C[i]; pm = M[i]; *tok++ = posTok(dl, (w1 + w2 + 1) >> 1); w2 = w1; w1 = width(dl);
    u8 e = c - pc; *tok++ = colTok(e, 62 + c0); c0 = MAG[e]; e = (c >> 8) - (pc >> 8); *tok++ = colTok(e, 69 + max(c0, c1)); c1 = MAG[e]; e = (c >> 16) - (pc >> 16); *tok++ = colTok(e, 76 + max(c0, c2)); c2 = MAG[e]; pc = c; }
  if (bn) *bp++ = (u8)bb; return (int)(bp - raw);
}
#define ENDM ((1u << 30) - 1)
#define GAPCTX(d, pv) (104 + width(d) * 3 + ((pv) > 2 ? 2 : (pv)))
// later segments, part 1: number of new points P in each of the q + 1 gaps between the known points Q (tokens padded to a multiple of 4)
int EX(gaps)(int q, const u32 *Q, int m, const u32 *P, u16 *tok, u8 *raw) {
  bb = 0; bn = 0; bp = raw; int j = 0, pv = 0; for (int i = 0; i <= q; i++) { u32 lo = i ? Q[i - 1] : 0, hi = i < q ? Q[i] : ENDM; int k = 0; while (j < m && (i == q || P[j] < hi)) { k++; j++; } int c = GAPCTX(hi - lo, pv); pv = k; if (k < 63) *tok++ = (u16)(c << 6 | k); else { *tok++ = (u16)(c << 6 | 63); put(k - 63, 24); } }
  for (int i = q + 1; i & 3; i++) *tok++ = 104 << 6; if (bn) *bp++ = (u8)bb; return (int)(bp - raw);
}
// part 2: the points themselves
int EX(points)(int q, const u32 *Q, const u32 *QC, int m, const u32 *P, const u32 *PC, u16 *tok, u8 *raw) {
  init(); bb = 0; bn = 0; bp = raw; int j = 0; for (int i = 0; i <= q; i++) { u32 lo = i ? Q[i - 1] : 0, hi = i < q ? Q[i] : ENDM, a = QC[i ? i - 1 : 0], b = i < q ? QC[i] : a; int df;
    while (j < m && (i == q || P[j] < hi)) { u32 c = PC[j]; *tok++ = posTok(P[j] - lo, 31 + width(hi - lo)); int p = pred(a & 255, b & 255, 0, &df); u8 e = c - p; *tok++ = colTok(e, 83 + df); int g = MAG[e]; g = g > 1 ? g : df > 0 ? df - 1 : 0;
      p = pred(a >> 8 & 255, b >> 8 & 255, 1, &df); *tok++ = colTok((c >> 8) - p, 90 + max(g, df)); p = pred(a >> 16 & 255, b >> 16 & 255, 1, &df); *tok++ = colTok((c >> 16) - p, 97 + max(g, df)); lo = P[j]; a = c; j++; } }
  if (bn) *bp++ = (u8)bb; return (int)(bp - raw);
}
void EX(merge)(int q, const u32 *Q, const u32 *QC, int m, const u32 *P, const u32 *PC, u32 *M, u32 *C) { int i = 0, j = 0, w = 0; while (i < q || j < m) if (j >= m || (i < q && Q[i] <= P[j])) { M[w] = Q[i]; C[w++] = QC[i++]; } else { M[w] = P[j]; C[w++] = PC[j++]; } }
// out: 4 states, word count, words. Returns bytes.  scratch must hold 4*m u16
int EX(encode)(int m, const u16 *tok, const u16 *freq, u16 *cum, u16 *scratch, u8 *out) {
  for (int c = 0; c < NCTX; c++) { u32 s = 0; for (int k = 0; k < NSYM; k++) { cum[c * NSYM + k] = (u16)s; s += freq[c * NSYM + k]; } }
  u32 x[4] = {LOW, LOW, LOW, LOW}; int w = 0;
  for (int i = 4 * m - 1; i >= 0; i--) { u32 t = tok[i], f = freq[t], *q = &x[i & 3]; if (!f) return -1; if (*q >= (((u64)(LOW >> PB) << 16) * f)) { scratch[w++] = (u16)*q; *q >>= 16; } *q = ((*q / f) << PB) + *q % f + cum[t]; }
  u32 *h = (u32 *)out; for (int k = 0; k < 4; k++) h[k] = x[k]; h[4] = w; u16 *o = (u16 *)(out + 20); for (int k = 0; k < w; k++) o[k] = scratch[w - 1 - k]; return 20 + 2 * w;
}
// ---- decoder side
static void lut(void);
void EX(tables)(const u16 *freq, u32 *T) { init(); lut(); for (int c = 0; c < NCTX; c++) { u32 s = 0; for (int k = 0; k < NSYM; k++) { u32 f = freq[c * NSYM + k]; for (u32 j = 0; j < f; j++) T[c * TOT + s + j] = (u32)k | f << 6 | j << 18; s += f; } } }
static inline u64 load64(const u8 *p) { u64 v; __builtin_memcpy(&v, p, 8); return v; }
// branch-free: renormalisation and raw bits are data dependent, so branches would mispredict all the time
#define SYM(q, ctx, t) { u32 e = T[(ctx) * TOT + (q & (TOT - 1))]; t = e & 63; q = (e >> 6 & 4095) * (q >> PB) + (e >> 18); u32 n_ = q << 16 | *w, l_ = q < LOW; q = l_ ? n_ : q; w += l_; }
#define FILL() { rp += used >> 3; used &= 7; acc = load64(rp) >> used; }
static u32 PBASE[64], CBASE[64]; static u8 PBITS[64], CBITS[64];
static void lut(void) { for (int t = 0; t < 64; t++) { int k = t >> 1, r = k > 2 ? k - 2 : 0; PBITS[t] = r; PBASE[t] = k < 2 ? k : (u32)(2 | (t & 1)) << r; int q = t >= 12 ? (t >> 2) - 2 : 0; if (t >= 12) q = (t - 12) / 4 + 1; CBITS[t] = q; CBASE[t] = t < 12 ? t : (u32)(4 | (t & 3)) << q; } }
static inline u32 posVal(u32 t, u64 *a, int *u) { int r = PBITS[t]; u32 v = PBASE[t] + (u32)(*a & ((1ull << r) - 1)); *a >>= r; *u += r; return v; }
static inline u32 colVal(u32 t, u64 *a, int *u) { int r = CBITS[t]; u32 z = CBASE[t] + (u32)(*a & ((1ull << r) - 1)); *a >>= r; *u += r; return (z >> 1) ^ -(z & 1); }
typedef struct { const u16 *w; const u8 *rp; u32 x[4]; } Rd; static inline Rd open_(const u8 *in) { const u32 *h = (const u32 *)in; Rd r = {(const u16 *)(in + 20), in + 20 + 2 * h[4], {h[0], h[1], h[2], h[3]}}; return r; }
static void finish(int m, u32 *pos, u32 *rgba) { // vectorised: Morton -> 10:10:10, (g, r-g, b-g) -> rgba
#define CMP(v) { v &= 0x09249249; v = (v ^ v >> 2) & 0x030c30c3; v = (v ^ v >> 4) & 0x0300f00f; v = (v ^ v >> 8) & 0xff0000ff; v = (v ^ v >> 16) & 0x3ff; }
  for (int i = 0; i < m; i++) { u32 a = pos[i], b = a >> 1, c = a >> 2; CMP(a) CMP(b) CMP(c) pos[i] = a | b << 10 | c << 20; }
  for (int i = 0; i < m; i++) { u32 c = rgba[i], g = c & 255; rgba[i] = ((g + (c >> 8)) & 255) | g << 8 | ((g + (c >> 16)) & 255) << 16 | 0xff000000u; } }
// M, C: known points in Morton order, needed by the next segment; pos, rgba: this segment, ready for the GPU
void EX(decodeFirst)(int m, const u8 *in, const u32 *T, u32 *M, u32 *C, u32 *pos, u32 *rgba) {
  Rd r = open_(in); u32 x0 = r.x[0], x1 = r.x[1], x2 = r.x[2], x3 = r.x[3]; const u16 *w = r.w; const u8 *rp = r.rp; u64 acc; int used = 0; u32 t, pm = 0, g = 0, a = 0, b = 0; int w1 = 12, w2 = 12, c0 = 2, c1 = 2, c2 = 2;
  for (int i = 0; i < m; i++) { FILL(); SYM(x0, (w1 + w2 + 1) >> 1, t); u32 dl = posVal(t, &acc, &used); w2 = w1; w1 = t >> 1; pm += dl; M[i] = pos[i] = pm;
    SYM(x1, 62 + c0, t); u32 e = colVal(t, &acc, &used); g += e; c0 = MAG[(u8)e]; SYM(x2, 69 + max(c0, c1), t); e = colVal(t, &acc, &used); a += e; c1 = MAG[(u8)e]; SYM(x3, 76 + max(c0, c2), t); e = colVal(t, &acc, &used); b += e; c2 = MAG[(u8)e];
    C[i] = rgba[i] = (g & 255) | (a & 255) << 8 | (b & 255) << 16; }
  finish(m, pos, rgba);
}
// q known points in M, C; m new ones; M2, C2 get all q + m, cnt is scratch for q + 4 values
void EX(decodeNext)(int q, int m, const u8 *in, const u32 *T, const u32 *M, const u32 *C, u32 *M2, u32 *C2, u32 *cnt, u32 *pos, u32 *rgba) {
  u32 skip = *(const u32 *)in, t; int used = 0; u64 acc; { Rd r = open_(in + 4); u32 x0 = r.x[0], x1 = r.x[1], x2 = r.x[2], x3 = r.x[3], lo = 0, pv = 0; const u16 *w = r.w; const u8 *rp = r.rp;
#define GAP(x, k) { u32 hi = (k) < q ? M[k] : ENDM; SYM(x, GAPCTX(hi - lo, pv), t); if (t == 63) { FILL(); t += (u32)(acc & 0xffffff); used += 24; } cnt[k] = pv = t; lo = hi; }
    int i = 0; for (; i + 3 <= q; i += 4) { GAP(x0, i) GAP(x1, i + 1) GAP(x2, i + 2) GAP(x3, i + 3) } if (i <= q) GAP(x0, i) if (i + 1 <= q) GAP(x1, i + 1) if (i + 2 <= q) GAP(x2, i + 2) }
  Rd r = open_(in + 4 + skip); u32 x0 = r.x[0], x1 = r.x[1], x2 = r.x[2], x3 = r.x[3]; const u16 *w = r.w; const u8 *rp = r.rp; used = 0; u32 *po = pos, *co = rgba;
  for (int i = 0; i <= q; i++) { u32 k = cnt[i]; if (k) { u32 lo = i ? M[i - 1] : 0, hi = i < q ? M[i] : ENDM, A = C[i ? i - 1 : 0], B = i < q ? C[i] : A; do { int df; FILL();
        SYM(x0, 31 + width(hi - lo), t); lo += posVal(t, &acc, &used); *M2++ = *po++ = lo;
        int p = pred(A & 255, B & 255, 0, &df); SYM(x1, 83 + df, t); u32 e = colVal(t, &acc, &used); int g = MAG[(u8)e]; g = g > 1 ? g : df > 0 ? df - 1 : 0; u32 v = (p + e) & 255;
        p = pred(A >> 8 & 255, B >> 8 & 255, 1, &df); SYM(x2, 90 + max(g, df), t); v |= ((p + colVal(t, &acc, &used)) & 255) << 8;
        p = pred(A >> 16 & 255, B >> 16 & 255, 1, &df); SYM(x3, 97 + max(g, df), t); v |= ((p + colVal(t, &acc, &used)) & 255) << 16; A = v; *C2++ = *co++ = v; } while (--k); }
    if (i < q) { *M2++ = M[i]; *C2++ = C[i]; } }
  finish(m, pos, rgba);
}
// ---- thinning: point i gets the first step k at which it keeps a distance of r0 * 2^(-k/per) to every point chosen before.
// I: n * (x, y, z). st: result. Scratch: D n floats, L n, nx n, hd 4^hs, id n, P 3n (all 32 bit). Points left at the end get the last step.
// neighbouring cells sit close together in the table, so a look around a point stays in the cache
#define CELL(a, b, c) ((((u32)(a) + (u32)(c) * 40503u) & hm) | (((u32)(b) + (u32)(c) * 30011u) & hm) << hs)
int EX(thin)(int n, const int *I, int *P, u32 *id, u8 *st, float *D, u32 *L, int *nx, int *hd, int hs, u32 *tile, int tb, int J, double r0, double f, double rmin, int kmax) {
  // visiting order: random inside small tiles, tile after tile, so that neighbours are close in memory
  u32 bits = 1; while (bits < 31 && (1u << bits) < (u32)n) bits++; u32 mask = (1u << bits) - 1; for (u32 i = 0; i <= 1u << tb; i++) tile[i] = 0;
#define TILE(i) ((((u32)I[3 * (i)] >> J) + ((u32)I[3 * (i) + 1] >> J) * 40503u) & ((1u << tb) - 1))
  for (int i = 0; i < n; i++) tile[TILE(i) + 1]++; for (u32 i = 0; i < 1u << tb; i++) tile[i + 1] += tile[i];
  for (u32 q = 0; q <= mask; q++) { u32 x = q * 0x2c1b3c6du & mask; x ^= x >> (bits / 2 + 1); x = x * 0x297a2d39u & mask; x ^= x >> (bits / 2 + 1); if (x < (u32)n) id[tile[TILE(x)]++] = x; }
  for (int j = 0; j < n; j++) { const int *p = I + 3 * id[j]; P[3 * j] = p[0]; P[3 * j + 1] = p[1]; P[3 * j + 2] = p[2]; L[j] = j; } const u32 hm = (1u << hs) - 1;
  int nl = n, na = 0, k = 0; double r = r0; for (int i = 0; i < n; i++) { D[i] = 1e30f; st[i] = 255; } // chosen points are kept at the end of L
  for (; k < kmax && nl && r >= rmin; k++, r *= f) { double inv = 1 / r; float r2 = (float)(r * r); for (u32 i = 0; i < 1u << 2 * hs; i++) hd[i] = -1;
    for (int j = n - na; j < n; j++) { u32 i = L[j], h = CELL((int)(P[3 * i] * inv), (int)(P[3 * i + 1] * inv), (int)(P[3 * i + 2] * inv)); nx[i] = hd[h]; hd[h] = i; }
    int w = 0, end = nl; for (int j = 0; j < end; j++) { u32 i = L[j]; if (D[i] < r2) { L[w++] = i; continue; } int x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], a = (int)(x * inv), b = (int)(y * inv), c = (int)(z * inv); float best = 1e30f;
      for (int g = hd[CELL(a, b, c)]; g >= 0; g = nx[g]) { float dx = x - P[3 * g], dy = y - P[3 * g + 1], dz = z - P[3 * g + 2], d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
      if (best >= r2) for (int q = 0; q < 27 && best >= r2; q++) { if (q == 13) continue; for (int g = hd[CELL(a + q % 3 - 1, b + q / 3 % 3 - 1, c + q / 9 - 1)]; g >= 0; g = nx[g]) { float dx = x - P[3 * g], dy = y - P[3 * g + 1], dz = z - P[3 * g + 2], d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; } }
      if (best < r2) { D[i] = best; L[w++] = i; } else { st[i] = (u8)k; u32 h = CELL(a, b, c); nx[i] = hd[h]; hd[h] = i; na++; } }
    for (int i = n - 1, e = n - 1; e >= n - na; i--) if (st[i] != 255) L[e--] = i; nl = w; }
  for (int i = 0; i < n; i++) { L[i] = st[i] == 255 ? k : st[i]; } for (int i = 0; i < n; i++) st[id[i]] = (u8)L[i]; return k + 1;
}
