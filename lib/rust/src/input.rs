//! Steps 1 and 2: where the points are in every input, then all records sorted by tile. A record in the temporary files carries two more
//! bytes: the number of its input file, and the step at which the thinning took it (255 = not yet).
use crate::scan::{Packed, Scale};
use crate::util::*;
use laz::laszip::{ChunkTable, ChunkTableEntry, LazVlr};
use laz::record::{LayeredPointRecordDecompressor, RecordDecompressor, SequentialPointRecordDecompressor};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Cursor, Read, Seek, SeekFrom};

/// A run of points in an input file
#[derive(Clone, Copy)]
pub struct Chunk {
    points: usize,
    at: u64,
    bytes: usize,
}

pub struct Input {
    pub path: String,
    pub file: File,
    pub survey: usize,
    pub pf: u8,
    /// bytes of one record
    pub rl: usize,
    pub count: usize,
    pub scale: [f64; 3],
    pub offset: [f64; 3],
    pub min: [f64; 3],
    pub max: [f64; 3],
    /// everything in front of the points
    pub head: Vec<u8>,
    /// everything behind them that belongs to the file (EVLRs or waveforms)
    pub tail: Vec<u8>,
    pub wkt: Option<String>,
    /// the EPSG code of the horizontal system, from the GeoTIFF keys
    pub epsg: Option<u16>,
    laz: Option<LazVlr>,
    chunks: Vec<Chunk>,
    /// LAZ without a usable table of chunks: only a pass from front to back can unpack it, see `unroll`
    pub rolled: bool,
    /// all points in one piece, like the first LAZ writers did it, without the 8 bytes for the place of a table
    one_piece: bool,
    /// where the points can end
    ends: Vec<u64>,
    /// onto the grid of the first file: x * k + d
    pub k: [i64; 3],
    pub d: [i64; 3],
}

