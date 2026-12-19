// A spellcaster's class features that change a casting (SRD 5.1):
//   - Sculpt Spells (School of Evocation 2): the evoker's evocation spares
//     up to 1 + the spell's level chosen creatures, who succeed on the save
//     and take no damage.
//   - Overchannel (School of Evocation 14): a wizard spell of 1st to 5th
//     level that deals damage deals its maximum. Used again before a long
//     rest, it costs the wizard 2d12 necrotic per spell level, 1d12 more per
//     level each further use, which nothing reduces.
//   - Signature Spells (wizard 20): two 3rd level spells, each cast once at
//     3rd level without a slot, back on a short rest.
// The counters live in the sheet's resources (src/lib/srd/class-resources.ts:
// overchannel, signature_spell_1, signature_spell_2).

import { featureParts } from "@/lib/roll-parts";
import { freeCastResourceId, freeCastRestOf, heldFreeCastId } from "@/lib/srd/feat-spells";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import { sheetAttacker, wordedCard } from "@/lib/dm/roll-card";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { holdsFeature } from "@/lib/srd/feature-names";

// ---- Sculpt Spells ----

// The characters an evoker's evocation spares: the ones named (or, with
// none named, every character caught), at most 1 + the spell's level.
export function sculptedIds(
  caster: CharacterSheet,
  school: string | null,
  spellLevel: number,
  caught: string[],
  named: string[] | undefined,
): string[] {
  if (!holdsFeature(caster, "sculpt spells") || (school ?? "").toLowerCase() !== "evocation") {
    return [];
  }
  const wanted = (named ?? caught).filter((id) => caught.includes(id) && id !== caster.id);
  return wanted.slice(0, 1 + Math.max(0, spellLevel));
}

// ---- Overchannel ----

// Whether this casting may be overchanneled, or why not.
export function overchannelProblem(caster: CharacterSheet, facts: SpellFacts | null, dealsDamage: boolean): ToolError | null {
  if (!holdsFeature(caster, "overchannel")) {
    return { error: `${caster.name} does not have Overchannel (School of Evocation, 14th level). Ask the player whether to cast it without Overchannel.`, retry: true };
  }
  if (!facts || facts.level < 1 || facts.level > 5) {
    return { error: "Overchannel works on a wizard spell of 1st through 5th level. Ask the player whether to cast it without Overchannel.", retry: true };
  }
  if (facts.classes?.length && !facts.classes.some((entry) => entry.toLowerCase() === "wizard")) {
    return { error: `Overchannel works on a wizard spell, and ${facts.name} is not one. Ask the player whether to cast it without Overchannel.`, retry: true };
  }
  if (!dealsDamage) {
    return { error: `Overchannel maximizes damage, and ${facts.name} deals none. Ask the player whether to cast it without Overchannel.`, retry: true };
  }
  return null;
}

// Spends a use of Overchannel after the cast: the first since a long rest is
// free, each later one costs necrotic damage no resistance or immunity
// touches. Returns the line for the tool result.
export function payOverchannel(campaign: Campaign, turn: DmTurn, casterId: string, spellLevel: number): string {
  const sheet = getSheetById(casterId);
  if (!sheet) {
    return "";
  }
  const used = sheet.resources?.overchannel?.used ?? 0;
  const resources = { ...sheet.resources, overchannel: { max: sheet.resources?.overchannel?.max ?? 99, used: used + 1 } };
  const spent = patchSheet(sheet.id, { resources });
  if (used === 0) {
    // The later uses publish with the damage they cost; the free one has
    // nothing after it that does (issue #1430).
    if (spent) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: spent });
    }
    return `Overchannel: ${sheet.name} deals the spell's maximum damage; the next use before a long rest will cost them.`;
  }
  const dice = `${(used + 1) * spellLevel}d12`;
  // A cost to the caster's own hit points: their own roll.
  const rolled = wordedCard(campaign, turn, sheet.id, "damage", featureParts("Overchannel"), dice, sheetAttacker(sheet)).total;
  // Typeless on purpose: the SRD says this damage ignores resistance and
  // immunity.
  applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { amount: rolled, reason: "Overchannel" });
  return `Overchannel again before a long rest: ${sheet.name} takes ${rolled} necrotic damage (${dice}), which nothing reduces.`;
}

// ---- Signature Spells ----

const SIGNATURE = /^signature spells?\s*[:(-]\s*(.+?)\)?$/i;

// The counter that pays for this spell as a Signature Spell, or null: the
// spell is one of the two the feature names, cast at 3rd level, and its
// counter is unspent.
export function signatureCounter(
  sheet: Pick<CharacterSheet, "features" | "resources">,
  facts: SpellFacts | null,
  named: number | undefined,
): string | null {
  if (!facts || facts.level !== 3 || (named !== undefined && named !== 3)) {
    return null;
  }
  // Every feature that names them, in order: one "Signature Spells:
  // Fireball, Counterspell", or one pick each as the builder and the level-up
  // write them ("Signature Spells: Fireball", src/lib/srd/options.ts).
  const spells = sheet.features
    .flatMap((feature) => (SIGNATURE.exec(feature.name.trim())?.[1] ?? "").split(/,|\band\b/))
    .map(textKey)
    .filter(Boolean);
  const index = spells.indexOf(textKey(facts.name));
  if (index < 0 || index > 1) {
    return null;
  }
  const id = `signature_spell_${index + 1}`;
  const state = sheet.resources?.[id];
  return state && state.used >= state.max ? null : id;
}

// The counter that pays for this spell as a feat's free cast, or null: the
// sheet holds a "Free cast: <spell> (<feat>)" feature for it (so the counter
// exists), the cast is at the spell's own level, and the use is unspent.
export function freeCastCounter(
  sheet: Pick<CharacterSheet, "resources"> & { features?: CharacterSheet["features"] },
  spell: string,
  facts: SpellFacts | null,
  named: number | undefined,
): string | null {
  if (facts && named !== undefined && named !== facts.level) {
    return null;
  }
  // The feature that names the spell says which counter (at will, a short
  // rest's, a long rest's); one cast at will needs none.
  const heldId = heldFreeCastId(sheet.features, facts?.name ?? spell) ?? heldFreeCastId(sheet.features, spell);
  if (heldId && freeCastRestOf(heldId) === "at will") {
    return heldId;
  }
  for (const id of [heldId, freeCastResourceId(facts?.name ?? spell)]) {
    const state = id ? sheet.resources?.[id] : undefined;
    if (id && state && state.used < state.max) {
      return id;
    }
  }
  return null;
}

// The resources after a Signature Spell is cast.
export function spendSignature(
  resources: CharacterSheet["resources"],
  id: string,
): NonNullable<CharacterSheet["resources"]> {
  const state = resources?.[id];
  return { ...(resources ?? {}), [id]: { max: state?.max ?? 1, used: (state?.used ?? 0) + 1 } };
}
