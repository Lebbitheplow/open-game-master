// Which writing the story PDF can set beyond the book's own typefaces, and
// which typeface sets it. The book's Source Serif and Cinzel cover Latin,
// Greek and Cyrillic; a table that writes names, titles or talk in Chinese,
// Japanese, Korean, Thai, Hebrew or Arabic needs another face for those
// letters, found on the host or fetched once (pdf-fonts.ts).
//
// What pdf-lib and its fontkit can set decides the list, measured on the
// fonts themselves (2026-12-21):
// - Only TrueType outlines (a `glyf` table) subset cleanly. fontkit writes a
//   broken font from CFF outlines (the .otf Noto CJK, Hiragino) and cannot
//   read CFF2 at all (the variable Noto CJK most Linux hosts install).
// - Devanagari and the other Indic scripts, Khmer, and the scripts fontkit
//   hands its "universal" shaper throw inside that shaper (it needs a
//   generator runtime the package does not ship), and pdf-lib drops the
//   mark offsets those scripts place their vowel signs with. A face is
//   never asked to set them, so an export with them keeps the book's empty
//   boxes and says so, instead of failing.
// - Emoji fonts draw few of their glyphs once subset (Noto Emoji), and the
//   colour ones are pictures. Emoji stay boxes too.

export type Script = "han" | "kana" | "hangul" | "thai" | "hebrew" | "arabic";

// Writing the PDF cannot set yet, named for the export's warning.
export type UnsetScript = "indic" | "khmer" | "lao" | "tibetan" | "myanmar" | "emoji" | "other";

type Range = [number, number, Script | UnsetScript];

// First match wins: the halfwidth katakana and hangul sit inside the
// fullwidth forms block, so they come before it.
const RANGES: Range[] = [
  [0x0590, 0x05ff, "hebrew"],
  [0x0600, 0x06ff, "arabic"],
  [0x0750, 0x077f, "arabic"],
  [0x08a0, 0x08ff, "arabic"],
  [0x0900, 0x0dff, "indic"],
  [0x0e00, 0x0e7f, "thai"],
  [0x0e80, 0x0eff, "lao"],
  [0x0f00, 0x0fff, "tibetan"],
  [0x1000, 0x109f, "myanmar"],
  [0x1100, 0x11ff, "hangul"],
  [0x1780, 0x17ff, "khmer"],
  [0x1b00, 0x1b7f, "indic"],
  [0x2600, 0x27bf, "emoji"],
  [0x2e80, 0x2fdf, "han"],
  [0x3000, 0x303f, "han"],
  [0x3040, 0x30ff, "kana"],
  [0x3100, 0x312f, "han"],
  [0x3130, 0x318f, "hangul"],
  [0x3190, 0x31ef, "han"],
  [0x31f0, 0x31ff, "kana"],
  [0x3200, 0x4dbf, "han"],
  [0x4e00, 0x9fff, "han"],
  [0xa960, 0xa97f, "hangul"],
  [0xa980, 0xa9df, "indic"],
  [0xac00, 0xd7ff, "hangul"],
  [0xf900, 0xfaff, "han"],
  [0xfb1d, 0xfb4f, "hebrew"],
  [0xfb50, 0xfdff, "arabic"],
  [0xfe30, 0xfe4f, "han"],
  [0xfe70, 0xfeff, "arabic"],
  [0xff65, 0xff9f, "kana"],
  [0xffa0, 0xffdc, "hangul"],
  [0xff00, 0xffef, "han"],
  [0x1f000, 0x1faff, "emoji"],
  [0x20000, 0x3ffff, "han"],
];

const SETTABLE: ReadonlySet<string> = new Set<Script>(["han", "kana", "hangul", "thai", "hebrew", "arabic"]);

export function scriptOf(codePoint: number): Script | UnsetScript {
  for (const [from, to, script] of RANGES) {
    if (codePoint >= from && codePoint <= to) return script;
  }
  return "other";
}

export function isSettable(codePoint: number): boolean {
  return SETTABLE.has(scriptOf(codePoint));
}

// Spaces, joiners, direction marks and emoji variation selectors print
// nothing a reader misses.
const SILENT = /[\p{Cc}\p{Cf}\p{Z}\ufe00-\ufe0f]/u;

// The letters in `text` none of the book's typefaces has, each once, in
// the order they first appear.
export function lettersBeyond(text: string, covered: (codePoint: number) => boolean): number[] {
  const seen = new Set<number>();
  for (const char of text) {
    const codePoint = char.codePointAt(0)!;
    if (seen.has(codePoint) || covered(codePoint) || SILENT.test(char)) continue;
    seen.add(codePoint);
  }
  return [...seen];
}