impl Input {
    pub fn open(path: &str, survey: usize) -> Res<Input> {
        Self::read(path, survey).map_err(|e| format!("{path}: {e}").into())
    }
    fn read(path: &str, survey: usize) -> Res<Input> {
        let file = File::open(path)?;
        let size = file.metadata()?.len();
        let h = slice(&file, 0, size.min(375))?;
        if h.len() < 227 || &h[..4] != b"LASF" {
            return Err("not a LAS or LAZ file".into());
        }
        let minor = h[25];
        if minor == 4 && h.len() < 375 {
            return Err("the header is cut off".into());
        }
        let (start, pf, rl) = (u32_at(&h, 96) as u64, h[104] & 63, u16_at(&h, 105) as usize);
        let count = if minor == 4 { u64_at(&h, 247) as usize } else { u32_at(&h, 107) as usize };
        if start < 227 || start > size {
            return Err("the points start outside of the file".into());
        }
        if pf > 10 || rl < RECORD[pf as usize] {
            return Err(format!("point format {pf} with {rl} bytes is not supported").into());
        }
        if count == 0 && minor == 4 && u32_at(&h, 107) > 0 {
            return Err("the header has two numbers of points, and only the old one is filled in".into());
        }
        let head = slice(&file, 0, start)?;
        let evlrs = if minor == 4 && u32_at(&h, 243) > 0 { u64_at(&h, 235) } else { 0 };
        let wave = if minor == 3 && h.len() >= 235 { u64_at(&h, 227) } else { 0 };
        // all EVLRs have to be there. In LAS 1.3 the waveforms are the only one, unless they are in a file of their own (bit 2 of the global encoding)
        let inside = matches!(pf, 4 | 5) && h[6] & 4 == 0;
        let (mut at, named) = if evlrs > 0 { (evlrs, u32_at(&h, 243)) } else { (wave, (wave > 0 && inside) as u32) };
        let mut starts = vec![];
        for _ in 0..named {
            starts.push(at);
            let end = at.checked_add(60).filter(|&e| e <= size);
            let Some(end) = end.map(|e| slice(&file, at, e)).transpose()?.and_then(|b| end?.checked_add(u64_at(&b, 20))).filter(|&e| e <= size) else {
                return Err("the file ends before the end of the EVLRs or waveforms that the header names".into());
            };
            at = end;
        }
        // LAS 1.4: the waveforms are one of the EVLRs, and the header says which. If the EVLRs counted do not reach a waveform record there, it would be lost (#42).
        // Anything else at that place (no waveforms, or a writer that points elsewhere) is kept as before
        let wave14 = if minor == 4 && matches!(pf, 4 | 5 | 9 | 10) && h[6] & 4 == 0 { u64_at(&h, 227) } else { 0 };
        let lost = wave14 > 0 && !starts.contains(&wave14) && wave14.checked_add(60).is_some_and(|e| e <= size) && {
            let b = slice(&file, wave14, wave14 + 60)?;
            b[2..18].starts_with(b"LASF_Spec\0") && u16_at(&b, 18) == 65535
        };
        if lost {
            return Err(format!("the header puts the waveforms at byte {wave14}, where none of its {named} EVLRs begins: the file is damaged or its header is wrong").into());
        }
        let tail = if evlrs > 0 {
            slice(&file, evlrs, size)?
        } else if wave > 0 && wave < size {
            slice(&file, wave, size)?
        } else {
            vec![]
        };
        // VLRs: coordinate system, LASzip, COPC
        let (mut wkt, mut epsg, mut laz, mut copc, mut one_piece) = (None, None, None, None, false);
        let mut o = u16_at(&head, 94) as usize;
        for _ in 0..u32_at(&head, 100) {
            if o + 54 > head.len() {
                break;
            }
            let (user, id, len) = (&head[o + 2..o + 18], u16_at(&head, o + 18), u16_at(&head, o + 20) as usize);
            let data = &head[(o + 54).min(head.len())..(o + 54 + len).min(head.len())];
            if user.starts_with(b"LASF_Projection") && id == 2112 {
                wkt = Some(String::from_utf8_lossy(data).trim_end_matches('\0').to_string());
            } else if user.starts_with(b"LASF_Projection") && id == 34735 {
                epsg = geotiff_epsg(data).or(epsg); // a second record that cannot be read takes nothing away
            } else if user.starts_with(b"laszip encoded") && id == 22204 {
                laz = Some(LazVlr::from_buffer(data)?);
                one_piece = u16_at(data, 0) == 1;
            } else if user.starts_with(b"copc\0") && id == 1 && data.len() >= 160 {
                copc = Some((u64_at(data, 40), u64_at(data, 48)));
            }
            o += 54 + len;
        }
        // LAS 1.4 may also keep the coordinate system in an EVLR. The lengths were checked above
        if evlrs > 0 && wkt.as_ref().is_none_or(|w| w.is_empty()) {
            for &s in &starts {
                let b = &tail[(s - evlrs) as usize..];
                if b[2..18].starts_with(b"LASF_Projection") && u16_at(b, 18) == 2112 {
                    let w = String::from_utf8_lossy(&b[60..60 + u64_at(b, 20) as usize]).trim_end_matches('\0').to_string();
                    if !w.is_empty() {
                        wkt = Some(w);
                    }
                }
            }
        }
        if evlrs > 0 && epsg.is_none() {
            for &s in &starts {
                let b = &tail[(s - evlrs) as usize..];
                if b[2..18].starts_with(b"LASF_Projection") && u16_at(b, 18) == 34735 {
                    epsg = geotiff_epsg(&b[60..60 + u64_at(b, 20) as usize]).or(epsg); // as for the VLRs
                }
            }
        }
        if h[104] & 128 == 0 {
            laz = None;
        } else if laz.is_none() {
            return Err("compressed, but there is no LASzip record".into());
        }
        let (mut chunks, mut rolled) = (vec![], false);
        if let Some(v) = &laz {
            if v.items_size() != rl as u64 {
                return Err("the LASzip record does not fit the record length".into());
            }
            if let Some(root) = copc {
                chunks = copc_chunks(&file, size, root)?;
                if chunks.iter().map(|c| c.points).sum::<usize>() != count {
                    return Err("the header and the COPC hierarchy disagree about the number of points".into());
                }
            } else {
                let mut f = &file;
                f.seek(SeekFrom::Start(start))?;
                // very old writers have no chunks, some later ones leave the table out, and a broken copy may have lost it
                let table = (!one_piece).then(|| ChunkTable::read_from(&mut f, v).ok()).flatten().unwrap_or_default();
                let mut at = start + 8;
                let mut left = count;
                for c in &table {
                    let points = if v.uses_variable_size_chunks() { c.point_count as usize } else { (v.chunk_size() as usize).min(left) };
                    if points > 0 && points <= left && at + c.byte_count <= size {
                        chunks.push(Chunk { points, at, bytes: c.byte_count as usize });
                        left -= points;
                    } else if if v.uses_variable_size_chunks() { c.point_count > 0 } else { c.byte_count >= rl as u64 && !(pf >= 6 && c.byte_count <= 4 + 4 * (12 + (rl as u64).saturating_sub(RECORD[pf as usize] as u64)) && at + c.byte_count <= size && slice(&file, at, at + c.byte_count)?.iter().all(|&x| x == 0)) } {
                        // here are points that would not be read: a chunk begins with a whole record. In formats 6 and up an empty chunk still has its count, 0,
                        // and the size of each layer (at most 12, and one more for each extra byte), all zeros; in formats 6 to 8 that is longer than a record (in 9 and 10 it is shorter, and the length test above already lets it through). A chunk with points has a count of 1 or more behind its first record (#63)
                        return Err("the header and the list of LAZ chunks disagree about the number of points".into());
                    }
                    at += c.byte_count;
                }
                // without a table only a pass from the front can unpack it. A table that was read but does not add up is damage: stop, do not drop points
                rolled = table.is_empty();
                if !rolled && chunks.iter().map(|c| c.points).sum::<usize>() != count {
                    return Err("the header and the list of LAZ chunks disagree about the number of points".into());
                }
            }
        } else {
            if start + count as u64 * rl as u64 > size {
                return Err("file ends before the last point".into());
            }
            chunks = plain_chunks(start, count, rl);
        }
        let mut ends = vec![size, evlrs, wave];
        if rolled && size >= start + 8 {
            ends.push(u64_at(&slice(&file, size - 8, size)?, 0)); // the place of a table can also be the last thing in the file
        }
        let f3 = |o: usize, step: usize| [0, 1, 2].map(|a| f64_at(&h, o + step * a));
        Ok(Input { path: path.into(), survey, pf, rl, count, scale: f3(131, 8), offset: f3(155, 8), max: f3(179, 16), min: f3(187, 16), head, tail, wkt, epsg, laz, chunks, rolled, one_piece, ends, k: [1; 3], d: [0; 3], file })
    }
    /// Unpacks a rolled file into `to`, from `base` on. From then on it is read from there, like a plain LAS file
    pub fn unroll(&self, base: u64, to: &Store) -> Res<()> {
        let v = self.laz.as_ref().unwrap();
        let (bad, start) = (|e: String| self.damaged(e), self.head.len() as u64);
        let mut f = BufReader::with_capacity(1 << 20, File::open(&self.path)?);
        f.seek(SeekFrom::Start(start))?;
        let mut ends = self.ends.clone();
        if !self.one_piece {
            let mut table = [0; 8];
            f.read_exact(&mut table)?;
            ends.push(u64::from_le_bytes(table));
        }
        let (mut left, mut at, mut chunks) = (self.count, base, ChunkTable::default());
        while left > 0 {
            let from = f.stream_position()?;
            let mut b = vec![0; self.rl + 4];
            if self.pf > 5 {
                f.read_exact(&mut b).map_err(|e| bad(e.to_string()))?;
                f.seek_relative(-(b.len() as i64))?;
            }
            let says = points_in(&b, self.rl);
            b.truncate(self.rl);
            let mut d = unpacker(self.pf, v, &mut f).map_err(bad)?;
            d.decompress_next(&mut b).map_err(|e| bad(e.to_string()))?;
            let n = match (self.pf > 5, self.one_piece) {
                (true, _) => says,
                (false, true) => left,
                (false, false) if v.uses_variable_size_chunks() => return Err(bad("chunks of varying size, but no table of them".into()).into()),
                (false, false) => (v.chunk_size() as usize).min(left),
            };
            if n == 0 || n > left {
                return Err(bad("the points are more than the header says".into()).into());
            }
            for i in (0..n).step_by(50000) {
                let first = if i == 0 { self.rl } else { 0 };
                b.resize((n - i).min(50000) * self.rl, 0);
                d.decompress_many(&mut b[first..]).map_err(|e| bad(e.to_string()))?;
                to.write(at, &b)?;
                at += b.len() as u64;
            }
            left -= n;
            drop(d);
            chunks.push(ChunkTableEntry { point_count: n as u64, byte_count: f.stream_position()? - from });
        }
        let end = f.stream_position()?;
        let rest = ends.iter().filter(|&&e| e >= end).min().map_or(0, |e| e - end);
        if rest == 0 {
            return Ok(());
        }
        // more than expected. Only the list of the chunks just read, whole or cut off, is surely no point: zeros or a few odd bytes can belong to one
        let mut list = vec![];
        chunks.write_to(&mut list, v)?;
        let mut found = vec![];
        f.take(rest.min(list.len() as u64)).read_to_end(&mut found)?;
        if found.len() < 8 || !list.starts_with(&found) || self.count == 0 && rest > 8 {
            return Err(format!("{}: {rest} bytes behind the {} points of the header are not the list of their chunks. There may be more points than the header says", self.path, self.count).into());
        }
        Ok(())
    }
    fn damaged(&self, e: String) -> String {
        format!("{}: damaged LAZ data ({e})", self.path)
    }
    pub fn unrolled(&mut self, base: u64) {
        self.chunks = plain_chunks(base, self.count, self.rl);
    }
    /// Moves this input onto the integer grid of the first one, or refuses if that would round anything
    pub fn align(&mut self, scale: [f64; 3], offset: [f64; 3]) -> Res<()> {
        for a in 0..3 {
            let (k, d) = (self.scale[a] / scale[a], (self.offset[a] - offset[a]) / scale[a]);
            let (k1, d1) = (round(k), round(d));
            if k1 == 0.0 || !((k - k1).abs() <= 1e-9) || !((d - d1).abs() <= 1e-4) {
                return Err(format!("{}: its coordinate grid does not fit the first file exactly (scale x{k}, shift {d}); converting would round coordinates", self.path).into());
            }
            (self.k[a], self.d[a]) = (k1 as i64, d1 as i64);
        }
        Ok(())
    }
}

