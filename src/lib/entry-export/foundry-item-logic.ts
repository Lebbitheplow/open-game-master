import type { SpellMech } from "../srd/spell-mech-types.ts";
import type { Clearance, ExportEntry, Written } from "./export-entry-logic.ts";
import { featWords, itemWords, spellWords } from "./entry-text-logic.ts";
import { activities, activity, damagePart, descriptionHtml, flagsOf, foundryId, NO_USES, saveActivity, sourceOf, type Activation } from "./foundry-common-logic.ts";
import { actionActivities, actionsOf } from "./foundry-actions-logic.ts";

// A spell, an item or a feat as a Foundry VTT dnd5e Item. What the workshop
// knows as numbers lands in the system's fields where they line up: a
// spell's mechanics block becomes its attack, save, damage or heal activity
// with the damage per slot level as the activity's scaling; a feat's limited
// uses become the item's uses, spent by its activity; a weapon's damage and
// properties, an armour's class. What does not line up (conditions a spell
// leaves, an item's standing magic, a summon) is said in the GM-only part of
// the description and in the document's flags. Pure.

type Json = Record<string, unknown>;

const SCHOOLS: Record<string, string> = { abjuration: "abj", conjuration: "con", divination: "div", enchantment: "enc", evocation: "evo", illusion: "ill", necromancy: "nec", transmutation: "trs" };
const RARITIES: Record<string, string> = { common: "common", uncommon: "uncommon", rare: "rare", "very rare": "veryRare", legendary: "legendary", artifact: "artifact" };
const PROPERTIES: Record<string, string> = { ammunition: "amm", finesse: "fin", heavy: "hvy", light: "lgt", loading: "lod", reach: "rch", special: "spc", thrown: "thr", "two-handed": "two", versatile: "ver" };

const ACTIVATIONS: Record<string, string> = { action: "action", "bonus action": "bonus", reaction: "reaction", minute: "minute", minutes: "minute", hour: "hour", hours: "hour", round: "round", rounds: "round" };

export function activationOf(text: string): Activation & { read: boolean } {
  const match = /^(\d+)\s+(bonus action|action|reaction|minutes?|hours?|rounds?)(?:,\s*(.*))?$/i.exec(text.trim());
  return match ? { type: ACTIVATIONS[match[2].toLowerCase()], value: Number(match[1]), condition: match[3] ?? "", read: true } : { type: "action", value: 1, read: false };
}

export function rangeOf(text: string): { value: string; units: string; template: Json | null; read: boolean } {
  const words = text.trim();
  if (/^self$/i.test(words)) return { value: "", units: "self", template: null, read: true };
  if (/^touch$/i.test(words)) return { value: "", units: "touch", template: null, read: true };
  const shape = /^self\s*\((\d+)-foot[- ](cone|cube|line|sphere|radius|cylinder)\)$/i.exec(words);
  if (shape) return { value: "", units: "self", template: { count: "", contiguous: false, type: shape[2].toLowerCase(), size: shape[1], width: "", height: "", units: "ft" }, read: true };
  const far = /^(\d+)\s*(feet|foot|ft\.?|miles?)$/i.exec(words);
  if (far) return { value: far[1], units: /mile/i.test(far[2]) ? "mi" : "ft", template: null, read: true };
  if (/^(sight|unlimited)$/i.test(words)) return { value: "", units: "any", template: null, read: true };
  return { value: "", units: "spec", template: null, read: false };
}

export function durationOf(text: string): { value: string; units: string; read: boolean } {
  const words = text.trim().replace(/^concentration,\s*up to\s*/i, "");
  if (/^instantaneous$/i.test(words)) return { value: "", units: "inst", read: true };
  if (/^until dispelled/i.test(words)) return { value: "", units: "perm", read: true };
  const timed = /^(\d+)\s*(round|minute|hour|day|week|month|year)s?$/i.exec(words);
  return timed ? { value: timed[1], units: timed[2].toLowerCase(), read: true } : { value: "", units: "spec", read: false };
}

// "8d6" plus "1d6" a slot: whole dice added per level above the spell's own.
function scaledPart(dice: string, type: string, perSlot?: string): Json {
  const part = damagePart(dice, type);
  if (!perSlot) return part;
  const base = /^(\d+)d(\d+)$/.exec(dice.replace(/\s+/g, ""));
  const step = /^(\d+)d(\d+)$/.exec(perSlot.replace(/\s+/g, ""));
  return { ...part, scaling: base && step && base[2] === step[2] ? { mode: "whole", number: Number(step[1]), formula: "" } : { mode: "whole", number: null, formula: perSlot } };
}

