/**
 * Minimal ZIP container (stored, no compression) with ZIP64 for big files. A `.cinevyx` file
 * is one of these: `project.json` plus the media. Video is already compressed, so storing is
 * the right choice, and it lets entries be read straight out of the file without unpacking.
 * Everything streams; nothing here holds a whole file in memory.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** Running CRC-32. Start with `crc32Start`, feed chunks, finish with `crc32End`. */
export const crc32Start = 0xffffffff;
export function crc32Update(crc: number, bytes: Uint8Array): number {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return c >>> 0;
}
export const crc32End = (crc: number): number => (crc ^ 0xffffffff) >>> 0;

export interface ZipSource {
  name: string;
  size: number;
  crc32: number;
  chunks(): AsyncIterable<Uint8Array>;
}

export interface ZipEntry {
  name: string;
  /** Byte offset of the entry's data inside the ZIP file. */
  offset: number;
  size: number;
  crc32: number;
}

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

const MAX32 = 0xffffffff;
const utf8 = new TextEncoder();

function header(size: number): { bytes: Uint8Array<ArrayBuffer>; view: DataView } {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

/** Produces the bytes of a ZIP file holding the given entries, in order. */
export async function* writeZip(sources: readonly ZipSource[]): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let offset = 0;
  const central: Uint8Array[] = [];
  let anyZip64 = false;
  for (const src of sources) {
    const name = utf8.encode(src.name);
    const big = src.size >= MAX32;
    const bigOffset = offset >= MAX32;
    if (big || bigOffset) anyZip64 = true;

    const local = header(30 + name.length + (big ? 20 : 0));
    local.view.setUint32(0, 0x04034b50, true);
    local.view.setUint16(4, big ? 45 : 20, true);
    local.view.setUint16(6, 0x0800, true); // names are UTF-8
    local.view.setUint16(8, 0, true); // stored
    local.view.setUint32(10, 0x00210000, true); // 1980-01-01, time 0: keeps files reproducible
    local.view.setUint32(14, src.crc32, true);
    local.view.setUint32(18, big ? MAX32 : src.size, true);
    local.view.setUint32(22, big ? MAX32 : src.size, true);
    local.view.setUint16(26, name.length, true);
    local.view.setUint16(28, big ? 20 : 0, true);
    local.bytes.set(name, 30);
    if (big) {
      const x = 30 + name.length;
      local.view.setUint16(x, 1, true);
      local.view.setUint16(x + 2, 16, true);
      local.view.setBigUint64(x + 4, BigInt(src.size), true);
      local.view.setBigUint64(x + 12, BigInt(src.size), true);
    }
    yield local.bytes;

    let written = 0;
    for await (const chunk of src.chunks()) {
      written += chunk.length;
      yield chunk as Uint8Array<ArrayBuffer>;
    }
    if (written !== src.size) throw new ZipError(`"${src.name}" changed size while being saved`);

    const extraLen = (big ? 16 : 0) + (bigOffset ? 8 : 0);
    const cd = header(46 + name.length + (extraLen ? 4 + extraLen : 0));
    cd.view.setUint32(0, 0x02014b50, true);
    cd.view.setUint16(4, 45, true);
    cd.view.setUint16(6, extraLen ? 45 : 20, true);
    cd.view.setUint16(8, 0x0800, true);
    cd.view.setUint16(10, 0, true);
    cd.view.setUint32(12, 0x00210000, true);
    cd.view.setUint32(16, src.crc32, true);
    cd.view.setUint32(20, big ? MAX32 : src.size, true);
    cd.view.setUint32(24, big ? MAX32 : src.size, true);
    cd.view.setUint16(28, name.length, true);
    cd.view.setUint16(30, extraLen ? 4 + extraLen : 0, true);
    cd.view.setUint32(42, bigOffset ? MAX32 : offset, true);
    cd.bytes.set(name, 46);
    if (extraLen) {
      let x = 46 + name.length;
      cd.view.setUint16(x, 1, true);
      cd.view.setUint16(x + 2, extraLen, true);
      x += 4;
      if (big) {
        cd.view.setBigUint64(x, BigInt(src.size), true);
        cd.view.setBigUint64(x + 8, BigInt(src.size), true);
        x += 16;
      }
      if (bigOffset) cd.view.setBigUint64(x, BigInt(offset), true);
    }
    central.push(cd.bytes);
    offset += local.bytes.length + src.size;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const c of central) {
    cdSize += c.length;
    yield c as Uint8Array<ArrayBuffer>;
  }
  const count = sources.length;
  const zip64 = anyZip64 || count >= 0xffff || cdOffset >= MAX32 || cdSize >= MAX32;
  if (zip64) {
    const rec = header(56 + 20);
    rec.view.setUint32(0, 0x06064b50, true);
    rec.view.setBigUint64(4, 44n, true);
    rec.view.setUint16(12, 45, true);
    rec.view.setUint16(14, 45, true);
    rec.view.setBigUint64(24, BigInt(count), true);
    rec.view.setBigUint64(32, BigInt(count), true);
    rec.view.setBigUint64(40, BigInt(cdSize), true);
    rec.view.setBigUint64(48, BigInt(cdOffset), true);
    rec.view.setUint32(56, 0x07064b50, true);
    rec.view.setBigUint64(64, BigInt(cdOffset + cdSize), true);
    rec.view.setUint32(72, 1, true);
    yield rec.bytes;
  }
  const end = header(22);
  end.view.setUint32(0, 0x06054b50, true);
  end.view.setUint16(8, Math.min(count, 0xffff), true);
  end.view.setUint16(10, Math.min(count, 0xffff), true);
  end.view.setUint32(12, Math.min(cdSize, MAX32), true);
  end.view.setUint32(16, Math.min(cdOffset, MAX32), true);
  yield end.bytes;
}

