//! Step 6: one node. `prep` makes the tokens and everything that needs no model; `coded` turns the tokens into the parts of the file,
//! once the model of all nodes is known.
use crate::clock::{last_bit, Clock};
use crate::codec::{self, Codec, Model, Pt, ACTX, NCTX};
use crate::scan::Scanners;
use crate::tree::Leaf;
use crate::util::*;
use libdeflater::{CompressionLvl, Compressor};

/// bits per axis of the display points, points a segment should have
const HI: u32 = 10;
const MINSEG: u32 = 1000;
/// lower bits of every RGB value that go to the column color_low instead of core
pub const LOW: u32 = 2;

#[derive(Clone, Copy, PartialEq)]
pub enum Region {
    Class,
    Style,
    Cold,
}
pub struct Field {
    pub name: String,
    /// inside the record; the number of the input file and the low colour bits have none
    pub offset: Option<usize>,
    pub width: usize,
    pub region: Region,
}
/// Where the display colour comes from
pub enum Color {
    Rgb([usize; 3]),
    Intensity { shift: u32, exact: bool },
}
pub struct Coding {
    pub rl: usize,
    pub min: [i64; 3],
    pub root: u32,
    pub color: Color,
    pub fields: Vec<Field>,
    pub clock: Clock,
    pub scan: Scanners,
    /// coarser steps that points of the inputs may keep to: (k, r) for coordinates r + a multiple of k, the coarsest first
    pub steps: Vec<(i64, i64)>,
}

/// A coarse axis of a node: only coordinates r + a multiple of k. The low bits say which of the few such values inside the cell it is.
/// See coarse() and unfold() in format.mjs
pub struct Coarse {
    k: i64,
    /// the first such value of cell c lies at - c * step (mod k) above its corner
    at: i64,
    step: i64,
    pub bits: u32,
}
impl Coarse {
    /// o: corner of the node, lb: log2 of the side of a cell
    pub fn new(o: i64, lb: u32, (k, r): (i64, i64)) -> Coarse {
        let side = 1i64 << lb;
        let most = (side + k - 1) / k;
        Coarse { k, at: (r - o).rem_euclid(k), step: side % k, bits: 64 - (most as u64 - 1).leading_zeros() }
    }
    /// The first one lies less than k above the corner, so the division alone finds the number
    fn fold(&self, low: u32) -> u32 {
        low / self.k as u32
    }
    pub fn unfold(&self, v: u32, cell: u32) -> i64 {
        (self.at - cell as i64 * self.step).rem_euclid(self.k) + v as i64 * self.k
    }
}

pub struct Segment {
    pub step: u8,
    pub points: u32,
    pub at: u64,
    pub len: usize,
}
/// What the index says about a node, and where its parts are
#[derive(Default)]
pub struct Coded {
    pub segs: Vec<Segment>,
    pub cubic: bool,
    pub axis: u8,
    pub zlo: u8,
    pub zhi: u8,
    pub spacing: u8,
    /// 5 bits per axis: 0, or 1 + the number of its step in Coding::steps
    pub grid: u16,
    pub crc: u32,
    pub fine: (u64, usize),
    pub class: (u64, usize),
    pub style: (u64, usize),
    pub cold: (u64, usize),
    head: Head,
}
/// Where the tokens are, until the model is known
#[derive(Default, Clone)]
struct Head {
    at: u64,
    sizes: Vec<usize>,
    /// the time blocks, one per scanner: pulse period and scan period
    times: Vec<(u8, f64)>,
    timed: bool,
    intensity: bool,
    /// where color_low belongs among the columns: in their list, and in their data
    low: Option<(usize, usize)>,
}

/// One thread: working memory and the counts of all tokens it has seen
pub struct Coder {
    pub codec: Codec,
    pub hist: Vec<u64>,
    pub hist_a: Vec<u64>,
    best: Compressor,
    quick: Compressor,
}
/// Strength of deflate for what is stored (1 to 12)
pub const LEVEL: i32 = 9;

