import { execFile } from "node:child_process";
import { open, readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import type { BookFonts } from "@/lib/book/book-pdf";
import { FALLBACK_FACES } from "@/lib/book/book-type";
import { hostPlatform } from "@/lib/host-platform";
import { downloadKokoroAsset } from "@/lib/kokoro-install";
import {
  ARABIC_PROBE,
  downloadsFor,
  embeddingAllowed,
  faceFromCollection,
  faceOffsets,
  hostFontRank,
  isSettable,
  lettersBeyond,
  pickFallbacks,
  scriptOf,
  scriptsOf,
  setsArabicWhole,
  tableTags,
  type FontDownload,
  type Script,
} from "@/lib/export/pdf-fonts-logic";

// The adventure book's typefaces, read from the server's own public folder
// for the story PDF: the files the browser fetches for the workshop's book
// (src/lib/book/book-download.ts), so both read the same. The server runs
// from its own folder, in the Docker image and in the apps alike.
const FILES = {
  serif: "book-serif",
  bold: "book-serif-bold",
  italic: "book-serif-italic",
  display: "book-display",
  displayBold: "book-display-bold",
} as const;

let cached: Promise<BookFonts> | null = null;

export function loadBookFonts(): Promise<BookFonts> {
  cached ??= (async () => {
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "assets", "fonts", "book");
    const entries = await Promise.all(
      Object.entries(FILES).map(async ([name, file]) => [name, new Uint8Array(await readFile(path.join(dir, `${file}.ttf`)))] as const),
    );
    return Object.fromEntries(entries) as BookFonts;
  })().catch((error: unknown) => {
    cached = null;
    throw new Error(`The story PDF's typefaces are missing from public/assets/fonts/book: ${error instanceof Error ? error.message : String(error)}`);
  });
  return cached;
}

// ---- the faces for writing the book's typefaces lack ----
//
// The host's own fonts come first: nothing to fetch, and a desktop that
// reads Japanese has a Japanese font. What the host lacks is fetched once,
// pinned (FONT_DOWNLOADS), and kept in the data folder an update leaves be.
// Only fonts whose maker allows embedding are used, and the PDF holds only
// the letters it prints (pdf-lib subsets each face).

export function fontsDirectory(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "fonts");
}

type HostFont = { file: string; index: number | null; family: string; style: string };

// fontconfig's language tags for each script: what Linux hosts (and a Mac
// with Homebrew's fontconfig) answer from.
const LANGUAGES: Record<Script, string[]> = {
  han: ["zh-cn", "zh-tw"],
  kana: ["ja"],
  hangul: ["ko"],
  thai: ["th"],
  hebrew: ["he"],
  arabic: ["ar"],
};

// Where Windows and macOS keep the fonts that set each script, serif first.
// fontconfig answers on Linux; these two have none by default.
const WINDOWS_FILES: Record<Script, string[]> = {
  han: ["simsun.ttc", "msyh.ttc", "mingliub.ttc", "msjh.ttc", "simhei.ttf"],
  kana: ["yumin.ttf", "msmincho.ttc", "YuGothR.ttc", "meiryo.ttc", "msgothic.ttc"],
  hangul: ["batang.ttc", "malgun.ttf", "gulim.ttc"],
  thai: ["LeelawUI.ttf", "leelawad.ttf", "tahoma.ttf"],
  hebrew: ["times.ttf", "david.ttf", "arial.ttf"],
  arabic: ["times.ttf", "arial.ttf", "tahoma.ttf"],
};
const MAC_FILES: Record<Script, string[]> = {
  han: ["Songti.ttc", "PingFang.ttc", "STHeiti Light.ttc", "Hiragino Sans GB.ttc", "Arial Unicode.ttf"],
  kana: ["ヒラギノ明朝 ProN.ttc", "ヒラギノ角ゴシック W3.ttc", "Arial Unicode.ttf"],
  hangul: ["AppleMyungjo.ttf", "AppleSDGothicNeo.ttc", "AppleGothic.ttf", "Arial Unicode.ttf"],
  thai: ["Ayuthaya.ttf", "Thonburi.ttc", "Silom.ttf", "Arial Unicode.ttf"],
  hebrew: ["Times New Roman.ttf", "ArialHB.ttc", "Arial.ttf"],
  arabic: ["Times New Roman.ttf", "GeezaPro.ttc", "Arial.ttf"],
};
// A Linux host with no fontconfig (a slim container): font files named
// for the scripts they set, under the usual folders.
const NAMED_FOR_SCRIPTS = /cjk|thai|hebrew|arab|naskh|droidsansfallback|wqy|uming|ukai|nanum|takao|ipa[gmp]|vlgothic|garuda|loma|kinnari|norasi|baekmuk|unbatang|culmus|kacst|amiri/i;

