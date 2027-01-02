// Compelled Duel after its save has failed (its text in authored-spells.json):
// the goad itself is goaded.ts's. The creature makes a Wisdom save to move
// more than 30 feet from the caster, and the spell ends if the caster attacks
// anyone else, casts a harmful spell on anyone else, or ends a turn more than
// 30 feet from it. These were left to the table, so a paladin held one foe in
// a duel and fought another.

import { getTokenByRef } from "@/lib/db/battle-maps";
import type { BattleToken } from "@/lib/battlemap/types";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, patchEnemyConditions } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { spellEngineName } from "@/lib/content";
import { bothOnBoard } from "@/lib/dm/authored-saves";
import { tilesApart } from "@/lib/dm/board-reach";
import { breakConcentration } from "@/lib/dm/concentration";
import { instancesOf, packInstances, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { GOADED } from "@/lib/dm/goaded";
import { getFoe } from "@/lib/dm/sheet-foe";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { saveSaid } from "@/lib/roll-parts";
import { spellSaveDcFor, type CastingSheet } from "@/lib/srd";
import { isConditionNamed } from "@/lib/srd/feature-names";

const DUEL = "compelled duel";
const DUEL_FEET = 30;

type Held = { conditions: string[]; conditionMeta?: unknown };

const isDuel = (spell: string | null | undefined) => Boolean(spell) && textKey(spellEngineName(spell!)) === textKey(DUEL);

// The goads of this spell on a creature; Goading Attack and Panache lay the
// same condition with no spell behind it.
function duelsOn(creature: Held): Array<{ name: string; entry: ConditionMeta }> {
  const meta = (creature.conditionMeta ?? {}) as ConditionMetaMap;
  return creature.conditions
    .filter((name) => isConditionNamed(name, GOADED))
    .flatMap((name) => instancesOf(meta[name]).map((entry) => ({ name, entry })))
    .filter(({ entry }) => Boolean(entry.source) && isDuel(entry.spell));
}

// The creature this character holds in a duel, or null.
function dueledBy(campaign: Campaign, casterId: string): { id: string; name: string } | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !isDuel(getSheetById(casterId)?.concentratingOn)) {
    return null;
  }
  const holds = (creature: Held) => duelsOn(creature).some(({ entry }) => entry.source === casterId);
  const row = listEnemies(encounter.id).find((enemy) => enemy.status === "alive" && holds(enemy));
  if (row) {
    return { id: row.id, name: row.displayName };
  }
  const sheet = listSheets(campaign.id).find(holds);
  return sheet ? { id: sheet.id, name: sheet.name } : null;
}

// The caster attacks these creatures or casts a harmful spell on them: the
// duel ends when one of them is not its foe. Returns the line, or null.
export function duelBroken(campaign: Campaign, turnId: string | null, casterId: string, harmedIds: readonly string[]): string | null {
  const foe = dueledBy(campaign, casterId);
  if (!foe || harmedIds.every((id) => id === foe.id || id === casterId)) {
    return null;
  }
  const spell = breakConcentration(campaign, turnId, casterId, "turned on someone else in a duel");
  return spell ? `${spell} ends: ${getSheetById(casterId)?.name ?? "its caster"} turned on someone other than ${foe.name}, who is goaded no longer.` : null;
}

// A caster whose turn ends more than 30 feet from the foe of their duel. Off
// the board nothing says how far apart they are, and the duel holds.
export function duelTurnEnd(campaign: Campaign, combatantIds: readonly string[]): string[] {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return [];
  }
  return combatantIds.flatMap((id) => {
    const foe = dueledBy(campaign, id);
    const placed = foe ? bothOnBoard(encounter.id, id, foe.id) : null;
    if (!foe || !placed || tilesApart(placed.from, placed.to) * 5 <= DUEL_FEET) {
      return [];
    }
    const spell = breakConcentration(campaign, null, id, "ended a turn too far from the duel");
    return spell ? [`${spell} ends: ${getSheetById(id)?.name ?? "its caster"} ended their turn more than ${DUEL_FEET} feet from ${foe.name}.`] : [];
  });
}

// The refusal of a walk of the creature's own that would take it out of the
// duel: more than 30 feet from the caster, and farther than it stands. It
// makes its Wisdom save first; one that succeeds walks as it likes for the
// rest of that turn, and the turn's one save stands however often it is asked.
// The creature is an enemy row or a character fighting on the other side
// (sheet-foe.ts), whose walk is a character's: every door one goes through
// asks here (token-rules.ts walkCharacter, the board's move route, a jump).
export function duelRefusal(campaign: Campaign, mapId: string, creatureId: string, token: BattleToken, landing: { x: number; y: number }): ToolError | null {
  const encounter = getActiveEncounter(campaign.id);
  const foe = encounter ? getFoe(creatureId) : null;
  if (!encounter || !foe) {
    return null;
  }
  for (const { name, entry } of duelsOn(foe)) {
    const caster = getSheetById(entry.source!);
    const source = caster ? getTokenByRef(mapId, caster.id) : null;
    if (!caster || !source) {
      continue;
    }
    const feet = tilesApart({ ...token, x: landing.x, y: landing.y }, source) * 5;
    if (feet <= DUEL_FEET || feet <= tilesApart(token, source) * 5) {
      continue;
    }
    let freed = entry.duelSave?.round === encounter.round ? entry.duelSave.freed : null;
    let rolled = "";
    if (freed === null) {
      const dc = spellSaveDcFor(caster as CastingSheet, entry.spell!);
      const save = rollEnemySave(campaign.id, foe, "wis", dc, { magical: true, resist: false, origin: { ref: caster.id }, record: { save: saveSaid("against", entry.spell!) } });
      freed = save.success;
      rolled = ` (WIS save ${save.total ?? "failed"} vs DC ${dc})`;
      const duelSave = { round: encounter.round, freed };
      const now = getFoe(foe.id) ?? foe;
      const meta = now.conditionMeta as ConditionMetaMap;
      const marked = packInstances(instancesOf(meta?.[name]).map((held) => (held.source === entry.source && isDuel(held.spell) ? { ...held, duelSave } : held)));
      patchEnemyConditions(foe.id, now.conditions, { ...meta, ...(marked ? { [name]: marked } : {}) } as typeof foe.conditionMeta);
    }
    if (!freed) {
      return {
        error: `${foe.displayName} is held in a duel by ${caster.name}${rolled} and cannot move more than ${DUEL_FEET} feet from ${caster.name} this turn; (${landing.x},${landing.y}) is farther. Move within ${DUEL_FEET} feet, or stay. Nothing was moved.`,
        refused: "rules",
      };
    }
  }
  return null;
}
