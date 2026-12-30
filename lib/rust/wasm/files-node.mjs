// files for wasi.mjs from the disk. files: { path in the module: path on the disk }
import fs from 'fs';
export const opener = files => (path, { create, trunc }) => {
  const real = files[path]; if (!real) return; let fd;
  try { fd = fs.openSync(real, trunc ? 'w+' : path.startsWith('/tmp/') ? 'r+' : create ? 'a+' : 'r'); } catch { return; }
  return { size: () => fs.fstatSync(fd).size, read: (b, at) => at < Number.MAX_SAFE_INTEGER ? fs.readSync(fd, b, 0, b.length, at) : 0, write(b, at) { for (let o = 0; o < b.length;) o += fs.writeSync(fd, b, o, b.length - o, at + o); }, resize: n => fs.ftruncateSync(fd, n), close: () => fs.closeSync(fd) };
};
