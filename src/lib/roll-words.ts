// A roll's words, made from its parts (issue #1064, step 2).
//
// A roll's `detail` was a sentence each site wrote by hand, in English, and
// a French table read it half translated: the reader could put only a weapon
// or a spell in front of " vs " or " on " into French
// (src/lib/roll-labels.ts localizeDetail). A site whose family has moved
// writes no sentence. It says what the roll is in fields
// (src/lib/roll-parts.ts), and this module makes the words from them, in
// the reader's language, through the dictionaries.
//
// One rule decides what is put into another language: the engine's own
// words are, and nothing a person or the model typed ever is.
//
//   what was used   by its key, where it has one and is carried under its
//                   row's own name: the key says which content row it is,
//                   so the row's name in the reader's language is shown. A
//                   name with no key (an improvised "Log", a homebrew
//                   spell) and one carried under
//                   another name than its row's (a "Longsword +1", a
//                   renamed blade) are shown as written. A name is never
//                   looked up as a word: "Log" is no "Journal". A carried
//                   item is looked up the same way, in the tables a sheet's
//                   gear is read from;
//   a name with     where the parts say it is a class's or a species's
//   no key          feature, a trap, an area, a poison or the effect a save
//                   ends, by its whole name in the lists of those that come
//                   with a language's catalog
//                   (src/lib/i18n/roll-note-lines.ts), and as written where
//                   they do not have it. An item with no key may be gear on
//                   the ground, a poison or a workshop's own entry, and the
//                   parts do not say which: only the names of the first two
//                   are tried, never the items', so a workshop's "Potion of
//                   Poison" stays as written;
//   a creature's    by its name, in the creature attack names and then the
//   own action      weapons and the spells (a goblin's "Scimitar" is the
//                   weapon): a stat block wrote the name, and those tables
//                   hold nothing but such names, so no word of the
//                   interface can land on one. A homebrew creature's "Bite"
//                   is looked up the same way. A beast form's attack is
//                   carried under the form's name too ("Wolf Bite"), and its
//                   key says which attack it is;
//   a cast          as the spell it was cast as: its key is made from the
//                   name it was cast under, so a spell the spells' names
//                   have reads in the reader's language, and any other
//                   (a spell of the table's own) as written. What nobody
//                   named ("area effect") is the engine's own name for
//                   it, by its id (ROLL_EFFECTS); a zone gear laid is the
//                   item its row names, with no key;
//   a saving throw  as a sentence of the engine's own (SAVE_WORDS), by its
//                   id: a whole sentence, so each language orders it as it
//                   does. Its ability is said by its three letters, what
//                   forces it as a cast is, and the creatures it names
//                   (who rolls it, whose effect it is) as targets are. A
//                   condition it ends or keeps off is one of the engine's
//                   own by its id (ROLL_CONDITIONS), and any other as it
//                   was named;
//   a check         as a sentence of the engine's own too (CHECK_WORDS), by
//                   its id. Its skill is said by the name the skills' own
//                   list gives it in the reader's language, as a sheet shows
//                   it, and its ability by its three letters or its name;
//                   what it is against and the creatures it names are said
//                   as a save's are;
//   any other die   as a sentence of the engine's own too (DIE_WORDS), by its
//                   id: a duration, what a poison or a disease deals as time
//                   passes, an item's charges, a feature's damage, an
//                   attack rolled again. What it names (a poison, an
//                   item, a disease) and the creatures it names are said as
//                   a save's are, and a kind of harm by its type;
//   a roll nobody   as a sentence of the engine's own too (THROWN_WORDS), by
//   made            its id: what a trap, a fall, a draught or the GM's own
//                   dice threw, with its dice as they were written and its
//                   kind of harm by its type. Its source is its roller, in
//                   front of the card, and whom it lands on is a target;
//   a note         one of the engine's own (ROLL_NOTES), by its id, so the
//                   dictionary can find it; a typed note is shown as
//                   written;
//   a target        as it was named when the roll was made. The engine's
//                   own words for a target are a kind with no name: an
//                   object nobody named, a creature the table has not
//                   seen. They are never text in a name field.
//
// A word nobody has translated yet reads in English, as everywhere else.
//
// The same function writes the English sentence the door stores as `detail`
// (src/lib/dm/roll-record.ts), so GAME STATE, Ask and a client not yet
// updated read what they always have, and a row's sentence and its parts
// cannot disagree: one is built from the other.
//
// Only parts marked `worded` make a roll's words, and the mark is a number:
// the version of the words these parts make (WORDS_VERSION). A site whose
// family has not moved still writes its sentence, and its parts say only
// what a rule reads back; that roll is shown by its sentence, as before. So
// is a roll whose version this build does not know (a newer server's row
// read by an older client): its English sentence is always stored.
//
// Pure: no database. Client components import it through roll-labels.ts.

import { contentName, type FrNamesTable } from "@/lib/content/names";
import { UNSEEN_NAME } from "@/lib/hidden-names-logic";
import { rollNameWords } from "@/lib/i18n/line-readers";
import { interpolate, type Locale } from "@/lib/i18n/translate";
import { textKey } from "@/lib/language/text-logic";
import type { RollCheck, RollDie, RollNote, RollParts, RollSaid, RollSave, RollTarget, RollThrown, RollUsed, WordedParts } from "@/lib/roll-parts";
import { skillLabel } from "@/lib/srd/skill-labels";

// The shape of a translator, as the pure sentence builders take it.
export type RollTranslator = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

// The version of the words `worded` parts make. Raised when a field these
// words are made from changes its meaning: rows are never rewritten, so a
// reader tells the old from the new by this number.
export const WORDS_VERSION = 1;

// The version of the words a creature's own action makes where it is stored
// under its stat block's name (issue #1121): that name is looked up in the
// creature attack names, and such a roll's notes include one the first
// version did not have. A build that knows only the first version shows
// such a roll by its stored sentence, as it showed it before the family
// moved: a goblin's "Scimitar" still reads "Cimeterre" on an app not yet
// updated, through the reader of sentences. Every other roll is still made
// in the first version, and reads there as it did: the first family's, and
// an action carried under more than its own name (a beast form's "Wolf
// Bite"), which that build shows as written with its note in French.
export const ACTION_WORDS_VERSION = 2;

// The version of the words a roll makes where it says something the second
// version did not have: a note added since (LATER_NOTES), or a saving throw
// as a sentence of its own (`save`, SAVE_WORDS). A build that knows only the
// first two shows such a roll by its stored sentence, which says it in
// English ("Acid Arrow (second burn) vs Goblin", "Goblin: DEX save against
// Fireball"), where its own reader would show a note's id, or a save as the
// name of its ability and nothing else. A cast's or an area's roll that says
// nothing new is still made in the first version, and reads there as its
// sentence did: the spell by its key, the note in the reader's language.
export const CAST_WORDS_VERSION = 3;

// The version of the words a saving throw makes where it is said in a way the
// third version did not have: one of the sentences added with the saves no
// cast forces (LATER_SAVES), or a creature named alone where the third named
// whose effect a thing was ("to stay on Warhorse"). A build that knows only
// the first three shows such a roll by its stored sentence ("WIS save to end
// frightened"), where its own reader would say every sentence it does not
// know as the plainest of them ("WIS save against frightened"). A save that
// says nothing new is still made in the third version: a creature's hit says
// its save in a sentence that version has ("CON save vs Wolf's Bite").
export const SAVE_WORDS_VERSION = 4;

// The version of the words a check makes where it is said as a sentence of
// its own (`check`, CHECK_WORDS): every check a tool rolls inside itself.
// No earlier reader has a check's sentences, and its own would show the roll
// as the name of its skill and nothing else; it shows the roll by its stored
// sentence ("Aria: Stealth to hide: stealth"), as it did before the checks
// moved. A check said in a way added since is made in the sixth, below.
export const CHECK_WORDS_VERSION = 5;

// The version of the words a check or a save makes where it is said in a way
// the fifth version did not have: one of the sentences added with the rolls
// asked for by name (LATER_CHECKS, ASKED_SAVES), or a group that rolls as one
// (`count`). A build that knows only the first five shows such a roll by its
// stored sentence ("Aria: group stealth check"), where its own reader would
// say a check it does not know as its skill's name and nothing else, and a
// save as the plainest of them with nothing after "against". A check that
// says nothing new is still made in the fifth version.
export const ASKED_WORDS_VERSION = 6;

// The version of the words a save or a check makes where it is said in a way
// the sixth version did not have: one of the sentences added with a
// feature's saves and checks (FEATURE_SAVES, FEATURE_CHECKS), a note added
// with them (FEATURE_NOTES), or one of the engine's own names for what a
// feature's save is against (FEATURE_EFFECTS). A build that knows only the
// first six shows such a roll by its stored sentence ("Goblin: CON save
// against the tendrils"), where its own reader would say a save it does not
// know as the plainest of them, a note by its id, and such a name in English
// inside a sentence of another language. A feature's save that says nothing
// new ("Goblin: WIS save against Turn Undead") is still made in the third
// version, which shows a feature's name as written, as this one does.
export const FEATURE_WORDS_VERSION = 7;

// The version of the words a save or a check makes where it is said in a way
// the seventh version did not have: one of the sentences added with the
// saves and checks the world asks for (WORLD_SAVES, WORLD_CHECKS: an item's,
// a shop's, a disease's, a poison's, the weather's and the road's), or one
// of the engine's own names added with them (WORLD_EFFECTS). A build that
// knows only the first seven shows such a roll by its stored sentence
// ("Aria: CON save vs the cold, hour 3"), where its own reader would say a
// save it does not know as the plainest of them and drop its hour, and such
// a name in English inside a sentence of another language. So is a roll
// that names an item by its key ("Aria: CON save vs Potion of Poison"):
// that build has no table for an item and would show its name as written
// where this one looks it up, and every build that makes a version's words
// makes the same ones. One that says nothing new ("Aria: CON save vs Serpent
// Venom", a poison, which has no key) is still made in the third version.
export const WORLD_WORDS_VERSION = 8;