function fcList(language: string): Promise<HostFont[]> {
  return new Promise((resolve) => {
    execFile("fc-list", ["--format", "%{file}\\t%{index}\\t%{family[0]}\\t%{style[0]}\\n", `:lang=${language}`], { timeout: 5000, maxBuffer: 4 << 20 }, (error, stdout) => {
      if (error) return resolve([]);
      resolve(
        stdout
          .split("\n")
          .map((line) => line.split("\t"))
          .filter((parts) => parts.length >= 2 && parts[0])
          .map(([file, index, family = "", style = ""]) => ({ file, index: Number.isInteger(Number(index)) ? Number(index) : null, family, style })),
      );
    });
  });
}

async function filesUnder(dir: string, depth: number): Promise<string[]> {
  if (depth < 0) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(/*turbopackIgnore: true*/ dir, entry.name);
    if (entry.isDirectory()) found.push(...(await filesUnder(full, depth - 1)));
    else if (/\.(ttf|ttc)$/i.test(entry.name)) found.push(full);
  }
  return found;
}

async function hostFonts(scripts: Script[]): Promise<HostFont[]> {
  const platform = hostPlatform();
  const listed = (await Promise.all(scripts.flatMap((script) => LANGUAGES[script]).map(fcList))).flat();
  if (listed.length) {
    return listed.sort((a, b) => hostFontRank(a) - hostFontRank(b));
  }
  const known = (names: Record<Script, string[]>, dirs: string[]) =>
    scripts.flatMap((script) => names[script]).flatMap((name) => dirs.map((dir) => ({ file: path.join(/*turbopackIgnore: true*/ dir, name), index: null, family: name, style: "" })));
  if (platform === "win32") {
    const windows = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
    const local = process.env.LOCALAPPDATA ? [path.join(/*turbopackIgnore: true*/ process.env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts")] : [];
    return known(WINDOWS_FILES, [path.join(/*turbopackIgnore: true*/ windows, "Fonts"), ...local]);
  }
  if (platform === "darwin") {
    return known(MAC_FILES, ["/System/Library/Fonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts", path.join(/*turbopackIgnore: true*/ os.homedir(), "Library", "Fonts")]);
  }
  const dirs = ["/usr/share/fonts", "/usr/local/share/fonts", path.join(/*turbopackIgnore: true*/ os.homedir(), ".local", "share", "fonts"), path.join(/*turbopackIgnore: true*/ os.homedir(), ".fonts")];
  const files = (await Promise.all(dirs.map((dir) => filesUnder(dir, 4)))).flat();
  return files.filter((file) => NAMED_FOR_SCRIPTS.test(path.basename(file))).map((file) => ({ file, index: null, family: path.basename(file), style: "" }));
}

async function readAt(file: string, position: number, length: number): Promise<Uint8Array> {
  const handle = await open(file, "r");
  try {
    const out = new Uint8Array(length);
    const { bytesRead } = await handle.read(out, 0, length, position);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// A face the PDF can embed: TrueType outlines (see pdf-fonts-logic.ts),
// read from its file's header alone, so a 50 MB collection of CFF fonts
// costs a few hundred bytes to pass over.
async function embeddableOffsets(file: string, index: number | null): Promise<{ offsets: number[]; collection: boolean }> {
  const head = await readAt(file, 0, 12);
  if (head.byteLength < 12) return { offsets: [], collection: false };
  const collection = new DataView(head.buffer, head.byteOffset).getUint32(0) === 0x74746366;
  const all = collection ? faceOffsets(await readAt(file, 0, 12 + new DataView(head.buffer, head.byteOffset).getUint32(8) * 4)) : [0];
  const wanted = index !== null && collection ? all.slice(index, index + 1) : all;
  const offsets: number[] = [];
  for (const offset of wanted) {
    const first = await readAt(file, offset, 12);
    if (first.byteLength < 12) continue;
    const count = new DataView(first.buffer, first.byteOffset).getUint16(4);
    const tags = tableTags(await readAt(file, offset, 12 + count * 16));
    if (tags.includes("glyf") && tags.includes("cmap") && !tags.includes("CFF ") && !tags.includes("CFF2")) offsets.push(offset);
  }
  return { offsets, collection };
}

type Face = { id: string; family: string; covers: Set<number> };

declare global {
  var __odmPdfFaces: Map<string, Face | null> | undefined;
}

function faceBytes(file: Uint8Array, offset: number, collection: boolean): Uint8Array {
  return collection ? faceFromCollection(file, offset) : file;
}

// What a host face covers, read once per file version and kept: a later
// export asks only fontconfig and the cache.
async function hostFaces(font: HostFont): Promise<Face[]> {
  const info = await stat(font.file).catch(() => null);
  if (!info?.isFile()) return [];
  const { offsets, collection } = await embeddableOffsets(font.file, font.index).catch(() => ({ offsets: [] as number[], collection: false }));
  const memo = (globalThis.__odmPdfFaces ??= new Map());
  const faces: Face[] = [];
  let bytes: Uint8Array | null = null;
  for (const offset of offsets) {
    const id = `${font.file}#${offset}`;
    const key = `${id}:${info.size}:${info.mtimeMs}`;
    if (!memo.has(key)) {
      try {
        bytes ??= new Uint8Array(await readFile(font.file));
        const parsed = fontkit.create(faceBytes(bytes, offset, collection)) as unknown as {
          familyName: string;
          characterSet: number[];
          "OS/2"?: { fsType?: number };
          layout(text: string): { glyphs: unknown[] };
        };
        const covers = new Set(parsed.characterSet.filter(isSettable));
        if (covers.has(ARABIC_PROBE.codePointAt(0)!) && !setsArabicWhole(parsed.layout(ARABIC_PROBE).glyphs.length)) {
          for (const codePoint of [...covers]) if (scriptOf(codePoint) === "arabic") covers.delete(codePoint);
        }
        memo.set(key, embeddingAllowed(parsed["OS/2"]?.fsType) && covers.size ? { id, family: parsed.familyName, covers } : null);
      } catch {
        memo.set(key, null);
      }
    }
    const face = memo.get(key);
    if (face) faces.push(face);
  }
  return faces;
}

async function bytesOf(id: string): Promise<Uint8Array> {
  const cut = id.lastIndexOf("#");
  const file = id.slice(0, cut);
  const offset = Number(id.slice(cut + 1));
  const bytes = new Uint8Array(await readFile(file));
  const collection = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) === 0x74746366;
  return faceBytes(bytes, offset, collection);
}

let bookCoverage: Promise<Set<number>> | null = null;

// The letters the book's own faces set: the serif and its bold, which every
// other face falls back to (src/lib/book/book-type.ts).
const lettersOf = (fonts: BookFonts) => new Set([...fontkit.create(fonts.serif).characterSet, ...fontkit.create(fonts.bold).characterSet]);
function bookLetters(fonts?: BookFonts): Promise<Set<number>> {
  if (fonts) return Promise.resolve(lettersOf(fonts));
  bookCoverage ??= loadBookFonts().then(lettersOf);
  return bookCoverage;
}

export type FallbackFonts = {
  // In the order the page tries them (FALLBACK_FACES).
  fonts: Uint8Array[];
  families: string[];
  // Settable writing no host font had and no download brought (offline,
  // or the download did not verify).
  unfound: Script[];
};

export type FallbackOptions = {
  // Called before each download, to say so while it runs.
  onFetch?: (download: FontDownload) => void;
  // false: the host's fonts and earlier downloads only.
  fetch?: boolean;
  // The host's fonts are looked at unless this is false (a test of the
  // download alone).
  host?: boolean;
  folder?: string;
  // The book's faces, when the caller has them already (a test that runs
  // away from the server's folder).
  book?: BookFonts;
};

export async function fallbackFontsFor(text: string, options: FallbackOptions = {}): Promise<FallbackFonts> {
  const book = await bookLetters(options.book);
  const letters = lettersBeyond(text, (codePoint) => book.has(codePoint)).filter(isSettable);
  const none: FallbackFonts = { fonts: [], families: [], unfound: [] };
  if (!letters.length) return none;

  const limit = FALLBACK_FACES.length;
  const scripts = scriptsOf(letters) as Script[];
  const candidates: Face[] = [];
  if (options.host !== false) {
    const seen = new Set<string>();
    for (const font of await hostFonts(scripts)) {
      for (const face of await hostFaces(font)) {
        if (!seen.has(face.id)) candidates.push(face);
        seen.add(face.id);
      }
    }
  }
  let picked = pickFallbacks(letters, candidates.map((face) => ({ id: face.id, covers: (codePoint) => face.covers.has(codePoint) })), limit);

  // What the host lacks, fetched: a second round catches the letters the
  // first download turned out not to hold (a rare kanji the Japanese face
  // lacks, which the Chinese one has).
  const folder = options.folder ?? fontsDirectory();
  const tried = new Set<string>();
  for (let round = 0; round < 2 && picked.uncovered.length && picked.chosen.length < limit; round += 1) {
    for (const download of downloadsFor(scriptsOf(picked.uncovered), tried)) {
      tried.add(download.id);
      const file = path.join(/*turbopackIgnore: true*/ folder, download.file);
      const have = (await stat(file).catch(() => null))?.size === download.bytes;
      try {
        // A file of the pinned size was verified when it was fetched.
        if (!have) {
          if (options.fetch === false) continue;
          options.onFetch?.(download);
          await downloadKokoroAsset(folder, download, () => undefined);
        }
        const faces = await hostFaces({ file, index: null, family: download.family, style: "" });
        candidates.push(...faces);
      } catch (error) {
        console.warn("[export] could not fetch the typeface", download.family, error instanceof Error ? error.message : error);
      }
    }
    picked = pickFallbacks(letters, candidates.map((face) => ({ id: face.id, covers: (codePoint) => face.covers.has(codePoint) })), limit);
  }

  const byId = new Map(candidates.map((face) => [face.id, face]));
  return {
    fonts: await Promise.all(picked.chosen.map(bytesOf)),
    families: picked.chosen.map((id) => byId.get(id)?.family ?? id),
    unfound: scriptsOf(picked.uncovered) as Script[],
  };
}
