// Splitting and comparing text the same way in every language: Unicode
// letters, marks and digits, never an ASCII range, so "Niccolò", "José" and
// "Église" are whole words. Pure and dependency-free so scripts can load it
// directly; the language-specific half (stop words, stemming) is
// ./language.ts.

// What a word is made of, in every script and wherever a word's edge is
// read: letters, digits and the combining marks that belong to a letter, so
// a decomposed "é" (e + U+0301) never splits one. A regex source fragment,
// for the character classes of the patterns that read text people write.
export const WORD_CHAR = "\\p{L}\\p{M}\\p{N}";

// A sign before a number at a word's start is the number's ("+1", "-2"): an
// item's bonus is part of its name, while "2d6+3" stays dice.
const SIGN = `(?:(?<![${WORD_CHAR}])[+-](?=\\p{N}))?`;
// A word keeps the apostrophes, hyphens and underscores inside it
// ("dell'oracolo", "marla's", "don't", "t-uisce"): each Snowball stemmer and
// stop list already handles its own language's elisions, possessives and
// contractions when it sees the word whole, and splitting first would break
// them (English "don't" would leave "don" behind as a word). At a word's
// edge they are punctuation, so "_Marla_" is Marla.
const WORD = new RegExp(`${SIGN}[${WORD_CHAR}]+(?:['’_-][${WORD_CHAR}]+)*`, "gu");
// What a key is made of: the runs of letters, marks and digits, with a
// number's sign.
const KEY_PART = new RegExp(`${SIGN}[${WORD_CHAR}]+`, "gu");
const SPLIT = new RegExp(`(${WORD.source})`, "u");
const WORD_CHARACTER = new RegExp(`[${WORD_CHAR}]`, "u");

// One Unicode form, compatibility forms included (the ligature "ﬁ" is "fi", a
// fullwidth "Ａ" is "A"), every apostrophe straight (the typographic ones, the
// modifier letter "ʼ", which Unicode counts as a letter, and the acute accent
// "´", whose compatibility form is a space and a combining accent), and the
// minus sign a hyphen-minus, so "−1" is "-1".
function straight(text: string): string {
  return text.replace(/[‘’ʼ´]/g, "'").replace(/−/g, "-").normalize("NFKC");
}


// The words of a text, in one Unicode form, every apostrophe straight, case as
// written.
export function words(text: string): string[] {
  return straight(text).match(WORD) ?? [];
}

// The text as written, cut at its words: the gaps at even indexes, the words
// at odd ones, so a view can mark words without moving a character.
export function splitWords(text: string): string[] {
  return text.split(SPLIT);
}

// What two texts are compared by, as names, searches or map keys: their runs
// of letters and digits in lower case, one space apart, every other mark a
// gap. "Hunter's Mark", "Hunter`s Mark", "hunter_s_mark" and "HUNTER-S-MARK"
// are one name, a decomposed "Niccolò" is the composed one, and case folds in
// full by Unicode ("Straße" is "STRASSE"), which SQLite's NOCASE, LOWER() and
// LIKE do only for ASCII. Accents stay ("papà" is not "papa"), and so does a
// number's sign ("+1"). A key is only ever compared with another key: what is
// shown, stored or sent keeps the text as written. Upper case before lower,
// so a letter whose upper case is two ("ß" is "SS") folds too.
export function textKey(text: string): string {
  if (text.length > KEY_MEMO_TEXT) {
    return keyOf(text);
  }
  let key = KEY_MEMO.get(text);
  if (key === undefined) {
    key = keyOf(text);
    if (KEY_MEMO.size >= KEY_MEMO_SIZE) {
      KEY_MEMO.clear();
    }
    KEY_MEMO.set(text, key);
  }
  return key;
}

function keyOf(text: string): string {
  return (straight(text).match(KEY_PART) ?? []).join(" ").toUpperCase().toLowerCase();
}

// The keys of short texts already asked for. The same few hundred names
// (the items on a sheet, the spells, the creatures of a fight) are keyed
// again on every sheet read and every lookup, and a key took three regular
// expressions and a Unicode normalization each time: a fifth of a board
// refresh. A key depends on its text alone, so a kept one is never stale.
// Names only, never prose, and the table is emptied when it fills.
const KEY_MEMO = new Map<string, string>();
const KEY_MEMO_SIZE = 4096;
const KEY_MEMO_TEXT = 80;

