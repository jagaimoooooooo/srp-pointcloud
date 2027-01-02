//! LAS / LAZ / COPC -> SRP 0.11 draft, with codec.c. It never holds all points: they go through files next to the output, sorted by place.
//! Until #65 a Node.js converter made the same tree and the same codes (only the deflate library differed); this is the one converter now.
use crate::codec::{self, Codec, Model};
use crate::crew::{each, me, sum};
use crate::input::{self, Input, Sort, Stats, RECORD};
use crate::node::{self, Coder, Coding, Color, Field, Region};
use crate::scan::Scanners;
use crate::tree::{self, Thin, Tile, GRID, KMAX, PER};
use crate::util::*;
use crate::{clock, layout};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Instant;

const USAGE: &str = "usage: srp-convert a.laz[,b.laz] [name=c.laz ...] out.srp
       srp-convert append city.srp survey.laz [more] [options]    adds a later survey; what is in the file stays as it is
       srp-convert verify city.srp    srp-convert restore city.srp out.las [source number]
  files joined by \",\" form one survey; every further argument is a separate layer, e.g. 2019=old.laz 2024=new.laz
  --page=N  nodes per index page (default: 1024 when this conversion makes more than 4096 nodes, else 4096)
  --no-overlap    keep overlapping strips in one tree    --box=minx,miny,maxx,maxy
  --stats         put ranges and counts per class and return number into the index
  --dump=dir  also write the records node by node: rec.bin and nodes.json
  --threads=N  CPU cores to use (default: all, at most 8). Fewer cores also need less memory";
/// points in a tile, roughly
const TILE: f64 = 60000.0;

struct Options {
    surveys: Vec<(String, Vec<String>)>,
    out: PathBuf,
    page: Option<usize>,
    overlap: bool,
    clip: Option<[f64; 4]>,
    stats: bool,
    cores: usize,
    dump: Option<PathBuf>,
    append: bool,
}
fn options(mut args: Vec<String>) -> Res<Option<Options>> {
    let append = args.first().is_some_and(|a| a == "append");
    if append {
        args.remove(0);
    }
    let mut dump = None;
    let (mut list, mut page, mut overlap, mut clip, mut stats) = (vec![], None, true, None, false);
    let mut cores = std::thread::available_parallelism().map_or(1, |n| n.get()).min(8);
    for a in args {
        let Some(o) = a.strip_prefix("--") else {
            list.push(a);
            continue;
        };
        let (k, v) = o.split_once('=').unwrap_or((o, ""));
        let bad = || format!("--{k}: \"{v}\" is not a usable value");
        match k {
            "page" => page = Some(v.parse().ok().filter(|&v| v > 0).ok_or_else(bad)?),
            "threads" => cores = v.parse().ok().filter(|&v| v > 0).ok_or_else(bad)?,
            "no-overlap" => overlap = false,
            "stats" => stats = true,
            "dump" if !v.is_empty() => dump = Some(PathBuf::from(v)),
            "box" => {
                let b: Vec<f64> = v.split(',').map(str::parse).collect::<Result<_, _>>().map_err(|_| bad())?;
                clip = Some(b.try_into().map_err(|_| bad())?);
            }
            _ => return Err(format!("unknown option --{k}\n{USAGE}").into()),
        }
    }
    if list.len() < 2 {
        return Ok(None);
    }
    if cfg!(target_family = "wasm") && (append || dump.is_some()) {
        return Err("append and --dump need the program, the WebAssembly module cannot do them".into());
    }
    let out = PathBuf::from(if append { list.remove(0) } else { list.pop().unwrap() });
    let many = list.len() > 1;
    let surveys = list.iter().enumerate().map(|(i, a)| {
        let (name, files) = match a.split_once('=') {
            Some((n, f)) if !n.is_empty() && !f.is_empty() && !n.contains(['/', '\\']) => (n.to_string(), f),
            _ => (if many { format!("layer {}", i + 1) } else { "points".into() }, a.as_str()),
        };
        (name, files.split(',').map(String::from).collect())
    }).collect();
    Ok(Some(Options { surveys, out, page, overlap, clip, stats, cores, dump, append }))
}

/// args: as on the command line, without the name of the program
pub async fn run(args: Vec<String>) -> Res<()> {
    match options(args)? {
        Some(o) => convert(o).await,
        None => Err(USAGE.into()),
    }
}

