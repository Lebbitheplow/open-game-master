// The ritual book of a character who prepares no spells from one (issue
// #1769): the Ritual Caster feat's, and the Book of Shadows of a warlock with
// Book of Ancient Secrets. It is kept in the sheet's `spellbook` list, like a
// wizard's, and is a different thing: its spells are cast as rituals and no
// other way, they come from another class's list, and they never count
// against the spells known or prepared.
//
// SRD 5.1, Book of Ancient Secrets: "Choose two 1st-level spells that have
// the ritual tag from any class's spell list (the two needn't be from the
// same list). The spells appear in the book and don't count against the
// number of spells you know." And of the rituals found later: "if the
// spell's level is equal to or less than half your warlock level (rounded
// up) and if you can spare the time to transcribe the spell. For each level
// of the spell, the transcription process takes 2 hours and costs 50 gp".
//
// The two chosen are picks like a feat's, in featChoices under the
// invocation's name (subclass-training.ts subclassGrants); the ones found are
// only in the book. Pure.
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { featChoice } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { spellListLabel } from "@/lib/classes/class-spell-list";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { featSpellSpec, type FeatSpellSpec } from "@/lib/srd/feat-spells";
import { classListFor } from "@/lib/srd/multiclass";
import { spellStyleFor } from "@/lib/srd/spell-prep";

export const ANCIENT_SECRETS = "Book of Ancient Secrets";
const RITUAL_CASTER = "Ritual Caster";

// What the invocation teaches, in the shape a feat's spells are read into.
export const ancientSecretsSpells = (): FeatSpellSpec => ({ ...featSpellSpec(""), spells: 2, spellLevel: 1, ritualBook: true });

type BookSheet = Pick<CharacterSheet, "class" | "level"> &
  Partial<Pick<CharacterSheet, "subclass" | "classes" | "feats" | "features" | "featChoices" | "campaignId" | "spellcasting">>;

export type RitualBook = {
  // What gives the book, as the sheet names it.
  source: string;
  // The one class list its rituals come from; null for any.
  list: string | null;
  // The highest level of a ritual found and copied into it.
  maxLevel: number;
};

const halfUp = (level: number) => Math.ceil(level / 2);
const classesOf = (sheet: BookSheet) => classListFor({ subclass: "", classes: [], ...sheet });

export function holdsAncientSecrets(sheet: { features?: Array<{ name: string }>; campaignId?: string }): boolean {
  return holdsFeat({ features: sheet.features, campaignId: sheet.campaignId }, ANCIENT_SECRETS);
}

// Every ritual book this character has. A warlock with the feat may have two;
// the sheet keeps their spells in one list.
export function ritualBooksOf(sheet: BookSheet): RitualBook[] {
  const books: RitualBook[] = [];
  const warlock = classesOf(sheet).find((entry) => textKey(entry.id) === "warlock");
  if (warlock && holdsAncientSecrets(sheet)) {
    books.push({ source: ANCIENT_SECRETS, list: null, maxLevel: halfUp(warlock.level) });
  }
  const feat = (sheet.feats ?? []).find((name) => holdsFeat({ feats: [name], campaignId: sheet.campaignId }, RITUAL_CASTER));
  if (feat || holdsFeat({ features: sheet.features, campaignId: sheet.campaignId }, RITUAL_CASTER)) {
    const list = textKey(featChoice(sheet.featChoices, feat ?? RITUAL_CASTER)?.list ?? "");
    books.push({ source: feat ?? RITUAL_CASTER, list: list || null, maxLevel: halfUp(sheet.level) });
  }
  return books;
}

type Lists = { classId?: string; spellbook?: string[] };

// Which of a multiclass sheet's caster entries keeps the ritual book: the
// first that is no wizard, whose own book is another. The first when all are.
export function ritualBookEntry(entries: ReadonlyArray<{ classId: string }>): number {
  return Math.max(0, entries.findIndex((entry) => spellStyleFor(entry.classId) !== "spellbook"));
}

// The spells written in a ritual book that is not a wizard's own, whether or
// not anything on the sheet reads it today.
export function writtenRituals(sheet: Pick<BookSheet, "class" | "spellcasting">): string[] {
  const casting = sheet.spellcasting;
  const lists: Lists[] = casting?.casters?.length ? casting.casters : casting ? [{ classId: sheet.class, spellbook: casting.spellbook }] : [];
  return lists.filter((entry) => spellStyleFor(entry.classId ?? sheet.class) !== "spellbook").flatMap((entry) => entry.spellbook ?? []);
}

// The rituals in the book beyond the ones its feat or invocation chose: found
// in play and copied there, so an edit that chooses again keeps them.
export function foundRituals(sheet: BookSheet): string[] {
  const chosen = new Set(ritualBooksOf(sheet).flatMap((book) => featChoice(sheet.featChoices, book.source)?.spells ?? []).map(textKey));
  return writtenRituals(sheet).filter((name) => !chosen.has(textKey(name)));
}

