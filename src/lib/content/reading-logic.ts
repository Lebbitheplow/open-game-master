// What the engine reads from a content entry's text, said once for every
// kind of entry (issue #570, "Rules and content"). Each reader below is the
// same function the game plays the entry with; this module only records
// where its answer came from and what the text holds that the answer lacks:
//
//   source    "hand-written": a row someone typed (spell-mech-*.ts, the
//             authored files, the bundled SRD options), which the engine
//             trusts over the text;
//             "parsed": read from the entry's prose by a parser;
//             "missing": nothing the engine can play was read.
//   unread    what the text plainly holds that the reading does not carry
//             ("save", "buff", "Fire Breath"), so a reader's misses can be
//             counted and listed instead of found at the table.
//   checked   a person has held this reading up against the text: every
//             hand-written row, every entry in a reader's golden set
//             (scripts/fixtures/reader-golden/), a corrected monster block.
//
// Pure: the pack build stores these, scripts/test-reader-golden.mjs holds
// each reader to its golden set without a pack, and the server reads an
// entry live when its pack has no stored reading.

import checkedJson from "@/lib/content/checked-readings.json";

export const READING_KINDS = ["spell", "monster", "feat", "race", "class", "background", "archetype"] as const;

// The readers' revision, stored with the readings a pack build writes
// (scripts/lib/pack-readings.mjs). Raise it whenever any reader's answer
// changes: a pack whose readings an older revision wrote is read live
// (src/lib/content/pack-readings.ts), and scripts/test-pack-readings.mjs
// fails while an installed pack's stored readings differ from the readers'.
//   2: an SRD entry reads as checked (the SRD 5.1 text audit).
//   3: the SRD 5.1 text audit's fixes changed spell and monster readings
//      (spells read as hand-written rows, corrected monster blocks).
//   4: Mass Heal's note names heal's targets, one entry per creature (PR
//      749); a pack's stored "one heal call per creature" sent the model to a
//      call, and a slot, per creature out of a fight.
//   5: issue 685's monster reader keeps each legendary option's whole line
//      (fullLegendary) and reads a Swallow as the attack it is.
//   6: the monster reader takes a poisoned hit's sleep (a couatl's bite, a
//      drow's bolt) and the second condition a hit's failed save lays.
//   7: Witch Bolt's reading carries the beam's damage on later turns (PR 821).
//   8: Symbol reads as the hand-written row of a glyph the GM fires later, each
//      glyph with its own save; the prose reader mixed the Death glyph's save
//      and dice with the Fear glyph's frightened.
//   9: Aura of Vitality, Compulsion, Compelled Duel and Grasping Vine read as
//      hand-written rows (the Hand's rules helpers), and Armor of Agathys,
//      Crown of Stars, Elemental Weapon, Flame Arrows, Gift of Alacrity, Holy
//      Weapon and Intellect Fortress last the duration their line says.
//  10: the species traits read by the race reader changed with the gap sweep's
//      second wave (a firbolg's and a genasi's magic are innate spells, and
//      the lineage traits carry the numbers their lines state).
//  11: Greater Restoration ends a reduced hit point maximum, and a mummy's
//      Rotting Fist lays mummy rot as a curse (rules audit 2026-11-13).
//  12: the cc1113 creator audit. A v2 class row's tool sentence splits its
//      pick from the tool it names (Black Flag's Mechanist), a v2 archetype
//      row whose text has no feature headings reads its feature list (Black
//      Flag's Metallurgist, Open5e's Abjurationist), a pack archetype's
//      printed spell table is read (a domain's, an oath's, a circle's
//      spells, a patron's expanded list), the bundled kenku, changeling,
//      lizardfolk and warforged picks name their lists (their stored
//      readings are the bundled rows), and a race walks at the speed its
//      text states over the field beside it.
//      The background reader names a tool by the SRD's name for it
//      ("Herbalist kit" is the herbalism kit, "Cartographers' tools" the
//      cartographer's tools): a Desert Runner was proficient in no tool the
//      table knows. The bundled satyr, centaur, hobgoblin and rabbitfolk
//      carry the trait lines their moments are played by (Mirthful Leaps,
//      Charge, Saving Face, Lucky Footwork), the shifter its subtype pick, and
//      a pack option's reaction burst (Tainted Blood) reads as a line. The
//      bundled lineages match their books: a kobold's Strength drops by 2 and
//      it can grovel, a shifter's bonuses and skill come from its subtype, a
//      fairy, owlin and harengon place +2 and +1 and pick a language (an owlin
//      and a harengon their size, a fairy its Fairy Magic ability), a satyr,
//      centaur and fairy are fey, and the eladrin, triton, serpentfolk,
//      duergar, aarakocra and centaur lines changed.
// 13:  a serpentfolk's animal friendship is held to snakes and a duergar's
//      Enlarge/Reduce to enlarge (their innate rows' freeLimit), and a
//      centaur's Equine Build line names the push and the drag.
// 14:  a monster's save ability reads the immunity its text grants after a
//      success ("immune to the dragon's Frightful Presence for the next 24
//      hours"), and an attack's rider the kinds it spares ("a creature other
//      than an elf or undead", a ghoul's claws); Destructive Wave reads as a
//      hand-written row (5d6 thunder and 5d6 radiant or necrotic), and
//      Warding Bond's and Fire Shield's notes leave their damage to the
//      server (rules audit 2026-11-15, monsters and casting).
// 15:  an attack's rider reads the ability score it drains, its dice, death
//      at 0 and the rest that ends it ("the target's Strength score is
//      reduced by 1d4", a shadow's Strength Drain), and what holds a target
//      it restrains, the check that breaks it and its numbers as an object
//      (a giant spider's webbing), and the kinds a shared 24-hour immunity
//      covers ("the Dreadful Glare of all mummies (but not mummy lords)";
//      rules audit 2026-11-15, monsters).
// 16: Fear's hand-written row saves again at the end of a turn the creature
//      ends out of the caster's sight, Color Spray's blinds until the end of
//      the caster's next turn, Hideous Laughter's passes over a creature
//      of Intelligence 4 or less, and Hypnotic Pattern's holds its speed at
//      0 (effects); an attack's rider reads a disease with a save every 24
//      hours (an otyugh's bite: poisoned until cured, the dice a failure takes
//      off the maximum) in place of a save at each turn's end, and a curse that
//      takes every rest's benefit (a rakshasa's claw) as the condition the
//      rests read (time); Water Breathing's row lays the condition drowning
//      reads. All from the rules audit of 2026-11-16, one bump over main's 15.
// 17: a monster ability's failed save reads the fatigue, strife or rattled it
//      lays, for a table with the Level Up add-on (issue #1586).
// 18: ten hand-written spells read differently against SRD 5.1: Eyebite,
//      Imprisonment (its five prisons as choices), Foresight, Greater
//      Restoration, Holy Aura, Pass without Trace, Water Breathing, Water
//      Walk and Wind Walk, and Glibness, which had no row.
// 19: Compelled Duel reads as a Wisdom save that goads its creature.
export const READER_REVISION = 19;
export type ReadingKind = (typeof READING_KINDS)[number];
export type ReadingSource = "hand-written" | "parsed" | "missing";