function spellActivities(name: string, mech: SpellMech | null, activation: Activation, lost: string[]): Json[] {
  const seed = `${name}|spell`;
  if (!mech) {
    lost.push("It has no mechanics block, so no roll is set up; cast it from its text.");
    return [activity(seed, "utility", activation, { roll: { formula: "", name: "", prompt: false, visible: false } })];
  }
  const type = mech.damageType ?? "";
  const parts = mech.dice && !mech.noDamage ? [scaledPart(mech.dice.base, type, mech.dice.perSlotLevel)] : [];
  if (mech.condition) lost.push(`It leaves the ${mech.condition.name} condition: Foundry applies it from an effect, which is not written.`);
  if (mech.darts) lost.push("Its darts are written in its text: Foundry rolls them as one damage roll.");
  if (mech.aura) lost.push("Its aura is written in its text only.");
  if (mech.buff) lost.push(`Its ${mech.buff.condition} buff is written in its text: Foundry needs an effect for it.`);
  switch (mech.resolution) {
    case "attack":
      return [activity(seed, "attack", activation, { attack: { ability: "", bonus: "", critical: { threshold: null }, flat: false, type: { value: mech.attack === "melee" ? "melee" : "ranged", classification: "spell" } }, damage: { critical: { bonus: "" }, includeBase: false, parts } })];
    case "save":
      return [saveActivity(seed, activation, { ability: mech.save ?? "dex", dc: null, damage: [], half: mech.halfOnSave === true })].map((entry) => ({ ...entry, damage: { onSave: mech.halfOnSave ? "half" : "none", parts } }));
    case "heal": {
      const dice = mech.dice?.base;
      const healing = dice ? scaledPart(dice, "healing", mech.dice?.perSlotLevel) : mech.healing ? { ...damagePart(String(mech.healing.flat), "healing") } : null;
      if (!healing) lost.push("Its healing has no dice to roll; it is written in its text.");
      return [activity(seed, "heal", activation, { healing: healing ? { ...healing, types: ["healing"] } : damagePart("0", "healing") })];
    }
    case "auto":
      return parts.length ? [activity(seed, "damage", activation, { damage: { critical: { allow: false, bonus: "" }, parts } })] : [activity(seed, "utility", activation, {})];
    default:
      if (mech.resolution === "summon") lost.push("What it summons is written in its text: Foundry's summon needs the creatures in the world.");
      return [activity(seed, "utility", activation, { roll: { formula: "", name: "", prompt: false, visible: false } })];
  }
}

