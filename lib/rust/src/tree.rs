//! Steps 3 and 4: thinning by distance, tile by tile, and the octree that comes out of it. Every point lives in exactly one node.
//! Step k takes the points that keep a distance of step0 * 2^(-k/2) to everything taken before.
use crate::codec::{Codec, P3, PS};
use crate::crew::chain;
use crate::util::*;
use std::collections::HashMap;
use std::sync::OnceLock;

/// steps per level, grid cells per node side (log2), most steps, points in a leaf, points a child needs
pub const PER: usize = 2;
pub const GRID: u32 = 7;
pub const KMAX: usize = 62;
const LEAF: usize = 20000;
const TINY: usize = 1000;
const COARSE: usize = 8;

/// A chosen point close to the side of a tile, for the tiles next to it
type Edge = Vec<PS>;
/// What a round leaves of a tile: the edges of its trees, and after the last round the trees
type Done = (Vec<(usize, Edge)>, Vec<Part>);

#[derive(Default)]
pub struct Tile {
    pub t: u32,
    pub x: i64,
    pub y: i64,
    pub z: i64,
    pub n: usize,
    /// first record in the sorted file
    pub base: usize,
    /// (first record, records) in the file of runs
    pub runs: Vec<(usize, usize)>,
    pub trees: Vec<Part>,
}
/// The points of one tree in one tile
#[derive(Default)]
pub struct Part {
    tree: usize,
    m: usize,
    at: usize,
    hist: Vec<usize>,
    nodes: Vec<Sub>,
}
/// A node inside a tile
struct Sub {
    d: u32,
    x: i64,
    y: i64,
    z: i64,
    mask: u8,
    n: usize,
    at: usize,
    kids: Vec<usize>,
}

pub struct Thin<'a> {
    pub rl: usize,
    pub min: [i64; 3],
    /// log2 of the side of a tile, level of the octree at which a node is one tile
    pub side: u32,
    pub deep: u32,
    /// log2 of the side of the root
    pub root: u32,
    pub old: bool,
    /// log2 of the cubes in which one strip is chosen; none = keep strips together
    pub overlap: Option<u32>,
    pub r0: f64,
    /// the step of the points that are left at the end
    pub rest: u8,
    pub surveys: usize,
    /// input file -> survey
    pub survey: Vec<usize>,
    pub runs: &'a Store,
    pub steps: &'a Store,
    pub sorted: &'a Store,
}

struct Thinned {
    tree: usize,
    from: usize,
    edge: Edge,
    step: Vec<u8>,
    /// visiting order, and the record of every point
    order: Vec<u32>,
    mine: Vec<u32>,
}

/// Writes a tile piece by piece
struct Out<'a> {
    to: &'a Store,
    at: u64,
    b: Vec<u8>,
}
impl Out<'_> {
    const FULL: usize = 1 << 20;
    /// if there are more than `over` bytes
    fn write(&mut self, over: usize) -> Res<()> {
        if self.b.len() > over {
            self.to.write(self.at, &self.b)?;
            self.at += self.b.len() as u64;
            self.b.clear();
        }
        Ok(())
    }
}

