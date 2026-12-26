// adds a later survey to an SRP file without touching what is already in it. usage: node append.mjs file.srp survey.las [more] [converter options]
// The new points become a complete part of their own behind the old end; the only old bytes that change are the 8 bytes "next" in the header of the last part.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url'; import * as F from '../core/format.mjs'; import { writeAll } from './tools.mjs';
const [, , file, ...rest] = process.argv; if (!file || !rest.length) { console.error('usage: node append.mjs file.srp survey.las [more] [options]'); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srp-')), tmp = path.join(dir, 'part.srp'), fd = fs.openSync(file, 'r+');
try { const H = Buffer.alloc(F.HEADER); let at = 0, h; for (;;) { fs.readSync(fd, H, 0, F.HEADER, at); h = F.readHeader(H, at); if (!h.next) break; at = h.next; } // the last part
  const end = fs.fstatSync(fd).size; if (end < at + h.fileLen) throw new Error('the file is incomplete, nothing was added');
  execFileSync(process.execPath, [...process.execArgv, fileURLToPath(new URL('convert.mjs', import.meta.url)), ...rest, tmp], { stdio: 'inherit' });
  const start = Math.ceil(end / 16) * 16; let linked = false; try { const src = fs.openSync(tmp, 'r'), buf = Buffer.alloc(1 << 22); let n, o = start; while ((n = fs.readSync(src, buf, 0, buf.length))) { writeAll(fd, buf.subarray(0, n), o); o += n; } fs.closeSync(src); fs.fsyncSync(fd);
  const nx = Buffer.alloc(8); nx.writeBigUInt64LE(BigInt(start)); linked = true; writeAll(fd, nx, at + 216); fs.fsyncSync(fd); console.log(`added ${o - start} bytes at ${start}; the first ${end} bytes stay as they were except for the pointer at ${at + 216}`); // written last: until then readers see the old file
  } catch (e) { fs.ftruncateSync(fd, end); if (linked) writeAll(fd, Buffer.alloc(8), at + 216); throw e; } // e.g. the disk is full: back to the file as it was
} finally { fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
