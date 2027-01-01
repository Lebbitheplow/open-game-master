import { appearanceDefinition, modeArt, type AppearanceTheme } from "../appearance-themes.ts";
import type { RGB } from "./book-type.ts";

// What a printed book wears: the visual theme of the campaign it came from
// (src/lib/appearance-themes.ts), as two inks for the page and the artwork
// around it. Pure: book-dress.ts loads the pictures, and the builders read a
// look whose art is missing as the plain book.

// Pictures by the name the builder looks them up under (book-pdf.ts images).
export type BookArt = {
  // The binding of the cover, and the scenery in its window.
  texture?: string;
  panel?: string;
  // Scenery across the top of a chapter's first page, faded into the paper;
  // the chapters take them in turn.
  bands?: string[];
  paper?: string;
  frame?: { src: string; slice: number };
  corner?: string;
  // The lower corner as painted, for a piece with an up in it.
  cornerLower?: string;
  // The same two by night, on the cover.
  coverCorner?: string;
  coverCornerLower?: string;
  medallion?: string;
  compass?: string;
  mark?: string;
};

export type BookLook = {
  // Titles and the bars of a stat block.
  title: RGB;
  // Rules and ornaments, never words.
  rule: RGB;
  // Small capitals in the rule's colour, dark enough to read.
  label: RGB;
  art: BookArt;
};

export const PAPER: RGB = [0.988, 0.972, 0.935];

export const PLAIN_LOOK: BookLook = { title: [0.5, 0.13, 0.08], rule: [0.66, 0.5, 0.2], label: [0.56, 0.42, 0.15], art: {} };

// Each theme's two inks, taken from its own fittings: the first is set as
// words, the second drawn as metal or wood.
const INKS: Record<AppearanceTheme, readonly [title: string, rule: string]> = {
  arcane: ["#4b2a7b", "#a6842a"],
  woodland: ["#36552e", "#9c6b33"],
  gothic: ["#7a1f35", "#7d7482"],
  hearth: ["#7a3a12", "#b07a34"],
  kingdoms: ["#1d3a78", "#b08a35"],
  tide: ["#1c5558", "#8f7a4a"],
  forge: ["#7a3208", "#a8621f"],
  depths: ["#1f4a3a", "#7f6a45"],
  frost: ["#17486e", "#6a9dbb"],
  inferno: ["#8f1528", "#6b5a56"],
  fey: ["#7c1f4e", "#a487ac"],
  brassworks: ["#681d22", "#b08a2e"],
  neon: ["#7c1464", "#1b93a3"],
  wasteland: ["#7a3d12", "#7d6a55"],
  gaslight: ["#4b3b0c", "#a58a35"],
  galvanic: ["#234394", "#b5703a"],
  noir: ["#1f1f1f", "#8a1420"],
  manor: ["#683445", "#8a6a4a"],
  ossuary: ["#45391b", "#836f3e"],
  mecha: ["#26496f", "#c06a20"],
  meltdown: ["#3a5210", "#b08a10"],
};

const rgbOf = (hex: string): RGB => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as RGB;