/// Side of the root cube, log2
fn cube(lo: &[i64; 3], hi: &[i64; 3]) -> u32 {
    let most = (0..3).map(|a| hi[a] - lo[a]).max().unwrap() as u64;
    (GRID + 1).max(64 - most.leading_zeros()) // 2^R > most
}

async fn convert(o: Options) -> Res<()> {
    let t0 = Instant::now();
    let log = |s: String| {
        if me() == 0 {
            println!("{:.1}s {s}", t0.elapsed().as_secs_f64());
        }
    };
    // as WebAssembly, every core is an instance of its own and runs all of this with one thread
    let threads = if cfg!(target_family = "wasm") { 1 } else { o.cores };
    codec::init();
    if o.append {
        layout::last_part(&o.out)?; // is there something to add to?
    }

    // ---------- 1. where the points are in every input
    let files: usize = o.surveys.iter().map(|s| s.1.len()).sum();
    if files > 256 {
        // the file number of a point is stored in one byte
        return Err(format!("{files} input files: one conversion takes at most 256. Merge some of them first, or add the rest with srp-convert append").into());
    }
    let mut inputs = vec![];
    for (s, (_, list)) in o.surveys.iter().enumerate() {
        for f in list {
            inputs.push(Input::open(f, s)?);
        }
    }
    let (pf, rl, scale, offset) = (inputs[0].pf, inputs[0].rl, inputs[0].scale, inputs[0].offset);
    for q in &mut inputs {
        if q.pf != pf || q.rl != rl {
            return Err(format!("{}: point format {} ({} bytes) differs from {pf} ({rl} bytes). Convert the inputs to one point format first", q.path, q.pf, q.rl).into());
        }
        q.align(scale, offset)?;
    }
    if let Some(q) = inputs.iter().find(|q| same_file(&q.path, &o.out)) {
        return Err(format!("{} is an input and the output", q.path).into());
    }
    let old = pf < 6;
    let rgb = match pf { 2 => Some(20), 3 | 5 => Some(28), 7 | 8 | 10 => Some(30), _ => None };
    let wave = match pf { 4 => Some(28), 5 => Some(34), 9 => Some(30), 10 => Some(38), _ => None };
    let gps = if !old { Some(22) } else if pf != 0 && pf != 2 { Some(20) } else { None };

    // an append adds to the file itself
    let place = if o.append { None } else { Some(Place::new(&o.out, b"LASF", "there is a LAS or LAZ file of this name. The last name is the output: give it another one, e.g. city.srp")?) };
    let temp = std::sync::Arc::new(Temp::new(place.as_ref().map_or(&o.out, |p| &p.path))?);
    #[cfg(not(target_family = "wasm"))]
    on_stop(&temp)?;
    let runs = temp.file("runs")?;

    // LAZ files without a table of chunks are unpacked first, each on one core
    let plain = temp.file("plain")?;
    let mut rolled = vec![];
    let mut base = 0;
    for (i, q) in inputs.iter().enumerate().filter(|q| q.1.rolled) {
        log(format!("{}: no usable table of LAZ chunks, unpacking it from front to back", q.path));
        rolled.push((i, base));
        base += q.count as u64 * rl as u64;
    }
    each(&mut vec![(); threads], &rolled, |_, &(i, base)| inputs[i].unroll(base, &plain)).await?;
    rolled.iter().for_each(|&(i, base)| inputs[i].unrolled(base));

    // ---------- 2. sort the records by tile: cubes of the octree grid, small enough for one core. Their grid needs the real bounds. The header
    // nearly always has them; if not, or if the points turn out to lie closely in a few places, this step runs again
    let total: usize = inputs.iter().map(|q| q.count).sum();
    let every = (total / 400_000).max(1);
    let clip = o.clip.map(|b| [0, 1, 2, 3].map(|i| round((b[i] - offset[i % 2]) / scale[i % 2])));
    let bound = |max: bool| {
        [0, 1, 2].map(|a| {
            let v = inputs.iter().map(|q| {
                let v = round(((if max { q.max } else { q.min })[a] - offset[a]) / scale[a]);
                if v.is_nan() { 0 } else { v.clamp(i32::MIN as f64, i32::MAX as f64) as i64 }
            });
            if max { v.max() } else { v.min() }.unwrap()
        })
    };
    let (mut mn, mut mx) = (bound(false), bound(true));
    if (0..3).any(|a| mx[a] < mn[a]) {
        (mn, mx) = ([0; 3], [1; 3]); // a header without bounds: the first round finds them
    }
    let mut root = cube(&mn, &mx);
    let mut deep = round((total as f64 / TILE).log2() / 2.0).clamp(0.0, 7.0) as u32;
    let jobs = input::jobs(&inputs);
    let mut idle = vec![(); threads];
    let mut round_no = 0;
    let (grid, side, mut bins, mut tiles) = loop {
        deep = deep.min(root - 1);
        let (grid, side) = (1i64 << deep, root - deep);
        let sort = Sort { inputs: &inputs, plain: &plain, rl, min: mn, side, grid, rgb, gps, every, stats: o.stats, clip };
        let bins = each(&mut idle, &jobs, |_, j| sort.bin(j, &runs)).await?;
        let mut by: HashMap<u32, Tile> = HashMap::new();
        for b in &bins {
            for &(t, at, n) in &b.runs {
                let q = by.entry(t).or_insert_with(|| Tile { t, ..Tile::default() });
                q.runs.push((b.at + at as usize, n as usize));
                q.n += n as usize;
            }
        }
        if by.is_empty() {
            return Err("no points".into());
        }
        let lo = [0, 1, 2].map(|a| bins.iter().map(|b| b.lo[a]).min().unwrap());
        let hi = [0, 1, 2].map(|a| bins.iter().map(|b| b.hi[a]).max().unwrap());
        let most = by.values().map(|q| q.n).max().unwrap() as f64;
        let same = lo == mn && hi == mx;
        (mn, mx, root) = (lo, hi, cube(&lo, &hi));
        if round_no < 2 && (!same || most > 2e6 && deep < 7.min(root - 1)) {
            let from = deep;
            while most / 4f64.powi((deep - from) as i32) > 2e6 && deep < 7 {
                deep += 1;
            }
            round_no += 1;
            continue;
        }
        let mut tiles: Vec<Tile> = by.into_values().collect();
        tiles.sort_unstable_by_key(|q| q.t);
        break (grid, side, bins, tiles);
    };
    let mut points = 0;
    for q in &mut tiles {
        q.base = points;
        points += q.n;
        let t = q.t as i64;
        (q.x, q.y, q.z) = (t % grid, t / grid % grid, t / grid / grid);
    }
    plain.delete();
    log(format!("read {points} points, LAS point format {pf}, {} tiles", tiles.len()));

    // what is in a record: XYZ and colour go to core, the rest becomes columns
    let mut fields = vec![];
    let mut add = |region, name: &str, offset, width| fields.push(Field { name: name.into(), offset, width, region });
    use Region::{Class, Cold, Style};
    add(Cold, "source", Some(if old { 18 } else { 20 }), 2);
    if inputs.len() > 1 {
        add(Cold, "file", None, 1);
    }
    let bits = |f: fn(&input::Bin) -> u16| bins.iter().fold(0, |v, b| v | f(b));
    let high = (bits(|b| b.color_bits) >> 8 > 0) as usize; // 8-bit colours sit in the lower byte
    let color = if let Some(c) = rgb {
        add(Style, "intensity", Some(12), 2);
        Color::Rgb([c + high, c + 2 + high, c + 4 + high])
    } else {
        let all = bits(|b| b.intensity_bits);
        let shift = (16 - all.leading_zeros()).saturating_sub(8);
        let exact = all & ((1 << shift) - 1) == 0;
        if !exact {
            add(Style, "intensity", Some(12), 2);
        }
        Color::Intensity { shift, exact }
    };
    add(Class, "class", Some(if old { 15 } else { 16 }), 1);
    add(Cold, "returns", Some(14), 1);
    if old {
        add(Cold, "angle", Some(16), 1);
        add(Cold, "user", Some(17), 1);
    } else {
        add(Cold, "flags", Some(15), 1);
        add(Cold, "user", Some(17), 1);
        add(Cold, "angle", Some(18), 2);
    }
    if gps.is_some() {
        add(Cold, "gps", gps, 8);
    }
    if let Some(c) = rgb {
        for (k, n) in ["red_rest", "green_rest", "blue_rest"].into_iter().enumerate() {
            add(Cold, n, Some(c + 2 * k + 1 - high), 1);
        }
        add(Cold, "color_low", None, 1);
    }
    if pf == 8 || pf == 10 {
        add(Cold, "nir", Some(36), 2);
    }
    if let Some(c) = wave {
        for (n, o, w) in [("wave_index", 0, 1), ("wave_offset", 1, 8), ("wave_size", 9, 4), ("wave_location", 13, 4), ("wave_x", 17, 4), ("wave_y", 21, 4), ("wave_z", 25, 4)] {
            add(Cold, n, Some(c + o), w);
        }
    }
    for i in 0..rl - RECORD[pf as usize] {
        add(Cold, &format!("extra_{i}"), Some(RECORD[pf as usize] + i), 1);
    }

    // ---------- 3. thinning and octree
    // 0.84: with this factor two steps per level give the same number of points per area as one point per cell of a 2^GRID grid
    let step0 = 0.84 * 2f64.powi((root - GRID) as i32) * 2f64.powf((PER - 1) as f64 / PER as f64);
    let (mut rest, mut r) = (0, step0);
    while rest < KMAX && r >= 2.0 {
        rest += 1;
        r *= std::f64::consts::FRAC_1_SQRT_2; // what is closer together than two units comes last
    }
    let overlap = o.overlap.then(|| {
        let area = (mx[0] - mn[0] + 1) as f64 * (mx[1] - mn[1] + 1) as f64;
        round((4.0 * (area / points as f64).sqrt()).log2()).min(side.min(root - 1) as f64).max(0.0) as u32
    });
    let (steps, sorted) = (temp.file("steps")?, temp.file("sorted")?);
    let thin = Thin { rl, min: mn, side, deep, root, old, overlap, r0: step0, rest: rest as u8, surveys: o.surveys.len(), survey: inputs.iter().map(|q| q.survey).collect(), runs: &runs, steps: &steps, sorted: &sorted };
    thin.run(&mut (0..threads).map(|_| Codec::default()).collect::<Vec<_>>(), &mut tiles).await?;
    log("thinned".into());
    let mut nodes = vec![];
    let trees: Vec<_> = (0..2 * o.surveys.len()).filter_map(|t| tree::plant(&tiles, t, deep, root, &mut nodes)).collect();
    drop(tiles);
    let held: usize = nodes.iter().map(|q| q.n).sum();
    if held != points {
        return Err(format!("the octree holds {held} of {points} points").into());
    }
    let about: Vec<String> = trees.iter().map(|t| format!("{}/{} {}", o.surveys[t.survey].0, if t.overlap { "overlap" } else { "primary" }, t.points)).collect();
    log(format!("octree {} nodes, {} levels, {}", nodes.len(), nodes.iter().map(|q| q.d + 1).max().unwrap(), about.join(", ")));

    // ---------- 5. the clock behind the GPS times
    let w = rl + 2;
    let mut found = clock::Clock::default();
    if let Some(at) = gps {
        let windows = clock::windows(bins.iter_mut().flat_map(|b| std::mem::take(&mut b.times)).collect(), every);
        let times = each(&mut idle, &bins, |_, b| {
            let rec = runs.read(b.at as u64 * w as u64, b.n * w)?;
            Ok(rec.chunks_exact(w).map(|r| f64_at(r, at)).filter(|&v| clock::inside(&windows, v)).collect::<Vec<f64>>())
        }).await?;
        found = clock::find(times.concat());
        log(format!("clock tick {} s, pulse periods {:?} ticks", found.unit, found.periods));
    }
    runs.delete();
    steps.delete();

    // ---------- 6. encode the nodes: first collect statistics, then code everything with one model per file
    // Inputs with a coarser step than the first one leave values out: 1 cm on a grid of 1 mm. The first one may keep to such a step in places too,
    // with another remainder. A node names them in 5 bits
    let mut coarse: Vec<(i64, i64)> = inputs.iter().flat_map(|q| (0..3).map(|a| (q.k[a].abs(), q.d[a]))).filter(|s| (2..1 << 30).contains(&s.0)).map(|(k, d)| (k, d.rem_euclid(k))).collect();
    coarse.sort_unstable_by_key(|s| (std::cmp::Reverse(s.0), s.1));
    coarse.dedup();
    let more: Vec<(i64, i64)> = coarse.iter().filter(|s| s.0 < 32).flat_map(|&(k, _)| (0..k).map(move |r| (k, r))).collect();
    for s in more {
        if !coarse.contains(&s) {
            coarse.push(s);
        }
    }
    coarse.truncate(31);
    coarse.sort_unstable_by_key(|s| (std::cmp::Reverse(s.0), s.1));
    let many = bins.iter().any(|b| b.many);
    let scan = Scanners::find(bins.iter_mut().flat_map(|b| std::mem::take(&mut b.scales)), fields.iter().any(|f| f.name == "intensity"), many);
    if scan.count() > 1 {
        log(format!("{} scanners, told apart by their intensities", scan.count()));
    }
    let coding = Coding { rl, scan, min: mn, root, color, fields, clock: found, steps: coarse };
    let mut coders: Vec<Coder> = (0..threads).map(|_| Coder::new()).collect();
    let (spill, codes) = (temp.heap("tokens", o.cores)?, temp.heap("codes", o.cores)?);
    let mut order: Vec<usize> = (0..nodes.len()).collect();
    order.sort_by_key(|&i| std::cmp::Reverse(nodes[i].n)); // large ones first: no core waits at the end
    let seen = each(&mut coders, &order, |c, &i| {
        let nd = &nodes[i];
        let mut rec = vec![0u8; nd.n * w];
        let mut o = 0;
        for &(at, n) in &nd.parts {
            sorted.read_into(at as u64 * w as u64, &mut rec[o..o + n * w])?;
            o += n * w;
        }
        c.prep(&coding, nd, &rec, &spill)
    }).await?;
    let mut coded: Vec<_> = order.iter().zip(seen).collect();
    coded.sort_unstable_by_key(|c| c.0);
    let hist = sum(coders.iter_mut().map(|c| std::mem::take(&mut c.hist)).collect()).await;
    let hist_a = sum(coders.iter_mut().map(|c| std::mem::take(&mut c.hist_a)).collect()).await;
    let (model, attrs) = (Model::new(&hist), Model::new(&hist_a));
    if let Some(dir) = &o.dump {
        dump(dir, &sorted, w, &nodes, &inputs[0], (mn, mx, root))?;
    }
    sorted.delete();
    log("modelled".into());
    let list: Vec<std::sync::Mutex<Option<node::Coded>>> = coded.into_iter().map(|c| std::sync::Mutex::new(Some(c.1))).collect();
    let coded = each(&mut coders, &list, |c, q| {
        let mut q = q.lock().unwrap().take().unwrap();
        c.code(&mut q, &model, &attrs, &spill, &codes)?;
        Ok(q)
    }).await?;
    spill.delete();
    log(format!("encoded on {} cores", o.cores));

    // ---------- 7. lay out and write
    if me() != 0 {
        return Ok(());
    }
    let names: Vec<String> = o.surveys.iter().map(|s| s.0.clone()).collect();
    let stats = o.stats.then(|| Stats::json(bins.iter().map(|b| &b.stats), old)).unwrap_or_default();
    let line = layout::Survey { inputs: &inputs, names: &names, trees: &trees, nodes: &nodes, coded: &coded, color: &coding.color, fields: &coding.fields, clock: &coding.clock, steps: &coding.steps, model: &model, attrs: &attrs, scan: &coding.scan, points, min: mn, max: mx, root, step0, page: o.page, stats: &stats }.write(&place.as_ref().map_or(o.out.clone(), |p| p.draft(&temp)), o.append, &codes)?;
    if let Some(p) = &place {
        p.finish(&temp)?;
    }
    log(line);
    Ok(())
}

