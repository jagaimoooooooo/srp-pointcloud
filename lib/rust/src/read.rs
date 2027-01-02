//! Reads an .srp file again, the same way as lib/core/format.mjs. `verify` compares every node with the checksum of its original records,
//! `restore` writes the LAS file of one source. The file is read node by node, never as a whole.
use crate::codec::{self, Tables, ACTX, NCTX};
use crate::layout::{head_sum, tail, OLDEST, VERSION};
use crate::crew::{cores, each, now};
use crate::node::Coarse;
use crate::scan::Scanners;
use crate::util::*;
use libdeflater::{DecompressionError, Decompressor};
use std::fs::File;
use std::io::{BufWriter, Write};

const USAGE: &str = "usage: srp-convert verify file.srp
       srp-convert restore file.srp out.las [source number]    the LAS file of one source again (sources are counted through all parts)
  --threads=N  CPU cores to use (default: all, at most 8). Fewer cores also need less memory";
const HEADER: u64 = 256;

/// args: as on the command line, beginning with verify or restore. Returns the exit code
pub fn run(args: &[String]) -> Res<i32> {
    codec::init();
    // a check that was forgotten must not end in a panic: what is read comes from a file that may be damaged
    std::panic::set_hook(Box::new(|_| {}));
    let mut threads = cores();
    let mut names = vec![];
    for a in &args[1..] {
        match a.strip_prefix("--threads=") {
            Some(v) => threads = v.parse().ok().filter(|&v| v > 0).ok_or_else(|| format!("--threads: \"{v}\" is not a usable value"))?,
            None => names.push(a.as_str()),
        }
    }
    let work = || match (args[0].as_str(), &names[..]) {
        ("verify", [file]) => Ok(if now(verify(file, threads))? { 0 } else { 1 }),
        ("restore", [file, out]) => now(restore(file, out, "0", threads)).map(|_| 0),
        ("restore", [file, out, which]) => now(restore(file, out, which, threads)).map(|_| 0),
        _ => Err(USAGE.into()),
    };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).unwrap_or_else(|_| Err(damaged()))
}

// ---------- JSON, as the converter writes it
enum J {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<J>),
    Obj(Vec<(String, J)>),
}
static NONE: J = J::Null;
impl std::ops::Index<&str> for J {
    type Output = J;
    fn index(&self, k: &str) -> &J {
        match self {
            J::Obj(v) => v.iter().find(|e| e.0 == k).map_or(&NONE, |e| &e.1),
            _ => &NONE,
        }
    }
}
impl J {
    /// NaN if it is not a number, as JavaScript reads it
    fn num(&self) -> f64 {
        if let J::Num(v) = self { *v } else { f64::NAN }
    }
    fn text(&self) -> &str {
        if let J::Str(s) = self { s } else { "" }
    }
    fn list(&self) -> &[J] {
        if let J::Arr(v) = self { v } else { &[] }
    }
    fn yes(&self) -> bool {
        matches!(self, J::Bool(true))
    }
}
fn json(s: &[u8]) -> Res<J> {
    let mut p = 0;
    let v = parse(s, &mut p, 0).ok_or("the file is damaged: its JSON cannot be read")?;
    skip(s, &mut p);
    if p < s.len() {
        return Err("the file is damaged: its JSON cannot be read".into());
    }
    Ok(v)
}
fn skip(s: &[u8], p: &mut usize) {
    while s.get(*p).is_some_and(|c| c.is_ascii_whitespace()) {
        *p += 1;
    }
}
fn parse(s: &[u8], p: &mut usize, depth: usize) -> Option<J> {
    skip(s, p);
    if depth > 64 {
        return None;
    }
    let word = |p: &mut usize, w: &[u8], v: J| s[*p..].starts_with(w).then(|| { *p += w.len(); v });
    match *s.get(*p)? {
        b'{' | b'[' => {
            let obj = s[*p] == b'{';
            let (mut keys, mut vals) = (vec![], vec![]);
            *p += 1;
            skip(s, p);
            if s.get(*p) == Some(&if obj { b'}' } else { b']' }) {
                *p += 1;
            } else {
                loop {
                    if obj {
                        let J::Str(k) = parse(s, p, depth + 1)? else { return None };
                        skip(s, p);
                        (s.get(*p) == Some(&b':')).then_some(())?;
                        *p += 1;
                        keys.push(k);
                    }
                    vals.push(parse(s, p, depth + 1)?);
                    skip(s, p);
                    match *s.get(*p)? {
                        b',' => *p += 1,
                        b'}' if obj => { *p += 1; break; }
                        b']' if !obj => { *p += 1; break; }
                        _ => return None,
                    }
                }
            }
            Some(if obj { J::Obj(keys.into_iter().zip(vals).collect()) } else { J::Arr(vals) })
        }
        b'"' => {
            *p += 1;
            let mut out = vec![];
            let hex = |p: &mut usize| { let v = u32::from_str_radix(std::str::from_utf8(s.get(*p..*p + 4)?).ok()?, 16).ok()?; *p += 4; Some(v) };
            loop {
                match *s.get(*p)? {
                    b'"' => { *p += 1; return String::from_utf8(out).ok().map(J::Str); }
                    b'\\' => {
                        *p += 2;
                        let c = match *s.get(*p - 1)? {
                            b'n' => '\n', b'r' => '\r', b't' => '\t', b'b' => '\u{8}', b'f' => '\u{c}',
                            b'u' => {
                                let mut u = hex(p)?;
                                if (0xd800..0xdc00).contains(&u) && s[*p..].starts_with(b"\\u") {
                                    let mut q = *p + 2;
                                    if let Some(l @ 0xdc00..0xe000) = hex(&mut q) { u = 0x10000 + (u - 0xd800 << 10) + (l - 0xdc00); *p = q; }
                                }
                                char::from_u32(u).unwrap_or('\u{fffd}')
                            }
                            c => c as char,
                        };
                        out.extend_from_slice(c.encode_utf8(&mut [0; 4]).as_bytes());
                    }
                    c => { out.push(c); *p += 1; }
                }
            }
        }
        b't' => word(p, b"true", J::Bool(true)),
        b'f' => word(p, b"false", J::Bool(false)),
        b'n' => word(p, b"null", J::Null),
        _ => {
            let from = *p;
            while s.get(*p).is_some_and(|c| b"+-.eE0123456789".contains(c)) {
                *p += 1;
            }
            std::str::from_utf8(&s[from..*p]).ok()?.parse().ok().map(J::Num)
        }
    }
}

