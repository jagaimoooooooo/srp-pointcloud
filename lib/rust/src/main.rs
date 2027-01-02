#[cfg(not(target_family = "wasm"))]
fn main() {
    use std::task::{Context, Poll, Waker};
    let args: Vec<String> = std::env::args().skip(1).collect();
    if matches!(args.first().map(String::as_str), Some("verify" | "restore")) {
        match srp_convert::read::run(&args) {
            Ok(code) => std::process::exit(code),
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(1);
            }
        }
    }
    #[cfg(unix)]
    allow_files();
    let work = std::pin::pin!(srp_convert::convert::run(args));
    // with threads nothing ever waits outside of a job, so the first poll goes through to the end
    match work.poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(Ok(())) => {}
        Poll::Ready(Err(e)) => {
            eprintln!("error: {e}");
            std::process::exit(1);
        }
        Poll::Pending => unreachable!(),
    }
    // bench/file.mjs: the peak memory of the conversion, in KiB, into the file named by SRP_PEAK
    if let Some(f) = std::env::var_os("SRP_PEAK") {
        if let Some(kib) = peak_kib() {
            let _ = std::fs::write(f, kib.to_string());
        }
    }
}
#[cfg(not(target_family = "wasm"))]
use std::future::Future;

/// A conversion keeps all its inputs open, up to 256. Many systems, macOS too, let a process open only 256 files until it asks for more
#[cfg(unix)]
fn allow_files() {
    extern "C" {
        fn getrlimit(what: i32, limit: *mut u64) -> i32;
        fn setrlimit(what: i32, limit: *const u64) -> i32;
    }
    // RLIMIT_NOFILE, and struct rlimit on 64-bit systems: the limit now, then the most it may be
    let what = if cfg!(any(target_os = "linux", target_os = "android")) { 7 } else { 8 };
    let mut l = [0u64; 2];
    unsafe {
        if getrlimit(what, l.as_mut_ptr()) == 0 && l[0] < 1024 && l[0] < l[1] {
            l[0] = l[1].min(1024);
            setrlimit(what, l.as_ptr()); // if it fails, opening a file says what is wrong
        }
    }
}
#[cfg(unix)]
fn peak_kib() -> Option<u64> {
    extern "C" {
        fn getrusage(who: i32, usage: *mut i64) -> i32;
    }
    // struct rusage on 64-bit systems: two timevals of 16 bytes, then ru_maxrss
    let mut u = [0i64; 18];
    if unsafe { getrusage(0, u.as_mut_ptr()) } != 0 {
        return None;
    }
    Some(if cfg!(target_os = "macos") { u[4] as u64 / 1024 } else { u[4] as u64 })
}
#[cfg(windows)]
fn peak_kib() -> Option<u64> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(process: isize, counters: *mut usize, cb: u32) -> i32;
    }
    // PROCESS_MEMORY_COUNTERS: cb and PageFaultCount (2 x u32), then PeakWorkingSetSize
    let mut c = [0usize; 9];
    c[0] = std::mem::size_of_val(&c) as usize;
    if unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), c.as_mut_ptr(), std::mem::size_of_val(&c) as u32) } == 0 {
        return None;
    }
    Some(c[1] as u64 / 1024)
}
#[cfg(not(any(unix, windows, target_family = "wasm")))]
fn peak_kib() -> Option<u64> {
    None
}

#[cfg(target_family = "wasm")]
fn main() {}