impl Thin<'_> {
    fn load(&self, q: &Tile) -> Res<Vec<u8>> {
        let w = self.rl + 2;
        let mut b = vec![0u8; q.n * w];
        let mut o = 0;
        for &(at, n) in &q.runs {
            self.runs.read_into(at as u64 * w as u64, &mut b[o..o + n * w])?;
            o += n * w;
        }
        Ok(b)
    }
    /// Overlap: in every small cube of a survey one strip is primary - the densest, or among strips of similar density the one seen most
    /// from above. The other points move to a second tree; nothing is dropped. 1: this one moves
    fn split(&self, b: &[u8], n: usize) -> Vec<u8> {
        let (rl, w) = (self.rl, self.rl + 2);
        let Some(j) = self.overlap else { return vec![0; n] };
        let (src, ang) = if self.old { (18, 16) } else { (20, 18) };
        struct Strip {
            cell: u32,
            n: u32,
            angles: f64,
            moved: bool,
        }
        type Key = ((u32, u32, u32, u8), u32);
        let (mut strips, mut ids, mut cells): (Vec<Strip>, HashMap<Key, u32, Quick>, HashMap<_, u32, Quick>) = (vec![], HashMap::default(), HashMap::default());
        let mut of = vec![0u32; n];
        let mut last: (Key, u32) = (((0, 0, 0, 0), u32::MAX), 0);
        for i in 0..n {
            let r = &b[i * w..(i + 1) * w];
            let c = |a: usize| ((i32_at(r, 4 * a) as i64 - self.min[a]) as u32).checked_shr(j).unwrap_or(0);
            let key = ((c(0), c(1), c(2), self.survey[r[rl] as usize] as u8), (r[rl] as u32) << 16 | u16_at(r, src) as u32);
            if key != last.0 {
                let id = *ids.entry(key).or_insert_with(|| {
                    let next = cells.len() as u32;
                    strips.push(Strip { cell: *cells.entry(key.0).or_insert(next), n: 0, angles: 0.0, moved: true });
                    strips.len() as u32 - 1
                });
                last = (key, id);
            }
            of[i] = last.1;
            let s = &mut strips[last.1 as usize];
            s.n += 1;
            s.angles += if self.old { (r[ang] as i8 as f64 / 0.006).abs() } else { (u16_at(r, ang) as i16 as f64).abs() };
        }
        // by cell: most points in a strip, lowest angle and its strip
        let mut best = vec![(0u32, f64::INFINITY, 0usize); cells.len()];
        strips.iter().for_each(|s| best[s.cell as usize].0 = best[s.cell as usize].0.max(s.n));
        for (i, s) in strips.iter().enumerate() {
            let (c, a) = (&mut best[s.cell as usize], s.angles / s.n as f64);
            if s.n as u64 * 2 >= c.0 as u64 && a < c.1 {
                (c.1, c.2) = (a, i);
            }
        }
        best.iter().for_each(|c| strips[c.2].moved = false);
        of.iter().map(|&i| strips[i as usize].moved as u8).collect()
    }
    fn thin(&self, codec: &mut Codec, q: &Tile, near: &[Edge], k0: usize, k1: usize) -> Res<(Vec<u8>, Vec<Thinned>)> {
        let (w, side) = (self.rl + 2, 1i64 << self.side);
        let b = self.load(q)?;
        // the first round leaves for every record if it moved, then the steps, tree by tree
        let (moved, state) = if k0 > 0 {
            let mut moved = self.steps.read(2 * q.base as u64, 2 * q.n)?;
            let state = moved.split_off(q.n);
            (moved, state)
        } else {
            (self.split(&b, q.n), vec![])
        };
        let tree: Vec<u16> = moved.iter().enumerate().map(|(i, &o)| 2 * self.survey[b[i * w + self.rl] as usize] as u16 + o as u16).collect();
        let corner = [q.x * side, q.y * side, q.z * side];
        let mut lists = vec![];
        for tr in 0..2 * self.surveys {
            let mine: Vec<u32> = (0..q.n as u32).filter(|&i| tree[i as usize] == tr as u16).collect();
            if !mine.is_empty() {
                let at = |i: u32, a: usize| (i32_at(&b, i as usize * w + 4 * a) as i64 - self.min[a]) as i32;
                let v: Vec<P3> = mine.iter().map(|&i| P3 { x: at(i, 0), y: at(i, 1), z: at(i, 2) }).collect();
                lists.push((tr, mine, v));
            }
        }
        drop((b, tree));
        let (mut parts, mut from) = (vec![], 0);
        for (tr, mine, v) in lists {
            let m = mine.len();
            let (mut bits, mut cells) = (0, 1);
            while bits < 7 && bits < self.side && m > 512 * cells {
                cells *= 4;
                bits += 1;
            }
            let order = codec.order_tile(&v, self.side - bits, bits);
            let p: Vec<P3> = order.iter().map(|&j| v[j as usize]).collect();
            drop(v);
            let mut step = if k0 > 0 { state[from..from + m].to_vec() } else { vec![255; m] };
            codec.thin_tile(&p, &mut step, &near[tr], corner, side, self.r0, k0, k1);
            // what the tiles around must know: the points taken so far that may be too close to theirs
            let lim = if k0 > 0 { self.r0 * 2f64.powf(-(k0 as f64) / 2.0) + 1.0 } else { self.r0 + 1.0 };
            let side = side as f64;
            let edge = p.iter().zip(&step).filter(|(p, &s)| {
                let close = |v: i32, c: i64| { let v = (v as i64 - c) as f64; v < lim || v > side - lim };
                s != 255 && (close(p.x, corner[0]) || close(p.y, corner[1]) || close(p.z, corner[2]))
            }).map(|(p, &s)| PS { x: p.x, y: p.y, z: p.z, st: s as i32 }).collect();
            parts.push(Thinned { tree: tr, from, edge, step, order, mine });
            from += m;
        }
        Ok((moved, parts))
    }
    /// The first steps of a tile
    fn coarse(&self, codec: &mut Codec, q: &Tile, near: &[Edge]) -> Res<Done> {
        let (mut state, parts) = self.thin(codec, q, near, 0, COARSE)?;
        parts.iter().for_each(|p| state.extend_from_slice(&p.step));
        self.steps.write(2 * q.base as u64, &state)?;
        Ok((parts.into_iter().map(|p| (p.tree, p.edge)).collect(), vec![]))
    }
    /// The other steps, then the part of the octree inside the tile. The records are written again: first those that belong to larger nodes, by
    /// step, then node by node. After that every node is one piece of the file, or a few pieces for a node larger than a tile
    fn fine(&self, codec: &mut Codec, q: &Tile, near: &[Edge]) -> Res<Done> {
        let (rl, w, up) = (self.rl, self.rl + 2, PER * self.deep as usize);
        let (_, parts) = self.thin(codec, q, near, COARSE, KMAX)?;
        let b = self.load(q)?; // not kept while thinning: it is most of the memory
        let mut out = Out { to: self.sorted, at: q.base as u64 * w as u64, b: Vec::with_capacity(Out::FULL + w) };
        let (mut edges, mut trees) = (vec![], vec![]);
        for Thinned { tree, from, edge, step: s, order, mine } in parts {
            let m = mine.len();
            let (mut step, mut hist) = (vec![0u8; m], vec![0usize; 64]);
            for (&j, &s) in order.iter().zip(&s) {
                let k = if s == 255 { self.rest } else { s };
                step[j as usize] = k;
                hist[k as usize] += 1;
            }
            drop((order, s));
            let mut put = |j: u32| {
                let i = mine[j as usize] as usize * w;
                out.b.extend_from_slice(&b[i..i + rl + 1]);
                out.b.push(step[j as usize]);
                out.write(Out::FULL)
            };
            let mut big: Vec<u32> = (0..m as u32).filter(|&j| (step[j as usize] as usize) < up).collect();
            big.sort_by_key(|&j| step[j as usize]);
            big.iter().try_for_each(|&j| put(j))?;
            let rest: Vec<u32> = (0..m as u32).filter(|&j| step[j as usize] as usize >= up).collect();
            let (mut nodes, mut recs) = (vec![], vec![]);
            if !rest.is_empty() {
                let at = |j: u32, a: usize| i32_at(&b, mine[j as usize] as usize * w + 4 * a) as i64 - self.min[a];
                self.build(&at, &step, (self.deep, q.x, q.y, q.z), rest, &mut nodes, &mut recs);
            }
            let mut place = q.base + from + big.len();
            for (nd, rec) in nodes.iter_mut().zip(&recs) {
                nd.at = place;
                place += rec.len();
                rec.iter().try_for_each(|&j| put(j))?;
            }
            edges.push((tree, edge));
            trees.push(Part { tree, m, at: q.base + from, hist, nodes });
        }
        out.write(0)?;
        Ok((edges, trees))
    }
    fn build(&self, at: &impl Fn(u32, usize) -> i64, step: &[u8], (d, x, y, z): (u32, i64, i64, i64), idx: Vec<u32>, nodes: &mut Vec<Sub>, recs: &mut Vec<Vec<u32>>) -> usize {
        let me = nodes.len();
        nodes.push(Sub { d, x, y, z, mask: 0, n: 0, at: 0, kids: vec![] });
        recs.push(vec![]);
        let mut own = idx;
        if own.len() > LEAF && d + GRID < self.root {
            let (s, top) = (self.root - d - 1, PER * (d as usize + 1));
            let o = [x << (s + 1), y << (s + 1), z << (s + 1)];
            let mut c = [0usize; 9];
            let oct: Vec<u8> = own.iter().map(|&j| {
                let v = if step[j as usize] as usize >= top { (0..3).fold(0, |v, a| v | (((at(j, a) - o[a]) >> s & 1) as usize) << a) } else { 8 };
                c[v] += 1;
                v as u8
            }).collect();
            let mut part: [Vec<u32>; 9] = Default::default();
            for (&j, &v) in own.iter().zip(&oct) {
                part[if c[v as usize] < TINY { 8 } else { v as usize }].push(j);
            }
            own = std::mem::take(&mut part[8]);
            for (k, list) in part.into_iter().enumerate() {
                if !list.is_empty() {
                    nodes[me].mask |= 1 << k;
                    let k = k as i64;
                    let kid = self.build(at, step, (d + 1, x * 2 + (k & 1), y * 2 + (k >> 1 & 1), z * 2 + (k >> 2)), list, nodes, recs);
                    nodes[me].kids.push(kid);
                }
            }
        }
        nodes[me].n = own.len();
        recs[me] = own;
        me
    }
    /// All tiles: the coarse steps of every tile, then the rest. Tiles that touch never run at the same time: they have 8 colors, and a tile comes
    /// after those around it of a lower color. The other steps of a tile begin when all tiles around it have the coarse ones
    pub async fn run(&self, ctx: &mut [Codec], tiles: &mut [Tile]) -> Res<()> {
        let color = |q: &Tile| q.x & 1 | (q.y & 1) << 1 | (q.z & 1) << 2;
        let mut order: Vec<usize> = (0..tiles.len()).collect();
        order.sort_by_key(|&i| color(&tiles[i]));
        let (all, n): (&[Tile], usize) = (tiles, tiles.len());
        let by: HashMap<(i64, i64, i64), usize> = order.iter().enumerate().map(|(k, &i)| { let q = &all[i]; ((q.x, q.y, q.z), k) }).collect();
        let around: Vec<Vec<usize>> = order.iter().map(|&i| { let q = &all[i]; (0..27).filter(|&d| d != 13).filter_map(|d| by.get(&(q.x + d % 3 - 1, q.y + d / 3 % 3 - 1, q.z + d / 9 - 1)).copied()).collect() }).collect();
        // jobs: the coarse steps in the order of the colors, then the others. A tile looks at the newest edges of those around it
        let edges: Vec<Vec<usize>> = (0..2 * n).map(|j| { let k = j % n; around[k].iter().filter_map(|&o| if o < k { Some(j - k + o) } else if j >= n { Some(o) } else { None }).collect() }).collect();
        let needs: Vec<Vec<usize>> = edges.iter().enumerate().map(|(j, e)| if j < n { e.clone() } else { around[j - n].iter().copied().chain([j - n]).chain(e.iter().copied().filter(|&o| o >= n)).collect() }).collect();
        let size: Vec<usize> = (0..2 * n).map(|j| all[order[j % n]].n).collect();
        let done = chain(ctx, &size, &needs, |codec, j, done: &[OnceLock<Done>]| {
            let mut near = vec![Edge::new(); 2 * self.surveys];
            for (tr, e) in edges[j].iter().flat_map(|&o| &done[o].get().unwrap().0) {
                near[*tr].extend_from_slice(e);
            }
            let q = &all[order[j % n]];
            if j < n { self.coarse(codec, q, &near) } else { self.fine(codec, q, &near) }
        }).await?;
        for (&i, (_, trees)) in order.iter().zip(done.into_iter().skip(n)) {
            tiles[i].trees = trees;
        }
        Ok(())
    }
}