// The writing a set of letters belongs to, in a steady order for messages.
const ORDER: Array<Script | UnsetScript> = ["han", "kana", "hangul", "thai", "hebrew", "arabic", "indic", "khmer", "lao", "tibetan", "myanmar", "emoji", "other"];
export function scriptsOf(codePoints: Iterable<number>): Array<Script | UnsetScript> {
  const found = new Set<Script | UnsetScript>();
  for (const codePoint of codePoints) found.add(scriptOf(codePoint));
  return ORDER.filter((script) => found.has(script));
}

// English names for the export's warning and its download step; the caller
// translates each.
export const SCRIPT_NAMES: Record<Script | UnsetScript, string> = {
  han: "Chinese characters",
  kana: "Japanese",
  hangul: "Korean",
  thai: "Thai",
  hebrew: "Hebrew",
  arabic: "Arabic",
  indic: "Indic",
  khmer: "Khmer",
  lao: "Lao",
  tibetan: "Tibetan",
  myanmar: "Burmese",
  emoji: "emoji",
  other: "other",
};

// What the export says beside a PDF that has letters it could not set:
// writing it can set but found no typeface for (the host had none and the
// download failed), apart from writing it cannot set yet.
export function missingWritingWarnings(missing: number[], t: (key: string, vars?: Record<string, string>) => string): string[] {
  const scripts = scriptsOf(missing);
  const names = (list: Array<Script | UnsetScript>) => list.map((script) => t(SCRIPT_NAMES[script])).join(", ");
  const unfound = scripts.filter((script) => SETTABLE.has(script));
  const unset = scripts.filter((script) => !SETTABLE.has(script));
  const out: string[] = [];
  if (unfound.length) {
    out.push(
      t("No typeface for {writing} was found on this server and it could not fetch one, so those letters print as empty boxes. Try again once the server is online, or use the web page or Word export, which keep every letter.", {
        writing: names(unfound),
      }),
    );
  }
  if (unset.length) {
    out.push(t("The PDF cannot set {writing} yet, so those letters print as empty boxes. The web page and Word exports keep every letter.", { writing: names(unset) }));
  }
  return out;
}