export function foundrySpell(entry: ExportEntry, clearance: Clearance & { ok: true }, book: string): Written<Json> {
  const words = spellWords(entry.data);
  const lost: string[] = [];
  const activation = activationOf(words.castingTime);
  const range = rangeOf(words.range);
  const duration = durationOf(words.duration);
  if (!activation.read) lost.push(`Casting time "${words.castingTime}" is set as 1 action.`);
  if (!range.read) lost.push(`Range "${words.range}" is set as special.`);
  if (!duration.read) lost.push(`Duration "${words.duration}" is set as special.`);
  const mech = entry.data.mech && typeof entry.data.mech === "object" ? (entry.data.mech as SpellMech) : null;
  const list = spellActivities(entry.name, mech, activation, lost);
  if (mech?.areaFeet && mech.areaShape && !range.template) {
    range.template = { count: "", contiguous: false, type: mech.areaShape === "sphere" ? "sphere" : mech.areaShape, size: String(mech.areaFeet), width: "", height: "", units: "ft" };
  }
  const material = /\(([^)]*)\)/.exec(words.components)?.[1] ?? "";
  const text = [words.desc, words.higher ? `At Higher Levels. ${words.higher}` : ""].filter(Boolean).join("\n\n");
  const value: Json = {
    _id: foundryId(`${entry.name}|spell-doc`),
    name: entry.name,
    type: "spell",
    img: "icons/svg/explosion.svg",
    system: {
      description: { value: descriptionHtml(text, clearance, lost), chat: "" },
      source: sourceOf(clearance, book),
      activation: { type: activation.type, value: activation.value, condition: activation.condition ?? "" },
      duration: { value: duration.value, units: duration.units },
      range: { value: range.value, units: range.units, special: range.read ? "" : words.range },
      target: { template: range.template ?? { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" }, affects: { count: "", type: "creature", choice: false, special: "" } },
      level: words.level,
      school: SCHOOLS[words.school] ?? "evo",
      properties: [/\bV\b/.test(words.components) ? "vocal" : "", /\bS\b/.test(words.components) ? "somatic" : "", /\bM\b/.test(words.components) ? "material" : "", words.concentration ? "concentration" : "", words.ritual ? "ritual" : ""].filter(Boolean),
      materials: { value: material, consumed: entry.data.materialConsumed === true, cost: typeof entry.data.materialCostGp === "number" ? entry.data.materialCostGp : 0, supply: 0 },
      preparation: { mode: "prepared", prepared: false },
      uses: NO_USES,
      activities: activities(list),
    },
    effects: [],
    flags: flagsOf(clearance, lost),
  };
  return { value, lost };
}

function priceOf(cost: string): { value: number; denomination: string } | null {
  const match = /^([\d,.]+)\s*(cp|sp|ep|gp|pp)$/i.exec(cost.trim());
  return match ? { value: Number(match[1].replace(/,/g, "")), denomination: match[2].toLowerCase() } : null;
}

export function foundryItem(entry: ExportEntry, clearance: Clearance & { ok: true }, book: string): Written<Json> {
  const words = itemWords(entry.data);
  const lost: string[] = [];
  const price = words.cost ? priceOf(words.cost) : null;
  if (words.cost && !price) lost.push(`Cost "${words.cost}" is not in coins, so the price is left empty.`);
  if (Array.isArray(entry.data.effects) && entry.data.effects.length) lost.push("Its magic effects are in its text: Foundry applies them from active effects, which are not written.");
  if (entry.data.whenUsed) lost.push("What it does when used is in its text only.");
  const seed = `${entry.name}|item`;
  const common: Json = {
    description: { value: "", chat: "" },
    source: sourceOf(clearance, book),
    rarity: RARITIES[words.rarity] ?? "",
    attunement: words.attunement ? "required" : "",
    price: price ?? { value: 0, denomination: "gp" },
    weight: { value: words.weight ?? 0, units: "lb" },
    quantity: 1,
    uses: NO_USES,
  };
  let type = "loot";
  let system: Json;
  if (words.weapon) {
    type = "weapon";
    const category = words.weapon.category === "martial" ? "martial" : "simple";
    if (!["simple", "martial"].includes(words.weapon.category)) lost.push(`Its ${words.weapon.category} weapon category is set as simple.`);
    const dice = /^(\d+)d(\d+)$/.exec(words.weapon.dice);
    system = {
      ...common,
      type: { value: `${category}${words.weapon.ranged ? "R" : "M"}`, baseItem: "" },
      damage: { base: dice ? { number: Number(dice[1]), denomination: Number(dice[2]), bonus: "", types: [words.weapon.type], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } } : damagePart(words.weapon.dice || "1", words.weapon.type), versatile: {} },
      range: { value: words.weapon.range?.normal ?? null, long: words.weapon.range?.long ?? null, reach: null, units: "ft" },
      properties: [...words.weapon.properties.map((property) => PROPERTIES[property.toLowerCase()]).filter(Boolean), ...(words.bonus || words.kind === "magic_item" ? ["mgc"] : [])],
      magicalBonus: words.bonus || null,
      proficient: null,
      activities: activities([activity(seed, "attack", { type: "action", value: 1 }, { attack: { ability: "", bonus: "", critical: { threshold: null }, flat: false, type: { value: words.weapon.ranged ? "ranged" : "melee", classification: "weapon" } }, damage: { critical: { bonus: "" }, includeBase: true, parts: [] } })]),
    };
  } else if (words.armor) {
    type = "equipment";
    system = {
      ...common,
      type: { value: words.armor.category, baseItem: "" },
      armor: { value: words.armor.ac, dex: words.armor.category === "shield" ? null : (words.armor.dexCap ?? null), magicalBonus: words.acBonus || null },
      strength: words.armor.strength ?? null,
      properties: [...(words.armor.stealth ? ["stealthDisadvantage"] : []), ...(words.acBonus || words.kind === "magic_item" ? ["mgc"] : [])],
      activities: {},
    };
  } else if (typeof entry.data.heals === "string" && entry.data.heals) {
    type = "consumable";
    system = {
      ...common,
      type: { value: "potion", subtype: "" },
      uses: { spent: 0, max: "1", recovery: [], autoDestroy: true },
      activities: activities([activity(seed, "heal", { type: "action", value: 1 }, { healing: { ...damagePart(entry.data.heals, "healing"), types: ["healing"] }, consumption: { targets: [{ type: "itemUses", value: "1", target: "", scaling: { mode: "", formula: "" } }], scaling: { allowed: false, max: "" }, spellSlot: false } })]),
    };
  } else if (words.kind === "magic_item") {
    type = "equipment";
    system = { ...common, type: { value: "wondrous", baseItem: "" }, properties: ["mgc"], activities: {} };
  } else {
    system = { ...common, type: { value: "gear", subtype: "" }, properties: [], activities: {} };
  }
  // Its feature actions (src/lib/srd/feature-actions.ts), each its own
  // activity beside the item's own; its charges are the uses they spend.
  const actions = actionsOf(entry.data);
  if (actions.length) {
    const charges = Number((entry.data.charges as { max?: unknown } | undefined)?.max) || 0;
    if (charges) system.uses = { spent: 0, max: String(charges), recovery: [{ period: "dawn", type: "recoverAll", formula: "" }] };
    system.activities = { ...((system.activities as Json | undefined) ?? {}), ...activities(actionActivities(seed, actions, charges > 0, lost)) };
  }
  system.description = { value: descriptionHtml(words.desc, clearance, lost), chat: "" };
  return { value: { _id: foundryId(`${entry.name}|item-doc`), name: entry.name, type, img: "icons/svg/item-bag.svg", system, effects: [], flags: flagsOf(clearance, lost) }, lost };
}

