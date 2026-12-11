// A roll by its parts (issue #1064).
//
// A roll's `detail` is a sentence a site writes for the table to read
// ("Longsword vs Goblin", "CON save to keep concentration (Bless)"). Rules
// read that sentence back: which weapon a character last swung, whether a
// failed save was the one that keeps concentration, which ability a save
// used. So rewording a card could quietly break a rule, and a reader found
// its fact only while the words stayed English.
//
// What a rule reads back is now stored beside the sentence, as fields
// (`rolls.parts_json`). This module is the only place that reads them, and
// the only place that still reads a sentence. A roll that has parts is read
// by its fields alone, and the door writes them for every roll it stores,
// '{}' where a roll names nothing. A roll with none is read by its words:
// one stored before the column, and the roll of a card dealt before cards
// kept their parts (src/lib/db/dm-turns.ts PendingRoll), landing after.
// scripts/test-text-comparisons.mjs lists every file that reads a stored
// roll's `detail`, and fails on one that tests it outside this module.
//
// Step 1 of the issue stored what code reads back. Step 2 moves the words:
// a family's sites say whom a roll is against, how it is aimed and its note
// as fields too, and write no sentence. Such parts are marked `worded`, and
// src/lib/roll-words.ts makes the roll's words from them, in the reader's
// language. A site whose family has not moved still writes its sentence.
//
// Pure: no database.

import type { StoredRoll } from "@/lib/db/rolls";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { textKey } from "@/lib/language/text-logic";
import { rollAgainst } from "@/lib/roll-labels";
import { ACTION_WORDS_VERSION, ASKED_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS_VERSION, DICE_WORDS_VERSION, FEATURE_DICE_VERSION, FEATURE_WORDS_VERSION, GM_DICE_VERSION, HEALING_DICE_VERSION, OWN_DICE_VERSION, isAskedSave, isDamageNote, isFeatureCheck, isFeatureDie, isFeatureSave, isGmDie, isHealingDie, isOwnDie, isTurnedDie, isLaterCheck, isLaterNote, isLaterSave, isWorldCheck, isWorldSave, PHYSICAL, ROLL_CONDITIONS, ROLL_EFFECTS, SAVE_WORDS_VERSION, saysFeatureWords, saysGmWords, saysWorldWords, THROWN_WORDS_VERSION, TURNED_DICE_VERSION, WORDS_VERSION, WORLD_WORDS_VERSION, type RollCheckId, type RollDieId, type RollEffectId, type RollNoteId, type RollPlusId, type RollSaveId, type RollThrownId } from "@/lib/roll-words";
import { findSkill, SRD_SKILLS } from "@/lib/srd";
import { isWorkshopRow, rowName, type RowItem } from "@/lib/srd/item-row";
import type { Ability } from "@/lib/srd/authored-effects-types";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";

// What was used, by its content key where it has one. `key` is what says
// the engine knows which content row this is: a roll's words put a weapon's
// or a spell's name into another language by its key alone, and one with
// none is shown as it was written, by a person or the model
// (src/lib/roll-words.ts).
// A creature's own action ("Bite") has a kind of its own and is stored by
// the name its stat block gives it, with no key: its words look that name
// up in the creature attack names (issue #1121). It has a key only where it
// is carried under more than its own name: a beast form's "Wolf Bite" is
// the form's Bite, and the key says so.
// What nobody named has the kind "effect": its key is the id of the engine's
// own name for it (roll-words.ts ROLL_EFFECTS: "area effect"), which the
// words say in the reader's language, and its name is those words in English.
// With no key it is what a person named in words of their own, shown as
// written.
// A condition a save ends or keeps off has a kind of its own: its key is the
// condition's id where it is one the engine enforces (roll-words.ts
// ROLL_CONDITIONS), and one a person or the model named has none.
export type RollUsed = {
  kind: "weapon" | "spell" | "feature" | "item" | "trap" | "skill" | "ability" | "tool" | "action" | "effect" | "condition";
  key?: string;
  name: string;
};

// The content row a name is, where the engine knows one: the table it is in
// and a name the row answers to there. For a spell that is the name it was
// cast under, which may be an alias of the row's own.
// For a creature's action it is the attack's own name, as the stat block has
// it (a beast form's "Bite", carried as "Wolf Bite").
export type RollRow = { kind: "weapon" | "spell" | "action"; name: string };

// What a rule later asks of a roll. A closed list: the save that keeps
// concentration, and the Stealth a fight's opening rolls to decide surprise
// (src/lib/dm/encounter-open.ts decideAmbush).
export type RollPurpose = "concentration" | "surprise";

// Whom a roll is against, as they were named when it was rolled: a name
// here is always shown as written. The engine's own words for a target are
// a kind with no name, which the words say in the reader's language: an
// object nobody named ("an object"), and a creature the table has not seen
// ("someone unseen"). The second is never written to a roll's or a card's
// own row: it is what a seat not owed the creature is sent, and what the
// table's event log keeps, in place of the creature's name and id
// (src/lib/hidden-names-logic.ts). A pet and a mount are a character's own
// creatures: a roll names them as that character's sheet does, with no id.
// So is someone of the story a check is about (the person a character sways,
// the one a beat between two people is with): named as the story's own
// roster names them, with no id.
// One more of the engine's own is whoever a roll lands on where its call
// names nobody ("the target"). And one roll's row does say "someone unseen":
// harm the GM's own dice deal a creature kept off the board
// (src/lib/dm/ai-gate.ts), whose words have always called it so for every
// seat, the GM's too.
export type RollTarget = { kind: "sheet" | "enemy" | "pet" | "mount" | "npc"; id?: string; name: string } | { kind: "object"; name?: string } | { kind: "unseen"; front?: true } | { kind: "unnamed" };

// A target that is a creature with a name: what the builders below return.
export type NamedTarget = Extract<RollTarget, { name: string }>;

// What is left to say of a roll. An engine's note is one of the engine's
// own, by its id (src/lib/roll-words.ts ROLL_NOTES), so the dictionaries can
// put it into the reader's language. A note a person or the model typed is
// free text, shown as written. The two are told apart by their key, never
// by reading the words.
export type RollNote = { engine: RollNoteId } | { typed: string };

// A saving throw's own words (roll-words.ts SAVE_WORDS): how it is said, by
// the id of one of the engine's sentences; what forces it (`from`: a spell,
// a zone, what nobody named); whose that is, where the sentence says so
// (`of`: "Goblin's Web"); and who rolls it, where the sentence names them in
// front (`who`: every creature's save, and a character's where its site
// wrote the name). The save's ability stays what was used, as a rule reads
// it back (rollAbility). `who` and `of` are creatures as a target is: one
// kept from the table is "someone unseen" to a seat not owed it. A creature
// with no `from` beside it is the source itself: the mount a rider saves to
// stay on. `at` is the round, the turn, the hour or the minute a sentence
// counts ("hour 3"), and `dc` the number to reach, where it says one.
export type RollSave = { say: RollSaveId; from?: RollUsed; of?: RollTarget; who?: RollTarget; at?: number; dc?: number };