// The version of the words a die makes where it is said as a sentence of its
// own (`die`, DIE_WORDS): the dice the world rolls that are no save and no
// check (a poison's damage and its hours, the days before a disease shows, a
// madness's length, an item's charges, a hoard's gold). No earlier reader
// has a die's sentences, and its own would show such a roll as nothing at
// all, since it says neither what was used nor a save nor a check; it shows
// the roll by its stored sentence ("Aria: hours of Pale Tincture"), as it
// did before these moved.
export const DICE_WORDS_VERSION = 9;

// The version of the words a roll nobody at the table made makes (`thrown`,
// THROWN_WORDS): a trap's attack and its damage, a fall's, a poisoned
// draught's, the damage of a spell with no caster at the table, the GM's own
// dice for harm. No earlier reader has their sentences, and its own would
// show such a roll as whom it lands on and nothing else ("on Aria"); it
// shows the roll by its stored sentence ("30 ft, 3d6 bludgeoning on Aria"),
// as it did before these moved.
export const THROWN_WORDS_VERSION = 10;

// The version of the words a die makes where it is said in a way the tenth
// version did not have: one of the sentences added with a feature's damage
// (FEATURE_DICE), which may also name whom the damage lands on (`targets`),
// as no die before them did. A build that knows only the first ten shows such
// a roll by its stored sentence ("Violent Attraction: Aria's hit on Goblin"),
// where its own reader would say a die it does not know as what it names and
// nothing else. A feature's damage that says nothing new ("Quivering Palm vs
// Goblin", "Aria: Necrotic Husk") is still made in the version that has its
// words: the first, or the ninth.
export const FEATURE_DICE_VERSION = 11;

// The version of the words a die makes where it is one of the sentences
// added with the attacks a feature turns or rolls again (TURNED_DICE): an
// attack rolled again, whose target follows its sentence as an attack's
// does (`aim`), and a creature's attack at something that is no creature.
// A build that knows only the first eleven shows such a roll by its stored
// sentence ("Bite again, at disadvantage (Protection) vs Aria").
export const TURNED_DICE_VERSION = 12;

// The version of the words a die makes where it is one of the sentences
// added with a feature's healing and temporary hit points (HEALING_DICE):
// the dice of a character's own that heal or shield somebody, by their
// feature, spell, item or kit. A build that knows only the first twelve
// shows such a roll by its stored sentence ("Cure Wounds on Aria (1d8+3)").
// One that says nothing new ("Aria: Rally") is still made in the ninth.
export const HEALING_DICE_VERSION = 13;

// The version of the words a die makes where it is one of the sentences
// added with a feature's own die (OWN_DICE): the dice a class's, a
// creature's or a spell's feature rolls that are neither its damage nor its
// healing, some of which name a second thing beside what they name (the
// roll's `used`), as no die before them did. A build that knows only the
// first thirteen shows such a roll by its stored sentence ("Aria: Wild Magic
// Surge (on a 1 the magic surges)"). One that says nothing new ("Aria:
// Parry") is still made in the ninth.
export const OWN_DICE_VERSION = 14;

// The version of the words a roll makes where it says something added with
// the GM's own dice (GM_DICE: a level's hit die, the hit dice of a short
// rest, the hours a stabilized creature waits, whether someone of the story
// agrees, a stranger's reaction), some of which say more dice after their
// sentence (a die's `plus`), as no die before them did; or the engine's own
// name for healing nobody named (GM_EFFECTS). A build that knows only the
// first fourteen shows such a roll by its stored sentence ("short rest: 2 hit
// dice + Song of Rest 1d6"). One that says nothing new (a table of the GM's
// own by its name, healing the GM named) is still made in the version that
// has its words: the ninth, or the first.
export const GM_DICE_VERSION = 15;

// The fields a roll's words are made from, and no others: rollWords cannot
// read a field that is not listed here, and a waiting card is sent exactly
// these (wordParts), so a card and its landed roll are worded from the same.
const WORD_FIELDS = ["used", "targets", "aim", "notes", "save", "check", "die", "thrown", "physical", "worded"] as const;
type RollWordParts = Pick<RollParts, (typeof WORD_FIELDS)[number]>;

// The thirteen damage types (src/lib/dm/damage-logic.ts DAMAGE_TYPES, which
// scripts/test-roll-words.mjs holds this list to), each a note under its own
// id: what a creature's hit goes on to deal besides the blow is said by its
// type ("Bite (poison) vs Aria"). Written out here so this module stays
// light enough for a client component.
const DAMAGE_NOTES = {
  acid: "acid",
  bludgeoning: "bludgeoning",
  cold: "cold",
  fire: "fire",
  force: "force",
  lightning: "lightning",
  necrotic: "necrotic",
  piercing: "piercing",
  poison: "poison",
  psychic: "psychic",
  radiant: "radiant",
  slashing: "slashing",
  thunder: "thunder",
} as const;

// The notes added with the casts and areas, which the second version of the
// words did not have: what a spell deals again later, and the ray of a
// Prismatic Spray by its color ("Prismatic Spray (red) vs Aria").
const LATER_NOTES = {
  second_burn: "second burn",
  // A save a spell lets its target make again when it is hurt.
  hurt: "hurt",
  red: "red",
  orange: "orange",
  yellow: "yellow",
  green: "green",
  blue: "blue",
  indigo: "indigo",
  violet: "violet",
} as const;

// The notes added with a feature's saves, which the sixth version of the
// words did not have: what failing the save does, where its sentence said so.
const FEATURE_NOTES = {
  banished: "banished on a failure",
} as const;

// The engine's own notes, each by its id. The words are English and are the
// dictionaries' key, as the app's other words are. A site names a note by
// its id and never writes its words, so the list is closed: the dice-site
// sweep holds every stored note to it.
export const ROLL_NOTES = {
  opportunity: "opportunity attack",
  half_on_miss: "half on a miss",
  // The damage of a critical hit, where a creature's site says so.
  crit: "CRIT",
  // What a creature's hit goes on to deal besides the blow, where its stat
  // block names no damage type for it.
  rider: "rider",
  ...DAMAGE_NOTES,
  ...LATER_NOTES,
  ...FEATURE_NOTES,
} as const;
export type RollNoteId = keyof typeof ROLL_NOTES;

// Whether a note is one the second version of the words did not have, so a
// roll that says it is made in the third (src/lib/roll-parts.ts).
export function isLaterNote(note: RollNote): boolean {
  return "engine" in note && Object.hasOwn(LATER_NOTES, note.engine);
}

// Whether a note is one the sixth version of the words did not have.
function isFeatureNote(note: RollNote): boolean {
  return "engine" in note && Object.hasOwn(FEATURE_NOTES, note.engine);
}

// Whether a roll names something the sixth version of the words did not
// have, whatever kind of roll it is: one of the notes added with a feature's
// saves, or one of the engine's names added with them as what it was made
// with or is against. Such a roll is made in the seventh version by every
// builder (src/lib/roll-parts.ts).
export function saysFeatureWords(named: unknown, notes: readonly RollNote[] = []): boolean {
  const used = named as { kind?: unknown; key?: unknown } | null | undefined;
  return (used?.kind === "effect" && typeof used.key === "string" && FEATURE_EFFECT_IDS.has(used.key)) || notes.some(isFeatureNote);
}

// What a feature's save is against where its sentence names a part of the
// feature and not the feature: the burst of a mote of starlight, and the
// three things a wild surge throws. The sixth version of the words did not
// have them.
const FEATURE_EFFECTS = {
  motes_burst: "the mote's burst",
  tendrils: "the tendrils",
  spirits_burst: "the spirit's burst",
  bolt_of_light: "the bolt of light",
} as const;
const FEATURE_EFFECT_IDS: ReadonlySet<string> = new Set(Object.keys(FEATURE_EFFECTS));

// What a save the world asks for is against, where the engine names it
// itself: the three diseases of the SRD by their names (src/lib/srd/
// afflictions.ts DISEASES) and as their sentences say them in passing, a
// madness, the weather and the road. The seventh version of the words did
// not have them. A disease or a poison of a table's own is no such name: it
// is said as it was written.
const WORLD_EFFECTS = {
  disease_cackle_fever: "Cackle Fever",
  disease_sewer_plague: "Sewer Plague",
  disease_sight_rot: "Sight Rot",
  cackle_fever: "cackle fever",
  cackle_laughter: "cackle fever's laughter",
  sewer_plague: "sewer plague",
  madness: "madness",
  madness_confusion: "madness's confusion",
  the_cold: "the cold",
  the_heat: "the heat",
  frigid_water: "the frigid water",
  forced_march: "forced march",
} as const;
const WORLD_EFFECT_IDS: ReadonlySet<string> = new Set(Object.keys(WORLD_EFFECTS));

// Whether a roll names something the seventh version of the words did not
// have, whatever kind of roll it is: one of the engine's names added with
// the saves the world asks for, or an item by its key, which that version
// had no table for, as what it was made with or is against. Such a roll is
// made in the eighth version by every builder (src/lib/roll-parts.ts). An
// item with no key (a zone of gear, a poison) is shown as written by every
// version, and is none.
export function saysWorldWords(named: unknown): boolean {
  const used = named as { kind?: unknown; key?: unknown } | null | undefined;
  return typeof used?.key === "string" && (used.kind === "item" || (used.kind === "effect" && WORLD_EFFECT_IDS.has(used.key)));
}

