// Someone the story tracks, as the other side of a contest: the numbers a
// check against them is rolled with. One answer for every tool that names a
// person where a stat block would go (request_roll and check_notice's
// againstMonster, a pet's check).
//
// check_notice read a tracked NPC for Insight alone (scheme-tools.ts
// npcDeceiver), and request_roll read the bestiary only: "Insight against
// Marla" was refused for want of a stat block four times in one campaign,
// the GM guessed "commoner" or "spy" to get a roll at all, and the two tools
// disagreed about the same person (arc run 2026-12-26, F27, F121). A tracked
// person with no stat block is an ordinary person: they are rolled as their
// role's block where the bestiary has one by that name (a guard, a noble),
// else as a commoner, with the Deception their nature gives so the same
// person lies equally well whichever tool asks.

import { resolveMonster, type ResolvedMonster } from "@/lib/bestiary";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import type { Campaign } from "@/lib/db/campaigns";
import { nearestNpcName } from "@/lib/db/npcs";
import { nearestNpcHint } from "@/lib/dm/npc-logic";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { resolveSubject } from "@/lib/dm/relationship-subject";
import type { Opponent } from "@/lib/dm/roll-gates";
import { plannedOpponent } from "@/lib/dm/planned-foes";
import { deceptionFromNature } from "@/lib/dm/scheme-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The block an ordinary person is rolled with when nothing says otherwise
// (SRD 5.1, Nonplayer Characters).
export const ORDINARY_PERSON_BLOCK = "commoner";

// The block a person's role gives them, where the bestiary has one of exactly
// that name. The bestiary's own search is wider, for a storyteller who writes
// "wolf" for a Dire Wolf: it read a clerk as a Kobold Spellclerk and a merchant
// as a Merchant Captain, so a clerk slept at 21 hit points and not at 4.
export function roleBlock(campaign: Campaign, role: string | null | undefined): ResolvedMonster | null {
  const found = role ? resolveMonster(role, campaign.gameSettings, { userIds: spellAuthorsFor(campaign) }) : null;
  return found && [found.baseName, found.reskinName ?? ""].some((name) => textKey(name) === textKey(role ?? "")) ? found : null;
}

// The tracked NPC or companion a contest names, or null when the name is
// neither: the bestiary's stat block by that name answers instead.
export function trackedOpponent(campaign: Campaign, rawName: string, sheets: CharacterSheet[] = listSheets(campaign.id)): Opponent | null {
  const subject = resolveSubject(campaign, rawName, sheets);
  if ("error" in subject) {
    return null;
  }
  // A lasting companion checks as the character they are (roll-gates.ts
  // rollContest reads the sheet when it is handed one).
  const companion = subject.kind === "companion" ? getSheetById(subject.id) : null;
  if (companion?.isCompanion) {
    return { name: subject.name, stats: {} as EnemyStats, conditions: [], sheetId: companion.id };
  }
  const authors = { userIds: spellAuthorsFor(campaign) };
  const own = subject.npc?.statBlock ? resolveMonster(subject.npc.statBlock, campaign.gameSettings, authors) : null;
  if (own) {
    return { name: subject.name, stats: own.stats, conditions: [], own: true };
  }
  // Somebody the plan names as a foe is the creature a fight would field.
  const planned = plannedOpponent(campaign, subject.name);
  const ordinary = planned ?? roleBlock(campaign, subject.npc?.role) ?? resolveMonster(ORDINARY_PERSON_BLOCK, campaign.gameSettings, authors);
  const stats = (ordinary?.stats ?? {}) as EnemyStats;
  return {
    name: subject.name,
    stats: { ...stats, skills: { ...(stats.skills ?? {}), deception: Math.max(stats.skills?.deception ?? 0, deceptionFromNature(subject.personality)) } },
    conditions: [],
    ...(planned ? { own: true } : {}),
  };
}

// The one person a name nearly has ("Captain Ibeth" for Captain Ibbeth): the
// person meant, for a call by the storyteller.
export function nearestOpponent(campaign: Campaign, name: string): Opponent | null {
  const near = nearestNpcName(campaign.id, name);
  return near ? trackedOpponent(campaign, near) : null;
}

// The refusal of a contest's name that is neither a creature nor a person,
// with who it could be.
export function unknownOpponent(campaign: Campaign, name: string): ToolError {
  return {
    error: `"${name}" is neither a creature the bestiary knows nor anyone tracked here.${nearestNpcHint(nearestNpcName(campaign.id, name))} Send againstMonster again with a tracked person's exact name, or with the nearest bestiary creature as a stand-in (a commoner, guard, noble or spy for a person; the creature's kind for a monster). Nothing was rolled.`,
    retry: true,
  };
}
