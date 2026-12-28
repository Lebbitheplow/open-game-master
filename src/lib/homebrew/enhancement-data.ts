import { text, type Raw } from "@/lib/homebrew/coerce";
import { checkCraftCost, type CraftCost } from "@/lib/homebrew/craft-cost";
import { weaponRidersSchema } from "@/lib/homebrew/item-magic-schema";
import type { FeatureAction } from "@/lib/srd/feature-actions";
import { gearActions } from "@/lib/srd/workshop-actions-registry";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { mergeWeaponRiders, type WeaponRiders } from "@/lib/srd/magic-gear";
import { matchArmor } from "@/lib/srd/armor";
import { itemCategory, type CategoryItem } from "@/lib/srd/item-category-logic";
import { textKey } from "@/lib/language/text-logic";

// An enhancement (the living world build-out, Dec 2026): something laid on
// an item a character already owns, or on the character for one that takes
// no slot. Its author names what it is ("rune", "enchantment", "tattoo",
// "inscription"); the engine knows only what it adds, in the words a
// workshop item already speaks: standing effects (a conditional one is the
// "ask at roll time" kind), weapon riders, and actions played as Hand cards
// (src/lib/srd/feature-actions.ts).
//
// It changes one inventory row (EquipmentItem.enhancements, written by the
// server) and every engine reads it through that row's `enhanced` snapshot
// (src/lib/db/homebrew.ts hydrateHomebrewGear). One laid on the body is held
// as a feature of that name (src/lib/db/table-uses.ts, owner "mark"), so its
// effects and actions reach the sheet the way a feat's do. Pure.

// What it may go on. "body" is the character: no slot, no item.
export const ENHANCE_TARGETS = ["melee", "ranged", "armor", "shield", "magic", "any", "body"] as const;
export type EnhanceTarget = (typeof ENHANCE_TARGETS)[number];

// The kinds of effect an enhancement may add: an item's, less a score set
// outright (a belt's or a headband's whole magic, not an addition).
export const ENHANCE_EFFECT_KINDS: readonly MagicItemEffect["kind"][] = [
  "ac_bonus", "ac_unarmored", "save_bonus", "resistance", "immunity", "condition_immunity",
  "spell_attack_bonus", "spell_dc_bonus", "spell_save_advantage", "speed", "weapon_rider", "situational",
];

export const ENHANCE_LIMITS = {
  nounMax: 30,
  effectsMax: 4,
  // How many an item holds unless its own entry says otherwise
  // (item-data.ts `enhanceSlots`), and the most it may say.
  slotsDefault: 1,
  slotsMax: 6,
  // How many a character carries on the body. The SRD's three attunements
  // are the game's own measure of how much magic one creature bears.
  bodyMax: 3,
} as const;

export type EnhancementDef = {
  noun: string;
  appliesTo: EnhanceTarget[];
  cost?: CraftCost;
  effects: MagicItemEffect[];
  weaponRiders?: WeaponRiders;
  actions: FeatureAction[];
};

type EffectReader = (raw: unknown) => MagicItemEffect[];

// The entry as stored, or why it cannot be kept. Actions are checked whole
// by feature-action-data.ts after this, as every kind's are.
export function normalizeEnhancementData(raw: unknown, readEffects: EffectReader): { data: Raw } | { error: string } {
  const source = (raw ?? {}) as Raw;
  const appliesTo = (Array.isArray(source.appliesTo) ? source.appliesTo : [])
    .map(String)
    .filter((target, index, all): target is EnhanceTarget => (ENHANCE_TARGETS as readonly string[]).includes(target) && all.indexOf(target) === index);
  if (!appliesTo.length) {
    return { error: "Pick what it can be laid on: a kind of item, or the body." };
  }
  // The body takes no item, so it stands alone.
  const targets = appliesTo.includes("body") ? (["body"] as EnhanceTarget[]) : appliesTo;
  const effects = readEffects(source.effects).filter((effect) => ENHANCE_EFFECT_KINDS.includes(effect.kind)).slice(0, ENHANCE_LIMITS.effectsMax);
  const data: Raw = {
    desc: text(source.desc, 20_000),
    noun: text(source.noun, ENHANCE_LIMITS.nounMax) || "enhancement",
    appliesTo: targets,
    effects,
  };
  // Stored as `craft`: an item's `cost` is its price in words.
  const cost = checkCraftCost(source.craft);
  if (cost) data.craft = cost;
  if (source.weaponRiders && typeof source.weaponRiders === "object" && !targets.includes("body")) {
    const parsed = weaponRidersSchema.safeParse(source.weaponRiders);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `Its weapon magic ${issue?.path.join(".") ?? ""} ${issue?.message ?? "is not valid"}.`.replace(/\s+/g, " ") };
    }
    if (Object.keys(parsed.data).length) data.weaponRiders = parsed.data;
  }
  return { data };
}