pub fn squeeze(c: &mut Compressor, b: &[u8]) -> Vec<u8> {
    let mut out = vec![0; c.deflate_compress_bound(b.len())];
    let n = c.deflate_compress(b, &mut out).expect("the bound is large enough");
    out.truncate(n);
    out
}
pub fn compressor(level: i32) -> Compressor {
    Compressor::new(CompressionLvl::new(level).unwrap())
}

fn token_bytes(t: &[u16]) -> Vec<u8> {
    t.iter().flat_map(|v| v.to_le_bytes()).collect()
}
fn tokens(b: &[u8]) -> Vec<u16> {
    b.chunks_exact(2).map(|v| u16::from_le_bytes([v[0], v[1]])).collect()
}
/// Bits of tokens under their own frequencies
fn entropy(h: &[u64]) -> f64 {
    let mut bits = 0.0;
    for h in h.chunks(64) {
        let t: u64 = h.iter().sum();
        for &v in h.iter().filter(|&&v| v > 0) {
            bits += v as f64 * (t as f64 / v as f64).log2();
        }
    }
    bits
}

/// Candidate scan periods of a node, in the units of the gaps ks: peaks of the long gaps (over 500 pulses of p), sharpened on their first 4 multiples
fn scan_periods(ks: &[f64], p: f64) -> Vec<f64> {
    let big: Vec<f64> = ks.iter().copied().filter(|&k| k > 500.0 * p).collect();
    if big.len() < 30 {
        return vec![];
    }
    let q = 1.0025f64.ln();
    let (mut bins, mut at): (Vec<(i64, u32)>, std::collections::HashMap<i64, usize>) = (vec![], Default::default());
    for k in &big {
        let b = round(k.ln() / q) as i64;
        let i = *at.entry(b).or_insert_with(|| { bins.push((b, 0)); bins.len() - 1 });
        bins[i].1 += 1;
    }
    let count = |b: i64| at.get(&b).map_or(0, |&i| bins[i].1);
    let mut peaks: Vec<(i64, u32)> = bins.iter().map(|&(b, _)| (b, count(b - 1) + count(b) + count(b + 1))).collect();
    peaks.sort_by(|a, b| b.1.cmp(&a.1));
    let mut out: Vec<f64> = vec![];
    for (b, _) in peaks {
        if out.len() >= 3 {
            break;
        }
        let mut c = (b as f64 * q).exp();
        if out.iter().any(|o| (o / c).ln().abs() < 0.01) {
            continue;
        }
        for _ in 0..3 {
            let (mut x, mut y) = (0.0, 0.0);
            for k in &big {
                let m = round(k / c);
                if (1.0..=4.0).contains(&m) && (k / c - m).abs() < 0.01 * m {
                    x += k * m;
                    y += m * m;
                }
            }
            if y > 0.0 {
                c = x / y;
            }
        }
        out.push(c);
    }
    out
}

/// Stored order: segment after segment, inside a segment by sort key. Returns the permutation and the keys in that order
fn layout(hi: [&[u16]; 3], cubic: bool, seg_of: &[u8], segs: &[(u8, u32)]) -> (Vec<u32>, Vec<u32>) {
    let n = seg_of.len();
    let key: Vec<u32> = (0..n).map(|j| codec::sort_key(hi[0][j], hi[1][j], hi[2][j], cubic)).collect();
    let (mut p, mut q): (Vec<u32>, Vec<u32>) = ((0..n as u32).collect(), vec![0; n]);
    let mut pass = |digit: &dyn Fn(usize) -> usize, size: usize| {
        let mut c = vec![0u32; size + 1];
        for j in 0..n {
            c[digit(j) + 1] += 1;
        }
        for j in 0..size {
            c[j + 1] += c[j];
        }
        for &t in &p {
            let d = digit(t as usize);
            q[c[d] as usize] = t;
            c[d] += 1;
        }
        std::mem::swap(&mut p, &mut q);
    };
    for sh in [0, 10, 20] {
        pass(&|j| (key[j] >> sh & 1023) as usize, 1024);
    }
    pass(&|j| seg_of[j] as usize, segs.len());
    let keys = p.iter().map(|&j| key[j as usize]).collect();
    (p, keys)
}

