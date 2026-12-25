//! lib/core/codec.c, compiled for this machine. See build.rs.
use std::os::raw::c_int;

/// A point inside a node: 10 bits per axis (the middle of its cell of HI bits) and the colour as g, r - g, b - g, for `style` as g, r, b
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Pt {
    pub a: i16,
    pub b: i16,
    pub h: i16,
    pub zero: i16,
    pub c: u32,
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct P3 {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}
/// A chosen point and the step that took it
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct PS {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub st: i32,
}

extern "C" {
    fn srp_init();
    fn srp_sortKey(a: c_int, b: c_int, h: c_int, cub: c_int) -> u32;
    fn srp_tokA(cub: c_int, drop: c_int, q: c_int, known: *const u32, m: c_int, k: *const u32, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_tokB(cub: c_int, drop: c_int, cdrop: c_int, at: c_int, m: c_int, pt: *const Pt, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, tok: *mut u16, raw: *mut u8) -> c_int;
    fn srp_mergeKeys(q: c_int, known: *const u32, m: c_int, p: *const u32, out: *mut u32);
    fn srp_cumulate(freq: *const u16, cum: *mut u16, nctx: c_int);
    fn srp_encode(count: c_int, tok: *const u16, freq: *const u16, cum: *const u16, scratch: *mut u16, out: *mut u8) -> c_int;
    fn srp_tokStyle(cub: c_int, cdrop: c_int, nseg: c_int, cnt: *const c_int, pt: *const Pt, i: *const u16, c: *const u8, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_tokPath(known: c_int, ranks: *mut c_int, n: c_int, pt: *const Pt, ord: *const c_int, time: *const f64, unit: f64, period: f64, line: f64, hd: *mut c_int, nx: *mut c_int, pv: *mut c_int, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_orderTile(n: c_int, p: *const P3, j: c_int, b: c_int, e: *mut u32, key: *mut u32, out: *mut u32);
    fn srp_thinTile(n: c_int, p: *const P3, st: *mut u8, d: *mut f32, nf: c_int, f: *const PS, ox: c_int, oy: c_int, oz: c_int, side: c_int, r0: f64, k0: c_int, k1: c_int, l: *mut c_int, a: *mut PS, nx: *mut c_int, hd: *mut c_int);
}

pub const NCTX: usize = 426;
pub const ACTX: usize = 246;
/// Bits per axis of the display points, low bits per colour channel that they leave out. codec.c always works with 10 bits per axis
pub const HI: u32 = 9;
pub const CDROP: u32 = 2;
pub const DROP: u32 = 10 - HI;
const CELLS: usize = 16390;
/// codec.c reads four points at a time and may look a little behind the end
const PAD: usize = 8;

/// Fills the tables. Must run once, before any other thread uses the codec
pub fn init() {
    unsafe { srp_init() }
}
pub fn sort_key(a: u16, b: u16, h: u16, cubic: bool) -> u32 {
    debug_assert!(a < 1024 && b < 1024 && h < 1024);
    unsafe { srp_sortKey(a as c_int, b as c_int, h as c_int, cubic as c_int) }
}

fn room<T: Clone + Default>(v: &mut Vec<T>, n: usize) {
    if v.len() < n {
        v.clear();
        v.resize(n, T::default());
    }
}

/// Working memory of one thread
#[derive(Default)]
pub struct Codec {
    known: Vec<u32>,
    merged: Vec<u32>,
    new: Vec<u32>,
    cells: Vec<c_int>,
    near: Vec<Pt>,
    index: Vec<c_int>,
    prev: Vec<c_int>,
    ranks: Vec<c_int>,
    tok: Vec<u16>,
    raw: Vec<u8>,
    out: Vec<u8>,
    dist: Vec<f32>,
    left: Vec<c_int>,
    chosen: Vec<PS>,
}

/// Tokens and the raw bits next to them
pub type Tokens<'a> = (&'a [u16], &'a [u8]);

impl Codec {
    /// The display points of a node. `pt` and `keys` are in stored order, `counts` has the points of every segment.
    /// `each` gets the two blocks of every segment
    pub fn display(&mut self, cubic: bool, counts: &[u32], keys: &[u32], pt: &[Pt], mut each: impl FnMut(usize, usize, Tokens)) {
        let n: usize = counts.iter().map(|&m| m as usize).sum();
        assert!(keys.len() >= n && pt.len() >= n + PAD);
        room(&mut self.known, n);
        room(&mut self.merged, n);
        room(&mut self.new, n);
        self.scratch(n);
        let (mut q, cub) = (0, cubic as c_int);
        for (s, &m) in counts.iter().enumerate() {
            let m = m as usize;
            let mut count: c_int = 0;
            // tokA: at most one token for every gap (q + 1) and point (m), each part filled up to a multiple of 4
            let r = unsafe { srp_tokA(cub, DROP as c_int, q as c_int, self.known.as_ptr(), m as c_int, keys[q..].as_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
            each(s, 0, (&self.tok[..count as usize], &self.raw[..r as usize]));
            let r = unsafe { srp_tokB(cub, DROP as c_int, CDROP as c_int, q as c_int, m as c_int, pt.as_ptr(), self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr()) };
            each(s, 1, (&self.tok[..4 * m], &self.raw[..r as usize]));
            if s + 1 < counts.len() {
                for (w, k) in self.new.iter_mut().zip(&keys[q..q + m]) {
                    *w = if cubic { *k } else { k >> 10 };
                }
                unsafe { srp_mergeKeys(q as c_int, self.known.as_ptr(), m as c_int, self.new.as_ptr(), self.merged.as_mut_ptr()) };
                std::mem::swap(&mut self.known, &mut self.merged);
            }
            q += m;
        }
    }
    fn scratch(&mut self, n: usize) {
        room(&mut self.cells, CELLS);
        room(&mut self.near, n + PAD);
        room(&mut self.index, n + PAD);
        room(&mut self.prev, n + PAD);
        room(&mut self.tok, 8 * n + 64);
        room(&mut self.raw, 40 * n + 64);
    }
    /// Intensity, class and the low bits of the colours, from the same neighbours as the colours
    pub fn style(&mut self, cubic: bool, counts: &[u32], pt: &[Pt], intensity: Option<&[u16]>, class: &[u8]) -> Tokens<'_> {
        let n = class.len();
        assert!(pt.len() >= n + PAD && intensity.map_or(true, |i| i.len() == n));
        self.scratch(n);
        let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
        assert_eq!(cnt.iter().sum::<c_int>() as usize, n);
        let mut count: c_int = 0;
        let r = unsafe { srp_tokStyle(cubic as c_int, CDROP as c_int, cnt.len() as c_int, cnt.as_ptr(), pt.as_ptr(), intensity.map_or(std::ptr::null(), |i| i.as_ptr()), class.as_ptr(), self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
        (&self.tok[..count as usize], &self.raw[..r as usize])
    }
    /// The points in time order, and their times. known: only `line` differs from the call before, so the ranks of the points are still there
    #[allow(clippy::too_many_arguments)]
    pub fn path(&mut self, known: bool, pt: &[Pt], order: &[u32], time: &[f64], unit: f64, period: f64, line: f64) -> Tokens<'_> {
        let n = order.len();
        assert!(pt.len() >= n + PAD && time.len() == n && (!known || self.ranks.len() >= n) && order.iter().all(|&i| (i as usize) < n));
        self.scratch(n);
        if !known {
            room(&mut self.ranks, n);
        }
        let mut count: c_int = 0;
        let r = unsafe { srp_tokPath(known as c_int, self.ranks.as_mut_ptr(), n as c_int, pt.as_ptr(), order.as_ptr() as *const c_int, time.as_ptr(), unit, period, line, self.cells.as_mut_ptr(), self.index.as_mut_ptr(), self.prev.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
        (&self.tok[..count as usize], &self.raw[..r as usize])
    }
    /// One entropy-coded block
    pub fn block(&mut self, (tok, raw): Tokens, model: &Model) -> Result<Vec<u8>, String> {
        let m = tok.len();
        assert!(m % 4 == 0 && tok.iter().all(|&t| (t as usize) < model.freq.len()));
        room(&mut self.tok, 2 * m + 8);
        room(&mut self.out, 4 * m + 64);
        let w = unsafe { srp_encode(m as c_int, tok.as_ptr(), model.freq.as_ptr(), model.cum.as_ptr(), self.tok.as_mut_ptr(), self.out.as_mut_ptr()) };
        if w < 0 {
            return Err("model misses a symbol".into());
        }
        Ok([&self.out[..w as usize], raw].concat())
    }
    /// The order in which the thinning visits the points of a tile
    pub fn order_tile(&mut self, p: &[P3], shift: u32, bits: u32) -> Vec<u32> {
        let mut e = vec![0u32; (1 << (3 * bits)) + 1];
        let (mut key, mut out) = (vec![0u32; p.len()], vec![0u32; p.len()]);
        unsafe { srp_orderTile(p.len() as c_int, p.as_ptr(), shift as c_int, bits as c_int, e.as_mut_ptr(), key.as_mut_ptr(), out.as_mut_ptr()) };
        out
    }
    /// Steps k0 to k1 - 1 of the thinning. `step`: 255 = not chosen yet
    #[allow(clippy::too_many_arguments)]
    pub fn thin_tile(&mut self, p: &[P3], step: &mut [u8], around: &[PS], corner: [i64; 3], side: i64, r0: f64, k0: usize, k1: usize) {
        let (n, nf) = (p.len(), around.len());
        assert_eq!(step.len(), n);
        self.dist.clear();
        self.dist.resize(n, 1e30);
        room(&mut self.left, n);
        room(&mut self.chosen, n);
        room(&mut self.prev, nf + n);
        room(&mut self.cells, 1 << 21);
        unsafe { srp_thinTile(n as c_int, p.as_ptr(), step.as_mut_ptr(), self.dist.as_mut_ptr(), nf as c_int, around.as_ptr(), corner[0] as c_int, corner[1] as c_int, corner[2] as c_int, side as c_int, r0, k0 as c_int, k1 as c_int, self.left.as_mut_ptr(), self.chosen.as_mut_ptr(), self.prev.as_mut_ptr(), self.cells.as_mut_ptr()) };
    }
}
/// Room for `n` points and what codec.c may read behind them
pub fn points(n: usize) -> Vec<Pt> {
    vec![Pt::default(); n + PAD]
}

/// Frequencies of the 64 tokens in every context, one table for the whole file
pub struct Model {
    pub freq: Vec<u16>,
    cum: Vec<u16>,
}
impl Model {
    /// Scales the counts of every context to a sum of 2048. A token that occurs keeps at least 1
    pub fn new(hist: &[u64]) -> Model {
        let mut freq = vec![0u16; hist.len()];
        for (v, f) in hist.chunks(64).zip(freq.chunks_mut(64)) {
            let sum: u64 = v.iter().sum();
            if sum == 0 {
                continue;
            }
            let mut left = 2048i32;
            for (c, f) in v.iter().zip(f.iter_mut()) {
                if *c > 0 {
                    *f = crate::util::round(*c as f64 / sum as f64 * 2048.0).max(1.0) as u16;
                    left -= *f as i32;
                }
            }
            while left != 0 {
                let s = left.signum();
                let (mut best, mut gain) = (0, f64::NEG_INFINITY);
                for k in 0..64 {
                    if v[k] == 0 || left < 0 && f[k] < 2 {
                        continue;
                    }
                    let g = v[k] as f64 * ((f[k] as i32 + s) as f64 / f[k] as f64).log2();
                    if g > gain {
                        (gain, best) = (g, k);
                    }
                }
                f[best] = (f[best] as i32 + s) as u16;
                left -= s;
            }
        }
        let mut cum = vec![0u16; hist.len()];
        unsafe { srp_cumulate(freq.as_ptr(), cum.as_mut_ptr(), (hist.len() / 64) as c_int) };
        Model { freq, cum }
    }
}