// ---------- the parts of a file
/// size: what it should give; most: more is damage
fn inflate(b: &[u8], size: usize, most: usize) -> Res<Vec<u8>> {
    let (mut d, mut out) = (Decompressor::new(), vec![0u8; size.clamp(64, 1 << 26)]);
    loop {
        match d.deflate_decompress(b, &mut out) {
            Ok(n) => { out.truncate(n); return Ok(out); }
            Err(DecompressionError::InsufficientSpace) if out.len() < most => { let l = (2 * out.len()).min(most); out.resize(l, 0); }
            Err(_) => return Err("the file is damaged: a deflate stream cannot be read".into()),
        }
    }
}
fn u16s(b: &[u8]) -> Vec<u16> {
    b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect()
}
/// b[from..to], shorter where b ends, as subarray in JavaScript
fn sub(b: &[u8], from: usize, to: usize) -> &[u8] {
    let from = from.min(b.len());
    &b[from..to.clamp(from, b.len())]
}
/// at..at + len of the file. Checked against its size before anything is allocated: the lengths come from the file
fn read(f: &File, size: u64, at: u64, len: u64) -> Res<Vec<u8>> {
    match at.checked_add(len) {
        Some(end) if end <= size => Ok(slice(f, at, end)?),
        _ => Err("the file is damaged: it points past its end".into()),
    }
}
/// CRC32 of a part of the file that can be large, e.g. with waveforms: piece by piece
fn sum(f: &File, from: u64, to: u64) -> Res<u32> {
    let (mut c, mut at) = (crc32fast::Hasher::new(), from);
    while at < to {
        let end = to.min(at + (1 << 20));
        c.update(&slice(f, at, end)?);
        at = end;
    }
    Ok(c.finalize())
}
fn get(b: &[u8], o: usize) -> u8 {
    b.get(o).copied().unwrap_or(0)
}
fn damaged() -> Box<dyn std::error::Error + Send + Sync> {
    "the file is damaged".into()
}

struct Head {
    base: u64,
    /// the class has a region of its own (from version 0.10 on)
    split: bool,
    /// scanners are told apart (from version 0.11 on)
    scan: bool,
    /// the header, the pages, the metadata and every unit have a CRC32 (from version 0.11 on)
    checked: bool,
    meta_crc: u32,
    attr_crc: u32,
    points: u64,
    nodes: u64,
    root: [i64; 3],
    root_log2: u32,
    hi_bits: u32,
    dir: (u64, usize, usize),
    meta: u64,
    file_len: u64,
    dir_crc: u32,
    attr: (u64, usize),
    next: u64,
}
fn head(b: &[u8], base: u64) -> Res<Head> {
    if u32_at(b, 0) != 0x1a505253 {
        return Err("not an SRP file".into());
    }
    if b[4] != 0 || !(OLDEST..=VERSION).contains(&b[5]) {
        return Err(format!("SRP {}.{} is not supported by this 0.{VERSION} reader", b[4], b[5]).into());
    }
    let checked = b[5] > 10;
    if checked && head_sum(b) != u32_at(b, 248) {
        return Err("the file is damaged: its header does not match its checksum".into());
    }
    if checked && u32_at(b, 240) != 0 {
        return Err("the file needs a newer reader".into());
    }
    if b[84] > 32 {
        return Err(damaged());
    }
    let at = |o| base.saturating_add(u64_at(b, o));
    Ok(Head {
        base,
        split: b[5] > 9,
        scan: b[5] > 10,
        checked,
        meta_crc: u32_at(b, 232),
        attr_crc: u32_at(b, 236),
        points: u64_at(b, 8),
        nodes: u64_at(b, 16),
        root: [0, 4, 8].map(|i| i32_at(b, 72 + i) as i64),
        root_log2: b[84] as u32,
        hi_bits: b[86] as u32,
        dir: (at(88), u32_at(b, 96) as usize, u32_at(b, 100) as usize),
        meta: at(144),
        file_len: u64_at(b, 152),
        dir_crc: u32_at(b, 184),
        attr: (at(200), u32_at(b, 208) as usize),
        next: u64_at(b, 216),
    })
}