impl Coder {
    pub fn new() -> Coder {
        Coder { codec: Codec::default(), hist: vec![0; NCTX * 64], hist_a: vec![0; ACTX * 64], best: compressor(LEVEL), quick: compressor(1) }
    }

    /// Tokens, low bits, attribute columns and checksum of one node. rec: its records, each with input file and step behind it
    pub fn prep(&mut self, c: &Coding, nd: &Leaf, rec: &[u8], spill: &Store) -> Res<Coded> {
        let (rl, w, n, s) = (c.rl, c.rl + 2, nd.n, c.root - nd.d);
        // Many points in one place go down many levels together, and the nodes on the way have none of their own (#234).
        // They keep the whole height: a viewer looks for the nodes below only inside it
        if n == 0 {
            return Ok(Coded { zhi: 255, ..Default::default() });
        }
        let lb = s.saturating_sub(HI);
        let o = [c.min[0] + (nd.x << s), c.min[1] + (nd.y << s), c.min[2] + (nd.z << s)];
        let row = |i: usize| &rec[i * w..(i + 1) * w];
        // 0 to 2^s - 1 on every axis
        let v: [Vec<u32>; 3] = [0, 1, 2].map(|a| (0..n).map(|i| (i32_at(row(i), 4 * a) as i64 - o[a]) as u32).collect());
        let hi: [Vec<u16>; 3] = [0, 1, 2].map(|a| v[a].iter().map(|x| (x >> lb) as u16).collect());
        // the axis along which the node is thinnest becomes the height; upright only if another axis is clearly thinner
        let ext = [0, 1, 2].map(|a| (hi[a].iter().max().unwrap() - hi[a].iter().min().unwrap()) as f64);
        let ax = if ext[2] <= 1.2 * ext[0] && ext[2] <= 1.2 * ext[1] { 2 } else if ext[0] < ext[1] { 0 } else { 1 };
        let abh = [&hi[if ax == 0 { 1 } else { 0 }][..], &hi[if ax == 2 { 1 } else { 2 }][..], &hi[ax][..]];
        // segments: one step each, small steps together
        let mut per = [0u32; 64];
        for i in 0..n {
            per[row(i)[rl + 1] as usize] += 1;
        }
        let (mut segs, mut of, mut got, mut left): (Vec<(u8, u32)>, _, _, _) = (vec![], [0u8; 64], 0u32, n as u32);
        for k in 0..64 {
            if per[k] == 0 {
                continue;
            }
            if got == 0 {
                segs.push((k as u8, 0));
            }
            of[k] = segs.len() as u8 - 1;
            got += per[k];
            left -= per[k];
            segs.last_mut().unwrap().1 = got;
            if got >= MINSEG && left >= MINSEG {
                got = 0;
            }
        }
        if segs.iter().any(|g| g.1 >= 1 << 24) {
            return Err("too many points in one place for one segment".into());
        }
        let counts: Vec<u32> = segs.iter().map(|g| g.1).collect();
        let seg_of: Vec<u8> = (0..n).map(|i| of[row(i)[rl + 1] as usize]).collect();
        let mut pt = codec::points(n);
        let fill = |pt: &mut [Pt], p: &[u32]| {
            for (q, &t) in pt.iter_mut().zip(p) {
                let t = t as usize;
                let (r, g, b) = match c.color {
                    Color::Rgb(at) => (row(t)[at[0]] >> LOW, row(t)[at[1]] >> LOW, row(t)[at[2]] >> LOW),
                    Color::Intensity { shift, .. } => { let v = (u16_at(row(t), 12) >> shift) as u8; (v, v, v) }
                };
                let color = u32::from_le_bytes([g, r.wrapping_sub(g), b.wrapping_sub(g), 0]);
                *q = Pt { a: abh[0][t] as i16, b: abh[1][t] as i16, h: abh[2][t] as i16, zero: 0, c: color };
            }
        };
        // planar or cubic order: if the heights are rough, both are tried on the first two segments
        let mut best = layout(abh, false, &seg_of, &segs);
        let mut cubic = false;
        let rough: u64 = best.1.windows(2).map(|k| (k[0] & 1023).abs_diff(k[1] & 1023) as u64).sum();
        if rough > 12 * n as u64 {
            let mut cost = |cub: bool, l: &(Vec<u32>, Vec<u32>)| {
                fill(&mut pt, &l.0);
                let (mut f, mut raw) = (vec![0u64; NCTX * 64], 0);
                self.codec.display(cub, &counts[..counts.len().min(2)], &l.1, &pt, |_, _, (t, r)| {
                    raw += 8 * r.len();
                    t.iter().for_each(|&t| f[t as usize] += 1);
                });
                raw as f64 + entropy(&f)
            };
            let other = layout(abh, true, &seg_of, &segs);
            if cost(true, &other) < cost(false, &best) {
                (cubic, best) = (true, other);
            }
        }
        let (seq, keys) = best;
        fill(&mut pt, &seq);
        let (mut shown, hist) = (vec![], &mut self.hist);
        self.codec.display(cubic, &counts, &keys, &pt, |_, _, (t, r)| {
            t.iter().for_each(|&t| hist[t as usize] += 1);
            shown.push(token_bytes(t));
            shown.push(r.to_vec());
        });
        // the coarsest step that all points keep to, by axis
        let step = [0, 1, 2].map(|a| if lb == 0 { None } else { c.steps.iter().position(|&(k, r)| v[a].iter().all(|&x| (o[a] + x as i64 - r) % k == 0)) });
        let grid = [0, 1, 2].map(|a| step[a].map(|i| Coarse::new(o[a], lb, c.steps[i])));
        // exact low bits, the height range that is used, and the real distance between points, from the share of 64 x 64 cells that have any
        let (mut fine, mut acc, mut have) = (Vec::with_capacity((3 * lb as usize * n).div_ceil(8) + 5 * segs.len()), 0u64, 0);
        let (mut from, mut j, mut ends) = (0, 0, counts.iter().scan(0, |s, &c| { *s += c as usize; Some(*s) }).peekable());
        let (mut zl, mut zh, mut occ, mut cells) = (u32::MAX, 0, [false; 4096], 0u32);
        for &i in &seq {
            let i = i as usize;
            for a in 0..3 {
                let low = v[a][i] & ((1 << lb) - 1);
                let (low, bits) = grid[a].as_ref().map_or((low, lb), |g| (g.fold(low), g.bits));
                acc |= (low as u64) << have;
                have += bits;
                while have >= 8 {
                    fine.push(acc as u8);
                    acc >>= 8;
                    have -= 8;
                }
            }
            (zl, zh) = (zl.min(v[2][i]), zh.max(v[2][i]));
            let q = if s >= 6 { v[0][i] >> (s - 6) | (v[1][i] >> (s - 6)) << 6 } else { 0 };
            cells += !std::mem::replace(&mut occ[q as usize], true) as u32;
            // the end of a step: the rest of the last byte, and the checksum. A step can be read without the others (#165)
            j += 1;
            if ends.next_if_eq(&j).is_some() {
                if have > 0 {
                    fine.push(acc as u8);
                    (acc, have) = (0, 0);
                }
                if fine.len() > from {
                    fine.extend_from_slice(&crc32fast::hash(&fine[from..]).to_le_bytes());
                    from = fine.len();
                }
            }
        }
        let side = (1u64 << s) as f64;
        let area = cells as f64 * 4f64.powi(s.saturating_sub(6) as i32) / n as f64;
        // The class has a region of its own, so that it can be read alone (#4). style: the scanners, and the intensities as numbers in the list of their scanner
        let at = |name: &str| c.fields.iter().find(|f| f.name == name).and_then(|f| f.offset);
        let (class_at, source_at) = (at("class").unwrap(), at("source").unwrap());
        let has = at("intensity").is_some();
        let class: Vec<u8> = seq.iter().map(|&i| row(i as usize)[class_at]).collect();
        let group: Vec<u8> = seq.iter().map(|&i| c.scan.of(u16_at(row(i as usize), source_at))).collect();
        let mut parts = vec![fine, vec![]];
        let (t, r) = self.codec.style(cubic, &counts, &pt, None, Some(&class));
        t.iter().for_each(|&t| self.hist_a[t as usize] += 1);
        parts.extend([token_bytes(t), r.to_vec()]);
        if has {
            let int: Vec<u16> = seq.iter().zip(&group).map(|(&i, &g)| c.scan.rank(g, u16_at(row(i as usize), 12))).collect();
            let (t, r) = self.codec.scan(cubic, &counts, &pt, Some(&int), &group, c.scan.count());
            t.iter().for_each(|&t| self.hist_a[t as usize] += 1);
            parts.extend([token_bytes(t), r.to_vec()]);
        } else {
            parts.extend([vec![], vec![]]);
        }
        let mut head = Head { intensity: has, ..Head::default() };
        let mut times = vec![];
        let order = self.time(c, &row, &seq, &pt, &group, &mut head, &mut times);
        let low;
        (parts[1], low) = self.columns(c, &row, &seq, order.as_deref());
        if let (Some(_), Color::Rgb(b)) = (low, &c.color) {
            for (q, &i) in pt.iter_mut().zip(&seq) {
                q.c = u32::from_le_bytes([row(i as usize)[b[0]], row(i as usize)[b[1]], row(i as usize)[b[2]], 0]);
            }
            let (t, r) = self.codec.low(cubic, &counts, &pt);
            t.iter().for_each(|&t| self.hist_a[t as usize] += 1);
            parts.extend([token_bytes(t), r.to_vec()]);
        } else {
            parts.extend([vec![], vec![]]);
        }
        head.low = low;
        parts.append(&mut times);
        parts.append(&mut shown);
        let mut crc = crc32fast::Hasher::new();
        seq.iter().for_each(|&i| crc.update(&row(i as usize)[..rl]));
        head.sizes = parts.iter().map(Vec::len).collect();
        head.at = spill.add(&parts.concat())?;
        Ok(Coded {
            segs: segs.iter().map(|&(step, points)| Segment { step, points, at: 0, len: 0 }).collect(),
            cubic,
            axis: ax as u8,
            zlo: (zl as f64 / side * 255.0).floor() as u8,
            zhi: ((zh as f64 + 1.0) / side * 255.0).ceil() as u8,
            spacing: round(8.0 * area.sqrt().log2()).clamp(0.0, 255.0) as u8,
            grid: (0..3).map(|a| step[a].map_or(0, |i| i as u16 + 1) << (5 * a)).sum(),
            crc: crc.finalize(),
            fine: (0, 0),
            class: (0, 0),
            style: (0, 0),
            cold: (0, 0),
            head,
        })
    }