/// The records in the order of the nodes, as they were in the inputs, for scripts/build_demo.py
fn dump(dir: &std::path::Path, sorted: &Store, w: usize, nodes: &[tree::Leaf], first: &Input, (min, max, root): ([i64; 3], [i64; 3], u32)) -> Res<()> {
    use std::io::Write;
    std::fs::create_dir_all(dir)?;
    let mut out = std::io::BufWriter::with_capacity(4 << 20, std::fs::File::create(dir.join("rec.bin"))?);
    for &(at, n) in nodes.iter().flat_map(|q| &q.parts) {
        for r in sorted.read(at as u64 * w as u64, n * w)?.chunks_exact(w) {
            out.write_all(&r[..w - 2])?;
        }
    }
    out.flush()?;
    let list: Vec<String> = nodes.iter().map(|q| format!("[0,{},{},{},{},{},{}]", q.d, q.x, q.y, q.z, q.n, q.mask)).collect();
    let three = |v: [f64; 3]| v.map(js).join(",");
    let json = format!(r#"{{"root":[{}],"max":[{}],"R":{root},"scale":[{}],"offset":[{}],"nodes":[{}]}}"#, min.map(|v| v.to_string()).join(","), max.map(|v| v.to_string()).join(","), three(first.scale), three(first.offset), list.join(","));
    Ok(std::fs::write(dir.join("nodes.json"), json)?)
}

pub(crate) fn same_file(a: &str, b: &std::path::Path) -> bool {
    matches!((std::fs::canonicalize(a), std::fs::canonicalize(b)), (Ok(a), Ok(b)) if a == b)
}
