//! Many jobs on several cores.
//!
//! As a program, every core is a thread. As WebAssembly, every core is an instance of its own, in a Worker of its own and without shared
//! memory, because pages can share memory only with special HTTP headers. All instances run the same conversion from the start and so know the
//! same things. Only the jobs of `each` are split: an instance asks the host for the next free item, and at the end every instance gets the
//! results of all. While it waits, the conversion is a suspended future (see wasm.rs and wasm/crew.mjs).
use crate::util::Res;
use crate::wire::Wire;
use std::sync::OnceLock;

/// The number of this instance. Instance 0 also writes the output and the log
#[cfg(not(target_family = "wasm"))]
pub fn me() -> usize {
    0
}
#[cfg(target_family = "wasm")]
pub use crate::wasm::me;

/// CPU cores to use if nobody says how many
pub fn cores() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get()).min(8)
}
/// The result of work that never waits outside of a job: with threads the first poll goes through to the end
pub fn now<T>(work: impl std::future::Future<Output = T>) -> T {
    use std::task::{Context, Poll, Waker};
    match std::pin::pin!(work).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(v) => v,
        Poll::Pending => unreachable!(),
    }
}

/// Runs `work` on this thread and on up to `most` - 1 more, one for every other ctx. If the system gives fewer threads, those that are there do it all
#[cfg(not(target_family = "wasm"))]
fn crowd<C: Send>(ctx: &mut [C], most: usize, work: impl Fn(&mut C) + Sync) {
    let Some((own, others)) = ctx.split_first_mut() else { return };
    std::thread::scope(|s| {
        for c in others.iter_mut().take(most.saturating_sub(1)) {
            let work = &work;
            if std::thread::Builder::new().spawn_scoped(s, move || work(c)).is_err() {
                break;
            }
        }
        work(own);
    });
}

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
    crowd(ctx, items.len(), |c| {
        loop {
            let i = next.fetch_add(1, Relaxed);
            if i >= items.len() || failed.lock().unwrap().is_some() {
                return;
            }
            match job(c, &items[i]) {
                Ok(r) => done.lock().unwrap().push((i, r)),
                Err(e) => *failed.lock().unwrap() = Some(e),
            }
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

/// Runs `job` for 0, 1, 2 .. Each one starts when the earlier ones it needs are done, and sees their results. The jobs that hold up most come first.
/// size: how much work every job is, roughly
#[cfg(not(target_family = "wasm"))]
pub async fn chain<C: Send, R: Send + Sync>(ctx: &mut [C], size: &[usize], needs: &[Vec<usize>], job: impl Fn(&mut C, usize, &[OnceLock<R>]) -> Res<R> + Sync) -> Res<Vec<R>> {
    use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
    use std::sync::{Condvar, Mutex};
    let done: Vec<OnceLock<R>> = needs.iter().map(|_| OnceLock::new()).collect();
    let (mut then, mut path) = (vec![vec![]; size.len()], size.to_vec());
    for i in (0..size.len()).rev() {
        for &j in &needs[i] {
            then[j].push(i);
            path[j] = path[j].max(size[j] + path[i]);
        }
    }
    struct Plan {
        ready: Vec<usize>,
        open: Vec<usize>,
        left: usize,
        failed: Option<Box<dyn std::error::Error + Send + Sync>>,
    }
    let open: Vec<usize> = needs.iter().map(Vec::len).collect();
    let plan = Mutex::new(Plan { ready: (0..open.len()).filter(|&i| open[i] == 0).collect(), open, left: size.len(), failed: None });
    let news = Condvar::new();
    crowd(ctx, size.len(), |c| {
        loop {
            let mut p = news.wait_while(plan.lock().unwrap(), |p| p.ready.is_empty() && p.left > 0).unwrap();
            if p.left == 0 {
                return;
            }
            let k = (0..p.ready.len()).max_by_key(|&k| path[p.ready[k]]).unwrap();
            let i = p.ready.swap_remove(k);
            drop(p);
            let r = catch_unwind(AssertUnwindSafe(|| job(c, i, &done)));
            let mut p = plan.lock().unwrap();
            match r {
                Ok(Ok(r)) => {
                    let _ = done[i].set(r);
                    p.left = p.left.saturating_sub(1);
                    for &j in &then[i] {
                        p.open[j] -= 1;
                        if p.open[j] == 0 {
                            p.ready.push(j);
                        }
                    }
                }
                Ok(Err(e)) => (p.failed, p.left) = (Some(e), 0),
                Err(e) => {
                    p.left = 0; // nobody may wait for this one
                    drop(p);
                    news.notify_all();
                    resume_unwind(e);
                }
            }
            drop(p);
            news.notify_all();
        }
    });
    if let Some(e) = plan.into_inner().unwrap().failed {
        return Err(e);
    }
    Ok(done.into_iter().map(|r| r.into_inner().unwrap()).collect())
}
/// The instances know the results of the others only after a round of `each`: one round for all jobs that need nothing more
#[cfg(target_family = "wasm")]
pub async fn chain<C: Send, R: Send + Sync + Wire>(ctx: &mut [C], size: &[usize], needs: &[Vec<usize>], job: impl Fn(&mut C, usize, &[OnceLock<R>]) -> Res<R> + Sync) -> Res<Vec<R>> {
    let done: Vec<OnceLock<R>> = needs.iter().map(|_| OnceLock::new()).collect();
    let mut round = vec![0; size.len()];
    for i in 0..size.len() {
        round[i] = needs[i].iter().map(|&j| round[j] + 1).max().unwrap_or(0);
    }
    for k in 0..=round.iter().copied().max().unwrap_or(0) {
        let mut now: Vec<usize> = (0..size.len()).filter(|&i| round[i] == k).collect();
        now.sort_by_key(|&i| std::cmp::Reverse(size[i]));
        let out = each(ctx, &now, |c, &i| job(c, i, &done)).await?;
        for (i, r) in now.into_iter().zip(out) {
            let _ = done[i].set(r);
        }
    }
    Ok(done.into_iter().map(|r| r.into_inner().unwrap()).collect())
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
