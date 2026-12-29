// The restoration spells (SRD 5.1), cast through cast_buff: what each ends
// on its target. A target with nothing it ends is still a target the spell
// can be cast on: the slot (and a consumed component) is spent and nothing
// ends, as the rules have it.
//   Lesser Restoration: one of blinded, deafened, paralyzed, poisoned.
//   Greater Restoration: one level of exhaustion, or charmed, petrified,
//     one curse, or one reduction to the hit point maximum. At a table with
//     the Level Up add-on one level of fatigue or strife is one more choice.
//     Contact Other Plane's insanity is one more it ends, by that spell's own
//     text ("A greater restoration spell cast on you ends this effect").
//   Remove Curse: every curse (Bestow Curse's "cursed (...)" among them).
// This module imports mutations (for the slot spend) through its caller's
// cast function and must never be imported by it.

import { INSANE } from "@/lib/dm/spell-self";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { spellFactsFor, type ResolvedSpellMech } from "@/lib/content";
import { MAX_HP_DRAIN, removeConditions } from "@/lib/dm/condition-logic";
import { castToNoEffect, spellReachProblem, spellWardOn } from "@/lib/dm/cast-reach";
import { exhaustionPatch } from "@/lib/dm/vitals-logic";
import { afflictionConditionsFor } from "@/lib/dm/afflictions";
import type { CharacterSheet, FullPatchSheetInput } from "@/lib/schemas/sheet";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { ABILITY_DRAIN } from "@/lib/srd/ability-drain-logic";
import { breakCursedAttunements } from "@/lib/srd/cursed-items";
import { LEVEL_TRACKS, trackOf, withTrackLevel, type LevelTrack } from "@/lib/srd/level-up-logic";

const isTrack = (entry: string): entry is LevelTrack => (LEVEL_TRACKS as readonly string[]).includes(entry);

type Cast = (args: Record<string, unknown>) => ToolResult;

const isCurse = (name: string) => isConditionNamed(name, "cursed");
// Greater Restoration's reduced maximum, held as "max hp reduced (-N)" (a
// Life Drain, Harm): ending it gives the points back to the maximum through
// patchSheet's riders, and heals nothing.
const DRAINED = "max hp reduced";
// And "one reduction to one of the target's ability scores", held as
// "strength reduced (-N)" (a shadow's touch): ending it gives the score back.
const SCORE_DRAINED = "ability reduced";

// What the spell would end on this sheet: the conditions, and whether a
// level of exhaustion goes. Empty when there is nothing it can end.
export function curePlan(
  cures: { conditions: string[]; all?: boolean },
  sheet: Pick<CharacterSheet, "conditions" | "exhaustion">,
  wanted: string,
  // The conditions a disease or a madness keeps on this sheet
  // (src/lib/dm/afflictions.ts afflictionConditionsFor).
  afflicted?: (word: string) => string[],
): { conditions: string[]; exhaustion: boolean } {
  const word = wanted.trim().toLowerCase();
  const heldFor = (entry: string) =>
    entry === "disease" || entry.endsWith("madness")
      ? (afflicted?.(entry) ?? [])
      : entry === "exhaustion"
      ? (sheet.exhaustion ?? 0) > 0
        ? ["exhaustion"]
        : []
      : isTrack(entry)
      ? sheet.conditions.filter((name) => trackOf(name)?.track === entry)
      : sheet.conditions.filter((name) => (entry === "cursed" ? isCurse(name) : entry === DRAINED ? MAX_HP_DRAIN.test(name.trim()) : entry === SCORE_DRAINED ? ABILITY_DRAIN.test(name.trim()) : name.toLowerCase() === entry));
  // Whatever lifts a level of exhaustion lifts one of fatigue or strife, held
  // only where the add-on is played (src/lib/srd/level-up-logic.ts), and after
  // everything the spell's own text lists.
  const lifts = cures.conditions.includes("exhaustion") ? [...cures.conditions, ...LEVEL_TRACKS] : cures.conditions;
  const offered = lifts.filter((entry) => !word || entry === word || (entry === "cursed" && isCurse(word)) || (entry === INSANE && /^insan|contact other plane/.test(word)));
  const held = offered.map(heldFor).filter((found) => found.length);
  const chosen = cures.all ? held.flat() : (held[0] ?? []).slice(0, 1);
  return {
    conditions: chosen.filter((name) => name !== "exhaustion"),
    exhaustion: chosen.includes("exhaustion"),
  };
}

