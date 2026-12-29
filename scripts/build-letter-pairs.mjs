// Builds src/lib/pdf-import/letter-pairs.ts: how often one letter follows
// another in the languages the app is written in, taken from the app's own
// interface text (src/lib/i18n). The PDF reader uses it to tell lookalike
// letters apart in a book that does not say which letter its shapes stand
// for (coded-font-logic.ts). Run it again only when the alphabet it covers
// changes: node scripts/build-letter-pairs.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { foldLetter, PAIR_CLASSES, wordClass } from "../src/lib/pdf-import/letter-class-logic.ts";

const read = (lang) => JSON.parse(readFileSync(new URL(`../src/lib/i18n/${lang}.json`, import.meta.url), "utf8"));
const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
const keys = (value) => (value && typeof value === "object" ? Object.entries(value).flatMap(([key, inner]) => (typeof inner === "string" ? [key] : keys(inner))) : []);
const texts = {
  en: keys(read("de")),
  de: strings(read("de")),
  es: strings(read("es")),
  fr: strings(read("fr")),
  tr: strings(read("tr")),
};

const lines = Object.entries(texts).map(([lang, list]) => {
  const counts = Array.from({ length: PAIR_CLASSES }, () => new Array(PAIR_CLASSES).fill(0.3));
  for (const text of list) {
    const plain = ` ${text.replace(/\{[^}]*\}/g, " ").replace(/https?:\S+/g, " ")} `;
    let before = wordClass(" ");
    for (const letter of plain) {
      const now = wordClass(foldLetter(letter));
      counts[before][now] += 1;
      before = now;
    }
  }
  const row = counts
    .map((after) => {
      const total = after.reduce((sum, count) => sum + count, 0);
      return after.map((count) => String.fromCharCode(48 + Math.min(40, Math.round(-Math.log(count / total) * 4)))).join("");
    })
    .join("");
  return `  ${lang}: ${JSON.stringify(row)},`;
});
writeFileSync(
  new URL("../src/lib/pdf-import/letter-pairs.ts", import.meta.url),
  `// Made by scripts/build-letter-pairs.mjs from the app's own interface text;
// not edited by hand. For each language, how unlikely each letter is after
// each other one: one character a pair, in quarters of a natural log, from
// "0". The classes are letter-class-logic.ts's.
export const LETTER_PAIRS: Record<string, string> = {
${lines.join("\n")}
};
`,
);
