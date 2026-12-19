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

export const ROOT_PX = 16;
export const SCALED_PROPERTIES = new Set(["font-size", "line-height"]);

const PIXELS = /^(-?(?:\d+\.?\d*|\.\d+))px(\s*!important)?$/i;

// "11px" -> "0.6875rem"; anything else comes back as it was.
export function pixelsToRem(value) {
  const match = PIXELS.exec(value.trim());
  if (!match) return value;
  const rem = Number(match[1]) / ROOT_PX;
  const figure = Number.isInteger(rem) ? String(rem) : String(Number(rem.toFixed(4)));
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
    const turned = pixelsToRem(value);
    return turned === value ? whole : `${before}${property}${colon}${turned}${after}`;
  });
}
