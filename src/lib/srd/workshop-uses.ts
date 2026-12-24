import type { ResourceDef, ResourceEffect, SaveAbilityId } from "@/lib/srd/class-resources";
import { asciiSlugOf, textKey } from "@/lib/language/text-logic";
import { heldEntries, type EffectHolder, type EffectOwner } from "@/lib/srd/workshop-effects";

// A workshop feature's limited uses: a species trait's "Frost Spit, once a
// short rest", a feat's once-a-rest heal, a subclass's "Storm Surge, twice a
// long rest". A homebrew feature was a name and words only, so the GM's own
// creation was never dealt as a card in a fight and nothing counted its
// uses, while every published one with uses is (src/lib/srd/class-resources.ts).
//
// The author picks the uses, the rest they come back on, the turn they cost
// and one effect among those the Hand and use_resource already resolve for a
// published counter: healing, temporary hit points, damage on a failed save
// (half on a success), or a condition on a failed save. Pure, for the editor,
// the server and the tests alike.
//
// The counter's id carries those numbers ("wu_sbh1d8__frost_mend_k3x9q2"),
// the way a racial spell's counter carries its spell and rest: every reader
// that holds only the id (the Hand, a rest, use_resource, the sheet's
// counters) makes the counter from it, with no table to look it up in.
// Changing the uses in the workshop changes the id, and the sheet's next
// regrant writes the new counter in place of the old.

export const USE_RECHARGES = ["short", "long"] as const;
export const USE_ACTIONS = ["action", "bonus", "reaction", "none"] as const;
export const USE_EFFECTS = ["none", "heal", "heal_touch", "temp_hp", "damage", "condition"] as const;
export const USE_DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder",
] as const;
// The conditions a failed save can put on a creature for a minute.
export const USE_CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "paralyzed", "poisoned", "prone", "restrained", "stunned"] as const;
export const USE_SAVES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const USE_MAX_COUNT = 10;

export type WorkshopUseEffect =
  | { kind: "none" }
  | { kind: "heal" | "heal_touch" | "temp_hp"; dice: string }
  | { kind: "damage"; dice: string; type: (typeof USE_DAMAGE_TYPES)[number]; save: SaveAbilityId }
  | { kind: "condition"; condition: (typeof USE_CONDITIONS)[number]; save: SaveAbilityId };

export type WorkshopUse = {
  count: number;
  recharge: (typeof USE_RECHARGES)[number];
  action: (typeof USE_ACTIONS)[number];
  effect: WorkshopUseEffect;
};

export const DEFAULT_WORKSHOP_USE: WorkshopUse = { count: 1, recharge: "short", action: "action", effect: { kind: "none" } };

// A dice expression the roller reads: "1d8", "2d6+3", or a flat "5".
const DICE = /^(?:(\d{1,2})d(4|6|8|10|12|20)(?:([+-])(\d{1,2}))?|(\d{1,2}))$/;

export function cleanDice(raw: unknown): string | null {
  const said = String(raw ?? "").replace(/\s+/g, "").toLowerCase();
  const found = DICE.exec(said);
  if (!found) return null;
  if (found[5] !== undefined) return Number(found[5]) > 0 ? found[5] : null;
  return Number(found[1]) > 0 ? said : null;
}

const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | null =>
  (list as readonly string[]).includes(String(value)) ? (value as T) : null;

