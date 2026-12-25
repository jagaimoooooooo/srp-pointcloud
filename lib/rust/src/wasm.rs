//! The conversion as a WebAssembly module (a WASI reactor: call `_initialize` first). The host, wasm/crew.mjs, starts one instance per core with `srp_start` and answers
//! every `srp_ask` later with `srp_buffer` and `srp_answer`, which carries on until the next question or the end.
use std::cell::RefCell;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::task::{Context, Poll, Waker};

#[link(wasm_import_module = "srp")]
extern "C" {
    /// Question to the host. of: number of items, item: the one that is ready (-1: none) with its result.
    /// of = -1: the bytes of every instance are to be put together
    fn srp_ask(of: i32, item: i32, bytes: *const u8, len: usize);
}

type Work = Pin<Box<dyn Future<Output = crate::util::Res<()>>>>;
thread_local! {
    static WORK: RefCell<Option<Work>> = const { RefCell::new(None) };
    static MAIL: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
}
static ME: AtomicUsize = AtomicUsize::new(0);
static ITEM: AtomicUsize = AtomicUsize::new(0);

pub fn me() -> usize {
    ME.load(Relaxed)
}

/// Asks once, then waits for the mail
struct Question<'a>(Option<(i32, i32, &'a [u8])>);
impl Future for Question<'_> {
    type Output = Vec<u8>;
    fn poll(mut self: Pin<&mut Self>, _: &mut Context) -> Poll<Vec<u8>> {
        if let Some((of, item, b)) = self.0.take() {
            unsafe { srp_ask(of, item, b.as_ptr(), b.len()) };
            return Poll::Pending;
        }
        MAIL.with_borrow_mut(Option::take).map_or(Poll::Pending, Poll::Ready)
    }
}
pub enum Answer {
    Item(usize),
    /// of all items, in order
    Results(Vec<u8>),
}
pub async fn ask(of: usize, item: usize, result: &[u8]) -> Answer {
    let b = Question(Some((of as i32, item as i32, result))).await;
    match ITEM.load(Relaxed) {
        usize::MAX => Answer::Results(b),
        i => Answer::Item(i),
    }
}
pub async fn share(b: &[u8]) -> Vec<u8> {
    Question(Some((-1, -1, b))).await
}

/// Room for the next message from the host
#[no_mangle]
pub extern "C" fn srp_buffer(len: usize) -> *mut u8 {
    MAIL.with_borrow_mut(|m| m.insert(vec![0; len]).as_mut_ptr())
}
/// The arguments are in the buffer, each followed by a 0. Returns like srp_answer
#[no_mangle]
pub extern "C" fn srp_start(me: usize) -> i32 {
    ME.store(me, Relaxed);
    let b = MAIL.with_borrow_mut(Option::take).unwrap_or_default();
    let args = String::from_utf8_lossy(&b).split_terminator('\0').map(String::from).collect();
    WORK.set(Some(Box::pin(crate::convert::run(args))));
    go()
}
/// item: the item to do next, or -1 if the buffer holds the results. Returns 0 while there is more to wait for, 1 at the end, 2 after an error
#[no_mangle]
pub extern "C" fn srp_answer(item: i32) -> i32 {
    ITEM.store(item as usize, Relaxed);
    MAIL.with_borrow_mut(|m| {
        m.get_or_insert_default();
    }); // an item comes without bytes
    go()
}
fn go() -> i32 {
    let Some(mut work) = WORK.take() else { return 2 };
    match work.as_mut().poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Pending => {
            WORK.set(Some(work));
            0
        }
        Poll::Ready(Ok(())) => 1,
        Poll::Ready(Err(e)) => {
            eprintln!("error: {e}");
            2
        }
    }
}