// What a die the world rolls names, where the engine names it itself: the
// flask whose fire a creature burns with turn by turn. The eighth version of
// the words did not have it; it is said only by a die (`die`), which is the
// ninth.
const DICE_EFFECTS = {
  alchemists_fire: "alchemist's fire",
} as const;

// What the GM's own dice heal with where the GM gave no words for it. The
// fourteenth version of the words did not have it.
const GM_EFFECTS = {
  healing: "Healing",
} as const;
const GM_EFFECT_IDS: ReadonlySet<string> = new Set(Object.keys(GM_EFFECTS));

// Whether a roll names something the fourteenth version of the words did not
// have as what it was made with: one of the engine's names added with the
// GM's own dice. Such a roll is made in the fifteenth version
// (src/lib/roll-parts.ts wordedParts).
export function saysGmWords(named: unknown): boolean {
  const used = named as { kind?: unknown; key?: unknown } | null | undefined;
  return used?.kind === "effect" && typeof used.key === "string" && GM_EFFECT_IDS.has(used.key);
}

// The engine's own name for what a roll was made with where nobody named it:
// an area a creature made with no spell or action behind it, the effect a
// cast that names no spell throws. Stored as what was used with the kind
// "effect" and one of these ids as its key (src/lib/roll-parts.ts
// effectUsed); the words are English and are the dictionaries' key.
export const ROLL_EFFECTS = {
  area: "area effect",
  effect: "Effect",
  // What a save is against where neither the GM nor a creature's use names it.
  the_effect: "the effect",
  // An area a pet was caught in beside its owner, where nothing names it.
  the_area: "the area",
  ...FEATURE_EFFECTS,
  ...WORLD_EFFECTS,
  ...DICE_EFFECTS,
  ...GM_EFFECTS,
} as const;
export type RollEffectId = keyof typeof ROLL_EFFECTS;

// How a saving throw is said, each a sentence of the engine's own by its id.
// The words are English and are the dictionaries' key: a whole sentence, so
// each language orders it as it does. `{ability}` is the save's ability by
// its three letters ("DEX", a word of the dictionaries too), `{source}` what
// forces the save.
const CAST_SAVES = {
  against: "{ability} save against {source}",
  vs: "{ability} save vs {source}",
  keep: "{ability} save to keep concentrating",
  keep_in: "{ability} save to keep concentration in {source}",
  fissure: "{ability} save against a fissure of {source}",
  violet_ray: "{ability} save against {source}'s violet ray",
} as const;

// The sentences of the saves no cast forces, which the third version of the
// words did not have: the save that ends a condition, the one damage forces
// on a concentrating caster, the one a GM asks before a binding condition
// lands, a rider's to stay mounted, a creature's own traits, and the death
// save, which names no ability.
const LATER_SAVES = {
  // A save that says no more than its ability: a character fighting the
  // party whose save a site recorded no words for, and a save against an
  // effect the table has not noticed, which is not named to it.
  plain: "{ability} save",
  end: "{ability} save to end {source}",
  // The same, when being hurt lets the creature roll it again.
  end_hurt: "{ability} save to end {source}, hurt",
  keep_on: "{ability} save to keep concentration ({source})",
  // A creature's, which names the spell first.
  concentration: "concentration on {source} ({ability} save)",
  concentration_slain: "concentration on {source} ({ability} save, Mage Slayer: disadvantage)",
  being: "{ability} save against being {source}",
  saddle: "{ability} save to stay in the saddle",
  stay_on: "{ability} save to stay on {source}",
  fortitude: "Undead Fortitude ({ability} save)",
  swallowed: "holding down what it swallowed ({ability} save)",
  // A creature's nerve, tested when its side is losing (src/lib/dm/morale.ts).
  morale: "holding its nerve ({ability} save)",
  // A broken creature's, when its leader rallies the side (src/lib/dm/rally.ts).
  rally: "finding its nerve again ({ability} save)",
  death: "death save",
} as const;

// A save asked for by name (request_roll, a player's own from their sheet):
// its card says the kind of roll already ("Saving throw"), and its words are
// the ability alone, as the resolver names it. `{id}` is the ability's id as
// the code writes it ("dex"), which English has always shown there; another
// language says its three letters ("DEX").
const ASKED_SAVES = {
  asked: "{id}",
} as const;

// The sentences of a feature's saves, which the sixth version of the words
// did not have. Most of a feature's saves need none of them: "WIS save
// against Turn Undead" is the first sentence of the casts', with the feature
// where the spell was. `{name}` is the save's ability by its whole name
// ("Intelligence"), where a site wrote it so.
const FEATURE_SAVES = {
  // The aura a creature begins its turn in.
  aura: "{ability} save against {source}'s aura",
  // An arcane shot's, whose sentence names no ability.
  shot: "save against the {source}",
  whole: "{name} save against {source}",
  // A save a feature has its own character roll (Relentless Rage), and one a
  // feature rolls again (Indomitable): the feature is named after the save.
  with: "{ability} save, {source}",
  rerolled: "{ability} save, {source} reroll",
} as const;

// The sentences of the saves the world asks for, which the seventh version
// of the words did not have: a poison's and a disease's as time passes, the
// weather's and the road's hour by hour, and an item's. A poison's first
// save and that of a disease of the table's own need none of them: "CON save
// vs Serpent Venom" is the second sentence of the casts', with the poison
// where the spell was.
// `{at}` is the round, the turn, the hour or the minute the sentence counts,
// `{dc}` the number to reach where the sentence says it, `{name}` the
// ability by its whole name.
const WORLD_SAVES = {
  at_round: "{ability} save vs {source}, round {at}",
  at_turn: "{ability} save vs {source}, turn {at}",
  at_hour: "{ability} save vs {source}, hour {at}",
  at_minute: "{ability} save vs {source}, minute {at}",
  at_midnight: "{ability} save vs {source} at midnight",
  daily: "daily {ability} save vs {source}",
  // A disease a creature's hit left, which its sentence does not name.
  daily_disease: "daily {ability} save against the disease",
  after_rest: "{ability} save vs {source} after a long rest",
  recuperating: "{ability} save after recuperating",
  half_water: "{ability} save on half water",
  // An item used past its count, which is named before the save.
  used_again: "{source} used again before a long rest, {name} save",
  // The flash of an infused weapon, by the weapon.
  flash: "{name} save against {source}'s flash",
  vs_dc: "{ability} save vs {source} (DC {dc})",
} as const;

export const SAVE_WORDS = { ...CAST_SAVES, ...LATER_SAVES, ...ASKED_SAVES, ...FEATURE_SAVES, ...WORLD_SAVES } as const;
export type RollSaveId = keyof typeof SAVE_WORDS;

// Whether a save is said in a way the seventh version of the words did not
// have, so it is made in the eighth (src/lib/roll-parts.ts forcedSaveParts).
export function isWorldSave(save: { say: string; from?: unknown }): boolean {
  return Object.hasOwn(WORLD_SAVES, save.say) || saysWorldWords(save.from);
}

// Whether a save is said in a way the sixth version of the words did not
// have, so it is made in the seventh (src/lib/roll-parts.ts forcedSaveParts).
export function isFeatureSave(save: { say: string; from?: unknown }, notes: readonly RollNote[] = []): boolean {
  return Object.hasOwn(FEATURE_SAVES, save.say) || saysFeatureWords(save.from, notes);
}

// Whether a save is one asked for by name, said in a way the fourth version
// of the words did not have, so it is made in the sixth.
export function isAskedSave(save: { say: string }): boolean {
  return Object.hasOwn(ASKED_SAVES, save.say);
}

// Whether a save is said in a way the third version of the words did not
// have, so it is made in the fourth (src/lib/roll-parts.ts forcedSaveParts).
export function isLaterSave(save: { say: string; from?: unknown; of?: unknown }): boolean {
  return Object.hasOwn(LATER_SAVES, save.say) || (Boolean(save.of) && !save.from);
}

// How a check a tool rolls is said, each a sentence of the engine's own by
// its id, as a save's is. A check is said three ways, because the sentences
// the sites wrote said it three ways, and the English is kept word for word:
// `{name}` is the check's name with its capital (the skill's "Athletics",
// or the ability's "Strength" where the check has no skill), `{id}` the
// skill's id as the code writes it ("athletics", which a card shows with its
// underscores as spaces), `{ability}` the ability's three letters ("STR").
// In another language `{name}` and `{id}` both read as the skill's name.
// `{source}` is what the check is against, as a save's is: a spell, a
// creature's own hold, a trap, a creature, or whose it is ("Goblin's").
// `{dc}` is the number to reach, where the sentence says it.
const TOOL_CHECKS = {
  hide: "{name} to hide",
  grapple: "{name} to grapple {source}",
  shove: "{name} to shove {source}",
  // The other side of those two, and of a pin: a creature's roll names no
  // skill, since it takes the better of two.
  against_grapple: "contest against the grapple",
  against_shove: "contest against the shove",
  against_pin: "contest against the pin",
  escape: "{id} to escape the grapple",
  // Against the number a creature's stat block prints for its hold.
  escape_from: "{id} to escape {source}'s grapple (DC {dc})",
  // A creature's own try, which names no skill either.
  escape_grapple: "escape the grapple",
  hold: "{name} to hold the grapple",
  pin: "{name} to pin {source}",
  improvise: "{name} to improvise",
  improvise_against: "{name} to improvise against {source}",
  land_jump: "{name} to land the jump (DC {dc})",
  pick_manacles: "{ability} check with thieves' tools to pick the manacles on {source}",
  slip_manacles: "{ability} check to slip the manacles",
  break_manacles: "{ability} check to break the manacles",
  net: "{ability} check to break free of the net",
  // A creature's hold and a trap are named with their article; a spell is not.
  break_free_the: "{ability} check to break free of the {source}",
  break_free: "{ability} check to break free of {source}",
  // A creature's, against a spell that lets it try with more than one ability.
  breaking_free: "breaking free of {source}",
  put_out: "{ability} check to put out the alchemist's fire (DC {dc})",
  search: "Search ({name})",
  close_wounds: "{name} to close {source}'s wounds",
  counterspell: "Counterspell against {source}",
  counterspell_dc: "Counterspell against {source} ({ability} check, DC {dc})",
  dispel: "Check to dispel {source}",
  // The other side of a check a GM asked against someone: by its skill, or
  // by its ability's letters where it has none.
  contest: "{name} (contest)",
  contest_ability: "{ability} (contest)",
  // A check whose words are a GM's or the model's own (a scene's title and
  // the approach taken): shown as written, in every language. It is one
  // site's, and the sites guard lets no other say it
  // (scripts/test-roll-sentence-sites.mjs): any sentence at all would fit.
  named: "{source}",
} as const;