#[derive(Default)]
struct Nd {
    d: u32,
    x: i64,
    y: i64,
    z: i64,
    n: usize,
    lb: u32,
    /// exact low bits of a point, all axes
    bits: usize,
    /// per axis, if it is coarse
    grid: [Option<Coarse>; 3],
    cubic: bool,
    axis: u8,
    step: Vec<u8>,
    count: Vec<u32>,
    seg: Vec<u64>,
    seg_len: Vec<u32>,
    fine: (u64, usize),
    class: (u64, usize),
    style: (u64, usize),
    cold: (u64, usize),
    mask: u8,
    kids: Vec<usize>,
    page: Option<(u64, usize, usize, u32)>,
}
pub struct Part {
    h: Head,
    info: J,
    meta: J,
    /// where the blocks of the metadata start
    blocks: u64,
    nodes: Vec<Nd>,
    /// breadth first, tree after tree: the order of the checksums, and of the points in a restored file
    order: Vec<usize>,
    pages: usize,
    model: Tables,
    attrs: Tables,
    /// intensities of every scanner
    values: Vec<Vec<u16>>,
    crcs: Vec<u32>,
    /// of the whole file
    size: u64,
    /// bytes of the index pages read so far
    paged: u64,
    /// what these unpack to
    unpacked: u64,
    /// points in the nodes read so far
    counted: u64,
}
/// a file is one part, or several parts one after the other when surveys were appended later
fn open(f: &File) -> Res<Vec<Part>> {
    let size = f.metadata()?.len();
    let (mut parts, mut at) = (vec![], 0);
    loop {
        let p = part(f, size, at)?;
        // a later part always lies behind the one before
        if p.h.next != 0 && p.h.next < at.saturating_add(p.h.file_len) {
            return Err("the file is damaged: its parts overlap".into());
        }
        at = p.h.next;
        parts.push(p);
        if at == 0 {
            return Ok(parts);
        }
        if parts.len() > 1 << 16 {
            return Err(damaged());
        }
    }
}
const PAGES: &str = "the file is damaged: its index pages are larger than the part";
const TOO_MANY: &str = "the file is damaged: it does not have as many nodes as its header says";
/// What the index pages of a part of this length may unpack to: far above what real files need. See takePage in format.mjs (#229)
fn most(file_len: u64) -> u64 {
    file_len.saturating_mul(8).saturating_add(1 << 20)
}
fn part(f: &File, size: u64, base: u64) -> Res<Part> {
    let ends = |need: u64| format!("file ends at {size}, this part needs {need} bytes: incomplete copy?");
    if size < base.saturating_add(HEADER) {
        return Err(ends(base.saturating_add(HEADER)).into());
    }
    let h = head(&slice(f, base, base + HEADER)?, base)?;
    if h.file_len < HEADER {
        return Err(damaged());
    }
    if size < base.saturating_add(h.file_len) {
        return Err(ends(base.saturating_add(h.file_len)).into());
    }
    // every node has a checksum of 4 bytes in its part, so a larger number cannot be true
    if h.nodes > h.file_len / 4 {
        return Err(TOO_MANY.into());
    }
    let dz = read(f, size, h.dir.0, h.dir.1 as u64)?;
    if crc32fast::hash(&dz) != h.dir_crc {
        return Err("directory is damaged".into());
    }
    let dir = inflate(&dz, h.dir.2, h.dir.2)?;
    let jl = u32_at(dir.get(..4).ok_or_else(damaged)?, 0) as usize;
    let info = json(dir.get(4..4 + jl).ok_or_else(damaged)?)?;
    let mut o = 4 + jl;
    let model = Tables::new(&u16s(dir.get(o..o + NCTX * 128).ok_or_else(damaged)?)).ok_or_else(damaged)?;
    o += NCTX * 128;
    // the frequencies, and from version 0.11 on the intensities of every scanner
    let (actx, most) = if h.scan { (ACTX, ACTX * 128 + 2 + codec::GROUPS * 65537 * 2) } else { (codec::OLD_ACTX, codec::OLD_ACTX * 128) };
    let packed = read(f, size, h.attr.0, h.attr.1 as u64)?;
    if h.checked && crc32fast::hash(&packed) != h.attr_crc {
        return Err("the file is damaged: a table does not match its checksum".into());
    }
    let attr = inflate(&packed, actx * 128, most)?;
    let mut freq = u16s(attr.get(..actx * 128).ok_or_else(damaged)?);
    freq.resize(ACTX * 64, 0);
    let attrs = Tables::new(&freq).ok_or_else(damaged)?;
    let values = if h.scan { Scanners::read(&u16s(&attr[actx * 128..])).ok_or_else(damaged)? } else { vec![] };
    let mut p = Part { h, info, meta: J::Null, blocks: 0, nodes: vec![], order: vec![], pages: 0, model, attrs, values, crcs: vec![], size, counted: 0, paged: 0, unpacked: 0 };
    let mut roots = vec![];
    for _ in 0..p.info["trees"].list().len() {
        let len = u32_at(dir.get(o..o + 4).ok_or_else(damaged)?, 0) as usize;
        let page = dir.get(o + 4..o + 4 + len).ok_or_else(damaged)?;
        roots.push(*p.page(None, page)?.first().ok_or_else(damaged)?);
        o += 4 + len;
    }
    for &r in &roots {
        p.load(f, r)?;
    }
    for &r in &roots {
        let mut now = vec![r];
        while !now.is_empty() {
            p.order.extend_from_slice(&now);
            now = now.iter().flat_map(|&q| p.nodes[q].kids.clone()).collect();
        }
    }
    let m = p.h.meta;
    if p.h.checked && sum(f, m, base.saturating_add(p.h.file_len))? != p.h.meta_crc {
        return Err("the file is damaged: its metadata does not match its checksum".into());
    }
    let jl = u32_at(&read(f, size, m, 4)?, 0) as u64;
    p.meta = json(&read(f, size, m + 4, jl)?)?;
    p.blocks = m + 4 + jl;
    if p.counted != p.h.points {
        return Err("the file is damaged: its nodes do not hold the points that its header says".into());
    }
    if p.nodes.len() as u64 != p.h.nodes {
        return Err(TOO_MANY.into());
    }
    p.crcs = p.block(f, "crc32")?.ok_or("the file has no checksums")?.chunks_exact(4).map(|c| u32_at(c, 0)).collect();
    Ok(p)
}
impl Part {
    fn load(&mut self, f: &File, q: usize) -> Res<()> {
        if let Some((off, len, raw, sum)) = self.nodes[q].page {
            // pages lie apart in their part. Pointed to over and over, one large page would be read again and again (#223)
            self.paged += len as u64;
            self.unpacked += raw as u64;
            if self.paged > self.h.file_len || self.unpacked > most(self.h.file_len) {
                return Err(PAGES.into());
            }
            let packed = read(f, self.size, off, len as u64)?;
            if self.h.checked && crc32fast::hash(&packed) != sum {
                return Err("the file is damaged: an index page does not match its checksum".into());
            }
            let page = inflate(&packed, raw, raw)?;
            self.page(Some(q), &page)?;
            self.pages += 1;
        }
        for k in self.nodes[q].kids.clone() {
            self.load(f, k)?;
        }
        Ok(())
    }
    /// A unit of a node: a step of core, fine, class, style or cold
    fn unit(&self, f: &File, at: u64, len: usize) -> Res<Vec<u8>> {
        let mut b = read(f, self.size, at, (len + self.tail(len)) as u64)?;
        if b.len() > len {
            if crc32fast::hash(&b[..len]) != u32_at(&b, len) {
                return Err(damaged());
            }
            b.truncate(len);
        }
        Ok(b)
    }
    fn tail(&self, len: usize) -> usize {
        if self.h.checked { tail(len) } else { 0 }
    }
    /// None if the metadata has no block of this name
    fn block(&self, f: &File, name: &str) -> Res<Option<Vec<u8>>> {
        let Some(b) = self.meta["blocks"].list().iter().find(|b| b["name"].text() == name) else { return Ok(None) };
        let at = self.blocks.checked_add(b["offset"].num() as u64).ok_or_else(damaged)?;
        Ok(Some(read(f, self.size, at, b["length"].num() as u64)?))
    }
    /// One index page: consecutive levels of a subtree. See readPage in format.mjs
    fn page(&mut self, owner: Option<usize>, b: &[u8]) -> Res<Vec<usize>> {
        let base = self.h.base;
        let need = |o: usize| if o <= b.len() { Ok(()) } else { Err(damaged()) };
        // from version 0.10 on the class has a region of its own: one more start, and one more length per node
        let more = self.h.split as usize;
        let (top, fixed) = (40 + 8 * more, 16 + 4 * more);
        need(top)?;
        let u64at = |o: usize| base.saturating_add(u64_at(b, o));
        let (levels, count, runs) = (u16_at(b, 0) as usize, u32_at(b, 4) as usize, u32_at(b, 12) as usize);
        let mut at = [u64at(16), if more > 0 { u64at(24) } else { 0 }, u64at(24 + 8 * more), u64at(32 + 8 * more)];
        let mut o = top;
        need(o + 12 * runs)?;
        let mut run = std::collections::HashMap::new();
        for _ in 0..runs {
            run.insert(u32_at(b, o), u64at(o + 4));
            o += 12;
        }
        let kids_of = |nd: &Nd| (0..8).filter(|c| nd.mask >> c & 1 > 0).map(|c| (nd.d + 1, nd.x * 2 + (c & 1), nd.y * 2 + (c >> 1 & 1), nd.z * 2 + (c >> 2 & 1))).collect::<Vec<_>>();
        let mut now: Vec<(u32, i64, i64, i64, Option<usize>)> = match owner {
            Some(q) => kids_of(&self.nodes[q]).into_iter().map(|(d, x, y, z)| (d, x, y, z, Some(q))).collect(),
            None => vec![(0, 0, 0, 0, None)],
        };
        let (mut out, mut last) = (vec![], vec![]);
        for l in 0..levels {
            let mut next = vec![];
            for (d, x, y, z, parent) in now {
                need(o + fixed)?;
                let s = b[o + 1] as usize;
                need(o + fixed + 8 * s)?;
                let mut nd = Nd { d, x, y, z, lb: self.h.root_log2.saturating_sub(d + self.h.hi_bits), cubic: b[o + 5] & 1 > 0, axis: b[o + 5] >> 1, mask: b[o], ..Default::default() };
                if nd.axis > 2 || d > 40 {
                    return Err(damaged());
                }
                for q in 0..s {
                    let e = o + fixed + 8 * q;
                    nd.step.push(b[e]);
                    nd.count.push(u32_at(b, e) >> 8);
                    nd.seg_len.push(u32_at(b, e + 4));
                }
                nd.n = nd.count.iter().map(|&c| c as usize).sum();
                // the decoders count points in 32-bit integers
                self.counted += nd.n as u64;
                if nd.n > 1 << 27 || self.counted > self.h.points {
                    return Err(damaged());
                }
                let by = u16_at(b, o + 6);
                if nd.lb > 0 && by > 0 {
                    let side = 1i64 << self.h.root_log2.checked_sub(d).ok_or_else(damaged)?;
                    for (a, at) in [x, y, z].into_iter().enumerate() {
                        let i = (by >> (5 * a) & 31) as usize;
                        if i > 0 {
                            let s = self.info["steps"].list().get(i - 1).ok_or_else(damaged)?.list();
                            let [k, r] = s else { return Err(damaged()) };
                            let (k, r) = (k.num() as i64, r.num() as i64);
                            if !(2..1 << 30).contains(&k) || !(0..k).contains(&r) {
                                return Err(damaged());
                            }
                            nd.grid[a] = Some(Coarse::new(self.h.root[a] + at * side, nd.lb, (k, r)));
                        }
                    }
                }
                let bits: usize = nd.grid.iter().map(|g| g.as_ref().map_or(nd.lb, |g| g.bits) as usize).sum();
                nd.bits = bits;
                // from version 0.11 on every step starts at a byte of its own and has its own checksum
                nd.fine.1 = if self.h.checked { nd.count.iter().map(|&c| { let len = (bits * c as usize).div_ceil(8); len + tail(len) }).sum() } else { (bits * nd.n).div_ceil(8) };
                if more > 0 {
                    nd.class.1 = u32_at(b, o + 8) as usize;
                }
                nd.style.1 = u32_at(b, o + 8 + 4 * more) as usize;
                nd.cold.1 = u32_at(b, o + 12 + 4 * more) as usize;
                o += fixed + 8 * s;
                let i = self.nodes.len();
                if nd.mask > 0 {
                    if l + 1 == levels {
                        last.push(i);
                    } else {
                        next.extend(kids_of(&nd).into_iter().map(|(d, x, y, z)| (d, x, y, z, Some(i))));
                    }
                }
                // stop here: a few pages that point to the same page over and over would make billions of empty nodes (#221)
                if self.nodes.len() as u64 >= self.h.nodes {
                    return Err(TOO_MANY.into());
                }
                self.nodes.push(nd);
                if let Some(p) = parent {
                    self.nodes[p].kids.push(i);
                }
                out.push(i);
            }
            now = next;
        }
        if out.len() != count {
            return Err("index page does not match its parent".into());
        }
        // inside a page every run and every region follows the Hilbert order of its nodes
        let mut sorted = out.clone();
        sorted.sort_by_cached_key(|&q| { let nd = &self.nodes[q]; crate::layout::curve(nd.x as u64, nd.y as u64, nd.d) });
        for q in sorted {
            let nd = &mut self.nodes[q];
            for (k, len) in nd.step.iter().zip(&nd.seg_len) {
                let a = run.get_mut(&(*k as u32)).ok_or_else(damaged)?;
                nd.seg.push(*a);
                *a += (*len as usize + if self.h.checked { tail(*len as usize) } else { 0 }) as u64;
            }
            for (r, place) in [&mut nd.fine, &mut nd.class, &mut nd.style, &mut nd.cold].into_iter().enumerate() {
                place.0 = at[r];
                at[r] += (place.1 + if self.h.checked && r > 0 { tail(place.1) } else { 0 }) as u64;
            }
        }
        let each = if self.h.checked { 20 } else { 16 };
        need(o + each * last.len())?;
        for q in last {
            self.nodes[q].page = Some((u64at(o), u32_at(b, o + 8) as usize, u32_at(b, o + 12) as usize, if each > 16 { u32_at(b, o + 16) } else { 0 }));
            o += each;
        }
        Ok(out)
    }