export type RangeReader = (offset: number, length: number) => Promise<Uint8Array>;

/** Lists the entries of a stored ZIP by reading only its directory. */
export async function readZipDirectory(read: RangeReader, totalSize: number): Promise<ZipEntry[]> {
  const tailLen = Math.min(totalSize, 65557);
  const tail = await read(totalSize - tailLen, tailLen);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('Not a ZIP file');
  let count = tv.getUint16(eocd + 10, true);
  let cdSize = tv.getUint32(eocd + 12, true);
  let cdOffset = tv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === MAX32 || cdOffset === MAX32) {
    const loc = eocd - 20;
    if (loc < 0 || tv.getUint32(loc, true) !== 0x07064b50) throw new ZipError('Damaged ZIP64 file');
    const recOffset = Number(tv.getBigUint64(loc + 8, true));
    const rec = await read(recOffset, 56);
    const rv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    if (rv.getUint32(0, true) !== 0x06064b50) throw new ZipError('Damaged ZIP64 file');
    count = Number(rv.getBigUint64(32, true));
    cdSize = Number(rv.getBigUint64(40, true));
    cdOffset = Number(rv.getBigUint64(48, true));
  }
  const cd = await read(cdOffset, cdSize);
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cv.getUint32(p, true) !== 0x02014b50) throw new ZipError('Damaged ZIP directory');
    const method = cv.getUint16(p + 10, true);
    const crc = cv.getUint32(p + 16, true);
    let size = cv.getUint32(p + 24, true);
    const comp = cv.getUint32(p + 20, true);
    const nameLen = cv.getUint16(p + 28, true);
    const extraLen = cv.getUint16(p + 30, true);
    const commentLen = cv.getUint16(p + 32, true);
    let lho = cv.getUint32(p + 42, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
    let x = p + 46 + nameLen;
    const extraEnd = x + extraLen;
    while (x + 4 <= extraEnd) {
      const id = cv.getUint16(x, true);
      const len = cv.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (size === MAX32) {
          size = Number(cv.getBigUint64(q, true));
          q += 8;
        }
        if (comp === MAX32) q += 8;
        if (lho === MAX32) lho = Number(cv.getBigUint64(q, true));
      }
      x += 4 + len;
    }
    if (method !== 0) throw new ZipError(`"${name}" is compressed; only stored entries are supported`);
    const lh = await read(lho, 30);
    const lv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    if (lv.getUint32(0, true) !== 0x04034b50) throw new ZipError('Damaged ZIP entry');
    entries.push({ name, offset: lho + 30 + lv.getUint16(26, true) + lv.getUint16(28, true), size, crc32: crc });
    p = extraEnd + commentLen;
  }
  return entries;
}
