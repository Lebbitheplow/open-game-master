// The storyteller starting the fight just won over again (issue 1567): the
// same two rats three times in one scene, each a fresh fight with a fresh
// budget, while the boss they served stood beside them in no fight at all.

import type { Campaign } from "@/lib/db/campaigns";
import { hostilesNotIn } from "@/lib/dm/cast-foes";
import { fightJustWon } from "@/lib/dm/cast-foes-scene";
import { repeatedWaveNote, repeatedWaveRefusal, repeatsTheFallen } from "@/lib/dm/cast-foes-logic";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { resolveEnemyRequests, type ResolvedEnemyRequest } from "@/lib/dm/encounter-spawn";
import { fightingParty, rosterBudget } from "@/lib/dm/party-budget";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";

// An invented creature has no block of its own, so its name is its kind.
function kindOf(slug: string, name: string): string {
  return slug === "custom" ? `custom:${textKey(unnumbered(name).base)}` : slug;
}

// Whether they could be fielded alone for this party. One who could not (a
// dragon far past them) is no reason to refuse the fight they can have.
function couldFight(campaign: Campaign, name: string, levels: number[]): boolean {
  const outcome = resolveEnemyRequests(campaign.gameSettings, [{ monster: name }], spellAuthorsFor(campaign), campaign.id);
  return "resolved" in outcome && outcome.resolved.length > 0 && !rosterBudget(campaign, levels, outcome.resolved).tooDeadly;
}

// Null when the roster is not the last one over again. With somebody hostile
// here whom that fight never had, the call is refused and names them; with
// nobody the record knows of, the fight runs and the result says these are
// others.
export function repeatedWave(campaign: Campaign, resolved: readonly ResolvedEnemyRequest[], summary: string): { refused: ToolError } | { note: string } | null {
  const won = fightJustWon(campaign);
  if (!won) {
    return null;
  }
  const asked = resolved.map((entry) => ({ kind: kindOf(entry.slug, entry.name), known: Boolean(entry.npcId || entry.returning || entry.sheetFoe) }));
  if (!repeatsTheFallen(asked, [...won.fallen, ...won.fled].map((enemy) => kindOf(enemy.slug, enemy.displayName)))) {
    return null;
  }
  const beaten = { fallen: won.fallen.map((enemy) => enemy.displayName), fled: won.fled.map((enemy) => enemy.displayName) };
  const levels = fightingParty(campaign).map((sheet) => sheet.level);
  const left = hostilesNotIn(campaign, won.encounter, summary).map((npc) => npc.name).filter((name) => couldFight(campaign, name, levels));
  return left.length ? { refused: { error: repeatedWaveRefusal(beaten, left), retry: true } } : { note: repeatedWaveNote(beaten) };
}
