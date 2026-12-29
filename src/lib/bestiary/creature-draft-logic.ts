import { applyRecipe, atItsRating, payInToughness, ROLE_IDS, type RoleId } from "@/lib/bestiary/adjust-logic";
import { CR_TABLE, crRowIndex, deriveCr, expectedFor } from "@/lib/bestiary/derive-cr";
import { CREATURE_TYPES, type CreatureType } from "@/lib/bestiary/creature-type";
import {
  ANCESTRY_OPTIONS,
  CLASS_KIT_OPTIONS,
  CONDITIONS,
  DAMAGE_TYPES,
  MOVEMENT_MODES,
  addTrait,
  addTraits,
  applyAncestry,
  classFeatureLines,
  findAncestry,
  findClassKit,
  formatSpeed,
  formatTerms,
  parseSpeed,
} from "@/lib/bestiary/kit";
import { draftFromCr, MONSTER_NAME_MAX, SIZES, TRAIT_MAX, type MonsterDraft } from "@/lib/bestiary/monster-draft";
import type { EnemyAttack, SaveAbility } from "@/lib/bestiary/statblock";
import { textKey } from "@/lib/language/text-logic";
import { replyJsonObject } from "@/lib/reply-json-logic";
import { xpForCr } from "@/lib/srd/encounter-math";

// A creature drafted from a line or two (the Create chooser's "Draft" way
// for creatures). The model chooses, and only chooses: a kind of creature,
// a size, a part in the fight, kit parts from the bestiary's own catalogue
// (src/lib/bestiary/kit.ts: an ancestry, a class and its features, damage
// types, conditions, movement, senses), a name, a look and a trait in
// words. Every number comes from code: the challenge rating's baseline
// (synthesize.ts through draftFromCr) and the Adjust recipe
// (adjust-logic.ts), which settles the block on the rating asked for. A
// reply that names anything outside the catalogue is sent back once with
// what was wrong; what still is not an option is dropped and said.
//
// With no model on the server the same screen rolls the picks from the
// catalogue for the role, rating and place asked (rollPicks), so the way in
// is never dead. Pure: the one model call is src/lib/bestiary/creature-draft.ts.

export const DRAFT_ROLES = ["standard", ...ROLE_IDS] as const;
export type DraftRole = (typeof DRAFT_ROLES)[number];

