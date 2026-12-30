// The title and artist a music file carries, read so a song a table drops in
// itself has its own name in the Sound panel (issue 1683). Its file name
// cannot say: the library takes "battle-3.mp3", so whatever the file was
// called before is gone.
//
// Ogg and Opus comments, mp3 ID3 (2.2 to 2.4, and the old 128 bytes at the
// end), a WAV's INFO list and an m4a's iTunes atoms. Pure, like
// loop-points-logic.ts beside it: it reads through a byte reader, and a file
// it cannot make sense of has no title, never an error.
import {
  ascii,
  oggHeaderPackets,
  syncsafe,
  u32,
  u32be,
  vorbisComments,
  type ByteReader,
} from "@/lib/ambience/loop-points-logic";

export type SongTags = { title: string; artist: string };

const MAX_TEXT = 200;
// A text frame longer than this is not a title.
const MAX_FRAME = 4096;
// A whole ID3 tag read at once, which only an unsynchronised one needs; more
// is a cover picture too large to be worth it.
const MAX_WHOLE_TAG = 8 * 1024 * 1024;

// One line of plain text: control characters and runs of space folded, and
// never longer than the panel's row could show.
export function tidyText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\ufeff\ufffd]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT).trim();
}

function found(title: string | undefined, artist: string | undefined): SongTags | null {
  const name = tidyText(title ?? "");
  return name ? { title: name, artist: tidyText(artist ?? "") } : null;
}

// ---- Ogg (Vorbis and Opus) ----

function oggTags(reader: ByteReader): SongTags | null {
  const [, comment] = oggHeaderPackets(reader);
  if (!comment) {
    return null;
  }
  const from = ascii(comment, 0, 8) === "OpusTags" ? 8 : ascii(comment, 1, 6) === "vorbis" ? 7 : 0;
  if (!from) {
    return null;
  }
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(vorbisComments(comment, from))) {
    tags[key.trim().toUpperCase()] = value;
  }
  return found(tags.TITLE, tags.ARTIST);
}

// ---- mp3 (ID3) ----

// "Unsynchronisation" puts a zero after every 0xFF so an old player never
// takes the tag for sound; UTF-16 text starts with 0xFF, so it matters here.
function resync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let length = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    out[length] = bytes[at];
    length += 1;
    if (bytes[at] === 0xff && bytes[at + 1] === 0) {
      at += 1;
    }
  }
  return out.subarray(0, length);
}

// An ID3 text frame: a byte naming the encoding, then the text. 2.4 may hold
// several values with a zero between them; the first is the one shown.
function frameText(payload: Uint8Array): string {
  const encoding = payload[0];
  const label = encoding === 3 ? "utf-8" : encoding === 2 ? "utf-16be" : encoding === 1 ? "utf-16" : "latin1";
  return new TextDecoder(label).decode(payload.subarray(1)).split("\0").find((part) => part.trim()) ?? "";
}

const TITLE_FRAMES = new Set(["TIT2", "TT2"]);
const ARTIST_FRAMES = new Set(["TPE1", "TP1"]);

function id3v2(reader: ByteReader): SongTags | null {
  if (reader.size < 10) {
    return null;
  }
  const head = reader.read(0, 10);
  const major = head[3];
  if (ascii(head, 0, 3) !== "ID3" || major < 2 || major > 4) {
    return null;
  }
  const flags = head[5];
  const length = Math.min(syncsafe(head, 6), reader.size - 10);
  // Before 2.4 the whole tag is unsynchronised at once, frame headers
  // included, so it is read whole and put back first.
  const whole = major < 4 && (flags & 0x80) !== 0;
  if (whole && length > MAX_WHOLE_TAG) {
    return null;
  }
  const body = whole ? resync(reader.read(10, length)) : null;
  const size = body ? body.length : length;
  const read = (at: number, count: number) => (body ? body.subarray(at, at + count) : reader.read(10 + at, count));
  let at = 0;
  if (major > 2 && (flags & 0x40) !== 0) {
    // The extended header, whose length counts itself in 2.4 and not in 2.3.
    const extended = read(0, 4);
    at = major === 4 ? syncsafe(extended, 0) : 4 + u32be(extended, 0);
  }
  const header = major === 2 ? 6 : 10;
  let title: string | undefined;
  let artist: string | undefined;
  // A frame's data is read only for the two wanted here: a cover picture is
  // skipped, not loaded.
  while (at + header <= size && (title === undefined || artist === undefined)) {
    const frame = read(at, header);
    const id = ascii(frame, 0, major === 2 ? 3 : 4);
    const bytes = major === 2 ? (frame[3] << 16) | (frame[4] << 8) | frame[5] : major === 4 ? syncsafe(frame, 4) : u32be(frame, 4);
    if (!/^[A-Z0-9]{3,4}$/.test(id) || bytes <= 0) {
      break;
    }
    const wanted = TITLE_FRAMES.has(id) || ARTIST_FRAMES.has(id);
    if (wanted && bytes <= MAX_FRAME) {
      let payload = read(at + header, bytes);
      if (major === 4) {
        // A 2.4 frame says for itself whether it is unsynchronised, and may
        // carry its real length in front.
        payload = payload.subarray((frame[9] & 0x01) !== 0 ? 4 : 0);
        payload = (frame[9] & 0x02) !== 0 ? resync(payload) : payload;
      }
      if (TITLE_FRAMES.has(id)) {
        title = frameText(payload);
      } else {
        artist = frameText(payload);
      }
    }
    at += header + bytes;
  }
  return found(title, artist);
}