// The sentences of the checks a GM or a tool asks for by name, which the
// fifth version of the words did not have. Where a card showed a bare id
// ("Aria · Skill check (athletics)"), the sentence is that id alone: English
// keeps the code's own word, and another language says the skill by its name
// or the ability by its three letters, as `{id}` reads everywhere.
const LATER_CHECKS = {
  // A check asked for by name (request_roll, a player's own from their
  // sheet): the resolver's word for it, its skill's or its ability's id.
  asked: "{id}",
  // Initiative, which names no skill and no ability: no rule reads one back
  // of it. A creature's, and a group's that rolls as one, name who in front.
  initiative: "initiative",
  // One of several characters rolling the same check together.
  group: "group {id} check",
  // A character swaying someone of the story, and a beat between two people.
  sway: "{id} on {source}",
  toward: "{id} toward {source}",
  stabilize: "{id}, to stabilize {source}",
  // The Stealth a fight's opening rolls for the side lying in wait.
  lie_in_wait: "{id}, lying in wait",
  // A creature's own check, as its stat block's line words it: by the
  // ability's name, and the skill it is made with where the line names one
  // (`{source}` is then the ability: "Wisdom (Perception) check").
  ability_check: "{name} check",
  skill_with: "{source} ({name}) check",
  // What the members of a pact roll out of the table's sight.
  turn: "{name} to turn {source} (DC {dc})",
  keep_pact: "{name}, keeping the pact hidden",
  play_along: "{name}, playing along with the pact",
  in_secret: "{name}, in secret",
  in_the_night: "{name}, in the night",
  false_trail: "{name}, a false trail",
  keep_to_road: "{name}, keeping to the road",
  // A companion whose conscience a deed troubled, keeping it off their face.
  hide_unease: "{name}, hiding their unease",
} as const;

// The sentences of a feature's checks, which the sixth version of the words
// did not have. `{source}` is the feature by its name, shown as written, or
// in a contest the other side's skill and whose it is ("Goblin's Deception").
const FEATURE_CHECKS = {
  // A feature's contest of one skill against another's.
  against_skill: "{name} against {source}",
  // A check a feature rolls again, and one a feature rolls under its own name.
  rerolled: "{source} reroll",
  feature: "{source}",
  feature_advantage: "{source}: {name}, with advantage",
} as const;

// The sentences of the checks the world asks for, which the seventh version
// of the words did not have: a scroll read or copied, the check an item's
// spell waits on, and a price haggled over. `{source}` is the scroll's spell
// (said as a cast is), the item, or the shop by the name its table gave it.
const WORLD_CHECKS = {
  read_scroll: "reading a scroll of {source}",
  copy_scroll: "{id}, to copy {source} from a scroll into the spellbook",
  item_check: "{source}, {name} check",
  haggle: "haggling at {source} ({name})",
} as const;

export const CHECK_WORDS = { ...TOOL_CHECKS, ...LATER_CHECKS, ...FEATURE_CHECKS, ...WORLD_CHECKS } as const;
export type RollCheckId = keyof typeof CHECK_WORDS;

// Whether a check is said in a way the seventh version of the words did not
// have, so it is made in the eighth (src/lib/roll-parts.ts saidCheckParts).
export function isWorldCheck(check: { say: string; from?: unknown }): boolean {
  return Object.hasOwn(WORLD_CHECKS, check.say) || saysWorldWords(check.from);
}

// Whether a check is said in a way the sixth version of the words did not
// have, so it is made in the seventh (src/lib/roll-parts.ts saidCheckParts).
export function isFeatureCheck(check: { say: string }): boolean {
  return Object.hasOwn(FEATURE_CHECKS, check.say);
}

// Whether a check is said in a way the fifth version of the words did not
// have, so it is made in the sixth (src/lib/roll-parts.ts saidCheckParts).
export function isLaterCheck(check: { say: string; count?: unknown }): boolean {
  return Object.hasOwn(LATER_CHECKS, check.say) || typeof check.count === "number";
}

// How a die that is no save and no check is said, each a sentence of the
// engine's own by its id, as a save's is: the dice the world rolls. The
// words are English and are the dictionaries' key. `{source}` is what the
// die names, said as what forces a save is: a poison or a disease by its
// row's name, an item by its line, a creature (the one whose stomach a
// swallowed creature is in). `{at}` is a number the sentence counts,
// `{dice}` the dice a hoard's gold is rolled with, and `{type}` a kind of
// harm: one of the engine's thirteen in the reader's language, and any other
// word as a stat block wrote it. Who rolls is named in front where the
// sentence named them ("Aria: hours of Pale Tincture").
const WORLD_DICE = {
  // What a poison, a burning flask or a wounding blade deals as time passes,
  // said by its name alone.
  plain: "{source}",
  hours_of: "hours of {source}",
  // A disease's onset, with the disease in front.
  symptoms_hours: "{source}: hours until symptoms",
  symptoms_days: "{source}: days until symptoms",
  // A madness: which one the table's d100 lands on, and how long it lasts.
  madness_short: "short-term madness",
  madness_long: "long-term madness",
  madness_indefinite: "indefinite-term madness",
  blinded_or_deafened: "blinded on a 1, deafened otherwise",
  madness_minutes: "minutes of short-term madness",
  madness_hours: "tens of hours of long-term madness",
  cackle_dc: "cackle fever's DC drops",
  cackle_mad_laughter: "cackle fever's mad laughter",
  eats_maximum: "the disease eats the hit point maximum",
  // What a swallowed creature takes inside the one that swallowed it.
  inside: "{type} inside {source}",
  // An item's own dice, with the item in front.
  hours_lasts: "{source}: hours it lasts",
  regains_dawn: "{source} regains charges at dawn",
  regains_dusk: "{source} regains charges at dusk",
  charges_held: "{source}: charges it holds",
  last_charge: "{source}: the last charge",
  regained_on_20: "{source}: charges regained on a 20",
  used_before_dawn: "{source}: used again before dawn",
  for_minutes: "{source}: {at} minutes",
  // A creature knocked out, on the GM's own card.
  come_to: "hours until they come to",
  // A hoard's gold, and the same where the dice are multiplied.
  treasure: "Treasure: gold ({dice})",
  treasure_times: "Treasure: gold ({dice} × {at})",
} as const;

// The sentences of a feature's damage where it is more than the feature and
// whom it strikes ("Quivering Palm vs Goblin" needs none of them), which the
// tenth version of the words did not have. `{source}` is the feature, shown
// as written, or a creature's own action, said as its attack is; `{thing}`
// and `{owner}` are the feature and a creature where a sentence says both
// apart; `{target}` is whom the damage lands on, as a roll's targets are.
const FEATURE_DICE = {
  // A feature's damage on one creature, written with the feature in front.
  onto: "{source}: {target}",
  // What a feature adds to someone else's hit.
  hit_harder: "{thing}: {owner}'s hit",
  hit_harder_on: "{thing}: {owner}'s hit on {target}",
  // The dice a hit made into a critical rolls again, by the attack; the
  // feature that made it one follows as a note.
  critical_dice: "{source}: the critical's dice",
  // What a feature costs its own holder as it is used, and as it ends.
  backlash: "{source} backlash",
  ends: "{source} ends",
  // A spirit whose turn ends inside a creature or an object.
  ends_inside: "the turn ends inside {source}",
  // A Grasping Arrow's brambles, as the creature they hold moves.
  brambles_moving: "the Grasping Arrow's brambles as it moves",
} as const;

// The sentences of an attack a feature turns or has rolled again, and of a
// creature's attack at something that is no creature (a knight's echo, the
// body a projected spirit left), which the eleventh version of the words did
// not have. `{source}` is the attack: a creature's own action, said as its
// attack is, or a weapon as it was named. `{target}` is what it is made at,
// and `{at}` the Armor Class it must meet.
const TURNED_DICE = {
  // The d20 of an attack rolled again; the feature that had it rolled
  // follows as a note, and whom it is against after that.
  again: "{source} again",
  again_disadvantage: "{source} again, at disadvantage",
  // A creature's attack at an echo or a body, and what its hit deals.
  at_ac: "{source} at {target} (AC {at})",
  at_ac_unconscious: "{source} at {target} (AC {at}, unconscious: advantage)",
  at: "{source} at {target}",
  at_critical: "{source} at {target} (critical)",
} as const;

