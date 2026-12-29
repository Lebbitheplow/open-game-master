// Pure entity resolution, kept free of alias imports so node test scripts
// (scripts/test-entity.mjs) can load it directly.
//
// npcs is UNIQUE (campaign_id, name) with exact-match lookup, so "Marla",
// "Marla Venn", and "Captain Marla" become three rows with three attitudes
// and three approval meters, and nothing ever reconciles them. The model
// rarely spells a name the same way twice across fifty turns, so this is not
// a rare edge case; it is the normal failure mode of a long campaign.
//
// Four tiers, and only the first resolves on its own. A name that differs
// by its accents alone, a containment or a fuzzy match is a SUGGESTION for
// the party lead (and for the model, by the tool that missed), never a silent
// merge:
// "Aldric" and "Alaric" are one typo apart and may well be two different
// people, "Bruno the smith" is not "the smith", and quietly fusing two NPCs is
// not something a table can easily undo. No title or role-word list decides
// it, in any language: telling a title from a name needs a person, or the
// record's own words about them (sameUnderTitle below).

import { commonWords, searchKey, textKey, words } from "../language/text-logic.ts";

export type MatchTier = "exact" | "folded" | "containment" | "fuzzy";

export type EntityMatch = {
  name: string;
  tier: MatchTier;
  // Only "exact" is safe to apply; the others need the lead.
  needsConfirmation: boolean;
};

// Folded by textKey: case, Unicode form and every mark set aside.
// Nothing is dropped: an article or a title in one language is a name in
// another ("Hans" is "his" in Danish), so "The Warden" and "Warden" are a
// containment match the lead confirms once, after which the merged alias
// resolves exactly.
export function normalizeName(name: string): string {
  return tokensOf(name).join(" ");
}

export function tokensOf(name: string): string[] {
  return textKey(name)
    .split(" ")
    .filter((token) => token.length > 0);
}

// Classic Levenshtein over two short strings; names are never long enough
// for the row-swapped variant to matter.
export function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (!a.length) {
    return b.length;
  }
  if (!b.length) {
    return a.length;
  }
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

// Similarity in [0, 1].
export function nameSimilarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - levenshtein(a, b) / longest;
}

export const FUZZY_THRESHOLD = 0.85;
// Below this, a name is too short for edit distance to mean anything: "Ana"
// and "Ane" are 0.67 similar but obviously different people, while a single
// typo in a three-letter name is indistinguishable from a different name.
const MIN_FUZZY_LENGTH = 5;

// Whether every token of the shorter name is in the longer one.
function containmentMatch(a: string[], b: string[]): boolean {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (!shorter.length) {
    return false;
  }
  const longerSet = new Set(longer);
  return shorter.every((token) => longerSet.has(token));
}

// Resolves a name against known ones. Returns the best match, or null when
// this is somebody new. Candidates are checked tier by tier, so an exact
// match always wins over a fuzzy one.
export function matchEntity(name: string, known: string[]): EntityMatch | null {
  const tokens = tokensOf(name);
  if (!tokens.length) {
    return null;
  }
  const normalized = tokens.join(" ");

  const prepared = known.map((candidate) => ({
    original: candidate,
    tokens: tokensOf(candidate),
    normalized: normalizeName(candidate),
  }));

  for (const candidate of prepared) {
    if (candidate.normalized && candidate.normalized === normalized) {
      return { name: candidate.original, tier: "exact", needsConfirmation: false };
    }
  }

  // The same name but for its accents or apostrophes (text-logic.ts
  // searchKey): "Emile" for "Émile", "Senora Ibanez" for "Señora Ibáñez", as a
  // player on an English keyboard types it and a model copies it. It was no
  // match at all, so the name registered a second person (audit 2026-12-06,
  // C6). It is marked for confirmation like the tiers below, for a caller
  // that cannot tell, and read ahead of them: nearer than one name inside
  // another or a typo. The NPC roster takes it as the same person
  // (db/npcs.ts sameNpc).
  const folded = searchKey(name);
  for (const candidate of prepared) {
    if (folded && searchKey(candidate.original) === folded) {
      return { name: candidate.original, tier: "folded", needsConfirmation: true };
    }
  }

  for (const candidate of prepared) {
    if (containmentMatch(tokens, candidate.tokens)) {
      return { name: candidate.original, tier: "containment", needsConfirmation: true };
    }
  }

  // Fuzzy is a last resort and always defers to a human.
  let best: { name: string; score: number } | null = null;
  for (const candidate of prepared) {
    if (
      normalized.length < MIN_FUZZY_LENGTH ||
      candidate.normalized.length < MIN_FUZZY_LENGTH
    ) {
      continue;
    }
    const score = nameSimilarity(normalized, candidate.normalized);
    if (score >= FUZZY_THRESHOLD && (!best || score > best.score)) {
      best = { name: candidate.original, score };
    }
  }
  return best ? { name: best.name, tier: "fuzzy", needsConfirmation: true } : null;
}