// A check's own words (roll-words.ts CHECK_WORDS), for a check a tool rolls
// inside itself or one asked for by name: how it is said, by the id of one
// of the engine's sentences;
// what it is against, whose that is and who rolls it, as a save says them
// (a creature named alone is the source itself: "to shove Goblin"). `dc` is
// the number the sentence says, where it says one. `again`: a side of a
// contest thrown a second time. `tail`: the skill's or the ability's id
// written after the sentence, as the helper every character's check goes
// through writes it (src/lib/dm/contest-roll.ts). `count`: how many
// creatures roll it as one, where a group does ("Goblin (3): initiative");
// `who` is then the name the group goes under. The check itself stays what
// was used, as a rule reads it back (rollSkill, rollAbility).
export type RollCheck = { say: RollCheckId; from?: RollUsed; of?: RollTarget; who?: RollTarget; dc?: number; again?: true; tail?: true; count?: number };

// The words of a die that is no save and no check (roll-words.ts DIE_WORDS):
// the dice the world rolls, such as a poison's hours or an item's charges,
// a feature's damage where its sentence is more than the feature and whom
// it strikes (whom it lands on is then the roll's targets), and the d20 or
// the damage of an attack a feature has rolled again or that is made at an
// echo or a body (the attack is then what the die names), and the dice a
// character rolls to heal, to give temporary hit points or to raise a hit
// point maximum (what heals is then what the die names, and whom it is for
// the roll's targets).
// How it is said, by the id of one of the engine's sentences; what it names,
// whose that is and who rolls it, as a save says them (a creature named
// alone is the source itself: the one a swallowed creature is inside). `at`
// is a number the sentence counts ("30 minutes", the times a hoard's dice
// are multiplied), `dice` the dice a sentence says, and `type` a kind of
// harm, one of the engine's thirteen or the word a stat block wrote. `plus`
// is more dice the sentence says after itself, in the order they are said
// (RollPlus). No rule reads anything back of such a roll.
export type RollDie = { say: RollDieId; from?: RollUsed; of?: RollTarget; who?: RollTarget; at?: number; dice?: string; type?: string; plus?: RollPlus[] };

// More dice a die's sentence says after itself (roll-words.ts PLUS_DICE:
// "... + Song of Rest 1d6"): which, by the id of one of the engine's
// sentences, the die it adds and the number it counts. It names no creature
// and nothing a person wrote.
export type RollPlus = { say: RollPlusId; dice?: string; at?: number };

// The words of a roll nobody at the table made (roll-words.ts THROWN_WORDS):
// a trap's, a fall's, a poisoned draught's, the effect of a spell with no
// caster, the GM's own dice for harm. Its source is the roll's attacker
// (src/lib/roll-sources.ts) and goes in front of the card, so these say what
// it threw. How it is said, by the id of one of the engine's sentences; the
// dice as they were written and the kind of harm, one of the engine's
// thirteen or the word a stat block, a GM or the model gave; `at` the number
// the sentence counts (a fall's feet, a poison's turn, the Armor Class an
// attack is against); and what the sentence names (`from`: the trap a fall
// ends in, the spell a source throws). Whom it lands on is the roll's
// targets, as an area's creatures are. No rule reads anything back of such a
// roll.
export type RollThrown = { say: RollThrownId; from?: RollUsed; at?: number; dice?: string; type?: string };

export type RollParts = {
  used?: RollUsed;
  save?: RollSave;
  check?: RollCheck;
  die?: RollDie;
  thrown?: RollThrown;
  targets?: RollTarget[];
  // One creature struck ("Club vs Aria") or everyone an area caught
  // ("Fireball on Goblin 1, Goblin 2"). "vs" where it is left out. A die
  // names its targets inside its sentence, so one with `aim` left out says
  // nothing after it; with `aim`, its targets follow its notes.
  aim?: "vs" | "on";
  // A list, in the order they are said: a roll can carry more than one
  // (the weapon in hand, and the feature that asked for the roll).
  notes?: RollNote[];
  purpose?: RollPurpose;
  // What a save resists, one of the engine's own values ("poison",
  // "frightened": src/lib/dm/roll-about.ts SAVE_AGAINST) as the resolver was
  // told it, for a feature that rolls the save again with what rode it the
  // first time.
  resists?: string;
  // The dice were the player's own, rolled at the table.
  physical?: true;
  // These parts make the roll's words (src/lib/roll-words.ts): its site wrote
  // no sentence, and the one stored as `detail` was built from them. Set by
  // the builders of a family that has moved, and by nothing else. Without it
  // the parts say only what a rule reads back, and the roll is shown by the
  // sentence its site wrote. The mark is the version of the words these
  // parts make (roll-words.ts WORDS_VERSION): rows are never rewritten, so
  // a later change to what the word-making fields mean raises it.
  worded?: number;
};

// Parts that make a roll's words: what the builders return, and what a
// site hands a door, which takes no sentence.
// Only the builders in this module make them: the type carries a mark no
// object written elsewhere has, so the type checker refuses an object
// written at a door ({ used, worded: 1 }) and a builder's fields spread
// into a new one with others over them ({ ...featureParts("Rage"), used }),
// either of which could say anything. The mark is a class's private member
// because a spread drops one. It does not stop a field set on a builder's
// return afterwards, nor a sentence handed a builder where a name goes;
// scripts/test-roll-sentence-sites.mjs reads the sites for those.
// A stored roll's fields read back are told by makesWords
// (src/lib/roll-words.ts), which looks at their version.
declare class BuiltHere {
  private readonly builtHere: true;
}
type Worded = RollParts & { worded: typeof WORDS_VERSION | typeof ACTION_WORDS_VERSION | typeof CAST_WORDS_VERSION | typeof SAVE_WORDS_VERSION | typeof CHECK_WORDS_VERSION | typeof ASKED_WORDS_VERSION | typeof FEATURE_WORDS_VERSION | typeof WORLD_WORDS_VERSION | typeof DICE_WORDS_VERSION | typeof THROWN_WORDS_VERSION | typeof FEATURE_DICE_VERSION | typeof TURNED_DICE_VERSION | typeof HEALING_DICE_VERSION | typeof OWN_DICE_VERSION | typeof GM_DICE_VERSION };
export type WordedParts = Worded & BuiltHere;
// The mark, put on by the builders below, which each end in this. It is a
// type alone: nothing is added to what is stored. Not exported.
const built = (parts: Worded): WordedParts => parts as WordedParts;

