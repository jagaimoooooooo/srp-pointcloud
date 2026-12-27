// adds a later survey to an SRP file without touching what is already in it. usage: node append.mjs file.srp survey.las [more] [converter options]
// The new points become a complete part of their own behind the old end; the only old bytes that change are the 8 bytes "next" in the header of the last part.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url'; import * as F from '../core/format.mjs'; import { writeAll } from './tools.mjs';
const [, , file, ...rest] = process.argv; if (!file || !rest.length) { console.error('usage: node append.mjs file.srp survey.las [more] [options]'); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srp-')), tmp = path.join(dir, 'part.srp'), fd = fs.openSync(file, 'r+');
// where the last part begins, and the length of the file
const last = () => { const H = Buffer.alloc(F.HEADER); let at = 0, h; for (;;) { if (fs.readSync(fd, H, 0, F.HEADER, at) < F.HEADER) throw new Error('the file is incomplete, nothing was added'); h = F.readHeader(H, at); if (!h.next) break; if (h.next < at + Math.max(F.HEADER, h.fileLen)) throw new Error('its parts overlap: the file is damaged, nothing was added'); at = h.next; }
  const end = fs.fstatSync(fd).size; if (end < at + h.fileLen) throw new Error('the file is incomplete, nothing was added'); return { at, end }; };
try { last(); // before the long work
  execFileSync(process.execPath, [...process.execArgv, fileURLToPath(new URL('convert.mjs', import.meta.url)), ...rest, tmp], { stdio: 'inherit' });
  const { at, end } = last(), start = Math.ceil(end / 16) * 16; /* again: another append may have finished meanwhile */ let linked = false; try { const src = fs.openSync(tmp, 'r'), buf = Buffer.alloc(1 << 22); let n, o = start; while ((n = fs.readSync(src, buf, 0, buf.length))) { writeAll(fd, buf.subarray(0, n), o); o += n; } fs.closeSync(src); fs.fsyncSync(fd);
  const nx = Buffer.alloc(8); nx.writeBigUInt64LE(BigInt(start)); linked = true; writeAll(fd, nx, at + 216); fs.fsyncSync(fd); console.log(`added ${o - start} bytes at ${start}; the first ${end} bytes stay as they were except for the pointer at ${at + 216}`); // written last: until then readers see the old file
  } catch (e) { if (linked) try { writeAll(fd, Buffer.alloc(8), at + 216); fs.fsyncSync(fd); } catch { throw e; } /* a pointer past the end would make the whole file unreadable: cut only when it is gone */ fs.ftruncateSync(fd, end); throw e; } // e.g. the disk is full: back to the file as it was
} finally { fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