// The sentences of the dice of a character's own that heal or give
// temporary hit points, which the twelfth version of the words did not have.
// `{source}` is what heals: a feature, shown as written, a spell or an item
// by its row's name. `{target}` is whom the dice are for, where that is not
// their roller; `{dice}` the dice as they are rolled; `{thing}` and
// `{owner}` what heals and a creature where a sentence says both apart;
// `{at}` a number the sentence counts (a creature's Hit Dice).
const HEALING_DICE = {
  healing: "{source}: healing",
  healing_on: "{source}: healing on {target}",
  // A spell's healing dice rolled again by a feature, on a record that kept
  // no spell; the feature is what it names.
  healing_dice_on: "{source}: healing on {target} ({dice})",
  temporary_hp: "{source}: temporary hit points",
  temporary_hp_on: "{source}: temporary hit points on {target}",
  // The same where the feature is named with no colon after it.
  temporary_hp_of: "{source} temporary hit points",
  regained: "{source}: hit points regained",
  // A feature's dice for another creature, by the feature alone.
  on_target: "{source} on {target}",
  // A healing spell's, a potion's or a pool's dice, written after it.
  dice_after: "{source} ({dice})",
  dice_after_on: "{source} on {target} ({dice})",
  temporary_dice: "{source} (temporary HP) ({dice})",
  temporary_dice_on: "{source} (temporary HP) on {target} ({dice})",
  // How many long rests a use spent stays gone.
  rests_until_returns: "{source}: long rests until it returns ({dice})",
  // What a spell or a feature gives one creature, named after it.
  hp_maximum: "{thing}: {owner}'s hit point maximum",
  owner_regains: "{thing}: {owner} regains",
  owner_regained: "{thing}: {owner}'s hit points regained",
  wakes_with: "{thing}: hit points {owner} wakes with ({dice})",
  a_hit_die: "{source} (a hit die)",
  // The Healer feat's use of a healer's kit, with the creature's Hit Dice.
  healers_kit: "Healer: a healer's kit use on {target} (1d6 + 4 + {at} Hit Dice)",
} as const;

// The sentences of a feature's own die, which the thirteenth version of the
// words did not have: the dice a class's, a creature's or a spell's feature
// rolls that are neither its damage nor its healing ("Aria: Parry" needs none
// of them). `{source}` is the feature, shown as written, a spell by its
// row's name, or a creature's own action, said as its attack is. `{used}` is
// a second thing the sentence names (the roll's `used`: the spell a feature
// rode, the entry of a table), and `{ability}` the three letters of an
// ability where that is what was used. `{thing}` and `{owner}` are what the
// die names and a creature where a sentence says both apart; `{target}` is
// whom it lands on, `{at}` a number the sentence counts and `{dice}` the
// dice as they are rolled.
const OWN_DICE = {
  // A feature's die with what it rode after it: "Spell Bombardment (Fire Bolt)".
  beside: "{source} ({used})",
  // A wild magic surge: the d20 that decides it, the table's die, and the
  // dice of one of the table's entries, by the entry's name.
  surges_on_1: "{source} (on a 1 the magic surges)",
  wild_table: "{source}, the wild magic table",
  part: "{source}, {used}",
  // What a barbarian's wild surge throws.
  shadowy_tendrils: "{source}, shadowy tendrils",
  surge_temporary_hp: "{source}, temporary hit points",
  spirits_burst: "{source}, the spirit's burst",
  bolt_of_light: "{source}, bolt of light",
  spells_stay_gone: "{source}, long rests the spells stay gone",
  recharge_rests: "{source} recharge (long rests)",
  slots_level: "{source}: the slot's level",
  its_effect: "{source}: its effect",
  distance: "{source}: distance",
  // Divine Intervention's d100, with the cleric's level.
  at_or_under: "{source} (at or under {at})",
  beasts_answer: "{source}: how many beasts answer ({dice})",
  the_arrow: "{source}, the arrow",
  weapon_die: "{source}, one more weapon die",
  // An area's save rolled for a knight's echo, with the knight's bonus.
  echo_save: "{owner}'s echo: {ability} save against {thing}",
  // A creature's own: an ability score its hit drains, a legendary action's
  // throw, and the d6 that gives a spent action back.
  drained_from: "{owner}'s {thing}: {ability} drained from {target}",
  direction: "{source}'s direction",
  thrown_into_surface: "thrown into a solid surface",
  thrown_into_creature: "thrown into a creature",
  recharge: "recharge",
  // A spell's own: Confusion's pick, the pool a spell rolls, a Prismatic
  // Spray's ray, Slow's d20 for a cast, Mirror Image's and Blink's d20.
  picks_target: "{source} picks who it attacks",
  can_affect: "{source}: hit points it can affect",
  ray_strikes: "{source}: the ray that strikes {target}",
  slow_cast: "{thing}: {owner} casts {used} (11 or higher and it waits for their next turn)",
  turns_attack: "{source} ({at} or higher turns the attack)",
  to_ethereal: "{source} (11 or higher: to the Ethereal Plane)",
} as const;

// The sentences of the GM's own dice, which the fourteenth version of the
// words did not have: the dice the table's own rules roll for a character or
// for someone of the story, with no feature behind them. `{at}` is a number
// the sentence counts (a level, how many hit dice), `{dice}` the dice as they
// are rolled, and `{source}` whom the sentence names: a character, or someone
// of the story by the name the GM gave.
const GM_DICE = {
  // The hit die of a level gained, at a table that rolls its hit points.
  level_hit_die: "level {at}: hit die {dice}",
  // The hit dice a character spends on a short rest: one, or more.
  short_rest_die: "short rest: {at} hit die",
  short_rest_dice: "short rest: {at} hit dice",
  // What a stabilized creature waits before it wakes.
  regains_hp: "hours until {source} regains 1 hit point (1d4)",
  // The mind of someone of the story, on the GM's own card.
  whether_agree: "whether they agree",
  // How a stranger takes to the party at first sight.
  reaction_roll: "Reaction roll for {source}",
} as const;

// More dice a die's sentence says after itself (a die's `plus`), each a
// sentence of the engine's own by its id, joined to what stands before it
// (PLUS_WORDS): what a bard's song, a chef's meal and a genie's vessel add to
// the hit dice of a short rest. The feature is named in each. `{dice}` is the
// die it adds, `{at}` the number it adds to each die.
const PLUS_DICE = {
  song_of_rest: "Song of Rest {dice}",
  chef: "Chef {dice}",
  sanctuary_vessel: "Sanctuary Vessel {at} a die",
} as const;
export type RollPlusId = keyof typeof PLUS_DICE;
const PLUS_WORDS = "{words} + {more}";

// The two of them that open with whose a thing is in English: a creature
// kept from the table opens them with a capital, as any sentence opens, in
// each language whose line puts the owner first too.
const OWNER_OPENS: ReadonlySet<string> = new Set(["echo_save", "drained_from"]);

export const DIE_WORDS = { ...WORLD_DICE, ...FEATURE_DICE, ...TURNED_DICE, ...HEALING_DICE, ...OWN_DICE, ...GM_DICE } as const;
export type RollDieId = keyof typeof DIE_WORDS;

// Whether a die is said in a way the tenth version of the words did not
// have, so it is made in the eleventh (src/lib/roll-parts.ts dieParts).
export function isFeatureDie(die: { say: string }): boolean {
  return Object.hasOwn(FEATURE_DICE, die.say);
}

// Whether it is said in a way the eleventh did not have either, so it is
// made in the twelfth.
export function isTurnedDie(die: { say: string }): boolean {
  return Object.hasOwn(TURNED_DICE, die.say);
}

// Whether it is said in a way the twelfth did not have, so it is made in the
// thirteenth.
export function isHealingDie(die: { say: string }): boolean {
  return Object.hasOwn(HEALING_DICE, die.say);
}

// Whether it is said in a way the thirteenth did not have, so it is made in
// the fourteenth.
export function isOwnDie(die: { say: string }): boolean {
  return Object.hasOwn(OWN_DICE, die.say);
}

// Whether it is said in a way the fourteenth did not have, so it is made in
// the fifteenth: one of the sentences added with the GM's own dice, or any
// die that says more dice after its sentence.
export function isGmDie(die: { say: string; plus?: unknown }): boolean {
  return Object.hasOwn(GM_DICE, die.say) || Array.isArray(die.plus);
}

// How a roll nobody at the table made is said (src/lib/roll-sources.ts: a
// trap's, a fall's, a draught's, the effect of a spell with no caster, the
// GM's own dice for harm), each a sentence of the engine's own by its id. Its
// source is its roller and goes in front of the card, so its words are what
// it threw and never the source again. The words are English and are the
// dictionaries' key. `{thrown}` is the dice and the kind of harm ("3d6
// bludgeoning", THROWN_DICE), `{at}` the feet of a fall, the turn a poison
// is on, or the Armor Class an attack is against, and `{source}` what the
// sentence names: the trap a fall ends in, the spell a source throws. Whom
// the damage lands on follows it as an area's creatures do ("... on Aria"),
// and an attack's one target is named in its sentence (`{target}`).
const SOURCED_ROLLS = {
  plain: "{thrown}",
  fall: "{at} ft, {thrown}",
  // A fall into a pit trap, by the trap's name, and into the fissure an
  // earthquake opens.
  fall_into: "{at} ft into {source}, {thrown}",
  fall_fissure: "{at} ft into a fissure, {thrown}",
  // A poisoned draught's damage, turn by turn.
  at_turn: "turn {at}, {thrown}",
  // A spell a trap or a hazard throws, with the spell in front of the dice.
  cast: "{source}, {thrown}",
  // What a spell deals again later, once its caster has left the table.
  second_burn: "second burn, {thrown}",
  // A source's attack roll against one target's armour.
  attack: "Attack vs {target}, AC {at}",
} as const;

export const THROWN_WORDS = { ...SOURCED_ROLLS } as const;
export type RollThrownId = keyof typeof THROWN_WORDS;

