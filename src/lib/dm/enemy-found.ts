// Which heroes an enemy's side has found (issue 1501, step 2): the rules are
// src/lib/dm/enemy-found-logic.ts; this reads the fight and the board for
// them, ends a hiding a clear view has undone, and words the refusal.
//
// Three callers. The AI's aimed calls (enemy_attack, cast_at_player, a
// creature's one-target ability through aoe_damage) ask aimAtHero, which
// refuses a hero the creature's side has not found. The turns the server
// plays for an enemy ask settleFinding before they pick a target, so the
// engine never aims where the AI may not. The board's likely-intent badge
// asks findingFor, which reads and writes nothing.
//
// Imported by enemy-attack, so it must not import encounter-tools.

import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { otherSide, type CombatSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, standingOn } from "@/lib/dm/combatant";
import { abilityAreaShape, spellAreaShape } from "@/lib/dm/aoe-shape";
import { removeConditions } from "@/lib/dm/condition-logic";
import { findingOf, isHiding, sightedNote, unfoundRefusal, type Finding } from "@/lib/dm/enemy-found-logic";
import { seenClearlyDespiteTraits } from "@/lib/dm/hide-traits";
import { findMonsterAbility } from "@/lib/dm/monster-abilities";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { holdsGenreFeature } from "@/lib/srd/genre-b-combat";

type Fight = Pick<Encounter, "id" | "sides">;

// Where a hero stands with one side of the fight, read and nothing more. A
// side is every enemy row fighting on it, the reading morale took of "the
// group" (src/lib/dm/morale.ts moraleSide): what one goblin sees, the
// goblins have found. The clear view is the one that refuses a Hide
// (hide-traits.ts), so a wood elf in the rain or a halfling behind an ogre
// stays hidden from the same watchers they could hide from.
export function findingFor(campaign: Campaign, encounter: Fight, side: CombatSide, sheet: CharacterSheet): Finding {
  if (!isHiding(sheet.conditions)) {
    return { state: "found" };
  }
  return findingOf({
    conditions: sheet.conditions,
    seenClearlyBy: seenClearlyDespiteTraits(campaign, encounter.id, sheet, (enemy) => sideOf(encounter, "enemy", enemy.id, enemy) === side),
    // Vanish: "Hide ... even in plain sight" (src/lib/srd/genre-b-mystery.ts).
    // A grifter who has it is not given away by standing in view.
    plainSight: holdsGenreFeature(sheet, "grifter", "Vanish"),
  });
}

// The hiding is over: the condition goes, and the table sees the sheet.
export function endHiding(campaign: Campaign, sheet: CharacterSheet) {
  const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, sheet.conditions.filter((entry) => isConditionNamed(entry, "hidden")));
  const shown = patchSheet(sheet.id, { conditions: cleared.conditions, conditionMeta: cleared.meta });
  if (shown) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: shown });
  }
}

// The same, settled for a creature about to aim: a hero its side now sees
// clearly stops being hidden here, with the sentence that says so. Without
// this the hidden condition outlived the hiding: a rogue who hid behind a
// pillar and then walked out beside the goblins stayed out of their reach
// for ten rounds.
export function settleFinding(campaign: Campaign, encounter: Fight, enemy: EncounterEnemy, sheet: CharacterSheet): { found: boolean; note?: string } {
  const fresh = getSheetById(sheet.id) ?? sheet;
  const finding = findingFor(campaign, encounter, sideOf(encounter, "enemy", enemy.id, enemy), fresh);
  if (finding.state !== "sighted") {
    return { found: finding.state === "found" };
  }
  endHiding(campaign, fresh);
  return { found: true, note: sightedNote(fresh.name, finding.by) };
}

// An attack, a spell or an ability the AI aims at one hero: the refusal when
// the creature's side has not found them, the sentence for the result when
// its clear view has just ended their hiding, or null. The AI's calls only:
// a person running the table keeps a free hand at the console, as with
// every rule the engine holds the model to (src/lib/dm/ai-boundary.ts).
export function aimAtHero(
  campaign: Campaign,
  turn: Pick<DmTurn, "actor">,
  encounter: Encounter,
  enemy: EncounterEnemy,
  sheet: CharacterSheet,
): { refused: ToolError & { stop: "target" } } | { sighted: string } | null {
  if (turn.actor !== "ai" || !isHiding((getSheetById(sheet.id) ?? sheet).conditions)) {
    return null;
  }
  const settled = settleFinding(campaign, encounter, enemy, sheet);
  if (settled.found) {
    return settled.note ? { sighted: settled.note } : null;
  }
  const side = sideOf(encounter, "enemy", enemy.id, enemy);
  const map = getBattleMapForEncounter(encounter.id);
  // Who it may aim at instead, by name and id, so the retry needs no search
  // of the state: everyone standing against it but the heroes still hidden.
  const found = standingOn(campaign.id, encounter, otherSide(side))
    .filter((foe) => foe.id !== sheet.id && !encounter.awayIds.includes(foe.id))
    .filter((foe) => foe.kind === "enemy" || findingFor(campaign, encounter, side, foe.sheet).state !== "unfound")
    .map((foe) => ({ id: foe.id, name: foe.name }));
  return {
    refused: unfoundRefusal({
      attacker: enemy.displayName,
      target: sheet.name,
      found,
      board: Boolean(map && getTokenByRef(map.id, enemy.id) && getTokenByRef(map.id, sheet.id)),
    }),
  };
}

// Whether a creature's spell or ability is aimed at the heroes the call
// names, or laid as an area that catches whoever stands in it. A fireball
// needs to have found nobody, so an area is never refused for who it
// catches; Hold Person and a gaze pick their creature, so they are held as
// an attack is. The second save of a use already made (a block's partOf
// entry) rides on that use and aims at nobody anew.
export function aimsAtNamed(campaign: Campaign, enemy: EncounterEnemy, use: { ability?: string; spell?: string }): boolean {
  if (use.spell?.trim()) {
    return !spellAreaShape(use.spell, spellAuthorsFor(campaign));
  }
  const name = use.ability?.trim();
  if (!name) {
    return true;
  }
  return !findMonsterAbility(enemy.stats, name)?.partOf && !abilityAreaShape(enemy.stats, name);
}