// Where it is met. A word for the look and the name, and what a rolled draft
// draws its kind, movement and senses from.
export const ENVIRONMENTS = ["any", "arctic", "coast", "desert", "forest", "grassland", "hill", "mountain", "swamp", "underdark", "underwater", "urban"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const SENSES = ["darkvision", "blindsight", "tremorsense", "truesight"] as const;
export type Sense = (typeof SENSES)[number];

export const IDEA_MAX = 300;

// `type`: the kind of creature, when whoever asks already knows it (a foe a
// story's plan named, src/lib/dm/planned-foes-logic.ts); a rolled draft
// otherwise reads it from the idea or draws it from the place.
// `trained: false`: no ancestry and no class. Those are a character's; the
// story's own villain rolled as a random halfling monk was no villain.
export type DraftInput = { idea: string; cr: number; role: DraftRole; environment: Environment; type?: CreatureType; trained?: false };

export type DraftPicks = {
  name: string;
  type: CreatureType;
  size: (typeof SIZES)[number];
  ancestry: string | null;
  classId: string | null;
  features: string[];
  damage: (typeof DAMAGE_TYPES)[number];
  attack: string;
  onHit: (typeof CONDITIONS)[number] | null;
  resist: string[];
  immune: string[];
  conditionImmune: string[];
  senses: Sense[];
  movement: Array<(typeof MOVEMENT_MODES)[number]>;
  trait: { name: string; text: string } | null;
  look: string;
};

// A creature's class features come from the level its rating stands for:
// a challenge 5 captain fights like an 8th or 9th-level character.
export function levelForCr(cr: number): number {
  return Math.max(1, Math.min(20, Math.round(cr * 1.6) + 1));
}

const MAX_FEATURES = 2;
const MAX_TERMS = 3;

// The features a class offers at the creature's level, the latest first:
// the ones a stat block shows off.
export function featureOptions(classId: string, cr: number): string[] {
  return [...new Set(classFeatureLines(classId, "", levelForCr(cr)).map((line) => line.name))].reverse().slice(0, 8);
}

// ---- what the model is asked ----

export const DRAFT_SYSTEM = [
  "You invent one creature for a tabletop RPG, for a Game Master who reviews it before keeping it.",
  "Answer with one JSON object and nothing else, with every key listed.",
  'A key with options takes one of them, spelled exactly as listed; a list key takes up to the count given, from its options, or []. "none" means none.',
  "Never write a number, a die or a DC: the game works those out.",
].join(" ");

const oneOf = (values: readonly string[]) => values.join(" | ");

// The classes a drafted creature may be trained as: the SRD's twelve. The
// genre catalogues' classes stay on the kit's own pickers; listing them all
// here tripled the ask, which a small local model reads worst.
export const DRAFT_CLASSES = ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"].filter((id) => CLASS_KIT_OPTIONS.some((klass) => klass.id === id));
const FEATURES_ASKED = 3;

export function draftAsk(input: DraftInput, setting: string): string {
  const classes = DRAFT_CLASSES;
  const features = classes.map((id) => `${id}: ${featureOptions(id, input.cr).slice(0, FEATURES_ASKED).join(", ")}`).filter((line) => !line.endsWith(": "));
  return [
    `Setting: ${setting}`,
    `The idea: ${input.idea || "a creature that fits the setting"}`,
    `Challenge rating: ${input.cr}. Part in the fight: ${input.role}. Where it is met: ${input.environment}.`,
    "Keys:",
    `"name": a short name for it`,
    `"type": ${oneOf(CREATURE_TYPES)}`,
    `"size": ${oneOf(SIZES)}`,
    `"ancestry", only for a humanoid: ${oneOf(["none", ...ANCESTRY_OPTIONS.map((option) => option.id)])}`,
    `"class", only for one trained as a character is: ${oneOf(["none", ...classes])}`,
    `"features", up to ${MAX_FEATURES} of its class's, by class: ${features.join("; ")}`,
    `"damage", what its main attack deals: ${oneOf(DAMAGE_TYPES)}`,
    `"attack": a short name for its main attack`,
    `"on_hit", a condition its hit can leave: ${oneOf(["none", ...CONDITIONS])}`,
    `"resist", up to ${MAX_TERMS}: ${oneOf(DAMAGE_TYPES)}`,
    `"immune", up to ${MAX_TERMS}: ${oneOf(DAMAGE_TYPES)}`,
    `"condition_immune", up to ${MAX_TERMS}: ${oneOf(CONDITIONS)}`,
    `"senses", up to 2: ${oneOf(SENSES)}`,
    `"movement", up to 2: ${oneOf(MOVEMENT_MODES)}`,
    `"trait": {"name": a trait of its own, "text": one sentence on what it does, with no numbers}, or null`,
    `"look": one or two sentences on how it looks and behaves`,
  ].join("\n");
}

// ---- what came back ----

const words = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const choice = (value: unknown) => words(typeof value === "number" ? String(value) : value, 60).replace(/\s*\(.*$/, "").toLowerCase();
const listOf = (value: unknown) => (Array.isArray(value) ? value : typeof value === "string" && value.trim() ? value.split(/[,;]/) : []).map(choice).filter((entry) => entry && entry !== "none");

export type DraftReading = { picks: DraftPicks | null; problems: string[] };

// The reply checked against the catalogue: every pick that is an option is
// kept, and each that is not is named in `problems`, so the call can be
// asked again with them, or the author told what was dropped.
export function readDraftReply(raw: string, input: DraftInput): DraftReading {
  const reply = replyJsonObject(raw);
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) return { picks: null, problems: ["the reply was not one JSON object"] };
  const source = reply as Record<string, unknown>;
  const problems: string[] = [];
  const pick = <T extends string>(key: string, options: readonly T[], fallback: T): T => {
    const value = choice(source[key]);
    const found = options.find((option) => option.toLowerCase() === value);
    if (!found && value && value !== "none") problems.push(`"${key}" was "${value}", which is not one of its options`);
    return found ?? fallback;
  };
  const pickList = <T extends string>(key: string, options: readonly T[], max: number): T[] => {
    const out: T[] = [];
    for (const value of listOf(source[key])) {
      const found = options.find((option) => option.toLowerCase() === value);
      if (!found) problems.push(`"${key}" named "${value}", which is not one of its options`);
      else if (!out.includes(found) && out.length < max) out.push(found);
    }
    return out;
  };
  const type = pick("type", CREATURE_TYPES, "monstrosity");
  const size = (SIZES.find((entry) => entry.toLowerCase() === choice(source.size)) ?? (source.size && choice(source.size) !== "none" ? (problems.push(`"size" was "${choice(source.size)}", which is not one of its options`), "Medium") : "Medium")) as DraftPicks["size"];
  const ancestryWord = choice(source.ancestry);
  const ancestry = ancestryWord && ancestryWord !== "none" ? (ANCESTRY_OPTIONS.find((option) => option.id === ancestryWord || textKey(option.name) === textKey(ancestryWord))?.id ?? null) : null;
  if (ancestryWord && ancestryWord !== "none" && !ancestry) problems.push(`"ancestry" was "${ancestryWord}", which is not one of its options`);
  const classWord = choice(source.class);
  const classId = classWord && classWord !== "none" ? (DRAFT_CLASSES.find((id) => id === classWord) ?? null) : null;
  if (classWord && classWord !== "none" && !classId) problems.push(`"class" was "${classWord}", which is not one of its options`);
  const offered = classId ? featureOptions(classId, input.cr).slice(0, FEATURES_ASKED) : [];
  const features: string[] = [];
  for (const value of listOf(source.features)) {
    const found = offered.find((name) => textKey(name) === textKey(value));
    if (!found) problems.push(`"features" named "${value}", which ${classId ? "its class does not have at this level" : "needs a class"}`);
    else if (!features.includes(found) && features.length < MAX_FEATURES) features.push(found);
  }
  const onHitWord = choice(source.on_hit);
  const onHit = onHitWord && onHitWord !== "none" ? (CONDITIONS.find((entry) => entry === onHitWord) ?? null) : null;
  if (onHitWord && onHitWord !== "none" && !onHit) problems.push(`"on_hit" was "${onHitWord}", which is not one of its options`);
  const trait = source.trait && typeof source.trait === "object" ? (source.trait as Record<string, unknown>) : null;
  const traitName = words(trait?.name, 60).replace(/[.:]+$/, "");
  const traitText = words(trait?.text, 300);
  if (traitText && /\d/.test(traitText)) problems.push(`"trait" has a number in it, and the game sets every number`);
  const name = words(source.name, MONSTER_NAME_MAX);
  if (!name) problems.push(`"name" is empty`);
  return {
    picks: {
      name: name || "Nameless Thing",
      type,
      size,
      ancestry: type === "humanoid" ? ancestry : null,
      classId,
      features,
      damage: pick("damage", DAMAGE_TYPES, "bludgeoning"),
      attack: words(source.attack, 40).replace(/\d/g, "").trim() || "Strike",
      onHit,
      resist: pickList("resist", DAMAGE_TYPES, MAX_TERMS),
      immune: pickList("immune", DAMAGE_TYPES, MAX_TERMS),
      conditionImmune: pickList("condition_immune", CONDITIONS, MAX_TERMS),
      senses: pickList("senses", SENSES, 2),
      movement: pickList("movement", MOVEMENT_MODES, 2),
      trait: traitName && traitText && !/\d/.test(traitText) ? { name: traitName, text: traitText } : null,
      look: words(source.look, 600).replace(/\d+/g, "").replace(/\s+/g, " ").trim(),
    },
    problems,
  };
}

// What the model is told when its reply named things that are not options.
export function retryAsk(problems: string[]): string {
  return `Some of that is not among the options: ${problems.slice(0, 8).join("; ")}. Answer again with the same JSON object, choosing only from the options listed.`;
}

// ---- a rolled draft ----

export type Rng = () => number;
const from = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

const ENV_TYPES: Record<Environment, readonly CreatureType[]> = {
  any: CREATURE_TYPES,
  arctic: ["beast", "elemental", "giant", "monstrosity", "undead"],
  coast: ["beast", "humanoid", "monstrosity", "elemental", "dragon"],
  desert: ["beast", "elemental", "monstrosity", "undead", "humanoid"],
  forest: ["beast", "fey", "plant", "humanoid", "monstrosity"],
  grassland: ["beast", "humanoid", "monstrosity", "giant"],
  hill: ["giant", "humanoid", "beast", "monstrosity"],
  mountain: ["giant", "dragon", "elemental", "beast", "monstrosity"],
  swamp: ["beast", "plant", "ooze", "undead", "monstrosity"],
  underdark: ["aberration", "ooze", "monstrosity", "humanoid", "construct"],
  underwater: ["beast", "aberration", "elemental", "monstrosity"],
  urban: ["humanoid", "construct", "undead", "fiend", "monstrosity"],
};

const TYPE_DAMAGE: Record<CreatureType, readonly DraftPicks["damage"][]> = {
  aberration: ["psychic", "bludgeoning"], beast: ["piercing", "slashing"], celestial: ["radiant"], construct: ["bludgeoning", "force"],
  dragon: ["fire", "cold", "lightning", "acid", "poison"], elemental: ["fire", "cold", "lightning", "thunder"], fey: ["psychic", "piercing"],
  fiend: ["fire", "slashing"], giant: ["bludgeoning"], humanoid: ["slashing", "piercing"], monstrosity: ["piercing", "slashing"],
  ooze: ["acid"], plant: ["poison", "bludgeoning"], undead: ["necrotic", "cold"],
};

const TYPE_ATTACK: Record<CreatureType, readonly string[]> = {
  aberration: ["Tendril", "Mind Lash"], beast: ["Bite", "Claw"], celestial: ["Radiant Blade"], construct: ["Slam", "Piston Fist"],
  dragon: ["Bite", "Rending Claw"], elemental: ["Searing Touch", "Storm Slam"], fey: ["Thorned Lash", "Glamour Strike"], fiend: ["Hellfire Claw", "Barbed Tail"],
  giant: ["Greatclub", "Boulder"], humanoid: ["Longsword", "Spear"], monstrosity: ["Rending Bite", "Claws"], ooze: ["Pseudopod"],
  plant: ["Vine Lash", "Thorns"], undead: ["Grave Touch", "Withering Claw"],
};

// What each kind of creature commonly shrugs off, in the engine's terms.
const TYPE_DEFENCE: Partial<Record<CreatureType, Pick<DraftPicks, "resist" | "immune" | "conditionImmune">>> = {
  undead: { resist: ["necrotic"], immune: ["poison"], conditionImmune: ["poisoned", "exhaustion"] },
  construct: { resist: [], immune: ["poison", "psychic"], conditionImmune: ["charmed", "poisoned", "frightened"] },
  elemental: { resist: [], immune: ["poison"], conditionImmune: ["poisoned", "exhaustion"] },
  fiend: { resist: ["cold", "fire"], immune: [], conditionImmune: [] },
  ooze: { resist: [], immune: ["acid"], conditionImmune: ["blinded", "prone"] },
  plant: { resist: [], immune: [], conditionImmune: ["blinded", "deafened"] },
  celestial: { resist: ["radiant"], immune: [], conditionImmune: ["charmed"] },
};

const ENV_MOVE: Partial<Record<Environment, DraftPicks["movement"]>> = {
  coast: ["swim"], underwater: ["swim"], swamp: ["swim"], mountain: ["climb"], forest: ["climb"], desert: ["burrow"], underdark: ["climb"],
};

const ENV_WORD: Record<Environment, readonly string[]> = {
  any: ["Grim", "Hollow", "Old"], arctic: ["Rime", "Frost", "Snow"], coast: ["Brine", "Tide", "Gull"], desert: ["Dune", "Sand", "Sun"],
  forest: ["Bramble", "Moss", "Thorn"], grassland: ["Plains", "Grass", "Wind"], hill: ["Barrow", "Crag", "Tor"], mountain: ["Cliff", "Peak", "Stone"],
  swamp: ["Bog", "Mire", "Fen"], underdark: ["Deep", "Gloom", "Cave"], underwater: ["Reef", "Kelp", "Trench"], urban: ["Gutter", "Alley", "Sewer"],
};

const TYPE_NOUN: Record<CreatureType, readonly string[]> = {
  aberration: ["Horror", "Watcher", "Thing"], beast: ["Stalker", "Prowler", "Hound"], celestial: ["Herald", "Warden"], construct: ["Sentinel", "Golem", "Engine"],
  dragon: ["Wyrmling", "Drake", "Wyrm"], elemental: ["Spirit", "Fury", "Mote"], fey: ["Trickster", "Sprite", "Hag"], fiend: ["Fiend", "Tormentor", "Imp"],
  giant: ["Giant", "Brute", "Ogre"], humanoid: ["Raider", "Cultist", "Captain"], monstrosity: ["Lurker", "Ravager", "Beast"], ooze: ["Ooze", "Slime"],
  plant: ["Creeper", "Shambler", "Bloom"], undead: ["Wight", "Revenant", "Shade"],
};

// Traits in plain words a rolled creature may carry: what they do is the
// GM's to run, and none of them carries a number.
const ROLLED_TRAITS: readonly { name: string; text: string }[] = [
  { name: "Ambusher", text: "It has advantage on attack rolls against any creature that has not yet taken a turn in the fight." },
  { name: "Keen Senses", text: "It has advantage on Wisdom (Perception) checks that rely on smell or hearing." },
  { name: "Pack Hunter", text: "It has advantage on an attack roll against a creature when one of its allies stands next to that creature." },
  { name: "Stubborn", text: "It has advantage on saving throws against being frightened." },
  { name: "Shadow Step", text: "In dim light or darkness it can take the Hide action as a bonus action." },
];

// The words of an idea that say what kind of creature it is, so a rolled
// draft of "a drowned knight" is no fey: the first kind the idea names wins,
// and an idea that names none leaves the place to choose.
const IDEA_TYPES: ReadonlyArray<[RegExp, CreatureType]> = [
  [/\b(drowned|ghost|ghoul|skeleton|zombie|undead|wraith|wight|lich|revenant|vampire|spectre|specter|mummy|bone)/i, "undead"],
  [/\b(dragon|drake|wyrm|wyvern)/i, "dragon"],
  [/\b(golem|construct|automaton|clockwork|statue|animated)/i, "construct"],
  [/\b(demon|devil|fiend|imp|infernal)/i, "fiend"],
  [/\b(angel|celestial|holy|seraph)/i, "celestial"],
  [/\b(elemental|flame|storm|whirlwind|magma)/i, "elemental"],
  [/\b(fey|sprite|pixie|hag|dryad|satyr)/i, "fey"],
  [/\b(giant|ogre|troll|ettin)/i, "giant"],
  [/\b(ooze|slime|jelly|pudding)/i, "ooze"],
  [/\b(plant|vine|tree|fungus|mushroom|thorn|moss)/i, "plant"],
  [/\b(tentacle|eye|aberration|mind|horror)/i, "aberration"],
  [/\b(knight|cultist|bandit|soldier|guard|priest|mage|captain|thief|assassin|warrior|witch|noble|pirate)/i, "humanoid"],
  [/\b(wolf|bear|spider|rat|boar|hawk|snake|shark|cat|hound|beast)/i, "beast"],
];

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function ideaType(idea: string): CreatureType | null {
  return IDEA_TYPES.find(([pattern]) => pattern.test(idea))?.[1] ?? null;
}

// The kind a creature's NAME says it is, by a whole word of it ("Drowned
// Sailor", "Clockwork Sentinels"): a name is not an idea in a sentence, so a
// word that only starts like a kind ("Bonecrusher", "Thornwood Bandit")
// names none. For a foe made up at the table (made-up-foe.ts), where a
// wrong kind would hand out immunities.
export function namedKind(name: string): CreatureType | null {
  const words = name.split(/[^\p{L}]+/u).filter(Boolean);
  for (const [pattern, type] of IDEA_TYPES) {
    if (words.some((word) => [word, word.replace(/s$/i, "")].some((form) => pattern.exec(form)?.[0].length === form.length))) {
      return type;
    }
  }
  return null;
}

// What a description says its subject IS: the kind the noun of its opening
// names, before the words that say where it stands, what it is made of or
// who it commands. "A construct grown from glass and old oaths" is a
// construct; "a priest who raises the undead" and "a captain with cold eyes"
// name no kind here. The table's own words outrank a planner's pick, so only
// the plain names of a kind count, never a word that merely suggests one.
const STATED_KINDS: ReadonlyArray<[ReadonlySet<string>, CreatureType]> = [
  [new Set(["undead", "ghost", "ghoul", "skeleton", "zombie", "wraith", "wight", "lich", "revenant", "vampire", "spectre", "specter", "mummy"]), "undead"],
  [new Set(["construct", "golem", "automaton", "clockwork", "statue"]), "construct"],
  [new Set(["dragon", "drake", "wyrm", "wyvern"]), "dragon"],
  [new Set(["demon", "devil", "fiend"]), "fiend"],
  [new Set(["angel", "celestial", "seraph"]), "celestial"],
  [new Set(["elemental"]), "elemental"],
  [new Set(["fey", "sprite", "pixie", "hag", "dryad", "satyr"]), "fey"],
  [new Set(["ogre", "troll", "ettin"]), "giant"],
  [new Set(["ooze", "slime"]), "ooze"],
  [new Set(["aberration"]), "aberration"],
  [new Set(["monstrosity"]), "monstrosity"],
];
// Where the noun ends and what is said of it begins.
const NOUN_ENDS = /[,;:.()]|\s[-\u2013\u2014]\s|\b(?:of|from|by|in|on|at|with|without|who|whose|which|that|made|built|grown|bound|sworn|to|for|and)\b/i;
// What a kind did to the subject, which is no kind of its own: a demon-haunted
// duchess, a vampire-bitten squire.
const DONE_TO = /\p{L}+-\p{L}*(?:ed|bitten|born|bound|ridden|stricken|sworn)(?!\p{L})/giu;
// What follows the kind and is a person all the same: a demon hunter, a
// dragon cultist. A knight or a captain who is undead stays undead.
const PERSON_OF = new Set(["hunter", "slayer", "cultist", "priest", "priestess", "worshipper", "summoner", "master", "mistress", "keeper", "tamer", "rider", "binder", "maker", "scholar"]);

export function statedKind(description: string): CreatureType | null {
  const noun = description.replace(DONE_TO, " ").trim().split(NOUN_ENDS)[0].toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (noun.some((word) => PERSON_OF.has(word))) {
    return null;
  }
  for (const word of [...noun].reverse()) {
    const one = word.replace(/s$/, "");
    const found = STATED_KINDS.find(([names]) => names.has(word) || names.has(one));
    if (found) {
      return found[1];
    }
  }
  return null;
}

// What a kind of creature commonly shrugs off (TYPE_DEFENCE), for a block
// built outside a rolled draft.
export function kindDefence(type: CreatureType): Pick<DraftPicks, "resist" | "immune" | "conditionImmune"> {
  return TYPE_DEFENCE[type] ?? { resist: [], immune: [], conditionImmune: [] };
}

export function rollPicks(input: DraftInput, rng: Rng): DraftPicks {
  const type = input.type ?? ideaType(input.idea) ?? from(rng, ENV_TYPES[input.environment]);
  const sizeRank = Math.max(0, Math.min(SIZES.length - 1, Math.round(1 + Math.min(4, input.cr / 5) + (rng() - 0.5))));
  const humanoid = type === "humanoid";
  const trained = humanoid && input.trained !== false;
  const classId = trained ? from(rng, CLASS_KIT_OPTIONS.filter((klass) => DRAFT_CLASSES.includes(klass.id) && klass.hitDie >= 8)).id : null;
  const features = classId ? featureOptions(classId, input.cr).slice(0, 1) : [];
  const defence = TYPE_DEFENCE[type] ?? { resist: [], immune: [], conditionImmune: [] };
  const senses: Sense[] = input.environment === "underdark" || type === "undead" || type === "fiend" ? ["darkvision"] : type === "ooze" ? ["blindsight"] : [];
  const movement = [...(ENV_MOVE[input.environment] ?? []), ...(type === "dragon" || (type === "fiend" && input.cr >= 3) ? (["fly"] as const) : [])].slice(0, 2);
  const env = input.environment === "any" ? "" : input.environment;
  return {
    name: `${from(rng, ENV_WORD[input.environment])} ${from(rng, TYPE_NOUN[type])}`.slice(0, MONSTER_NAME_MAX),
    type,
    size: humanoid ? "Medium" : SIZES[sizeRank],
    ancestry: trained ? from(rng, ANCESTRY_OPTIONS).id : null,
    classId,
    features,
    damage: from(rng, TYPE_DAMAGE[type]),
    attack: from(rng, TYPE_ATTACK[type]),
    onHit: rng() < 0.4 ? from(rng, ["prone", "grappled", "poisoned", "frightened", "restrained"] as const) : null,
    resist: defence.resist,
    immune: defence.immune,
    conditionImmune: defence.conditionImmune,
    senses,
    movement: [...new Set(movement)],
    trait: rng() < 0.7 ? from(rng, ROLLED_TRAITS) : null,
    look: `${input.idea ? `${capitalized(input.idea.replace(/\s+/g, " ").trim().replace(/[.]*$/, "."))} ` : ""}A ${(humanoid ? "Medium" : SIZES[sizeRank]).toLowerCase()} ${type}${env ? ` of the ${env}` : ""}.`,
  };
}

// ---- the creature, every number from code ----

const MOVE_FEET: Record<(typeof MOVEMENT_MODES)[number], number> = { fly: 60, swim: 40, climb: 30, burrow: 20 };
const SENSE_FEET: Record<Sense, number> = { darkvision: 60, blindsight: 30, tremorsense: 60, truesight: 30 };

// The save a hit's condition asks, by what the condition does to a body or
// a mind.
const ON_HIT_SAVE: Partial<Record<string, SaveAbility>> = { charmed: "wis", frightened: "wis", stunned: "con", poisoned: "con", paralyzed: "con", unconscious: "con", blinded: "con", deafened: "con" };

export function assembleCreature(picks: DraftPicks, input: DraftInput): { draft: MonsterDraft; desc: string } {
  const cr = CR_TABLE[crRowIndex(input.cr)].cr;
  let draft = draftFromCr(picks.name, cr);
  draft = { ...draft, stats: { ...draft.stats, size: picks.size, type: picks.type } };
  if (picks.ancestry && findAncestry(picks.ancestry)) draft = applyAncestry(draft, picks.ancestry);
  const klass = picks.classId ? findClassKit(picks.classId) : null;
  if (klass) {
    // Its class's two saves at the rating's proficiency, as applyClassChassis
    // gives a character's; the rest of the chassis (hit points by class
    // level) is the rating's to set, below.
    const prof = expectedFor(cr).prof;
    const saves = { ...(draft.stats.saveMods ?? { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }) };
    for (const ability of klass.saves) saves[ability] = Math.max(saves[ability] ?? 0, prof);
    draft = { ...draft, stats: { ...draft.stats, saveMods: saves } };
    const lines = classFeatureLines(klass.id, "", levelForCr(cr));
    draft = addTraits(draft, picks.features.map((name) => lines.find((line) => line.name === name)?.line ?? name));
  }
  const attack: EnemyAttack = {
    ...draft.stats.attacks[0],
    name: picks.attack.slice(0, 60) || "Strike",
    type: picks.damage,
    ...(picks.onHit
      ? { onHit: { save: ON_HIT_SAVE[picks.onHit] ?? (picks.onHit === "prone" || picks.onHit === "grappled" || picks.onHit === "restrained" ? "str" : "dex"), dc: expectedFor(cr).saveDc, condition: picks.onHit } }
      : {}),
  };
  const speeds = parseSpeed(draft.stats.speed);
  for (const mode of picks.movement) speeds[mode] = MOVE_FEET[mode];
  const senses = Object.fromEntries(picks.senses.map((sense) => [sense, SENSE_FEET[sense]]));
  draft = {
    ...draft,
    stats: {
      ...draft.stats,
      attacks: [attack],
      speed: formatSpeed(speeds),
      resist: formatTerms(picks.resist.filter((type) => !picks.immune.includes(type))),
      immune: formatTerms(picks.immune),
      conditionImmune: formatTerms(picks.conditionImmune),
      ...(picks.senses.length ? { senses: { ...(draft.stats.senses ?? {}), ...senses } } : {}),
    },
  };
  if (picks.trait) draft = addTrait(draft, `${picks.trait.name}: ${picks.trait.text}`.slice(0, TRAIT_MAX));
  // What its parts are worth as they stand, then the Adjust recipe settles
  // the block on the rating asked for (and lays the role over it): the
  // same rescaling an author's Adjust panel runs, so the rating shown is
  // the one the numbers derive.
  const derived = deriveCr(draft.stats).cr;
  draft = { ...draft, stats: { ...draft.stats, cr: derived, xp: xpForCr(derived) } };
  const role: RoleId | undefined = input.role === "standard" ? undefined : input.role;
  draft = applyRecipe(draft, { cr, ...(role ? { role } : {}) });
  // The recipe allows its rating a row of rounding either way, and leaves the
  // Armor Class and attack bonus wherever that landed. A creature made from
  // nothing has the ones its rating's published creatures have, and what is
  // still over or under the rating is settled in hit points and damage.
  // One that leads a fight stands at least as long as the same creature
  // made plain.
  const leastHp = role && role !== "minion" ? assembleCreature(picks, { ...input, role: "standard" }).draft.stats.maxHp : 1;
  draft = payInToughness(atItsRating(draft, cr, role), crRowIndex(cr), leastHp);
  return { draft, desc: picks.look };
}