/// The EPSG code in a GeoKeyDirectory: the projected system (key 3072), or the geographic one (2048) if the coordinates are not projected.
/// None for a system of the file's own (32767), and for a directory that is cut off or says something else
fn geotiff_epsg(b: &[u8]) -> Option<u16> {
    if b.len() < 8 || u16_at(b, 0) != 1 {
        return None;
    }
    let count = u16_at(b, 6) as usize;
    let keys: Vec<&[u8]> = b[8..].chunks_exact(8).take(count).collect();
    if keys.len() < count {
        return None;
    }
    // a value stands in the entry itself only if the place (second number) is 0
    let get = |id| keys.iter().find(|k| u16_at(k, 0) == id).map(|k| if u16_at(k, 2) == 0 { u16_at(k, 6) } else { 0 });
    let code = match (get(1024), get(3072)) {
        (Some(2), _) => get(2048)?, // geographic coordinates: a projected code left in the directory does not describe them
        (_, Some(projected)) => projected,
        (None, None) => get(2048)?,
        _ => return None,
    };
    (code > 0 && code < 32767).then_some(code)
}

/// Chunks of the point formats from 6 on say how many points they have, behind the first one
fn points_in(chunk: &[u8], rl: usize) -> usize {
    chunk.get(rl..rl + 4).map_or(0, |b| u32_at(b, 0) as usize)
}