    /// Times: the points in time order, scanner after scanner. Returns that order, or none if there is nothing to gain
    #[allow(clippy::too_many_arguments)]
    fn time<'a>(&mut self, c: &Coding, row: &impl Fn(usize) -> &'a [u8], seq: &[u32], pt: &[Pt], group: &[u8], head: &mut Head, parts: &mut Vec<Vec<u8>>) -> Option<Vec<u32>> {
        let at = c.fields.iter().find(|f| f.name == "gps")?.offset?;
        let t: Vec<f64> = seq.iter().map(|&i| f64_at(row(i as usize), at)).collect();
        if t.iter().all(|&v| v == t[0]) || t.iter().any(|v| !v.is_finite() || v.to_bits() == (-0f64).to_bits()) {
            return None;
        }
        let ret: Vec<u8> = seq.iter().map(|&i| row(i as usize)[14] & 15).collect();
        let mut all = Vec::with_capacity(seq.len());
        for g in 0..c.scan.count() as u8 {
            let list: Vec<u32> = (0..seq.len() as u32).filter(|&i| group[i as usize] == g).collect();
            if list.is_empty() {
                continue;
            }
            let mut own = codec::points(list.len());
            own.iter_mut().zip(&list).for_each(|(q, &i)| *q = pt[i as usize]);
            let order = self.strip(c, &own, &list.iter().map(|&i| t[i as usize]).collect::<Vec<_>>(), &list.iter().map(|&i| ret[i as usize]).collect::<Vec<_>>(), head, parts);
            all.extend(order.iter().map(|&i| list[i as usize]));
        }
        head.timed = true;
        Some(all)
    }
    /// The time block of one scanner: its points in time order and the gaps between them, in ticks and pulses
    fn strip(&mut self, c: &Coding, pt: &[Pt], t: &[f64], ret: &[u8], head: &mut Head, parts: &mut Vec<Vec<u8>>) -> Vec<u32> {
        let mut order: Vec<u32> = (0..t.len() as u32).collect();
        order.sort_unstable_by(|&a, &b| { let (i, j) = (a as usize, b as usize); t[i].total_cmp(&t[j]).then(ret[i].cmp(&ret[j])).then(a.cmp(&b)) });
        let t: Vec<f64> = order.iter().map(|&i| t[i as usize]).collect();
        let Clock { unit, periods } = &c.clock;
        let unit = *unit;
        let mut ks = vec![];
        let mut pick = 0;
        if !periods.is_empty() {
            ks.extend(t.windows(2).filter(|p| p[0] != p[1]).map(|p| if unit > 0.0 { round((p[1] - p[0]) / unit) } else { (p[1] - p[0]) / last_bit(p[1]) }));
            let mut low = f64::INFINITY;
            for (q, p) in std::iter::once(0.0).chain(periods.iter().copied()).enumerate() {
                let mut cost = 0.0;
                for &k in &ks {
                    cost += if p > 0.0 {
                        let m = round(k / p).max(1.0);
                        1.5 * (m + 1.0).log2() + 2.0 + 1.2 * (1.0 + 2.0 * (k - m * p).abs()).log2()
                    } else {
                        1.1 * (2.0 + k).log2() + 1.0
                    };
                }
                if cost < low {
                    (low, pick) = (cost, q);
                }
            }
        }
        let period = if pick > 0 { periods[pick - 1] } else { 0.0 };
        // scan period: the gap that long gaps are whole multiples of. A few candidates are coded for real and the smallest kept
        let cands = if periods.is_empty() { vec![] } else { scan_periods(&ks, periods.iter().copied().fold(f64::INFINITY, f64::min)) };
        let (mut low, mut keep, mut line) = (f64::INFINITY, (vec![], vec![]), 0.0);
        for (i, l) in std::iter::once(0.0).chain(cands.iter().copied()).enumerate() {
            let (tok, raw) = self.codec.path(i > 0, pt, &order, &t, unit, period, l);
            let bits = if cands.is_empty() {
                0.0
            } else {
                let mut h = vec![0u64; ACTX * 64];
                tok.iter().for_each(|&t| h[t as usize] += 1);
                8.0 * raw.len() as f64 + entropy(&h)
            };
            if bits < low {
                (low, line, keep) = (bits, l, (tok.to_vec(), raw.to_vec()));
            }
        }
        keep.0.iter().for_each(|&t| self.hist_a[t as usize] += 1);
        parts.push(token_bytes(&keep.0));
        parts.push(keep.1);
        head.times.push((pick as u8, line));
        order
    }

    /// The columns of the cold region: 4 bytes each (kind | method << 4, length), then the data. color_low is coded with the model of the file, later: then
    /// the second value says where it goes
    fn columns<'a>(&mut self, c: &Coding, row: &impl Fn(usize) -> &'a [u8], seq: &[u32], order: Option<&[u32]>) -> (Vec<u8>, Option<(usize, usize)>) {
        let mut low = None;
        let list: Vec<&Field> = c.fields.iter().filter(|f| f.region == Region::Cold && !(order.is_some() && f.name == "gps")).collect();
        let rows: Vec<u32> = order.map_or_else(|| seq.to_vec(), |o| o.iter().map(|&j| seq[j as usize]).collect());
        let (n, mut head, mut data, mut group) = (seq.len(), vec![], vec![], None::<Vec<u32>>);
        for f in list {
            let (w, at) = (f.width, f.offset.unwrap_or(c.rl));
            let mut col = Vec::with_capacity(n * w);
            match c.color {
                Color::Rgb(b) if f.name == "color_low" => col.extend(rows.iter().map(|&i| b.iter().rev().fold(0, |v, &k| v << LOW | row(i as usize)[k] & ((1 << LOW) - 1)))),
                _ => rows.iter().for_each(|&i| col.extend_from_slice(&row(i as usize)[at..at + w])),
            }
            let (mut kind, mut method, mut best) = (0u8, 0u8, col[..w].to_vec());
            if col[w..] != col[..(n - 1) * w] && f.name == "color_low" {
                low = Some((head.len(), data.len()));
                (kind, best) = (4, vec![]);
            } else if col[w..] != col[..(n - 1) * w] {
                let mut low = usize::MAX;
                let mut pick = vec![];
                for m in 0..if group.is_some() { 4 } else { 2 } {
                    let raw = encode_column(&col, w, m, group.as_deref());
                    let z = squeeze(if w > 4 { &mut self.best } else { &mut self.quick }, &raw).len();
                    if z < low {
                        (low, pick, method) = (z, raw, m);
                    }
                }
                best = squeeze(&mut self.best, &pick);
                kind = 1;
                if best.len() >= n * w {
                    (best, kind, method) = (encode_column(&col, w, 0, None), 2, 0);
                }
                if let Some(z) = encode_ctx(&col, w).filter(|z| z.len() < best.len()) {
                    (best, kind, method) = (z, 3, 0);
                }
            }
            // without time order, points of one strip are put together
            if f.name == "source" && order.is_none() {
                group = Some(grouping(&col));
            }
            head.push(kind | method << 4);
            head.extend_from_slice(&(best.len() as u32).to_le_bytes()[..3]);
            data.append(&mut best);
        }
        if let Some((_, at)) = &mut low {
            *at += head.len();
        }
        ([head, data].concat(), low)
    }

    /// Entropy coding with the model of the whole file
    pub fn code(&mut self, q: &mut Coded, model: &Model, attrs: &Model, spill: &Store, to: &Store) -> Res<()> {
        if q.segs.is_empty() {
            return Ok(());
        }
        let Head { at, sizes, times, timed, intensity, low } = std::mem::take(&mut q.head);
        let b = spill.read(at, sizes.iter().sum())?;
        let mut o = 0;
        let p: Vec<&[u8]> = sizes.iter().map(|z| { o += z; &b[o - z..o] }).collect();
        let mut class = vec![2, 0, 0, 0];
        class.append(&mut self.codec.block((&tokens(p[2]), p[3]), attrs)?);
        let mut style = vec![];
        if intensity {
            style.extend_from_slice(&[5, 0, 0, 0]);
            style.append(&mut self.codec.block((&tokens(p[4]), p[5]), attrs)?);
        }
        let mut cold = vec![4 | timed as u8, times.len() as u8, 0, 0];
        let mut ways = vec![];
        for (&(period, line), p) in times.iter().zip(p[8..].chunks(2)) {
            let way = self.codec.block((&tokens(p[0]), p[1]), attrs)?;
            cold.extend_from_slice(&[period, 0, 0, 0]);
            cold.extend_from_slice(&(way.len() as u32).to_le_bytes());
            cold.extend_from_slice(&line.to_le_bytes());
            ways.extend(way);
        }
        cold.append(&mut ways);
        let columns = cold.len();
        cold.extend_from_slice(p[1]);
        if let Some((head, data)) = low {
            let b = self.codec.block((&tokens(p[6]), p[7]), attrs)?;
            cold[columns + head + 1..columns + head + 4].copy_from_slice(&(b.len() as u32).to_le_bytes()[..3]);
            cold.splice(columns + data..columns + data, b);
        }
        let mut all = vec![];
        for (g, p) in q.segs.iter_mut().zip(p[8 + 2 * times.len()..].chunks(4)) {
            let mut x = self.codec.block((&tokens(p[0]), p[1]), model)?;
            x.resize(x.len().next_multiple_of(4), 0);
            let y = self.codec.block((&tokens(p[2]), p[3]), model)?;
            g.at = all.len() as u64;
            g.len = 4 + x.len() + y.len();
            all.extend_from_slice(&(x.len() as u32).to_le_bytes());
            all.append(&mut x);
            all.extend_from_slice(&y);
        }
        for (part, place) in [(p[0], &mut q.fine), (&class, &mut q.class), (&style, &mut q.style), (&cold, &mut q.cold)] {
            *place = (all.len() as u64, part.len());
            all.extend_from_slice(part);
        }
        let at = to.add(&all)?;
        q.segs.iter_mut().for_each(|g| g.at += at);
        for place in [&mut q.fine, &mut q.class, &mut q.style, &mut q.cold] {
            place.0 += at;
        }
        Ok(())
    }
}

