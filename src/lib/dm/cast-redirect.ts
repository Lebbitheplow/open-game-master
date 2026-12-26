// Where a spell sent to the wrong cast tool belongs: an attack-roll spell
// to pc_attack, a save spell to cast_at_enemy or aoe_damage, a buff to
// cast_buff, healing to heal. Split out of cast-at-enemy.ts, which
// re-exports it; pure, so every cast tool may ask it.

import type { ResolvedSpellMech } from "@/lib/content";
import type { ToolError } from "@/lib/dm/tool-errors";

// Where healing or a buff goes when who it lands on has no sheet and is no
// enemy of a fight: a villager, a dog met on the road (issue 1568). heal and
// cast_buff write to a sheet, and use_spell_slot sent both back to them, so
// no call could cast the spell and it was told with nothing spent.
export const NPC_CAST = "If it lands on someone with no sheet (a villager, an animal met on the road), cast it with use_spell_slot and onNpc naming them.";

// The redirect a mis-aimed cast gets when the content pack knows how the
// spell actually resolves. Null = this tool is the right one.
export function castRedirect(
  resolved: ResolvedSpellMech | null,
  // "slot" is use_spell_slot, which resolves no spell's effect (slotRedirect).
  expected: "save" | "buff" | "attack" | "slot",
): ToolError | null {
  if (!resolved || resolved.mech.resolution === expected) {
    return null;
  }
  const { name, mech } = resolved;
  switch (mech.resolution) {
    case "attack":
      return { error: `${name} is an attack-roll spell; resolve it with pc_attack (spell="${name}").`, retry: true };
    case "save":
      return { error: `${name} forces a saving throw; resolve it with cast_at_enemy (or aoe_damage for several targets).`, retry: true };
    case "buff":
      return { error: `${name} grants an effect, it forces no save; cast it with cast_buff.`, retry: true };
    case "heal":
      return { error: `${name} heals; resolve it with heal (spell="${name}", casterId, and the slot level): the server spends the slot and rolls the dice.`, retry: true };
    case "summon":
      return { error: `${name} conjures creatures; cast it with cast_buff, the creature in variant: the server brings them in with their stat blocks.`, retry: true };
    case "auto":
      // Magic Missile through cast_at_enemy is tolerated: no save rolls.
      return expected === "save" ? null : { error: `${name} hits automatically; resolve it with cast_at_enemy.`, retry: true };
    case "utility":
      return { error: `${name} has no attack, save, damage, or buff to resolve; spend the slot with use_spell_slot and narrate its effect.`, retry: true };
  }
}

// use_spell_slot spends the slot and resolves nothing. Out of a fight a spell
// another tool rolls or applies is sent to that tool before anything is spent
// (audit of 2026-12-06, B8): Cure Wounds through it answered ok and healed
// nobody, and the heal sent after it spent a second slot. A buff the server
// holds no effect of stays, since cast_buff itself sends it here; so do a
// utility spell and a summoning, which the cast guard answers, and an attack
// or a save spell (below). `stranger`: who it lands on has no sheet
// (use_spell_slot's onNpc), so no other tool can carry it.
export function slotRedirect(resolved: ResolvedSpellMech | null, stranger = false): ToolError | null {
  if (!resolved) {
    return null;
  }
  const { mech } = resolved;
  // An attack or a save spell stays: its own tools aim at an enemy in a
  // fight, and out of one the slot spent here is the whole of what the
  // server does for Charm Person on an innkeeper or Fire Bolt at a rope.
  // Sending those on would leave them no door but starting a fight.
  const elsewhere = mech.resolution === "heal" || (mech.resolution === "buff" && Boolean(mech.buff || mech.cures || mech.dispel));
  // A buff that is its caster's alone reaches nobody else, sheet or none.
  const othersToo = mech.resolution === "heal" || mech.buff?.target !== "self";
  const redirect = elsewhere && !(stranger && othersToo) ? castRedirect(resolved, "slot") : null;
  return redirect ? { error: `${redirect.error} Nothing was spent.${othersToo ? ` ${NPC_CAST}` : ""}`, retry: true } : null;
}
