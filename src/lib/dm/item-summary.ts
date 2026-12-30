// One line per carried magic item for the GAME STATE block: what it is, what
// the engine applies from it, whether it is worn and attuned, and its
// charges. For an item the engine only narrates, the pack's own first
// sentence, so the model narrates it from the text rather than from memory.
// For the narrator's prompt (src/lib/dm/prompt.ts), which owns where it is
// shown.

import { describeSituational } from "@/lib/srd/situational-bonus";
import { isBookItem, itemText, type EntryOf } from "@/lib/dm/item-text";
import { chargeMax, chargeRuleOf, chargesLeft } from "@/lib/dm/item-charges";
import { armorNamed, armorOfRow, isWorn } from "@/lib/srd/armor";
import { oneOfKind, wearSlotOf, wornButIdle } from "@/lib/srd/wear-slots";
import { baseUnsaid, gearDefOfRow, type GearDef } from "@/lib/srd/magic-gear";
import { matchMagicItem, type MagicItemEffect } from "@/lib/srd/magic-items";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { isSpellStorer, storedSpellsLine } from "@/lib/srd/spell-storing";
import { unsaidKinds } from "@/lib/srd/item-families";
import { magicItemBonus } from "@/lib/srd/item-row";
import { isTack, onMount } from "@/lib/srd/tack";

function effectWords(effect: MagicItemEffect): string {
  switch (effect.kind) {
    case "ac_bonus":
      return `+${effect.amount} AC`;
    case "ac_unarmored":
      return `+${effect.amount} AC without armor`;
    case "ac_base":
      return `AC ${effect.base} + DEX without armor`;
    case "save_bonus":
      return `+${effect.amount} saves`;
    case "set_ability":
      return `${effect.ability.toUpperCase()} ${effect.score}`;
    case "resistance":
      return `resists ${effect.types.join(", ")}`;
    case "increase_ability":
      return `${effect.ability.toUpperCase()} +${effect.amount} (max ${effect.max})`;
    case "spell_attack_bonus":
      return effect.amount === "named" ? "spell attacks +its bonus" : `+${effect.amount} spell attacks${effect.classes ? ` (${effect.classes.join(" or ")})` : ""}`;
    case "spell_dc_bonus":
      return `+${effect.amount} spell save DC`;
    case "spell_save_advantage":
      return "advantage on saves against spells";
    case "immunity":
      return `immune to ${effect.types.join(", ")} damage`;
    case "condition_immunity":
      return `immune to ${effect.conditions.join(", ")}`;
    case "speed":
      return `${effect.mode} ${effect.feet === "walk" ? "= walking" : `${effect.feet} ft`}`;
    case "situational":
      return describeSituational(effect);
    case "weapon_rider":
      return `${effect.weapons.join(", ")}${effect.proficient ? ": proficient" : ""}${effect.unarmed ? `, 1${effect.unarmed.die} ${effect.unarmed.damageType}` : ""}${effect.attack ? `, +${effect.attack} to hit${effect.ranged ? " at range" : ""}` : ""}${effect.damage ? `, +${effect.damage} damage${effect.ranged ? " at range" : ""}` : ""}`;
  }
}

// The first sentence of a magic item's text (item-text.ts), and whether there
// is more of it: a line that gave the opening as if it were the whole had the
// GM rule that an item lacks what its next sentence says (issue 1668).
function narrated(item: EquipmentItem, entryOf?: EntryOf): string | null {
  const text = itemText(item, entryOf)?.replace(/\s+/g, " ");
  if (!text) {
    return null;
  }
  const first = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  const said = first.length > 160 ? `${first.slice(0, 157)}...` : first;
  // A workshop weapon or suit is swung and worn by its own block, so its line
  // is not called narrated: only its text is.
  const marks = [...(item.gear?.weapon || item.gear?.armor ? [] : ["narrated"]), ...(said.length < text.length ? ["its text says more"] : [])];
  return marks.length ? `${said} (${marks.join("; ")})` : said;
}

// What a magic suit changes of the one it is built on, as the armor engine
// applies it (armor.ts armorOfRow).
function suitWords(def: GearDef | null): string[] {
  const riders = def?.armor;
  if (!def || !riders) {
    return [];
  }
  const suit = armorNamed(def.base?.name ?? "");
  const caps = (["medium", "heavy"] as const).filter((category) => riders.dexCap?.[category] !== undefined);
  // Both, where the name has not said which suit it is.
  const said = def.base?.of ? caps : caps.filter((category) => category === suit?.category);
  return [
    ...said.map((category) => `up to +${riders.dexCap?.[category]} DEX to AC${def.base?.of ? ` as ${category} armor` : ""}`),
    ...(riders.noStrength ? ["no Strength requirement"] : []),
    ...(riders.noStealthPenalty ? ["no Stealth disadvantage"] : []),
    ...(riders.asLight ? ["worn as light armor, all of DEX to AC"] : []),
    ...(riders.critProof ? ["critical hits on the wearer are normal hits"] : []),
  ];
}