// What a roll says of itself as it is recorded or dealt as a card: the
// sentence its site wrote, or parts that make its words. One of the two,
// always: a roll with neither would be stored with no words.
export type RollSaid<Parts = RollParts | null> = { detail: string; parts?: Parts } | { detail?: undefined; parts: WordedParts };

// A stored roll, as its readers here take it.
// A roll not yet on record has the same two, and is read the same way: a
// waiting card as it is, a door's roll as it is thrown with its fields or
// none (src/lib/dm/after-roll.ts, src/lib/dm/character-roll.ts,
// src/lib/dm/invoke-roll.ts), so a rule asks one reader whichever it holds.
type Recorded = Pick<StoredRoll, "parts" | "detail">;

export const ABILITIES: readonly Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

// ---- What a site says as it records a roll ----

// A check by its skill, or by its ability where it names no skill.
export function checkParts(check: { skill?: string | null; ability?: Ability | null }): RollParts {
  if (check.skill) {
    return { used: { kind: "skill", key: check.skill, name: findSkill(check.skill)?.name ?? check.skill } };
  }
  return check.ability ? saveParts(check.ability) : {};
}

// A saving throw by its ability, and what it is rolled for when a rule asks.
export function saveParts(ability: Ability, purpose?: RollPurpose): RollParts {
  return { used: { kind: "ability", key: ability, name: ABILITY_NAMES[ability] ?? ability }, ...(purpose ? { purpose } : {}) };
}

// A character's attack or its damage, by what it is made with and whom it
// is against: the name it is made under, and the content row it is, as its
// key. The row is the weapon it swings as (`base`: a "Longsword +1" is a
// longsword), or the row the engine says its name is where `base` does not
// (`row`: the spell a spell attack is, the unarmed strike, a carried weapon
// swung as an improvised one). With neither, the name is one only a person
// or the model gave (an object picked up, a spell the content does not
// know): it has no key, and is shown as written. These parts make the
// roll's words, so the site writes no sentence.
export function attackParts(attack: { name: string; base?: string | null; row?: RollRow | null; spell?: boolean }, target: RollTarget, note?: RollNoteId): WordedParts {
  return strikeParts(attackUsed(attack), target, note ? [{ engine: note }] : []);
}

// What such an attack is made with. A natural attack (a beast form's, a
// summoned creature's) is its stat block's own action, carried under the
// creature's name too ("Wolf Bite"): its row is the attack ("Bite").
function attackUsed(attack: { name: string; base?: string | null; row?: RollRow | null; spell?: boolean }): RollUsed {
  const row: RollRow | null = attack.row ?? (attack.base ? { kind: "weapon", name: attack.base } : null);
  if (row?.kind === "action") {
    // A spell attack is a spell whatever its profile was built from, and an
    // action's name is no spell's key.
    return attack.spell ? { kind: "spell", name: attack.name } : actionUsed(row, attack.name);
  }
  return { kind: attack.spell || row?.kind === "spell" ? "spell" : "weapon", ...(row ? { key: textKey(row.name) } : {}), name: attack.name };
}

// One thing used against one target, with what is left to say of it: the
// parts every attack and damage roll of a moved family is made of. A
// creature's action under its stat block's own name makes the second
// version of the words (roll-words.ts ACTION_WORDS_VERSION), so a reader
// built before it shows the roll by its sentence. One carried under more
// than its own name has a key and stays in the first: that reader shows it
// as written, which is what its sentence said.
export function strikeParts(used: RollUsed, target: RollTarget, notes: readonly RollNote[] = []): WordedParts {
  return wordedParts(used, [target], "vs", notes);
}

// The parts of a roll that makes its words, marked with the version of the
// words they make: the lowest whose reader says all of them. A note added
// with the casts makes the third; a creature's action under its own name the
// second; anything else the first. One that names something added with a
// feature's saves (roll-words.ts saysFeatureWords) makes the seventh,
// one that names something added with the saves the world asks for
// (saysWorldWords) the eighth, and one that names something added with the
// GM's own dice (saysGmWords) the fifteenth.
function wordedParts(used: RollUsed, targets: readonly RollTarget[], aim: "vs" | "on", notes: readonly RollNote[]): WordedParts {
  const bare = used.kind === "action" && !used.key;
  const worded = saysGmWords(used) ? GM_DICE_VERSION : saysWorldWords(used) ? WORLD_WORDS_VERSION : saysFeatureWords(used, notes) ? FEATURE_WORDS_VERSION : notes.some(isLaterNote) ? CAST_WORDS_VERSION : bare ? ACTION_WORDS_VERSION : WORDS_VERSION;
  return built({ used, targets: [...targets], aim, ...(notes.length ? { notes: [...notes] } : {}), worded });
}

// The notes a site hands a builder, as they are stored: one of the engine's
// own by its id, one already made (riderNote, damageNote), or none where a
// condition does not hold.
type SaidNote = RollNoteId | RollNote | null | undefined | false;
const saidNotes = (notes: readonly SaidNote[]): RollNote[] => notes.filter((note): note is RollNoteId | RollNote => Boolean(note)).map((note): RollNote => (typeof note === "string" ? { engine: note } : note));

// A spell as what a roll was made with, by the name it was cast under. Its
// key is made from that name, so the words show the spell's name in the
// reader's language where the spells' names have it, and as written where
// they do not (a homebrew spell, a workshop copy under a name of its own).
export function spellUsed(name: string): RollUsed {
  return { kind: "spell", key: textKey(name), name };
}

// What nobody named, by the engine's own name for it.
export function effectUsed(id: RollEffectId): RollUsed {
  return { kind: "effect", key: id, name: ROLL_EFFECTS[id] };
}

// What a GM or the model named in words of their own (what a save is
// against: "a gout of flame"): no row and no key, so it is shown as written.
export function namedUsed(name: string): RollUsed {
  return { kind: "effect", name };
}

// A condition as what a save ends or keeps off ("to end frightened",
// "against being paralyzed"), by the name it is held under. One the engine
// enforces has its id as its key, so the words say it in the reader's
// language; any other (a spell's own hold, a GM's word) has none and is shown
// as written.
export function conditionUsed(name: string): RollUsed {
  const key = textKey(name);
  return (ROLL_CONDITIONS as readonly string[]).includes(key) ? { kind: "condition", key, name } : { kind: "condition", name };
}

// A feature as what a save or a check is against, or the one that rolls it
// again, by the name its row or its code gives it ("Turn Undead"). It has no
// key: the features' names have no table a bare name can be looked up in (a
// class feature's French name is kept under its class), so it is shown as
// written in every language, as an item is.
export function featureUsed(name: string): RollUsed {
  return { kind: "feature", name };
}

// A skill as what a sentence names beside the roll's own: the other side's
// in a contest ("against Goblin's Deception"), by its id.
export function skillUsed(skill: string): RollUsed {
  return { kind: "skill", key: skill, name: findSkill(skill)?.name ?? skill };
}

