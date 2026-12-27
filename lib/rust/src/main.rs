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
}
#[cfg(not(target_family = "wasm"))]
use std::future::Future;

#[cfg(target_family = "wasm")]
fn main() {}