// The rituals chosen for the invocation, as the sheet recorded them.
const chosenFor = (sheet: Pick<BookSheet, "featChoices">) => featChoice(sheet.featChoices, ANCIENT_SECRETS)?.spells ?? [];

// The picks on record once a ritual is taken out of the book by hand (the GM's
// learn_spell): one the invocation gave is theirs to choose again. Null when
// it gave no such ritual.
export function ritualUnchosen(sheet: Pick<BookSheet, "featChoices">, spell: string): BookSheet["featChoices"] | null {
  const record = featChoice(sheet.featChoices, ANCIENT_SECRETS);
  const left = chosenFor(sheet).filter((name) => textKey(name) !== textKey(spell));
  return record && left.length < chosenFor(sheet).length ? { ...sheet.featChoices, [textKey(ANCIENT_SECRETS)]: { ...record, spells: left } } : null;
}

// The sheet once Book of Ancient Secrets is given up at a level: the record
// of its two rituals goes, and they leave the book, so taking the invocation
// again chooses again. The rituals found and paid for stay written, and so
// does one another book on the sheet still holds. The same sheet when the
// invocation is held or never recorded a pick.
export function withoutChosenRituals<T extends BookSheet>(sheet: T): T {
  if (holdsAncientSecrets(sheet) || !featChoice(sheet.featChoices, ANCIENT_SECRETS)) {
    return sheet;
  }
  const featChoices = Object.fromEntries(Object.entries(sheet.featChoices ?? {}).filter(([key]) => key !== textKey(ANCIENT_SECRETS)));
  const kept = new Set(ritualBooksOf(sheet).flatMap((book) => featChoice(featChoices, book.source)?.spells ?? []).map(textKey));
  const gone = new Set(chosenFor(sheet).map(textKey).filter((name) => !kept.has(name)));
  return { ...sheet, featChoices, spellcasting: withoutRituals(sheet, gone) };
}

// The spellcasting block with these names off the ritual book (never off a
// wizard's own), and off a multiclass sheet's union when no entry has them.
function withoutRituals(sheet: Pick<BookSheet, "class" | "spellcasting">, gone: ReadonlySet<string>): CharacterSheet["spellcasting"] {
  const casting = sheet.spellcasting ?? null;
  if (!casting || !gone.size) {
    return casting;
  }
  const strip = <L extends { spellbook?: string[] }>(lists: L, wizard: boolean): L => {
    if (wizard || !lists.spellbook) {
      return lists;
    }
    const { spellbook, ...rest } = lists;
    const left = spellbook.filter((name) => !gone.has(textKey(name)));
    return (left.length ? { ...rest, spellbook: left } : rest) as L;
  };
  if (!casting.casters?.length) {
    return strip(casting, spellStyleFor(sheet.class) === "spellbook");
  }
  const casters = casting.casters.map((caster) => strip(caster, spellStyleFor(caster.classId) === "spellbook"));
  const written = new Set(casters.flatMap((caster) => caster.spellbook ?? []).map(textKey));
  const union = (casting.spellbook ?? []).filter((name) => written.has(textKey(name)));
  const next = { ...casting, casters, spellbook: union };
  if (!union.length) {
    delete (next as { spellbook?: string[] }).spellbook;
  }
  return next;
}

// The ritual book as the sheet shows it, once something is written in it: the
// two still to choose are listed with the picks owed. Null for a character
// with none, a wizard's own spellbook being shown as one.
export function ritualBookShown(sheet: BookSheet): { sources: string[]; rituals: string[] } | null {
  const rituals = writtenRituals(sheet);
  return rituals.length ? { sources: ritualBooksOf(sheet).map((book) => book.source), rituals } : null;
}

// Why a ritual found on the road cannot be written in the book, or null.
export function ritualCopyProblem(name: string, books: readonly RitualBook[], spell: { name: string; level: number; classes: string[]; ritual?: boolean }): string | null {
  if (!spell.ritual || spell.level < 1) {
    return `${spell.name} has no ritual tag, and ${name}'s ritual book (${books.map((book) => book.source).join(", ")}) holds rituals only.`;
  }
  const lists = books.filter((book) => !book.list || spell.classes.some((entry) => textKey(entry) === book.list));
  if (!lists.length) {
    return `${spell.name} is not on the ${spellListLabel(books[0].list ?? "")} list, which is where the rituals of ${name}'s ${books[0].source} come from.`;
  }
  const top = Math.max(...lists.map((book) => book.maxLevel));
  return spell.level > top
    ? `${spell.name} is a level ${spell.level} ritual, and ${name}'s ${lists[0].source} takes rituals up to level ${top} (half their level, rounded up).`
    : null;
}

// The rituals a companion's own book opens with, the most useful at a table
// first: every one is a 1st-level ritual of SRD 5.1.
export const FIRST_RITUALS = ["Find Familiar", "Detect Magic", "Comprehend Languages", "Identify", "Speak with Animals", "Unseen Servant", "Alarm", "Purify Food and Drink", "Illusory Script"];