/// Unpacks one chunk, from where `src` stands
fn unpacker<'a, R: Read + Seek + 'a>(pf: u8, v: &LazVlr, src: R) -> Result<Box<dyn RecordDecompressor<R> + 'a>, String> {
    let mut d: Box<dyn RecordDecompressor<R> + 'a> = if pf > 5 { Box::new(LayeredPointRecordDecompressor::new(src)) } else { Box::new(SequentialPointRecordDecompressor::new(src)) };
    d.set_fields_from(v.items()).map_err(|e| e.to_string())?;
    Ok(d)
}

fn plain_chunks(start: u64, count: usize, rl: usize) -> Vec<Chunk> {
    (0..count).step_by(50000).map(|i| {
        let points = (count - i).min(50000);
        Chunk { points, at: start + i as u64 * rl as u64, bytes: points * rl }
    }).collect()
}

/// Bytes of a record without extra bytes, by point format
pub const RECORD: [usize; 11] = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67];

fn copc_chunks(file: &File, size: u64, root: (u64, u64)) -> Res<Vec<Chunk>> {
    let (mut pages, mut out, mut seen) = (vec![root], vec![], 0u64);
    while let Some((at, len)) = pages.pop() {
        seen += len;
        if at + len > size || seen > size {
            return Err("the COPC hierarchy points outside of the file".into());
        }
        for e in slice(file, at, at + len)?.chunks_exact(32) {
            let (at, bytes, points) = (u64_at(e, 16), i32_at(e, 24), i32_at(e, 28));
            if points < 0 {
                pages.push((at, bytes as u64));
            } else if points > 0 {
                if bytes < 0 || at + bytes as u64 > size {
                    return Err("a COPC node lies outside of the file".into());
                }
                out.push(Chunk { points: points as usize, at, bytes: bytes as usize });
            }
        }
    }
    Ok(out)
}

