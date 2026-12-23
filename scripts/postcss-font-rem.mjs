// PostCSS plugin: pixel font sizes and line heights become rem, so the
// reader's Text size reaches every word, and none is set too small to read
// (scripts/lib/font-rem.mjs says why).
// Runs after Tailwind in postcss.config.mjs, so `text-[11px]` is caught in
// the CSS Tailwind writes for it.
import { readableRem, scalesWithText } from "./lib/font-rem.mjs";

export default function fontRem() {
  return {
    postcssPlugin: "odm-font-rem",
    Declaration(declaration) {
      if (!scalesWithText(declaration.prop)) return;
      const turned = readableRem(declaration.prop, declaration.value + (declaration.important ? " !important" : ""));
      const value = turned.replace(/\s*!important$/, "");
      if (value !== declaration.value) declaration.value = value;
    },
  };
}
fontRem.postcss = true;
