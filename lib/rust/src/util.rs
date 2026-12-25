//! Temporary files, one job per core, and numbers written the way JavaScript writes them.
use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed};
use std::sync::Mutex;

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn read_at(f: &File, mut buf: &mut [u8], mut at: u64) -> io::Result<()> {
    while !buf.is_empty() {
        #[cfg(unix)]
        let n = std::os::unix::fs::FileExt::read_at(f, buf, at)?;
        #[cfg(windows)]
        let n = std::os::windows::fs::FileExt::seek_read(f, buf, at)?;
        #[cfg(target_family = "wasm")]
        let n = {
            use io::{Read, Seek};
            let mut f = f;
            f.seek(io::SeekFrom::Start(at))?; // one thread only, so nobody moves the file in between
            f.read(buf)?
        };
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "file ends too early"));
        }
        buf = &mut buf[n..];
        at += n as u64;
    }
    Ok(())
}

pub fn write_at(f: &File, mut buf: &[u8], mut at: u64) -> io::Result<()> {
    while !buf.is_empty() {
        #[cfg(unix)]
        let n = std::os::unix::fs::FileExt::write_at(f, buf, at)?;
        #[cfg(windows)]
        let n = std::os::windows::fs::FileExt::seek_write(f, buf, at)?;
        #[cfg(target_family = "wasm")]
        let n = {
            use io::{Seek, Write};
            let mut f = f;
            f.seek(io::SeekFrom::Start(at))?;
            f.write(buf)?
        };
        buf = &buf[n..];
        at += n as u64;
    }
    Ok(())
}

pub fn slice(f: &File, from: u64, to: u64) -> io::Result<Vec<u8>> {
    let mut b = vec![0; to.saturating_sub(from) as usize];
    read_at(f, &mut b, from)?;
    Ok(b)
}

/// A folder next to the output for the files between the steps. It goes away with this value, also after an error.
pub struct Temp(PathBuf);
impl Temp {
    pub fn new(out: &Path) -> Res<Temp> {
        // WebAssembly has no process numbers
        let id = if cfg!(target_family = "wasm") { 0 } else { std::process::id() };
        for i in 0..1000 {
            let mut name = out.file_name().ok_or("the output needs a file name")?.to_os_string();
            name.push(format!(".tmp-{id}-{i}"));
            let dir = out.with_file_name(name);
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(Temp(dir)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("{}: {e}", dir.display()).into()),
            }
        }
        Err("no free name for the temporary folder".into())
    }
    pub fn file(&self, name: &str) -> Res<Store> {
        let path = self.0.join(name);
        let file = OpenOptions::new().read(true).write(true).create_new(true).open(&path)?;
        Ok(Store { file, end: AtomicU64::new(0), path })
    }
}
impl Temp {
    pub fn remove(&self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        self.remove();
    }
}

/// One temporary file. All threads read and write it at given places, or add to its end.
pub struct Store {
    file: File,
    end: AtomicU64,
    path: PathBuf,
}
impl Store {
    pub fn read(&self, at: u64, n: usize) -> io::Result<Vec<u8>> {
        slice(&self.file, at, at + n as u64)
    }
    pub fn read_into(&self, at: u64, buf: &mut [u8]) -> io::Result<()> {
        read_at(&self.file, buf, at)
    }
    pub fn write(&self, at: u64, b: &[u8]) -> io::Result<()> {
        write_at(&self.file, b, at)
    }
    pub fn add(&self, b: &[u8]) -> io::Result<u64> {
        let at = self.end.fetch_add(b.len() as u64, Relaxed);
        write_at(&self.file, b, at)?;
        Ok(at)
    }
    pub fn delete(self) {
        let Store { file, path, .. } = self;
        drop(file);
        let _ = fs::remove_file(path);
    }
}

/// Runs `job` for every item, on as many threads as there are contexts. Each thread takes the next free item, so a slow one holds up nobody.
/// The results are in the order of the items.
pub fn each<C: Send, T: Sync, R: Send>(ctx: &mut [C], items: &[T], job: impl Fn(&mut C, &T) -> Res<R> + Sync) -> Res<Vec<R>> {
    if let [c] = ctx {
        return items.iter().map(|q| job(c, q)).collect(); // also where there are no threads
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

/// Math.round of JavaScript: halves go up
pub fn round(v: f64) -> f64 {
    let f = v.floor();
    if v - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}

/// A number as JSON.stringify writes it, so that both converters write the same directory
pub fn js(v: f64) -> String {
    if !v.is_finite() {
        return "null".into();
    }
    if v == 0.0 {
        return "0".into();
    }
    let s = format!("{:e}", v.abs());
    let (m, e) = s.split_once('e').unwrap();
    let (digits, e) = (m.replace('.', ""), e.parse::<i32>().unwrap() + 1);
    let n = digits.len() as i32;
    let sign = if v < 0.0 { "-" } else { "" };
    if n <= e && e <= 21 {
        format!("{sign}{digits}{}", "0".repeat((e - n) as usize))
    } else if 0 < e && e <= 21 {
        format!("{sign}{}.{}", &digits[..e as usize], &digits[e as usize..])
    } else if -6 < e && e <= 0 {
        format!("{sign}0.{}{digits}", "0".repeat(-e as usize))
    } else {
        let x = e - 1;
        let rest = if n > 1 { format!(".{}", &digits[1..]) } else { String::new() };
        format!("{sign}{}{rest}e{}{}", &digits[..1], if x < 0 { '-' } else { '+' }, x.abs())
    }
}

/// A JSON string
pub fn quote(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o += "\\\"",
            '\\' => o += "\\\\",
            '\n' => o += "\\n",
            '\r' => o += "\\r",
            '\t' => o += "\\t",
            '\u{8}' => o += "\\b",
            '\u{c}' => o += "\\f",
            c if (c as u32) < 32 => o += &format!("\\u{:04x}", c as u32),
            c => o.push(c),
        }
    }
    o + "\""
}

pub fn i32_at(b: &[u8], o: usize) -> i32 {
    i32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
pub fn u16_at(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes([b[o], b[o + 1]])
}
pub fn u32_at(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
pub fn u64_at(b: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}
pub fn f64_at(b: &[u8], o: usize) -> f64 {
    f64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn numbers_like_javascript() {
        for (v, s) in [(1.0, "1"), (0.001, "0.001"), (1.1920928955078125e-7, "1.1920928955078125e-7"), (84.75, "84.75"), (-2.5e-9, "-2.5e-9"), (1e21, "1e+21"), (123456789012.5, "123456789012.5"), (1e20, "100000000000000000000"), (0.000001, "0.000001"), (-0.0, "0")] {
            assert_eq!(js(v), s);
        }
    }
    #[test]
    fn halves_go_up() {
        assert_eq!([round(2.5), round(-2.5), round(0.49999999999999994)], [3.0, -2.0, 0.0]);
    }
}