// Whether two names are one person's, the longer being the shorter with a
// title or a role beside it: "Ferryman Corl" for the tracked "Corl", "Corl
// the ferryman", "Captain Marla" for "Marla". Told from the record, not from
// a list of titles: each word the longer name adds must be one the record
// uses, in lower case, of the person with the SHORTER name (`described`: what
// it says they are, their trait and role). Corl's own line reads "a weathered
// old ferryman", so the Ferryman is Corl. Nothing calls Corl young, so "Young
// Corl" is somebody else; "Sabine" is in nobody's description as a common
// word, so "Sabine Hollis" is not "Hollis"; and the description of the one
// with the longer name proves nothing ("Young Corl: Corl's young son").
//
// The planner named a cast member "Ferryman Corl" after the table had met
// "Corl", and the two became two rows, two faces and two people of the
// export (arc run 2026-12-26, F207). A table whose language writes its nouns
// with a capital gets no match here and stays where it was: a suggestion for
// the lead.
//
// So is a whole name with where they belong written after it: "Sergeant
// Thessaly of the Third Lamp" (underEpithet below).
export function sameUnderTitle(a: { name: string; described: string }, b: { name: string; described: string }): boolean {
  if (underEpithet(a.name, b.name) || underEpithet(b.name, a.name)) {
    return true;
  }
  const [longer, shorter] = tokensOf(a.name).length >= tokensOf(b.name).length ? [a, b] : [b, a];
  const long = tokensOf(longer.name);
  const short = tokensOf(shorter.name);
  if (!short.length || long.length <= short.length) {
    return false;
  }
  const atEnd = short.every((token, index) => long[long.length - short.length + index] === token);
  const atStart = short.every((token, index) => long[index] === token);
  if (!atEnd && !atStart) {
    return false;
  }
  const extra = atEnd ? long.slice(0, long.length - short.length) : long.slice(short.length);
  const said = commonWords([shorter.described]);
  return extra.every((token) => said.has(token));
}

// Whether `longer` is `shorter` with where they belong after it: the whole
// shorter name, then words that open in lower case and end on a name of their
// own ("The Reed Court board" is not "The Reed Court"). The plan had "Hessa Thorn of the
// Cartography Guild" and the table "Hessa Thorn", listed as two speakers with
// one short word between them, so neither was given it (arc run 2026-12-28,
// #79). The shorter one must be a whole name, two words beside an article or a
// "Ser": "Bruno the smith" is not "Bruno", nor "The Guard of the East Gate"
// "The Guard"; and a name in full, every word of it with a capital: "Uomo armato
// del mulino" is another armed man than "Uomo armato". "Mother Quill's Student"
// does not hold "Mother Quill" as words.
export function underEpithet(longer: string, shorter: string): boolean {
  const long = longer.trim().split(/\s+/);
  const short = shorter.trim().split(/\s+/);
  const whole = short.filter((word, index) => index > 0 || word.replace(/[^\p{L}]/gu, "").length > 3);
  if (whole.length < 2 || !whole.every((word) => /^\p{Lu}/u.test(word)) || long.length <= short.length || !/^\p{Ll}/u.test(long[short.length]) || !/^\p{Lu}/u.test(long.at(-1)!)) {
    return false;
  }
  return short.every((word, index) => textKey(word) === textKey(long[index]));
}

