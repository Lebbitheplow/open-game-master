// Why a sheet changed, under its row in the campaign's log, in the reader's
// language (issue #1499): "dropped to 0 HP", "Bless cast by Kara", "Undid
// heal (...)". The engine writes each reason in English where the change is
// made, because the model reads the same trail; the log maps it here as it
// shows it (EventLog.tsx, Moments.tsx).
//
// A reason may also be typed, by the GM or by the model, and a typed one is
// never read as the engine's. So a reason is read whole or not at all, from
// the surest sentence to the widest:
//   1. sentences with no name in them;
//   2. sentences whose own words say they are the engine's. Their names have
//      to look like names: "swallowed by Giant Toad" is read, "swallowed by
//      the dark" is somebody's sentence;
//   3. a name alone ("Second Wind"), when a table knows it;
//   4. sentences that are little more than a name ("Rage ends", "Bless on
//      Bram"), and last "Goblin 1's Scimitar", on the same condition.
// Anything else stays as written.
//
// scripts/test-audit-lines.mjs checks each sentence against the engine's
// source. Pure and database-free: the browser loads it.
import { conditionWord } from "@/lib/battlemap/hand-display";
import { contentName, type FrNamesTable } from "@/lib/content/names";
import { DAMAGE_TYPES, damageTypeWord } from "@/lib/dm/damage-logic";
import { chronicleLine } from "@/lib/i18n/chronicle-lines";
import { FIGHT_PHRASES } from "@/lib/i18n/fight-lines";
import { frTables, nameTables } from "@/lib/i18n/fr-tables";
import { compileLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { LineT } from "@/lib/i18n/line-readers";
import { hasPlural, type Locale } from "@/lib/i18n/translate";
import { textKey } from "@/lib/language/text-logic";
import { pluralOf } from "@/lib/messages-logic";
import { coinLabel } from "@/lib/srd/currency";
import { weaponNamed } from "@/lib/srd/weapons";

// ---- 1. sentences with no name in them ----

export const AUDIT_EXACT: readonly EngineLine[] = [
  // death.ts, exhaustion-death.ts, level-up-tracks.ts, sheet-foe-damage.ts, mt-fb-rage-death.ts
  "healed while dying",
  "damage while dying",
  "automatic death save",
  "natural 20 death save",
  "massive damage",
  "massive damage at 0 HP",
  "knocked out",
  "dropped to 0 HP, Witnessed",
  "stable, and the hours have passed",
  "died of exhaustion",
  "died of their doom",
  "the doom upon them",
  "killed outright",
  "Death Ward turned a death aside",
  "their rage ended at 0 hit points",
  "failed death saving throws, held off until their rage ended",
  // afflictions.ts, hit-disease.ts, mummy-rot.ts, supplies.ts
  "the affliction ended",
  "the affliction's toll",
  "the blow shook them",
  "sewer plague eased after a long rest",
  "cackle fever's mad laughter",
  "the disease's daily save failed",
  "mummy rot",
  "mummy rot took hold",
  "a day short of food or water",
  "a day's food and water from the pack",
  // condition-tick.ts, turn-end.ts, pet-conditions.ts, db/clock.ts
  "no longer prone as time passed",
  "a hold that lasted until a turn ended with the fight",
  "a hold that lasted until their turn ended",
  "a hold that lasted until a turn's end ended",
  "a hold on their pet that lasted until a turn ended",
  { says: "a hold on their pet that lasted until a turn's end", shows: "a hold on their pet that lasted until a turn ended" },
  "a turn that holds their conditions began",
  "time counted down on their conditions",
  "time counted down on their pet's conditions",
  "their rage was fed this turn",
  "their turn passed with no attack made and no damage taken",
  "the fight ended with no foe left to strike",
  "Survivor, as their turn starts",
  "the Wild Shape's hours ran out",
  // concentration-clock.ts, concentration-upkeep.ts, readied-spell.ts, spell-riders.ts, story-saves.ts, spell-aura.ts
  "the spell's duration ran out",
  "the spell ran its course",
  "the readied spell was never released",
  "the readied spell was released",
  "the readied spell is gone",
  "the storm broke it",
  "nobody is held by it",
  "a save broke the hold as their turn started",
  // aoe-characters.ts, aoe-damage.ts, hazard-tools.ts, drops.ts, world-tools.ts
  "area effect",
  "the effect",
  "the fall",
  "the pit",
  "the chasm",
  "a trap",
  "suffocation",
  "drowning",
  "frigid water",
  "the hazard",
  "forced march",
  "hours in the bitter cold",
  "hours in the heat",
  "the night aboard",
  "the night's camp",
  "treasure",
  "downtime",
  "the days waited out",
  // rests, items, crafting
  "long rest",
  "short rest",
  "Hit dice the player named",
  "The rest the story told",
  "charges regained at dawn",
  "the GM's award",
  "finished crafting it",
  "finished crafting it from its recipe",
  "finished by downtime",
  "250 days of training",
  "a healer's kit",
  "Healer: a healer's kit",
  "alchemist's fire",
  "laid by the GM",
  "taken off by the GM",
  "encounter victory",
  "Paid in the story",
  "Handed over in the story",
  "Given away in the story",
  "Gained in the story",
  "Taken in the story",
  // features and spells whose reason says more than their name
  "Arcane Deflection: only cantrips until the end of their next turn",
  "an Arcane Abeyance bead's hour ran out",
  "a feature, as their turn starts",
  "a feature's healing",
  "a luck point",
  "Emboldening Bond's d4",
  "a creature reduced to 0 hit points",
  "rolled initiative",
  "declared before the attack",
  "spent on a roll",
  "the deity intervened",
  "the use waits for its spell",
  "Limited Wish: the spell is named",
  "Mounted Combatant: attacks at the mount",
  "War Caster: the weapon again",
  "War Caster: the opportunity attack",
  "Cosmic Omen (Weal)",
  "Cosmic Omen (Woe)",
  "Faithful Summons, as the druid falls",
  "Frenzy: the rage ended",
  "ended their rage",
  "Self-Repair Protocol, as the turn starts",
  "Self-Repair Protocol, as the rigger's turn starts",
  "Reality Rend spent on the cast",
  "Rose Thorn Oath: the pact blade's thorns",
  "General Strike: a use spent",
  "Overcharge backlash",
  "Full Throttle ends",
  "Wild Surge: shadowy tendrils",
  "Wild Surge: +1 AC",
  "Wild Surge: Controlled Surge's two rolls",
  "the wild surge that warded them ended",
  "the performance ended early",
  "out of the performance's hearing",
  "ended their performance",
  "a new performance began",
  "the performer was incapacitated",
  "moved or acted: the camouflage is lost",
  "Cleansing Touch ended the spell",
  "Pact of the Blade: the weapon dismissed",
  "Pact of the Blade: the bond broken",
  "Pact of the Blade: a magic weapon bonded",
  "Pact of the Blade: the pact weapon created",
  "Pact of the Tome: a new Book of Shadows",
  "Deflect Missiles: a ki point to throw it back",
  "Cutting Words: a Bardic Inspiration die",
  "Searing Vengeance, instead of a death save",
  "Searing Vengeance: stands up",
  "Spirit Projection in Form of Dread: once a turn",
  "a save against the violet ray",
  "the violet ray",
  "Acid Arrow's acid",
  // swallow.ts
  "the damage dealt it from inside as its turn began counts for its own turn",
  "the turn's count of damage from inside starts again",
  // sheet-audit-logic.ts, inside the undo's warning
  "no reason given",
];

// ---- 2. sentences the engine's own words fix ----

// These carry a player's login, a trigger in somebody's words or another
// reason, which may be anything: the words around it are enough.
export const AUDIT_OPEN: readonly EngineLine[] = [
  "Short rest: hit dice spent by {who}",
  "chapter {n} milestone",
  "act {n} milestone",
  "Corrected by {who}",
  "Adjusted by {who}",
  "opportunity attack from {who}",
  "readied: {text}",
  "{spell} will not be prepared. ({who})",
  "{spell} is no longer prepared. Preparing it again takes a long rest. ({who})",
  "{spell} will be prepared after the next long rest. ({who})",
  // sheet-undo.ts: the kind is the change's raw id, which is nobody's word.
  { says: "Undid {kind} ({cause})", shows: "Undid a change: {cause}" },
  { says: "Undid {kind}", shows: "Undid a change" },
  "A later change to {name} ({cause}) also changed their {fields}.",
  // mutations.ts: a component granted with no worth takes the SRD's price
  { says: "(worth {price}: the SRD price of the component of {spells})", shows: "worth {price}, the SRD price of the component of {spells}" },
  {
    says: "{cause} (worth {price}: the SRD price of the component of {spells})",
    shows: "{cause} (worth {price}, the SRD price of the component of {spells})",
  },
  "Inspiration spent on {roll}",
  "Foretold {n} used on {roll}",
  "{cause} ({ability} save succeeded)",
  "{cause} ({ability} save failed)",
  "{cause} (out of air)",
];

export const AUDIT_SENTENCES: readonly EngineLine[] = [
  ...FIGHT_PHRASES.cause,
  // concentration.ts, concentration-clock.ts, long-casting.ts, witch-bolt.ts, zone-cast.ts
  "casting {spell}",
  "time passed on {spell}",
  "{spell} has run its course",
  "{spell} was cast again",
  "{spell} was dispelled",
  "{spell} ended: {name} is out of its range",
  "{spell} ended: {name} has total cover",
  "readied {spell}",
  "the casting of {spell} is complete",
  "the casting of {spell} could not be paid from {item}",
  "the casting of {spell} has no ring to come from",
  // spells and what they do
  "{spell} cast by {name}",
  "{spell} cast from {item}",
  "{spell} stored in {item}",
  "{spell} held in a bead by Arcane Abeyance",
  "{spell} neutralizes a poison",
  "{spell} holds the temporary hit points it gave",
  "{spell}: {hp} temporary hit points",
  "{spell}: half the necrotic damage dealt",
  "{spell}: the mind recoils",
  "saved against {spell}",
  "Death Ward turned {spell} aside",
  "Warding Bond with {name}",
  "Blink: {n}",
  "Prismatic Spray's {color} ray",
  "fell {feet} feet into a fissure ({spell})",
  "an effect raised the hit point maximum by {hp}",
  "an effect lowered the hit point maximum by {hp}",
  // condition-tick.ts, turn-end.ts, enemy-hit.ts, cast-at-player.ts, legendary-play.ts
  "no longer {conditions} as the fight ends",
  "no longer {conditions} as their turn starts",
  "no longer {conditions} as the turn ends",
  "no longer {conditions} as time passed",
  "{conditions} ended with the rage",
  "{condition} lasts until the start of their next turn",
  "{condition} lasts until the end of their next turn",
  "{condition} lasts until the start of {name}'s next turn",
  "{condition} lasts until the end of {name}'s next turn",
  "{feature} eased after a long rest",
  // features
  "{feature}, as their turn starts",
  { says: "{feature}, as the turn starts", shows: "{feature}, as their turn starts" },
  "{feature} (reaction)",
  "{feature}: a use spent",
  "{feature}: a level {level} slot",
  "{feature}: a Hit Die spent",
  "{feature}: the Bardic Inspiration die spent",
  "{feature}: exhaustion",
  "{feature}: the save succeeds",
  "{feature}: the save stands",
  "{feature}: made before the save",
  "{feature}: the reroll succeeds",
  "{feature}: concentration kept",
  "{feature}: the blow corrected",
  "{feature}: the Warding Bond's share of a blow undone",
  "{feature}: the bite's healing",
  "{feature}: {name} resists the damage",
  "{feature}: resistance to {type} until the next turn",
  "{feature}: {condition} until the next turn",
  "{feature}: may move with their reaction",
  "{feature}: the move is taken",
  "{feature}: {name} lays the ward anew",
  "{feature}: warded by {name}",
  "{feature}: {dice} spent off a blow",
  "{feature}: {spell} rolled again",
  "{feature}: {spell} rolled again, and the new roll stands",
  "{feature}: {item} never left the hand",
  "Arcane Abeyance: {spell} cast into a bead",
  "Spirit Session: learns {spell}",
  "War Caster: opportunity attacks cast {spell}",
  "Manifest Mind casting: {spell}",
  "Form of the Beast: the {weapon} grown for this rage",
  "Wild Surge: effect {n}",
  "Starry Form: Chalice ({name})",
  "Spirit Totem: Unicorn ({name})",
  "Hand of Ultimate Mercy on {name}",
  "Hand of Ultimate Mercy by {name}",
  "Infuse Item: {infusion} in {item}",
  "Spell-Storing Item: {spell} in {item}",
  "Spirit Projection in Form of Dread: half of {damage} necrotic damage dealt",
  "the spirit's turn ended inside {name}",
  "their echo is gone: it was destroyed or dismissed",
  "their echo is gone: dismissed",
  "their echo is gone: {name} is incapacitated",
  "their echo is gone: it ended {name}'s turn more than {feet} feet from them",
  "their echo is gone: {name}'s {weapon} destroyed it",
  { says: "their spellbook mind is gone: it was more than {feet} feet from them", shows: "their spellbook mind is gone: more than {feet} feet from them" },
  { says: "their spellbook mind is gone: it went more than {feet} feet from them", shows: "their spellbook mind is gone: more than {feet} feet from them" },
  // items
  "{item} studied: {ability} {was} to {now}, and its maximum with it",
  "{item} put out in the light",
  "{item} lit in the dark",
  "{item} used again before a long rest: failed the DC {dc} {ability} save",
  "{item}: {spell} was not cast, so what it spent comes back",
  "{item}: used up",
  "{item}: ablaze",
  "{item}: put out",
  "{item}: {charges}",
  "growth from slay",
  "growth from charge",
  "growth from rest",
  "growth from level",
  "{name} lets go as they fall unconscious",
  "{name} drops {items} as they fall unconscious",
  "{items} gathered up after the fight",
  "{item} went missing",
  "{item} went missing in the night",
  "took {item} from {name}",
  "Dropped {item}",
  "Threw {item}",
  "Picked up {item}",
  "Put on {item}",
  "Took off {item}",
  "Used {item}",
  "Set a {item}",
  "Handed {item} to {name}",
  "Received {item} from {name}",
  "Bought at {place}",
  "Sold at {place}",
  "Unlocked the manacles on {name}",
  "Manacles put on by {name}",
  "Put manacles on {name}",
  "Picked the manacles off {name}",
  "the rod is attuned to the {place} by its first Plane Shift",
  "studied the teleportation circle at {place}",
  "{place} is {name}'s sanctuary",
  // money (lifestyle.ts, realm-travel.ts)
  "{price} for {count} day of a {lifestyle} lifestyle",
  "{price} for {count} days of a {lifestyle} lifestyle",
  "{price} for raw materials for {item}",
  "{price} for training in {subject}",
  "{price} for research into {text}",
  "{price} for passage to {place}",
  "encounter ended: enemies_fled",
  "encounter ended: truce",
  "encounter ended: party_fled",
  // the saddle, the belly of a beast
  "knocked prone on {mount}",
  "fell from {mount}",
  "fell with {mount}",
  "thrown from {mount}",
  "pushed from {mount}",
  "thrown by {name}",
  "{name} thrown into them",
  "swallowed by {name}",
  "the grapple ends as {name} swallows {other}",
  "{name} lets go, swallowed by {other}",
  "still held: the bite that swallowed {name} now misses",
  "{damage} damage dealt {name} from inside on its own turn",
  "{damage} damage dealt {name} from inside this turn",
  "regurgitated by {name}",
  "{name} dies around them",
  "left behind as {name} goes",
  "left behind as {name} flees",
  "left behind as {name} is taken out of the fight",
  "left behind as {name} vanishes from this plane",
  "out of {name} as the fight ends",
  "climbs out of {name}'s corpse",
  // a creature's attack, with what the engine adds to its name
  "{who}'s {weapon}, turned by {cause}",
  "{who}'s {weapon} at {name}'s body",
  { says: "{who}'s {weapon} (rider)", shows: "{who}'s {weapon}" },
  "{who}'s {weapon} ({type})",
];

// ---- 4. sentences that are little more than a name ----

// Read only when a table knows every spell, feature, item and condition in
// them; what stands beside one has to look like a name.
export const AUDIT_WIDE: readonly EngineLine[] = [
  { says: "{feature} for {name}", shows: "{feature}, for {name}" },
  "{feature} by {name}",
  "{feature} on {name}",
  "{feature} ends",
  { says: "{feature} ({name})", shows: "{name} ({feature})" },
  "{feature}: {line}",
  "{spell} (free cast)",
  "{spell} missed",
  "{spell} cast",
  "{spell} reaction",
  "lost in {spell}",
  "entering {spell}",
  "moving through {spell}",
  "{item} lit",
  "{item} put out",
  "{items} burned out",
  "{price} for {item}",
  "no longer {conditions}",
  "{who}'s {weapon}",
];

// Features the engine names itself and no name table carries, each its own
// key in the catalogs.
export const AUDIT_FEATURES: readonly string[] = [
  "Arcane Abeyance",
  "Bastion of Law",
  "Boundless Reserves",
  "Brace",
  "Chronal Shift",
  "Cloud Rune",
  "Cosmic Omen",
  "Destructive Wrath",
  "Dwarven Fortitude",
  "Garden of Grief",
  "Grappling Strike",
  "Guardian Spirit",
  "Healer",
  "Homing Strikes",
  "Infuse Item",
  "Inspired Ingenuity",
  "Ioun Stone of Regeneration",
  "Mantle of Inspiration",
  "Orcish Fury",
  "Parry",
  "Preserve Life",
  "Psi-Bolstered Knack",
  "Rallying Cry",
  "Restore Balance",
  "Riposte",
  "Saving Face",
  "Searing Vengeance",
  "Self-Repair Protocol",
  "Sorcerous Vigor",
  "Storm Aura",
  "Tainted Blood",
  "Take the Blow",
  "Talking Cure",
  "The Right Tool for the Job",
  "Touch of Death",
  "Wild Surge",
];
const OWN_FEATURES: ReadonlyMap<string, string> = new Map(AUDIT_FEATURES.map((name) => [textKey(name), name]));

// ---- names ----

// The class features and species traits of a language by name alone: the
// tables key them by class ("rogue:stroke-of-luck"), which a reason does not
// say. Every class that has a feature of one name prints it alike.
const featureIndex = new WeakMap<object, Map<string, string>>();

function featuresOf(locale: Locale): Map<string, string> {
  const fr = locale === "fr" ? frTables() : null;
  const store = fr ?? nameTables(locale);
  if (!store) return new Map();
  let index = featureIndex.get(store);
  if (!index) {
    const sources = fr ? [fr.names, fr.translated] : [nameTables(locale) ?? {}];
    const rows = sources.flatMap((tables) => [tables.classFeatures, tables.speciesTraits]).flatMap((table) => Object.entries(table ?? {}));
    index = new Map();
    const put = (key: string, label: string) => {
      if (!index!.has(key)) index!.set(key, label);
    };
    const named = rows.map(([key, label]) => [key.slice(key.indexOf(":") + 1), label] as const);
    for (const [key, label] of named) put(key, label);
    // "Pact Boon: Pact of the Blade" is told as "Pact of the Blade", and
    // "Bardic Inspiration (d6)" without its die.
    for (const [key, label] of named) put(key.replace(/^(?:pact-boon|invocation)-/, "").replace(/-d\d+$/, ""), label);
    featureIndex.set(store, index);
  }
  return index;
}

const featureKey = (name: string) => textKey(name).replace(/['’,.;:!?()[\]"]/g, "").replace(/[^a-z0-9]+/g, "-");

const CHANNELED = /^(Channel Divinity): (.+)$/i;

// A feature's name in the reader's language, or null when nothing knows it.
function featureName(name: string, t: LineT, locale: Locale): string | null {
  const own = OWN_FEATURES.get(textKey(name));
  if (own) return t(own);
  const found = featuresOf(locale).get(featureKey(name));
  if (found) return found;
  const [, channel, option] = CHANNELED.exec(name) ?? [];
  const [lead, line] = option ? [featureName(channel, t, locale), featureName(option, t, locale)] : [];
  return lead && line ? t("{feature}: {line}", { feature: lead, line }) : null;
}

type Table = FrNamesTable | "items" | "features";

// A table answers a name it lacks with that name. Asked in capitals, which its
// keys ignore, a name spelled alike in both languages ("Trident") is still
// told from one it does not have.
function tableName(table: FrNamesTable | "items", name: string, locale: Locale): string | null {
  const asked = name.toUpperCase();
  const print = contentName(table, asked, locale);
  return print === asked ? null : print;
}

function known(name: string, order: readonly Table[], t: LineT, locale: Locale): string | null {
  for (const table of order) {
    const print = table === "features" ? featureName(name, t, locale) : tableName(table, name, locale);
    if (print !== null) return print;
  }
  // A language with no names of its own, or a weapon its tables leave out:
  // the rulebook's weapon is one still, under its English name.
  return order === TABLES.weapon && !OPENS_SMALL.test(name) && weaponNamed(name) ? name : null;
}

const ANY: readonly Table[] = ["features", "spells", "items", "feats", "hazards"];
const TABLES: Readonly<Record<string, readonly Table[]>> = {
  spell: ["spells", "features", "items", "hazards"],
  feature: ANY,
  item: ["items", "features", "spells", "hazards"],
  weapon: ["items", "actions", "spells", "features"],
};

function conditionName(name: string, t: LineT, locale: Locale): string | null {
  const print = conditionWord(name, t, locale);
  return print !== name ? print : tableName("conditions", name, locale);
}

// What a creature, a place or a thing is called, against what a person would
// write in its place: it does not open on a small letter ("the cliff", "a
// friend"), and no small word of English prose stands in it. "Goblin 1",
// "Loup géant", "Ludwig von Harm" and "Potion of Healing" all pass.
const PROSE = /(?:^|\s)(?:as|at|and|are|because|but|by|for|from|he|her|his|into|is|its|off|she|so|that|their|then|they|to|was|were|when|while|who|with)(?=\s|$)/;
const OPENS_SMALL = /^\p{Ll}/u;
const looksNamed = (value: string) =>
  !OPENS_SMALL.test(value) && !PROSE.test(value) && !/[!?;\n]|[.:,](?=\s)/.test(value.replace(/(?<=(?<!\p{L})\p{Lu}\p{L}{0,2})\.(?=\s)/gu, "")) && value.split(/\s+/).length <= 8;

// The engine's own words where it has no name to give, and what Form of the
// Beast grows (mt-fb-beast.ts), which it writes in small letters.
const STAND_INS = new Set(["the captors", "its holder", "what swallowed them", "healing", "this character", "bite", "claws", "tail"]);

// A possessive's holder may be a creature the GM named in small letters
// ("goblin 1's Scimitar"), but not a thing somebody describes ("the clerk",
// "The old man"). "The Grey Agent" is a name.
const DESCRIBED = /^(?:(?:the|an?|his|her|their|its|my|your|our|this|that|some)\s|(?:The|An?|His|Her|Their|Its|My|Your|Our|This|That|Some)\s(?!\p{Lu}))/u;

// ---- slots ----

const NUMBER = "-?\\d+";
const LINE = "[^\\n]+?";
const CONDITIONS = "[^.\\n!?;]+?";
const SHAPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["count", "damage", "dc", "feet", "hp", "level", "now", "was"].map((slot) => [slot, NUMBER])),
  n: "[IVXLCDM\\d]+",
  ability: "[A-Z]{3}|[A-Z][a-z]+",
  charges: "\\d+ (?:charge|minute|use|card)s?",
  color: "red|orange|yellow|green|blue|indigo|violet",
  condition: CONDITIONS,
  conditions: CONDITIONS,
  dice: "\\d+d\\d+",
  fields: "[^().]+",
  // "death_state": a raw id, never a word a person would write there.
  kind: "[a-z]+(?:_[a-z]+)+|attune|concentration|exhaustion|gear|heal|item|purchase|reaction|stabilize|supplies|trade|training|undo",
  lifestyle: "[a-z]+",
  price: "[\\d,.]+ [gsc]p(?: \\d+ [sc]p)*",
  type: DAMAGE_TYPES.join("|"),
};
// Slots whose shape, or the reading of what they hold, is check enough.
const FREE = new Set([...Object.keys(SHAPES).filter((slot) => !slot.startsWith("condition")), "cause", "text", "subject"]);

const CONDITION_LIST = / or | and /;

function fits(slot: string, value: string, wide: boolean, t: LineT, locale: Locale): boolean {
  if (FREE.has(slot)) return true;
  switch (slot) {
    case "condition":
    case "conditions":
      return !wide || value.split(CONDITION_LIST).every((name) => conditionName(name, t, locale) !== null);
    case "items":
      return itemsOf(value, t, locale).every((name) => known(name, TABLES.item, t, locale) !== null || (!wide && looksNamed(name)));
    case "spell":
    case "feature":
    case "item":
    case "weapon":
      // An answered blow's note carries its feature's key, in small letters.
      return known(value, TABLES[slot], t, locale) !== null || (!wide && (looksNamed(value) || STAND_INS.has(value)));
    case "who":
      return !DESCRIBED.test(value) && !/[.:!?;,](?=\s)/.test(value);
    default:
      return STAND_INS.has(value) || looksNamed(value);
  }
}

// "Torch, Lantern" and "Shield and Longsword"; an item whose own name has a
// comma or an "and" in it is one item.
function itemsOf(value: string, t: LineT, locale: Locale): string[] {
  return known(value, TABLES.item, t, locale) !== null ? [value] : value.split(/, | and /);
}

const listed = (value: string, names: string[], t: LineT) => names.join(value.includes(" and ") && names.length > 1 ? t(" and ") : ", ");

function chargeWords(value: string, t: LineT): string {
  const [count, unit] = value.split(" ");
  const one = `{count} ${unit.replace(/s$/, "")}`;
  return hasPlural(t.locale!, one, `${one}s`) ? pluralOf(t)(one, `${one}s`, { count: Number(count) }) : value;
}

function shown(slot: string, value: string, t: LineT, locale: Locale): string {
  switch (slot) {
    case "cause":
      return auditLine(t, value);
    case "line":
      return known(value, ANY, t, locale) ?? value;
    case "spell":
    case "feature":
    case "item":
    case "weapon":
      return STAND_INS.has(value) ? t(value) : (known(value, TABLES[slot], t, locale) ?? value);
    case "spells":
      return value.split(", ").map((name) => contentName("spells", name, locale)).join(", ");
    case "items":
      return listed(value, itemsOf(value, t, locale).map((name) => known(name, TABLES.item, t, locale) ?? name), t);
    case "condition":
      return conditionName(value, t, locale) ?? value;
    case "conditions":
      return value
        .split(/( or | and )/)
        .map((part, index) => (index % 2 ? t(part) : (conditionName(part, t, locale) ?? part)))
        .join("");
    case "subject":
      return known(value, ["items"], t, locale) ?? value;
    case "type":
      return damageTypeWord(value, locale);
    case "color":
      return t(value, { context: "roll.note" });
    case "fields":
      return value.split(", ").map((field) => t(field)).join(", ");
    case "charges":
      return chargeWords(value, t);
    case "price":
      return value.replace(/(?<=\d )(gp|sp|cp)\b/g, (code) => coinLabel(code as "gp", locale));
    case "ability":
    case "lifestyle":
      return t(value);
    default:
      return STAND_INS.has(value) ? t(value) : value;
  }
}

// ---- reading a reason ----

type Row = { line: CompiledLine; open: boolean; wide: boolean };
let compiled: { sure: readonly Row[]; wide: readonly Row[] } | null = null;

function tables() {
  const rows = (lines: readonly EngineLine[], open: boolean, wide: boolean): Row[] =>
    lines.map((line) => ({ line: compileLine(line, SHAPES, LINE), open, wide }));
  compiled ??= {
    sure: [...rows(AUDIT_EXACT, true, false), ...rows(AUDIT_OPEN, true, false), ...rows(AUDIT_SENTENCES, false, false)],
    wide: rows(AUDIT_WIDE, false, true),
  };
  return compiled;
}

function readRows(rows: readonly Row[], reason: string, t: LineT, locale: Locale): string | null {
  for (const { line, open, wide } of rows) {
    const found = reason.includes(line.needs) ? line.re.exec(reason) : null;
    if (!found) continue;
    const slots = Object.entries(found.groups ?? {});
    if (!open && !slots.every(([slot, value]) => fits(slot, value, wide, t, locale))) continue;
    const vars = Object.fromEntries(slots.map(([slot, value]) => [slot, shown(slot, value, t, locale)]));
    return line.shows.map((key) => t(key, vars)).join(" ");
  }
  return null;
}

// Why a sheet changed, in the reader's language; a reason nothing here knows
// is shown as it was written.
export function auditLine(t: LineT, reason: string): string {
  const locale = t.locale ?? "en";
  if (locale === "en" || !reason) return reason;
  const { sure, wide } = tables();
  const read = readRows(sure, reason, t, locale);
  if (read !== null) return read;
  // A trade's and the party stash's sentences are the chronicle's too.
  const told = chronicleLine(t, reason);
  if (told !== reason) return told;
  const name = OPENS_SMALL.test(reason) ? null : known(reason, ANY, t, locale);
  return name ?? readRows(wide, reason, t, locale) ?? reason;
}
