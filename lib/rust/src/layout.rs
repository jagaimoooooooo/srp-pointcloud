//! Step 7: header | directory | core | fine | attribute model + class | style | cold | index pages | metadata. See format/SPEC.md
use crate::clock::Clock;
use crate::codec::Model;
use crate::input::{Input, RECORD};
use crate::node::{compressor, squeeze, Coded, Color, Field, Region, LEVEL, LOW};
use crate::tree::{Leaf, Tree, GRID, PER};
use crate::util::*;
use libdeflater::Compressor;
use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};

const HEADER: u64 = 256;
const HI: u8 = 10;

/// The data of the Extra Bytes record (LASF_Spec 4): a VLR, or in LAS 1.4 an EVLR
fn extra_record(q: &Input) -> Option<&[u8]> {
    let is = |b: &[u8]| b[2..18].starts_with(b"LASF_Spec\0") && u16_at(b, 18) == 4;
    let h = &q.head;
    let mut o = u16_at(h, 94) as usize;
    for _ in 0..u32_at(h, 100) {
        if o + 54 > h.len() {
            break;
        }
        let len = u16_at(h, o + 20) as usize;
        if is(&h[o..]) {
            return Some(&h[o + 54..(o + 54 + len).min(h.len())]);
        }
        o += 54 + len;
    }
    let mut t = &q.tail[..];
    while t.len() >= 60 {
        let end = 60usize.saturating_add(u64_at(t, 20) as usize).min(t.len());
        if is(t) {
            return Some(&t[60..end]);
        }
        t = &t[end..];
    }
    None
}