// An item as what a save or a check is against, or the one a check is made
// with: the name it is carried under, and the content row it is as its key
// (src/lib/srd/item-row.ts rowName), as a weapon's is. Carried under its
// row's own name ("Potion of Poison") the words show that name in the
// reader's language where the items' names have it; carried under another
// (a blade a player renamed, a "Longsword +1") it is shown as written. A
// workshop entry's line is never the published row it shares a name with
// (item-row.ts isWorkshopRow: a GM's own "Prayer Mat"), so it has no key and
// is shown as written; an item of the table's own with no entry behind it
// keys its own name, which the items' names do not have. An item the code
// names with no line in hand (the Sword of Wounding a creature bleeds from)
// is handed as a line of that name. A poison is no item row and has no key
// (gearUsed).
export function itemUsed(item: RowItem): RollUsed {
  return isWorkshopRow(item) ? { kind: "item", name: item.name } : { kind: "item", key: textKey(rowName(item)), name: item.name };
}

// The SRD's three diseases, each by the id of the engine's own name for it
// (roll-words.ts ROLL_EFFECTS).
const DISEASE_EFFECTS: Record<string, RollEffectId> = { cackle_fever: "disease_cackle_fever", sewer_plague: "disease_sewer_plague", sight_rot: "disease_sight_rot" };

// A disease as what a save is against. One of the SRD's three is the
// engine's own name, by its id, so the words say it in the reader's
// language; a disease of the table's own (`id` left out) is said as its
// workshop row named it.
export function diseaseUsed(disease: { id?: string; name: string }): RollUsed {
  const effect = disease.id && Object.hasOwn(DISEASE_EFFECTS, disease.id) ? DISEASE_EFFECTS[disease.id] : null;
  return effect ? effectUsed(effect) : { kind: "effect", name: disease.name };
}

// A trap or a hazard as what a save is against, by the name its rolls carry
// in front: a bundled trap's, or the words a GM gave. It has no key and is
// shown as written.
export function trapUsed(name: string): RollUsed {
  return { kind: "trap", name };
}

// What a cast or an area was made with: a spell by its name, or what its
// site says it is where that is no spell (a creature's own action that makes
// an area, a zone of gear such as caltrops, what nobody named).
const castUsed = (cast: string | RollUsed): RollUsed => (typeof cast === "string" ? spellUsed(cast) : cast);

// The damage a cast deals one creature: "Sacred Flame vs Goblin". A zone's
// and an aura's are the same roll, made later. With no target it is what a
// casting costs its own caster, and names nobody.
export function castParts(cast: string | RollUsed, target: RollTarget | null, ...notes: SaidNote[]): WordedParts {
  return wordedParts(castUsed(cast), target ? [target] : [], "vs", saidNotes(notes));
}

// The damage a feature deals: "Quivering Palm vs Goblin". The feature is
// named as its row or its code names it, or is what its site says it is
// where that is no feature (a poison a blade was coated with: gearUsed; what
// the model named: namedUsed). With no target it is one roll of the dice for
// everyone the feature catches, or what the feature costs its own holder,
// and names nobody: "Explosive Fury". The first version of the words has
// all of this, so a build made before the features moved reads it too.
export function featureParts(feature: string | RollUsed, target: RollTarget | null = null, ...notes: SaidNote[]): WordedParts {
  return wordedParts(typeof feature === "string" ? featureUsed(feature) : feature, target ? [target] : [], "vs", saidNotes(notes));
}

// The same where its sentence said "on": what a feature adds to a spell
// that landed ("Catalyst Stone on Goblin").
export function featureOnParts(feature: string, target: RollTarget): WordedParts {
  return wordedParts(featureUsed(feature), [target], "on", []);
}

// Healing the GM's dice roll, with no feature behind it: "Healing on Aria",
// or the words the GM gave for it, "a healing draught on Aria". It says
// "on", as a feature's healing does ("Lay on Hands: healing on Aria"):
// "vs" reads as an attack (upstream issue #1275). A row stored while it
// said "vs" is read by the aim it was stored with.
export function healingOnParts(healing: RollUsed, target: RollTarget): WordedParts {
  return wordedParts(healing, [target], "on", []);
}

// A zone that is no spell (gear such as caltrops, a creature's own cloud)
// as what a roll was made with: it has no key and is shown as its row names
// it. So is a poison a save is against, by the name its row or its workshop
// entry gives it: the items' rows hold no poison.
export function gearUsed(name: string): RollUsed {
  return { kind: "item", name };
}

// What a standing zone's roll was made with: the spell the zone is, or what
// its row says is none (src/lib/battlemap/zones.ts ZoneRow `mundane`).
export function zoneUsed(zone: { spell: string }, row: { mundane?: boolean }): RollUsed {
  return row.mundane ? gearUsed(zone.spell) : spellUsed(zone.spell);
}

// The damage an area deals everyone it caught: "Fireball on Goblin 1, Aria".
// An area that caught nobody the table can see names none.
export function areaParts(cast: string | RollUsed, targets: readonly RollTarget[], ...notes: SaidNote[]): WordedParts {
  return wordedParts(castUsed(cast), targets, "on", saidNotes(notes));
}

// What a site says of a save it forces, for the door that rolls it
// (src/lib/dm/forced-save.ts): how it is said, what forces it and whose that
// is. `named`: a character's save whose sentence names the character in
// front; a creature's always does, so its door says so itself.
// `at` and `dc`: the numbers its sentence says (RollSave).
export type SaveSaid = { say: RollSaveId; from?: RollUsed; of?: NamedTarget; named?: boolean; notes?: RollNote[]; at?: number; dc?: number };

// The same, built: `from` a spell by the name it was cast under, or what the
// site says it is (zoneUsed, effectUsed).
export function saveSaid(say: RollSaveId, from?: string | RollUsed | null, more: { of?: NamedTarget | null; named?: boolean; notes?: readonly SaidNote[]; at?: number; dc?: number } = {}): SaveSaid {
  const notes = saidNotes(more.notes ?? []);
  return { say, ...(from ? { from: castUsed(from) } : {}), ...(more.of ? { of: more.of } : {}), ...(more.named ? { named: true } : {}), ...(notes.length ? { notes } : {}), ...(typeof more.at === "number" ? { at: more.at } : {}), ...(typeof more.dc === "number" ? { dc: more.dc } : {}) };
}

