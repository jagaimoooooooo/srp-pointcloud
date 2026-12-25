// The few WASI calls the converter makes, on files that read and write at once: { size(), read(bytes, at) -> count, write(bytes, at), resize(n), close() }
const NOENT = 44, BADF = 8, NOTSUP = 58;
/** open(path, { create, trunc }) returns a file or undefined. memory() returns the memory of the instance */
export function wasi({ open, memory, log }) {
  const view = () => new DataView(memory().buffer), bytes = (at, n) => new Uint8Array(memory().buffer, at, n), text = (at, n) => new TextDecoder().decode(bytes(at, n));
  const fds = new Map([[0, {}], [1, { line: '' }], [2, { line: '' }], [3, { root: true }]]);
  let next = 4;
  const parts = (at, n) => { const d = view(); return Array.from({ length: n }, (_, i) => [d.getUint32(at + 8 * i, true), d.getUint32(at + 8 * i + 4, true)]); };
  const none = (a, b) => { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; };
  const known = {
    args_sizes_get: none, args_get: () => 0, environ_sizes_get: none, environ_get: () => 0,
    random_get(at, n) { crypto.getRandomValues(bytes(at, n)); return 0; },
    clock_time_get(id, precision, at) { view().setBigUint64(at, BigInt(Math.round((id ? performance.now() : Date.now()) * 1e6)), true); return 0; },
    fd_close(fd) { const f = fds.get(fd); if (!f) return BADF; f.file?.close(); fds.delete(fd); return 0; },
    fd_fdstat_get(fd, at) { const f = fds.get(fd); if (!f) return BADF; bytes(at, 24).fill(0); view().setUint8(at, f.file ? 4 : f.root ? 3 : 2); view().setBigUint64(at + 8, 0x1fffffffn, true); view().setBigUint64(at + 16, 0x1fffffffn, true); return 0; },
    fd_filestat_get(fd, at) { const f = fds.get(fd); if (!f?.file) return BADF; bytes(at, 64).fill(0); view().setUint8(at + 16, 4); view().setBigUint64(at + 32, BigInt(f.file.size()), true); return 0; },
    fd_filestat_set_size(fd, n) { const f = fds.get(fd); if (!f?.file) return BADF; f.file.resize(Number(n)); return 0; },
    fd_prestat_get(fd, at) { if (fd !== 3) return BADF; view().setUint32(at, 0, true); view().setUint32(at + 4, 1, true); return 0; },
    fd_prestat_dir_name(fd, at) { bytes(at, 1)[0] = 47; return 0; },
    fd_seek(fd, by, from, at) { const f = fds.get(fd); if (!f?.file) return BADF; f.at = Number(by) + [0, f.at, from === 2 ? f.file.size() : 0][from]; view().setBigUint64(at, BigInt(f.at), true); return 0; },
    fd_read(fd, list, n, at) { const f = fds.get(fd); if (!f?.file) return BADF; let sum = 0; for (const [p, len] of parts(list, n)) { const k = f.file.read(bytes(p, len), f.at); f.at += k; sum += k; if (k < len) break; } view().setUint32(at, sum, true); return 0; },
    fd_write(fd, list, n, at) {
      const f = fds.get(fd); if (!f || f.root) return BADF; let sum = 0;
      for (const [p, len] of parts(list, n)) { if (f.file) { f.file.write(bytes(p, len), f.at); f.at += len; } else { const lines = (f.line + text(p, len)).split('\n'); f.line = lines.pop(); lines.forEach(s => log(s, fd === 2)); } sum += len; }
      view().setUint32(at, sum, true); return 0;
    },
    path_open(dir, look, p, n, flags, rights, more, fdflags, at) { const file = open('/' + text(p, n), { create: !!(flags & 1), trunc: !!(flags & 8) }); if (!file) return NOENT; fds.set(next, { file, at: 0 }); view().setUint32(at, next++, true); return 0; },
    proc_exit(code) { throw new Error('exit ' + code); },
  };
  return new Proxy(known, { get: (o, k) => o[k] ?? (() => NOTSUP) });
}
