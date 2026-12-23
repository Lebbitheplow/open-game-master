// Text size (Settings > Appearance) sets the root font size, so only lengths
// in rem follow it. A font size or line height written in pixels stayed the
// same at 150% while the rest of the page grew around it: the hints, labels
// and badges (`text-[11px]` alone is used over 800 times) stayed small, which
// is the text a reader who asks for bigger text most needs.
//
// The build turns each such pixel length into the rem that is the same size
// at the default 16px root, so nothing changes at 100% and everything follows
// the reader's choice. The server runs it as a PostCSS plugin
// (scripts/postcss-font-rem.mjs); the apps run it over their own sheets and
// over the game sheet they compile from this repo (their build-renderer.mjs),
// so one rule serves the website and both apps.
//
// Only a plain pixel length is turned: `calc()`, `clamp()`, `em`, `%` and
// unitless line heights already say what they mean.
//
// It also keeps text at a size people can read. Labels and hints were written
// at 11, 10, 9 and even 8 pixels, in some 1,400 places, and each looked fine
// to whoever wrote it. A font size under 12px (or 0.75rem) becomes 12px, and
// a line height too low for 12px letters rises with it. The reader's own Text
// size then grows or shrinks everything from there.
//
// Two variables in globals.css say a smaller size on purpose, and a variable
// is left alone: --text-caps for a label in tracked capitals (11px, as tall as
// 15px lower case) and --text-mark for a figure on a badge or a token that is
// a mark more than a word. A sentence never takes either.

export const ROOT_PX = 16;
export const SCALED_PROPERTIES = new Set(["font-size", "line-height"]);

// The least a font size, and the line under it, may be, in rem.
const FLOOR = { "font-size": 0.75, "line-height": 0.875 };

const PIXELS = /^(-?(?:\d+\.?\d*|\.\d+))px(\s*!important)?$/i;

const REMS = /^(\d+\.?\d*|\.\d+)rem(\s*!important)?$/i;

// "13px" -> "0.8125rem", "9px" -> "0.75rem"; anything that is not a plain
// length comes back as it was. Zero stays zero: it hides text on purpose.
export function readableRem(property, value) {
  const trimmed = value.trim();
  const pixels = PIXELS.exec(trimmed);
  const match = pixels ?? REMS.exec(trimmed);
  if (!match) return value;
  const rem = pixels ? Number(match[1]) / ROOT_PX : Number(match[1]);
  const floor = FLOOR[property.trim().toLowerCase()] ?? 0;
  if (!pixels && (rem >= floor || rem === 0)) return value;
  const kept = rem > 0 ? Math.max(rem, floor) : rem;
  const figure = Number.isInteger(kept) ? String(kept) : String(Number(kept.toFixed(4)));
  return `${figure}rem${match[2] ? " !important" : ""}`;
}

export function scalesWithText(property) {
  return SCALED_PROPERTIES.has(property.trim().toLowerCase());
}

// The same over a whole sheet, for a build with no PostCSS (the apps' shell
// sheets and the game sheet their Tailwind CLI writes). A declaration is a
// property, a colon and a value up to the next `;` or `}`; custom properties
// (`--x: 11px`) are left alone, since a variable may hold a length that is
// not a font size.
const DECLARATION = /(^|[;{\s])(font-size|line-height)(\s*:\s*)([^;{}]+?)(\s*)(?=[;}])/gi;

export function sheetFontsToRem(css) {
  return css.replace(DECLARATION, (whole, before, property, colon, value, after) => {
    const turned = readableRem(property, value);
    return turned === value ? whole : `${before}${property}${colon}${turned}${after}`;
  });
}
