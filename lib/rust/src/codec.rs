//! lib/core/codec.c, compiled for this machine. See build.rs.
use std::os::raw::c_int;

/// A point inside a node: 10 bits per axis and the colour as g, r - g, b - g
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
    fn srp_tokA(cub: c_int, q: c_int, known: *const u32, m: c_int, k: *const u32, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_tokB(cub: c_int, at: c_int, m: c_int, pt: *const Pt, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, tok: *mut u16, raw: *mut u8) -> c_int;
    fn srp_mergeKeys(q: c_int, known: *const u32, m: c_int, p: *const u32, out: *mut u32);
    fn srp_cumulate(freq: *const u16, cum: *mut u16, nctx: c_int);
    fn srp_encode(count: c_int, tok: *const u16, freq: *const u16, cum: *const u16, scratch: *mut u16, out: *mut u8) -> c_int;
    fn srp_tokStyle(cub: c_int, nseg: c_int, cnt: *const c_int, pt: *const Pt, i: *const u16, c: *const u8, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_tokPath(known: c_int, ranks: *mut c_int, n: c_int, pt: *const Pt, ord: *const c_int, time: *const f64, unit: f64, period: f64, line: f64, hd: *mut c_int, nx: *mut c_int, pv: *mut c_int, cp: *mut Pt, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_tokScan(cub: c_int, nseg: c_int, cnt: *const c_int, pt: *const Pt, i: *const u16, g: *const u8, ng: c_int, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, q: *mut Pt, j: *mut u16, tok: *mut u16, raw: *mut u8, count: *mut c_int) -> c_int;
    fn srp_decScan(cub: c_int, nseg: c_int, cnt: *const c_int, inp: *const u8, t: *const u32, pt: *const Pt, i: *mut u16, g: *mut u8, ng: c_int, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, q: *mut Pt, j: *mut u16) -> c_int;
    fn srp_tokLow(cub: c_int, nseg: c_int, cnt: *const c_int, pt: *const Pt, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, tok: *mut u16) -> c_int;
    fn srp_decLow(cub: c_int, nseg: c_int, cnt: *const c_int, inp: *const u8, t: *const u32, pt: *mut Pt, l: *mut u8, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int);
    fn srp_fillColor(n: c_int, v: *const u32, pt: *mut Pt);
    fn srp_orderTile(n: c_int, p: *const P3, j: c_int, b: c_int, e: *mut u32, key: *mut u32, out: *mut u32);
    fn srp_tables(freq: *const u16, t: *mut u32, nctx: c_int);
    fn srp_fillPt(n: c_int, ax: c_int, pos: *const u32, pt: *mut Pt);
    fn srp_decA(cub: c_int, q: c_int, m: c_int, inp: *const u8, t: *const u32, known: *const u32, cnt: *mut u32, p: *mut u32);
    fn srp_decB(cub: c_int, ax: c_int, at: c_int, m: c_int, inp: *const u8, t: *const u32, p: *const u32, pt: *mut Pt, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int, pos: *mut u32, rgba: *mut u32);
    fn srp_decStyle(cub: c_int, nseg: c_int, cnt: *const c_int, inp: *const u8, t: *const u32, pt: *const Pt, i: *mut u16, c: *mut u8, hd: *mut c_int, cp: *mut Pt, ci: *mut c_int);
    fn srp_decPath(n: c_int, stop: c_int, pt: *const Pt, inp: *const u8, t: *const u32, timed: c_int, unit: f64, period: f64, line: f64, hd: *mut c_int, nx: *mut c_int, pv: *mut c_int, e: *mut Pt, cand: *mut u64, ord: *mut c_int, time: *mut f64) -> c_int;
    fn srp_thinTile(n: c_int, p: *const P3, st: *mut u8, d: *mut f32, nf: c_int, f: *const PS, ox: c_int, oy: c_int, oz: c_int, side: c_int, r0: f64, k0: c_int, k1: c_int, l: *mut c_int, a: *mut PS, nx: *mut c_int, hd: *mut c_int);
}

pub const NCTX: usize = 426;
pub const ACTX: usize = 258;
/// before version 0.11
pub const OLD_ACTX: usize = 102;
/// most scanners that are told apart
pub const GROUPS: usize = 8;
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
            let r = unsafe { srp_tokA(cub, q as c_int, self.known.as_ptr(), m as c_int, keys[q..].as_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
            each(s, 0, (&self.tok[..count as usize], &self.raw[..r as usize]));
            let r = unsafe { srp_tokB(cub, q as c_int, m as c_int, pt.as_ptr(), self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr()) };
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
    /// Intensity or class, from the same neighbours as the colours
    pub fn style(&mut self, cubic: bool, counts: &[u32], pt: &[Pt], intensity: Option<&[u16]>, class: Option<&[u8]>) -> Tokens<'_> {
        let n = counts.iter().sum::<u32>() as usize;
        assert!(pt.len() >= n + PAD && intensity.map_or(true, |i| i.len() == n) && class.map_or(true, |c| c.len() == n));
        self.scratch(n);
        let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
        assert_eq!(cnt.iter().sum::<c_int>() as usize, n);
        let mut count: c_int = 0;
        let r = unsafe { srp_tokStyle(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), pt.as_ptr(), intensity.map_or(std::ptr::null(), |i| i.as_ptr()), class.map_or(std::ptr::null(), |c| c.as_ptr()), self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
        (&self.tok[..count as usize], &self.raw[..r as usize])
    }
    /// The scanner of every point (group, if there is more than one: groups) and its intensity, as a number in the list of values of the scanner
    pub fn scan(&mut self, cubic: bool, counts: &[u32], pt: &[Pt], intensity: Option<&[u16]>, group: &[u8], groups: usize) -> Tokens<'_> {
        let n = counts.iter().sum::<u32>() as usize;
        assert!(pt.len() >= n + PAD && intensity.map_or(true, |i| i.len() == n) && group.len() == n && (1..=GROUPS).contains(&groups) && group.iter().all(|&g| (g as usize) < groups));
        self.scratch(n);
        let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
        let (mut q, mut j, mut count) = (points(n), vec![0u16; n + PAD], 0);
        let r = unsafe { srp_tokScan(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), pt.as_ptr(), intensity.map_or(std::ptr::null(), |i| i.as_ptr()), group.as_ptr(), groups as c_int, self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), q.as_mut_ptr(), j.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
        (&self.tok[..count as usize], &self.raw[..r as usize])
    }
    /// The lower bits of the colours. Pt::c: the whole colour, r | g << 8 | b << 16
    pub fn low(&mut self, cubic: bool, counts: &[u32], pt: &[Pt]) -> Tokens<'_> {
        let n = counts.iter().sum::<u32>() as usize;
        assert!(pt.len() >= n + PAD);
        self.scratch(n);
        let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
        let count = unsafe { srp_tokLow(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), pt.as_ptr(), self.cells.as_mut_ptr(), self.near.as_mut_ptr(), self.index.as_mut_ptr(), self.tok.as_mut_ptr()) };
        (&self.tok[..count as usize], &[])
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
        let r = unsafe { srp_tokPath(known as c_int, self.ranks.as_mut_ptr(), n as c_int, pt.as_ptr(), order.as_ptr() as *const c_int, time.as_ptr(), unit, period, line, self.cells.as_mut_ptr(), self.index.as_mut_ptr(), self.prev.as_mut_ptr(), self.near.as_mut_ptr(), self.tok.as_mut_ptr(), self.raw.as_mut_ptr(), &mut count) };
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

// ---------- decoding, for verify and restore. The file may be damaged: before codec.c runs, everything that it uses as a length or an
// index is checked, and its input gets room behind it for all it can read
/// 64 words and 2048 bytes per context
const CTX: usize = 64 + 2048 / 4;
/// Tables of a model for the decoders
pub struct Tables(Vec<u32>);
impl Tables {
    /// None if a context does not sum to 2048 or 0
    pub fn new(freq: &[u16]) -> Option<Tables> {
        if freq.chunks(64).any(|c| !matches!(c.iter().map(|&f| f as u32).sum::<u32>(), 0 | 2048)) {
            return None;
        }
        let nctx = freq.len() / 64;
        // damaged blocks can lead to contexts a little beyond the last one: they read zeros
        let mut t = vec![0u32; (nctx + 64) * CTX];
        unsafe { srp_tables(freq.as_ptr(), t.as_mut_ptr(), nctx as c_int) };
        Some(Tables(t))
    }
}
/// A coded block, 4-byte aligned, with room for `symbols` symbols behind it: none takes more than 2 bytes of words and 9 of raw bits.
/// None if its header puts the raw bits outside of it
fn coded(b: &[u8], symbols: usize) -> Option<Vec<u32>> {
    if b.len() < 20 || 20 + 2 * crate::util::u32_at(b, 16) as usize > b.len() {
        return None;
    }
    let mut v = vec![0u32; (b.len() + 16 * symbols + 64).div_ceil(4)];
    unsafe { std::slice::from_raw_parts_mut(v.as_mut_ptr() as *mut u8, b.len()) }.copy_from_slice(b);
    Some(v)
}
fn fill(axis: u8, pos: &[u32]) -> Vec<Pt> {
    let mut pt = points(pos.len());
    unsafe { srp_fillPt(pos.len() as c_int, axis as c_int, pos.as_ptr(), pt.as_mut_ptr()) };
    pt
}
/// The display points of a node, as for the GPU: 10:10:10 positions and RGBA, in stored order. None if a segment is damaged
pub fn display_points(cubic: bool, axis: u8, segs: &[Vec<u8>], counts: &[u32], t: &Tables) -> Option<(Vec<u32>, Vec<u32>)> {
    let all: usize = counts.iter().map(|&m| m as usize).sum();
    let most = counts.iter().copied().max().unwrap_or(0) as usize;
    let (mut known, mut merged, mut gaps) = (vec![0u32; all + PAD], vec![0u32; all + PAD], vec![0u32; all + PAD]);
    let (mut keys, mut pos, mut rgba) = (vec![0u32; most + PAD], vec![0u32; most + PAD], vec![0u32; most + PAD]);
    let (mut pt, mut cells, mut near, mut index) = (points(all), vec![0 as c_int; CELLS], vec![Pt::default(); all + PAD], vec![0 as c_int; all + PAD]);
    let (mut out_pos, mut out_rgba) = (Vec::with_capacity(all), Vec::with_capacity(all));
    let (cub, end) = (cubic as c_int, if cubic { (1u32 << 30) - 1 } else { (1 << 20) - 1 });
    let mut q = 0;
    for (s, (b, &m)) in segs.iter().zip(counts).enumerate() {
        let m = m as usize;
        let la = crate::util::u32_at(b.get(..4)?, 0) as usize;
        let (a, bb) = (coded(b.get(4..4 + la)?, q + m + 4)?, coded(&b[4 + la..], 4 * m + 4)?);
        unsafe { srp_decA(cub, q as c_int, m as c_int, a.as_ptr() as *const u8, t.0.as_ptr(), known.as_ptr(), gaps.as_mut_ptr(), keys.as_mut_ptr()) };
        // keys outside of the node, or out of order, would put points outside of the grid of decB
        if keys[..m].iter().any(|&k| k > end) || keys[..m].windows(2).any(|w| w[0] > w[1]) {
            return None;
        }
        unsafe {
            srp_decB(cub, axis as c_int, q as c_int, m as c_int, bb.as_ptr() as *const u8, t.0.as_ptr(), keys.as_ptr(), pt.as_mut_ptr(), cells.as_mut_ptr(), near.as_mut_ptr(), index.as_mut_ptr(), pos.as_mut_ptr(), rgba.as_mut_ptr())
        };
        out_pos.extend_from_slice(&pos[..m]);
        out_rgba.extend_from_slice(&rgba[..m]);
        if s + 1 < segs.len() {
            unsafe { srp_mergeKeys(q as c_int, known.as_ptr(), m as c_int, keys.as_ptr(), merged.as_mut_ptr()) };
            std::mem::swap(&mut known, &mut merged);
        }
        q += m;
    }
    Some((out_pos, out_rgba))
}
/// Intensity and class of the points of a node, stored order. b: the coded block. has: 1 intensity, 2 class
pub fn style_values(cubic: bool, axis: u8, b: &[u8], has: u8, counts: &[u32], pos: &[u32], t: &Tables) -> Option<(Vec<u16>, Vec<u8>)> {
    let n = pos.len();
    let input = coded(b, 2 * n + 4)?;
    let (pt, mut cells, mut near, mut index) = (fill(axis, pos), vec![0 as c_int; CELLS], vec![Pt::default(); n + PAD], vec![0 as c_int; n + PAD]);
    let (mut i, mut c) = (vec![0u16; n + PAD], vec![0u8; n + PAD]);
    let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
    let (ip, cp) = (if has & 1 > 0 { i.as_mut_ptr() } else { std::ptr::null_mut() }, if has & 2 > 0 { c.as_mut_ptr() } else { std::ptr::null_mut() });
    unsafe { srp_decStyle(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), input.as_ptr() as *const u8, t.0.as_ptr(), pt.as_ptr(), ip, cp, cells.as_mut_ptr(), near.as_mut_ptr(), index.as_mut_ptr()) };
    i.truncate(n);
    c.truncate(n);
    Some((i, c))
}
/// Version 0.11: the numbers of the intensities in the lists of their scanners, if there are any, and the scanner of every point. None if the block is damaged
#[allow(clippy::too_many_arguments)]
pub fn scan_values(cubic: bool, axis: u8, b: &[u8], intensity: bool, groups: usize, counts: &[u32], pos: &[u32], t: &Tables) -> Option<(Vec<u16>, Vec<u8>)> {
    let n = pos.len();
    let input = coded(b, 2 * n + 4)?;
    let (pt, mut cells, mut near, mut index) = (fill(axis, pos), vec![0 as c_int; CELLS], vec![Pt::default(); n + PAD], vec![0 as c_int; n + PAD]);
    let (mut i, mut g, mut q, mut j) = (vec![0u16; n + PAD], vec![0u8; n + PAD], points(n), vec![0u16; n + PAD]);
    let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
    let ip = if intensity { i.as_mut_ptr() } else { std::ptr::null_mut() };
    let good = unsafe { srp_decScan(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), input.as_ptr() as *const u8, t.0.as_ptr(), pt.as_ptr(), ip, g.as_mut_ptr(), groups as c_int, cells.as_mut_ptr(), near.as_mut_ptr(), index.as_mut_ptr(), q.as_mut_ptr(), j.as_mut_ptr()) };
    i.truncate(n);
    g.truncate(n);
    (good > 0).then_some((i, g))
}
/// Version 0.11: the lower bits of the colours, stored order. rgba: from display_points
pub fn low_bits(cubic: bool, axis: u8, b: &[u8], counts: &[u32], pos: &[u32], rgba: &[u32], t: &Tables) -> Option<Vec<u8>> {
    let n = pos.len();
    let input = coded(b, 3 * n + 4)?;
    let (mut pt, mut cells, mut near, mut index, mut low) = (fill(axis, pos), vec![0 as c_int; CELLS], vec![Pt::default(); n + PAD], vec![0 as c_int; n + PAD], vec![0u8; n]);
    assert!(rgba.len() == n);
    let cnt: Vec<c_int> = counts.iter().map(|&m| m as c_int).collect();
    unsafe {
        srp_fillColor(n as c_int, rgba.as_ptr(), pt.as_mut_ptr());
        srp_decLow(cubic as c_int, cnt.len() as c_int, cnt.as_ptr(), input.as_ptr() as *const u8, t.0.as_ptr(), pt.as_mut_ptr(), low.as_mut_ptr(), cells.as_mut_ptr(), near.as_mut_ptr(), index.as_mut_ptr());
    }
    Some(low)
}
/// The stored index of every point in time order, and the times. None if the block is damaged
pub fn time_order(axis: u8, b: &[u8], pos: &[u32], t: &Tables, unit: f64, period: f64, line: f64) -> Option<(Vec<u32>, Vec<f64>)> {
    let n = pos.len();
    // per point at most 11 symbols, and 64 raw bits for the first time
    let input = coded(b, 11 * n + 8)?;
    let pt = fill(axis, pos);
    let (mut cells, mut next, mut prev, mut cand) = (vec![0 as c_int; CELLS], vec![0 as c_int; n + PAD], vec![0 as c_int; CELLS], vec![0u64; 520]);
    let mut near = points(n);
    let (mut ord, mut time) = (vec![0 as c_int; n + PAD], vec![0f64; n + PAD]);
    let m = unsafe {
        srp_decPath(n as c_int, -1, pt.as_ptr(), input.as_ptr() as *const u8, t.0.as_ptr(), 1, unit, period, line, cells.as_mut_ptr(), next.as_mut_ptr(), prev.as_mut_ptr(), near.as_mut_ptr(), cand.as_mut_ptr(), ord.as_mut_ptr(), time.as_mut_ptr())
    };
    if m as usize != n {
        return None;
    }
    time.truncate(n);
    Some((ord[..n].iter().map(|&i| i as u32).collect(), time))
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
