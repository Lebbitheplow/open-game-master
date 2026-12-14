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

// Turkish has two different I pairs. Apply the locale only to prose being
// read in Turkish, so saved identifiers and English rules names still match.
export function tableLowerCase(text: string, language: string): string {
  return language === "turkish" ? text.normalize("NFC").toLocaleLowerCase("tr") : text.toLowerCase();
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
//
// An apostrophe or a hyphen in a name is found as any of the marks it is
// written with: a sheet says "O'Brien" and a model sets "O’Brien", a
// "Jean-Luc" comes back with a no-break hyphen or an en dash. textKey reads
// them all as one gap, and a pattern over text as written found none but the
// stored one: no speaker for the line, and a hidden creature's name left on
// the table (audit 2026-12-06, C8).
export function namesPattern(names: Iterable<string>, flags: string): RegExp {
  const spellings = [...new Set([...names].flatMap((name) => [name.normalize("NFC"), name.normalize("NFD")]))]
    .sort((a, b) => b.length - a.length)
    .map((name) =>
      name
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/['’‘ʼ´]/g, "['’‘ʼ´]")
        .replace(/[-‐‑–]/g, "[-‐‑–]"),
    );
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

// Lexical hints for spoken questions. Unsupported languages fall back to the
// normal turn flow; these hints do not resolve a name or authorize an action.
const DEED_REQUEST = /(?:^|\s)(?:please|bitte|por favor|s['’]il (?:te|vous) pla[iî]t)(?=$|[,?!\s])/iu;
const HYPOTHETICAL = /^(?:(?:what|how) (?:would|might|could)(?![\p{L}\p{M}\p{N}_])|(?:was|wie) (?:würde|könnte)(?![\p{L}\p{M}\p{N}_]))|(?:^|[,;]\s*)(?:if|wenn|falls|si)\s+/iu;
const ROLL_REQUEST = /(?:^|\s)(?:roll|würfel\p{L}*|würfeln|jette|lance|tira)\s+(?:the dice|for|auf|sur|por|d20|einen?\s+wurf)/iu;
// French asks a favour with "est-ce que tu peux ...", which opens like the
// information questions below: "Mira, est-ce que tu peux soigner Arin ?" is
// a request for the heal, as "Mira, can you heal Arin?" is in English.
const MODAL_REQUEST = /(?:^|[\s,:])est-ce qu(?:e\s+|['’])(?:tu|vous)\s+(?:peux|pouvez|pourrais|pourriez|veux|voulez|voudrais|voudriez)(?![\p{L}])/iu;
const INFORMATION: Record<string, RegExp> = {
  english: /^(?:(?:what|which|when|where|why|who|whose|how|is|are|was|were|did|does|has|have)(?![\p{L}\p{M}\p{N}_]))/iu,
  german: /^(?:(?:(?:an|auf|bei|in|mit|von|vor|zu)\s+)?(?:was|wer|wen|wem|wessen|wie|wo|woher|wohin|warum|wann|welch[\p{L}]*|ist|sind|war|waren|hat|hast|haben)(?![\p{L}\p{M}\p{N}_]))/iu,
  french: /^(?:(?:qui|que|quoi|quand|comment|pourquoi|quel[\p{L}]*|où|est-ce|est|sont|a-t|as-tu)(?![\p{L}]))/iu,
  spanish: /^(?:¿\s*)?(?:(?:qu[ée]|qui[ée]n(?:es)?|cu[áa]l(?:es)?|cu[áa]ndo|d[óo]nde|c[óo]mo|por qu[ée]|hay|es|son|ha)(?![\p{L}]))/iu,
  turkish: /(?:^|\s)(?:ne(?:yi|nin|ye|den|rede|reye|reden|re|ler)?|kim(?:i|in|e|den|ler)?|nasıl|niye|hangi|kaç|m[ıiuü](?:yd[ıiuü])?)(?![\p{L}])/u,
};

// Explicit requests for the whole party's opinion. A bare "can you" could
// be an instruction; these openings ask for advice even without a question mark.
const PARTY_OPINION: Record<string, RegExp> = {
  english: /^(?:what (?:do (?:you (?:all|both|guys)|we) think|are our options|should we do)|what(?:'s| is) everyone's advice|any ideas)(?=$|[\s,?:])/iu,
  german: /^(?:was (?:meint ihr|denkt ihr|ratet ihr|haltet ihr davon|ist eure meinung|würdet ihr tun|für möglichkeiten haben wir|sollen wir tun)|wie seht ihr das|welche möglichkeiten haben wir|habt ihr (?:eine idee|ideen))(?=$|[\s,?:])/iu,
  french: /^(?:qu['’]en pensez-vous|que pensez-vous|vous en pensez quoi|qu['’]est-ce que vous en pensez|que (?:devrions-nous|devons-nous|doit-on|devrait-on) faire|qu['’]est-ce qu['’]on fait|quelles sont nos options|(?:vous avez|avez-vous) (?:une idée|des idées))(?=$|[\s,?:])/iu,
  spanish: /^(?:¿\s*)?(?:qué (?:pensáis|opináis|piensan|opinan|hacemos|deberíamos hacer|opciones tenemos)|alguna idea|tenéis (?:alguna idea|ideas))(?=$|[\s,?:])/iu,
  turkish: /^(?:sizce ne yapmalıyız|ne düşünüyorsunuz|seçeneklerimiz neler|fikri olan var mı)(?=$|[\s,?:])/u,
};

// Asked of one named companion, these first-person questions request
// advice. A second-person modal ("should you", "sollst du") is not covered.
const NAMED_ADVICE: Record<string, RegExp> = {
  english: /^(?:should (?:i|we)|what do you (?:think|suggest|recommend))(?=$|[\s,?:])/iu,
  german: /^(?:soll ich|sollen wir|sollte ich|sollten wir|was (?:meinst|denkst|rätst|empfiehlst|hältst) du|wie siehst du das)(?=$|[\s,?:])/iu,
  french: /^(?:dois-je|devrais-je|devons-nous|devrions-nous|(?:qu['’]en|que) penses-tu|tu en penses quoi|qu['’]est-ce que tu en penses|que me (?:conseilles|recommandes|suggères)-tu)(?=$|[\s,?:])/iu,
  spanish: /^(?:¿\s*)?(?:debo|debería|deberíamos|debemos|qué (?:piensas|opinas|me recomiendas|sugieres|harías))(?=$|[\s,?:])/iu,
  turkish: /^(?:sence ne yapmalıy(?:ım|ız)|ne düşünüyorsun|ne önerirsin|ne tavsiye edersin)(?=$|[\s,?:])/u,
};

const TURKISH_ACTION_REQUEST = /(?:^|\s)lütfen(?=$|[,.?!\s])|(?:^|\s)zar at\p{L}*|\p{L}+(?:ebilir|abilir) misin(?=$|[,.?!\s])/u;
const TURKISH_HYPOTHETICAL = /(?:^|\s)eğer(?=$|\s)|\p{L}+(?:saydı|seydi)(?=$|[,.?!\s])/u;

export function directQuestionTextRules(language: string) {
  const pattern = Object.hasOwn(INFORMATION, language) ? INFORMATION[language] : undefined;
  if (!pattern) return null;
  if (language === "turkish") {
    return {
      isPartyOpinion: (question: string) => PARTY_OPINION.turkish.test(tableLowerCase(question, language)),
      isNamedAdvice: (question: string) => NAMED_ADVICE.turkish.test(tableLowerCase(question, language)),
      requestsAction: (question: string) => TURKISH_ACTION_REQUEST.test(tableLowerCase(question, language)),
      isInformationQuestion: (question: string) => {
        const text = tableLowerCase(question, language);
        return pattern.test(text) && !TURKISH_HYPOTHETICAL.test(text);
      },
    };
  }
  return {
    isPartyOpinion: (question: string) => Object.hasOwn(PARTY_OPINION, language) && PARTY_OPINION[language].test(question),
    isNamedAdvice: (question: string) => Object.hasOwn(NAMED_ADVICE, language) && NAMED_ADVICE[language].test(question),
    requestsAction: (question: string) => DEED_REQUEST.test(question) || ROLL_REQUEST.test(question) || MODAL_REQUEST.test(question),
    isInformationQuestion: (content: string) => pattern.test(content) && !HYPOTHETICAL.test(content),
  };
}

// A narrowly phrased lookup, not a keyword trigger. A story action that
// happens to mention the quest log stays on the normal turn path.
const QUEST_LOG_ALL = /^(?:(?:was steht (?:in (?:unserem|dem)|im) (?:questlog|quest-log|questtagebuch)|(?:zeig(?:e)? mir|öffne) (?:bitte )?das (?:questlog|quest-log|questtagebuch))|(?:what(?:'s| is) in (?:the|our) quest log|show me (?:the|our) quest log))\s*[?？]?$/iu;
const QUEST_LOG_OPEN = /^(?:(?:was ist (?:noch (?:in (?:unserem|dem)|im)|(?:in (?:unserem|dem)|im)) (?:questlog|quest-log|questtagebuch)(?: noch)? offen|was ist (?:im|in unserem) (?:questlog|quest-log|questtagebuch) noch zu tun)|(?:what(?:'s| is) (?:still )?open in (?:the|our) quest log|what(?:'s| is) left in (?:the|our) quest log))\s*[?？]?$/iu;
// In OOC a polite status question may mention what the players believe
// already happened. Treat that preamble as a question, never as evidence
// to tick a box or as something to send to a narrator.
const OOC_QUEST_LOG_CONTEXT = /^kannst du mir zeigen,\s*was (?:nach [^.;!?？\r\n]{1,140} )?noch (?:im|in unserem) (?:questlog|quest-log|questtagebuch) offen ist\s*[?？]?$/iu;
const QUEST_LOG_ADDRESS = /^@[gd]m(?=[\s,:])[, :\t]+/iu;
// The same plain questions at a French or Spanish table, by the panel's own
// names there (Journal de quêtes, Diario de misiones): the narrator misreads
// the saved log in any language, so the stored answer serves them too.
const FR_LOG = "(?:le |du )?journal (?:de|des) quêtes";
const ES_LOG = "(?:el |del )?(?:diario|registro) de misiones";
const QUEST_LOG_ALL_FR_ES = new RegExp(`^(?:¿\\s*)?(?:qu['’]est-ce qu['’]il y a dans ${FR_LOG}|que contient ${FR_LOG}|montre(?:-moi)? ${FR_LOG}|qu[eé] hay en ${ES_LOG}|mu[eé]strame ${ES_LOG}|ens[eé][ñn]ame ${ES_LOG})\\s*[?？]?$`, "iu");
const QUEST_LOG_OPEN_FR_ES = new RegExp(`^(?:¿\\s*)?(?:qu['’]est-ce qui (?:reste|est encore) (?:ouvert|à faire) dans ${FR_LOG}|qu['’]est-ce qu['’]il reste (?:à faire )?dans ${FR_LOG}|qu[eé] (?:queda|sigue) (?:pendiente|abierto|por hacer) en ${ES_LOG})\\s*[?？]?$`, "iu");

export function questLogReadScope(text: string, outOfCharacter: boolean): "all" | "open" | null {
  const clean = unquoted(text.trim()).replace(QUEST_LOG_ADDRESS, "").trim();
  if (/[\r\n]/u.test(clean)) return null;
  if (QUEST_LOG_ALL.test(clean) || QUEST_LOG_ALL_FR_ES.test(clean)) return "all";
  if (QUEST_LOG_OPEN.test(clean) || QUEST_LOG_OPEN_FR_ES.test(clean) || (outOfCharacter && OOC_QUEST_LOG_CONTEXT.test(clean))) return "open";
  return null;
}

// Allow an unrelated in-world action before a distinct, read-only request.
export function separateQuestLogTail(text: string): { action: string; scope: "all" } | null {
  const match = /^([\s\S]*[.!?])\s+(?:danach prüfe ich im (?:questlog|quest-log|questtagebuch),\s*welchen teil des auftrags wir bereits erledigt haben|then I (?:check|look at) (?:the|our) quest log to see what we(?: have|['’]ve) completed)[.!?]?$/iu.exec(text.trim());
  const action = match?.[1]?.trim();
  return action ? { action, scope: "all" } : null;
}

// A defensive backstop, not a travel parser. The model still owns obstacles
// and actual movement via move_party. Only cut an unambiguously asserted
// arrival at an explicitly declared destination that is not on the map.
// Unsupported phrasing is left alone rather than guessing a destination.
// Every table language the menus have reads its own words: the narrator
// skips move_party in any of them.
const normalizePlace = (name: string) => name.normalize("NFC").toLocaleLowerCase().trim()
  .replace(/^(?:the|den|dem|der|das|die|le|la|les|l['’]|el|los|las)\s*(?<=\s|['’])/u, "");
const storyQuotes = /["„“”«»‹「『]/u;
// The way there may come between the verb and the place: "Wir gehen
// gemeinsam über die Holzbrücke zur Weide" named no place to the pattern that
// took only a few words there, and the arrival it told went uncaught (issue
// 1315). Up to 60 characters short of a comma are read there, and a "not"
// among them is checked like the rest.
const deMove = /\b(?:ich|wir|und)\s+(?:geh(?:e|en)|lauf(?:e|en)|reit(?:e|en)|fahr(?:e|en)|reis(?:e|en)|folg(?:e|en)|überquer(?:e|en)|wander(?:e|n)|marschier(?:e|en))\s+(?:(?:jetzt|dann|gleich|weiter|zurück)\s+)*(?:(?:mit|der spur)\s+[^.!?]{1,70}?\s+|(?:[^.!?;,\n]{1,60}?\s+)?)(?:zu|zum|zur|nach|ins|in den|in die|in das)\s+([^;,!.?\n]+?)(?=\s+und\b|\s+aber\b|$|[;,!.?\n])/giu;
const enMove = /\b(?:I|we)\s+(?:go|walk|ride|travel|head|return|cross|march|hike)\s+(?:(?:now|back|on)\s+)*(?:[^.!?;,\n]{1,60}?\s+)?(?:to|into)\s+([^;,!.?\n]+?)(?=\s+and\b|\s+but\b|$|[;,!.?\n])/giu;
// French and Spanish: "Nous allons au port de Graufurt", "On retourne à
// l'auberge"; "Vamos al puerto de Graufurt", "Regreso a la posada". A
// Spanish verb carries its own person, so no pronoun is asked for.
const frMove = /(?<![\p{L}])(?:je|nous|on)\s+(?:(?:nous|me)\s+)?(?:vais|allons|va|marche|marchons|retourne|retournons|rends|rendons|pars|partons|dirige|dirigeons|chevauche|chevauchons|voyage|voyageons|traverse|traversons)\s+(?:(?:maintenant|ensuite|alors|directement)\s+)*(?:avec\s+[^.!?]{1,70}?\s+|(?:[^.!?;,\n]{1,60}?\s+)?)(?:jusqu['’](?:au|à\s+la|à\s+l['’]|à)|vers\s+(?:le|la|les|l['’])?|à\s+la|à\s+l['’]|au|aux|à)\s*([^;,!.?\n]+?)(?=\s+et(?![\p{L}])|\s+mais(?![\p{L}])|$|[;,!.?\n])/giu;
const esMove = /(?<![\p{L}])(?:voy|vamos|camino|caminamos|regreso|regresamos|vuelvo|volvemos|me\s+dirijo|nos\s+dirigimos|cabalgo|cabalgamos|viajo|viajamos|marcho|marchamos|cruzo|cruzamos)\s+(?:(?:ahora|luego|entonces|directamente|de\s+vuelta)\s+)*(?:con\s+[^.!?]{1,70}?\s+|(?:[^.!?;,\n]{1,60}?\s+)?)(?:hacia\s+(?:el|la|los|las)?|hasta\s+(?:el|la|los|las)?|a\s+la|a\s+los|a\s+las|al|a)\s*([^;,!.?\n]+?)(?=\s+y(?![\p{L}])|\s+pero(?![\p{L}])|$|[;,!.?\n])/giu;
const MOVE: Record<string, RegExp> = { german: deMove, english: enMove, french: frMove, spanish: esMove };
const potential = /\b(?:wenn|falls|bevor|sobald|if|unless|before|once|might|would|not|never|nicht|nie)\b/iu;
const frPotential = /(?<![\p{L}])(?:si|quand|lorsque|avant|dès|pourrait|pourriez|pas|jamais|ne)(?![\p{L}])|(?<![\p{L}])(?:n|s)['’]/iu;
const esPotential = /(?<![\p{L}])(?:si|cuando|antes|podría|podríais|no|nunca|jamás)(?![\p{L}])/iu;
const POTENTIAL: Record<string, RegExp> = { german: potential, english: potential, french: frPotential, spanish: esPotential };
const deArrive = /\b(?:(?:ihr|wir|die gruppe|die drei)\s+erreich(?:t|en)|erreicht\s+ihr|(?:ihr|wir)\s+(?:kommt|kommen)\s*(?:[^.!?]{0,40}\s)?an\b|kommt\s+ihr\s*(?:[^.!?]{0,35}\s)?an\b)/iu;
const enArrive = /\b(?:(?:you|the party|the group)\s+(?:reach(?:es)?|arrive(?:s)?(?:\s+at)?)|there\s+you\s+are)\b/iu;
const frArrive = /(?<![\p{L}])(?:(?:vous|nous|le\s+groupe|les\s+trois)\s+(?:atteignez|atteignons|atteint|arrivez|arrivons|arrive|êtes\s+arrivés|sommes\s+arrivés)|vous\s+voilà|vous\s+y\s+voilà)(?![\p{L}])/iu;
const esArrive = /(?<![\p{L}])(?:llegáis|llegas|llegan|llegamos|alcanzáis|alcanzas|alcanzan|alcanzamos|(?:el\s+grupo|los\s+tres)\s+(?:llega|alcanza))(?![\p{L}])/iu;
const ARRIVE: Record<string, RegExp> = { german: deArrive, english: enArrive, french: frArrive, spanish: esArrive };
const sentences = /[^.!?\n]+(?:[.!?]+|$)/gu;

function explicitPlace(line: string, language: string) {
  const blocked = POTENTIAL[language];
  const matches = [...line.matchAll(MOVE[language])]
    .filter((match) => {
      // Only a first-person declarative clause, not a hypothetical/quote.
      const offset = match.index ?? 0;
      const prefix = line.slice(0, offset).split(/[.!?\n]/u).at(-1)?.trim() ?? "";
      // The words between the verb and the place too: "Wir gehen noch nicht
      // zum Hafen" declines the walk the route gap would otherwise read.
      const route = match[0].slice(0, match[0].length - match[1].length);
      return !storyQuotes.test(prefix)
        && !blocked.test(prefix)
        && !blocked.test(route)
        && (!/^und\b/iu.test(match[0]) || /\b(?:ich|wir)\b/iu.test(prefix))
        && line[(match.index ?? 0) + match[0].length] !== "?"
        && !prefix.includes("¿")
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

// `notice` is the table's line in its own language (the caller's tableT):
// what the players read in place of the arrival.
export function trimUnconfirmedArrival(
  text: string,
  playerLine: string,
  actual: string | null,
  language: string,
  notice: string,
): string {
  if (!Object.hasOwn(MOVE, language)) return text;
  const destination = explicitPlace(playerLine, language);
  if (!destination || !actual || normalizePlace(actual) === destination) return text;

  const arrival = ARRIVE[language];
  const blocked = POTENTIAL[language];
  let previousNamedRoute = false;
  for (const found of text.matchAll(sentences)) {
    const sentence = found[0];
    const named = namesPlace(sentence, destination);
    const asserted = sentence.match(arrival);
    const generic = language === "german" && /\b(?:kommt|kommen)\b[^.!?]{0,40}\ban\b/iu.test(sentence);
    // Warn only for direct assertions, never for speech or a conditional.
    if (asserted && !storyQuotes.test(sentence) && !blocked.test(sentence)
      && (named || (generic && previousNamedRoute))) {
      // The sentences after a false arrival have no reliable vantage point.
      // Keep any earlier part of the narration but do not file the false
      // arrival or its dependent continuation in the shared history.
      const before = text.slice(0, found.index).trimEnd();
      return before ? `${before}\n\n${notice}` : notice;
    }
    previousNamedRoute = named && !storyQuotes.test(sentence) && !blocked.test(sentence);
  }
  return text;
}

// Cheap hint for a focused fact read in combat, not a finding of a hit. A
// French or Spanish narrator writes the same unrecorded hit as any other.
const COMBAT_RESULT: Record<string, RegExp> = {
  german: /(?<![\p{L}])(?:trifft|traf|getroffen)(?![\p{L}])/iu,
  english: /(?<![\p{L}])(?:hits?|strikes? home|finds? (?:its|the) mark)(?![\p{L}])/iu,
  french: /(?<![\p{L}])(?:touche|touchent|touché|atteint|atteignent|frappe|frappent|transperce|entaille)(?![\p{L}])/iu,
  spanish: /(?<![\p{L}])(?:golpea|golpean|alcanza|alcanzan|impacta|impactan|acierta|aciertan|atraviesa|hiere)(?![\p{L}])/iu,
};

export function soundsLikeCombatResult(text: string, language: string): boolean {
  return Object.hasOwn(COMBAT_RESULT, language) && COMBAT_RESULT[language].test(text);
}

// Only an explicit refusal of a voluntary handoff. This does not resolve a
// named item or prevent an unrelated loss imposed by an engine rule.
export function refusesVoluntaryItemHandoff(words: string, reason: string, language: string): boolean {
  if (language === "german") {
    return /(?:^|[.!?;]\s*)ich (?:gebe|übergebe|händige) [^.!?;]{0,80}(?:nichts|nicht|keine?\p{L}*)(?:\s+ab|\s+aus)?(?=$|[.!?;])/iu.test(words.trim())
      && /(?<![\p{L}])(?:übergibt|übergeben|aushändigen|übergabe|abgabe|abgeben)(?![\p{L}])/iu.test(reason);
  }
  if (language === "english") {
    return /(?:^|[.!?;]\s*)I (?:do not|don['’]t|will not|won['’]t) (?:hand|give|deliver) [^.!?;]+(?=$|[.!?;])/iu.test(words.trim())
      && /(?<![\p{L}])(?:hands? over|gives?|delivers?|handoff|handover)(?![\p{L}])/iu.test(reason);
  }
  // "Je ne donne rien", "Je ne lui remets pas la dague"; "No entrego nada",
  // "No le doy la daga": the same refusal at a French or Spanish table.
  if (language === "french") {
    return /(?:^|[.!?;]\s*)je ne (?:\p{L}+ )?(?:donne|remets|cède|confie|livre)(?![\p{L}])[^.!?;]{0,80}(?:pas|rien|aucun\p{L}*)(?![\p{L}])[^.!?;]*(?=$|[.!?;])/iu.test(words.trim())
      && /(?<![\p{L}])(?:donne|donner|remet|remettre|remise|cède|céder|livre|livrer)(?![\p{L}])/iu.test(reason);
  }
  if (language === "spanish") {
    return /(?:^|[.!?;]\s*)(?:yo )?no (?:\p{L}+ )?(?:doy|entrego|cedo|paso)(?![\p{L}])[^.!?;]*(?=$|[.!?;])/iu.test(words.trim())
      && /(?<![\p{L}])(?:da|dar|entrega|entregar|cede|ceder|pasa|pasar)(?![\p{L}])/iu.test(reason);
  }
  return false;
}

// A conservative fallback gate for sustained English prose at a German,
// French or Spanish table. Do not flag English names, a few English words,
// or short replies. Another table language has no list and is never flagged.
const EN_NARRATION_SIGNALS = new Set("the you your they their she her he his with through from and toward have has looks says asks starts under into before after when about".split(" "));
const TABLE_NARRATION_SIGNALS: Record<string, Set<string>> = {
  german: new Set("der die das den dem des ein eine einer einen und oder ihr euch dein dich sie sich ist sind mit über nicht sagt fragt während haben hat zurück".split(" ")),
  french: new Set("le la les un une des du et ou vous tu il elle ils elles est sont avec dans sur pour pas dit demande pendant ont mais".split(" ")),
  spanish: new Set("el la los las un una unos unas y o vosotros tú él ella ellos ellas es son con en sobre para no dice pregunta mientras han pero".split(" ")),
  russian: new Set("он она они вы ты его её ее их ваш ваша ваши для что как это на из по к в с и но или не у за перед под над после когда сказал спросил был была были снова".split(" ")),
  turkish: new Set("ve bir bu şu o ile için ama gibi diye var yok sonra önce şimdi doğru değil siz sen olduğunu dedi diye sordu boyunca".split(" ")),
};

export function mostlyEnglishNarration(text: string, language: string): boolean {
  const own = Object.hasOwn(TABLE_NARRATION_SIGNALS, language) ? TABLE_NARRATION_SIGNALS[language] : null;
  if (!own) return false;
  const tokens = words(text).map((token) => language === "turkish" ? tableLowerCase(token, language) : textKey(token));
  if (tokens.length < 24) return false;
  const en = tokens.filter((token) => EN_NARRATION_SIGNALS.has(token)).length;
  const table = tokens.filter((token) => own.has(token)).length;
  return en >= 8 && en >= table * 4 + 2 && en >= tokens.length * 0.1;
}
