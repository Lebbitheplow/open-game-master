// The party a book is written for, from the way its cover and first pages
// say it: "for four to six characters of 3rd level", "a Level 1-2
// adventure", "4 personnages de niveau 3". Pure.

// The size is 4 when the book does not say (a workshop needs one), and
// `stated` says whether it did; `levelTo` is the top of a range ("levels 3
// to 5").
export type Party = { size: number; level: number; stated?: boolean; levelTo?: number };

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const COUNTS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  deux: 2, trois: 3, quatre: 4, cinq: 5, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, zwei: 2, drei: 3, vier: 4, f\u00fcnf: 5, sechs: 6,
};
const TO = "\\s*(?:[\u2013\u2014-]|to|and|or|/|\u00e0|et|a|y|o|bis|und|\u0434\u043e|\u5230|\u81f3)\\s*";
const WHO = "(?:player\\s+)?(?:characters?|adventurers?|heroes|players?|part(?:y|ies)|pcs)";
const NTH = "(?:st|nd|rd|th)";

const LEVELS: RegExp[] = [
  // "1st-level characters", "for 3 to 5 5th-level players".
  new RegExp(`(?<!\\d)(\\d{1,2})${NTH}(?:${TO}(\\d{1,2})${NTH})?[-\\s]level\\s+${WHO}\\b`, "i"),
  new RegExp(`\\b${WHO}\\s+of\\s+(\\d{1,2})${NTH}(?:${TO}(\\d{1,2})${NTH})?\\s+level\\b`, "i"),
  new RegExp(`\\bfor\\s+(?:characters\\s+of\\s+)?levels?\\s+(\\d{1,2})${TO}(\\d{1,2})\\b`, "i"),
  // "three to seven characters, levels 1 and 2", "for character levels 1-3".
  new RegExp(`\\b${WHO},?\\s+(?:of\\s+)?levels?:?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?\\b`, "i"),
  // "for Level 5 Players", "four level 5 player characters".
  new RegExp(`\\blevels?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?\\s+${WHO}\\b`, "i"),
  new RegExp(`(?<!\\d)(\\d{1,2})${NTH}(?:${TO}(\\d{1,2})${NTH})?[-\\s]level\\s+(?:adventure|one[-\\s]shot|quest|module|dungeon)\\b`, "i"),
  new RegExp(`\\blevels?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?\\s+(?:adventure|one[-\\s]shot|quest|module|dungeon)\\b`, "i"),
  // French, Spanish, German, Italian, Russian, Turkish, Chinese.
  new RegExp(`(?:personnages?|aventuriers?|h\u00e9ros|joueurs|aventure)\\s+(?:de|du)\\s+niveaux?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?`, "i"),
  new RegExp(`(?:personajes?|jugadores|aventureros|h\u00e9roes|aventura)\\s+(?:de\\s+)?nivel(?:es)?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?`, "i"),
  /(?:personajes?|jugadores|aventureros|h\u00e9roes)\s+de\s+(\d{1,2})(?:er|\.?[\u00ba\u00b0]|ro|do|to)?\s+nivel/i,
  new RegExp(`(?:charaktere|abenteurer|helden|spieler|abenteuer)\\s+(?:der\\s+|ab\\s+|f\u00fcr\\s+)?stufen?\\s+(\\d{1,2})(?:${TO}(\\d{1,2}))?`, "i"),
  /(?:charaktere|abenteurer|helden|spieler)\s+(?:der\s+)?(\d{1,2})\.\s+stufe/i,
  /(?:personaggi|avventurieri|giocatori)\s+di\s+(?:livello\s+)?(\d{1,2})[\u00b0\u00ba]?(?:\s+livello)?/i,
  /(?:\u043f\u0435\u0440\u0441\u043e\u043d\u0430\u0436|\u0433\u0435\u0440\u043e|\u0438\u0433\u0440\u043e\u043a)\p{L}*\s+(\d{1,2})(?:\s*[\u2013-]\s*(\d{1,2}))?(?:-?\u0433\u043e|-?\u0445)?\s+\u0443\u0440\u043e\u0432/iu,
  /(\d{1,2})\.?\s*seviye\p{L}*\s+(?:karakter|oyuncu|maceraper)/iu,
  /(\d{1,2})(?:\s*(?:[\u2013-]|\u5230|\u81f3)\s*(\d{1,2}))?\s*\u7ea7\u7684?(?:\u89d2\u8272|\u5192\u9669\u8005|\u73a9\u5bb6|\u5192\u9669)/u,
];