export type EntryReading = {
  source: ReadingSource;
  // The reader's answer, as the engine plays it; null when missing.
  mechanics: unknown;
  unread: string[];
  checked: boolean;
};

// A content row as every reader takes it: the pack's columns, its parsed
// data_json, and the few columns some readers need.
export type ReadingRow = {
  slug: string;
  name: string;
  documentSlug: string;
  data: Record<string, unknown>;
  aliases?: string[];
  cr?: number | null;
  classSlug?: string | null;
};

// "<kind>:<document>/<slug>", the key of the golden sets and of the
// checked list.
export function readingId(kind: ReadingKind, row: Pick<ReadingRow, "documentSlug" | "slug">): string {
  return `${kind}:${row.documentSlug}/${row.slug}`;
}

const CHECKED = new Set((checkedJson as { ids: string[] }).ids);

// The SRD's own documents in the pack. Every SRD spell, creature and item
// was held up against the SRD 5.1 text the app bundles by issue #570's audit
// (scripts/test-enforce-srd-*.mjs, docs/srd-text-audit.md), which fails
// where the engine reads one differently.
const SRD_DOCUMENTS = new Set(["wotc-srd", "srd-2014"]);

// Whether a person has checked this entry's parsed reading against its
// text: an SRD entry (the audit above), or one in a reader's golden set
// (test-reader-golden.mjs keeps checked-readings.json equal to their ids).
export function readingChecked(kind: ReadingKind, row: Pick<ReadingRow, "documentSlug" | "slug">): boolean {
  return SRD_DOCUMENTS.has(row.documentSlug) || CHECKED.has(readingId(kind, row));
}

// A reading from its parts: the source follows from what answered, and
// a hand-written row is checked by definition.
export function reading(input: {
  handWritten: unknown;
  parsed: unknown;
  unread: string[];
  checked: boolean;
}): EntryReading {
  if (input.handWritten !== null && input.handWritten !== undefined) {
    return { source: "hand-written", mechanics: input.handWritten, unread: [], checked: true };
  }
  const found = input.parsed !== null && input.parsed !== undefined;
  return {
    source: found ? "parsed" : "missing",
    mechanics: found ? input.parsed : null,
    unread: [...new Set(input.unread)].sort(),
    checked: input.checked,
  };
}

// Short enough for a card's face; the details carry the note.
export const BEST_EFFORT_SHORT = "Best effort: read from its text, not yet checked.";
export const BEST_EFFORT_NOTE =
  "Best effort: the app read this entry's rules from its text, and nobody has checked that reading yet. If it plays differently from what the text says, the text and the GM win, and a workshop copy can fix it for your table.";

// Whether the table should be told a reading is the parser's best effort:
// read from prose (or tried and missed something the text holds), and
// nobody has checked it.
export function readingIsBestEffort(entry: Pick<EntryReading, "source" | "unread" | "checked">): boolean {
  if (entry.checked || entry.source === "hand-written") {
    return false;
  }
  return entry.source === "parsed" || entry.unread.length > 0;
}
