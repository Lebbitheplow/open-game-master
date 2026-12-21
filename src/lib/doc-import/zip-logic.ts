// A zip file's directory, read from its bytes: the Word documents and notes
// archives the adventure import takes are zips, and their words are all it
// needs from them. Read here rather than with a zip library so the page
// (and the apps, which carry only the packages their own repository
// lists) needs nothing more than the platform's own inflate
// (DecompressionStream "deflate-raw", read-document.ts). Stored and
// deflated entries are read; anything else (ZIP64, encryption, another
// method) is named, never guessed at. Pure.

export type ZipEntry = {
  name: string;
  // 0 stored, 8 deflated.
  method: number;
  compressedSize: number;
  size: number;
  // Where the entry's local header starts.
  offset: number;
  directory: boolean;
  encrypted: boolean;
};

export class ZipRefusal extends Error {}

// One entry's largest inflated size read: a Word body or a note is well
// under it, and a zip bomb is not read past it.
export const ZIP_ENTRY_MAX = 64 * 1024 * 1024;
export const ZIP_ENTRIES_MAX = 20_000;

const u16 = (bytes: Uint8Array, at: number) => bytes[at] | (bytes[at + 1] << 8);
const u32 = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

export function readZipDirectory(bytes: Uint8Array): ZipEntry[] {
  // The end-of-directory record is in the last 64 KB (its comment is at
  // most 65,535 bytes), found from the end.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65_535); at -= 1) {
    if (u32(bytes, at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipRefusal("That file is not a readable zip.");
  const count = u16(bytes, end + 10);
  const start = u32(bytes, end + 16);
  if (count === 0xffff || start === 0xffffffff) throw new ZipRefusal("That zip is too large to read here (ZIP64). Zip fewer notes at a time.");
  if (count > ZIP_ENTRIES_MAX) throw new ZipRefusal("That zip holds more files than an import reads.");
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder("utf-8");
  let at = start;
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || u32(bytes, at) !== 0x02014b50) throw new ZipRefusal("That zip's directory is damaged.");
    const flags = u16(bytes, at + 8);
    const method = u16(bytes, at + 10);
    const compressedSize = u32(bytes, at + 20);
    const size = u32(bytes, at + 24);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const offset = u32(bytes, at + 42);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, "/");
    entries.push({ name, method, compressedSize, size, offset, directory: name.endsWith("/"), encrypted: (flags & 1) === 1 });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

// An entry's stored bytes, as they sit in the file (still deflated for
// method 8).
export function zipEntryData(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  if (entry.encrypted) throw new ZipRefusal(`${entry.name} is locked with a password, so it cannot be read.`);
  if (entry.method !== 0 && entry.method !== 8) throw new ZipRefusal(`${entry.name} is packed in a way this import does not read.`);
  if (entry.size > ZIP_ENTRY_MAX) throw new ZipRefusal(`${entry.name} is larger than an import reads.`);
  const at = entry.offset;
  if (at + 30 > bytes.length || u32(bytes, at) !== 0x04034b50) throw new ZipRefusal("That zip is damaged.");
  const data = at + 30 + u16(bytes, at + 26) + u16(bytes, at + 28);
  if (data + entry.compressedSize > bytes.length) throw new ZipRefusal("That zip is cut short.");
  return bytes.subarray(data, data + entry.compressedSize);
}

export type Inflate = (deflated: Uint8Array) => Promise<Uint8Array>;

// An entry's bytes, inflated by the platform's own inflate.
export async function readZipEntry(bytes: Uint8Array, entry: ZipEntry, inflate: Inflate): Promise<Uint8Array> {
  const data = zipEntryData(bytes, entry);
  const out = entry.method === 0 ? data : await inflate(data);
  if (out.length > ZIP_ENTRY_MAX) throw new ZipRefusal(`${entry.name} is larger than an import reads.`);
  return out;
}

export async function readZipText(bytes: Uint8Array, entry: ZipEntry, inflate: Inflate): Promise<string> {
  return new TextDecoder("utf-8").decode(await readZipEntry(bytes, entry, inflate));
}