/// A node of the whole octree: its records are the pieces (first record, records) of the sorted file
pub struct Leaf {
    pub d: u32,
    pub x: i64,
    pub y: i64,
    pub z: i64,
    pub mask: u8,
    pub n: usize,
    pub parts: Vec<(usize, usize)>,
    pub kids: Vec<usize>,
}
pub struct Tree {
    pub survey: usize,
    pub overlap: bool,
    pub points: usize,
    /// first node, nodes; level by level
    pub first: usize,
    pub count: usize,
}

type Own<'a> = (&'a Part, &'a Tile);

/// Joins the tiles to one octree. Nodes larger than a tile are put together here, from the numbers of points per step in every tile. A node keeps
/// the steps of its level. Dense places go deeper; a node with few points left keeps all remaining steps. The nodes are added to `out` level by level
pub fn plant(tiles: &[Tile], tree: usize, deep: u32, root: u32, out: &mut Vec<Leaf>) -> Option<Tree> {
    let own: Vec<Own> = tiles.iter().flat_map(|q| q.trees.iter().filter(|p| p.tree == tree).map(move |p| (p, q))).collect();
    if own.is_empty() {
        return None;
    }
    let points = own.iter().map(|p| p.0.m).sum();
    let mut all: Vec<Leaf> = vec![];
    grow(0, (0, 0, 0), &own, deep, root, &mut all);
    let first = out.len();
    let mut level = vec![0usize];
    let mut slots: Vec<Option<Leaf>> = all.into_iter().map(Some).collect();
    let mut next = first + 1;
    while !level.is_empty() {
        let mut below = vec![];
        for i in level {
            let mut nd = slots[i].take().unwrap();
            for k in &mut nd.kids {
                below.push(*k);
                *k = next;
                next += 1;
            }
            out.push(nd);
        }
        level = below;
    }
    Some(Tree { survey: tree >> 1, overlap: tree & 1 == 1, points, first, count: out.len() - first })
}

