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
//                   looked up as a word: "Log" is no "Journal";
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
//   a note          one of the engine's own (ROLL_NOTES), by its id, so the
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
import { interpolate, type Locale } from "@/lib/i18n/translate";
import { textKey } from "@/lib/language/text-logic";
import type { RollNote, RollParts, RollSave, RollTarget, RollUsed, WordedParts } from "@/lib/roll-parts";

// The shape of a translator, as the pure sentence builders take it.
export type RollTranslator = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: "en" | "fr" | "es" };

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

// The fields a roll's words are made from, and no others: rollWords cannot
// read a field that is not listed here, and a waiting card is sent exactly
// these (wordParts), so a card and its landed roll are worded from the same.
const WORD_FIELDS = ["used", "targets", "aim", "notes", "save", "physical", "worded"] as const;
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
} as const;
export type RollNoteId = keyof typeof ROLL_NOTES;

// Whether a note is one the second version of the words did not have, so a
// roll that says it is made in the third (src/lib/roll-parts.ts).
export function isLaterNote(note: RollNote): boolean {
  return "engine" in note && Object.hasOwn(LATER_NOTES, note.engine);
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
  death: "death save",
} as const;

export const SAVE_WORDS = { ...CAST_SAVES, ...LATER_SAVES } as const;
export type RollSaveId = keyof typeof SAVE_WORDS;

// Whether a save is said in a way the third version of the words did not
// have, so it is made in the fourth (src/lib/roll-parts.ts forcedSaveParts).
export function isLaterSave(save: { say: string; from?: unknown; of?: unknown }): boolean {
  return Object.hasOwn(LATER_SAVES, save.say) || (Boolean(save.of) && !save.from);
}

// The conditions the engine itself enforces (src/lib/bestiary/kit.ts
// CONDITIONS, which scripts/test-roll-words.mjs holds this list to), each a
// word of the dictionaries: what a save ends or keeps off is one of these by
// its id, or a name a person or the model gave, shown as written. Written
// out here so this module stays light enough for a client component.
export const ROLL_CONDITIONS = ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"] as const;

// What forces a save, where it is someone's: "Goblin's Web".
const OWNED_WORDS = "{owner}'s {thing}";

// A save whose sentence names who rolls it in front: "Goblin: DEX save
// against Fireball". The card names a character's roller in front of itself
// already; a creature's save names it here alone.
const ROLLER_WORDS = "{who}: {words}";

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

// The names table of each kind of thing that has a content key.
const KEY_TABLES: Partial<Record<RollUsed["kind"], FrNamesTable>> = { weapon: "weapons", spell: "spells" };

// The names tables a creature's own action is looked up in, by its name, in
// this order (issue #1121): the creature attack names, then the weapons and
// the spells, which the reader of a sentence already tried for it
// (src/lib/roll-labels.ts localizeRollWhat). The interface's dictionary is
// not among them: a unicorn's "Horn" is no "Cor".
const ACTION_TABLES: readonly FrNamesTable[] = ["actions", "weapons", "spells"];

const ENGLISH: RollTranslator = Object.assign((key: string, vars?: Record<string, string | number>) => interpolate(key, vars), { locale: "en" as const });

// Whether these parts make a roll's words, in a version this build knows.
export function makesWords(parts: RollParts | null | undefined): parts is WordedParts {
  return parts?.worded === WORDS_VERSION || parts?.worded === ACTION_WORDS_VERSION || parts?.worded === CAST_WORDS_VERSION || parts?.worded === SAVE_WORDS_VERSION;
}