    /// The records of a node in stored order, on the grid of the first source, and the number of its source file in this part
    fn records(&self, f: &File, nd: &Nd) -> Res<(Vec<u8>, Option<Vec<u8>>)> {
        let (h, n, lb) = (&self.h, nd.n, nd.lb);
        let rl = self.info["recordLength"].num() as usize;
        if n == 0 {
            // only on the way to dense places below (#234). It has no bytes either: none would be checked
            let none = nd.seg.is_empty() && [nd.class.1, nd.style.1, nd.cold.1] == [0; 3];
            return if none { Ok((vec![], None)) } else { Err(damaged()) };
        }
        let segs: Vec<Vec<u8>> = nd.seg.iter().zip(&nd.seg_len).map(|(&a, &l)| self.unit(f, a, l as usize)).collect::<Res<_>>()?;
        let (pos, rgba) = codec::display_points(nd.cubic, nd.axis, &segs, &nd.count, &self.model).ok_or_else(damaged)?;
        let mut low = vec![0u32; 3 * n];
        // one run of bits for the node, or from version 0.11 on one for each step
        let whole = [n as u32];
        let (mut at, mut j) = (nd.fine.0, 0);
        for &c in if h.checked { &nd.count[..] } else { &whole } {
            let len = (nd.bits * c as usize).div_ceil(8);
            let fine = self.unit(f, at, len)?;
            at += (len + self.tail(len)) as u64;
            let (mut acc, mut have, mut p) = (0u64, 0, 0);
            let from = j;
            j += 3 * c as usize;
            for (i, v) in low.iter_mut().enumerate().take(j).skip(from) {
                let g = nd.grid[i % 3].as_ref();
                let w = g.map_or(lb, |g| g.bits);
                while have < w {
                    acc |= (get(&fine, p) as u64) << have;
                    p += 1;
                    have += 8;
                }
                let stored = (acc & ((1u64 << w) - 1)) as u32;
                *v = g.map_or(stored, |g| g.unfold(stored, pos[i / 3] >> (10 * (i % 3)) & 1023) as u32);
                acc >>= w;
                have -= w;
            }
        }
        let xyz = [nd.x, nd.y, nd.z];
        let side = 1i64 << h.root_log2.checked_sub(nd.d).ok_or_else(damaged)?;
        let origin = [0, 1, 2].map(|a| h.root[a] + xyz[a] * side);
        let color = &self.info["color"];
        let rgb = color["from"].text() == "rgb";
        let bytes: Vec<usize> = color["bytes"].list().iter().map(|b| b.num() as usize).collect();
        let (exact, shift) = (color["exact"].yes(), color["shift"].num() as u32);
        // LAS records have 20 to 65535 bytes; the converter names 3 colour bytes
        if !(20..=65535).contains(&rl) || bytes.len() > 3 || rgb && bytes.iter().any(|&b| b >= rl) {
            return Err(damaged());
        }
        let mut out = vec![0u8; n * rl];
        for j in 0..n {
            let p = j * rl;
            for a in 0..3 {
                let v = origin[a] + (((pos[j] >> (10 * a)) & 1023) as i64) * (1i64 << lb) + low[3 * j + a] as i64;
                out[p + 4 * a..p + 4 * a + 4].copy_from_slice(&(v as i32).to_le_bytes());
            }
            let c = rgba[j].to_le_bytes();
            if exact && !rgb {
                out[p + 12..p + 14].copy_from_slice(&((c[1] as u32).checked_shl(shift).unwrap_or(0) as u16).to_le_bytes());
            }
        }
        let mut a = self.attributes(f, nd, &pos, &rgba)?;
        if rgb {
            // version 0.10: the lower bits of the three colours are a column of their own
            let low = color["low"].num() as usize;
            let rest = a.iter().find(|c| c.0 == "color_low").map(|c| &c.1[..]);
            if low > 2 || low > 0 && rest.map_or(true, |v| v.len() < n) {
                return Err(damaged());
            }
            for j in 0..n {
                let c = rgba[j].to_le_bytes();
                for (k, &b) in bytes.iter().enumerate() {
                    let less = if low > 0 { rest.unwrap()[j] >> (low * k) & ((1 << low) - 1) } else { 0 };
                    out[j * rl + b] = c[k] << low | less;
                }
            }
        }
        for q in self.info["fields"].list() {
            let (o, w) = (q["offset"].num(), q["width"].num() as usize);
            if let Some(v) = a.iter().find(|c| c.0 == q["name"].text()).map(|c| &c.1) {
                if o >= 0.0 {
                    let o = o as usize;
                    if o + w > rl || v.len() < n * w {
                        return Err(damaged());
                    }
                    for i in 0..n {
                        out[i * rl + o..i * rl + o + w].copy_from_slice(&v[i * w..i * w + w]);
                    }
                }
            }
        }
        let file = a.iter().position(|c| c.0 == "file").map(|i| a.swap_remove(i).1);
        Ok((out, file))
    }

