//! Many jobs on several cores.
//!
//! As a program, every core is a thread. As WebAssembly, every core is an instance of its own, in a Worker of its own and without shared
//! memory, because pages can share memory only with special HTTP headers. All instances run the same conversion from the start and so know the
//! same things. Only the jobs of `each` are split: an instance asks the host for the next free item, and at the end every instance gets the
//! results of all. While it waits, the conversion is a suspended future (see wasm.rs and wasm/crew.mjs).
use crate::util::Res;
use crate::wire::Wire;

/// The number of this instance. Instance 0 also writes the output and the log
#[cfg(not(target_family = "wasm"))]
pub fn me() -> usize {
    0
}
#[cfg(target_family = "wasm")]
pub use crate::wasm::me;

/// Runs `job` for every item, each on the next free core, so a slow one holds up nobody. The results are in the order of the items.
/// ctx: working memory, one per thread
#[cfg(not(target_family = "wasm"))]
pub async fn each<C: Send, T: Sync, R: Send + Wire>(ctx: &mut [C], items: &[T], job: impl Fn(&mut C, &T) -> Res<R> + Sync) -> Res<Vec<R>> {
    use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
    use std::sync::Mutex;
    if let [c] = ctx {
        return items.iter().map(|q| job(c, q)).collect();
    }
    let next = AtomicUsize::new(0);
    let done: Mutex<Vec<(usize, R)>> = Mutex::new(Vec::with_capacity(items.len()));
    let failed: Mutex<Option<Box<dyn std::error::Error + Send + Sync>>> = Mutex::new(None);
    std::thread::scope(|s| {
        for c in ctx.iter_mut() {
            let (next, done, failed, job) = (&next, &done, &failed, &job);
            s.spawn(move || loop {
                let i = next.fetch_add(1, Relaxed);
                if i >= items.len() || failed.lock().unwrap().is_some() {
                    return;
                }
                match job(c, &items[i]) {
                    Ok(r) => done.lock().unwrap().push((i, r)),
                    Err(e) => *failed.lock().unwrap() = Some(e),
                }
            });
        }
    });
    if let Some(e) = failed.into_inner().unwrap() {
        return Err(e);
    }
    let mut out = done.into_inner().unwrap();
    out.sort_unstable_by_key(|r| r.0);
    Ok(out.into_iter().map(|r| r.1).collect())
}
#[cfg(target_family = "wasm")]
pub async fn each<C: Send, T: Sync, R: Send + Wire>(ctx: &mut [C], items: &[T], job: impl Fn(&mut C, &T) -> Res<R> + Sync) -> Res<Vec<R>> {
    use crate::wasm::{ask, Answer};
    let mut done = (usize::MAX, vec![]);
    loop {
        match ask(items.len(), done.0, &done.1).await {
            Answer::Item(i) => {
                done = (i, vec![]);
                job(&mut ctx[0], &items[i])?.put(&mut done.1);
            }
            Answer::Results(b) => {
                let mut from = &b[..];
                return Ok((0..items.len()).map(|_| R::get(&mut from)).collect());
            }
        }
    }
}

/// What every core has counted, added up
#[cfg(not(target_family = "wasm"))]
pub async fn sum(of: Vec<Vec<u64>>) -> Vec<u64> {
    add(of)
}
#[cfg(target_family = "wasm")]
pub async fn sum(of: Vec<Vec<u64>>) -> Vec<u64> {
    let mut b = vec![];
    add(of).put(&mut b);
    let b = crate::wasm::share(&b).await;
    let mut from = &b[..];
    let mut all = vec![];
    while !from.is_empty() {
        all.push(Vec::get(&mut from));
    }
    add(all)
}
fn add(of: Vec<Vec<u64>>) -> Vec<u64> {
    of.into_iter().reduce(|a, b| a.iter().zip(&b).map(|(a, b)| a + b).collect()).unwrap()
}
