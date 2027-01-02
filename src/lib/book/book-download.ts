// The browser half of the adventure book: ask the host for the book, fetch
// the typefaces, redraw each picture as a JPEG or PNG (pdf-lib embeds no
// WebP, and a full-size map would make the file huge), set the PDF and hand
// it over as a download. Kept apart from the builder so book-pdf.ts never
// touches the DOM and runs in a test.

import { downloadBlob } from "@/lib/download";
import { slugOf } from "@/lib/language/text-logic";
import type { Locale } from "@/lib/i18n/translate";
import { completeBook, type AdventureBook, type BookDrawnMap } from "./book-model";
import type { WornTheme } from "./book-dress";
import type { BookPick } from "./book-pick-logic";
import type { BookAsset, BookFonts, Rasterizer } from "./book-pdf";
import type { RGB } from "./book-type";
import type { T } from "./book-style";

// Served from /assets/, which the apps' native screens load from the host
// as they load every other public asset.
const FONT_FILES: Record<Exclude<keyof BookFonts, "cjk">, string> = {
  serif: "book-serif",
  bold: "book-serif-bold",
  italic: "book-serif-italic",
  display: "book-display",
  displayBold: "book-display-bold",
};

// A map is printed at most about a page wide: 2,000 pixels is 300 dpi at
// six and a half inches, and a portrait needs far less.
const MAX_SIDE = 2000;

// Also the printed card's (card-download.ts).
export async function fonts(t: T): Promise<BookFonts> {
  const entries = await Promise.all(
    Object.entries(FONT_FILES).map(async ([name, file]) => {
      const response = await fetch(`/assets/fonts/book/${file}.ttf`);
      if (!response.ok) throw new Error(t("The book's typefaces could not be loaded."));
      return [name, new Uint8Array(await response.arrayBuffer())] as const;
    }),
  );
  return Object.fromEntries(entries) as BookFonts;
}

// Every picture the book names, once. The maps still to be painted are not
// among them: they are drawn, not embedded.
function picturesOf(book: AdventureBook): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("data:image/")) found.add(value);
    } else if (Array.isArray(value)) {
      value.forEach(walk);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk({ ...book, drawn: null });
  return [...found];
}

function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  const data = context.getImageData(0, 0, width, height).data;
  // Every eighth pixel is enough to tell a cut-out from a painting.
  for (let at = 3; at < data.length; at += 32) {
    if (data[at] < 250) return true;
  }
  return false;
}

export function loadPicture(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("A picture could not be decoded."));
    element.src = src;
  });
}

export async function encoded(canvas: HTMLCanvasElement, format: "png" | "jpg"): Promise<BookAsset | null> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format === "png" ? "image/png" : "image/jpeg", 0.86));
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), format } : null;
}

export async function redraw(src: string): Promise<BookAsset | null> {
  try {
    const image = await loadPicture(src);
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    // A cut-out portrait keeps its transparency as PNG; anything opaque is
    // a JPEG, a fraction of the size.
    const png = !src.startsWith("data:image/jpeg") && hasTransparency(context, width, height);
    return await encoded(canvas, png ? "png" : "jpg");
  } catch {
    // A picture is never worth the whole book: it is left out.
    return null;
  }
}

// Drawn four times larger than set, about 290 dots to the inch on paper.
const RASTER_SCALE = 4;