/// What the sorting needs to know about all inputs
pub struct Sort<'a> {
    pub inputs: &'a [Input],
    /// the points of the rolled ones
    pub plain: &'a Store,
    pub rl: usize,
    /// lower corner and log2 of the side of a tile, tiles per axis
    pub min: [i64; 3],
    pub side: u32,
    pub grid: i64,
    pub rgb: Option<usize>,
    pub gps: Option<usize>,
    /// keep the time of every nth point
    pub every: usize,
    /// count classes, returns and ranges for the index (--stats)
    pub stats: bool,
    pub clip: Option<[f64; 4]>,
}
pub struct Job {
    file: usize,
    chunks: Vec<Chunk>,
    pub at: usize,
    pub n: usize,
}
pub struct Bin {
    pub at: usize,
    pub n: usize,
    /// tile, first record, records
    pub runs: Vec<(u32, u32, u32)>,
    pub lo: [i64; 3],
    pub hi: [i64; 3],
    pub color_bits: u16,
    pub intensity_bits: u16,
    /// the intensities of every source
    pub scales: Vec<(u16, Packed)>,
    /// too many sources to look at each: then `scales` has all intensities, but not by source
    pub many: bool,
    pub times: Vec<f64>,
    pub stats: Stats,
}

/// What --stats puts into the index. Empty lists when it is off
#[derive(Default)]
pub struct Stats {
    /// points per class code (256), and per return number (16)
    pub classes: Vec<u64>,
    pub returns: Vec<u64>,
    /// lowest and highest: intensity, point source ID
    pub intensity: [u16; 2],
    pub source: [u16; 2],
    /// lowest and highest finite GPS time; empty without any
    pub gps: Vec<f64>,
}
crate::wire!(Stats { classes, returns, intensity, source, gps });
impl Stats {
    fn new(on: bool) -> Stats {
        let list = |n| if on { vec![0; n] } else { vec![] };
        Stats { classes: list(256), returns: list(16), intensity: [u16::MAX, 0], source: [u16::MAX, 0], gps: vec![] }
    }
    fn time(&mut self, lo: f64, hi: f64) {
        match self.gps[..] {
            [a, b] => self.gps = vec![a.min(lo), b.max(hi)],
            _ => self.gps = vec![lo, hi],
        }
    }
    /// old: point formats 0 to 5, where the upper bits of the class byte are flags
    fn add(&mut self, r: &[u8], old: bool, gps: Option<usize>) {
        let class = if old { r[15] & 31 } else { r[16] };
        self.classes[class as usize] += 1;
        self.returns[(r[14] & if old { 7 } else { 15 }) as usize] += 1;
        for (range, v) in [(&mut self.intensity, u16_at(r, 12)), (&mut self.source, u16_at(r, if old { 18 } else { 20 }))] {
            *range = [range[0].min(v), range[1].max(v)];
        }
        if let Some(t) = gps.map(|g| f64_at(r, g)).filter(|t| t.is_finite()) {
            self.time(t, t);
        }
    }
    /// The member of the index. Needs at least one point
    pub fn json<'a>(parts: impl Iterator<Item = &'a Stats>, old: bool) -> String {
        let mut all = Stats::new(true);
        for p in parts {
            all.classes.iter_mut().zip(&p.classes).for_each(|(a, b)| *a += b);
            all.returns.iter_mut().zip(&p.returns).for_each(|(a, b)| *a += b);
            for (a, b) in [(&mut all.intensity, p.intensity), (&mut all.source, p.source)] {
                *a = [a[0].min(b[0]), a[1].max(b[1])];
            }
            if let [lo, hi] = p.gps[..] {
                all.time(lo, hi);
            }
        }
        let classes: Vec<String> = all.classes.iter().enumerate().filter(|c| *c.1 > 0).map(|(c, n)| format!(r#""{c}":{n}"#)).collect();
        let returns: Vec<String> = all.returns[1..if old { 8 } else { 16 }].iter().map(u64::to_string).collect();
        let gps = match all.gps[..] {
            [lo, hi] => format!(r#","gpsTime":[{},{}]"#, js(lo), js(hi)),
            _ => String::new(),
        };
        format!(r#","stats":{{"intensity":[{},{}],"pointSourceId":[{},{}]{gps},"returns":[{}],"classes":{{{}}}}}"#, all.intensity[0], all.intensity[1], all.source[0], all.source[1], returns.join(","), classes.join(","))
    }
}

/// Groups the chunks into jobs of up to 200,000 points
pub fn jobs(inputs: &[Input]) -> Vec<Job> {
    let (mut out, mut at): (Vec<Job>, usize) = (vec![], 0);
    for (file, q) in inputs.iter().enumerate() {
        for &c in &q.chunks {
            match out.last_mut() {
                Some(j) if j.file == file && j.n + c.points <= 200_000 => {
                    j.chunks.push(c);
                    j.n += c.points;
                }
                _ => out.push(Job { file, chunks: vec![c], at, n: c.points }),
            }
            at += c.points;
        }
    }
    out
}

impl Sort<'_> {
    fn unpack(&self, job: &Job) -> Res<Vec<u8>> {
        let q = &self.inputs[job.file];
        let mut raw = vec![0u8; job.n * self.rl];
        let mut o = 0;
        for c in &job.chunks {
            let out = &mut raw[o..o + c.points * self.rl];
            o += out.len();
            if q.rolled {
                self.plain.read_into(c.at, out)?;
                continue;
            }
            let Some(v) = &q.laz else {
                read_at(&q.file, out, c.at)?;
                continue;
            };
            let src = Cursor::new(slice(&q.file, c.at, c.at + c.bytes as u64)?);
            let says = if q.pf > 5 { points_in(src.get_ref(), q.rl) } else { c.points };
            let mut d = unpacker(q.pf, v, src).map_err(|e| q.damaged(e))?;
            d.decompress_many(out).map_err(|e| q.damaged(e.to_string()))?;
            // with a wrong number of points in the header, some would be missing without any error
            if says != c.points || d.get().position() != c.bytes as u64 {
                return Err(q.damaged("a chunk has more points than the header says".into()).into());
            }
        }
        Ok(raw)
    }
    /// Unpacks a few chunks, moves them onto the common grid and sorts them by tile. They keep their place in the file, so nobody has to wait
    pub fn bin(&self, job: &Job, to: &Store) -> Res<Bin> {
        let (rl, w, q) = (self.rl, self.rl + 2, &self.inputs[job.file]);
        let mut raw = self.unpack(job)?;
        let moved = q.k != [1; 3] || q.d != [0; 3];
        let mut b = Bin { at: job.at, n: 0, runs: vec![], lo: [i64::MAX; 3], hi: [i64::MIN; 3], color_bits: 0, intensity_bits: 0, scales: vec![], many: false, times: vec![], stats: Stats::new(self.stats) };
        let mut scales: Vec<(u16, Scale)> = vec![];
        const OUT: u32 = u32::MAX;
        let mut tile = vec![OUT; job.n];
        let mut count: HashMap<u32, u32> = HashMap::new();
        let mut scale = 0; // also in the same strip
        let mut last: (u32, u32) = (OUT, 0); // most points lie in the same tile as the one before
        for (i, r) in raw.chunks_exact_mut(rl).enumerate() {
            let mut v = [0i64; 3];
            for a in 0..3 {
                v[a] = i32_at(r, 4 * a) as i64;
                if moved {
                    v[a] = v[a] * q.k[a] + q.d[a];
                    let x = i32::try_from(v[a]).map_err(|_| format!("{}: coordinates leave the 32-bit range of the first file", q.path))?;
                    r[4 * a..4 * a + 4].copy_from_slice(&x.to_le_bytes());
                }
            }
            if let Some(c) = self.clip {
                let (x, y) = (v[0] as f64, v[1] as f64);
                if !(x >= c[0] && y >= c[1] && x < c[2] && y < c[3]) {
                    continue;
                }
            }
            b.n += 1;
            let mut t = 0;
            for a in (0..3).rev() {
                b.lo[a] = b.lo[a].min(v[a]);
                b.hi[a] = b.hi[a].max(v[a]);
                t = t * self.grid + ((v[a] - self.min[a]) >> self.side).clamp(0, self.grid - 1);
            }
            let t = t as u32;
            tile[i] = t;
            if t != last.0 {
                if last.1 > 0 {
                    *count.entry(last.0).or_default() += last.1;
                }
                last = (t, 0);
            }
            last.1 += 1;
            if let Some(c) = self.rgb {
                b.color_bits |= u16_at(r, c) | u16_at(r, c + 2) | u16_at(r, c + 4);
            }
            let v = u16_at(r, 12);
            b.intensity_bits |= v;
            let id = u16_at(r, if q.pf < 6 { 18 } else { 20 });
            if scales.get(scale).map_or(true, |s| s.0 != id && !b.many) {
                scale = scales.iter().position(|s| s.0 == id).unwrap_or_else(|| { b.many = scales.len() == 256; if !b.many { scales.push((id, Scale::default())); } scales.len() - 1 });
            }
            scales[scale].1.add(v);
            if self.stats {
                b.stats.add(r, q.pf < 6, self.gps);
            }
            if let Some(g) = self.gps {
                if (job.at + i) % self.every == 0 {
                    let v = f64_at(r, g);
                    if v.is_finite() {
                        b.times.push(v);
                    }
                }
            }
        }
        if last.1 > 0 {
            *count.entry(last.0).or_default() += last.1;
        }
        b.scales = scales.iter().map(|(id, s)| (*id, s.pack())).collect();
        let mut keys: Vec<u32> = count.keys().copied().collect();
        keys.sort_unstable();
        let (mut place, mut s) = (HashMap::new(), 0);
        for t in keys {
            let n = count[&t];
            place.insert(t, b.runs.len());
            b.runs.push((t, s, n));
            s += n;
        }
        let mut next: Vec<usize> = b.runs.iter().map(|r| r.1 as usize).collect();
        let mut out = vec![0u8; b.n * w];
        let mut last = (OUT, 0);
        for (r, &t) in raw.chunks_exact(rl).zip(&tile) {
            if t == OUT {
                continue;
            }
            if t != last.0 {
                last = (t, place[&t]);
            }
            let p = next[last.1] * w;
            next[last.1] += 1;
            out[p..p + rl].copy_from_slice(r);
            out[p + rl] = job.file as u8;
            out[p + rl + 1] = 255;
        }
        to.write(job.at as u64 * w as u64, &out)?;
        Ok(b)
    }
}

crate::wire!(Bin { at, n, runs, lo, hi, color_bits, intensity_bits, scales, many, times, stats });
