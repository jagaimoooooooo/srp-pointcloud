s=open('v4/codec.c').read()
a=s.index('int EX(model)');b=s.index('// out: 4 states, word count, words.')
head='''// SRP v0.5 draft core codec: constant-spacing thinning, progressive segments, context-modelled rANS. Lossless. Build: see build.sh
// A node is a list of segments. The first one is coded in Morton order. Every later one is slotted into the points that are
// already there: how many new points fall between two known neighbours, then where, with position and colour predicted from both sides.
'''
enc='''// first segment of a node: points in Morton order, one after the other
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
'''
s=head+s[s.index('typedef unsigned char u8'):a]+enc+s[b:]
s=s.replace('#define NCTX 104','#define NCTX 200')
a=s.index('// M, C: full-length arrays');dec='''typedef struct { const u16 *w; const u8 *rp; u32 x[4]; } Rd; static inline Rd open_(const u8 *in) { const u32 *h = (const u32 *)in; Rd r = {(const u16 *)(in + 20), in + 20 + 2 * h[4], {h[0], h[1], h[2], h[3]}}; return r; }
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
// P: n * (x, y, z). st: result. Scratch: D n floats, L n, nx n, hd 2^hb, ord n (all 32 bit). Points left at the end get the last step.
#define CELL(a, b, c) ((((u32)(a) * 73856093u ^ (u32)(b) * 19349663u ^ (u32)(c) * 83492791u) * 0x9E3779B1u) >> (32 - hb))
int EX(thin)(int n, const int *P, u8 *st, float *D, u32 *L, int *nx, int *hd, int hb, u32 *tile, int tb, int J, double r0, double f, double rmin, int kmax) {
  // visiting order: random inside small tiles, tile after tile, so that neighbours are close in memory
  u32 bits = 1; while (bits < 31 && (1u << bits) < (u32)n) bits++; u32 mask = (1u << bits) - 1; for (u32 i = 0; i <= 1u << tb; i++) tile[i] = 0;
#define TILE(i) ((((u32)P[3 * (i)] >> J) * 0x9E3779B1u ^ ((u32)P[3 * (i) + 1] >> J) * 0x85EBCA6Bu) >> (32 - tb))
  for (int i = 0; i < n; i++) tile[TILE(i) + 1]++; for (u32 i = 0; i < 1u << tb; i++) tile[i + 1] += tile[i];
  for (u32 q = 0; q <= mask; q++) { u32 x = q * 0x2c1b3c6du & mask; x ^= x >> (bits / 2 + 1); x = x * 0x297a2d39u & mask; x ^= x >> (bits / 2 + 1); if (x < (u32)n) L[tile[TILE(x)]++] = x; }
  int nl = n, na = 0, k = 0; double r = r0; for (int i = 0; i < n; i++) { D[i] = 1e30f; st[i] = 255; } // chosen points are kept at the end of L
  for (; k < kmax && nl && r >= rmin; k++, r *= f) { double inv = 1 / r; float r2 = (float)(r * r); for (u32 i = 0; i < 1u << hb; i++) hd[i] = -1;
    for (int j = n - na; j < n; j++) { u32 i = L[j], h = CELL((int)(P[3 * i] * inv), (int)(P[3 * i + 1] * inv), (int)(P[3 * i + 2] * inv)); nx[i] = hd[h]; hd[h] = i; }
    int w = 0, end = nl; for (int j = 0; j < end; j++) { u32 i = L[j]; if (D[i] < r2) { L[w++] = i; continue; } int x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], a = (int)(x * inv), b = (int)(y * inv), c = (int)(z * inv); float best = 1e30f;
      for (int g = hd[CELL(a, b, c)]; g >= 0; g = nx[g]) { float dx = x - P[3 * g], dy = y - P[3 * g + 1], dz = z - P[3 * g + 2], d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
      if (best >= r2) for (int q = 0; q < 27 && best >= r2; q++) { if (q == 13) continue; for (int g = hd[CELL(a + q % 3 - 1, b + q / 3 % 3 - 1, c + q / 9 - 1)]; g >= 0; g = nx[g]) { float dx = x - P[3 * g], dy = y - P[3 * g + 1], dz = z - P[3 * g + 2], d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; } }
      if (best < r2) { D[i] = best; L[w++] = i; } else { st[i] = (u8)k; u32 h = CELL(a, b, c); nx[i] = hd[h]; hd[h] = i; na++; tile[0] = 0; nx[i] = nx[i]; L[j] = i | 0x80000000u; } }
    // split: L[0..w) stays, chosen ones (marked) go to the end. w only ever trails j, so collect them in a second sweep over st
    int e = n - 1; if (na) { /* rebuild the tail */ for (int i = n - 1, t = na; t && i >= 0; i--) if (st[i] != 255) { L[e--] = i; t--; } } nl = w; }
  for (int i = 0; i < n; i++) if (st[i] == 255) st[i] = (u8)k; return k + 1;
}
'''
s=s[:a]+dec
open('v5/codec.c','w').write(s)
