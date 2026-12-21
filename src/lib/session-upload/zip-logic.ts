// The table of contents of a zip, read from its end. A Discord recording
// bot hands a session over as a zip of one track per person; the tracks
// are unpacked one at a time from the file on disk, so a 2 GB archive is
// never held in memory (JSZip, which the workshop uses, reads it whole).
// Pure: the caller reads the bytes.

export type ZipEntry = {
  name: string;
  // 0 stored, 8 deflated; anything else is refused.
  method: number;
  compressedBytes: number;
  bytes: number;
  // Where the entry's local header starts.
  headerOffset: number;
};

export class ZipError extends Error {}

const EOCD = 0x06054b50;
const EOCD64 = 0x06064b50;
const EOCD64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

function u16(bytes: Uint8Array, at: number): number {
  return bytes[at] | (bytes[at + 1] << 8);
}
function u32(bytes: Uint8Array, at: number): number {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
}
function u64(bytes: Uint8Array, at: number): number {
  return u32(bytes, at) + u32(bytes, at + 4) * 2 ** 32;
}

// The last 64 KB of the file hold the end record (its comment is at most
// 65,535 bytes). Returns where the directory is and how big.
export function findDirectory(tail: Uint8Array, tailOffset: number): { offset: number; bytes: number; entries: number } {
  for (let at = tail.length - 22; at >= 0; at -= 1) {
    if (u32(tail, at) !== EOCD) continue;
    let entries = u16(tail, at + 10);
    let bytes = u32(tail, at + 12);
    let offset = u32(tail, at + 16);
    // A ZIP64 archive points past the 32-bit fields to its own record.
    const locator = at - 20;
    if (locator >= 0 && u32(tail, locator) === EOCD64_LOCATOR) {
      const record = u64(tail, locator + 8) - tailOffset;
      if (record >= 0 && record + 56 <= tail.length && u32(tail, record) === EOCD64) {
        entries = u64(tail, record + 32);
        bytes = u64(tail, record + 40);
        offset = u64(tail, record + 48);
      }
    }
    return { offset, bytes, entries };
  }
  throw new ZipError("That zip is damaged or still downloading: its table of contents is missing.");
}

export function readDirectory(directory: Uint8Array): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let at = 0;
  const decoder = new TextDecoder();
  while (at + 46 <= directory.length && u32(directory, at) === CENTRAL) {
    const flags = u16(directory, at + 8);
    const method = u16(directory, at + 10);
    let compressedBytes = u32(directory, at + 20);
    let bytes = u32(directory, at + 24);
    const nameLength = u16(directory, at + 28);
    const extraLength = u16(directory, at + 30);
    const commentLength = u16(directory, at + 32);
    let headerOffset = u32(directory, at + 42);
    const name = decoder.decode(directory.subarray(at + 46, at + 46 + nameLength));
    // ZIP64 sizes live in the extra field when the 32-bit ones are full.
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const id = u16(directory, extra);
      const size = u16(directory, extra + 2);
      if (id === 0x0001) {
        let field = extra + 4;
        if (bytes === 0xffffffff) {
          bytes = u64(directory, field);
          field += 8;
        }
        if (compressedBytes === 0xffffffff) {
          compressedBytes = u64(directory, field);
          field += 8;
        }
        if (headerOffset === 0xffffffff) {
          headerOffset = u64(directory, field);
        }
      }
      extra += 4 + size;
    }
    if (flags & 0x1) {
      throw new ZipError("That zip is password-protected. Unpack it and upload the tracks, or zip them again without a password.");
    }
    entries.push({ name, method, compressedBytes, bytes, headerOffset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

// Where an entry's data starts, from its local header (whose name and
// extra lengths may differ from the directory's).
export function dataOffset(localHeader: Uint8Array, headerOffset: number): number {
  if (u32(localHeader, 0) !== LOCAL) {
    throw new ZipError("That zip is damaged: a track's header is missing.");
  }
  return headerOffset + 30 + u16(localHeader, 26) + u16(localHeader, 28);
}

// The tracks worth transcribing: sound files, not the folders, a bot's
// info.txt, or a Mac's hidden copies.
export function audioEntries(entries: ZipEntry[], isAudio: (name: string) => boolean): ZipEntry[] {
  return entries.filter((entry) => {
    const base = entry.name.split("/").pop() ?? "";
    return !entry.name.endsWith("/") && !entry.name.startsWith("__MACOSX/") && !base.startsWith("._") && isAudio(base) && entry.bytes > 0;
  });
}

export function looksLikeZip(head: Uint8Array): boolean {
  return head.length >= 4 && u32(head, 0) === LOCAL;
}
