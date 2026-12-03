import type { ResourceDef, ResourceEffect, SaveAbilityId } from "@/lib/srd/class-resources";
import { asciiSlugOf, textKey } from "@/lib/language/text-logic";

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
// The counter's id carries those numbers ("wu_s_a_heal_1d8__frost_spit"),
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

// A feature's name as the id's last part, an ASCII slug: the id's format
// holds letters, digits and underscores only.
const slugOf = (name: string) => asciiSlugOf(name).slice(0, 48).replace(/_+$/, "");

const diceToken = (dice: string) => dice.replace("+", "p").replace("-", "m");
const diceOf = (token: string) => token.replace("p", "+").replace("m", "-");

function effectTokens(effect: WorkshopUseEffect): string[] {
  switch (effect.kind) {
    case "none":
      return ["none"];
    case "heal":
    case "heal_touch":
    case "temp_hp":
      return [effect.kind === "heal" ? "heal" : effect.kind === "heal_touch" ? "mend" : "temp", diceToken(effect.dice)];
    case "damage":
      return ["dmg", diceToken(effect.dice), effect.type, effect.save];
    case "condition":
      return ["cond", effect.condition, effect.save];
  }
}

// The counter's id for a feature and its uses.
export function workshopUseId(featureName: string, use: WorkshopUse): string | null {
  const slug = slugOf(featureName);
  if (!slug) return null;
  return [WORKSHOP_USE_PREFIX.slice(0, -1), use.recharge === "short" ? "s" : "l", use.action.charAt(0), ...effectTokens(use.effect)].join("_") + `__${slug}`;
}

export function isWorkshopUseId(id: string): boolean {
  return id.startsWith(WORKSHOP_USE_PREFIX) && id.includes("__");
}

// The uses an id carries, and the feature's name as its words, or null for
// an id that is not one.
export function workshopUseOfId(id: string): { name: string; use: Omit<WorkshopUse, "count"> } | null {
  if (!isWorkshopUseId(id)) return null;
  const [head, slug] = id.split("__");
  const [, rest, act, kind, ...args] = head.split("_");
  const recharge = rest === "s" ? "short" : rest === "l" ? "long" : null;
  const action = USE_ACTIONS.find((entry) => entry.charAt(0) === act) ?? null;
  if (!recharge || !action || !slug) return null;
  const raw =
    kind === "heal" || kind === "mend" || kind === "temp"
      ? { kind: kind === "heal" ? "heal" : kind === "mend" ? "heal_touch" : "temp_hp", dice: diceOf(args[0] ?? "") }
      : kind === "dmg"
        ? { kind: "damage", dice: diceOf(args[0] ?? ""), type: args[1], save: args[2] }
        : kind === "cond"
          ? { kind: "condition", condition: args[0], save: args[1] }
          : { kind: "none" };
  const checked = checkWorkshopUse({ count: 1, recharge, action, effect: raw });
  if (!checked) return null;
  const name = slug.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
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
// name from the feature or feat the id was made from instead. Null when the
// sheet holds none (a counter left from a feature since removed).
export function workshopUseName(id: string, holder: { features?: Array<{ name: string }>; feats?: string[] }): string | null {
  if (!isWorkshopUseId(id)) return null;
  const slug = id.slice(id.indexOf("__") + 2);
  const names = [...(holder.features ?? []).map((feature) => feature.name), ...(holder.feats ?? [])];
  return names.find((name) => slugOf(name) === slug) ?? null;
}

// ---- the table's workshop features with uses ----

// By the feature's lower-case name; the server registers the reader
// (src/lib/db/core.ts), from the table's workshop species, classes,
// subclasses, feats and backgrounds (src/lib/db/table-uses.ts).
let usesReader: ((campaignId: string) => ReadonlyMap<string, WorkshopUse>) | null = null;

export function registerWorkshopUseReader(reader: (campaignId: string) => ReadonlyMap<string, WorkshopUse>): void {
  usesReader = reader;
}

// The uses a feature on a sheet at this table has, by its name: a
// background's feature is held as "Feature (Background)", found by either.
export function workshopUseOf(campaignId: string | null | undefined, featureName: string): WorkshopUse | null {
  if (!campaignId || !usesReader) return null;
  const table = usesReader(campaignId);
  if (!table.size) return null;
  return table.get(textKey(featureName)) ?? table.get(textKey(featureName.replace(/\s*\([^()]*\)\s*$/, ""))) ?? null;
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