// Whether two names are one person's by a title the story itself uses as a
// common word: "Ibbeth" for the tracked "Captain Ibbeth", whose own line never
// says captain, at a table where "the captain" is said all the time. Weaker
// than the record's own words, so asked only when nothing else is known of the
// person with the shorter name (`described` empty), or it is the new one; and
// never when a line about either names the other, as "Corl's young son" does,
// nor when the short name is a common word itself ("Reed" where reeds grow).
export function sameByStoryTitle(tracked: { name: string; described: string }, said: { name: string; described: string }, common: ReadonlySet<string>): boolean {
  const known = tokensOf(tracked.name);
  const given = tokensOf(said.name);
  const [long, short] = known.length > given.length ? [known, given] : [given, known];
  if (!short.length || long.length <= short.length || (short === known && tracked.described.trim())) {
    return false;
  }
  const atEnd = short.every((token, index) => long[long.length - short.length + index] === token);
  const atStart = short.every((token, index) => long[index] === token);
  if (!atEnd && !atStart) {
    return false;
  }
  const extra = atEnd ? long.slice(0, long.length - short.length) : long.slice(short.length);
  if (!extra.every((token) => common.has(token)) || short.some((token) => common.has(token))) {
    return false;
  }
  const told = tokensOf(`${tracked.described} ${said.described}`);
  return !short.every((token) => told.includes(token));
}

// How somebody gives their name, in the languages the app is written in: the
// words that come right before it.
const GIVES_NAME: readonly string[] = [
  "my name is", "my name's", "name's", "the name is", "the name's", "i am", "i'm", "i am called", "call me", "they call me",
  "ik heet", "mijn naam is", "ik ben", "noem me",
  "ich heiße", "mein name ist", "ich bin", "nennt mich", "nenn mich",
  "je m'appelle", "mon nom est", "je suis", "appelez-moi", "appelle-moi",
  "me llamo", "mi nombre es", "soy", "llámame",
  "mi chiamo", "il mio nome è", "sono", "chiamami",
  "me chamo", "meu nome é", "eu sou", "sou",
  "меня зовут", "моё имя", "я",
];

// Whether somebody's own spoken line gives `name` as theirs: "My name is Cael.
// Cael Ordry," gives both "Cael" and "Cael Ordry". The name must follow at
// once, the first of its own words said ahead of it aside, and end there: "I am
// looking for Cael" and "I am Cael's sister" give nobody's.
export function givesName(line: string, name: string): boolean {
  const said = plainWords(line);
  const wanted = plainWords(name);
  if (!wanted.length) {
    return false;
  }
  const opens = GIVES_NAME.map(plainWords);
  return said.some((_, at) =>
    opens.some((open) => {
      if (!open.every((word, index) => said[at + index] === word)) {
        return false;
      }
      const from = at + open.length;
      return [from, ...(said[from] === wanted[0] ? [from + 1] : [])].some((start) => wanted.every((word, index) => said[start + index] === word));
    }),
  );
}

// A text's words, each with its apostrophe, so "Cael's" is not "Cael".
function plainWords(text: string): string[] {
  return words(text).map(textKey);
}

// A person's name without the note in brackets after it that says they are
// dead, and whether it carried one: "Maerin (deceased)" is Maerin, dead. A
// planner wrote the note into a cast member's name, the name was all that
// said so, and a reader of the export met a living woman called
// "(deceased)" (arc run 2026-12-26, F206). Whether somebody is dead is the
// record's to say in every language (npc-state-logic.ts condition); this
// reads the English note as an extra beside it, so a table in another
// language is where every table was: the name as written, and alive until
// the record says otherwise.
const DEAD_NOTE = /\s*[([]\s*(?:dead|deceased|late|slain|killed)\s*[)\]]\s*$/i;

export function withoutDeadNote(name: string): { name: string; dead: boolean } {
  const whole = name.trim();
  const bare = whole.replace(DEAD_NOTE, "").trim();
  return bare && bare !== whole ? { name: bare, dead: true } : { name: whole, dead: false };
}

// The alias list a canonical row should carry after absorbing a variant.
// Merging records the variant rather than rewriting history: past narration
// keeps the words it was written with, and the lexical retriever still
// matches them because the aliases ride along in the searchable text.
export function mergeAliases(existing: string[], incoming: string): string[] {
  const seen = new Set(existing.map((alias) => normalizeName(alias)));
  const normalized = normalizeName(incoming);
  if (!normalized || seen.has(normalized)) {
    return existing;
  }
  return [...existing, incoming.trim()].slice(0, 12);
}