// The parts of a forced save that says its words in fields: `base` is what a
// rule reads back of it (saveParts: its ability, its purpose, what it
// resists; nothing for a death save, which has no ability), `who` its roller
// where the sentence names them. The third version of the words, since no
// earlier reader has a save's, the fourth where it is said in a way the
// third did not have (roll-words.ts isLaterSave), or the sixth for a save
// asked for by name (isAskedSave), or the seventh for one said in a way
// added with a feature's saves (isFeatureSave), or the eighth for one added
// with the saves the world asks for (isWorldSave).
export function forcedSaveParts(base: RollParts, said: SaveSaid, who: NamedTarget | null): WordedParts {
  const save: RollSave = { say: said.say, ...(said.from ? { from: said.from } : {}), ...(said.of ? { of: said.of } : {}), ...(who ? { who } : {}), ...(typeof said.at === "number" ? { at: said.at } : {}), ...(typeof said.dc === "number" ? { dc: said.dc } : {}) };
  return built({ ...base, save, ...(said.notes?.length ? { notes: [...said.notes] } : {}), worded: isWorldSave(save) ? WORLD_WORDS_VERSION : isFeatureSave(save, said.notes ?? []) ? FEATURE_WORDS_VERSION : isAskedSave(save) ? ASKED_WORDS_VERSION : isLaterSave(save) ? SAVE_WORDS_VERSION : CAST_WORDS_VERSION });
}

// A death save: a saving throw tied to no ability, so no rule reads one back
// of it. What rode it (a condition's note, the feature behind its advantage)
// is the engine's sentences joined as its site joined them, in English until
// the features say theirs in fields: one note, shown as written.
export function deathSaveParts(rode: readonly string[]): WordedParts {
  return forcedSaveParts({}, saveSaid("death", null, { notes: rode.length ? [{ typed: rode.join("; ") }] : [] }), null);
}

// What a site says of a check it rolls inside a tool, for the door that
// rolls it (src/lib/dm/contest-roll.ts rollCharacterCheck, and a creature's
// doors beside it): how it is said, what it is against and whose that is.
// `named`: a character's check whose sentence names the character in front;
// a creature's always does, so its door says so itself.
export type CheckSaid = { say: RollCheckId; from?: RollUsed; of?: NamedTarget; dc?: number; again?: boolean; named?: boolean; count?: number };

// The same, built: `from` a spell by the name it was cast under, or what the
// site says it is (trapUsed, namedUsed). `count`: how many roll it as one.
export function checkSaid(say: RollCheckId, more: { from?: string | RollUsed | null; of?: NamedTarget | null; dc?: number | null; again?: boolean; named?: boolean; count?: number | null } = {}): CheckSaid {
  return { say, ...(more.from ? { from: castUsed(more.from) } : {}), ...(more.of ? { of: more.of } : {}), ...(typeof more.dc === "number" ? { dc: more.dc } : {}), ...(more.again ? { again: true } : {}), ...(more.named ? { named: true } : {}), ...(typeof more.count === "number" ? { count: more.count } : {}) };
}

// The parts of a check that says its words in fields: `base` is what a rule
// reads back of it (checkParts: its skill or its ability; nothing where a
// creature's roll is the better of two skills), `who` its roller where the
// sentence names them, `tail` whether its id is written after the sentence.
// The fifth version of the words, since no earlier reader has a check's, or
// the sixth where it is said in a way the fifth did not have (roll-words.ts
// isLaterCheck), or the seventh for one added with a feature's checks
// (isFeatureCheck) or against one of the engine's names added with them, or
// the eighth for one added with the checks the world asks for (isWorldCheck).
export function saidCheckParts(base: RollParts, said: CheckSaid, who: NamedTarget | null, tail = false): WordedParts {
  const check: RollCheck = { say: said.say, ...(said.from ? { from: said.from } : {}), ...(said.of ? { of: said.of } : {}), ...(who ? { who } : {}), ...(typeof said.dc === "number" ? { dc: said.dc } : {}), ...(said.again ? { again: true } : {}), ...(tail ? { tail: true } : {}), ...(typeof said.count === "number" ? { count: said.count } : {}) };
  return built({ ...base, check, worded: isWorldCheck(check) ? WORLD_WORDS_VERSION : isFeatureCheck(check) || saysFeatureWords(check.from) ? FEATURE_WORDS_VERSION : isLaterCheck(check) ? ASKED_WORDS_VERSION : CHECK_WORDS_VERSION });
}

// A roll asked for by name (request_roll, a player's own from their sheet),
// whose words are the resolver's own word for it: the id of its skill or its
// ability, and nothing else. `base` is what a rule reads back of it, as the
// resolver gives it (src/lib/dm/rolls.ts): the same fields, with how the
// roll is said beside them. The resolver hands these as what its roll says
// (`said`), and keeps `parts` for a caller that writes a sentence of its own
// beside them, which is still shown by that sentence.
export function askedParts(kind: "skill_check" | "ability_check" | "saving_throw", base: RollParts): WordedParts {
  return kind === "saving_throw" ? forcedSaveParts(base, saveSaid("asked"), null) : saidCheckParts(base, checkSaid("asked"), null);
}

// Initiative, said in fields: a character's own names nobody, since its card
// names its roller already; a creature's names it in front, and a group that
// rolls as one (SRD 5.1, Initiative) the name it goes under and how many.
// It names no ability: no rule reads one back of an initiative roll.
export function initiativeParts(who: NamedTarget | null = null, count?: number | null): WordedParts {
  return saidCheckParts({}, checkSaid("initiative", { count: who ? count : null }), who);
}

// What a site says of a die it rolls that is no save and no check, for the
// door that rolls it: how it is said, and what it names. `from` is what the
// site says it is (gearUsed, itemUsed, diseaseUsed, effectUsed, for a
// feature's damage featureUsed or actionUsed, for an attack rolled again
// recordedUsed, and for a spell's healing spellUsed), `of` a creature the
// sentence names, `at`, `dice` and `type` what its sentence counts and
// says (RollDie), and `plus` the dice it says after itself, none where a
// condition does not hold.
export function dieSaid(say: RollDieId, more: { from?: RollUsed | null; of?: NamedTarget | null; at?: number; dice?: string; type?: string | null; plus?: readonly (RollPlus | null | undefined | false)[] } = {}): RollDie {
  const type = more.type?.trim();
  const plus = (more.plus ?? []).filter((one): one is RollPlus => Boolean(one));
  return { say, ...(more.from ? { from: more.from } : {}), ...(more.of ? { of: more.of } : {}), ...(typeof more.at === "number" ? { at: more.at } : {}), ...(more.dice ? { dice: more.dice } : {}), ...(type ? { type } : {}), ...(plus.length ? { plus } : {}) };
}

