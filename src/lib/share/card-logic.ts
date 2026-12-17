// A share card (docs/sharing.md): what the picture a player posts says, laid
// out as a list of drawing steps. Pure, so the layout is tested without a
// canvas (scripts/test-share-card.mjs); src/lib/share/card-render.ts runs
// the steps on a canvas in the browser, where the app's own fonts and every
// script a player writes in (Chinese, Russian) are already loaded.

export type CardShape = "post" | "story" | "wide";

// Instagram's portrait post, a phone story, and a link preview.
export const CARD_SIZES: Record<CardShape, { width: number; height: number }> = {
  post: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  wide: { width: 1200, height: 630 },
};

export const CARD_SHAPES: CardShape[] = ["post", "story", "wide"];

// The quiet credit every card carries, bottom right. The link itself rides
// in the caption, where it can be pressed (caption-logic.ts).
export const CARD_CREDIT = "Made with Open Game Master";

export type CardFace = "display" | "serif" | "ui";
export type CardFont = { face: CardFace; size: number; weight?: number; italic?: boolean };

// A picture on the card, by the key the renderer was handed it under.
// aspect is width over height, filled in by the renderer once the picture is
// loaded, so a whole picture (a map) gets a box of its own shape.
export type CardPicture = { key: string; ai?: boolean; aspect?: number };

export type CardStat = { label: string; value: string };

export type CardSpec = {
  // "night" is the table's dark glass; "parchment" is a handout.
  style?: "night" | "parchment";
  // Small capitals above the heading: what kind of moment this is.
  eyebrow?: string;
  // The player's own title (the share dialog's Title field), drawn largest.
  title?: string;
  heading: string;
  subheading?: string;
  // The big picture: a scene, a map, a handout's image.
  picture?: CardPicture;
  // How the big picture sits: cropped to fill, or whole (a map, a handout).
  pictureFit?: "cover" | "contain";
  // A map or a scene is the point of its card: it takes most of the height.
  pictureLarge?: boolean;
  // A round face beside the heading (a character, a speaker).
  portrait?: CardPicture;
  body?: string;
  // The body is something somebody said: set in italics inside quote marks.
  quote?: boolean;
  stats?: CardStat[];
  // Label and value rows: a stat block, a sheet's numbers.
  lines?: CardStat[];
  // Bottom left: where this came from (the campaign's name).
  footnote?: string;
};

export type CardColor = string;

export type CardStep =
  | { op: "background"; style: "night" | "parchment" }
  | { op: "picture"; key: string; x: number; y: number; w: number; h: number; fit: "cover" | "contain"; fade: "bottom" | "right" | null }
  | { op: "portrait"; key: string; cx: number; cy: number; r: number }
  | { op: "text"; text: string; x: number; y: number; font: CardFont; color: CardColor; align: "left" | "center" | "right"; tracking?: number; alpha?: number }
  | { op: "tile"; x: number; y: number; w: number; h: number }
  | { op: "rule"; x: number; y: number; w: number }
  | { op: "frame"; inset: number };

// Width of a run of text in a font, in pixels. The renderer measures with the
// canvas; the tests with a fixed width per character.
export type Measure = (text: string, font: CardFont) => number;

const INK = {
  night: { gold: "#e8c983", title: "#f5e6c4", text: "#e7e1d6", muted: "#a8a092", faint: "#8a8274" },
  parchment: { gold: "#7a4a14", title: "#3b230c", text: "#2f2418", muted: "#5d4a33", faint: "#6f5c43" },
};

// Breaks text into lines no wider than `width`. Words break at spaces; a run
// with no spaces wider than a line (Chinese, Japanese, a long name) breaks
// between characters, so every script fits.
export function wrapText(text: string, width: number, font: CardFont, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r/g, "").split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      if (lines.length) lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, font) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      if (measure(word, font) <= width) {
        line = word;
        continue;
      }
      for (const char of Array.from(word)) {
        const next = line + char;
        if (line && measure(next, font) > width) {
          lines.push(line);
          line = char;
        } else {
          line = next;
        }
      }
    }
    if (line) lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