// What the book's typefaces cannot set, measured and drawn by the browser
// with whatever fonts the system has for it (book-pdf.ts Rasterizer).
export function systemRasterizer(): Rasterizer | undefined {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  const fontAt = (size: number) => `${size * RASTER_SCALE}px Georgia, "Noto Serif CJK SC", "Songti SC", "SimSun", serif`;
  const widths = new Map<string, number>();
  const widthOf = (text: string, size: number) => {
    const key = `${size}|${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      context.font = fontAt(size);
      width = context.measureText(text).width / RASTER_SCALE;
      widths.set(key, width);
    }
    return width;
  };
  return {
    widthOf,
    async draw(text: string, size: number, color: RGB) {
      const width = Math.max(1, Math.ceil(widthOf(text, size) * RASTER_SCALE));
      const height = Math.ceil(size * 1.3 * RASTER_SCALE);
      const sheet = document.createElement("canvas");
      sheet.width = width;
      sheet.height = height;
      const pen = sheet.getContext("2d");
      if (!pen) return null;
      pen.font = fontAt(size);
      pen.fillStyle = `rgb(${color.map((part) => Math.round(part * 255)).join(",")})`;
      pen.textBaseline = "alphabetic";
      pen.fillText(text, 0, size * RASTER_SCALE);
      const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, "image/png"));
      return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), format: "png" } : null;
    },
  };
}

// Paints a map the book carries as squares (src/app/workshop/book/
// paint-book-map.ts), at most `side` pixels along its longer side. Null when
// this host has nothing to paint with.
export type MapPainter = (map: BookDrawnMap, side: number) => Promise<HTMLCanvasElement | null>;

// A map as it is printed: painted, else for a region its author's own
// picture without the names on it.
async function paintedMap(map: BookDrawnMap, paint: MapPainter): Promise<BookAsset | null> {
  try {
    const canvas = await paint(map, MAX_SIDE);
    const asset = canvas ? await encoded(canvas, "jpg") : null;
    if (asset) return asset;
  } catch {
    // Like a picture, a map is never worth the whole book.
  }
  const backdrop = map.kind === "region" ? map.map.backdrop : "";
  return typeof backdrop === "string" && backdrop ? redraw(backdrop) : null;
}

// Letter where the app is read in English, A4 everywhere else.
export const paperOf = (locale: Locale) => (locale === "en" ? "letter" : "a4");

// A finished PDF, still in the page: what a preview shows and a download
// saves, so nobody gets another file than the one they looked at.
export type MadePdf = { name: string; bytes: Uint8Array };

export const pdfNamed = (title: string, fallback: string) => `${slugOf(title).slice(0, 60) || fallback}.pdf`;

export function savePdf(made: MadePdf): string {
  downloadBlob(made.name, new Blob([made.bytes.slice()], { type: "application/pdf" }));
  return made.name;
}

// A book with everything it prints fetched, redrawn and painted, to be set
// in one theme after another without asking the host again.
export type PreparedBook = {
  // The theme the workshop is set to; "" from a host that does not say.
  theme: string;
  // Nothing was prepared in the workshop yet.
  empty: boolean;
  skippedImages: number;
  unpaintedMaps: number;
  pdf: (worn?: WornTheme) => Promise<MadePdf>;
};

const SHELVES = ["background", "hooks", "scenes", "places", "fights", "cast", "factions", "handouts", "gmLore", "tables", "shops", "entries", "pregens", "maps", "clues", "clocks"] as const;

export async function prepareAdventureBook(input: {
  campaignId: string;
  // The Share form's name, line and credits; null for a quick book of the
  // whole workshop, which has none.
  manifest: Record<string, unknown> | null;
  // What goes in; absent for the whole workshop.
  only?: BookPick | null;
  paint: MapPainter;
  t: T;
  locale: Locale;
  fallbackError: string;
}): Promise<PreparedBook> {
  const response = await fetch(`/api/campaigns/${input.campaignId}/dm/bundle/book`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input.manifest ? { manifest: input.manifest, ...(input.only ? { only: input.only } : {}) } : { quick: true }),
  });
  const data = (await response.json().catch(() => ({}))) as { book?: AdventureBook; skippedImages?: number; theme?: string; error?: string };
  if (!response.ok || !data.book) {
    throw new Error(data.error ?? input.fallbackError);
  }
  const book = completeBook(data.book);
  const pictures = new Map<string, BookAsset>();
  for (const src of picturesOf(book)) {
    const asset = await redraw(src);
    if (asset) pictures.set(src, asset);
  }
  let unpaintedMaps = 0;
  for (const [token, map] of Object.entries(book.drawn)) {
    const asset = await paintedMap(map, input.paint);
    if (asset) pictures.set(token, asset);
    else unpaintedMaps += 1;
  }
  return {
    theme: data.theme ?? "",
    empty: !book.premise.trim() && !book.houseRules.trim() && SHELVES.every((shelf) => !book[shelf].length),
    skippedImages: data.skippedImages ?? 0,
    unpaintedMaps,
    async pdf(worn) {
      // pdf-lib and the layout load only when somebody asks for a book.
      const [{ buildAdventureBookPdf }, typefaces, dress] = await Promise.all([import("./book-pdf"), fonts(input.t), import("./book-dress").then((module) => module.bookDress("book", worn))]);
      const bytes = await buildAdventureBookPdf(book, {
        fonts: typefaces,
        rasterizer: systemRasterizer(),
        images: new Map([...dress.images, ...pictures]),
        look: dress.look,
        t: input.t,
        locale: input.locale,
        pageSize: paperOf(input.locale),
      });
      return { name: pdfNamed(book.title, "adventure"), bytes };
    },
  };
}