// The parts of such a die: `who` its roller, where the sentence names them
// in front, and `targets` whom a feature's damage lands on, where its
// sentence names them. The ninth version of the words, since no earlier
// reader has a die's sentences, or the eleventh for one said in a way added
// with a feature's damage (roll-words.ts isFeatureDie), or the twelfth for
// one added with the attacks a feature turns (isTurnedDie), or the
// thirteenth for one added with a feature's healing (isHealingDie), or the
// fourteenth for one added with a feature's own die (isOwnDie), or the
// fifteenth for one added with the GM's own dice (isGmDie).
export function dieParts(said: RollDie, who: NamedTarget | null = null, targets: readonly RollTarget[] = []): WordedParts {
  return built({ die: { ...said, ...(who ? { who } : {}) }, ...(targets.length ? { targets: [...targets] } : {}), worded: isGmDie(said) ? GM_DICE_VERSION : isOwnDie(said) ? OWN_DICE_VERSION : isHealingDie(said) ? HEALING_DICE_VERSION : isTurnedDie(said) ? TURNED_DICE_VERSION : isFeatureDie(said) ? FEATURE_DICE_VERSION : DICE_WORDS_VERSION });
}

// A feature's own die, said by the feature alone: "Aria: Parry", "Mote of
// Potential". The feature is named as its row or its code names it, or is
// what its site says it is where that is none (a spell: spellUsed; a
// creature's own action: actionUsed). `who` is its roller, where the
// sentence names them in front. The ninth version of the words has all of
// this.
export function ownDieParts(feature: string | RollUsed, who: NamedTarget | null = null): WordedParts {
  return dieParts(dieSaid("plain", { from: typeof feature === "string" ? featureUsed(feature) : feature }), who);
}

// The same die with a second thing its sentence names beside what it names
// (roll-words.ts OWN_DICE `{used}`, `{ability}`): the spell a feature rode,
// the entry of a table, the ability a hit drains. It is stored as what the
// roll was made with. No rule reads it back: such a die is never a save's or
// a check's kind of roll, which is how a rule finds the one it reads.
export function besideParts(parts: WordedParts, used: RollUsed): WordedParts {
  return built({ ...parts, used });
}

// An area's save rolled for a knight's echo, with the knight's bonus: "Aria's
// echo: DEX save against Fireball". `area` is what the area is, as its own
// roll says it (a spell, a creature's action, what nobody named). It is the
// knight's own die and no saving throw of theirs: no rule reads it back.
export function echoSaveParts(knight: NamedTarget, ability: Ability, area: RollUsed): WordedParts {
  return besideParts(dieParts(dieSaid("echo_save", { from: area, of: knight })), abilityUsed(ability));
}

// Whom the dice of a character's own are for, where that is somebody else:
// a card for their own healing names nobody, since it names its roller
// already.
export function healedTarget(roller: { id: string }, target: { id: string; name: string }): NamedTarget | null {
  return target.id === roller.id ? null : sheetTarget(target);
}

// What heals, as its site says it: a feature by the name its row or its code
// gives it, or what the site says it is where that is none (a spell:
// spellUsed; a carried item: itemUsed).
const healerUsed = (from: string | RollUsed): RollUsed => (typeof from === "string" ? featureUsed(from) : from);

// The healing a feature or a spell rolls: "Lay on Hands: healing", and the
// same on somebody else ("... on Aria").
export function healingParts(from: string | RollUsed, target: NamedTarget | null = null): WordedParts {
  return dieParts(dieSaid(target ? "healing_on" : "healing", { from: healerUsed(from) }), null, target ? [target] : []);
}

// The temporary hit points one rolls: "False Life: temporary hit points".
export function tempHpParts(from: string | RollUsed, target: NamedTarget | null = null): WordedParts {
  return dieParts(dieSaid(target ? "temporary_hp_on" : "temporary_hp", { from: healerUsed(from) }), null, target ? [target] : []);
}

// The dice of a healing spell, a potion or a feature's pool, said with the
// dice after them: "Cure Wounds on Aria (1d8+3)", "Second Wind (1d10+4)".
// `temporary`: they are temporary hit points. `by`: the feature that had
// them rolled again, named after the roll as it is written.
export function dicedParts(from: RollUsed, dice: string, target: NamedTarget | null = null, more: { temporary?: boolean; by?: string } = {}): WordedParts {
  const say = more.temporary ? (target ? "temporary_dice_on" : "temporary_dice") : target ? "dice_after_on" : "dice_after";
  const parts = dieParts(dieSaid(say, { from, dice }), null, target ? [target] : []);
  return more.by ? namedAfter(parts, more.by) : parts;
}

// The attack on a hit's record, as what a roll was made with. A record that
// kept what was used (`used`: a character's weapon by its row, a creature's
// opportunity attack by its action) says it, so its words read as the
// attack's own did. One that kept a name alone is read by who made it: a
// creature's by the action its stat block names, read through the creature
// attack names; a character's or a trap's shown as written, as is every
// record written before `used` was kept. A record is read back from storage,
// so one whose attacker is of no kind known here is shown as written too.
// `swing`: the swing rolled again, where a routine of several attacks kept
// one for each: what the record kept is its own attack's, never another's.
type RecordedAttack = { attacker: { kind: "enemy" | "sheet" | "hazard" }; attack: string; used?: RollUsed; note?: RollNoteId };
const SWUNG: Record<"enemy" | "sheet" | "hazard", (name: string) => RollUsed> = {
  enemy: (name) => actionUsed({ name }),
  sheet: namedUsed,
  hazard: namedUsed,
};
const recordsOwn = (record: RecordedAttack, swing?: { attack?: string } | null) => swing?.attack === undefined || swing.attack === record.attack;
export function recordedUsed(record: RecordedAttack, swing?: { attack?: string } | null): RollUsed {
  if (record.used && recordsOwn(record, swing)) {
    return record.used;
  }
  const by = record.attacker.kind;
  return (Object.hasOwn(SWUNG, by) ? SWUNG[by] : namedUsed)(swing?.attack ?? record.attack);
}

// The engine's note that record kept beside what was used ("opportunity
// attack"), which its name alone said before: none on a record that kept no
// `used`, whose name still says it.
export function recordedNote(record: RecordedAttack, swing?: { attack?: string } | null): RollNoteId | null {
  return record.used && record.note && recordsOwn(record, swing) ? record.note : null;
}

// The d20 of an attack a feature has rolled again: how it is said and the
// attack (dieSaid: "again", or "again_disadvantage" where the new die is
// rolled to keep the lower), the feature after it as it is named, and whom
// the attack is against, joined as an attack's target is ("Bite again, at
// disadvantage (Protection) vs Aria"). `note`: the engine's note the attack
// was rolled under, said before the feature ("Longsword again (opportunity
// attack) (Runic Shield) vs Borin").
export function rolledAgainParts(said: RollDie, feature: string, target: RollTarget, note?: RollNoteId | null): WordedParts {
  const parts = dieParts(said, null, [target]);
  return built({ ...namedAfter(note ? noted(parts, note) : parts, feature), aim: "vs" });
}

