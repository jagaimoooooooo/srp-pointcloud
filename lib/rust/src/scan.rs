//! Which scanner measured a point. Files do not say so, but every scanner has its own scale of intensities: sources (flight lines) whose intensities
//! are spread alike are taken for one scanner. A wrong guess costs bytes, nothing else: the points keep their source and their intensity as they are.
use crate::codec::GROUPS;
use std::collections::BTreeMap;

/// bits a point must cost more in a common histogram, before two sources are kept apart
const APART: f64 = 0.5;
const CLASSES: usize = 68;

/// Intensities of some points: which values there are, and roughly how often
pub struct Scale {
    seen: Vec<u64>,
    hist: Vec<u64>,
}
impl Default for Scale {
    fn default() -> Scale {
        Scale { seen: vec![0; 1024], hist: vec![0; CLASSES] }
    }
}
impl Scale {
    /// four classes per power of two
    pub fn add(&mut self, v: u16) {
        self.seen[v as usize >> 6] |= 1 << (v & 63);
        let w = 16 - v.leading_zeros() as usize;
        self.hist[if w < 3 { v as usize } else { w << 2 | (v as usize >> (w - 3) & 3) }] += 1;
    }
    fn join(&mut self, o: &Scale) {
        self.seen.iter_mut().zip(&o.seen).for_each(|(a, b)| *a |= b);
        self.hist.iter_mut().zip(&o.hist).for_each(|(a, b)| *a += b);
    }
    /// The same without the empty places: every job keeps one per source until all points are read
    pub fn pack(&self) -> Packed {
        let (at, seen) = self.seen.iter().enumerate().filter(|w| *w.1 > 0).map(|(i, &w)| (i as u16, w)).unzip();
        Packed { at, seen, hist: self.hist.iter().map(|&n| n as u32).collect() }
    }
    fn unpack(&mut self, p: &Packed) {
        p.at.iter().zip(&p.seen).for_each(|(&i, w)| self.seen[i as usize] |= w);
        self.hist.iter_mut().zip(&p.hist).for_each(|(a, &b)| *a += b as u64);
    }
    fn n(&self) -> u64 {
        self.hist.iter().sum()
    }
    /// what both cost together and not apart, in bits per point of the smaller one
    fn apart(&self, o: &Scale) -> f64 {
        let size = |h: &mut dyn Iterator<Item = u64>, n: u64| h.filter(|&v| v > 0).map(|v| v as f64 * (n as f64 / v as f64).log2()).sum::<f64>();
        let (a, b) = (self.n(), o.n());
        let both = size(&mut self.hist.iter().zip(&o.hist).map(|(x, y)| x + y), a + b);
        (both - size(&mut self.hist.iter().copied(), a) - size(&mut o.hist.iter().copied(), b)) / a.min(b) as f64
    }
}

/// A Scale of one job
pub struct Packed {
    at: Vec<u16>,
    seen: Vec<u64>,
    hist: Vec<u32>,
}
crate::wire!(Packed { at, seen, hist });

/// The scanners of a file
pub struct Scanners {
    /// by source
    of: Vec<u8>,
    /// the intensities each scanner gives, rising
    pub values: Vec<Vec<u16>>,
    /// number of every intensity in that list
    rank: Vec<Vec<u16>>,
}
impl Scanners {
    /// intensity: is there a column of it? Without one all points count as one scanner. one: take them for one in any case
    pub fn find(parts: impl Iterator<Item = (u16, Packed)>, intensity: bool, one: bool) -> Scanners {
        let mut of = vec![0; 1 << 16];
        if !intensity {
            return Scanners { of, values: vec![], rank: vec![] };
        }
        let mut by: BTreeMap<u16, Scale> = BTreeMap::new();
        for (id, s) in parts {
            by.entry(id).or_default().unpack(&s);
        }
        let all: u64 = by.values().map(Scale::n).sum();
        let mut list: Vec<(u16, Scale)> = by.into_iter().collect();
        list.sort_by_key(|s| std::cmp::Reverse(s.1.n())); // stable: equal ones by source
        let mut sets: Vec<(Vec<u16>, Scale)> = vec![];
        for (id, s) in list {
            let near = sets.iter().map(|t| t.1.apart(&s)).enumerate().min_by(|a, b| a.1.total_cmp(&b.1));
            match near {
                // a few odd points are not worth a scanner of their own
                Some((i, v)) if one || v < APART || s.n() * 100 < all || sets.len() == GROUPS => {
                    sets[i].0.push(id);
                    sets[i].1.join(&s);
                }
                _ => sets.push((vec![id], s)),
            }
        }
        let (mut values, mut rank) = (vec![], vec![]);
        for (g, (ids, s)) in sets.iter().enumerate() {
            ids.iter().for_each(|&id| of[id as usize] = g as u8);
            let list: Vec<u16> = (0..=u16::MAX).filter(|&v| s.seen[v as usize >> 6] >> (v & 63) & 1 > 0).collect();
            let mut r = vec![0; 1 << 16];
            list.iter().enumerate().for_each(|(i, &v)| r[v as usize] = i as u16);
            values.push(list);
            rank.push(r);
        }
        Scanners { of, values, rank }
    }
    pub fn count(&self) -> usize {
        self.values.len().max(1)
    }
    pub fn of(&self, source: u16) -> u8 {
        self.of[source as usize]
    }
    pub fn rank(&self, g: u8, intensity: u16) -> u16 {
        self.rank[g as usize][intensity as usize]
    }
    /// What follows the frequencies of the attribute model. See setAttributeModel in format.mjs
    pub fn words(&self) -> Vec<u16> {
        let mut out = vec![self.values.len() as u16];
        for l in &self.values {
            out.push((l.len() - 1) as u16);
            let mut last = 0;
            out.extend(l.iter().map(|&v| { let d = v - last; last = v; d }));
        }
        out
    }
    /// The lists of values from such words
    pub fn read(w: &[u16]) -> Option<Vec<Vec<u16>>> {
        let (groups, mut o) = (*w.first()? as usize, 1);
        if groups > GROUPS {
            return None;
        }
        (0..groups).map(|_| {
            let n = *w.get(o)? as usize + 1;
            let l = w.get(o + 1..o + 1 + n)?;
            o += 1 + n;
            let mut x = 0u16;
            Some(l.iter().map(|d| { x = x.wrapping_add(*d); x }).collect())
        }).collect()
    }
}