    /// The other attributes of a node: columns of w bytes per point, stored order. See decodeAttributes in format.mjs
    fn attributes(&self, f: &File, nd: &Nd, pos: &[u32], rgba: &[u32]) -> Res<Vec<(String, Vec<u8>)>> {
        let n = nd.n;
        let (mut out, mut scanner) = (vec![], None);
        for (at, len) in [nd.class, nd.style] {
            let style = self.unit(f, at, len)?;
            if style.len() >= 4 && style[0] > 0 {
                let has = style[0];
                if has & 4 > 0 {
                    let (mut i, g) = codec::scan_values(nd.cubic, nd.axis, &style[4..], has & 1 > 0, self.values.len().max(1), &nd.count, pos, &self.attrs).ok_or_else(damaged)?;
                    if has & 1 > 0 {
                        for (v, &g) in i.iter_mut().zip(&g) {
                            *v = *self.values.get(g as usize).and_then(|l| l.get(*v as usize)).ok_or_else(damaged)?;
                        }
                        out.push(("intensity".to_string(), i.iter().flat_map(|v| v.to_le_bytes()).collect()));
                    }
                    scanner = Some(g);
                    continue;
                }
                let (mut i, c) = codec::style_values(nd.cubic, nd.axis, &style[4..], has, &nd.count, pos, &self.attrs).ok_or_else(damaged)?;
                let mul = u16_at(&style, 2);
                if has & 1 > 0 {
                    if mul > 1 {
                        i.iter_mut().for_each(|v| *v = v.wrapping_mul(mul));
                    }
                    out.push(("intensity".to_string(), i.iter().flat_map(|v| v.to_le_bytes()).collect()));
                }
                if has & 2 > 0 {
                    out.push(("class".to_string(), c));
                }
            }
        }
        let cold = self.unit(f, nd.cold.0, nd.cold.1)?;
        if cold.is_empty() {
            return Ok(out);
        }
        // see readCold in format.mjs: pulse period, scan period and length of every time block, and where the first one starts
        let timed = get(&cold, 0) & 1 > 0;
        let long = |o: usize| cold.get(o..o + 4).map(|b| u32_at(b, 0) as usize).ok_or_else(damaged);
        let real = |o: usize| cold.get(o..o + 8).map(|b| f64_at(b, 0)).ok_or_else(damaged);
        let (mut at, blocks) = if get(&cold, 0) & 4 > 0 {
            let m = get(&cold, 1) as usize;
            (4 + 16 * m, (0..m).map(|k| 4 + 16 * k).map(|o| Ok((get(&cold, o), real(o + 8)?, long(o + 4)?))).collect::<Res<Vec<_>>>()?)
        } else if get(&cold, 0) & 2 > 0 {
            (16, vec![(get(&cold, 1), real(8)?, long(4)?)])
        } else {
            (8, vec![(get(&cold, 1), 0.0, long(4)?)])
        };
        let tm = &self.info["time"];
        let paths: Vec<(f64, f64, &[u8])> = blocks.into_iter().map(|(period, line, len)| {
            let period = match period { 0 => 0.0, k => tm["periods"].list().get(k as usize - 1).map_or(f64::NAN, J::num) };
            at += len;
            (period, line, sub(&cold, at - len, at))
        }).collect();
        let b = sub(&cold, at, cold.len());
        let list: Vec<&J> = self.info["fields"].list().iter().filter(|q| q["region"].text() == "cold" && !(timed && q["name"].text() == "gps")).collect();
        let order = if timed {
            // the points of every scanner
            let mut own: Vec<Vec<u32>> = vec![];
            if paths.len() < 2 {
                own.push((0..n as u32).collect());
            } else {
                let g = scanner.as_ref().ok_or_else(damaged)?;
                own.extend((0..codec::GROUPS as u8).map(|k| (0..n as u32).filter(|&i| g[i as usize] == k).collect::<Vec<u32>>()).filter(|l| !l.is_empty()));
            }
            if own.len() != paths.len() {
                return Err(damaged());
            }
            let (mut t, mut all) = (vec![0f64; n], Vec::with_capacity(n));
            for (l, &(period, line, path)) in own.iter().zip(&paths) {
                let p: Vec<u32> = l.iter().map(|&i| pos[i as usize]).collect();
                let (order, time) = codec::time_order(nd.axis, path, &p, &self.attrs, tm["unit"].num(), period, line).ok_or_else(damaged)?;
                for (&i, v) in order.iter().zip(time) {
                    t[l[i as usize] as usize] = v;
                    all.push(l[i as usize]);
                }
            }
            out.push(("gps".to_string(), t.iter().flat_map(|v| v.to_le_bytes()).collect()));
            Some(all)
        } else {
            None
        };
        let (mut o, mut group): (usize, Option<Vec<u32>>) = (4 * list.len(), None);
        for (q, field) in list.iter().enumerate() {
            let (name, w) = (field["name"].text(), field["width"].num() as usize);
            let (kind, method) = (get(b, 4 * q) & 15, get(b, 4 * q) >> 4);
            let l = get(b, 4 * q + 1) as usize | (get(b, 4 * q + 2) as usize) << 8 | (get(b, 4 * q + 3) as usize) << 16;
            let part = sub(b, o, o + l);
            o += l;
            if w == 0 || w > 8 {
                return Err(damaged());
            }
            let mut v = match kind {
                0 => { let one: Vec<u8> = (0..w).map(|k| get(part, k)).collect(); one.repeat(n) }
                3 => decode_ctx(part, n, w).ok_or_else(damaged)?,
                4 if w == 1 => codec::low_bits(nd.cubic, nd.axis, part, &nd.count, pos, rgba, &self.attrs).ok_or_else(damaged)?,
                _ => {
                    let raw;
                    let planes = if kind == 1 { raw = inflate(part, n * w, n * w)?; &raw[..] } else { part };
                    decode_column(planes, n, w, method, group.as_deref()).ok_or_else(damaged)?
                }
            };
            if name == "source" {
                group = Some(grouping(&(0..n).map(|i| value(&v, i, w)).collect::<Vec<_>>()));
            }
            if let (Some(order), true) = (&order, kind > 0 && kind != 4) {
                let mut u = vec![0u8; n * w];
                for (j, &i) in order.iter().enumerate() {
                    u[i as usize * w..i as usize * w + w].copy_from_slice(&v[j * w..j * w + w]);
                }
                v = u;
            }
            out.push((name.to_string(), v));
        }
        Ok(out)
    }
}