// "14 MB", "60 KB": a download's size as the export's step says it.
export function downloadSize(bytes: number): string {
  return bytes >= 1_000_000 ? `${Math.round(bytes / 1_000_000)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export type FontCandidate ={ id: string; covers: (codePoint: number) => boolean };

// The fewest faces, taken in the order offered, that set the letters: a
// face joins only for a letter the ones before it lack, so the first one
// that has a letter sets it (a Japanese face before a Chinese one keeps
// kanji in Japanese forms).
export function pickFallbacks(letters: number[], candidates: FontCandidate[], limit: number): { chosen: string[]; uncovered: number[] } {
  let uncovered = letters;
  const chosen: string[] = [];
  for (const candidate of candidates) {
    if (!uncovered.length || chosen.length >= limit) break;
    const left = uncovered.filter((codePoint) => !candidate.covers(codePoint));
    if (left.length === uncovered.length) continue;
    chosen.push(candidate.id);
    uncovered = left;
  }
  return { chosen, uncovered };
}

// A host font's place in the queue: a regular weight before a bold or a
// thin one, a serif (Mincho, Song, Ming, Batang) beside the book's serif
// before a sans, a monospace last.
export function hostFontRank(font: { family: string; style: string }): number {
  const family = font.family.toLowerCase();
  const style = font.style.toLowerCase();
  let rank = 0;
  if (/mono/.test(family)) rank += 8;
  if (/bold|black|heavy|thin|light|italic|oblique|semi|extra|ultra/.test(style)) rank += 4;
  if (/serif|mincho|ming|song|batang|myeongjo|naskh/.test(family) && !/sans/.test(family)) rank -= 2;
  return rank;
}

// The typefaces fetched when the host has none: Noto Serif, under the SIL
// Open Font License 1.1, which lets a document embed it. Static Regular
// TrueType instances from Google Fonts (the repositories carry only
// variable fonts, whose default instance is ExtraLight, or CFF). Pinned by
// size and SHA-256; never shipped in an image or an app.
export type FontDownload = { id: string; family: string; scripts: Script[]; file: string; bytes: number; sha256: string; url: string };

const GSTATIC = "https://fonts.gstatic.com/s/";

export const FONT_DOWNLOADS: FontDownload[] = [
  {
    id: "noto-serif-jp",
    family: "Noto Serif JP",
    scripts: ["kana", "han"],
    file: "NotoSerifJP-Regular.ttf",
    bytes: 8005896,
    sha256: "11bb8d2b5e3589d9d4ca0de2c3c4d98cf5ef16cc2b7ee4f257d489e7b214eaf6",
    url: `${GSTATIC}notoserifjp/v34/xn71YHs72GKoTvER4Gn3b5eMRtWGkp6o7MjQ2bwxOubA.ttf`,
  },
  {
    id: "noto-serif-sc",
    family: "Noto Serif SC",
    scripts: ["han", "kana"],
    file: "NotoSerifSC-Regular.ttf",
    bytes: 14785412,
    sha256: "a513b97fa1503422d78ee1f40415db736926e2d0d8d99701bdcede8cf6f6058e",
    url: `${GSTATIC}notoserifsc/v36/H4cyBXePl9DZ0Xe7gG9cyOj7uK2-n-D2rd4FY7SCqyWv.ttf`,
  },
  {
    id: "noto-serif-kr",
    family: "Noto Serif KR",
    scripts: ["hangul"],
    file: "NotoSerifKR-Regular.ttf",
    bytes: 14058936,
    sha256: "659a979987ffbf8987fa4e4ce26a3bdcdb37873f492d414fb858e13a58abea7c",
    url: `${GSTATIC}notoserifkr/v32/3JnoSDn90Gmq2mr3blnHaTZXbOtLJDvui3JOncjmeM52.ttf`,
  },
  {
    id: "noto-serif-thai",
    family: "Noto Serif Thai",
    scripts: ["thai"],
    file: "NotoSerifThai-Regular.ttf",
    bytes: 59704,
    sha256: "9c577a5f94f8704a3c68442b371176e8ca0041d7df17de3c91f4919289b54fee",
    url: `${GSTATIC}notoserifthai/v28/k3kyo80MPvpLmixYH7euCxWpSMu3-gcWGj0hHAKGvUQlUv_bCKDUSzB5L0oiF-RR.ttf`,
  },
  {
    id: "noto-serif-hebrew",
    family: "Noto Serif Hebrew",
    scripts: ["hebrew"],
    file: "NotoSerifHebrew-Regular.ttf",
    bytes: 54636,
    sha256: "a9aacca0bb0723459982b4d91af89a09a8845772f9d6cf149d86de7107fecb8a",
    url: `${GSTATIC}notoserifhebrew/v30/k3k0o9MMPvpLmixYH7euCwmkS9DohjX1-kRyiqyBqIxnoLbp93i9IKrXKF_qVAwSAG8.ttf`,
  },
  // Not Noto here: Noto's Arabic faces set a letter's dots as marks of
  // their own, placed by the offsets pdf-lib drops (ARABIC_PROBE below).
  // Vazirmatn draws each dotted letter whole. Also OFL 1.1.
  {
    id: "vazirmatn",
    family: "Vazirmatn",
    scripts: ["arabic"],
    file: "Vazirmatn-Regular.ttf",
    bytes: 104640,
    sha256: "7f3c44f0a0b45cd748519b2ad5729f8af5f7bf58dd48767c956d79f46611a3fb",
    url: `${GSTATIC}vazirmatn/v16/Dxx78j6PP2D_kU2muijPEe1n2vVbfJRklWgzORc.ttf`,
  },
];

// The downloads that would set these scripts, most fitting first and each
// once: kana in the text puts the Japanese face first, so kanji take
// Japanese forms; Chinese characters alone take the Simplified Chinese
// face, which has every unified ideograph (Traditional ones too).
export function downloadsFor(scripts: Iterable<Script | UnsetScript>, skip: ReadonlySet<string> = new Set()): FontDownload[] {
  const wanted = new Set(scripts);
  const byId = new Map(FONT_DOWNLOADS.map((download) => [download.id, download]));
  const ids: string[] = [];
  if (wanted.has("kana")) ids.push("noto-serif-jp");
  if (wanted.has("han") || wanted.has("kana")) ids.push("noto-serif-sc");
  if (wanted.has("hangul")) ids.push("noto-serif-kr");
  if (wanted.has("thai")) ids.push("noto-serif-thai");
  if (wanted.has("hebrew")) ids.push("noto-serif-hebrew");
  if (wanted.has("arabic")) ids.push("vazirmatn");
  return [...new Set(ids)].filter((id) => !skip.has(id)).map((id) => byId.get(id)!);
}

// Dotted Arabic letters, one glyph each in a face that draws them whole. A
// face that shapes them into more glyphs than letters sets the dots as
// marks, which print in the wrong place without the offsets pdf-lib drops:
// such a face is not asked to set Arabic.
export const ARABIC_PROBE = "بتثجخذزشضظغفقنية";

export function setsArabicWhole(glyphCount: number): boolean {
  return glyphCount <= [...ARABIC_PROBE].length;
}

// Where each face of a font file starts: one for a plain .ttf, several for
// a collection (.ttc). Only the header is needed.
export function faceOffsets(header: Uint8Array): number[] {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (header.byteLength < 12) return [];
  if (view.getUint32(0) !== 0x74746366) return [0];
  const count = view.getUint32(8);
  if (header.byteLength < 12 + count * 4) return [];
  return Array.from({ length: count }, (_, index) => view.getUint32(12 + index * 4));
}

// The tables a face's directory names (its first 12 + 16n bytes).
export function tableTags(directory: Uint8Array): string[] {
  const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const count = view.getUint16(4);
  const tags: string[] = [];
  for (let index = 0; index < count && 12 + index * 16 + 4 <= directory.byteLength; index += 1) {
    tags.push(String.fromCharCode(...directory.subarray(12 + index * 16, 12 + index * 16 + 4)));
  }
  return tags;
}

// One face of a collection as a font file of its own, which pdf-lib can
// embed: its directory and the tables it names, copied out of the shared
// file and laid end to end.
export function faceFromCollection(file: Uint8Array, offset: number): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const count = view.getUint16(offset + 4);
  const tables = Array.from({ length: count }, (_, index) => {
    const at = offset + 12 + index * 16;
    return { record: at, start: view.getUint32(at + 8), length: view.getUint32(at + 12) };
  });
  const headerLength = 12 + count * 16;
  const total = tables.reduce((sum, table) => sum + Math.ceil(table.length / 4) * 4, headerLength);
  const out = new Uint8Array(total);
  const outView = new DataView(out.buffer);
  out.set(file.subarray(offset, offset + 12), 0);
  let position = headerLength;
  tables.forEach((table, index) => {
    out.set(file.subarray(table.record, table.record + 16), 12 + index * 16);
    outView.setUint32(12 + index * 16 + 8, position);
    out.set(file.subarray(table.start, table.start + table.length), position);
    position += Math.ceil(table.length / 4) * 4;
  });
  return out;
}

// A font whose glyphs all start on an even byte. fontkit's subsetter copies
// each glyph's bytes as they are, then writes the short offset table (which
// counts in pairs of bytes) whenever the subset is under 64 KB, so one glyph
// of odd length shifts every glyph after it and they print blank. Small
// fonts already keep their glyphs even (their own short table demands it);
// the large CJK ones use the long table and do not. Padding each glyph to an
// even length is harmless: a glyph's length is never read from its bytes.
export function evenGlyphs(font: Uint8Array): Uint8Array {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const count = view.getUint16(4);
  const tables = Array.from({ length: count }, (_, index) => {
    const at = 12 + index * 16;
    return { tag: String.fromCharCode(...font.subarray(at, at + 4)), record: at, start: view.getUint32(at + 8), length: view.getUint32(at + 12) };
  });
  const find = (tag: string) => tables.find((table) => table.tag === tag);
  const head = find("head");
  const maxp = find("maxp");
  const loca = find("loca");
  const glyf = find("glyf");
  if (!head || !maxp || !loca || !glyf || view.getInt16(head.start + 50) !== 1) return font;
  const glyphs = view.getUint16(maxp.start + 4);
  const offsets = Array.from({ length: glyphs + 1 }, (_, index) => view.getUint32(loca.start + index * 4));
  if (offsets.every((offset) => offset % 2 === 0)) return font;

  const newLoca = new Uint8Array((glyphs + 1) * 4);
  const locaView = new DataView(newLoca.buffer);
  const pieces: Uint8Array[] = [];
  let position = 0;
  for (let index = 0; index < glyphs; index += 1) {
    const start = offsets[index];
    const length = Math.max(0, offsets[index + 1] - start);
    locaView.setUint32(index * 4, position);
    pieces.push(font.subarray(glyf.start + start, glyf.start + start + length));
    position += length + (length % 2);
  }
  locaView.setUint32(glyphs * 4, position);
  const newGlyf = new Uint8Array(position);
  let at = 0;
  for (const piece of pieces) {
    newGlyf.set(piece, at);
    at += piece.length + (piece.length % 2);
  }

  const bodies = new Map<string, Uint8Array>([
    ["loca", newLoca],
    ["glyf", newGlyf],
  ]);
  const headerLength = 12 + count * 16;
  const total = tables.reduce((sum, table) => sum + Math.ceil((bodies.get(table.tag)?.length ?? table.length) / 4) * 4, headerLength);
  const out = new Uint8Array(total);
  const outView = new DataView(out.buffer);
  out.set(font.subarray(0, headerLength), 0);
  let offset = headerLength;
  for (const table of tables) {
    const body = bodies.get(table.tag) ?? font.subarray(table.start, table.start + table.length);
    out.set(body, offset);
    outView.setUint32(table.record + 8, offset);
    outView.setUint32(table.record + 12, body.length);
    offset += Math.ceil(body.length / 4) * 4;
  }
  return out;
}

// OS/2 fsType: a font whose maker forbids embedding (restricted licence,
// 0x0002) or allows only its bitmaps (0x0200) is passed over.
export function embeddingAllowed(fsType: number | undefined): boolean {
  if (fsType === undefined) return true;
  return (fsType & 0x000f) !== 0x0002 && (fsType & 0x0200) === 0;
}