/// The names and types of the extra bytes for the directory: a JSON list, or None without any.
/// An entry of an unknown type, or one that does not fit into the record, ends the list, because the places of the later ones are unknown
fn extra_bytes(q: &Input) -> Option<String> {
    const TYPES: [(&str, usize); 10] = [("u8", 1), ("i8", 1), ("u16", 2), ("i16", 2), ("u32", 4), ("i32", 4), ("u64", 8), ("i64", 8), ("f32", 4), ("f64", 8)];
    let mut at = RECORD[q.pf as usize];
    let mut list = vec![];
    for d in extra_record(q)?.chunks_exact(192) {
        // type 0: bytes without a type, their number is in the options. 11 to 30: the arrays of 2 or 3 that later revisions dropped, passed over
        let (kind, size) = match d[2] as usize {
            0 => (None, d[3] as usize),
            t @ 1..=10 => (Some(TYPES[t - 1].0), TYPES[t - 1].1),
            t @ 11..=30 => (None, TYPES[(t - 11) % 10].1 * (2 + (t - 11) / 10)),
            _ => break,
        };
        if size == 0 || at + size > q.rl {
            break;
        }
        // a name that is not UTF-8 is left out rather than changed
        if let (Some(kind), Ok(name)) = (kind, std::str::from_utf8(d[4..36].split(|&c| c == 0).next().unwrap())) {
            let mut e = format!(r#"{{"name":{},"type":"{kind}","offset":{at}"#, quote(name));
            for (bit, key, from) in [(8, "scale", 112), (16, "add", 136)] {
                let v = f64_at(d, from);
                if d[3] & bit != 0 && v.is_finite() {
                    e += &format!(r#","{key}":{}"#, js(v));
                }
            }
            list.push(e + "}");
        }
        at += size;
    }
    (!list.is_empty()).then(|| format!("[{}]", list.join(",")))
}

pub struct Survey<'a> {
    pub inputs: &'a [Input],
    pub names: &'a [String],
    pub trees: &'a [Tree],
    pub nodes: &'a [Leaf],
    pub coded: &'a [Coded],
    pub color: &'a Color,
    pub fields: &'a [Field],
    pub clock: &'a Clock,
    pub steps: &'a [(i64, i64)],
    pub model: &'a Model,
    pub attrs: &'a Model,
    pub points: usize,
    pub min: [i64; 3],
    pub max: [i64; 3],
    pub root: u32,
    pub step0: f64,
    /// nodes per index page. None: a small file keeps each tree in one page, a large one is split so that opening it reads little
    pub page: Option<usize>,
    /// the member of the index that --stats adds, or nothing
    pub stats: &'a str,
}

/// The second number of the version that is written, and of the oldest one that can still be read
pub const VERSION: u8 = 10;
pub const OLDEST: u8 = 8;
/// Trial for #165, not decided: the version whose units carry a CRC32
pub const CHECKED: u8 = 11;
#[derive(Clone, Copy, PartialEq)]
enum Check {
    /// version 0.10, as before
    Off,
    /// 4 bytes behind every unit that is read on its own
    Unit,
    /// the same numbers in the index pages. Only to measure the size: no reader
    Page,
}
fn check() -> Check {
    match std::env::var("SRP_CHECK").as_deref() {
        Ok("unit") => Check::Unit,
        Ok("page") => Check::Page,
        _ => Check::Off,
    }
}

/// Consecutive levels of one subtree. Inside a page, every run and region follows the Hilbert order of the nodes
struct Page {
    levels: Vec<Vec<usize>>,
    /// nodes of the last level that have children, and the pages with these
    cut: Vec<usize>,
    below: Vec<usize>,
    /// step -> where its run starts in core; where the other regions start
    runs: Vec<(usize, u64)>,
    at: [u64; 4],
}

/// CRC32 of a header without the pointer to the next part (216), which appending changes, and without the sum itself (248)
pub(crate) fn head_sum(h: &[u8]) -> u32 {
    let mut c = crc32fast::Hasher::new();
    [&h[..216], &h[224..248], &h[252..256]].iter().for_each(|b| c.update(b));
    c.finalize()
}

/// Place of a node on a Hilbert curve over the whole root square. Nodes that are close on the ground end up close in the file
fn hilbert(nd: &Leaf) -> u64 {
    curve(nd.x as u64, nd.y as u64, nd.d)
}
/// The same for the node x, y on level d, as hilbert() in format.mjs. Below level 24 its centre is cut to whole steps of 2^-25, as JavaScript does
pub(crate) fn curve(x: u64, y: u64, d: u32) -> u64 {
    let at = |v: u64| if d <= 24 { (2 * v + 1) << (24 - d) } else { (2 * v + 1) >> (d - 24).min(63) };
    let (mut x, mut y, mut v) = (at(x), at(y), 0);
    let mut s = 1u64 << 24;
    while s > 0 {
        let (rx, ry) = ((x & s > 0) as u64, (y & s > 0) as u64);
        v += s * s * (3 * rx ^ ry);
        if ry == 0 {
            if rx == 1 {
                x = 2 * s - 1 - (x & (2 * s - 1));
                y = 2 * s - 1 - (y & (2 * s - 1));
            }
            std::mem::swap(&mut x, &mut y);
        }
        x &= s - 1;
        y &= s - 1;
        s >>= 1;
    }
    v
}

impl Survey<'_> {
    fn plan(&self, size: usize, first: Vec<usize>, pages: &mut Vec<Page>) -> usize {
        let (mut n, mut levels) = (first.len(), vec![first]);
        loop {
            let next: Vec<usize> = levels.last().unwrap().iter().flat_map(|&q| self.nodes[q].kids.iter().copied()).collect();
            if next.is_empty() || n + next.len() > size {
                break;
            }
            n += next.len();
            levels.push(next);
        }
        let cut = levels.last().unwrap().iter().copied().filter(|&q| self.nodes[q].mask > 0).collect();
        pages.push(Page { levels, cut, below: vec![], runs: vec![], at: [0; 4] });
        pages.len() - 1
    }

    /// The raw page; the pages below it are written first
    fn write_page(&self, pages: &[Page], p: usize, start: &[u64; 6], out: &mut (Vec<Vec<u8>>, u64), z: &mut Compressor, sums: &[Vec<u32>]) -> Vec<u8> {
        let p = &pages[p];
        let mut b = vec![];
        let count: usize = p.levels.iter().map(Vec::len).sum();
        b.extend_from_slice(&(p.levels.len() as u32).to_le_bytes());
        for v in [count, p.cut.len(), p.runs.len()] {
            b.extend_from_slice(&(v as u32).to_le_bytes());
        }
        for r in 0..4 {
            b.extend_from_slice(&(start[r + 1] + p.at[r]).to_le_bytes());
        }
        for &(k, at) in &p.runs {
            b.extend_from_slice(&(k as u32).to_le_bytes());
            b.extend_from_slice(&(start[0] + at).to_le_bytes());
        }
        for &q in p.levels.iter().flatten() {
            let c = &self.coded[q];
            b.extend_from_slice(&[self.nodes[q].mask, c.segs.len() as u8, c.zlo, c.zhi, c.spacing, c.cubic as u8 | c.axis << 1, c.grid as u8, (c.grid >> 8) as u8]);
            for part in [c.class, c.style, c.cold] {
                b.extend_from_slice(&(part.1 as u32).to_le_bytes());
            }
            for g in &c.segs {
                b.extend_from_slice(&(g.step as u32 | g.points << 8).to_le_bytes());
                b.extend_from_slice(&(g.len as u32).to_le_bytes());
            }
            sums.get(q).into_iter().flatten().for_each(|v| b.extend_from_slice(&v.to_le_bytes()));
        }
        for &q in &p.below {
            let raw = self.write_page(pages, q, start, out, z, sums);
            let packed = squeeze(z, &raw);
            b.extend_from_slice(&(start[5] + out.1).to_le_bytes());
            b.extend_from_slice(&(packed.len() as u32).to_le_bytes());
            b.extend_from_slice(&(raw.len() as u32).to_le_bytes());
            if check() != Check::Off {
                b.extend_from_slice(&crc32fast::hash(&packed).to_le_bytes());
            }
            out.1 += packed.len() as u64;
            out.0.push(packed);
        }
        b
    }

    /// Does any node have a coarse axis?
    fn coarse(&self) -> bool {
        self.coded.iter().any(|c| c.grid > 0)
    }

    fn info(&self, version: u8) -> String {
        let q = &self.inputs[0];
        let color = match self.color {
            Color::Rgb(b) => format!(r#"{{"from":"rgb","bytes":[{},{},{}],"low":{LOW}}}"#, b[0], b[1], b[2]),
            Color::Intensity { shift, exact } => format!(r#"{{"from":"intensity","shift":{shift},"exact":{exact}}}"#),
        };
        let join = |v: Vec<String>| v.join(",");
        let fields = join(self.fields.iter().map(|f| {
            let region = match f.region {
                Region::Class => "class",
                Region::Style => "style",
                Region::Cold => "cold",
            };
            format!(r#"{{"name":{},"offset":{},"width":{},"region":"{region}"}}"#, quote(&f.name), f.offset.map_or(-1, |o| o as i64), f.width)
        }).collect());
        let periods = join(self.clock.periods.iter().map(|&p| js(p)).collect());
        let layers = join(self.names.iter().map(|n| format!(r#"{{"name":{}}}"#, quote(n))).collect());
        let trees = join(self.trees.iter().map(|t| {
            format!(r#"{{"layer":{},"kind":"{}","points":{},"nodes":{}}}"#, t.survey, if t.overlap { "overlap" } else { "primary" }, t.points, t.count)
        }).collect());
        let wkt = self.inputs.iter().find_map(|q| q.wkt.as_ref().filter(|w| !w.is_empty())).map_or("null".into(), |w| quote(w));
        // only without a WKT: two descriptions of the system could disagree
        let epsg = self.inputs.iter().find_map(|q| q.epsg).filter(|_| wkt == "null").map_or(String::new(), |c| format!(r#","epsg":{c}"#));
        let steps = if self.coarse() { format!(r#","steps":[{}]"#, join(self.steps.iter().map(|(k, r)| format!("[{k},{r}]")).collect())) } else { String::new() };
        // only when all inputs describe their extra bytes alike
        let extra = extra_bytes(q).filter(|e| self.inputs.iter().all(|i| extra_bytes(i).as_ref() == Some(e))).map_or(String::new(), |e| format!(r#","extra":{e}"#));
        format!(
            r#"{{"format":"SRP","version":"0.{}","pointFormat":{},"recordLength":{},"color":{color},"fields":[{fields}],"time":{{"unit":{},"periods":[{periods}]}},"layers":[{layers}],"trees":[{trees}]{steps},"wkt":{wkt}{epsg}{extra}{}}}"#,
            version, q.pf, q.rl, js(self.clock.unit), self.stats
        )
    }

    /// Writes the file and returns a line about its parts
    /// append: as one more part behind the ones that are in the file
    pub fn write(&self, path: &std::path::Path, append: bool, codes: &Store) -> Res<String> {
        let mut z = compressor(LEVEL);
        let le = |v: &[u16]| v.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>();
        let attrs = squeeze(&mut z, &le(&self.attrs.freq));
        // which node is in which page, breadth first
        let size = self.page.unwrap_or(if self.nodes.len() > 4096 { 1024 } else { 4096 });
        let mut pages = vec![];
        let mut now: Vec<usize> = self.trees.iter().map(|t| self.plan(size, vec![t.first], &mut pages)).collect();
        while !now.is_empty() {
            let mut next = vec![];
            for p in now {
                for q in pages[p].cut.clone() {
                    let k = self.plan(size, self.nodes[q].kids.clone(), &mut pages);
                    pages[p].below.push(k);
                    next.push(k);
                }
            }
            now = next;
        }
        let how = check();
        let version = if how == Check::Off { VERSION } else { CHECKED };
        let tail = |len: usize| if how == Check::Unit && len > 0 { 4 } else { 0 };
        let mut sums: Vec<Vec<u32>> = vec![];
        if how == Check::Page {
            for c in self.coded {
                let units = c.segs.iter().map(|g| (g.at, g.len)).chain([c.fine, c.class, c.style, c.cold]).filter(|u| u.1 > 0);
                sums.push(units.map(|u| Ok(crc32fast::hash(&codes.read(u.0, u.1)?))).collect::<Res<_>>()?);
            }
        }
        // where everything goes
        let mut size = [0u64, 0, attrs.len() as u64, 0, 0];
        let (mut order, mut runs) = (vec![], vec![vec![]; 64]);
        for (i, p) in pages.iter_mut().enumerate() {
            let mut all: Vec<usize> = p.levels.iter().flatten().copied().collect();
            all.sort_by_cached_key(|&q| hilbert(&self.nodes[q]));
            p.at = [size[1], size[2], size[3], size[4]];
            for q in all {
                let c = &self.coded[q];
                order.push(q);
                c.segs.iter().for_each(|g| runs[g.step as usize].push((i, g)));
                for (s, part) in size[1..].iter_mut().zip([c.fine, c.class, c.style, c.cold]) {
                    *s += (part.1 + tail(part.1)) as u64;
                }
            }
        }
        let mut first = 0;
        for (k, r) in runs.iter().enumerate() {
            for &(p, g) in r {
                let list = &mut pages[p].runs;
                if list.last().map_or(true, |l| l.0 != k) {
                    list.push((k, size[0]));
                }
                size[0] += (g.len + tail(g.len)) as u64;
            }
            if k == PER - 1 {
                first = size[0];
            }
        }
        // the directory holds places that depend on its own size: repeat until it fits
        let info = self.info(version);
        let (mut room, mut tries) = (0usize, 0);
        let (start, below, directory, used) = loop {
            let mut start = [0u64; 6];
            start[0] = HEADER + room as u64;
            for r in 0..5 {
                start[r + 1] = start[r] + size[r];
            }
            let mut below = (vec![], 0);
            let mut raw = (info.len() as u32).to_le_bytes().to_vec();
            raw.extend_from_slice(info.as_bytes());
            raw.extend(le(&self.model.freq));
            for t in 0..self.trees.len() {
                let p = self.write_page(&pages, t, &start, &mut below, &mut z, &sums);
                raw.extend_from_slice(&(p.len() as u32).to_le_bytes());
                raw.extend(p);
            }
            let mut packed = squeeze(&mut z, &raw);
            let used = (packed.len(), raw.len());
            if used.0 <= room {
                packed.resize(room, 0);
                break (start, below, packed, used);
            }
            room = used.0 + 24;
            tries += 1;
            if tries > 20 {
                return Err("directory size does not settle".into());
            }
        };
        let end = start[5] + below.1;
        // metadata: checksums, and what is needed to write the original files again
        let mut data: Vec<u8> = self.coded.iter().flat_map(|c| c.crc.to_le_bytes()).collect();
        let mut blocks = vec![format!(r#"{{"name":"crc32","offset":0,"length":{}}}"#, data.len())];
        let mut add = |name: String, b: Vec<u8>| {
            blocks.push(format!(r#"{{"name":"{name}","offset":{},"length":{}}}"#, data.len(), b.len()));
            data.extend(b);
        };
        for (i, q) in self.inputs.iter().enumerate() {
            add(format!("header {i}"), squeeze(&mut z, &q.head));
            if !q.tail.is_empty() {
                add(format!("evlr {i}"), squeeze(&mut z, &q.tail));
            }
        }
        let sources: Vec<String> = self.inputs.iter().map(|q| {
            let name = q.path.rsplit(['/', '\\']).next().unwrap();
            format!(r#"{{"name":{},"layer":{},"k":{:?},"d":{:?}}}"#, quote(name), q.survey, q.k, q.d).replace(", ", ",")
        }).collect();
        let json = format!(r#"{{"blocks":[{}],"sources":[{}]}}"#, blocks.join(","), sources.join(","));
        let total = end + 4 + (json.len() + data.len()) as u64;

        let mut h = [0u8; HEADER as usize];
        let mut put = |o: usize, b: &[u8]| h[o..o + b.len()].copy_from_slice(b);
        put(0, b"SRP\x1a");
        put(4, &[0, version]);
        put(6, &[PER as u8]);
        put(8, &(self.points as u64).to_le_bytes());
        put(16, &(self.nodes.len() as u64).to_le_bytes());
        for a in 0..3 {
            put(24 + 8 * a, &self.inputs[0].scale[a].to_le_bytes());
            put(48 + 8 * a, &self.inputs[0].offset[a].to_le_bytes());
            put(72 + 4 * a, &(self.min[a] as i32).to_le_bytes());
            put(160 + 4 * a, &(self.min[a] as i32).to_le_bytes());
            put(172 + 4 * a, &(self.max[a] as i32).to_le_bytes());
        }
        let levels = self.nodes.iter().map(|q| q.d + 1).max().unwrap();
        put(84, &[self.root as u8, GRID as u8, HI, levels as u8]);
        put(88, &HEADER.to_le_bytes());
        put(96, &(used.0 as u32).to_le_bytes());
        put(100, &(used.1 as u32).to_le_bytes());
        put(104, &(start[0] + first).to_le_bytes());
        for (o, r) in [(112, 0), (120, 1), (224, 2), (128, 3), (136, 4)] {
            put(o, &start[r].to_le_bytes());
        }
        put(144, &end.to_le_bytes());
        put(152, &total.to_le_bytes());
        put(184, &crc32fast::hash(&directory[..used.0]).to_le_bytes());
        put(192, &self.step0.to_le_bytes());
        put(200, &start[2].to_le_bytes());
        put(208, &(attrs.len() as u32).to_le_bytes());
        if how != Check::Off {
            let mut m = crc32fast::Hasher::new();
            m.update(&(json.len() as u32).to_le_bytes());
            m.update(json.as_bytes());
            m.update(&data);
            // 232 the metadata, 236 the table for the attributes, 240 features that a reader must know, 244 those it may skip, 248 this header
            put(232, &m.finalize().to_le_bytes());
            put(236, &crc32fast::hash(&attrs).to_le_bytes());
            let sum = head_sum(&h);
            h[248..252].copy_from_slice(&sum.to_le_bytes());
        }

        let body = |out: &mut dyn Write| -> Res<()> {
            let copy = |out: &mut dyn Write, (at, len): (u64, usize)| -> Res<()> { {
                let b = codes.read(at, len)?;
                out.write_all(&b)?;
                if tail(len) > 0 {
                    out.write_all(&crc32fast::hash(&b).to_le_bytes())?;
                }
                Ok(())
            } };
            out.write_all(&h)?;
            out.write_all(&directory)?;
            for (_, g) in runs.iter().flatten() {
                copy(out, (g.at, g.len))?;
            }
            for &q in &order {
                copy(out, self.coded[q].fine)?;
            }
            out.write_all(&attrs)?;
            for &q in &order {
                copy(out, self.coded[q].class)?;
            }
            for &q in &order {
                copy(out, self.coded[q].style)?;
            }
            for &q in &order {
                copy(out, self.coded[q].cold)?;
            }
            for p in &below.0 {
                out.write_all(p)?;
            }
            out.write_all(&(json.len() as u32).to_le_bytes())?;
            out.write_all(json.as_bytes())?;
            out.write_all(&data)?;
            out.flush()?;
            Ok(())
        };
        let per = |v: u64| v as f64 / self.points as f64;
        let done = format!(
            "wrote {total} bytes = {:.3} B/pt; core {:.3}, fine {:.3}, class {:.3}, style {:.3}, cold {:.3}; directory {}, index pages {} ({} bytes), first read {}, {} segments",
            per(total), per(size[0]), per(size[1]), per(size[2]), per(size[3]), per(size[4]), used.0, below.0.len(), below.1, start[0] + first, runs.iter().map(Vec::len).sum::<usize>()
        );
        let named = |e: std::io::Error| format!("{}: {e}", path.display());
        if !append {
            body(&mut BufWriter::with_capacity(4 << 20, File::create(path).map_err(named)?))?;
            return Ok(done);
        }
        // a complete part behind the old end. The pointer to it is written last: until then readers see the old file
        // one append at a time: a second one would cut off what the first is writing. It waits, then adds behind the first
        let mut f = open_alone(path).map_err(named)?;
        let (pointer, old) = last_part_of(&f, path)?;
        let at = old.next_multiple_of(16);
        f.set_len(old).map_err(named)?;
        f.seek(SeekFrom::Start(at))?;
        let mut w = BufWriter::with_capacity(4 << 20, &f);
        let wrote = body(&mut w);
        // on failure, throw the buffer away before cutting back: dropping the writer would flush it behind the old end again
        let _ = w.into_parts();
        if let Err(e) = wrote.and_then(|_| Ok(f.sync_all()?)) {
            let _ = f.set_len(old);
            return Err(e);
        }
        write_at(&f, &at.to_le_bytes(), pointer)?;
        f.sync_all()?;
        Ok(format!("{done}\nadded {total} bytes at {at}; the first {old} bytes stay as they were except for the pointer at {pointer}"))
    }
}

/// The file, opened to write while no other srp-convert writes to it. Readers are not stopped. The lock goes when the file is closed
fn open_alone(path: &std::path::Path) -> std::io::Result<File> {
    let mut how = File::options();
    how.read(true).write(true);
    // Windows: a lock would stop readers too, so others may only not open the file to write
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        how.share_mode(1); // FILE_SHARE_READ
        const SHARING_VIOLATION: i32 = 32;
        let since = std::time::Instant::now();
        loop {
            match how.open(path) {
                Err(e) if e.raw_os_error() == Some(SHARING_VIOLATION) && since.elapsed().as_secs() < 600 => std::thread::sleep(std::time::Duration::from_millis(200)),
                done => return done,
            }
        }
    }
    #[cfg(unix)]
    loop {
        use std::os::unix::fs::MetadataExt;
        let f = how.open(path)?;
        // some drives have no locks: append as before there
        if let Err(std::fs::TryLockError::WouldBlock) = f.try_lock() {
            eprintln!("{}: another srp-convert is adding to this file, waiting", path.display());
            f.lock()?;
        }
        // a conversion may have put a new file under this name while we waited: add to that one
        let (ours, now) = (f.metadata()?, std::fs::metadata(path)?);
        if (ours.dev(), ours.ino()) == (now.dev(), now.ino()) {
            return Ok(f);
        }
    }
    #[cfg(not(any(unix, windows)))]
    how.open(path)
}

/// Where the last part of a file has its pointer to the next one, and where it ends. What follows is left from an append that was interrupted
pub fn last_part(path: &std::path::Path) -> Res<(u64, u64)> {
    let bad = |e: &str| format!("{}: {e}, nothing was added", path.display());
    // fails here, before the conversion, if the file cannot be written
    #[cfg(not(windows))]
    File::options().write(true).open(path).map_err(|e| bad(&e.to_string()))?;
    // Windows: opening to write fails while another append writes, so only the read-only mark is looked at
    #[cfg(windows)]
    if std::fs::metadata(path).is_ok_and(|m| m.permissions().readonly()) {
        return Err(bad("the file is read-only").into());
    }
    last_part_of(&File::open(path).map_err(|e| bad(&e.to_string()))?, path)
}
/// the same for a file that is open already; path: for messages
fn last_part_of(f: &File, path: &std::path::Path) -> Res<(u64, u64)> {
    let bad = |e: &str| format!("{}: {e}, nothing was added", path.display());
    let size = f.metadata()?.len();
    let mut at = 0;
    loop {
        if size.saturating_sub(at) < HEADER {
            return Err(bad("the file is incomplete").into());
        }
        let h = slice(f, at, at + HEADER)?;
        if &h[..4] != b"SRP\x1a" || h[4] != 0 || !(OLDEST..=CHECKED).contains(&h[5]) {
            return Err(bad("not an SRP file of the version that this converter writes").into());
        }
        let (length, next) = (u64_at(&h, 152), u64_at(&h, 216));
        if length < HEADER {
            return Err(bad("the file is damaged").into());
        }
        if size - at < length {
            return Err(bad("the file is incomplete").into());
        }
        if needs(f, at, length, &h)?.is_none_or(|n| n > length) {
            return Err(bad("the length of a part does not fit what is in it").into());
        }
        if next == 0 {
            return Ok((at + 216, at + length));
        }
        if next < at + length {
            return Err(bad("its parts overlap").into());
        }
        at = next;
    }
}

/// How long the part at `at` has to be for everything its header `h` and its metadata name, or None if they point outside of `length`
fn needs(f: &File, at: u64, length: u64, h: &[u8]) -> Res<Option<u64>> {
    let meta = u64_at(h, 144);
    let index = u64_at(h, 88).checked_add(u32_at(h, 96) as u64);
    let model = u64_at(h, 200).checked_add(u32_at(h, 208) as u64);
    if index.is_none_or(|e| e > meta) || model.is_none_or(|e| e > meta) || (112..144).step_by(8).chain((h[5] > 9).then_some(224)).any(|o| u64_at(h, o) > meta) || meta > length - 4 {
        return Ok(None);
    }
    let data = meta + 4 + u32_at(&slice(f, at + meta, at + meta + 4)?, 0) as u64;
    if data > length {
        return Ok(None);
    }
    // the blocks of the metadata: checksums, headers and what stood behind the points
    let json = slice(f, at + meta + 4, at + data)?;
    let json = String::from_utf8_lossy(&json);
    let number = |s: &str| s.trim_start().split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse::<u64>().ok());
    let ends: Option<Vec<u64>> = json.split("\"offset\":").skip(1).map(|s| number(s)?.checked_add(number(s.split_once("\"length\":")?.1)?)?.checked_add(data)).collect();
    Ok(ends.and_then(|e| e.into_iter().max()))
}