const USE_ACTIVATION: Record<string, string> = { action: "action", bonus: "bonus", reaction: "reaction", none: "special" };

export function foundryFeat(entry: ExportEntry, clearance: Clearance & { ok: true }, book: string): Written<Json> {
  const words = featWords(entry.data);
  const lost: string[] = [];
  const uses = entry.data.uses && typeof entry.data.uses === "object" ? (entry.data.uses as Record<string, unknown>) : null;
  const effect = (uses?.effect ?? {}) as Record<string, unknown>;
  const count = typeof uses?.count === "number" ? uses.count : 0;
  const seed = `${entry.name}|feat`;
  const activation: Activation = { type: USE_ACTIVATION[String(uses?.action ?? "action")] ?? "action", value: uses?.action === "none" ? null : 1 };
  const spend = { targets: [{ type: "itemUses", value: "1", target: "", scaling: { mode: "", formula: "" } }], scaling: { allowed: false, max: "" }, spellSlot: false };
  const list: Json[] = [];
  if (count) {
    switch (effect.kind) {
      case "heal":
      case "heal_touch":
      case "temp_hp":
        list.push(activity(seed, "heal", activation, { consumption: spend, healing: { ...damagePart(String(effect.dice ?? "1"), "healing"), types: [effect.kind === "temp_hp" ? "temphp" : "healing"] } }));
        break;
      case "damage":
        list.push({ ...saveActivity(seed, activation, { ability: String(effect.save ?? "dex"), dc: null, damage: [{ dice: String(effect.dice ?? "1d6"), type: String(effect.type ?? "") }], half: true }), consumption: spend });
        break;
      case "condition":
        list.push({ ...saveActivity(seed, activation, { ability: String(effect.save ?? "wis"), dc: null, damage: [], half: false }), consumption: spend });
        lost.push(`A failed save leaves the ${String(effect.condition)} condition for a minute: Foundry applies it from an effect, which is not written.`);
        break;
      default:
        list.push(activity(seed, "utility", activation, { consumption: spend }));
    }
  }
  // Its feature actions, each its own activity, spending the feat's uses.
  list.push(...actionActivities(seed, actionsOf(entry.data), count > 0, lost));
  if (Array.isArray(entry.data.effects) && entry.data.effects.length) lost.push("Its standing effects are in its text: Foundry applies them from active effects, which are not written.");
  if (entry.data.runsAs) lost.push(`At the table it runs as ${String(entry.data.runsAs)}; Foundry reads only its own fields.`);
  return {
    value: {
      _id: foundryId(`${entry.name}|feat-doc`),
      name: entry.name,
      type: "feat",
      img: "icons/svg/upgrade.svg",
      system: {
        description: { value: descriptionHtml(words.desc, clearance, lost), chat: "" },
        source: sourceOf(clearance, book),
        type: { value: "feat", subtype: "" },
        requirements: words.prerequisite,
        uses: count ? { spent: 0, max: String(count), recovery: [{ period: uses?.recharge === "short" ? "sr" : "lr", type: "recoverAll", formula: "" }] } : NO_USES,
        activities: activities(list),
      },
      effects: [],
      flags: flagsOf(clearance, lost),
    },
    lost,
  };
}