fn value(col: &[u8], i: usize, w: usize) -> u32 {
    col[i * w..(i + 1) * w].iter().rev().fold(0, |v, &b| v << 8 | b as u32)
}
/// Points of one strip together, strips by number, inside a strip in stored order
fn grouping(src: &[u8]) -> Vec<u32> {
    let mut o: Vec<u32> = (0..src.len() as u32 / 2).collect();
    o.sort_by_key(|&i| value(src, i as usize, 2));
    o
}
/// Byte planes. method bit 0: difference to the previous value (zigzag); bit 1: points regrouped by strip first
fn encode_column(col: &[u8], w: usize, method: u8, group: Option<&[u32]>) -> Vec<u8> {
    let n = col.len() / w;
    let mut out = vec![0u8; n * w];
    let at = |i: usize| if method & 2 > 0 { group.unwrap()[i] as usize } else { i };
    let mut p = 0u64;
    let bits = 64 - 8 * w as u32;
    for i in 0..n {
        let o = at(i) * w;
        let mut z = if w > 4 { u64_at(col, o) } else { value(&col[o..o + w], 0, w) as u64 };
        if method & 1 > 0 {
            // the difference wraps around at the width of the value
            let d = ((z.wrapping_sub(p) << bits) as i64) >> bits;
            p = z;
            z = (d << 1 ^ d >> 63) as u64;
        }
        for k in 0..w {
            out[k * n + i] = (z >> (8 * k)) as u8;
        }
    }
    out
}
/// Kind 3 of a cold column: the list of values, then the number of every point's value, range coded with the number before as context.
/// None if the column does not fit: wider than 4 bytes, or not 2 to 256 different values
fn encode_ctx(col: &[u8], w: usize) -> Option<Vec<u8>> {
    if w > 4 {
        return None;
    }
    let n = col.len() / w;
    let mut list: Vec<u32> = vec![];
    let mut last = None;
    for i in 0..n {
        let v = value(col, i, w);
        if last != Some(v) {
            last = Some(v);
            if let Err(p) = list.binary_search(&v) {
                if list.len() == 256 {
                    return None;
                }
                list.insert(p, v);
            }
        }
    }
    let k = list.len();
    if k < 2 {
        return None;
    }
    let mut out = vec![k as u8 - 1];
    list.iter().for_each(|v| out.extend_from_slice(&v.to_le_bytes()[..w]));
    const TOP: u64 = 1 << 24;
    const BOT: u64 = 1 << 16;
    let (mut f, mut total) = (vec![1u32; k * k], vec![k as u32; k]);
    let (mut l, mut r, mut c, mut last) = (0u64, u32::MAX as u64, 0usize, (list[0], 0usize));
    for i in 0..n {
        let v = value(col, i, w);
        if v != last.0 {
            last = (v, list.binary_search(&v).unwrap());
        }
        let s = last.1;
        let row = &mut f[c * k..(c + 1) * k];
        let lo: u32 = row[..s].iter().sum();
        let q = r / total[c] as u64;
        l += q * lo as u64;
        r = q * row[s] as u64;
        loop {
            if l / TOP != (l + r) / TOP {
                if r >= BOT {
                    break;
                }
                r = BOT - l % BOT;
            }
            out.push((l / TOP) as u8);
            l = l % TOP << 8;
            r <<= 8;
        }
        row[s] += 32;
        total[c] += 32;
        if total[c] > 1 << 15 {
            row.iter_mut().for_each(|v| *v = (*v + 1) >> 1);
            total[c] = row.iter().sum();
        }
        c = s;
    }
    for _ in 0..4 {
        out.push((l / TOP) as u8);
        l = l % TOP << 8;
    }
    Some(out)
}

crate::wire!(Segment { step, points, at, len });
crate::wire!(Head { at, sizes, times, timed, intensity, low });
crate::wire!(Coded { segs, cubic, axis, zlo, zhi, spacing, grid, crc, fine, class, style, cold, head });
