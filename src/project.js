// Project file: a ZIP file (no compression) with the videos and a project.json file.
// A video is already compressed, so the "store" method costs no size. Other tools can open the file.
// Each file must be smaller than 4 GB (no ZIP64). The videos are not copied in memory: the ZIP is
// a Blob made from the parts, and reading uses File.slice().

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function crc32(blob, onChunk) {
  let c = 0xffffffff; const step = 8 << 20;
  for (let o = 0; o < blob.size; o += step) {
    const b = new Uint8Array(await blob.slice(o, o + step).arrayBuffer());
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    if (onChunk) onChunk(b.length);
  }
  return (c ^ 0xffffffff) >>> 0;
}
const enc = new TextEncoder();

/**
 * @param {{name: string, blob: Blob}[]} files
 * @param {(done: number, total: number) => void} [onProgress]
 * @returns {Promise<Blob>} the ZIP file
 */
export async function makeZip(files, onProgress) {
  const total = files.reduce((s, f) => s + f.blob.size, 0); let done = 0;
  const parts = [], dir = []; let off = 0;
  for (const f of files) {
    if (f.blob.size >= 0xffffffff) throw new Error(`"${f.name}" is larger than 4 GB.`);
    const name = enc.encode(f.name), crc = await crc32(f.blob, n => { done += n; if (onProgress) onProgress(done, total); });
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); // UTF-8 names
    h.setUint32(14, crc, true); h.setUint32(18, f.blob.size, true); h.setUint32(22, f.blob.size, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, f.blob);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.blob.size, true); c.setUint32(24, f.blob.size, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    dir.push(c.buffer, name);
    off += 30 + name.length + f.blob.size;
    if (off >= 0xffffffff) throw new Error('The project is larger than 4 GB. Save fewer videos.');
  }
  const dirSize = dir.reduce((s, p) => s + p.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dirSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, e.buffer], { type: 'application/zip' });
}

/**
 * Read the file list of a ZIP file. Only the "store" method is supported (the method of makeZip).
 * @param {Blob} file
 * @returns {Promise<{name: string, blob: Blob}[]>}
 */
export async function readZip(file) {
  const tail = Math.min(file.size, 22 + 65535), tb = new DataView(await file.slice(file.size - tail).arrayBuffer());
  let at = -1; for (let i = tail - 22; i >= 0; i--) if (tb.getUint32(i, true) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new Error('This is not a ZIP file.');
  const n = tb.getUint16(at + 10, true), size = tb.getUint32(at + 12, true), start = tb.getUint32(at + 16, true);
  const d = new DataView(await file.slice(start, start + size).arrayBuffer()), dec = new TextDecoder(), out = [];
  for (let i = 0, p = 0; i < n; i++) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new Error('The ZIP file is damaged.');
    const method = d.getUint16(p + 10, true), csize = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(d.buffer, d.byteOffset + p + 46, nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    if (method !== 0) throw new Error(`"${name}" is compressed in the ZIP file. Use a project file from neosplat.`);
    const lh = new DataView(await file.slice(lo, lo + 30).arrayBuffer());
    const data = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.push({ name, blob: file.slice(data, data + csize) });
  }
  return out;
}