// At most `max` lines; the last one that had to be cut ends in an ellipsis
// that still fits the width.
export function clampLines(lines: string[], max: number, width: number, font: CardFont, measure: Measure): string[] {
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, Math.max(1, max));
  let last = kept[kept.length - 1];
  while (last && measure(`${last}…`, font) > width) {
    last = Array.from(last).slice(0, -1).join("").trimEnd();
  }
  kept[kept.length - 1] = `${last}…`;
  return kept;
}

// The body at the largest size from `sizes` whose lines fit `height`; at the
// smallest it is cut with an ellipsis.
export function fitBody(
  text: string,
  width: number,
  height: number,
  base: Omit<CardFont, "size">,
  sizes: number[],
  measure: Measure,
): { font: CardFont; lines: string[]; lineHeight: number } {
  for (const size of sizes) {
    const font = { ...base, size };
    const lineHeight = Math.round(size * 1.38);
    const lines = wrapText(text, width, font, measure);
    if (lines.length * lineHeight <= height) return { font, lines, lineHeight };
  }
  const size = sizes[sizes.length - 1];
  const font = { ...base, size };
  const lineHeight = Math.round(size * 1.38);
  const max = Math.max(1, Math.floor(height / lineHeight));
  return { font, lines: clampLines(wrapText(text, width, font, measure), max, width, font, measure), lineHeight };
}

type Box = { x: number; y: number; w: number; h: number };

