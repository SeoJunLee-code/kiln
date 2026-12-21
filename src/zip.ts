// Zip files without a dependency: read one (the central directory), write one, and copy
// another zip's entries into a new one byte for byte (the Electron zip is put around a
// game that way, its symlinks and file modes kept as they were). No zip64: the files this
// writes and reads stay under 4 GB and 65535 entries, and a zip that needs it is refused.
import { closeSync, mkdirSync, openSync, readSync, symlinkSync, writeFileSync, chmodSync, fstatSync, writeSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export type Entry = {
  name: string;
  /** 0 stored, 8 deflate. */
  method: number;
  crc: number;
  size: number;
  /** The bytes as stored in the zip (compressed when method is 8). */
  data: Buffer;
  /** Unix mode (file type and permissions) in the high 16 bits, as zip keeps it; 0 if none. */
  mode: number;
  /** DOS time and date, as zip keeps them. */
  time: number;
  date: number;
};

// 1980-01-01 00:00, the first date zip can say: a zip written twice from the same files is the same bytes.
const DATE = (0 << 9) | (1 << 5) | 1;

/** A file to put in a zip: deflated if that makes it smaller. */
export function entry(name: string, bytes: Buffer, mode = 0o100644): Entry {
  const packed = deflateRawSync(bytes, { level: 9 });
  const stored = packed.length >= bytes.length;
  return { name, method: stored ? 0 : 8, crc: crc32(bytes), size: bytes.length, data: stored ? bytes : packed, mode, time: 0, date: DATE };
}

/** Every entry of a zip, in its order, with the bytes as stored. */
export function readZip(file: string): Entry[] {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const read = (at: number, n: number): Buffer => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, at); return b; };
    const tail = read(Math.max(0, size - 65557), Math.min(size, 65557));
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0) throw new Error(`${file} is not a zip`);
    const count = tail.readUInt16LE(end + 10), dirSize = tail.readUInt32LE(end + 12), dirAt = tail.readUInt32LE(end + 16);
    if (count === 0xffff || dirAt === 0xffffffff) throw new Error(`${file} needs zip64, which is not read`);
    const dir = read(dirAt, dirSize);
    const out: Entry[] = [];
    for (let p = 0, i = 0; i < count; i++) {
      if (dir.readUInt32LE(p) !== 0x02014b50) throw new Error(`${file}: bad central directory`);
      const method = dir.readUInt16LE(p + 10), time = dir.readUInt16LE(p + 12), date = dir.readUInt16LE(p + 14);
      const crc = dir.readUInt32LE(p + 16), packed = dir.readUInt32LE(p + 20), sz = dir.readUInt32LE(p + 24);
      const nameLen = dir.readUInt16LE(p + 28), extraLen = dir.readUInt16LE(p + 30), commentLen = dir.readUInt16LE(p + 32);
      const madeBy = dir.readUInt16LE(p + 4) >> 8, external = dir.readUInt32LE(p + 38), local = dir.readUInt32LE(p + 42);
      const name = dir.subarray(p + 46, p + 46 + nameLen).toString('utf8');
      const head = read(local, 30);
      const dataAt = local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      // Made on Unix (3): the high half of the external attributes is the file's mode.
      out.push({ name, method, crc, size: sz, data: read(dataAt, packed), mode: madeBy === 3 ? external >>> 16 : 0, time, date });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  } finally { closeSync(fd); }
}

/** Write entries as a zip, in the order given. Returns its size. */
export function writeZip(file: string, entries: Entry[]): number {
  mkdirSync(dirname(resolve(file)), { recursive: true });
  const fd = openSync(file, 'w');
  try {
    let at = 0;
    const put = (b: Buffer): void => { writeSync(fd, b); at += b.length; };
    const central: Buffer[] = [];
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8');
      if (at > 0xffffffff || e.data.length > 0xffffffff) throw new Error('a zip this large needs zip64, which is not written');
      // Flag 0x800: the name is UTF-8.
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(e.method, 8);
      local.writeUInt16LE(e.time, 10); local.writeUInt16LE(e.date, 12); local.writeUInt32LE(e.crc >>> 0, 14);
      local.writeUInt32LE(e.data.length, 18); local.writeUInt32LE(e.size, 22); local.writeUInt16LE(name.length, 26);
      const offset = at;
      put(local); put(name); put(e.data);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8);
      c.writeUInt16LE(e.method, 10); c.writeUInt16LE(e.time, 12); c.writeUInt16LE(e.date, 14); c.writeUInt32LE(e.crc >>> 0, 16);
      c.writeUInt32LE(e.data.length, 20); c.writeUInt32LE(e.size, 24); c.writeUInt16LE(name.length, 28);
      // External attributes: the Unix mode above, and the DOS directory bit for a directory.
      c.writeUInt32LE(((e.mode << 16) | (e.name.endsWith('/') ? 0x10 : 0)) >>> 0, 38); c.writeUInt32LE(offset, 42);
      central.push(c, name);
    }
    if (entries.length > 0xfffe) throw new Error('too many entries for a zip without zip64');
    const dirAt = at;
    for (const b of central) put(b);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(at - dirAt, 12); end.writeUInt32LE(dirAt, 16);
    put(end);
    return at;
  } finally { closeSync(fd); }
}

/** The uncompressed bytes of an entry. */
export function unpack(e: Entry): Buffer {
  const bytes = e.method === 0 ? e.data : e.method === 8 ? inflateRawSync(e.data) : undefined;
  if (!bytes) throw new Error(`${e.name}: compression ${e.method} is not read`);
  if (crc32(bytes) !== e.crc >>> 0) throw new Error(`${e.name}: CRC differs`);
  return bytes;
}

/** Unpack a zip into `dir`, keeping symlinks and the executable bit where the system has them. */
export function extractZip(file: string, dir: string): string[] {
  const root = resolve(dir) + sep, names: string[] = [];
  for (const e of readZip(file)) {
    const to = resolve(root, e.name);
    if (!to.startsWith(root) && to + sep !== root) throw new Error(`${e.name} points outside the folder`);
    names.push(e.name);
    if (e.name.endsWith('/')) { mkdirSync(to, { recursive: true }); continue; }
    mkdirSync(dirname(to), { recursive: true });
    const type = e.mode & 0o170000;
    if (type === 0o120000 && process.platform !== 'win32') { symlinkSync(unpack(e).toString('utf8'), to); continue; }
    writeFileSync(to, unpack(e));
    if (e.mode & 0o111 && process.platform !== 'win32') chmodSync(to, e.mode & 0o777);
  }
  return names;
}

export const joinZip = (...parts: string[]): string => join(...parts).split(sep).join('/');
