//! Temporary files, one job per core, and numbers written the way JavaScript writes them.
use crate::crew;
use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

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
            f.seek(io::SeekFrom::Start(at))?; // every instance has its own handle, so nobody moves the file in between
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
        if cfg!(target_family = "wasm") {
            return Ok(Temp("/tmp".into())); // the host makes the empty files, and removes them after the last instance
        }
        #[allow(unused_mut)]
        let mut make = fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700); // the points of a file that only its owner may read pass through here
        let id = std::process::id();
        for i in 0..1000 {
            let mut name = out.file_name().ok_or("the output needs a file name")?.to_os_string();
            name.push(format!(".tmp-{id}-{i}"));
            let dir = out.with_file_name(name);
            match make.create(&dir) {
                Ok(()) => return Ok(Temp(dir)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("{}: {e}", dir.display()).into()),
            }
        }
        Err("no free name for the temporary folder".into())
    }
    /// A file in which every job knows its place
    pub fn file(&self, name: &str) -> Res<Store> {
        let path = self.0.join(name);
        let file = OpenOptions::new().read(true).write(true).create_new(cfg!(not(target_family = "wasm"))).open(&path)?;
        Ok(Store { files: vec![(file, path)], end: AtomicU64::new(0) })
    }
    /// A file to whose end every job adds. Instances of the WebAssembly module cannot agree on one end, so each of them has its own part
    pub fn heap(&self, name: &str, instances: usize) -> Res<Store> {
        if cfg!(not(target_family = "wasm")) {
            return self.file(name);
        }
        let parts = (0..instances).map(|i| Ok(self.file(&format!("{name}{i}"))?.files.pop().unwrap()));
        Ok(Store { files: parts.collect::<Res<_>>()?, end: AtomicU64::new((crew::me() as u64) << PART) })
    }
    pub fn remove(&self) {
        if cfg!(not(target_family = "wasm")) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        self.remove();
    }
}
/// Ctrl+C ends the program without dropping anything: the folder has to go first
#[cfg(not(target_family = "wasm"))]
pub fn on_stop(temp: &std::sync::Arc<Temp>) -> Res<()> {
    let temp = std::sync::Arc::downgrade(temp);
    Ok(ctrlc::set_handler(move || {
        if let Some(t) = temp.upgrade() {
            t.remove();
        }
        std::process::exit(1);
    })?)
}

/// The name at the end of a chain of links
fn end_of(link: &Path) -> PathBuf {
    let mut p = link.to_path_buf();
    for _ in 0..40 {
        let Ok(to) = fs::read_link(&p) else { break };
        p = p.parent().unwrap_or(Path::new("")).join(to);
    }
    p
}

