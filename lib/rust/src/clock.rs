//! The clock behind the GPS times: most scanners count time in fixed ticks and fire at a fixed rate. Times are then whole numbers of ticks
//! (plus at most a rounding error, which is stored too), and gaps are whole numbers of pulse periods.
use crate::util::round;
use std::collections::HashMap;
use std::f64::consts::PI;

const WINDOWS: usize = 200;

#[derive(Default, Clone, Debug)]
pub struct Clock {
    /// seconds, 0 = none found
    pub unit: f64,
    /// in ticks, or in steps of the last bit without a tick
    pub periods: Vec<f64>,
}

/// Short windows spread over the whole survey show the clock as well as all times together. `some`: the time of every nth point
pub fn windows(mut some: Vec<f64>, every: usize) -> Vec<(f64, f64)> {
    some.sort_unstable_by(f64::total_cmp);
    let (wide, m) = (((2500.0 / every as f64).ceil() as usize).max(2), some.len());
    let mut out = vec![];
    if m > 2 * WINDOWS * wide {
        for i in 0..WINDOWS {
            let a = i * (m - wide) / WINDOWS;
            if some[a] < some[a + wide] {
                out.push((some[a], some[a + wide]));
            }
        }
    }
    if out.is_empty() {
        out.push((f64::NEG_INFINITY, f64::INFINITY));
    }
    out
}

/// Whether a time lies in one of the windows (rising, not overlapping: the first one that ends after it decides)
pub fn inside(w: &[(f64, f64)], v: f64) -> bool {
    let a = w.partition_point(|q| !(q.1 > v));
    a < w.len() && v >= w[a].0
}

fn floor_log2(v: f64) -> i32 {
    v.log2().floor() as i32
}
/// Size of the last bit of a number
pub fn last_bit(v: f64) -> f64 {
    2f64.powi(floor_log2(v.abs()) - 52)
}
fn multiples(g: &[f64], p: f64) -> f64 {
    let ok = g.iter().filter(|&&v| { let k = round(v / p); k > 0.0 && (v - k * p).abs() < 0.05 * p }).count();
    ok as f64 / g.len() as f64
}

/// `t`: all times inside the windows
pub fn find(mut t: Vec<f64>) -> Clock {
    let none = Clock::default();
    t.sort_unstable_by(f64::total_cmp);
    let w = t.len();
    let gaps: Vec<f64> = t.windows(2).filter(|p| p[0] != p[1]).map(|p| p[1] - p[0]).collect();
    if gaps.len() <= 1000 {
        return none;
    }
    let ulp = last_bit(t[0].abs().max(t[w - 1].abs()));
    let pick: Vec<f64> = (0..4000).map(|i| gaps[i * gaps.len() / 4000]).collect();
    let mut small = pick.clone();
    small.sort_unstable_by(f64::total_cmp);
    small.truncate(3000);
    let near: Vec<f64> = small.iter().copied().filter(|&g| g < 1e6 * small[1500]).collect();
    // u is good if nearly all gaps are whole multiples of it; it is sharpened step by step on longer gaps
    let sharpen = |mut u: f64| {
        let (mut sx, mut sk) = (0.0, 0.0);
        for &g in &near {
            let k = round(g / u);
            if k != 0.0 && (g / u - k).abs() < 0.2 {
                sx += g * k;
                sk += k * k;
                u = sx / sk;
            }
        }
        u
    };
    let fits = |u: f64| {
        let (mut a, mut b) = (0.0, 0.0);
        for &g in &near {
            if g > u * 0.8 {
                let p = 2.0 * PI * (g / u);
                a += p.cos();
                b += p.sin();
            }
        }
        f64::hypot(a, b) / near.len() as f64
    };
    let mut cand = vec![];
    // the most frequent differences between gaps, in the order in which they first turn up
    let (mut diff, mut at): (Vec<(f64, u32)>, HashMap<u64, usize>) = (vec![], HashMap::new());
    for i in 0..near.len() {
        for s in [1, 7, 61, 509] {
            let d = round((pick[i] - pick[(i + s) % pick.len()]).abs() / ulp);
            if d > 8.0 {
                let k = round(d / 2.0);
                let p = *at.entry(k.to_bits()).or_insert_with(|| { diff.push((k, 0)); diff.len() - 1 });
                diff[p].1 += 1;
            }
        }
    }
    diff.sort_by(|a, b| b.1.cmp(&a.1));
    for &(k, _) in diff.iter().take(60) {
        for e in [-1.0, -0.5, 0.0, 0.5, 1.0] {
            cand.push(sharpen((2.0 * k + e) * ulp));
        }
    }
    for e in [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3] {
        cand.extend([1.0, 2.0, 5.0].map(|m| m * e));
    }
    // pulse periods: the usual gap in many short stretches, sharpened on multiples of it, similar ones joined
    let mut found = vec![];
    for s in 0..200 {
        let a = s * gaps.len().saturating_sub(400) / 200;
        let g = &gaps[a..(a + 400).min(gaps.len())];
        let mut m = g.to_vec();
        m.sort_by(f64::total_cmp);
        let mut p = m[g.len() >> 1];
        for lim in [1.5, 5.0, 20.0, 60.0] {
            let (mut x, mut y) = (0.0, 0.0);
            for &v in g {
                let k = round(v / p);
                if k > 0.0 && k < lim && (v / p - k).abs() < 0.15 {
                    x += v * k;
                    y += k * k;
                }
            }
            if y > 0.0 {
                p = x / y;
            }
        }
        if multiples(g, p) > 0.6 && p > 4.0 * ulp {
            found.push(p);
        }
    }
    found.sort_by(f64::total_cmp);
    let mut groups: Vec<Vec<f64>> = vec![];
    for p in found {
        match groups.last_mut() {
            Some(g) if p / g[g.len() - 1] < 1.003 => g.push(p),
            _ => groups.push(vec![p]),
        }
    }
    groups.retain(|g| g.len() > 1);
    groups.sort_by(|a, b| b.len().cmp(&a.len()));
    let periods: Vec<f64> = groups.iter().take(12).map(|g| g[g.len() >> 1]).collect();
    // what a gap costs with tick u: the rest after whole pulses, in ticks, plus the rounding error, in units of the last bit
    t.dedup();
    t.truncate(2_000_000);
    let spans: Vec<f64> = (0..6000).map(|i| { let s = 1 + i % 24; let a = i * (t.len() - s) / 6000; t[a + s] - t[a] }).filter(|&g| g < 200.0 * small[1500]).collect();
    let size = |v: f64| (1.0 + 2.0 * v.abs()).log2();
    let cost = |u: f64| {
        let mut r = 0.0;
        for &g in &spans {
            let k = round(g / u);
            let mut e = size(k);
            for &p in &periods {
                e = e.min(2.0 + size(k - round(round(g / p).max(1.0) * p / u)));
            }
            r += e + if u > ulp { size((g - k * u) / ulp) } else { 0.0 };
        }
        r / spans.len() as f64
    };
    let (mut best, mut low) = (0.0, cost(ulp) - 0.5);
    for u in cand {
        if u > 16.0 * ulp && fits(u) > 0.8 {
            let v = cost(u);
            if v < low {
                (low, best) = (v, u);
            }
        }
    }
    let step = if best > 0.0 { best } else { ulp };
    Clock { unit: best, periods: periods.iter().map(|p| p / step).collect() }
}
