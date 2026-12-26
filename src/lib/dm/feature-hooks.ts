// The features that act outside a counter's spend: what a kill, a roll of
// initiative or a moment's choice does for the character who holds them.
// Dark One's Blessing (a kill), Superior Inspiration and Perfect Self
// (initiative), Fiendish Resilience (the damage type chosen after a rest)
// and Stillness of Mind (an action that ends a charm or a fear).
//
// Must not import mutations.ts (which reaches it through feature-spends.ts).
import { exitAtInitiative } from "@/lib/dm/genre-cc-a-fixer";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { justRested } from "@/lib/db/clock";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { computeSheetDerived } from "@/lib/srd";
import { initiativeRefills } from "@/lib/srd/resource-refills";
import { horrorAtInitiative } from "@/lib/dm/genre-a-horror-initiative";
import { classLevelOf, holdsFeature } from "@/lib/srd/trait-rules";
import { removeConditions } from "@/lib/dm/condition-logic";
import { priceTheAction } from "@/lib/dm/combat-features";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { isNamed } from "@/lib/srd/feature-names";

function audit(
  campaign: Campaign,
  turnId: string,
  sheet: CharacterSheet,
  delta: Record<string, unknown>,
  reason: string,
  patch: Record<string, unknown>,
) {
  const entry = insertSheetAudit({
    campaignId: campaign.id,
    characterId: sheet.id,
    turnId: turnId || null,
    kind: "use_resource",
    delta,
    reason,
    seq: allocateSeq(campaign.id),
    before: sheet,
    patch,
  });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: sheet.name });
}

function publishSheet(campaign: Campaign, sheetId: string) {
  const updated = patchSheet(sheetId, {});
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// Rolling initiative gives some capstones a use back (Superior Inspiration,
// Perfect Self). request_roll calls this for an initiative roll; the lines it
// returns ride the tool result.
export function applyInitiativeRefills(campaign: Campaign, sheetId: string): string[] {
  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.deathSaves?.dead) {
    return [];
  }
  // What a horror feature gives as the fight starts (genre-a-horror-initiative.ts).
  const horror = [...horrorAtInitiative(campaign, sheet.id), ...exitAtInitiative(campaign, sheet.id)];
  const refill = initiativeRefills(sheet.resources, sheet.features);
  if (!refill) {
    return horror;
  }
  patchSheet(sheet.id, { resources: refill.resources });
  audit(campaign, "", sheet, { initiative: refill.notes }, "rolled initiative", { resources: refill.resources });
  publishSheet(campaign, sheet.id);
  return [...refill.notes, ...horror];
}

// Dark One's Blessing (Fiend warlock 1): reducing a hostile creature to 0
// hit points gives the warlock temporary hit points equal to their Charisma
// modifier plus their warlock level (minimum 1). Temporary hit points never
// stack; the larger stands. Asked as a creature falls (foe-falls.ts).
export function darkOnesBlessing(campaign: Campaign, sheetId: string): string | null {
  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.deathSaves?.dead || !holdsFeature(sheet, "dark one's blessing")) {
    return null;
  }
  const amount = Math.max(
    1,
    computeSheetDerived(sheet).abilityMods.cha + Math.max(1, classLevelOf(sheet, "warlock")),
  );
  if (sheet.tempHp >= amount) {
    return null;
  }
  patchSheet(sheet.id, { tempHp: amount });
  audit(campaign, "", sheet, { tempHp: amount, by: "Dark One's Blessing" }, "a creature reduced to 0 hit points", { tempHp: amount });
  publishSheet(campaign, sheet.id);
  return `Dark One's Blessing: ${sheet.name} gains ${amount} temporary hit points.`;
}

// Fiendish Resilience (Fiend warlock 10): the damage type chosen at the end
// of a rest, written into the feature's name ("Fiendish Resilience (fire)"),
// which pcResistances reads. Chosen with use_resource "Fiendish Resilience"
// and the type as the variant, outside a fight.
const DAMAGE_TYPES_CHOOSABLE = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder",
];

export function chooseFiendishResilience(
  campaign: Campaign,
  turnId: string,
  sheet: CharacterSheet,
  variant: string | undefined,
  reason: string,
): ToolResult {
  const index = sheet.features.findIndex((feature) => isNamed(feature.name, "Fiendish Resilience"));
  if (index < 0) {
    return { error: `${sheet.name} does not have Fiendish Resilience.`, refused: "rules" };
  }
  const type = (variant ?? "").trim().toLowerCase();
  if (!DAMAGE_TYPES_CHOOSABLE.includes(type)) {
    return { error: `Fiendish Resilience takes one damage type as the variant: ${DAMAGE_TYPES_CHOOSABLE.join(", ")}. Ask the player which, unless they named one.`, retry: true };
  }
  const encounter = getActiveEncounter(campaign.id);
  if (encounter && (encounter.kind ?? "fight") === "fight") {
    return { error: "Fiendish Resilience's type is chosen when a rest ends, not in the middle of a fight.", refused: "rules" };
  }
  // "when you finish a short or long rest" (SRD 5.1, The Fiend): while the
  // clock stands where the rest left it. Chosen at will out of a fight, a
  // warlock swapped to fire on the threshold of every fire room.
  if (!justRested(campaign.id, sheet.id)) {
    return { error: `Fiendish Resilience's type is chosen as a short or long rest ends, and ${sheet.name} has not just finished one: it stays as it is until the next rest. Nothing was changed.`, refused: "rules" };
  }
  const features = sheet.features.map((feature, at) =>
    at === index ? { ...feature, name: `Fiendish Resilience (${type})` } : feature,
  );
  patchSheet(sheet.id, { features });
  audit(campaign, turnId, sheet, { fiendishResilience: type }, reason, { features });
  publishSheet(campaign, sheet.id);
  return { ok: true, resistance: `${sheet.name} now resists ${type} damage until they choose again after a rest.` };
}

// Stillness of Mind (monk 7): an action that ends one charmed or frightened
// effect on the monk. Not a counter: it costs the action and nothing else.
export function stillnessOfMind(
  campaign: Campaign,
  turnId: string,
  stale: CharacterSheet,
  reason: string,
): ToolResult {
  const sheet = getSheetById(stale.id) ?? stale;
  if (!holdsFeature(sheet, "stillness of mind")) {
    return { error: `${sheet.name} does not have Stillness of Mind.`, refused: "rules" };
  }
  const ending = sheet.conditions.find((name) => ["charmed", "frightened"].includes(name.toLowerCase()));
  if (!ending) {
    return { error: `${sheet.name} is neither charmed nor frightened; Stillness of Mind has nothing to end.`, refused: "rules" };
  }
  // "you can use your action": the feature has no counter for the charge to
  // read a cost from, so the action is priced as any uncounted feature's is.
  const charge = priceTheAction(sheet, getActiveEncounter(campaign.id), "Stillness of Mind");
  if ("error" in charge) {
    return charge;
  }
  const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, [ending]);
  const patch = { conditions: cleared.conditions, conditionMeta: cleared.meta };
  patchSheet(sheet.id, patch);
  audit(campaign, turnId, sheet, { stillnessOfMind: ending }, reason, patch);
  publishSheet(campaign, sheet.id);
  charge.commit();
  return { ok: true, ended: `${sheet.name} is no longer ${ending}.`, cost: "their action" };
}
