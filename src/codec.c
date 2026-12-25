// SRP v0.3 draft core codec: progressive Morton order + context-modelled rANS. Lossless. Build: see build.sh
// Segment 0 = every 4th point (A), segment 1 = the points half-way between them (B), segment 2 = the rest (C).
// B and C are predicted from the already decoded neighbours on both sides, so splitting costs almost nothing.
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef signed char i8;
#define PB 11
#define TOT (1u << PB)
#define LOW (1u << 16)
#define NCTX 104
#define NSYM 64
#define EX(name) __attribute__((export_name(#name))) name
static const int START[3] = {0, 2, 1}, STEP[3] = {4, 4, 2}, REACH[3] = {0, 2, 1};
static inline int width(u32 v) { return v ? 32 - __builtin_clz(v) : 0; }
static u8 MAG[256]; static int ready;
static void init(void) { if (ready) return; for (int v = 0; v < 256; v++) { int d = (i8)v; if (d < 0) d = -d; MAG[v] = d == 0 ? 0 : d < 3 ? 1 : d < 6 ? 2 : d < 12 ? 3 : d < 24 ? 4 : d < 48 ? 5 : 6; } ready = 1; }
static inline int max(int a, int b) { return a > b ? a : b; }
int EX(count)(int n, int seg) { int s = START[seg], t = STEP[seg]; return n > s ? (n - s + t - 1) / t : 0; }
// neighbour prediction for one colour channel: mean of both sides, and how much they disagree
static inline int pred(int a, int b, int chan, int *df) { if (chan) { a = (i8)a; b = (i8)b; } int d = a - b; *df = (d > 127 || d < -127) ? 6 : MAG[(u8)d]; return ((a + b) >> 1) & 255; }

