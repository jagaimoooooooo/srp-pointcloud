import fs from 'fs'; import path from 'path';
const made = new Set();
/** a new folder in another one. It goes away when the program ends, also by Ctrl+C */
export function folder(where) {
  if (!made.size) { process.on('exit', () => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); }); for (const [sig, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]]) process.on(sig, () => process.exit(code)); } // before the folder is there, or a Ctrl+C right after it would leave it behind
  const dir = fs.mkdtempSync((where === path.parse(where).root ? where : where + '/') + '.srp-tmp-'); made.add(dir); return dir; // not path.join, here and below: it drops "link/..", which can lead elsewhere
}
// for restore.mjs and lib/rust/wasm/convert-node.mjs: the same care as srp-convert (Place in lib/rust/src/util.rs): write aside and rename, so a failure never costs the file that was there. A device is written directly
// other: how a file begins that would be lost by mistake, and what to say then. dir: the folder aside, for other files too
export function place(out, other, says) {
  if (!out || out.endsWith('/') || out.endsWith(path.sep)) throw new Error(`'${out}': the output needs a file name`);
  const there = fs.statSync(out, { throwIfNoEntry: false }); if (there?.isDirectory()) throw new Error(`${out}: a folder has this name`);
  if (there?.isFile() === false) return { file: out, keep() {} }; // asked by the name as given: /dev/stdout on a pipe has no real path
  let to = out, st = fs.lstatSync(out, { throwIfNoEntry: false }); if (st?.isSymbolicLink()) { try { to = fs.realpathSync.native(out); } catch { if (fs.statSync(out, { throwIfNoEntry: false })) return { file: out, keep() {} };
    for (st = undefined; fs.lstatSync(to, { throwIfNoEntry: false })?.isSymbolicLink();) { const l = fs.readlinkSync(to), full = path.isAbsolute(l) ? l : `${path.dirname(to)}/${l}`; if (/[\\/]$/.test(l)) return { file: out, keep() {} }; to = path.join(fs.realpathSync.native(path.dirname(full)), path.basename(full)); } } } // not path.resolve: ".." behind a linked folder is the folder above where that link leads // a link to no file: the file is made aside, as above (#199)
  const old = st && fs.statSync(to); if (old) { const f = fs.openSync(to, 'r+'), head = Buffer.alloc(4); fs.readSync(f, head, 0, 4, 0); fs.closeSync(f); if (head.toString('latin1') === other) throw new Error(`${out}: ${says}`); }
  let dir; try { dir = folder(path.dirname(to)); } catch (e) { throw new Error(`${out}: ${e.message.split(',')[0]}`); } const file = dir + '/output';
  return { file, dir, keep() { if (old) { const f = fs.openSync(file, 'r+'); try { fs.fchownSync(f, old.uid, old.gid); } catch { try { fs.fchownSync(f, process.getuid(), old.gid); } catch {} } try { fs.fchmodSync(f, old.mode); } catch {} fs.fsyncSync(f); fs.closeSync(f); }
    for (let tries = 1; ; tries++) try { return fs.renameSync(file, to); } catch (e) {
      if (process.platform === 'win32' && tries < 6) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); continue; } // a virus scanner may have it open for a moment
      let kept = `${to}.new-${process.pid}`; try { fs.renameSync(file, kept); } catch { made.delete(dir); kept = file; for (const f of fs.readdirSync(dir)) if (f !== 'output') fs.rmSync(`${dir}/${f}`, { force: true }); } // it may have taken long: never thrown away
      throw new Error(`${to}: cannot be replaced (${e.code}) and stays as it was. The new file is ${kept}`);
    } } };
}