fn value(col: &[u8], i: usize, w: usize) -> u64 {
    col[i * w..(i + 1) * w].iter().rev().fold(0, |v, &b| v << 8 | b as u64)
}
/// stored index of every point, by source id first (stable)
fn grouping(src: &[u64]) -> Vec<u32> {
    let mut o: Vec<u32> = (0..src.len() as u32).collect();
    o.sort_by_key(|&i| src[i as usize]);
    o
}
/// byte planes; method bit 0: difference to the value before (zigzag), at the width of the value; bit 1: points regrouped by source id
fn decode_column(b: &[u8], n: usize, w: usize, method: u8, group: Option<&[u32]>) -> Option<Vec<u8>> {
    let group = if method & 2 > 0 { Some(group?) } else { None };
    let mut col = vec![0u8; n * w];
    let mut p = 0u64;
    for i in 0..n {
        let mut z = (0..w).fold(0u64, |v, k| v | (get(b, k * n + i) as u64) << (8 * k));
        if method & 1 > 0 {
            p = p.wrapping_add(((z >> 1) as i64 ^ -((z & 1) as i64)) as u64);
            z = p;
        }
        let o = group.map_or(i, |g| g[i] as usize) * w;
        col[o..o + w].copy_from_slice(&z.to_le_bytes()[..w]);
    }
    Some(col)
}
/// kind 3: the distinct values, then the number of every point's value, range coded with the number before as context. See decodeCtx
fn decode_ctx(b: &[u8], n: usize, w: usize) -> Option<Vec<u8>> {
    const TOP: u64 = 1 << 24;
    const BOT: u64 = 1 << 16;
    let k = get(b, 0) as usize + 1;
    if w > 4 || b.len() < 1 + k * w {
        return None;
    }
    let list: Vec<u64> = (0..k).map(|q| value(&b[1..], q, w)).collect();
    let (mut f, mut total) = (vec![1u32; k * k], vec![k as u32; k]);
    let mut p = 1 + k * w;
    let mut next = || { let v = get(b, p) as u64; p += 1; v };
    let (mut l, mut r, mut c, mut code) = (0u64, u32::MAX as u64, 0usize, 0u64);
    for _ in 0..4 {
        code = code << 8 | next();
    }
    let mut col = vec![0u8; n * w];
    for i in 0..n {
        let row = &mut f[c * k..(c + 1) * k];
        let q = r / total[c] as u64;
        let v = (code.checked_sub(l)? / q).min(total[c] as u64 - 1);
        let (mut s, mut lo) = (0, 0u64);
        while lo + row[s] as u64 <= v {
            lo += row[s] as u64;
            s += 1;
            if s == k {
                return None;
            }
        }
        l += q * lo;
        r = q * row[s] as u64;
        loop {
            if l / TOP != (l + r) / TOP {
                if r >= BOT {
                    break;
                }
                r = BOT - l % BOT;
            }
            code = code % TOP << 8 | next();
            l = l % TOP << 8;
            r <<= 8;
        }
        col[i * w..i * w + w].copy_from_slice(&list[s].to_le_bytes()[..w]);
        row[s] += 32;
        total[c] += 32;
        if total[c] > 1 << 15 {
            row.iter_mut().for_each(|v| *v = (*v + 1) >> 1);
            total[c] = row.iter().sum();
        }
        c = s;
    }
    Some(col)
}