// ---- encoder side: turn one segment into (context, token) pairs plus raw bits
static u64 bb; static int bn; static u8 *bp;
static inline void put(u32 v, int k) { bb |= (u64)v << bn; bn += k; while (bn >= 8) { *bp++ = (u8)bb; bb >>= 8; bn -= 8; } }
static inline u16 posTok(u32 dl, int ctx) { int w = width(dl), t = w * 2 + (w > 1 ? dl >> (w - 2) & 1 : 0); if (w > 2) put(dl & ((1u << (w - 2)) - 1), w - 2); return (u16)(ctx << 6 | t); }
static inline u16 colTok(u8 e, int ctx) { int s = (i8)e; u32 z = ((u32)(s << 1) ^ (u32)(s >> 31)) & 255; if (z < 12) return (u16)(ctx << 6 | z); int k = width(z) - 1; put(z & ((1u << (k - 2)) - 1), k - 2); return (u16)(ctx << 6 | (12 + (k - 3) * 4 + (z >> (k - 2) & 3))); }
int EX(model)(int n, int seg, const u32 *M, const u32 *C, u16 *tok, u8 *raw) {
  init(); bb = 0; bn = 0; bp = raw; int st = STEP[seg], S = REACH[seg];
  if (!seg) { u32 pm = 0, pc = 0; int w1 = 12, w2 = 12, c0 = 2, c1 = 2, c2 = 2;
    for (int i = 0; i < n; i += st) { u32 dl = M[i] - pm, c = C[i]; pm = M[i]; *tok++ = posTok(dl, (w1 + w2 + 1) >> 1); w2 = w1; w1 = width(dl);
      u8 e = c - pc; *tok++ = colTok(e, 62 + c0); c0 = MAG[e]; e = (c >> 8) - (pc >> 8); *tok++ = colTok(e, 69 + max(c0, c1)); c1 = MAG[e]; e = (c >> 16) - (pc >> 16); *tok++ = colTok(e, 76 + max(c0, c2)); c2 = MAG[e]; pc = c; }
  } else for (int i = START[seg]; i < n; i += st) { int has = i + S < n; u32 lo = M[i - S], hi = has ? M[i + S] : (1u << 30) - 1, a = C[i - S], b = has ? C[i + S] : a, c = C[i]; int df;
      *tok++ = posTok(M[i] - lo, 31 + width(hi - lo)); int p = pred(a & 255, b & 255, 0, &df); u8 e = c - p; *tok++ = colTok(e, 83 + df); int g = MAG[e]; g = g > 1 ? g : df > 0 ? df - 1 : 0;
      p = pred(a >> 8 & 255, b >> 8 & 255, 1, &df); *tok++ = colTok((c >> 8) - p, 90 + max(g, df)); p = pred(a >> 16 & 255, b >> 16 & 255, 1, &df); *tok++ = colTok((c >> 16) - p, 97 + max(g, df)); }
  if (bn) *bp++ = (u8)bb; return (int)(bp - raw);
}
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
// M, C: full-length arrays in Morton order (kept between segments); pos, rgba: this segment, ready for the GPU
void EX(decode)(int n, int seg, const u8 *in, const u32 *T, u32 *M, u32 *C, u32 *pos, u32 *rgba) {
  const u32 *h = (const u32 *)in; u32 x0 = h[0], x1 = h[1], x2 = h[2], x3 = h[3]; const u16 *w = (const u16 *)(in + 20); const u8 *rp = in + 20 + 2 * h[4]; u64 acc; int used = 0, st = STEP[seg], S = REACH[seg]; u32 t; u32 *po = pos, *co = rgba;
  if (!seg) { u32 pm = 0, g = 0, a = 0, b = 0; int w1 = 12, w2 = 12, c0 = 2, c1 = 2, c2 = 2;
    for (int i = 0; i < n; i += st) { FILL(); SYM(x0, (w1 + w2 + 1) >> 1, t); u32 dl = posVal(t, &acc, &used); w2 = w1; w1 = t >> 1; pm += dl; M[i] = *po++ = pm;
      SYM(x1, 62 + c0, t); u32 e = colVal(t, &acc, &used); g += e; c0 = MAG[(u8)e]; SYM(x2, 69 + max(c0, c1), t); e = colVal(t, &acc, &used); a += e; c1 = MAG[(u8)e]; SYM(x3, 76 + max(c0, c2), t); e = colVal(t, &acc, &used); b += e; c2 = MAG[(u8)e];
      C[i] = *co++ = (g & 255) | (a & 255) << 8 | (b & 255) << 16; }
  } else for (int i = START[seg]; i < n; i += st) { int has = i + S < n; u32 lo = M[i - S], hi = has ? M[i + S] : (1u << 30) - 1, A = C[i - S], B = has ? C[i + S] : A; int df; FILL();
      SYM(x0, 31 + width(hi - lo), t); M[i] = *po++ = lo + posVal(t, &acc, &used);
      int p = pred(A & 255, B & 255, 0, &df); SYM(x1, 83 + df, t); u32 e = colVal(t, &acc, &used); int g = MAG[(u8)e]; g = g > 1 ? g : df > 0 ? df - 1 : 0; u32 v = (p + e) & 255;
      p = pred(A >> 8 & 255, B >> 8 & 255, 1, &df); SYM(x2, 90 + max(g, df), t); v |= ((p + colVal(t, &acc, &used)) & 255) << 8;
      p = pred(A >> 16 & 255, B >> 16 & 255, 1, &df); SYM(x3, 97 + max(g, df), t); v |= ((p + colVal(t, &acc, &used)) & 255) << 16; C[i] = *co++ = v; }
  int m = (int)(po - pos); // vectorised: Morton -> 10:10:10, (g, r-g, b-g) -> rgba
#define CMP(v) { v &= 0x09249249; v = (v ^ v >> 2) & 0x030c30c3; v = (v ^ v >> 4) & 0x0300f00f; v = (v ^ v >> 8) & 0xff0000ff; v = (v ^ v >> 16) & 0x3ff; }
  for (int i = 0; i < m; i++) { u32 a = pos[i], b = a >> 1, c = a >> 2; CMP(a) CMP(b) CMP(c) pos[i] = a | b << 10 | c << 20; }
  for (int i = 0; i < m; i++) { u32 c = rgba[i], g = c & 255; rgba[i] = ((g + (c >> 8)) & 255) | g << 8 | ((g + (c >> 16)) & 255) << 16 | 0xff000000u; }
}