// The tag of the 1990s: 128 bytes at the very end, 30 to a field.
function id3v1(reader: ByteReader): SongTags | null {
  if (reader.size < 128) {
    return null;
  }
  const tail = reader.read(reader.size - 128, 128);
  if (ascii(tail, 0, 3) !== "TAG") {
    return null;
  }
  const field = (from: number) => new TextDecoder("latin1").decode(tail.subarray(from, from + 30)).split("\0")[0];
  return found(field(3), field(33));
}

// ---- WAV (the INFO list) ----

function wavTags(reader: ByteReader): SongTags | null {
  if (reader.size < 12) {
    return null;
  }
  const riff = reader.read(0, 12);
  if (ascii(riff, 0, 4) !== "RIFF" || ascii(riff, 8, 4) !== "WAVE") {
    return null;
  }
  for (let at = 12; at + 8 <= reader.size; ) {
    const head = reader.read(at, 8);
    const size = u32(head, 4);
    if (ascii(head, 0, 4) === "LIST" && size >= 4 && size <= MAX_WHOLE_TAG) {
      const list = reader.read(at + 8, size);
      if (ascii(list, 0, 4) === "INFO") {
        const info: Record<string, string> = {};
        for (let entry = 4; entry + 8 <= list.length; ) {
          const length = u32(list, entry + 4);
          // Written without an encoding: UTF-8 by today's tools, and a name
          // in plain English reads the same either way.
          info[ascii(list, entry, 4)] = new TextDecoder().decode(list.subarray(entry + 8, entry + 8 + length));
          entry += 8 + length + (length % 2);
        }
        return found(info.INAM, info.IART);
      }
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

// ---- m4a (moov > udta > meta > ilst) ----

type Atom = { from: number; end: number };

function atom(reader: ByteReader, within: Atom, name: string): Atom | null {
  for (let at = within.from; at + 8 <= within.end; ) {
    const head = reader.read(at, 16);
    let header = 8;
    let size = u32be(head, 0);
    if (size === 1 && head.length === 16) {
      // Its length in eight bytes, as a long recording's sound has.
      size = u32be(head, 8) * 2 ** 32 + u32be(head, 12);
      header = 16;
    } else if (size === 0) {
      size = within.end - at;
    }
    if (size < header) {
      return null;
    }
    if (ascii(head, 4, 4) === name) {
      return { from: at + header, end: Math.min(at + size, within.end) };
    }
    at += size;
  }
  return null;
}

function m4aTags(reader: ByteReader): SongTags | null {
  let at: Atom | null = { from: 0, end: reader.size };
  for (const name of ["moov", "udta", "meta", "ilst"]) {
    at = at && atom(reader, at, name);
    // "meta" opens with four bytes of version before its own atoms.
    if (at && name === "meta") {
      at = { from: at.from + 4, end: at.end };
    }
  }
  const list = at;
  const text = (name: string) => {
    const item = list && atom(reader, list, name);
    const data = item && atom(reader, item, "data");
    // Eight bytes of type and locale stand before the text.
    return data && data.end - data.from <= MAX_FRAME ? new TextDecoder().decode(reader.read(data.from + 8, data.end - data.from - 8)) : undefined;
  };
  return found(text("\u00a9nam"), text("\u00a9ART"));
}

// The title and artist a file carries, by its extension; null when it
// carries no title.
export function readSongTags(reader: ByteReader, extension: string): SongTags | null {
  try {
    switch (extension.toLowerCase()) {
      case ".ogg":
      case ".opus":
        return oggTags(reader);
      case ".mp3":
        return id3v2(reader) ?? id3v1(reader);
      case ".wav":
        return wavTags(reader);
      case ".m4a":
        return m4aTags(reader);
      default:
        return null;
    }
  } catch {
    return null;
  }
}