// What a site says a source threw (a trap's damage, a fall's, a draught's),
// for the door that rolls it (src/lib/dm/roll-card.ts sourceDamage): how it
// is said, and its dice. `type` is the kind of harm, `at` the number its
// sentence counts, and `from` what its sentence names, as its site says it
// is (trapUsed, spellUsed). The dice are those the door rolls, so they are
// always said.
export type ThrownSaid = RollThrown & { dice: string };
export function thrownSaid(say: Exclude<RollThrownId, "attack">, dice: string, more: { type?: string | null; at?: number; from?: RollUsed | null } = {}): ThrownSaid {
  const type = more.type?.trim();
  return { say, ...(more.from ? { from: more.from } : {}), ...(typeof more.at === "number" ? { at: more.at } : {}), dice, ...(type ? { type } : {}) };
}

// The parts of such a roll: what was thrown, and whom it lands on, each a
// target as an area's are. The tenth version of the words, since no earlier
// reader has these sentences.
export function thrownParts(said: RollThrown, targets: readonly RollTarget[]): WordedParts {
  return built({ thrown: said, targets: [...targets], aim: "on", worded: THROWN_WORDS_VERSION });
}

// A source's attack roll against one target's armour (a trap's dart):
// "Attack vs Aria, AC 16".
export function sourceAttackParts(target: RollTarget, ac: number): WordedParts {
  return built({ thrown: { say: "attack", at: ac }, targets: [target], aim: "vs", worded: THROWN_WORDS_VERSION });
}

// An ability as what a sentence names whole, by its id: the ability a
// creature's check is made with where the check itself is a skill ("Wisdom
// (Perception) check").
export function abilityUsed(ability: Ability): RollUsed {
  return { kind: "ability", key: ability, name: ABILITY_NAMES[ability] ?? ability };
}

// The same save with its roller named in front: a character fighting the
// party, whose save a creature's door hands on to the character's.
export function namedSave(said: SaveSaid): SaveSaid {
  return { ...said, named: true };
}

// The same check with its roller named in front: a character fighting the
// party, whose check a creature's door hands on to the character's.
export function namedCheck(said: CheckSaid): CheckSaid {
  return { ...said, named: true };
}

// A creature's check, said in fields: by its skill or its ability where the
// roll is one (`check`), and always with the creature named in front.
export function foeCheckParts(foe: { id: string; displayName: string; slug?: string }, check: { skill?: string | null; ability?: Ability | null }, said: CheckSaid): WordedParts {
  return saidCheckParts(checkParts(check), said, foeTarget(foe));
}

// A damage type as a note, where a roll says one ("Fireball (fire) on ..."):
// one of the engine's own by its id, and the word a person or the model gave
// where it is not. None where there is no type.
export function damageNote(type: string | null | undefined): RollNote | null {
  const said = type?.trim();
  return said ? (isDamageNote(said) ? { engine: said } : { typed: said }) : null;
}

// A creature's own attack or its damage, by the action its stat block names
// and whom it is against. The name is stored as the stat block has it, with
// no key: a bundled creature's, a content pack's and a homebrew one's are
// read the same way, through the creature attack names
// (src/lib/roll-words.ts). `notes` are said in the order given; a site
// passes one of the engine's own by its id, or none where a condition does
// not hold.
export function actionParts(attack: { name: string }, target: RollTarget, ...notes: SaidNote[]): WordedParts {
  return strikeParts(actionUsed(attack), target, saidNotes(notes));
}

// A creature's own action as what a roll was made with. `carried`: the name
// the roll says it under, where that is more than the attack's own (a beast
// form's "Wolf Bite", a pet's "Rex's Bite"). The key then says which attack
// it is, so its words can put the attack's name into the reader's language
// and leave the creature's as written.
export function actionUsed(attack: { name: string }, carried: string = attack.name): RollUsed {
  return carried === attack.name ? { kind: "action", name: attack.name } : { kind: "action", key: textKey(attack.name), name: carried };
}

// What a creature's hit goes on to deal besides the blow, as a note: its
// damage type where it is one of the engine's own, the word its stat block
// wrote where it is not (a homebrew creature's), and "rider" where it names
// none.
export function riderNote(damageType: string | null | undefined): RollNote {
  const type = damageType?.trim();
  if (!type) {
    return { engine: "rider" };
  }
  return isDamageNote(type) ? { engine: type } : { typed: type };
}

// The same, read off an attack's profile or its record
// (src/lib/dm/attack-logic.ts AttackProfile, attack-record.ts AttackRecord):
// every site of the family words its roll through this, so none hands on
// half of what the profile says. `spell`: the attack is a spell attack,
// whether or not the content knows the spell.
export function swingParts(attack: { weapon: string; base?: string; named?: RollRow }, target: RollTarget, said: { spell?: boolean; note?: RollNoteId } = {}): WordedParts {
  return attackParts({ name: attack.weapon, base: attack.base, row: attack.named, spell: said.spell }, target, said.note);
}

// What that attack is made with, alone: for a roll its hit goes on to make
// (the damage a natural attack's rider deals, src/lib/dm/natural-onhit.ts).
export function swingUsed(attack: { weapon: string; base?: string; named?: RollRow }, spell = false): RollUsed {
  return attackUsed({ name: attack.weapon, base: attack.base, row: attack.named, spell });
}

// The same roll with one more of the engine's own notes on it ("half on a
// miss").
export function noted(parts: WordedParts, note: RollNoteId): WordedParts {
  const notes: RollNote[] = [...(parts.notes ?? []), { engine: note }];
  // A note added with a feature's saves makes the roll the seventh version,
  // as it does where a builder is handed it.
  return built({ ...parts, notes, ...(saysFeatureWords(null, notes) ? { worded: FEATURE_WORDS_VERSION } : {}) });
}

// The same roll with a name after it in brackets, shown as written: the
// feature that made a hit a critical ("Bite: the critical's dice (Runic
// Shield)"), the weapon a feature strikes with ("Whirlwind Slash
// (Longsword)"). The name is a value handed in, never words of the code's:
// the engine's own words after a roll are a note by its id (noted).
export function namedAfter(parts: WordedParts, name: string): WordedParts {
  return built({ ...parts, notes: [...(parts.notes ?? []), { typed: name }] });
}

// Whoever made a hit, as a creature a sentence names: a creature of the
// fight, or a character. A source's hit (a trap's) has no id, and is named
// as it was.
const HITTER: Record<"enemy" | "sheet" | "hazard", NamedTarget["kind"]> = { enemy: "enemy", sheet: "sheet", hazard: "sheet" };
export function hitterTarget(by: { kind: "enemy" | "sheet" | "hazard"; id?: string | null; name: string }): NamedTarget {
  return { kind: HITTER[by.kind], ...(by.id ? { id: by.id } : {}), name: by.name };
}

// A foe as a roll's target: a creature of the fight, or a character fighting
// the party, who is struck as one (src/lib/dm/sheet-foe.ts).
export function foeTarget(foe: { id: string; displayName: string; slug?: string }): NamedTarget {
  return { kind: isSheetFoe(foe) ? "sheet" : "enemy", id: foe.id, name: foe.displayName };
}