export function castCure(
  campaign: Campaign,
  turn: DmTurn,
  input: {
    caster: CharacterSheet;
    target: CharacterSheet;
    resolved: ResolvedSpellMech;
    cures: NonNullable<ResolvedSpellMech["mech"]["cures"]>;
    variant?: string;
    level?: number;
    reason?: string;
  },
  cast: Cast,
): ToolResult {
  const { caster, resolved, cures } = input;
  const target = getSheetById(input.target.id) ?? input.target;
  const plan = curePlan(cures, target, input.variant ?? "", (word) => afflictionConditionsFor(campaign.id, target, word));
  const encounter = getActiveEncounter(campaign.id);
  let ward: string | null = null;
  if (encounter && target.id !== caster.id) {
    const near = { encounterId: encounter.id, casterId: caster.id, targetId: target.id, targetName: target.name, facts: spellFactsFor(resolved.name) };
    const reach = spellReachProblem({ ...near, casterName: caster.name });
    if (reach) {
      return reach;
    }
    ward = spellWardOn(near);
  }
  const paid = cast({
    characterId: caster.id,
    spell: resolved.name,
    ...(input.level ? { level: input.level } : {}),
    via: "buff",
    reason: (input.reason ?? `${resolved.name} on ${target.name}`).slice(0, 200),
  });
  if ("error" in paid) {
    return paid;
  }
  // A ward around the target: the spell is cast, and spent, and ends
  // nothing on them.
  if (ward) {
    return { ok: true, spell: resolved.name, target: target.name, ended: [], ...(paid.slot ? { slot: paid.slot } : {}), ...castToNoEffect(ward) };
  }
  const fresh = getSheetById(target.id) ?? target;
  // SRD 5.1, Remove Curse: "If the object is a cursed magic item, its curse
  // remains, but the spell breaks its owner's attunement to the object so it
  // can be removed or discarded"; Greater Restoration ends "any curse,
  // including the target's attunement to a cursed magic item" as its one
  // effect, when the curse is the one named or nothing else is there to end.
  // Narrated only, the attunement held and the axe could never be set down
  // (src/lib/srd/cursed-items.ts).
  const word = (input.variant ?? "").trim();
  const curse = cures.conditions.includes("cursed") && (cures.all || (!plan.conditions.length && !plan.exhaustion && (!word || isCurse(word))));
  const unbound = curse ? breakCursedAttunements(fresh.equipment) : { equipment: fresh.equipment, broken: [] as string[], freed: [] as string[] };
  const tracks = plan.conditions.flatMap((name) => trackOf(name) ?? []);
  const outright = plan.conditions.filter((name) => !trackOf(name));
  const ended = [...outright, ...tracks.map(({ track }) => `one level of ${track}`), ...(plan.exhaustion ? ["one level of exhaustion"] : []), ...unbound.broken.map((name) => `the attunement to ${name} (its curse stays with the item)`), ...unbound.freed.map((name) => `the hold of ${name}, which can be taken off now`)];
  if (ended.length) {
    const cleared = removeConditions(fresh.conditions, fresh.conditionMeta, outright);
    const patch: FullPatchSheetInput = {
      conditions: tracks.reduce((held, { track, level }) => withTrackLevel(held, track, level - 1), cleared.conditions),
      conditionMeta: cleared.meta,
      ...(plan.exhaustion ? exhaustionPatch(fresh, (fresh.exhaustion ?? 0) - 1) : {}),
      ...(unbound.broken.length || unbound.freed.length ? { equipment: unbound.equipment } : {}),
    };
    const updated = patchSheet(fresh.id, patch);
    const entry = insertSheetAudit({
      campaignId: campaign.id,
      characterId: fresh.id,
      turnId: turn.id,
      kind: "clear_condition",
      delta: { spell: resolved.name, ended: plan.conditions, exhaustion: plan.exhaustion, ...(unbound.broken.length ? { attunementBroken: unbound.broken } : {}) },
      reason: `${resolved.name} cast by ${caster.name}`,
      seq: allocateSeq(campaign.id),
      before: fresh,
      patch: patch as Record<string, unknown>,
    });
    publishPersisted(campaign.id, "sheet_audit", { entry, characterName: fresh.name });
    if (updated) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    }
  }
  return {
    ok: true,
    spell: resolved.name,
    target: fresh.name,
    ended,
    ...(paid.slot ? { slot: paid.slot } : {}),
    ...(paid.cost ? { cost: paid.cost } : {}),
    ...(paid.material ? { material: paid.material } : {}),
    note: ended.length
      ? `${resolved.name} ends ${ended.join(", ")} on ${fresh.name}. The server applied it; narrate exactly this.`
      : `${resolved.name} is cast on ${fresh.name}, and nothing it ends (${cures.conditions.join(", ")}) afflicts them: nothing the server tracks ended. Narrate exactly this.`,
  };
}
