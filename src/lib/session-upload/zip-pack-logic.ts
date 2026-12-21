// Several recordings picked, dropped or shared at once (a Discord bot's
// tracks saved one by one, a phone's voice memos) travel as one zip of
// tracks, the shape the server already reads (zip-logic.ts): one upload,
// resumable like any other, each file one person's track. The zip is laid
// out here and filled in by the page as it sends, so nothing is held in
// memory but the piece on its way. Stored, not deflated: recordings are
// compressed already. Pure: the caller reads the bytes.

export type PackEntry = { name: string; size: number; lastModified: number };

// One stretch of the zip, in order. A header, descriptor or directory is
// bytes the packer writes; data is a slice of the entry's own file.
export type PackSegment =
  | { kind: "header"; entry: number; start: number; bytes: Uint8Array }
  | { kind: "data"; entry: number; start: number; size: number }
  | { kind: "descriptor"; entry: number; start: number; size: number }
  | { kind: "directory"; start: number; size: number };

export type PackLayout = { names: string[]; segments: PackSegment[]; size: number; offsets: number[] };

// The upload's own limit (2 GB) keeps every offset within the 4 GB a plain
// zip addresses, so no ZIP64 record is written.

const LOCAL = 0x04034b50;
const DESCRIPTOR = 0x08074b50;
const CENTRAL = 0x02014b50;
const EOCD = 0x06054b50;
// Bit 3: sizes and checksum follow the data. Bit 11: names are UTF-8.
const FLAGS = 0x0808;
const VERSION = 20;
const DESCRIPTOR_BYTES = 16;

// The checksum table, built once.
const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

// A running CRC-32: start from CRC_START, feed every byte in order, finish
// with crcValue.
export const CRC_START = 0xffffffff;

export function crcUpdate(state: number, bytes: Uint8Array): number {
  let c = state >>> 0;
  for (let index = 0; index < bytes.length; index += 1) c = TABLE[(c ^ bytes[index]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

export function crcValue(state: number): number {
  return (state ^ 0xffffffff) >>> 0;
}

// Names as they go in the zip: no folders, nothing a file name cannot
// hold, and no two alike (the server reads each as a person's track).
export function trackNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, index) => {
    let name = (raw.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f]/g, "").trim() || `track-${index + 1}`;
    if (name.length > 180) name = name.slice(-180);
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let copy = 2; used.has(candidate.toLowerCase()); copy += 1) candidate = `${stem} (${copy})${extension}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

// MS-DOS date and time, the zip's own clock (local time, two-second steps).
export function dosDateTime(ms: number): { time: number; date: number } {
  const when = new Date(Number.isFinite(ms) && ms > 0 ? ms : Date.now());
  const year = Math.min(2107, Math.max(1980, when.getFullYear()));
  return {
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  };
}

function header(name: Uint8Array, entry: PackEntry): Uint8Array {
  const bytes = new Uint8Array(30 + name.length);
  const view = new DataView(bytes.buffer);
  const { time, date } = dosDateTime(entry.lastModified);
  view.setUint32(0, LOCAL, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, FLAGS, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, time, true);
  view.setUint16(12, date, true);
  // Checksum and sizes wait for the descriptor (bit 3).
  view.setUint16(26, name.length, true);
  view.setUint16(28, 0, true);
  bytes.set(name, 30);
  return bytes;
}

// Where every stretch of the zip lies, before a byte of it is read.
export function packLayout(entries: PackEntry[]): PackLayout {
  const names = trackNames(entries.map((entry) => entry.name));
  const encoder = new TextEncoder();
  const segments: PackSegment[] = [];
  const offsets: number[] = [];
  let at = 0;
  entries.forEach((entry, index) => {
    offsets.push(at);
    const bytes = header(encoder.encode(names[index]), entry);
    segments.push({ kind: "header", entry: index, start: at, bytes });
    at += bytes.length;
    segments.push({ kind: "data", entry: index, start: at, size: entry.size });
    at += entry.size;
    segments.push({ kind: "descriptor", entry: index, start: at, size: DESCRIPTOR_BYTES });
    at += DESCRIPTOR_BYTES;
  });
  const directory = names.reduce((sum, name) => sum + 46 + encoder.encode(name).length, 0) + 22;
  segments.push({ kind: "directory", start: at, size: directory });
  return { names, segments, size: at + directory, offsets };
}

export function descriptorBytes(crc: number, size: number): Uint8Array {
  const bytes = new Uint8Array(DESCRIPTOR_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, DESCRIPTOR, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return bytes;
}

// The table of contents and the end record, once every checksum is known.
export function directoryBytes(layout: PackLayout, entries: PackEntry[], crcs: number[]): Uint8Array {
  const encoder = new TextEncoder();
  const names = layout.names.map((name) => encoder.encode(name));
  const size = names.reduce((sum, name) => sum + 46 + name.length, 0);
  const bytes = new Uint8Array(size + 22);
  const view = new DataView(bytes.buffer);
  let at = 0;
  names.forEach((name, index) => {
    const { time, date } = dosDateTime(entries[index].lastModified);
    view.setUint32(at, CENTRAL, true);
    view.setUint16(at + 4, VERSION, true);
    view.setUint16(at + 6, VERSION, true);
    view.setUint16(at + 8, FLAGS, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, time, true);
    view.setUint16(at + 14, date, true);
    view.setUint32(at + 16, crcs[index] >>> 0, true);
    view.setUint32(at + 20, entries[index].size, true);
    view.setUint32(at + 24, entries[index].size, true);
    view.setUint16(at + 28, name.length, true);
    view.setUint32(at + 42, layout.offsets[index], true);
    bytes.set(name, at + 46);
    at += 46 + name.length;
  });
  const directoryStart = layout.segments[layout.segments.length - 1].start;
  view.setUint32(at, EOCD, true);
  view.setUint16(at + 8, names.length, true);
  view.setUint16(at + 10, names.length, true);
  view.setUint32(at + 12, size, true);
  view.setUint32(at + 16, directoryStart, true);
  return bytes;
}
