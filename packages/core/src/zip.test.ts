import { describe, expect, it } from 'vitest';
import { ZipError, type ZipSource, crc32End, crc32Start, crc32Update, readZipDirectory, writeZip } from './zip';

const bytes = (s: string) => new TextEncoder().encode(s);

function source(name: string, data: Uint8Array, chunk = 7): ZipSource {
  return {
    name,
    size: data.length,
    crc32: crc32End(crc32Update(crc32Start, data)),
    async *chunks() {
      for (let i = 0; i < data.length; i += chunk) yield data.subarray(i, i + chunk);
    },
  };
}

async function build(sources: ZipSource[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const p of writeZip(sources)) parts.push(p.slice());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('zip container', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32End(crc32Update(crc32Start, bytes('123456789')))).toBe(0xcbf43926);
    // Fed in pieces gives the same answer.
    let c = crc32Start;
    c = crc32Update(c, bytes('1234'));
    c = crc32Update(c, bytes('56789'));
    expect(crc32End(c)).toBe(0xcbf43926);
  });

  it('round-trips entries, including Hindi names, and exposes data by offset', async () => {
    const media = new Uint8Array(5000).map((_, i) => (i * 31) & 0xff);
    const zip = await build([source('project.json', bytes('{"a":1}')), source('media/मेरा वीडियो.mp4', media), source('empty', new Uint8Array(0))]);
    const read = async (o: number, n: number) => zip.subarray(o, o + n);
    const dir = await readZipDirectory(read, zip.length);
    expect(dir.map((e) => [e.name, e.size])).toEqual([['project.json', 7], ['media/मेरा वीडियो.mp4', 5000], ['empty', 0]]);
    expect(new TextDecoder().decode(zip.subarray(dir[0]!.offset, dir[0]!.offset + dir[0]!.size))).toBe('{"a":1}');
    expect(zip.subarray(dir[1]!.offset, dir[1]!.offset + 5000)).toEqual(media);
    expect(dir[1]!.crc32).toBe(crc32End(crc32Update(crc32Start, media)));
  });

  it('rejects files that are not ZIPs and sources that lie about their size', async () => {
    const junk = bytes('definitely not a zip file, just some text that is long enough');
    await expect(readZipDirectory(async (o, n) => junk.subarray(o, o + n), junk.length)).rejects.toThrow(ZipError);
    const liar = { ...source('x', bytes('abc')), size: 10 };
    await expect(build([liar])).rejects.toThrow(/changed size/);
  });
});