fn up_to(p: &Part, k: usize) -> usize {
    p.hist[..k].iter().sum()
}
fn grow(d: u32, (x, y, z): (i64, i64, i64), ps: &[Own], deep: u32, root: u32, all: &mut Vec<Leaf>) -> usize {
    let me = all.len();
    if d == deep {
        for s in &ps[0].0.nodes {
            all.push(Leaf { d: s.d, x: s.x, y: s.y, z: s.z, mask: s.mask, n: s.n, parts: vec![(s.at, s.n)], kids: s.kids.iter().map(|k| me + k).collect() });
        }
        return me;
    }
    let (low, top) = (PER * d as usize, PER * (d as usize + 1));
    all.push(Leaf { d, x, y, z, mask: 0, n: 0, parts: vec![], kids: vec![] });
    let mut node = Leaf { d, x, y, z, mask: 0, n: 0, parts: vec![], kids: vec![] };
    let take = |node: &mut Leaf, p: &Part, a: usize, b: usize| {
        if b > a {
            node.parts.push((p.at + a, b - a));
            node.n += b - a;
        }
    };
    if ps.iter().map(|p| p.0.m - up_to(p.0, low)).sum::<usize>() <= LEAF || d + GRID >= root {
        for (p, _) in ps {
            take(&mut node, p, up_to(p, low), p.m);
        }
    } else {
        let s = deep - d - 1;
        for q in 0..8i64 {
            let l: Vec<Own> = ps.iter().copied().filter(|(_, t)| (t.x >> s & 1) | (t.y >> s & 1) << 1 | (t.z >> s & 1) << 2 == q).collect();
            let down = l.iter().map(|p| p.0.m - up_to(p.0, top)).sum::<usize>() >= TINY;
            for (p, _) in &l {
                take(&mut node, p, up_to(p, low), if down { up_to(p, top) } else { p.m });
            }
            if down {
                node.mask |= 1 << q;
                let l: Vec<Own> = l.into_iter().filter(|(p, _)| p.m > up_to(p, top) || d + 1 < deep).collect();
                node.kids.push(grow(d + 1, (x * 2 + (q & 1), y * 2 + (q >> 1 & 1), z * 2 + (q >> 2)), &l, deep, root, all));
            }
        }
    }
    all[me] = node;
    me
}

crate::wire!(PS { x, y, z, st });
crate::wire!(Sub { d, x, y, z, mask, n, at, kids });
crate::wire!(Part { tree, m, at, hist, nodes });