// The uses as stored, or null for none: a save keeps only what the engine
// can run, and a block it cannot read is dropped whole rather than half kept.
export function checkWorkshopUse(raw: unknown): WorkshopUse | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const count = Math.floor(Number(source.count));
  const recharge = oneOf(source.recharge, USE_RECHARGES);
  const action = oneOf(source.action, USE_ACTIONS);
  if (!Number.isFinite(count) || count < 1 || !recharge || !action) return null;
  const effectRaw = (source.effect ?? {}) as Record<string, unknown>;
  const kind = oneOf(effectRaw.kind, USE_EFFECTS) ?? "none";
  let effect: WorkshopUseEffect = { kind: "none" };
  if (kind === "heal" || kind === "heal_touch" || kind === "temp_hp") {
    const dice = cleanDice(effectRaw.dice);
    if (!dice) return null;
    effect = { kind, dice };
  } else if (kind === "damage") {
    const dice = cleanDice(effectRaw.dice);
    const type = oneOf(effectRaw.type, USE_DAMAGE_TYPES);
    const save = oneOf(effectRaw.save, USE_SAVES);
    if (!dice || !type || !save) return null;
    effect = { kind, dice, type, save };
  } else if (kind === "condition") {
    const condition = oneOf(effectRaw.condition, USE_CONDITIONS);
    const save = oneOf(effectRaw.save, USE_SAVES);
    if (!condition || !save) return null;
    effect = { kind, condition, save };
  }
  return { count: Math.min(USE_MAX_COUNT, count), recharge, action, effect };
}

export const WORKSHOP_USE_PREFIX = "wu_";

// The sheet keys a counter by an id of at most 40 characters
// (src/lib/schemas/sheet.ts resourcesSchema, which the apps and older hosts
// check too), so the id is packed: "wu_", a letter each for the rest, the
// turn and the effect, the effect's damage type, condition and save as one
// character each, its dice, then "__" and the name's tag. The tag is a
// short slug of the name for a reader of the raw sheet and a hash of the
// whole name, so a name the slug loses ("龍の息") or cuts short (two long
// names alike in their first words) keeps an id of its own.
const EFFECT_LETTERS = { none: "n", heal: "h", heal_touch: "m", temp_hp: "t", damage: "d", condition: "c" } as const;
const TAG_SLUG = 15;
const indexChar = (list: readonly string[], value: string) => list.indexOf(value).toString(36);
const charIndex = <T extends string>(list: readonly T[], char: string | undefined): T | undefined => list[parseInt(char ?? "", 36)];

const diceToken = (dice: string) => dice.replace("+", "p").replace("-", "m");
const diceOf = (token: string) => token.replace("p", "+").replace("m", "-");

// FNV-1a over the name's key, six base-36 characters.
function nameHash(name: string): string {
  let hash = 0x811c9dc5;
  for (const char of textKey(name)) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }
  return ((hash >>> 0) % 36 ** 6).toString(36).padStart(6, "0");
}

// The id's last part for a feature's name, or null for a name with nothing in it.
export function workshopUseTag(name: string): string | null {
  if (!textKey(name)) return null;
  const slug = asciiSlugOf(name).slice(0, TAG_SLUG).replace(/_+$/, "");
  return slug ? `${slug}_${nameHash(name)}` : nameHash(name);
}

function effectToken(effect: WorkshopUseEffect): string {
  switch (effect.kind) {
    case "none":
      return EFFECT_LETTERS.none;
    case "heal":
    case "heal_touch":
    case "temp_hp":
      return EFFECT_LETTERS[effect.kind] + diceToken(effect.dice);
    case "damage":
      return EFFECT_LETTERS.damage + indexChar(USE_DAMAGE_TYPES, effect.type) + indexChar(USE_SAVES, effect.save) + diceToken(effect.dice);
    case "condition":
      return EFFECT_LETTERS.condition + indexChar(USE_CONDITIONS, effect.condition) + indexChar(USE_SAVES, effect.save);
  }
}

// The counter's id for a feature and its uses.
export function workshopUseId(featureName: string, use: WorkshopUse): string | null {
  const tag = workshopUseTag(featureName);
  if (!tag) return null;
  return `${WORKSHOP_USE_PREFIX}${use.recharge === "short" ? "s" : "l"}${use.action.charAt(0)}${effectToken(use.effect)}__${tag}`;
}

export function isWorkshopUseId(id: string): boolean {
  return id.startsWith(WORKSHOP_USE_PREFIX) && id.includes("__");
}