/// Where the output goes. It is written in the temporary folder and takes its name when it is complete: until then an older file of that name
/// stays as it was. If that is not possible (a device, the WebAssembly module), it is written directly
pub struct Place {
    /// behind a link: the file it leads to
    pub path: PathBuf,
    pub aside: bool,
}
impl Place {
    /// other: how a file begins that is surely not an older output, but something that would be lost by mistake, and what to say then
    pub fn new(out: &Path, other: &[u8], says: &str) -> Res<Place> {
        let at = |path: &Path, aside| Ok(Place { path: path.into(), aside });
        if cfg!(target_family = "wasm") {
            return at(out, false);
        }
        let path = match fs::symlink_metadata(out) {
            Err(_) => return at(out, true),
            Ok(m) if m.is_symlink() => match fs::canonicalize(out) {
                Ok(p) => p,
                // a link to a file that is not there yet: that file is written aside too, so nothing half made is left (#199).
                // Not /proc/self/fd/1 on a pipe: it can be opened, but has no real path
                Err(_) => return match fs::metadata(out) {
                    Err(e) if e.kind() == io::ErrorKind::NotFound && !end_of(out).as_os_str().to_string_lossy().ends_with(['/', '\\']) => at(&end_of(out), true),
                    _ => at(out, false),
                },
            },
            Ok(_) => out.into(),
        };
        let named = |e: io::Error| format!("{}: {e}", out.display());
        if !fs::metadata(&path).map_err(named)?.is_file() {
            return at(out, false);
        }
        // a new name for another file would also replace one that must not be written to
        OpenOptions::new().write(true).open(&path).map_err(named)?;
        let mut head = vec![0; other.len()];
        if File::open(&path).is_ok_and(|f| read_at(&f, &mut head, 0).is_ok()) && head == other {
            return Err(format!("{}: {says}", out.display()).into());
        }
        at(&path, true)
    }
    /// The file to write to
    pub fn draft(&self, temp: &Temp) -> PathBuf {
        if self.aside { temp.0.join("output") } else { self.path.clone() }
    }
    /// The draft is complete
    pub fn finish(&self, temp: &Temp) -> Res<()> {
        if !self.aside {
            return Ok(());
        }
        let draft = self.draft(temp);
        if let Ok(old) = fs::metadata(&self.path) {
            let f = OpenOptions::new().write(true).open(&draft)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::{fchown, MetadataExt};
                // only root may give a file away
                if fchown(&f, Some(old.uid()), Some(old.gid())).is_err() {
                    let _ = fchown(&f, None, Some(old.gid()));
                }
            }
            let _ = f.set_permissions(old.permissions()); // not every drive has them
            f.sync_all()?; // the old file goes only when the new one is on the disk
        }
        let mut tries = 0;
        while let Err(e) = fs::rename(&draft, &self.path) {
            tries += 1;
            if cfg!(windows) && tries < 6 {
                std::thread::sleep(std::time::Duration::from_millis(200)); // a virus scanner may have it open for a moment
                continue;
            }
            // open in another program, or mounted by itself. Keep the new file, it may have taken long
            let mut name = self.path.file_name().unwrap_or_default().to_os_string();
            name.push(format!(".new-{}", std::process::id()));
            let kept = self.path.with_file_name(name);
            return Err(match fs::rename(&draft, &kept) {
                Ok(()) => format!("{}: cannot be replaced ({e}) and stays as it was. The new file is {}", self.path.display(), kept.display()),
                Err(_) => format!("{}: {e}", self.path.display()),
            }.into());
        }
        Ok(())
    }
}

/// One temporary file. All cores read and write it at given places, or add to its end. The bits above PART of a place are the number of the part
pub struct Store {
    files: Vec<(File, PathBuf)>,
    end: AtomicU64,
}
const PART: u32 = 48;
impl Store {
    fn part(&self, at: u64) -> (&File, u64) {
        (&self.files[(at >> PART) as usize].0, at & ((1 << PART) - 1))
    }
    pub fn read(&self, at: u64, n: usize) -> io::Result<Vec<u8>> {
        let mut b = vec![0; n];
        self.read_into(at, &mut b)?;
        Ok(b)
    }
    pub fn read_into(&self, at: u64, buf: &mut [u8]) -> io::Result<()> {
        let (f, at) = self.part(at);
        read_at(f, buf, at)
    }
    pub fn write(&self, at: u64, b: &[u8]) -> io::Result<()> {
        let (f, at) = self.part(at);
        write_at(f, b, at)
    }
    pub fn add(&self, b: &[u8]) -> io::Result<u64> {
        let at = self.end.fetch_add(b.len() as u64, Relaxed);
        self.write(at, b)?;
        Ok(at)
    }
    pub fn delete(self) {
        for (file, path) in self.files {
            if cfg!(target_family = "wasm") {
                let _ = file.set_len(0); // other instances may still have it open, but nobody reads it any more
                continue;
            }
            drop(file);
            let _ = fs::remove_file(path);
        }
    }
}

/// For maps with very many lookups. Faster than the hasher of the standard library, but without its protection against keys chosen to collide
#[derive(Default)]
pub struct QuickHasher(u64);
pub type Quick = std::hash::BuildHasherDefault<QuickHasher>;
impl std::hash::Hasher for QuickHasher {
    fn write(&mut self, b: &[u8]) {
        b.iter().for_each(|&b| self.write_u32(b as u32));
    }
    fn write_u8(&mut self, v: u8) {
        self.write_u32(v as u32);
    }
    fn write_u32(&mut self, v: u32) {
        self.0 = (self.0.rotate_left(5) ^ v as u64).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
    fn finish(&self) -> u64 {
        self.0 ^ self.0 >> 32 // the map takes the lower bits for the place
    }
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