const luminance = (ink: RGB) => {
  const [r, g, b] = ink.map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrastOnPaper(ink: RGB): number {
  return (luminance(PAPER) + 0.05) / (luminance(ink) + 0.05);
}

// The same hue, darkened until words set in it read on the paper: a player's
// own theme may be any colour at all.
export function readableInk(ink: RGB, contrast: number): RGB {
  let dark = ink;
  for (let step = 0; step < 60 && contrastOnPaper(dark) < contrast; step += 1) dark = dark.map((part) => part * 0.95) as RGB;
  return dark;
}

// A theme a player made (src/lib/custom-themes/look.ts), as far as print
// needs it: the variables it lays on a page by day and by night.
export type MadeLook = { recolored: boolean; dark: Record<string, string>; light: Record<string, string> };

export function lookInks(theme: AppearanceTheme, made: MadeLook | null = null): Pick<BookLook, "title" | "rule" | "label"> {
  const own = (shade: number) => {
    const value = made?.recolored ? made.light[`--color-amber-${shade}`] : undefined;
    return value && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
  };
  const [title, rule] = INKS[theme] ?? INKS.arcane;
  const metal = rgbOf(own(600) ?? rule);
  return { title: readableInk(rgbOf(own(400) ?? title), 7), rule: metal, label: readableInk(metal, 4.5) };
}

// The look a book of a workshop opens on: the theme the workshop is set to,
// else one its author made there, which was made for this story; else its
// genre's.
export function firstLook(made: Array<{ choice: string; workshopId: string }>, from: { workshopId: string; theme: string }): string {
  if (made.some((entry) => entry.choice === from.theme)) return from.theme;
  return made.find((entry) => entry.workshopId === from.workshopId)?.choice ?? from.theme;
}

// Where each piece of the artwork is served, "" for one the theme lacks. The
// cover is the theme by night, whose scenery holds a pale title; the pages
// are the theme by day.
export type LookSources = { texture: string; panel: string; band: string; frame: string; slice: number; corner: string; cornerLower: string; coverCorner: string; coverCornerLower: string };

const urlOf = (value: string | undefined) => /^url\("(.+)"\)$/.exec(value ?? "")?.[1] ?? "";

export function lookSources(theme: AppearanceTheme, made: MadeLook | null = null): LookSources {
  if (made) {
    const night = (slot: string) => urlOf(made.dark[`--theme-art-${slot}`]);
    const day = (slot: string) => urlOf(made.light[`--theme-art-${slot}`]);
    return {
      texture: night("texture"),
      panel: night("backdrop"),
      band: day("backdrop"),
      frame: night("frame"),
      slice: parseFloat(made.dark["--theme-frame-slice"] ?? "") / 100 || 0.22,
      corner: day("corner"),
      cornerLower: day("corner-lower"),
      coverCorner: night("corner"),
      coverCornerLower: night("corner-lower"),
    };
  }
  const definition = appearanceDefinition(theme);
  const night = modeArt(definition, "dark");
  const day = modeArt(definition, "light");
  return {
    texture: night?.texture ?? "",
    panel: night?.backdrop ?? "",
    band: day?.backdrop ?? "",
    frame: night?.frame ?? "",
    slice: (definition.frameSlice ?? 22) / 100,
    corner: day?.corner ?? "",
    cornerLower: day?.cornerLower ?? "",
    coverCorner: night?.corner ?? "",
    coverCornerLower: night?.cornerLower ?? "",
  };
}

// How wide a frame's rail is laid. A theme whose corners reach further into
// the picture is laid wider, or its skulls and bosses print as specks.
export const frameBand = (width: number, slice: number) => width * Math.min(1.5, Math.max(1, slice / 0.12));

export type FrameCut = { x: number; y: number; w: number; h: number; from: { x: number; y: number; w: number; h: number } };

// A square frame picture laid round a box: its four corners once, and each
// rail repeated a whole number of times between them, so its rivets and
// leaves keep their shape on a long side. `from` is in shares of the picture
// from its lower left, as the page counts.
export function frameCuts(box: { x: number; y: number; w: number; h: number }, band: number, slice: number): FrameCut[] {
  const mid = 1 - slice * 2;
  const run = (length: number) => {
    const count = Math.max(1, Math.round(length / ((mid / slice) * band)));
    return Array.from({ length: count }, (_, index) => ({ at: (length / count) * index, size: length / count }));
  };
  const far = 1 - slice;
  const right = box.x + box.w - band;
  const top = box.y + box.h - band;
  const cuts: FrameCut[] = [];
  for (const { at, size } of run(box.w - band * 2)) {
    cuts.push({ x: box.x + band + at, y: box.y, w: size, h: band, from: { x: slice, y: 0, w: mid, h: slice } });
    cuts.push({ x: box.x + band + at, y: top, w: size, h: band, from: { x: slice, y: far, w: mid, h: slice } });
  }
  for (const { at, size } of run(box.h - band * 2)) {
    cuts.push({ x: box.x, y: box.y + band + at, w: band, h: size, from: { x: 0, y: slice, w: slice, h: mid } });
    cuts.push({ x: right, y: box.y + band + at, w: band, h: size, from: { x: far, y: slice, w: slice, h: mid } });
  }
  for (const [x, fromX] of [[box.x, 0], [right, far]] as const) {
    for (const [y, fromY] of [[box.y, 0], [top, far]] as const) cuts.push({ x, y, w: band, h: band, from: { x: fromX, y: fromY, w: slice, h: slice } });
  }
  return cuts;
}
