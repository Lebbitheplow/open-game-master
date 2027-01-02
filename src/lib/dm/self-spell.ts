// A spell whose range is Self and that touches nobody else: Misty Step,
// Shield, Fire Shield, Disguise Self. "Spells that create cones or lines of
// effect that originate from you also have a range of self", and so have a
// few that let the caster turn on others (Eyebite, Vampiric Touch): those
// force a save, make an attack or fill an area, and are no part of this.
//
// Told by the spell's own rules first, then by its text, for one the engine
// has no rules for: a spell that touches others says what they save against.
import { findSpellByName, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { grantedCastOf } from "@/lib/dm/cast-rules";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { takeItemCast } from "@/lib/srd/item-cast-credit";

export function castOnSelfAlone(spell: string, authors: string[]): boolean {
  const facts = spellFactsFor(spell, authors);
  if (facts?.range.kind !== "self" || facts.range.areaFeet) {
    return false;
  }
  const mech = spellMechanicsFor({ spell, userIds: authors })?.mech;
  if (mech?.save || mech?.attack || mech?.resolution === "auto" || mech?.resolution === "heal" || (mech?.buff && mech.buff.target !== "self")) {
    return false;
  }
  return !/saving throw/i.test(String(findSpellByName(spell, authors)?.data.desc ?? ""));
}

// The refusal of such a spell aimed at another creature. `instead`: what the
// call should have been.
export function selfSpellRefusal(casterName: string, spell: string, authors: string[], instead: string): ToolError | null {
  return castOnSelfAlone(spell, authors)
    ? { error: `${spell} has a range of Self: ${casterName} is the only one it is cast on. Nothing was spent; ${instead}`, retry: true }
    : null;
}

export const CAST_ON_THEMSELF = "cast it on the caster with use_spell_slot, or name a spell that reaches the target.";

// A casting that reaches its caster alone, whatever the spell's own range: an
// invocation's ("You can cast mage armor on yourself at will", Ascendant
// Step's levitate) and an item's (Boots of Levitation, item-spells.ts
// selfOnly) while it pays. Asked by the tools that lay a spell on somebody.
export function onThemselvesProblem(sheet: CharacterSheet, spell: string, named: string, authors: string[]): ToolError | null {
  const item = takeItemCast(sheet.id, spell, { dryRun: true });
  if (item) {
    return item.selfOnly ? { error: `${item.item} casts ${named} on ${sheet.name} alone, and on nobody else. Nothing more was spent.`, refused: "rules" } : null;
  }
  const granted = grantedCastOf(sheet, spell, spellFactsFor(spell, authors));
  return granted?.selfOnly
    ? { error: `${sheet.name} casts ${named} through ${granted.source} on themselves only; another creature takes it from a slot of a spell they know. Nothing was spent.`, refused: "rules" }
    : null;
}