const COUNT = Object.keys(COUNTS).join("|");
const PEOPLE = "(?:player\\s+)?(?:characters?|players|adventurers|heroes|pcs)|personnages|aventuriers|joueurs|personajes|jugadores|aventureros|charaktere|abenteurer|helden|spieler|personaggi|giocatori|\u0438\u0433\u0440\u043e\u043a\\p{L}*|\u043f\u0435\u0440\u0441\u043e\u043d\u0430\u0436\\p{L}*|oyuncu|karakter";
// Between the number and the people, at most the level they are.
const SIZE = new RegExp(`(?<![\\p{L}\\d]|levels?[:\\s-]{1,2})(${COUNT}|\\d)(?:${TO}(?:${COUNT}|\\d))?\\s+(?:\\d{1,2}${NTH}(?:${TO}\\d{1,2}${NTH})?[-\\s]level\\s+|level[-\\s]+\\d{1,2}\\s+)?(?:${PEOPLE})(?!\\p{L})`, "giu");
const LISTED = new RegExp(`\\b(?:players|characters|joueurs|jugadores|spieler)\\s*:\\s*(\\d)`, "i");

// "A fourth/fifth level adventure", "de primer nivel" as the digits the
// patterns read.
function inDigits(printed: string): string {
  const words = ORDINALS.join("|");
  return printed
    .replace(new RegExp(`\\b(${words})(?=(?:\\s*(?:/|-|to|or|and)\\s*(?:${words}))?[-\\s]+level\\b)`, "gi"), (word) => {
      const n = ORDINALS.indexOf(word.toLowerCase()) + 1;
      return `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
    })
    .replace(/\bprimer(?=\s+nivel\b)/gi, "1er")
    // A scan's "l" for the 1 of "1er nivel".
    .replace(/\bl(?=er\s+nivel\b)/g, "1")
    // "3-4 jugadores de 1er nivel": the count stays with its people.
    .replace(/\*\*/g, "");
}

export function partyOf(printed: string, fileName = ""): Party | null {
  const text = inDigits(printed);
  let level: RegExpExecArray | null = null;
  for (const pattern of LEVELS) {
    level = pattern.exec(text);
    if (level) break;
  }
  // Nothing on the pages: "The Last Light Below Level 1.pdf".
  level ??= /(?:^|[\s_-])(?:level|lvl|niveau|nivel|stufe)[\s_-]?(\d{1,2})(?:-(\d{1,2}))?(?!\d)/i.exec(fileName.replace(/\.[a-z]{2,4}$/i, ""));
  if (!level) return null;
  const value = Number(level[1]);
  if (!value || value > 20) return null;
  // "Each time one character is hurt" is no party: a count of one says so
  // only beside the level ("for one level-1 player character").
  const size = LISTED.exec(text) ?? [...text.matchAll(SIZE)].find((found) => !/^(?:1|one)$/i.test(found[1]) || /level/i.test(found[0]));
  const count = size ? (COUNTS[size[1].toLowerCase()] ?? Number(size[1])) : 4;
  const top = Number(level[2]);
  return { size: Math.min(10, Math.max(1, count || 4)), level: value, ...(size ? { stated: true } : {}), ...(top > value && top <= 20 ? { levelTo: top } : {}) };
}