// The dice a source threw with their kind of harm: "3d6 bludgeoning". Dice
// with no kind, and a kind with no dice, are said alone.
const THROWN_DICE = "{dice} {type}";

// A group of creatures that rolls as one, where the sentence names it in
// front: "Goblin (3): initiative".
const GROUP_WORDS = "{who} ({count})";

// A side of a contest thrown a second time (a Chronal Shift).
const AGAIN_WORDS = "{words}, rolled again";

// What the helper every character's check goes through writes after the
// sentence (src/lib/dm/contest-roll.ts rollCharacterCheck): the skill's or
// the ability's id, "Aria: Stealth to hide: stealth". Kept, so the English
// reads as it did; another language says the skill by its name there.
const TAIL_WORDS = "{words}: {id}";

// The abilities' names, words of the dictionaries: what a check with no
// skill is called where its sentence names it whole ("Strength to improvise").
const ABILITY_WORDS: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// The conditions the engine itself enforces (src/lib/bestiary/kit.ts
// CONDITIONS, which scripts/test-roll-words.mjs holds this list to), each a
// word of the dictionaries: what a save ends or keeps off is one of these by
// its id, or a name a person or the model gave, shown as written. Written
// out here so this module stays light enough for a client component.
export const ROLL_CONDITIONS = ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"] as const;

// What forces a save, where it is someone's: "Goblin's Web".
const OWNED_WORDS = "{owner}'s {thing}";

// A save or a check whose sentence names who rolls it in front: "Goblin: DEX
// save against Fireball", "Aria: Stealth to hide". A card that shows that
// same creature in front of the words leaves the name out of them (`inFront`
// below); a roll with nobody in front names its roller here alone.
const ROLLER_WORDS = "{who}: {words}";

// Who a surface shows in front of a roll's words: the roll's attacker, or
// the character it concerns (src/lib/roll-labels.ts). By what it is and its
// id, never by its name.
export type RollFront = { kind: string; id: string };

// Whether the roller a sentence names is the creature already in front of
// it, so the words say the name once ("Bryn · Roll (Wild Surge)", issue
// #1064 step 3). Told by kind and id alone: two creatures that share a name
// are two, a creature kept from the table ("someone unseen") has no id here
// and stays named, and so does one a roll names with no id (a pet, a
// group by its kind's name). The stored sentence is not touched: it is
// read where nothing stands in front (GAME STATE, Ask, an app not yet
// updated).
function inFront(who: RollTarget | undefined, front: RollFront | null | undefined): boolean {
  if (!front || !who) {
    return false;
  }
  // The one roller the table has not seen and the card already shows in
  // front: the seat is sent no id for it, and a word that it is that one
  // (src/lib/hidden-names-logic.ts UNSEEN_IN_FRONT).
  if (who.kind === "unseen") {
    return who.front === true;
  }
  return "id" in who && typeof who.id === "string" && who.id === front.id && who.kind === front.kind;
}

// The words that stood after a roller's name, once the name is left out:
// they open the card's words now. The engine's own words for a creature the
// table has not seen are in lower case after a name ("Aria: someone
// unseen's Luck") and take their capital where they open.
function unfronted(t: RollTranslator, words: string): string {
  return words.startsWith(t(UNSEEN_NAME)) ? opening(words) : words;
}

// Whether a damage type is one of the engine's own, and so a note's id.
export function isDamageNote(type: string): type is keyof typeof DAMAGE_NOTES {
  return Object.hasOwn(DAMAGE_NOTES, type);
}

// What the door writes after the words of dice rolled at the table, in every
// row, old and new (src/lib/roll-parts.ts rollPhysical reads it in an old
// one).
const PHYSICAL_WORD = "physical";
const DICE_CONTEXT = "roll.dice";
export const PHYSICAL = `(${PHYSICAL_WORD})`;

// How the words join what was used to whom it is against: "Club vs Aria",
// "Fireball on Goblin 1, Goblin 2". Both are common words with other
// meanings elsewhere in the app, so the dictionaries keep these under a
// context of their own.
const AIM_CONTEXT = "roll.aim";

// A note's words are looked up under a context of their own where the
// dictionaries keep one: "rider" is also a mount's, elsewhere in the app. A
// note with no line under it reads by its plain entry, as the first notes
// and the damage types do.
const NOTE_CONTEXT = "roll.note";

// The names table of each kind of thing that has a content key. An item is
// looked up as a sheet's carried gear is: the gear, the weapons, the armor
// and the magic items (src/lib/content/names.ts).
const KEY_TABLES: Partial<Record<RollUsed["kind"], FrNamesTable | "items">> = { weapon: "weapons", spell: "spells", item: "items" };

// The names tables a creature's own action is looked up in, by its name, in
// this order (issue #1121): the creature attack names, then the weapons and
// the spells, which the reader of a sentence already tried for it
// (src/lib/roll-labels.ts localizeRollWhat). The interface's dictionary is
// not among them: a unicorn's "Horn" is no "Cor".
const ACTION_TABLES: readonly FrNamesTable[] = ["actions", "weapons", "spells"];

const ENGLISH: RollTranslator = Object.assign((key: string, vars?: Record<string, string | number>) => interpolate(key, vars), { locale: "en" as const });

// Whether these parts make a roll's words, in a version this build knows.
export function makesWords(parts: RollParts | null | undefined): parts is WordedParts {
  return parts?.worded === WORDS_VERSION || parts?.worded === ACTION_WORDS_VERSION || parts?.worded === CAST_WORDS_VERSION || parts?.worded === SAVE_WORDS_VERSION || parts?.worded === CHECK_WORDS_VERSION || parts?.worded === ASKED_WORDS_VERSION || parts?.worded === FEATURE_WORDS_VERSION || parts?.worded === WORLD_WORDS_VERSION || parts?.worded === DICE_WORDS_VERSION || parts?.worded === THROWN_WORDS_VERSION || parts?.worded === FEATURE_DICE_VERSION || parts?.worded === TURNED_DICE_VERSION || parts?.worded === HEALING_DICE_VERSION || parts?.worded === OWN_DICE_VERSION || parts?.worded === GM_DICE_VERSION;
}

// What was used, in the reader's language: its row's name where its key says
// which row it is and it is carried under that name, else as written.
// `ending`: the save is one that ends it, so words of the GM's own for it
// are an effect's name ("to end Bless"), where they are free text elsewhere.
function usedWords(t: RollTranslator, used: RollUsed, ending = false): string {
  const table = KEY_TABLES[used.kind];
  const locale = t.locale ?? "en";
  if (used.kind === "ability" && used.key && Object.hasOwn(ABILITY_WORDS, used.key)) {
    // An ability a sentence names whole ("Wisdom (Perception) check"): one
    // of the six, by its id, in every language. Its name is never read, so a
    // creature called "Wisdom" kept from the table leaves the word alone.
    return t(ABILITY_WORDS[used.key]);
  }
  if (used.kind === "skill") {
    // The other side's skill in a contest ("Goblin's Deception"), by its id:
    // the name a sheet of that language shows it under. Its stored name is
    // never read where the list has the skill, so a creature called
    // "Deception" kept from the table leaves the word alone.
    return used.key ? skillLabel(used.key, locale, used.name) : used.name;
  }
  if (used.kind === "effect") {
    // The engine's own name, by its id: a word of the dictionaries, in
    // English too, so a creature called "Tendrils" kept from the table
    // leaves "the tendrils" alone. An id this build does not know reads as
    // it was stored, and so does what a person named in their own words.
    if (used.key) {
      return Object.hasOwn(ROLL_EFFECTS, used.key) ? t(ROLL_EFFECTS[used.key as RollEffectId]) : used.name;
    }
    return ending ? rollNameWords(t, used.kind, used.name) : used.name;
  }
  if (locale === "en") {
    return used.name;
  }
  if (used.kind === "action") {
    return actionWords(used, locale);
  }
  if (used.kind === "condition") {
    // One of the engine's own, by its id, where it is named by that word
    // alone: "poisoned" is, and "poisoned (1 hour)" is shown as written.
    return used.key && textKey(used.name) === used.key && (ROLL_CONDITIONS as readonly string[]).includes(used.key) ? t(used.key) : used.name;
  }
  if (!used.key) {
    return rollNameWords(t, used.kind, used.name);
  }
  if (!table || textKey(used.name) !== used.key) {
    return used.name;
  }
  const print = contentName(table, used.name, locale);
  // An area is laid as a spell under a name no spell has ("Burning Web").
  return print === used.name && used.kind === "spell" ? rollNameWords(t, used.kind, print) : print;
}

// A creature's action by its name, in the first table that has it; as
// written where none does.
function actionName(name: string, locale: Locale): string {
  for (const table of ACTION_TABLES) {
    const found = contentName(table, name, locale);
    if (found !== name) {
      return found;
    }
  }
  return name;
}

// A creature's own action, in the reader's language. One carried under more
// than its own name says which attack it is by its key: a beast form's
// "Wolf Bite" is the Bite, so the attack's name is put into the reader's
// language where it stands, and the form's name stays as it was written.
function actionWords(used: RollUsed, locale: Locale): string {
  if (!used.key || textKey(used.name) === used.key) {
    return actionName(used.name, locale);
  }
  const words = used.name.split(" ");
  const from = words.findIndex((_word, at) => at > 0 && textKey(words.slice(at).join(" ")) === used.key);
  return from < 0 ? used.name : `${words.slice(0, from).join(" ")} ${actionName(words.slice(from).join(" "), locale)}`;
}

function noteWords(t: RollTranslator, note: RollNote): string {
  if ("typed" in note) {
    return note.typed;
  }
  // An id this build does not know (a row a newer server stored) reads as
  // its id, which says more than nothing, and is no word to look up.
  return Object.hasOwn(ROLL_NOTES, note.engine) ? t(ROLL_NOTES[note.engine], { context: NOTE_CONTEXT }) : String(note.engine);
}