// What a search typed as you go compares by (the composer's @ menu, issue
// 650): textKey with accents and apostrophes set aside, so "fabb" finds
// "Fàbbro" and "thundertrees" finds "Thundertree's" on a phone keyboard
// that offers neither. Never an identity: two names this folds together may
// be two people, which is why textKey keeps both.
export function searchKey(text: string): string {
  return textKey(text.replace(/['‘’ʼ´`]/g, "")).normalize("NFD").replace(/\p{M}/gu, "");
}

// A word typed with an ending the name's word lacks: "goblins" for Goblin,
// "witches" for Witch, "épées" for Épée. A letter or two after a word of
// three or more, which is how most languages mark a plural, so no one
// language's rule is written here.
function typedLonger(typed: string, word: string): boolean {
  return word.length >= 3 && typed.length > word.length && typed.length - word.length <= 2 && typed.startsWith(word);
}

// What a search box's text finds among names, and how near each find is to
// what was typed: the pickers of the books' spells, items, creatures and the
// rest. The search was one phrase looked for whole in the name, the finds
// listed by name, so "variant human" missed "Human (Variant)", "chainmail"
// missed "Chain Mail", "owl bear", "destinys call" and "goblins" found
// nothing, and "Shield" sat behind a page of Animated and Arrow-Catching
// Shields. Compared by searchKey, so case, accents, apostrophes and hyphens
// never matter. The answer is a rank, lower nearer, or null for no find:
//   0  the name is what was typed
//   1  the name starts with it, word by word
//   2  every word typed starts a word of the name, in any order
//   3  as 1, and 4 as 2, read loosely: a word typed longer than the name's
//      (typedLonger), or words written together or apart ("chainmail",
//      "halforc", "owl bear"): what was typed, without its spaces, where a
//      word of the name starts
//   5  every word typed is inside a word of the name ("ring" in "Earrings")
// The loose readings come after the exact ones, so "then" lists every name
// with a "the" only below the names that hold "then". Several spellings (a
// spell's other names) take the nearest. An empty search finds every name,
// none nearer than another.
export function nameSearch(query: string): (...spellings: string[]) => number | null {
  const typed = searchKey(query);
  const typedWords = typed.split(" ");
  const together = typedWords.join("");
  const rankOf = (spelling: string): number | null => {
    const name = searchKey(spelling);
    if (name === typed) {
      return 0;
    }
    const held = name.split(" ");
    const togetherAt = (at: number) => held.slice(at).join("").startsWith(together);
    const inOrder = (starts: (word: string, of: string) => boolean) => typedWords.every((word, at) => at < held.length && starts(word, held[at]));
    const anyOrder = (found: (word: string, of: string) => boolean) => typedWords.every((word) => held.some((of) => found(word, of)));
    const starts = (word: string, of: string) => of.startsWith(word);
    const startsOrLonger = (word: string, of: string) => of.startsWith(word) || typedLonger(word, of);
    if (inOrder(starts)) {
      return 1;
    }
    if (anyOrder(starts)) {
      return 2;
    }
    if (togetherAt(0) || inOrder(startsOrLonger)) {
      return 3;
    }
    if (held.some((_, at) => at > 0 && togetherAt(at)) || anyOrder(startsOrLonger)) {
      return 4;
    }
    return anyOrder((word, of) => of.includes(word) || typedLonger(word, of)) ? 5 : null;
  };
  return (...spellings) => {
    if (!typed) {
      return 0;
    }
    let nearest: number | null = null;
    for (const spelling of spellings) {
      const rank = rankOf(spelling);
      if (rank !== null && (nearest === null || rank < nearest)) {
        nearest = rank;
      }
    }
    return nearest;
  };
}

// Rows in the order a search lists them: the nearest find first (nameSearch),
// each rank in the order the rows came in, so a list in name order stays in
// name order within a rank and pages the same way every time. A row the
// search does not find by these spellings stays, last: this only orders
// (rows found by one reading and merged with rows found by another).
export function nearestFirst<T>(rows: readonly T[], query: string, spellingsOf: (row: T) => readonly string[]): T[] {
  const rank = nameSearch(query);
  return rows
    .map((row) => ({ row, rank: rank(...spellingsOf(row)) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => (a.rank === b.rank ? 0 : a.rank < b.rank ? -1 : 1))
    .map((found) => found.row);
}

// The rows a search box's text finds, nearest first.
export function searchNamed<T>(rows: readonly T[], query: string, spellingsOf: (row: T) => readonly string[]): T[] {
  const rank = nameSearch(query);
  return nearestFirst(
    rows.filter((row) => rank(...spellingsOf(row)) !== null),
    query,
    spellingsOf,
  );
}

// Where `phrase` stands in `text` as whole words, offsets into textKey(text):
// "Marla" is in "Marla's sword" and "Oracolo" in "dell'Oracolo", but "José"
// is not in "Joséphine".
export function phraseOffsets(text: string, phrase: string): number[] {
  const key = textKey(text);
  const wanted = textKey(phrase);
  if (!wanted) {
    return [];
  }
  const found: number[] = [];
  for (let at = key.indexOf(wanted); at >= 0; at = key.indexOf(wanted, at + 1)) {
    const before = at === 0 ? "" : key[at - 1];
    const after = key[at + wanted.length] ?? "";
    if (!WORD_CHARACTER.test(before) && !WORD_CHARACTER.test(after)) {
      found.push(at);
    }
  }
  return found;
}

export function containsPhrase(text: string, phrase: string): boolean {
  return phraseOffsets(text, phrase).length > 0;
}

// A pattern that finds any of these names as whole words in text as
// written, either Unicode form, longest name first so "Marla Venn" is never
// read as "Marla" with a word left over. The match's offsets are offsets
// into that text, which a view or a reader slices.
export function namesPattern(names: Iterable<string>, flags: string): RegExp {
  const spellings = [...new Set([...names].flatMap((name) => [name.normalize("NFC"), name.normalize("NFD")]))]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![${WORD_CHAR}])(?:${spellings.join("|")})(?![${WORD_CHAR}])`, flags);
}

// The words a text writes in lower case somewhere: common words ("old",
// "captain", "the"), not names, wherever a capital only marks a sentence
// start. What replaces a hand-written list of titles in every language.
export function commonWords(texts: readonly string[]): Set<string> {
  const common = new Set<string>();
  for (const text of texts) {
    for (const word of words(text)) {
      if (/^\p{Ll}/u.test(word)) {
        common.add(textKey(word));
      }
    }
  }
  return common;
}

// The words a search looks for in a text: its keyed words of three letters
// or more, less the stop words given (src/lib/language/language.ts
// stopWordsFor, passed in so a browser module never loads the stemmers). In
// order, repeats kept.
export function searchWords(text: string, stopWords: ReadonlySet<string>): string[] {
  return textKey(text)
    .split(" ")
    .filter((word) => word.length >= 3 && !stopWords.has(word));
}

// A name made into an id or a file name: its key's words joined by "_", a
// number's sign dropped, in any script, so two names never share one only
// because neither has an ASCII letter. Empty when the name has no letter or
// digit at all, for the caller to refuse or replace.
export function slugOf(name: string): string {
  return textKey(name).replace(/[+-]/g, "").replaceAll(" ", "_");
}

// A name made into an id whose format is pinned to ASCII (a world pack id,
// a generated image's path, a username): accents dropped ("Épée" is "epee",
// "Straße" is "strasse").
// Empty for a name in another script, which has nothing left, for the caller
// to replace.
export function asciiSlugOf(name: string): string {
  const ascii = slugOf(name).normalize("NFKD").replace(/\p{M}/gu, "");
  return ascii.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// A record by the name a caller gives: one of the record's spellings, whole,
// compared by textKey, so "giant_spider" and "Giant-Spider" are the Giant
// Spider and an accented name matches. Anything else is none, never the
// record whose name holds it or the rest of it: "spider" is no Giant Spider,
// a giant elk no Elk, "the wolf" no Wolf; the refusal names the records
// namesHolding finds.
export function findNamed<T>(list: readonly T[], name: string, spellingsOf: (entry: T) => readonly [string, ...string[]]): T | null {
  const wanted = textKey(name);
  return wanted ? (list.find((entry) => spellingsOf(entry).some((spelling) => textKey(spelling) === wanted)) ?? null) : null;
}

// The records whose name holds the name as whole words, for the refusal of
// a name no record has: "spider" names the Giant Spider.
export function namesHolding<T>(list: readonly T[], name: string, spellingsOf: (entry: T) => readonly [string, ...string[]]): T[] {
  return textKey(name) ? list.filter((entry) => containsPhrase(spellingsOf(entry)[0], name)) : [];
}

// The order names are listed in, the same on every server and at every
// table: Unicode's collation ("en" is CLDR's root order, which English does
// not tailor; a bare locale would follow the host's), case and accents set
// aside, numbers by value ("Room 9" before "Room 10"). SQLite's NOCASE puts
// every name that starts with a letter outside ASCII after Z.
const NAME_ORDER = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function compareNames(a: string, b: string): number {
  return NAME_ORDER.compare(a, b);
}

export const byName = (a: { name: string }, b: { name: string }) => compareNames(a.name, b.name);

// A whole number as a person writes it at any table: digits, with ".", ",",
// an apostrophe (Swiss "1'000") or a space between groups of exactly three
// ("1.000", "1,000", "1 000" are a thousand). A part of a whole is never read: "1,5" is one and a half at one
// table and fifteen at another, so the reason comes back instead, naming the
// mark, for the caller to ask again.
const GROUPED = /^[+-]?\d{1,3}([.,   '’])\d{3}(?:\1\d{3})*$/;

export function writtenWholeNumber(text: string): number | { unread: string } {
  const written = text.trim();
  if (/^[+-]?\d+$/.test(written) || GROUPED.test(written)) {
    return Number(written.replace(/[^\d+-]/g, ""));
  }
  const marks = [...new Set(Array.from(written.matchAll(/\d([^\d])(?=\d)/gu), (found) => found[1]))];
  const mark = marks[0];
  if (marks.length > 1) {
    return { unread: `"${written}" mixes ${marks.map((each) => (each.trim() ? `"${each}"` : "a space")).join(" and ")}: one mark stands between groups of three, as in "1${mark}000"` };
  }
  if (mark && !GROUPED.test(`1${mark}000`)) {
    return { unread: `in "${written}", "${mark}" is no mark between digits: groups of three take ".", ",", "'" or a space, as in "1.000"` };
  }
  return {
    unread: mark
      ? `in "${written}", ${mark.trim() ? `"${mark}"` : "a space"} between digits stands only before a group of three, as in "1${mark}000"`
      : `"${written}" is not one`,
  };
}

// Text cut to fit `max` characters at a word's edge, with an ellipsis that
// says it was cut. A hard slice left "so Ned would not be aba" on the Bonds
// tab (issue 644), which reads as a typo, not as more to come. A single word
// longer than half the room is still cut inside it rather than leaving
// almost nothing.
export function clipText(text: string, max: number): string {
  const whole = text.trim();
  if (whole.length <= max) {
    return whole;
  }
  const room = whole.slice(0, max - 1);
  const edge = room.search(/\s\S*$/u);
  const kept = edge >= max / 2 ? room.slice(0, edge) : room;
  return `${kept.replace(/[\s,;:.!?…-]+$/u, "")}…`;
}

// A line the GM wrote, without the quote marks wrapped round it: whatever
// shows it adds its own, and the first-move card read ""“...”"" with the
// GM's and the card's both (issue 644). The marks go only when they wrap the
// whole line: one with quotes inside (“Wait,” she said, “stay.”) is two
// quotes, not one, and stays as written.
const WRAPPING_QUOTES = /^["“”„«‘\s]+|["“”»’\s]+$/gu;
const DOUBLE_QUOTE = /["“”„«»]/u;

export function unquoted(text: string): string {
  const line = text.trim();
  if (!DOUBLE_QUOTE.test(line.slice(0, 1)) && !line.startsWith("‘")) {
    return line;
  }
  const core = line.replace(WRAPPING_QUOTES, "");
  return core && !DOUBLE_QUOTE.test(core) ? core : line;
}

// A clause as a sentence: its own closing mark kept, a full stop added only
// when it has none, so "using the plank and shield." never reads ".." once a
// line adds its own (issue 644).
export function asSentence(text: string): string {
  const clause = text.trim();
  return /[.!?…]["”’)]?$/u.test(clause) ? clause : `${clause}.`;
}

// A defensive backstop, not a travel parser. The model still owns obstacles
// and actual movement via move_party. Only cut an unambiguously asserted
// arrival at an explicitly declared destination that is not on the map.
// Unsupported phrasing is left alone rather than guessing a destination.
const normalizePlace = (name: string) => name.normalize("NFC").toLocaleLowerCase().trim().replace(/^(?:the|den|dem|der|das|die)\s+/u, "");
const storyQuotes = /["„“”«»‹「『]/u;
const deMove = /\b(?:ich|wir|und)\s+(?:geh(?:e|en)|lauf(?:e|en)|reit(?:e|en)|fahr(?:e|en)|reis(?:e|en)|folg(?:e|en))\s+(?:(?:jetzt|dann|gleich|weiter|zurück)\s+)*(?:(?:mit|der spur)\s+[^.!?]{1,70}?\s+)?(?:zu|zum|zur|nach|ins|in den|in die|in das)\s+([^;,!.?\n]+?)(?=\s+und\b|\s+aber\b|$|[;,!.?\n])/giu;
const enMove = /\b(?:I|we)\s+(?:go|walk|ride|travel|head|return)\s+(?:(?:now|back|on)\s+)*(?:to|into)\s+([^;,!.?\n]+?)(?=\s+and\b|\s+but\b|$|[;,!.?\n])/giu;
const potential = /\b(?:wenn|falls|bevor|sobald|if|unless|before|once|might|would|not|never|nicht|nie)\b/iu;
const deArrive = /\b(?:(?:ihr|wir|die gruppe|die drei)\s+erreich(?:t|en)|erreicht\s+ihr|(?:ihr|wir)\s+(?:kommt|kommen)\s*(?:[^.!?]{0,40}\s)?an\b|kommt\s+ihr\s*(?:[^.!?]{0,35}\s)?an\b)/iu;
const enArrive = /\b(?:(?:you|the party|the group)\s+(?:reach(?:es)?|arrive(?:s)?(?:\s+at)?)|there\s+you\s+are)\b/iu;
const sentences = /[^.!?\n]+(?:[.!?]+|$)/gu;

function explicitPlace(line: string, language: string) {
  const matches = [...line.matchAll(language === "german" ? deMove : enMove)]
    .filter((match) => {
      // Only a first-person declarative clause, not a hypothetical/quote.
      const offset = match.index ?? 0;
      const prefix = line.slice(0, offset).split(/[.!?\n]/u).at(-1)?.trim() ?? "";
      return !storyQuotes.test(prefix)
        && !potential.test(prefix)
        && (!/^und\b/iu.test(match[0]) || /\b(?:ich|wir)\b/iu.test(prefix))
        && line[(match.index ?? 0) + match[0].length] !== "?"
        && match[1].trim().split(/\s+/u).length <= 9;
    })
    .map((match) => normalizePlace(match[1]));
  const unique = [...new Set(matches)];
  return unique.length === 1 ? unique[0] : "";
}

function namesPlace(value: string, destination: string): boolean {
  const name = ` ${normalizePlace(value).replace(/[,.!?;:]/gu, " ")} `;
  return name.includes(` ${destination} `);
}

export function trimUnconfirmedArrival(
  text: string,
  playerLine: string,
  actual: string | null,
  language: string,
): string {
  if (language !== "german" && language !== "english") return text;
  const destination = explicitPlace(playerLine, language);
  if (!destination || !actual || normalizePlace(actual) === destination) return text;

  const arrival = language === "german" ? deArrive : enArrive;
  let previousNamedRoute = false;
  for (const found of text.matchAll(sentences)) {
    const sentence = found[0];
    const named = namesPlace(sentence, destination);
    const asserted = sentence.match(arrival);
    const generic = language === "german" && /\b(?:kommt|kommen)\b[^.!?]{0,40}\ban\b/iu.test(sentence);
    // Warn only for direct assertions, never for speech or a conditional.
    if (asserted && !storyQuotes.test(sentence) && !potential.test(sentence)
      && (named || (generic && previousNamedRoute))) {
      // The sentences after a false arrival have no reliable vantage point.
      // Keep any earlier part of the narration but do not file the false
      // arrival or its dependent continuation in the shared history.
      const before = text.slice(0, found.index).trimEnd();
      const notice = language === "german"
        ? "Der Ortswechsel wurde noch nicht auf der Karte bestätigt."
        : "The change of location has not been confirmed on the map.";
      return before ? `${before}\n\n${notice}` : notice;
    }
    previousNamedRoute = named && !storyQuotes.test(sentence) && !potential.test(sentence);
  }
  return text;
}