// The text column: eyebrow, title, heading, subheading, body, stats, lines,
// stacked from `top` down inside `box`, centred or left-aligned. Returns the
// steps and where the column ended.
function column(spec: CardSpec, box: Box, align: "left" | "center", scale: number, measure: Measure): CardStep[] {
  const ink = INK[spec.style ?? "night"];
  const steps: CardStep[] = [];
  const x = align === "center" ? box.x + box.w / 2 : box.x;
  let y = box.y;
  const bottom = box.y + box.h;
  const text = (value: string, font: CardFont, color: string, extra: Partial<Extract<CardStep, { op: "text" }>> = {}) =>
    steps.push({ op: "text", text: value, x, y, font, color, align, ...extra });

  if (spec.eyebrow) {
    const font: CardFont = { face: "ui", size: Math.round(22 * scale), weight: 600 };
    const eyebrow = clampLines(wrapText(spec.eyebrow.toUpperCase(), box.w, font, measure), 1, box.w, font, measure)[0];
    y += font.size;
    text(eyebrow, font, ink.gold, { tracking: 0.18, alpha: 0.9 });
    y += Math.round(18 * scale);
  }
  if (spec.title) {
    const font: CardFont = { face: "display", size: Math.round(60 * scale), weight: 700 };
    for (const line of clampLines(wrapText(spec.title, box.w, font, measure), 2, box.w, font, measure)) {
      y += Math.round(font.size * 1.12);
      text(line, font, ink.title);
    }
    y += Math.round(14 * scale);
  }
  const headingFont: CardFont = { face: "display", size: Math.round((spec.title ? 38 : 54) * scale), weight: 600 };
  for (const line of clampLines(wrapText(spec.heading, box.w, headingFont, measure), 2, box.w, headingFont, measure)) {
    y += Math.round(headingFont.size * 1.15);
    text(line, headingFont, spec.title ? ink.gold : ink.title);
  }
  if (spec.subheading) {
    const font: CardFont = { face: "serif", size: Math.round(28 * scale), italic: true };
    for (const line of clampLines(wrapText(spec.subheading, box.w, font, measure), 2, box.w, font, measure)) {
      y += Math.round(font.size * 1.3);
      text(line, font, ink.muted);
    }
  }
  y += Math.round(22 * scale);
  steps.push({ op: "rule", x: align === "center" ? x - Math.round(70 * scale) : x, y, w: Math.round(140 * scale) });
  y += Math.round(26 * scale);

  // What sits under the body is laid out first, so the body takes what is left.
  const tail: CardStep[] = [];
  let tailHeight = 0;
  const stats = (spec.stats ?? []).slice(0, 6);
  if (stats.length) {
    const perRow = stats.length <= 3 ? stats.length : stats.length === 4 ? 2 : 3;
    const rows = Math.ceil(stats.length / perRow);
    const gap = Math.round(14 * scale);
    const tileW = Math.floor((box.w - gap * (perRow - 1)) / perRow);
    const tileH = Math.round(112 * scale);
    tailHeight += rows * tileH + (rows - 1) * gap + Math.round(24 * scale);
    stats.forEach((stat, index) => {
      const row = Math.floor(index / perRow);
      const col = index % perRow;
      tail.push({ op: "tile", x: box.x + col * (tileW + gap), y: row * (tileH + gap), w: tileW, h: tileH });
      const cx = box.x + col * (tileW + gap) + tileW / 2;
      const valueFont: CardFont = { face: "display", size: Math.round(44 * scale), weight: 700 };
      const labelFont: CardFont = { face: "ui", size: Math.round(17 * scale), weight: 600 };
      const value = clampLines(wrapText(stat.value, tileW - 16, valueFont, measure), 1, tileW - 16, valueFont, measure)[0] ?? "";
      const label = clampLines(wrapText(stat.label.toUpperCase(), tileW - 16, labelFont, measure), 1, tileW - 16, labelFont, measure)[0] ?? "";
      tail.push({ op: "text", text: value, x: cx, y: row * (tileH + gap) + Math.round(58 * scale), font: valueFont, color: ink.title, align: "center" });
      tail.push({ op: "text", text: label, x: cx, y: row * (tileH + gap) + Math.round(92 * scale), font: labelFont, color: ink.faint, align: "center", tracking: 0.14 });
    });
  }
  const rowsOfLines = (spec.lines ?? []).slice(0, 14);
  if (rowsOfLines.length) {
    const labelFont: CardFont = { face: "ui", size: Math.round(22 * scale), weight: 700 };
    const valueFont: CardFont = { face: "serif", size: Math.round(24 * scale) };
    const lineHeight = Math.round(34 * scale);
    const offset = tailHeight;
    let row = 0;
    for (const line of rowsOfLines) {
      const labelWidth = measure(`${line.label}  `, labelFont);
      const valueWidth = Math.max(40, box.w - labelWidth);
      const value = clampLines(wrapText(line.value, valueWidth, valueFont, measure), 2, valueWidth, valueFont, measure);
      tail.push({ op: "text", text: line.label, x: box.x, y: offset + row * lineHeight + labelFont.size, font: labelFont, color: ink.gold, align: "left" });
      value.forEach((part, index) => {
        tail.push({ op: "text", text: part, x: box.x + labelWidth, y: offset + (row + index) * lineHeight + labelFont.size, font: valueFont, color: ink.text, align: "left" });
      });
      row += value.length;
    }
    tailHeight += row * lineHeight + Math.round(12 * scale);
  }

  const bodyRoom = bottom - y - tailHeight;
  if (spec.body && bodyRoom > 40 * scale) {
    const quoted = spec.quote ? `“${spec.body.trim()}”` : spec.body.trim();
    const sizes = [46, 42, 38, 34, 31, 28, 25, 22].map((size) => Math.round(size * scale));
    const body = fitBody(quoted, box.w, bodyRoom, { face: "serif", italic: Boolean(spec.quote) }, sizes, measure);
    for (const line of body.lines) {
      y += body.lineHeight;
      text(line, body.font, ink.text);
    }
    y += Math.round(24 * scale);
  }
  // The tail sits right under the body, or at the bottom of the column when
  // there is no body to push it down.
  const tailTop = spec.body ? Math.min(y, bottom - tailHeight) : y;
  for (const step of tail) {
    steps.push("y" in step ? { ...step, y: step.y + tailTop } : step);
  }
  return steps;
}