// Whom a roll lands on where its call names nobody (roll-parts.ts
// unnamedTarget).
const UNNAMED_TARGET = "the target";

function targetWords(t: RollTranslator, target: RollTarget): string {
  if (target.kind === "unseen") {
    return t(UNSEEN_NAME);
  }
  if (target.kind === "unnamed") {
    return t(UNNAMED_TARGET);
  }
  return target.kind === "object" ? (target.name ?? t("an object")) : target.name;
}

// The words of a roll, from its parts: "Longsword (opportunity attack) vs
// Goblin (physical)". Who made the roll is not among them: the roller goes
// in front of the card (src/lib/roll-labels.ts). A save, a check and a die
// name who rolls in their sentence; a surface that shows that creature in
// front says so (`front`), and the words leave the name out.
export function rollWords(t: RollTranslator, parts: RollWordParts, front?: RollFront | null): string {
  if (parts.save) {
    return saveWords(t, parts, parts.save, front);
  }
  if (parts.check) {
    return checkWords(t, parts, parts.check, front);
  }
  if (parts.die) {
    return dieWords(t, parts, parts.die, front);
  }
  if (parts.thrown) {
    return thrownWords(t, parts, parts.thrown);
  }
  const what = [parts.used ? usedWords(t, parts.used) : "", ...(parts.notes ?? []).map((note) => `(${noteWords(t, note)})`)].filter(Boolean).join(" ");
  const names = (parts.targets ?? []).map((target) => targetWords(t, target));
  const against = names.length ? `${t(parts.aim ?? "vs", { context: AIM_CONTEXT })} ${names.join(", ")}` : "";
  return [what, against, parts.physical ? `(${t(PHYSICAL_WORD, { context: DICE_CONTEXT })})` : ""].filter(Boolean).join(" ");
}

// A name that opens a sentence: the engine's own words for a creature the
// table has not seen are written in lower case, and take a capital there, as
// the replacement of a hidden name in a sentence gives them
// (src/lib/hidden-names-logic.ts).
const opening = (words: string) => `${words.charAt(0).toLocaleUpperCase()}${words.slice(1)}`;

// What a save or a check is against, from what its sentence names: the
// thing, whose it is ("Goblin's Web"), or a creature alone, which is then
// the source itself ("to stay on Warhorse", "to shove Goblin").
function sourceWords(t: RollTranslator, said: { from?: RollUsed; of?: RollTarget }, ending = false): string {
  const thing = said.from ? usedWords(t, said.from, ending) : "";
  const owner = said.of ? targetWords(t, said.of) : "";
  return said.of ? (said.from ? t(OWNED_WORDS, { owner, thing }) : owner) : thing;
}

// Who rolls, where the sentence names them in front.
function rollerWords(t: RollTranslator, who: RollTarget | undefined): string {
  return who ? (who.kind === "unseen" ? opening(targetWords(t, who)) : targetWords(t, who)) : "";
}

// What follows a save's or a check's sentence: its notes, and the dice.
function afterWords(t: RollTranslator, parts: RollWordParts): string[] {
  return [...(parts.notes ?? []).map((note) => `(${noteWords(t, note)})`), parts.physical ? `(${t(PHYSICAL_WORD, { context: DICE_CONTEXT })})` : ""];
}

// The words of a check a tool rolls: "Aria: Athletics to shove Goblin:
// athletics". The check itself is what was used, as a rule reads it back: a
// skill by its id, or an ability. A skill the list does not have (a row a
// newer server stored) is said as it was stored.
function checkWords(t: RollTranslator, parts: RollWordParts, check: RollCheck, front?: RollFront | null): string {
  const used = parts.used;
  const english = (t.locale ?? "en") === "en";
  const skill = used?.kind === "skill" && used.key ? skillLabel(used.key, t.locale ?? "en", used.name) : "";
  const code = used?.kind === "ability" && used.key ? used.key.toUpperCase() : "";
  const ability = code ? t(code) : "";
  const whole = used?.kind === "ability" && used.key && Object.hasOwn(ABILITY_WORDS, used.key) ? t(ABILITY_WORDS[used.key]) : "";
  const name = skill || whole || (used?.name ?? "");
  // The id is the code's own word, and English shows it as every check's
  // card has; another language has no such word and says the name.
  const id = english ? (used?.key ?? "") : skill ? name : ability || name;
  // An id this build does not know is said as the check's name alone.
  const sentence = Object.hasOwn(CHECK_WORDS, check.say) ? CHECK_WORDS[check.say] : "{name}";
  const plain = t(sentence, { name, id, ability, source: sourceWords(t, check), dc: check.dc ?? "" });
  const again = check.again ? t(AGAIN_WORDS, { words: plain }) : plain;
  const words = check.tail && id ? t(TAIL_WORDS, { words: again, id }) : again;
  // Several that roll as one keep their name with their number, whoever is
  // in front: "Goblin (3)" says what the card's name alone does not.
  const one = inFront(check.who, front) && typeof check.count !== "number" ? "" : rollerWords(t, check.who);
  const who = one && typeof check.count === "number" ? t(GROUP_WORDS, { who: one, count: check.count }) : one;
  return [who ? t(ROLLER_WORDS, { who, words }) : check.who ? unfronted(t, words) : words, ...afterWords(t, parts)].filter(Boolean).join(" ");
}

// The words of a saving throw: "Goblin: DEX save against Fireball (hurt)".
// What forces it is said as anything a roll was made with is: a spell by its
// key, the engine's own name for what nobody named by its id, any other name
// as written.
function saveWords(t: RollTranslator, parts: RollWordParts, save: RollSave, front?: RollFront | null): string {
  const code = parts.used?.kind === "ability" && parts.used.key ? parts.used.key.toUpperCase() : "";
  const source = sourceWords(t, save, save.say === "end");
  // An id this build does not know (a row a newer server stored) is said as
  // the plainest of them.
  const sentence = Object.hasOwn(SAVE_WORDS, save.say) ? SAVE_WORDS[save.say] : SAVE_WORDS.against;
  // The id is the code's own word ("dex"), which English shows where a save
  // was asked for by name; another language says the three letters.
  const id = (t.locale ?? "en") === "en" ? (parts.used?.kind === "ability" ? (parts.used.key ?? "") : "") : code ? t(code) : "";
  // The ability by its whole name, where a sentence says it so.
  const name = parts.used?.kind === "ability" && parts.used.key && Object.hasOwn(ABILITY_WORDS, parts.used.key) ? t(ABILITY_WORDS[parts.used.key]) : "";
  const words = t(sentence, { ability: code ? t(code) : "", source, id, name, at: save.at ?? "", dc: save.dc ?? "" });
  const who = inFront(save.who, front) ? "" : rollerWords(t, save.who);
  return [who ? t(ROLLER_WORDS, { who, words }) : save.who ? unfronted(t, words) : words, ...afterWords(t, parts)].filter(Boolean).join(" ");
}

// The words of a die that is no save and no check: "Aria: hours of Pale
// Tincture", "Counter-Intrusion: Goblin". What it
// names is said as what forces a save is, and a kind of harm by its type
// where it is one of the engine's thirteen (a note's word, under the notes'
// context), else as it was written.
function dieWords(t: RollTranslator, parts: RollWordParts, die: RollDie, front?: RollFront | null): string {
  // An id this build does not know (a row a newer server stored) is said as
  // what it names alone.
  const sentence = Object.hasOwn(DIE_WORDS, die.say) ? DIE_WORDS[die.say] : DIE_WORDS.plain;
  const type = die.type ? (isDamageNote(die.type) ? t(DAMAGE_NOTES[die.type], { context: NOTE_CONTEXT }) : die.type) : "";
  // Whom a feature's damage lands on, where its sentence names them: a
  // roll's targets, as an area's creatures are.
  const target = (parts.targets ?? []).map((one) => targetWords(t, one)).join(", ");
  // A second thing a feature's own die names beside what it names: what the
  // roll was made with, said as it is anywhere, and an ability by its three
  // letters where the sentence says it so ("STR drained from Aria").
  const used = parts.used ? usedWords(t, parts.used) : "";
  const ability = parts.used?.kind === "ability" && parts.used.key ? t(parts.used.key.toUpperCase()) : "";
  const whose = die.of ? targetWords(t, die.of) : "";
  const alone = t(sentence, { source: sourceWords(t, die), thing: die.from ? usedWords(t, die.from) : "", owner: whose, target, at: die.at ?? "", dice: die.dice ?? "", type, used, ability });
  // More dice said after the sentence, each joined to what stands before it:
  // "short rest: 2 hit dice + Song of Rest 1d6". One whose id this build does
  // not know says nothing.
  const plus = Array.isArray(die.plus) ? die.plus.filter((more) => Boolean(more) && typeof more === "object") : [];
  const said = plus.reduce((words, more) => (Object.hasOwn(PLUS_DICE, more.say) ? t(PLUS_WORDS, { words, more: t(PLUS_DICE[more.say], { dice: more.dice ?? "", at: more.at ?? "" }) }) : words), alone);
  // "someone unseen" is written in lower case: where it opens the words it
  // takes a capital, which it does or not by the reader's language ("Someone
  // unseen's Life Drain", "Life Drain de quelqu’un hors de vue").
  const words = OWNER_OPENS.has(die.say) && die.of?.kind === "unseen" && whose && said.startsWith(whose) ? opening(said) : said;
  const who = inFront(die.who, front) ? "" : rollerWords(t, die.who);
  // A die's sentence names its targets itself. One with `aim` (an attack
  // rolled again) names them after its sentence and its notes instead,
  // joined as an attack's target is.
  const against = parts.aim && target ? `${t(parts.aim, { context: AIM_CONTEXT })} ${target}` : "";
  return [who ? t(ROLLER_WORDS, { who, words }) : die.who ? unfronted(t, words) : words, ...afterWords(t, parts), against].filter(Boolean).join(" ");
}