// "Flame Tongue: longsword, +2d6 fire; attuned, worn" or null for an
// ordinary item. `equipment` is the whole pack the item is in: whether it is
// worn is read the armor engine's way, and a worn second cloak says its magic
// is not in effect (src/lib/srd/wear-slots.ts), so the model does not narrate
// both.
//
// `entryOf` finds the workshop entry a line is, for the text of an item whose
// author gave it no mechanics.
export function magicItemLine(item: EquipmentItem, equipment: readonly EquipmentItem[] = [item], entryOf?: EntryOf): string | null {
  // A workshop item's own magic rides on its line (gearDefOfRow); its effects
  // are the ones magic-items.ts reads off the same line.
  const def = gearDefOfRow(item);
  const listed = item.gear?.magic ? null : matchMagicItem(item);
  const worn = item.gear?.magic ? { effects: item.gear.magic.effects, requiresAttunement: item.gear.magic.requiresAttunement } : listed;
  // A Belt of Giant Strength whose giant nobody named gives nothing until its
  // name says which it is. A suit whose kind nobody named (Dragon Scale Mail,
  // Armor of Resistance) still gives its armor, and lacks the rest.
  const kinds = unsaidKinds(item);
  const settle = kinds ? `until its kind is said (${kinds.join(", ")}): settle which it is, then remove_item it and grant_item it by that name` : null;
  if (settle && !def?.base) {
    return `${item.name}: gives nothing ${settle}`;
  }
  if (!def && !worn && !magicItemBonus(item.name)) {
    const sentence = narrated(item, entryOf);
    return sentence ? `${item.name}: ${sentence}` : null;
  }
  const parts: string[] = [];
  if (def?.base) {
    const suit = def.base.kind === "armor" && baseUnsaid(item, def) ? armorNamed(def.base.name) : null;
    // Its category too: told only "chain mail", a model called it medium armor
    // and gave it the medium suit's Dexterity.
    const unsaid = suit ? ` (${suit.category} armor; its name says no suit, so it is run as this one until it does)` : "";
    parts.push(`${def.base.name.toLowerCase()}${unsaid}`);
  }
  const weapon = def?.weapon;
  if (weapon?.bonus) {
    parts.push(`+${weapon.bonus} to hit and damage`);
  }
  for (const extra of weapon?.extra ?? []) {
    parts.push(`+${extra.dice} ${extra.type === "weapon" ? "damage" : extra.type}${extra.vs ? ` vs ${extra.vs.join("/")}` : ""}`);
  }
  const armor = armorOfRow(item);
  parts.push(...suitWords(def));
  if (def?.armor?.rangedAc) {
    parts.push(`+${def.armor.rangedAc} AC against ranged attacks`);
  }
  if (armor && armor.bonus) {
    parts.push(`+${armor.bonus} AC`);
  }
  for (const effect of worn?.effects ?? []) {
    parts.push(effectWords(effect));
  }
  if (settle) {
    parts.push(`no resistance ${settle}`);
  }
  if (isSpellStorer(item)) {
    parts.push(storedSpellsLine(item));
  }
  if (item.copiedSpells?.length) {
    parts.push(`a spare spellbook with copies of ${item.copiedSpells.join(", ")}`);
  }
  const rule = chargeRuleOf(item);
  if (rule) {
    const most = chargeMax(rule);
    parts.push(`${chargesLeft(item, rule, most)}/${most} ${rule.unit ?? "charge"}s`);
  }
  // A property used and not back yet (a Staff of Thunder and Lightning's
  // Thunderclap until dawn), so the GM does not narrate it again.
  for (const [power, left] of Object.entries(item.powerCharges ?? {})) {
    if (left === 0) {
      parts.push(`${power} spent`);
    }
  }
  const state: string[] = [];
  if (weapon?.kindles) {
    state.push(item.ablaze ? "ablaze" : "not lit, so no fire yet (use_item: a bonus action and its command word)");
  }
  if (item.attuned) {
    state.push("attuned");
  } else if (item.attuning) {
    // One item a rest (rest-logic.ts settleAttuning).
    state.push(equipment.find((entry) => entry.attuning) === item ? "attuning at the next rest" : "waiting for a short rest of its own to attune");
  } else if (def?.requiresAttunement || worn?.requiresAttunement) {
    state.push("not attuned");
  }
  // A row the sheet offers no wear toggle (noWear: a Crystal Ball, a Cube of
  // Force) is never said to be worn: nothing puts it on.
  const idle = wornButIdle(item, equipment);
  if (isTack(item)) {
    // On the animal, or dead weight in the pack (src/lib/srd/tack.ts).
    state.push(onMount(item) ? "on the mount" : "packed, not on the mount");
  } else if (idle) {
    state.push(`worn, not in effect (${oneOfKind(idle) ?? "one of its kind"} at a time)`);
  } else if (isWorn(item, equipment) && !(listed?.noWear && !wearSlotOf(item))) {
    state.push("worn");
  }
  // An item in the table only for its attunement has nothing above to say, so
  // the model still gets the pack's sentence to narrate it from.
  // Another document's item whose base is all the engines read of it says what
  // it is as well, and one with more to it than its numbers says so: "hide, +1
  // AC" was all the GM had of a suit that lets its wearer grapple.
  const told = parts.length - (def?.base ? 1 : 0) > 0;
  const beyond = (def ?? worn) && !item.gear && !isBookItem(def ?? listed ?? item) ? narrated(item, entryOf) : null;
  if (beyond && !told) {
    parts.push(beyond);
  } else if (beyond) {
    state.push("its text says more");
  }
  const says = parts.join(", ") || narrated(item, entryOf) || "magic";
  return `${item.name}: ${says}${state.length ? `; ${state.join(", ")}` : ""}`;
}
