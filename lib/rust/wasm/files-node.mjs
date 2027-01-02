// files for wasi.mjs from the disk. files: { path in the module: path on the disk, or the number of a file that is open already: the workers share it }
import fs from 'fs';
export const opener = files => (path, { create, trunc }) => {
  const real = files[path]; if (real === undefined) return; const open = typeof real === 'number'; let fd = real;
  if (!open) try { fd = fs.openSync(real, trunc ? 'w+' : path.startsWith('/tmp/') ? 'r+' : create ? 'a+' : 'r'); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  return { size: () => fs.fstatSync(fd).size, read: (b, at) => at < Number.MAX_SAFE_INTEGER ? fs.readSync(fd, b, 0, b.length, at) : 0, write(b, at) { for (let o = 0; o < b.length;) o += fs.writeSync(fd, b, o, b.length - o, at + o); }, resize: n => fs.ftruncateSync(fd, n), close() { if (!open) fs.closeSync(fd); } };
};
