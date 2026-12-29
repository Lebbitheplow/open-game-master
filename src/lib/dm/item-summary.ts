// One line per carried magic item for the GAME STATE block: what it is, what
// the engine applies from it, whether it is worn and attuned, and its
// charges. For an item the engine only narrates, the pack's own first
// sentence, so the model narrates it from the text rather than from memory.
// For the narrator's prompt (src/lib/dm/prompt.ts), which owns where it is
// shown.

import { describeSituational } from "@/lib/srd/situational-bonus";
import { searchItems } from "@/lib/content";
import { bundledItemRows } from "@/lib/rulebook/catalog-rows";
import { chargeMax, chargeRuleOf, chargesLeft } from "@/lib/dm/item-charges";
import { armorOfRow, isWorn } from "@/lib/srd/armor";
import { oneOfKind, wearSlotOf, wornButIdle } from "@/lib/srd/wear-slots";
import { gearDefOfRow } from "@/lib/srd/magic-gear";
import { matchMagicItem, type MagicItemEffect } from "@/lib/srd/magic-items";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { isSpellStorer, storedSpellsLine } from "@/lib/srd/spell-storing";
import { unsaidKinds } from "@/lib/srd/item-families";
import { isWorkshopRow, magicItemBonus, rowName } from "@/lib/srd/item-row";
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

// A magic item's text, whole, on one line: the content pack's row, else the
// bundled SRD 5.1 book's page (src/lib/rulebook/catalog-rows.ts). The pack
// marks italics with underscores and the book with asterisks; both are
// dropped, as the model reads them as text.
function rowText(name: string): string {
  const wanted = textKey(name);
  const row =
    // By its own name, whatever it needs: the hero holds it already.
    searchItems({ q: name.trim(), kind: "magic_item", limit: 5, unoffered: true }).find((item) => textKey(item.name) === wanted) ??
    bundledItemRows(name.trim()).find((item) => textKey(item.name) === wanted);
  return String(row?.data?.desc ?? "")
    .replace(/(\*+|_+)(?=\S)([^*_]+?)(?<=\S)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
}

// The first sentence of that text, so a table with no pack still tells the
// model what a Bag of Holding does instead of calling it "magic".
function itemSentence(name: string): string | null {
  const desc = rowText(name);
  if (!desc) {
    return null;
  }
  const first = desc.split(/(?<=[.!?])\s+/)[0] ?? desc;
  return first.length > 160 ? `${first.slice(0, 157)}...` : first;
}

// The whole text of the published magic item a carried line is, for a reader
// that asks about that item (src/lib/dm/ask.ts): the line above is one
// sentence of it, and the rule a question turns on is often a later one.
// Agile Armor's first sentence says it is less bulky; its second and third
// are the Dexterity caps (issue 1668). Null for an ordinary item, a workshop
// entry (not the published item it may share a name with) and a line nobody
// has identified, whose row is the party's secret.
export function itemText(item: EquipmentItem): string | null {
  if (isWorkshopRow(item) || item.identified === false) {
    return null;
  }
  return rowText(rowName(item)) || null;
}

// "Flame Tongue: longsword, +2d6 fire; attuned, worn" or null for an
// ordinary item. `equipment` is the whole pack the item is in: whether it is
// worn is read the armor engine's way, and a worn second cloak says its magic
// is not in effect (src/lib/srd/wear-slots.ts), so the model does not narrate
// both.
export function magicItemLine(item: EquipmentItem, equipment: readonly EquipmentItem[] = [item]): string | null {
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
    // A workshop entry is not the published item it may share a name with.
    const sentence = isWorkshopRow(item) ? null : itemSentence(rowName(item));
    return sentence ? `${item.name}: ${sentence} (narrated)` : null;
  }
  const parts: string[] = [];
  if (def?.base) {
    parts.push(def.base.name.toLowerCase());
  }
  const weapon = def?.weapon;
  if (weapon?.bonus) {
    parts.push(`+${weapon.bonus} to hit and damage`);
  }
  for (const extra of weapon?.extra ?? []) {
    parts.push(`+${extra.dice} ${extra.type === "weapon" ? "damage" : extra.type}${extra.vs ? ` vs ${extra.vs.join("/")}` : ""}`);
  }
  const armor = armorOfRow(item);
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
  const sentence = parts.length || isWorkshopRow(item) ? null : itemSentence(rowName(item));
  const says = parts.join(", ") || (sentence ? `${sentence} (narrated)` : "magic");
  return `${item.name}: ${says}${state.length ? `; ${state.join(", ")}` : ""}`;
}
