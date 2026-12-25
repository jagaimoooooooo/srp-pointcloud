// files for wasi.mjs in a browser. files: { path in the module: File or Blob to read | FileSystemFileHandle (OPFS) to read and write }
export async function opener(files) {
  const reader = new FileReaderSync(), open = {};
  for (const [path, f] of Object.entries(files)) {
    if (f instanceof Blob) { open[path] = { size: () => f.size, read(b, at) { const q = new Uint8Array(reader.readAsArrayBuffer(f.slice(at, at + b.length))); b.set(q); return q.length; }, close() { } }; continue; }
    // several instances have the same file open. Only one of them writes to any one place
    const h = await f.createSyncAccessHandle({ mode: 'readwrite-unsafe' });
    open[path] = { size: () => h.getSize(), read: (b, at) => h.read(b, { at }), write(b, at) { if (h.write(b, { at }) !== b.length) throw new Error('no room left for ' + path); }, resize: n => h.truncate(n), close: () => h.flush() };
  }
  return (path, { trunc }) => { const f = open[path]; if (f && trunc) f.resize(0); return f; };
}