// ---------- the two tools
async fn verify(path: &str, threads: usize) -> Res<bool> {
    let f = File::open(path).map_err(|e| format!("{path}: {e}"))?;
    let parts = open(&f)?;
    let pages: usize = parts.iter().map(|s| s.pages).sum();
    let list: Vec<(&Part, usize, &Nd)> = parts.iter().flat_map(|s| s.order.iter().enumerate().map(move |(i, &q)| (s, i, &s.nodes[q]))).collect();
    let good = each(&mut vec![(); threads], &list, |_, &(s, i, nd)| {
        Ok(std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| s.records(&f, nd))).is_ok_and(|r| r.is_ok_and(|(rec, _)| Some(&crc32fast::hash(&rec)) == s.crcs.get(i))))
    }).await?;
    let (n, nodes, bad) = (list.iter().map(|q| q.2.n).sum::<usize>(), list.len(), good.iter().filter(|&&ok| !ok).count());
    for (_, _, nd) in list.iter().zip(&good).filter(|q| !q.1).map(|q| q.0).take(10) {
        println!("damaged: level {} node {},{},{}", nd.d, nd.x, nd.y, nd.z);
    }
    if bad > 10 {
        println!("...");
    }
    let state = if bad > 0 { format!("{bad} damaged nodes") } else { "all records identical to the source".into() };
    println!("{n} points in {nodes} nodes, {} part{}, {pages} index pages: {state}", parts.len(), if parts.len() > 1 { "s" } else { "" });
    Ok(bad == 0)
}