// The counter on a sheet that a feature of this name keeps, found by the tag
// its id ends in: the browser has no table of the workshop's uses
// (workshopUseOf reads the server's), and the id says whose it is.
export function workshopUseIdOnSheet(resources: Readonly<Record<string, unknown>> | undefined, name: string): string | null {
  const tag = workshopUseTag(name);
  if (!tag) return null;
  return Object.keys(resources ?? {}).find((id) => isWorkshopUseId(id) && id.slice(id.indexOf("__") + 2) === tag) ?? null;
}

// The uses an id carries, and the feature's name as the slug spells it (or
// a plain label for a name the slug lost), or null for an id that is not one.
export function workshopUseOfId(id: string): { name: string; use: Omit<WorkshopUse, "count"> } | null {
  if (!isWorkshopUseId(id)) return null;
  const head = id.slice(WORKSHOP_USE_PREFIX.length, id.indexOf("__"));
  const tag = id.slice(id.indexOf("__") + 2);
  const recharge = head[0] === "s" ? "short" : head[0] === "l" ? "long" : null;
  const action = USE_ACTIONS.find((entry) => entry.charAt(0) === head[1]) ?? null;
  if (!recharge || !action || !tag) return null;
  const kind = (Object.keys(EFFECT_LETTERS) as Array<keyof typeof EFFECT_LETTERS>).find((key) => EFFECT_LETTERS[key] === head[2]);
  const rest = head.slice(3);
  const raw =
    kind === "damage"
      ? { kind, type: charIndex(USE_DAMAGE_TYPES, rest[0]), save: charIndex(USE_SAVES, rest[1]), dice: diceOf(rest.slice(2)) }
      : kind === "condition"
        ? { kind, condition: charIndex(USE_CONDITIONS, rest[0]), save: charIndex(USE_SAVES, rest[1]) }
        : { kind, dice: diceOf(rest) };
  const checked = kind ? checkWorkshopUse({ count: 1, recharge, action, effect: raw }) : null;
  if (!checked || checked.effect.kind !== kind) return null;
  const slug = tag.includes("_") ? tag.slice(0, tag.lastIndexOf("_")) : "";
  const name = slug ? slug.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") : "Workshop feature";
  return { name, use: { recharge: checked.recharge, action: checked.action, effect: checked.effect } };
}

const SAVE_WORDS: Record<SaveAbilityId, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// What the effect does, in the sentence the Hand's card opens with.
function effectSentence(effect: WorkshopUseEffect): string {
  switch (effect.kind) {
    case "none":
      return "The GM resolves what it does from the feature's words";
    case "heal":
      return `Heals its user ${effect.dice} hit points`;
    case "heal_touch":
      return `Heals a creature it touches ${effect.dice} hit points`;
    case "temp_hp":
      return `Gives its user ${effect.dice} temporary hit points`;
    case "damage":
      return `${effect.dice} ${effect.type} damage to each creature it names, a ${SAVE_WORDS[effect.save]} save for half`;
    case "condition":
      return `${effect.condition.charAt(0).toUpperCase()}${effect.condition.slice(1)} for a minute on each creature it names that fails a ${SAVE_WORDS[effect.save]} save`;
  }
}

function resourceEffect(effect: WorkshopUseEffect): ResourceEffect {
  switch (effect.kind) {
    case "none":
      return { kind: "narrative" };
    case "heal":
      return { kind: "heal_self", dice: () => effect.dice };
    case "heal_touch":
      return { kind: "heal_target", dice: () => effect.dice };
    case "temp_hp":
      return { kind: "temp_hp", dice: () => effect.dice };
    case "damage":
      return { kind: "enemy_save", save: effect.save, dice: () => effect.dice, type: effect.type, half: true };
    case "condition":
      return { kind: "enemy_save", save: effect.save, condition: effect.condition, rounds: 10 };
  }
}