// What was used, in the reader's language: its row's name where its key says
// which row it is and it is carried under that name, else as written.
function usedWords(t: RollTranslator, used: RollUsed): string {
  const table = KEY_TABLES[used.kind];
  const locale = t.locale ?? "en";
  if (locale === "en") {
    return used.name;
  }
  if (used.kind === "action") {
    return actionWords(used, locale);
  }
  if (used.kind === "effect") {
    // The engine's own name, by its id: a word of the dictionaries. An id
    // this build does not know reads as it was stored.
    return used.key && Object.hasOwn(ROLL_EFFECTS, used.key) ? t(ROLL_EFFECTS[used.key as RollEffectId]) : used.name;
  }
  if (used.kind === "condition") {
    // One of the engine's own, by its id, where it is named by that word
    // alone: "poisoned" is, and "poisoned (1 hour)" is shown as written.
    return used.key && textKey(used.name) === used.key && (ROLL_CONDITIONS as readonly string[]).includes(used.key) ? t(used.key) : used.name;
  }
  if (!table || !used.key || textKey(used.name) !== used.key) {
    return used.name;
  }
  return contentName(table, used.name, locale);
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

function targetWords(t: RollTranslator, target: RollTarget): string {
  if (target.kind === "unseen") {
    return t(UNSEEN_NAME);
  }
  return target.kind === "object" ? (target.name ?? t("an object")) : target.name;
}

// The words of a roll, from its parts: "Longsword (opportunity attack) vs
// Goblin (physical)". Who made the roll is not among them: the roller goes
// in front of the card (src/lib/roll-labels.ts).
export function rollWords(t: RollTranslator, parts: RollWordParts): string {
  if (parts.save) {
    return saveWords(t, parts, parts.save);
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

// The words of a saving throw: "Goblin: DEX save against Fireball (hurt)".
// What forces it is said as anything a roll was made with is: a spell by its
// key, the engine's own name for what nobody named by its id, any other name
// as written.
function saveWords(t: RollTranslator, parts: RollWordParts, save: RollSave): string {
  const code = parts.used?.kind === "ability" && parts.used.key ? parts.used.key.toUpperCase() : "";
  const thing = save.from ? usedWords(t, save.from) : "";
  // A creature named alone is the source itself: "to stay on Warhorse".
  const owner = save.of ? targetWords(t, save.of) : "";
  const source = save.of ? (save.from ? t(OWNED_WORDS, { owner, thing }) : owner) : thing;
  // An id this build does not know (a row a newer server stored) is said as
  // the plainest of them.
  const sentence = Object.hasOwn(SAVE_WORDS, save.say) ? SAVE_WORDS[save.say] : SAVE_WORDS.against;
  const words = t(sentence, { ability: code ? t(code) : "", source });
  const who = save.who ? (save.who.kind === "unseen" ? opening(targetWords(t, save.who)) : targetWords(t, save.who)) : "";
  const said = who ? t(ROLLER_WORDS, { who, words }) : words;
  return [said, ...(parts.notes ?? []).map((note) => `(${noteWords(t, note)})`), parts.physical ? `(${t(PHYSICAL_WORD, { context: DICE_CONTEXT })})` : ""].filter(Boolean).join(" ");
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

const nameOnly = (target: RollTarget): RollTarget => (target.kind === "object" || target.kind === "unseen" ? target : { kind: target.kind, name: target.name });
// A save's words name who rolls it and whose effect it is against: by name
// only too, on a waiting card.
const saveNamesOnly = (save: RollSave): RollSave => ({ ...save, ...(save.who ? { who: nameOnly(save.who) } : {}), ...(save.of ? { of: nameOnly(save.of) } : {}) });

// What a roll card waiting on its player's dice is sent of its parts: the
// fields that make its words, so the card reads in the player's language.
// What a rule reads back (a save's purpose, what it resists) stays on the
// server until the roll lands, and so does a target's id: the words need
// only its name, which the card's sentence already says. Undefined for a
// card whose site still writes its sentence.
export function wordParts(parts: RollParts | null | undefined): RollWordParts | undefined {
  if (!makesWords(parts)) {
    return undefined;
  }
  const sent: Record<string, unknown> = {};
  for (const field of WORD_FIELDS) {
    if (parts[field] !== undefined) {
      sent[field] = field === "targets" ? (parts.targets ?? []).map(nameOnly) : field === "save" ? saveNamesOnly(parts.save as RollSave) : parts[field];
    }
  }
  return sent as RollWordParts;
}