export function readEnhancement(data: Raw): EnhancementDef {
  const appliesTo = (Array.isArray(data.appliesTo) ? data.appliesTo : []).filter((target): target is EnhanceTarget => (ENHANCE_TARGETS as readonly string[]).includes(String(target)));
  return {
    noun: text(data.noun, ENHANCE_LIMITS.nounMax) || "enhancement",
    appliesTo,
    ...(checkCraftCost(data.craft) ? { cost: checkCraftCost(data.craft) as CraftCost } : {}),
    effects: Array.isArray(data.effects) ? (data.effects as MagicItemEffect[]) : [],
    ...(data.weaponRiders && typeof data.weaponRiders === "object" ? { weaponRiders: data.weaponRiders as WeaponRiders } : {}),
    actions: gearActions(data.actions),
  };
}

// The words the targets go by, for the picker and for a refusal.
export const ENHANCE_TARGET_WORDS: Record<EnhanceTarget, string> = {
  melee: "a melee weapon",
  ranged: "a ranged weapon",
  armor: "a suit of armour",
  shield: "a shield",
  magic: "a magic item",
  any: "any item",
  body: "the body (no item)",
};

type Row = CategoryItem & { gear?: CategoryItem["gear"] & { armor?: unknown; enhanceSlots?: unknown } };

// Whether an item is something this enhancement goes on.
export function enhancementFits(def: Pick<EnhancementDef, "appliesTo">, row: Row): boolean {
  if (def.appliesTo.includes("body")) return false;
  if (def.appliesTo.includes("any")) return true;
  const category = itemCategory(row);
  const armorCategory = (row.gear?.armor as { category?: string } | undefined)?.category ?? matchArmor(row)?.category;
  return def.appliesTo.some((target) => {
    switch (target) {
      case "melee":
      case "ranged":
      case "magic":
        return category === target;
      case "armor":
        return category === "armor" && armorCategory !== "shield";
      case "shield":
        return armorCategory === "shield";
      default:
        return false;
    }
  });
}

// How many enhancements a row holds: its workshop entry's word, else one.
export function enhanceSlotsOf(row: Row): number {
  const own = Number(row.gear?.enhanceSlots);
  return Number.isFinite(own) && own >= 0 ? Math.min(ENHANCE_LIMITS.slotsMax, Math.round(own)) : ENHANCE_LIMITS.slotsDefault;
}

// Why this enhancement cannot go on this row, or null.
export function enhanceProblem(
  name: string,
  def: Pick<EnhancementDef, "appliesTo" | "noun">,
  row: Row & { enhancements?: ReadonlyArray<{ name: string }> },
): string | null {
  if (def.appliesTo.includes("body")) {
    return `${name} is laid on the body, not on an item.`;
  }
  if (!enhancementFits(def, row)) {
    return `${name} goes on ${def.appliesTo.map((target) => ENHANCE_TARGET_WORDS[target]).join(" or ")}, and ${row.name} is not one.`;
  }
  const held = row.enhancements ?? [];
  if (held.some((entry) => textKey(entry.name) === textKey(name))) {
    return `${row.name} already bears ${name}.`;
  }
  const slots = enhanceSlotsOf(row);
  if (held.length >= slots) {
    return slots === 0
      ? `${row.name} takes no ${def.noun}.`
      : `${row.name} holds ${slots === 1 ? "one" : slots} at most, and bears ${held.map((entry) => entry.name).join(", ")}.`;
  }
  return null;
}

// What a row's enhancements add, as the engines read it.
export type EnhancedSnapshot = {
  names: string[];
  effects: MagicItemEffect[];
  weaponRiders?: WeaponRiders;
  actions: FeatureAction[];
};

export function enhancedSnapshot(entries: ReadonlyArray<{ name: string; def: EnhancementDef }>): EnhancedSnapshot | null {
  if (!entries.length) return null;
  const out: EnhancedSnapshot = { names: [], effects: [], actions: [] };
  for (const { name, def } of entries) {
    out.names.push(name);
    out.effects.push(...def.effects);
    if (def.weaponRiders) out.weaponRiders = mergeWeaponRiders(out.weaponRiders, def.weaponRiders);
    for (const action of def.actions) {
      if (!out.actions.some((held) => textKey(held.name) === textKey(action.name))) out.actions.push(action);
    }
  }
  return out;
}

// One line for the workshop list: "rune, on a melee weapon or a shield:
// resists fire".
export function describeEnhancement(def: EnhancementDef, effectWords: (effect: MagicItemEffect) => string): string {
  const where = def.appliesTo.map((target) => (target === "body" ? "the body" : ENHANCE_TARGET_WORDS[target])).join(" or ");
  const what = [
    ...def.effects.map(effectWords),
    ...(def.weaponRiders?.bonus ? [`+${def.weaponRiders.bonus} to hit and damage`] : []),
    ...(def.weaponRiders?.extra ?? []).map((extra) => `+${extra.dice} ${extra.type === "weapon" ? "damage" : extra.type}`),
    ...def.actions.map((action) => action.name),
  ];
  return `${def.noun}, on ${where}${what.length ? `: ${what.join(", ")}` : ""}`;
}