/// SRP -> LAS with the original header, VLRs, coordinates and attributes; the points come node by node
async fn restore(inp: &str, outp: &str, which: &str, threads: usize) -> Res<()> {
    if crate::convert::same_file(inp, std::path::Path::new(outp)) {
        return Err(format!("{outp} is the file to read").into());
    }
    let f = File::open(inp).map_err(|e| format!("{inp}: {e}"))?;
    let parts = open(&f)?;
    let missing = || format!("no source {which} in this file");
    let mut w: usize = which.parse().map_err(|_| missing())?;
    let mut found = None;
    for p in &parts {
        let k = p.meta["sources"].list().len();
        if w < k {
            found = Some(p);
            break;
        }
        w -= k;
    }
    let s = found.ok_or_else(missing)?;
    let src = &s.meta["sources"].list()[w];
    let (k, d) = ([0, 1, 2].map(|a| src["k"].list().get(a).map_or(1.0, J::num)), [0, 1, 2].map(|a| src["d"].list().get(a).map_or(0.0, J::num)));
    let rl = s.info["recordLength"].num() as usize;
    let head = inflate(&s.block(&f, &format!("header {w}"))?.ok_or("the file has no LAS header of this source")?, 4096, u32::MAX as usize)?;
    let short = || -> Box<dyn std::error::Error + Send + Sync> { "the file is damaged: the stored LAS header is too short".into() };
    if head.len() < 227 {
        return Err(short());
    }
    let hs = u16_at(&head, 94) as usize;
    // only the LAZ / COPC bookkeeping goes
    let (mut vlrs, mut count, mut o) = (vec![], 0u32, hs);
    let user = |b: &[u8]| { let u = b.get(2..18).unwrap_or(&[]); String::from_utf8_lossy(&u[..u.iter().position(|&c| c == 0).unwrap_or(u.len())]).into_owned() };
    let all = u32_at(&head, 100);
    for i in 0..all {
        // a VLR may run past the stored header (its length or the count disagrees with where the points start): copy what is there, as restore.mjs does
        if o + 22 > head.len() {
            let rest = &head[o.min(head.len())..];
            if !rest.is_empty() {
                vlrs.push(rest);
            }
            count += all - i; // the count of the source stays
            break;
        }
        let len = 54 + u16_at(&head[o..o + 22], 20) as usize;
        let v = &head[o..(o + len).min(head.len())];
        if !matches!(user(v).as_str(), "laszip encoded" | "copc") {
            vlrs.push(v);
            count += 1;
        }
        o += len;
    }
    let mut hd = head.get(..hs).ok_or_else(short)?.to_vec();
    if hs < 227 {
        return Err(short());
    }
    let vl: usize = vlrs.iter().map(|v| v.len()).sum();
    hd[104] &= 63;
    hd[96..100].copy_from_slice(&((hs + vl) as u32).to_le_bytes());
    hd[100..104].copy_from_slice(&count.to_le_bytes());
    let place = Place::new(std::path::Path::new(outp), b"SRP\x1a", "there is an SRP file of this name. The output is a LAS file: give it another name")?;
    let temp = if place.aside { Some(std::sync::Arc::new(Temp::new(&place.path)?)) } else { None };
    #[cfg(not(target_family = "wasm"))]
    if let Some(t) = &temp {
        on_stop(t)?;
    }
    let file = File::create(temp.as_ref().map_or(place.path.clone(), |t| place.draft(t))).map_err(|e| format!("{outp}: {e}"))?;
    let mut out = BufWriter::with_capacity(4 << 20, &file);
    out.write_all(&hd)?;
    for v in &vlrs {
        out.write_all(v)?;
    }
    // what the header says about the points
    let (mut rets, mut lo, mut hi, mut n) = ([0u64; 16], [i64::MAX; 3], [i64::MIN; 3], 0u64);
    let few = if head[104] & 63 < 6 { 7 } else { 15 };
    let decode = |&(at, nd): &(usize, &Nd)| -> Res<(Vec<u8>, [u64; 16], [[i64; 3]; 2])> {
        // damaged data can decode to wrong points without an error, so every node is compared before it is written
        let (mut rec, which) = match s.records(&f, nd) {
            Ok(r) if Some(&crc32fast::hash(&r.0)) == s.crcs.get(at) => r,
            Err(e) if e.is::<std::io::Error>() => return Err(e), // the disk or the network, not the file
            _ => return Err(format!("the file is damaged: level {} node {},{},{} does not match its checksum, nothing was restored", nd.d, nd.x, nd.y, nd.z).into()),
        };
        let (mut rets, mut lo, mut hi, mut m) = ([0u64; 16], [i64::MAX; 3], [i64::MIN; 3], 0);
        for i in 0..nd.n {
            if which.as_ref().is_some_and(|c| c.get(i) != Some(&(w as u8))) {
                continue;
            }
            rec.copy_within(i * rl..(i + 1) * rl, m * rl);
            let r = &mut rec[m * rl..(m + 1) * rl];
            m += 1;
            for a in 0..3 {
                let mut v = i32_at(r, 4 * a) as i64;
                if k[a] != 1.0 || d[a] != 0.0 {
                    v = ((v as f64 - d[a]) / k[a]) as i64;
                    r[4 * a..4 * a + 4].copy_from_slice(&(v as i32).to_le_bytes());
                }
                lo[a] = lo[a].min(v);
                hi[a] = hi[a].max(v);
            }
            rets[(r[14] & few) as usize] += 1;
        }
        rec.truncate(m * rl);
        Ok((rec, rets, [lo, hi]))
    };
    let piece = |q: &(usize, &Nd)| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| decode(q))).unwrap_or_else(|_| Err(damaged()));
    // a few nodes at a time, at most 32 MB unless one alone has more: decoded on all cores, then written in their order
    let list: Vec<(usize, &Nd)> = s.order.iter().enumerate().map(|(at, &q)| (at, &s.nodes[q])).collect();
    let mut left = &list[..];
    while !left.is_empty() {
        let (mut few, mut bytes) = (0, 0usize);
        while few < left.len() && (few == 0 || threads > 1 && few / 8 < threads && bytes < 32 << 20) {
            bytes = bytes.saturating_add(left[few].1.n.saturating_mul(rl));
            few += 1;
        }
        let some;
        (some, left) = left.split_at(few);
        let done = match each(&mut vec![(); threads], some, |_, q| piece(q)).await {
            Ok(done) => done,
            Err(e) => {
                // the cores may have met several damaged nodes: name the first one of the file
                for q in some {
                    piece(q)?;
                }
                return Err(e);
            }
        };
        for (rec, r, [l, h]) in done {
            out.write_all(&rec)?;
            n += (rec.len() / rl) as u64;
            rets.iter_mut().zip(r).for_each(|(a, b)| *a += b);
            for a in 0..3 {
                (lo[a], hi[a]) = (lo[a].min(l[a]), hi[a].max(h[a]));
            }
        }
    }
    // extended records go behind the points again; the header gets their new place, also that of the waveform packets
    let minor = head[25];
    let end0 = (hs + vl) as u64 + n * rl as u64;
    let put = |hd: &mut Vec<u8>, o: usize, b: &[u8]| -> Res<()> { hd.get_mut(o..o + b.len()).ok_or_else(short)?.copy_from_slice(b); Ok(()) };
    if minor >= 3 {
        let wave = u64_at(head.get(..235).ok_or_else(short)?, 227);
        let (mut end, mut count, mut moved) = (end0, 0u32, wave);
        if let Some(e) = s.block(&f, &format!("evlr {w}"))? {
            let b = inflate(&e, 1 << 16, usize::MAX)?;
            if minor == 3 {
                moved = end;
                out.write_all(&b)?;
            } else {
                let from = u64_at(head.get(..243).ok_or_else(short)?, 235);
                let mut q = 0usize;
                for _ in 0..u32_at(head.get(..247).ok_or_else(short)?, 243) {
                    if q + 60 > b.len() {
                        break;
                    }
                    let len = (u64_at(&b, q + 20) as usize).checked_add(60).ok_or_else(damaged)?;
                    let v = b.get(q..q.saturating_add(len)).ok_or_else(damaged)?;
                    if user(v) != "copc" {
                        if from + q as u64 == wave {
                            moved = end;
                        }
                        out.write_all(v)?;
                        end += len as u64;
                        count += 1;
                    }
                    q += len;
                }
            }
        }
        if moved != wave {
            put(&mut hd, 227, &moved.to_le_bytes())?;
        }
        if minor >= 4 {
            put(&mut hd, 235, &(if count > 0 { end0 } else { 0 }).to_le_bytes())?;
            put(&mut hd, 243, &count.to_le_bytes())?;
        }
    }
    // a file cut out with --box has fewer points than its original header says: correct counts and bounds. Otherwise the header stays as it was
    let v14 = minor >= 4;
    let old = u32_at(&head, 107) as u64;
    let total = if v14 { u64_at(head.get(..255).ok_or_else(short)?, 247) } else { old };
    if n != total {
        if old > 0 || !v14 {
            put(&mut hd, 107, &(n as u32).to_le_bytes())?;
            for i in 0..5 {
                put(&mut hd, 111 + 4 * i, &(rets[i + 1] as u32).to_le_bytes())?;
            }
        }
        if v14 {
            put(&mut hd, 247, &n.to_le_bytes())?;
            for i in 0..15 {
                put(&mut hd, 255 + 8 * i, &rets[i + 1].to_le_bytes())?;
            }
        }
        for a in 0..3 {
            for (j, v) in [hi[a], lo[a]].into_iter().enumerate() {
                let x = if n > 0 { v as f64 * f64_at(&head, 131 + 8 * a) + f64_at(&head, 155 + 8 * a) } else { 0.0 };
                put(&mut hd, 179 + 16 * a + 8 * j, &x.to_le_bytes())?;
            }
        }
    }
    out.flush()?;
    drop(out);
    write_at(&file, &hd, 0)?;
    drop(file);
    if let Some(t) = &temp {
        place.finish(t)?;
    }
    println!("{n} points of {} -> {outp}", src["name"].text());
    Ok(())
}