// The whole card for a shape: background, frame, picture, portrait, the text
// column and the credit line.
export function layoutCard(spec: CardSpec, shape: CardShape, measure: Measure): CardStep[] {
  const { width, height } = CARD_SIZES[shape];
  const style = spec.style ?? "night";
  const ink = INK[style];
  const steps: CardStep[] = [{ op: "background", style }];
  const inset = shape === "wide" ? 18 : 24;
  const pad = shape === "wide" ? 48 : 72;
  const scale = shape === "wide" ? 0.72 : 1;
  const footer = shape === "wide" ? 54 : 84;

  let textBox: Box;
  let align: "left" | "center" = "center";
  if (shape === "wide" && (spec.picture || spec.portrait)) {
    const split = Math.round(width * (spec.picture && spec.pictureLarge ? 0.6 : 0.46));
    if (spec.picture) {
      steps.push({ op: "picture", key: spec.picture.key, x: inset, y: inset, w: split - inset, h: height - inset * 2, fit: spec.pictureFit ?? "cover", fade: "right" });
    } else if (spec.portrait) {
      steps.push({ op: "portrait", key: spec.portrait.key, cx: split / 2 + inset / 2, cy: height / 2, r: Math.round(height * 0.3) });
    }
    textBox = { x: split + pad / 2, y: pad, w: width - split - pad * 1.5, h: height - pad - footer };
    align = "left";
  } else {
    let top = pad;
    if (spec.picture) {
      const share = spec.pictureLarge ? (shape === "story" ? 0.68 : 0.64) : shape === "story" ? 0.5 : 0.46;
      const natural = spec.pictureFit === "contain" && spec.picture.aspect ? Math.round((width - inset * 2) / spec.picture.aspect + inset) : Infinity;
      const pictureHeight = Math.min(Math.round(height * share), natural);
      steps.push({ op: "picture", key: spec.picture.key, x: inset, y: inset, w: width - inset * 2, h: pictureHeight - inset, fit: spec.pictureFit ?? "cover", fade: "bottom" });
      top = pictureHeight + Math.round(28 * scale);
      if (spec.portrait) {
        const r = Math.round(78 * scale);
        steps.push({ op: "portrait", key: spec.portrait.key, cx: width / 2, cy: pictureHeight - Math.round(10 * scale), r });
        top += r - Math.round(10 * scale);
      }
    } else if (spec.portrait) {
      const r = Math.round((shape === "story" ? 190 : shape === "wide" ? 110 : 150) * scale);
      const cy = pad + r + Math.round((shape === "story" ? 120 : 20) * scale);
      steps.push({ op: "portrait", key: spec.portrait.key, cx: width / 2, cy, r });
      top = cy + r + Math.round(36 * scale);
    } else if (shape === "story") {
      top = Math.round(height * 0.2);
    }
    textBox = { x: pad, y: top, w: width - pad * 2, h: height - top - footer };
  }
  steps.push({ op: "frame", inset });
  // A short column sits in the middle of the room it has, not at its top
  // with the lower half of the card empty.
  const text = column(spec, textBox, align, scale, measure);
  const bottom = Math.max(textBox.y, ...text.map((step) => ("h" in step ? step.y + step.h : step.op === "text" || step.op === "rule" ? step.y : 0)));
  const slack = Math.max(0, Math.floor((textBox.y + textBox.h - bottom) / 2));
  steps.push(...(slack ? text.map((step) => ("y" in step ? { ...step, y: step.y + slack } : step)) : text));

  const creditFont: CardFont = { face: "ui", size: shape === "wide" ? 17 : 22, weight: 500 };
  const baseline = height - inset - (shape === "wide" ? 16 : 28);
  if (spec.footnote) {
    const room = width - pad * 2 - measure(CARD_CREDIT, creditFont) - 40;
    const footnoteFont: CardFont = { face: "display", size: shape === "wide" ? 17 : 22 };
    const footnote = clampLines(wrapText(spec.footnote, room, footnoteFont, measure), 1, room, footnoteFont, measure)[0];
    if (footnote) {
      steps.push({ op: "text", text: footnote, x: pad, y: baseline, font: footnoteFont, color: ink.muted, align: "left", alpha: 0.85 });
    }
  }
  steps.push({ op: "text", text: CARD_CREDIT, x: width - pad, y: baseline, font: creditFont, color: ink.faint, align: "right", alpha: 0.7 });
  return steps;
}

// Every picture a card draws, by key, for the renderer to fetch first.
export function pictureKeys(spec: CardSpec): string[] {
  return [spec.picture?.key, spec.portrait?.key].filter((key): key is string => Boolean(key));
}

// Whether any picture on the card came from the image generator, for the
// file's "made with AI" marker (png-text-logic.ts).
export function cardHasAi(spec: CardSpec): boolean {
  return Boolean(spec.picture?.ai || spec.portrait?.ai);
}
