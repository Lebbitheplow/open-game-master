// A spell whose range is Self and that touches nobody else: Misty Step,
// Shield, Fire Shield, Disguise Self. "Spells that create cones or lines of
// effect that originate from you also have a range of self", and so have a
// few that let the caster turn on others (Eyebite, Vampiric Touch): those
// force a save, make an attack or fill an area, and are no part of this.
//
// Told by the spell's own rules first, then by its text, for one the engine
// has no rules for: a spell that touches others says what they save against.
import { findSpellByName, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import type { ToolError } from "@/lib/dm/tool-errors";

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