// A character as a roll's target.
export function sheetTarget(sheet: { id: string; name: string }): NamedTarget {
  return { kind: "sheet", id: sheet.id, name: sheet.name };
}

// A character's own creature as a roll's target: a pet or a mount, by the
// name it is kept under on its owner's sheet.
export function keptTarget(kind: "pet" | "mount", creature: { name: string }): NamedTarget {
  return { kind, name: creature.name };
}

// Someone of the story as who a check is about, by the name the story's
// roster gives them. No id: to a seat not owed a hidden creature they are
// "someone unseen" where their name is, whole, that creature's, and that
// creature's name inside theirs is replaced as it is in any text
// (src/lib/hidden-names-logic.ts).
export function npcTarget(npc: { name: string }): NamedTarget {
  return { kind: "npc", name: npc.name };
}

// A creature by its name alone, where it has no id to say: one about to be
// put into a fight, or several that roll as one, by the name their kind goes
// under ("Goblin", for three goblins).
export function nameTarget(kind: "sheet" | "enemy", name: string): NamedTarget {
  return { kind, name };
}

// Whatever stands on a square of the board, as a creature a sentence names:
// a character or a creature of the fight by its id, and the GM's own
// furniture (a shopkeeper, a barrel) by the name it was given, which has no
// id and is read as any text is for a hidden creature's name.
const TOKEN_NAMED: Record<"pc" | "enemy" | "npc" | "prop", { kind: NamedTarget["kind"]; byId: boolean }> = {
  pc: { kind: "sheet", byId: true },
  enemy: { kind: "enemy", byId: true },
  npc: { kind: "npc", byId: false },
  prop: { kind: "npc", byId: false },
};
export function tokenTarget(token: { kind: "pc" | "enemy" | "npc" | "prop"; refId: string; name: string }): NamedTarget {
  const { kind, byId } = TOKEN_NAMED[token.kind];
  return { kind, ...(byId ? { id: token.refId } : {}), name: token.name };
}

// An object as a roll's target, by the name a GM gave it. With none it is
// "an object", in the reader's language.
export function objectTarget(name?: string | null): RollTarget {
  return name ? { kind: "object", name } : { kind: "object" };
}

// Whoever a roll lands on where its call names nobody: "the target", in the
// reader's language.
export function unnamedTarget(): RollTarget {
  return { kind: "unnamed" };
}

// A creature the GM keeps off the board, where a roll's own row has always
// called it "someone unseen" for every seat (RollTarget).
export function unseenTarget(): RollTarget {
  return { kind: "unseen" };
}

// ---- What a rule reads back ----

// What a roll was made with. Beside a die's sentence `used` is a second
// thing the sentence names (the score a creature's attack drains, the
// ability an echo saves with) and nothing the roll was made with, so no
// rule reads it back.
const madeWith = (parts: RollParts): RollUsed | undefined => (parts.die ? undefined : parts.used);

// The skill a check was made with, when it is one of these; with no list,
// whichever skill it was.
export function rollSkill(roll: Recorded, among?: readonly string[]): string | null {
  if (roll.parts) {
    const used = madeWith(roll.parts);
    return used?.kind === "skill" && used.key && (!among || among.includes(used.key)) ? used.key : null;
  }
  return sentenceSkill(roll.detail, among ?? SRD_SKILLS.map((skill) => skill.id));
}

// The ability a save or a bare ability check was made with.
export function rollAbility(roll: Recorded, among: readonly Ability[] = ABILITIES): Ability | null {
  if (roll.parts) {
    const used = madeWith(roll.parts);
    return used?.kind === "ability" && among.includes(used.key as Ability) ? (used.key as Ability) : null;
  }
  return sentenceAbility(roll.detail, among);
}

// What a save was against, for the traits keyed to it, when it was told.
export function rollResists(roll: Recorded): string | undefined {
  return roll.parts ? roll.parts.resists : VERSUS.exec(roll.detail)?.[1];
}

// Whether a save was the one a concentrating caster makes to keep the spell.
export function rollKeepsConcentration(roll: Recorded): boolean {
  return roll.parts ? roll.parts.purpose === "concentration" : roll.detail.includes(KEEPS_CONCENTRATION);
}

// Whether a Stealth check was the one a fight's opening rolled for its
// ambush, not one the GM asked for before it.
export function rollDecidesSurprise(roll: Recorded): boolean {
  return roll.parts ? roll.parts.purpose === "surprise" : roll.detail.includes(AMBUSH_STEALTH);
}

// The carried row an attack roll was made with, when it is still carried. A
// pack's rows have no ids, so the row is found by the name it is carried
// under, which the roll stored whole.
export function rollWeaponRow<Row extends { name: string }>(roll: Recorded, carried: readonly Row[]): Row | null {
  if (roll.parts) {
    const used = roll.parts.used;
    return used?.kind === "weapon" ? (carried.find((row) => row.name === used.name) ?? null) : null;
  }
  return carried.find((row) => roll.detail.startsWith(rollAgainst(row.name, ""))) ?? null;
}

// Whether the dice were the player's own.
export function rollPhysical(roll: Recorded): boolean {
  return roll.parts ? roll.parts.physical === true : roll.detail.endsWith(PHYSICAL);
}

// ---- A roll stored before its parts: the sentence, as it was read ----

// The words every site that rolls this save wrote into it.
const KEEPS_CONCENTRATION = "to keep concentration";

// The words an ambush's Stealth is filed under (encounter-open.ts).
const AMBUSH_STEALTH = "lying in wait";

// What follows "vs" to the end of a save's words ("DEX save vs. frightened").
const VERSUS = /\bvs\.? (.+)$/i;

// A skill by its id or its name in the words ("Grapple: athletics",
// "Sleight of Hand to palm the key").
function sentenceSkill(detail: string, among: readonly string[]): string | null {
  const words = textKey(detail);
  return among.find((id) => words.includes(id) || words.includes(textKey(findSkill(id)?.name ?? id))) ?? null;
}

// An ability by its code or its name in the words ("DEX save vs. Fireball",
// a request's bare "dex", "Strength check").
const ABILITY_WORD = new RegExp(`\\b(?:${[...ABILITIES, ...ABILITIES.map((id) => ABILITY_NAMES[id])].join("|")})\\b`, "gi");
function sentenceAbility(detail: string, among: readonly Ability[]): Ability | null {
  for (const [word] of detail.matchAll(ABILITY_WORD)) {
    const key = word.toLowerCase();
    const ability = ABILITIES.find((id) => id === key || ABILITY_NAMES[id].toLowerCase() === key);
    if (ability && among.includes(ability)) {
      return ability;
    }
  }
  return null;
}