// The words of a roll its source made: "30 ft, 3d6 bludgeoning on Aria",
// "Attack vs Aria, AC 16". What a sentence names is said as what forces a
// save is (a spell by its key, a trap as it was named), a kind of harm as a
// die's is, and whom it lands on as an area's creatures are.
function thrownWords(t: RollTranslator, parts: RollWordParts, thrown: RollThrown): string {
  // An id this build does not know (a row a newer server stored) is said as
  // what was thrown alone.
  const sentence = Object.hasOwn(THROWN_WORDS, thrown.say) ? THROWN_WORDS[thrown.say] : THROWN_WORDS.plain;
  const type = thrown.type ? (isDamageNote(thrown.type) ? t(DAMAGE_NOTES[thrown.type], { context: NOTE_CONTEXT }) : thrown.type) : "";
  const dice = thrown.dice ?? "";
  const names = (parts.targets ?? []).map((target) => targetWords(t, target)).join(", ");
  const words = t(sentence, { thrown: dice && type ? t(THROWN_DICE, { dice, type }) : dice || type, at: thrown.at ?? "", source: thrown.from ? usedWords(t, thrown.from) : "", target: names });
  // The attack's sentence names its target itself.
  const against = names && sentence !== THROWN_WORDS.attack ? `${t(parts.aim ?? "on", { context: AIM_CONTEXT })} ${names}` : "";
  return [words, against].filter(Boolean).join(" ");
}

// The sentence a roll is stored and quoted with: its parts' own, in English,
// where they make its words, else the one its site wrote. A roll handed
// neither is refused: stored with no words, its card would say nothing, and
// nothing would say why.
export function rollSentence(said: { detail?: string; parts?: RollParts | null }): string {
  if (makesWords(said.parts)) {
    return rollWords(ENGLISH, said.parts);
  }
  if (typeof said.detail !== "string") {
    throw new Error("A roll is handed the sentence its site wrote (`detail`) or parts that make its words (src/lib/roll-parts.ts): this one has neither.");
  }
  return said.detail;
}

// What a roll already said, handed to a door again: a waiting card as it is
// parked with what the door said of it, and the roll a landed card becomes.
// Its parts where they make words, from which the door builds the sentence
// anew; else the sentence it kept, with whatever fields stand beside it. A
// card dealt by a release older than fields, still waiting across an
// upgrade, has a sentence alone, and so has a card that asks a question and
// is no roll (src/lib/dm/opportunity-ask.ts). This is the one place a kept
// sentence goes back to a door (scripts/test-roll-sentence-sites.mjs).
// Fields the card has none of are handed on as none (`null`, not left out):
// the door then stores a roll with none, read by its words, where one left
// to it would be given fields of the door's own.
export function saidOfCard<Parts extends RollParts | null>(said: { detail: string; parts?: Parts }): RollSaid<Parts> {
  const kept: Parts | undefined = said.parts;
  if (makesWords(kept)) {
    return { parts: kept };
  }
  return said.parts === undefined ? { detail: said.detail } : { detail: said.detail, parts: said.parts };
}

// What a player does with their dice before they enter them, each step by
// its id and its number (src/lib/dm/attack-damage-dice.ts diceSteps). The
// words are English and are the dictionaries' key; the feature a step comes
// from is named in them.
export type DiceStep =
  | { step: "reroll_low"; below: number }
  | { step: "brutal" }
  | { step: "savage" }
  | { step: "piercer" }
  | { step: "empower"; dice: number };

const DICE_STEPS: Record<DiceStep["step"], string> = {
  reroll_low: "reroll any die of {below} or less once (Great Weapon Fighting)",
  brutal: "roll the damage a second time and keep the better total (Brutal Attack)",
  savage: "roll the weapon's dice a second time and keep the better total (Savage Attacker)",
  piercer: "reroll the lowest damage die once and keep the new roll (Piercer)",
  empower: "reroll up to {dice} of the damage dice and keep the new rolls (Empowered Spell)",
};
const STEPS_CONTEXT = "roll.steps";

// "Before you enter your dice: reroll any die of 2 or less once (Great
// Weapon Fighting), then ...". Empty when there is no step.
function stepsWords(t: RollTranslator, steps: DiceStep[]): string {
  const said = steps.map(({ step, ...numbers }) => t(DICE_STEPS[step] ?? step, numbers));
  return said.length ? t("Before you enter your dice: {steps}.", { steps: said.join(`, ${t("then", { context: STEPS_CONTEXT })} `) }) : "";
}

// A waiting card's own line under its title, where its site says one: the
// roll again as a sentence ("Longsword damage against Goblin"), then the
// steps for a player with dice in hand. A card with no line of its own
// carries its words as its reason (cardReason).
export type CardLine = { steps: DiceStep[] };

// The sentence of that line, by the roll's kind.
const CARD_SENTENCES = {
  attack: "{used} attack against {target}",
  damage: "{used} damage against {target}",
  half: "{used} half damage against {target}",
} as const;

const isNote = (note: RollNote, id: RollNoteId) => "engine" in note && note.engine === id;

// The line, from the card's parts: "Greatsword damage against Goblin
// (opportunity attack). Before you enter your dice: ...". A graze's damage
// says "half damage" where the roll's words say "(half on a miss)".
export function cardLine(t: RollTranslator, kind: string, parts: RollWordParts, line: CardLine): string {
  const used = parts.used ? usedWords(t, parts.used) : "";
  const names = (parts.targets ?? []).map((target) => targetWords(t, target));
  const half = kind === "damage" && (parts.notes ?? []).some((note) => isNote(note, "half_on_miss"));
  const template = half ? CARD_SENTENCES.half : kind === "attack" || kind === "damage" ? CARD_SENTENCES[kind] : null;
  const notes = (parts.notes ?? []).filter((note) => !(half && isNote(note, "half_on_miss"))).map((note) => ` (${noteWords(t, note)})`);
  const sentence = template && used && names.length ? `${t(template, { used, target: names.join(", ") })}${notes.join("")}` : rollWords(t, parts);
  const steps = stepsWords(t, line.steps);
  return steps ? `${sentence}. ${steps}` : sentence;
}

// The reason a waiting card is kept with, in English, as GAME STATE, a
// connected agent and a client not yet updated read it: its own line where
// its site says one in fields, else the reason its site wrote, else the
// card's words again.
export function cardReason(card: { kind: string; detail?: string; reason?: string; parts?: RollParts | null; line?: CardLine | null }): string {
  if (card.line && makesWords(card.parts)) {
    return cardLine(ENGLISH, card.kind, card.parts, card.line);
  }
  return card.reason ?? rollSentence(card);
}

// The sentences of a roll or a waiting card as a seat is sent it once a
// creature kept from the table was replaced among its targets
// (src/lib/hidden-names-logic.ts Reword): made again from the parts, as the
// door made them. Null where the parts do not make the words.
export function seatSentences(sent: Record<string, unknown>, kept: Record<string, unknown>): { detail: string; reason?: string } | null {
  const parts = sent.parts as RollParts | null | undefined;
  if (!makesWords(parts)) {
    return null;
  }
  const detail = rollWords(ENGLISH, parts);
  if (typeof kept.reason !== "string") {
    return { detail };
  }
  const line = (kept.carry as { line?: CardLine } | null | undefined)?.line;
  if (line) {
    return { detail, reason: cardLine(ENGLISH, String(kept.kind), parts, line) };
  }
  return kept.reason === kept.detail ? { detail, reason: detail } : { detail };
}

const nameOnly = (target: RollTarget): RollTarget => (target.kind === "object" || target.kind === "unseen" || target.kind === "unnamed" ? target : { kind: target.kind, name: target.name });
// A save's words name who rolls it and whose effect it is against: by name
// only too, on a waiting card.
// A check's words name creatures in the same two places.
// Who rolls keeps their id where they are the character the card is dealt
// to (`whose`): the card says whose it is already, and its title leaves out
// of the words the name it shows in front (rollWords `front`).
const saidNamesOnly = <Said extends RollSave | RollCheck | RollDie>(said: Said, whose?: string | null): Said => ({ ...said, ...(said.who ? { who: whose && said.who.kind === "sheet" && said.who.id === whose ? said.who : nameOnly(said.who) } : {}), ...(said.of ? { of: nameOnly(said.of) } : {}) });

// What a roll card waiting on its player's dice is sent of its parts: the
// fields that make its words, so the card reads in the player's language.
// What a rule reads back (a save's purpose, what it resists) stays on the
// server until the roll lands, and so does a target's id: the words need
// only its name, which the card's sentence already says. The one id sent is
// the card's own character's (`whose`), where they are who rolls. Undefined
// for a card whose site still writes its sentence.
export function wordParts(parts: RollParts | null | undefined, whose?: string | null): RollWordParts | undefined {
  if (!makesWords(parts)) {
    return undefined;
  }
  const sent: Record<string, unknown> = {};
  for (const field of WORD_FIELDS) {
    if (parts[field] !== undefined) {
      sent[field] = field === "targets" ? (parts.targets ?? []).map(nameOnly) : field === "save" ? saidNamesOnly(parts.save as RollSave, whose) : field === "check" ? saidNamesOnly(parts.check as RollCheck, whose) : field === "die" ? saidNamesOnly(parts.die as RollDie, whose) : parts[field];
    }
  }
  return sent as RollWordParts;
}