// The counter an id names. Its uses are the sheet's own count, which
// populateResources writes from the workshop entry. `heldName`: the
// feature's own name as the sheet holds it (workshopUseName), since the id
// keeps only an ASCII slug of it.
export function workshopUseDef(id: string, heldName?: string | null): ResourceDef | null {
  const read = workshopUseOfId(id);
  if (!read) return null;
  const { use } = read;
  const name = heldName || read.name;
  return {
    id,
    match: [],
    displayName: name,
    maxFor: () => 1,
    recharge: use.recharge,
    ...(use.action === "none" ? {} : { action: use.action }),
    effect: resourceEffect(use.effect),
    guidance: `${effectSentence(use.effect)}. ${name} is the GM's own feature, made in the workshop; its uses come back after a ${use.recharge} rest.`,
  };
}

// The feature a workshop counter counts, by its own name as the sheet holds
// it: the counter's id keeps an ASCII slug of the name, which loses its
// apostrophes and accents ("Dragon's Roar" is dragons_roar, "Souffle glacé"
// souffle_glace), so the card, the sheet and use_resource's replies read the
// name from the feature or feat the id was made from instead. A background's
// feature is held as "Feature (Background)" and named without its bracket.
// Null when the sheet holds none (a counter left from a feature since removed).
export function workshopUseName(id: string, holder: { features?: Array<{ name: string }>; feats?: string[] }): string | null {
  if (!isWorkshopUseId(id)) return null;
  const tag = id.slice(id.indexOf("__") + 2);
  for (const name of [...(holder.features ?? []).map((feature) => feature.name), ...(holder.feats ?? [])]) {
    const bare = name.replace(/\s*\([^()]*\)?\s*$/, "");
    if (workshopUseTag(name) === tag) return name;
    if (bare !== name && workshopUseTag(bare) === tag) return bare;
  }
  return null;
}

// ---- the table's workshop features with uses ----

// A feature's uses at a table, with the entry it belongs to and the
// feature's own name; the server registers the reader (src/lib/db/sheet-resync.ts),
// from the table's workshop species, classes, subclasses, feats and
// backgrounds by the feature's lower-case name (src/lib/db/table-uses.ts).
export type WorkshopUseEntry = { owner: EffectOwner; name: string; use: WorkshopUse };
let usesReader: ((campaignId: string) => ReadonlyMap<string, readonly WorkshopUseEntry[]>) | null = null;

export function registerWorkshopUseReader(reader: (campaignId: string) => ReadonlyMap<string, readonly WorkshopUseEntry[]>): void {
  usesReader = reader;
}

// The uses of a feature the character holds by `name` (a feat's, when
// `asFeat`), and the feature's own name, which its counter's id is made
// from. Only through the entry it belongs to (workshop-effects.ts
// heldEntries): a workshop class's "Sneak Attack" with uses is that class's,
// not every rogue's at the table, and a background's feature held as "Salt
// Lore (Sailor)" is its background's "Salt Lore".
export function workshopUseOf(holder: EffectHolder, name: string, asFeat: boolean): { name: string; use: WorkshopUse } | null {
  const table = holder.campaignId && usesReader ? usesReader(holder.campaignId) : null;
  const found = table?.size ? heldEntries(table, holder, name, asFeat).find(Boolean)?.entry : undefined;
  return found ? { name: found.name, use: found.use } : null;
}

// ---- the table's workshop class and subclass features' words ----

// What a workshop class's or subclass's feature says, by its lower-case
// name, for a rule read from the words (a Channel Divinity option's turn
// cost): registered by the server from the same entries
// (src/lib/db/table-uses.ts).
let textReader: ((campaignId: string) => ReadonlyMap<string, string>) | null = null;

export function registerWorkshopTextReader(reader: (campaignId: string) => ReadonlyMap<string, string>): void {
  textReader = reader;
}

export function workshopFeatureText(campaignId: string | null | undefined, featureName: string): string | null {
  return campaignId && textReader ? (textReader(campaignId).get(textKey(featureName)) ?? null) : null;
}
