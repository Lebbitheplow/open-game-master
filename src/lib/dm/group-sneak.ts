// The heroes one Stealth check stands for, read from the running campaign
// (src/lib/dm/group-sneak-logic.ts says what makes a group).
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { canAct } from "@/lib/dm/can-act";
import { collectExchanges } from "@/lib/dm/engine-boundary";
import { sneaksTogether } from "@/lib/dm/group-sneak-logic";
import { sceneSheets } from "@/lib/dm/party-split";
import { linesThisTurn } from "@/lib/dm/player-word";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// `turn.conversation` already holds the reply being run, so a check another
// hero was given beside this one is seen there whatever the order.
function rollingStealth(turn: DmTurn, heroes: CharacterSheet[]): Set<string> {
  const byId = new Map(heroes.map((sheet) => [sheet.id, sheet]));
  const asked = collectExchanges(turn.conversation).flatMap((call) => {
    if (call.name !== "request_roll" && call.name !== "group_check") {
      return [];
    }
    try {
      const args = JSON.parse(call.arguments || "{}") as { characterId?: unknown; characterIds?: unknown };
      return [args.characterId, ...(Array.isArray(args.characterIds) ? args.characterIds : [])];
    } catch {
      return [];
    }
  });
  return new Set(asked.flatMap((ref) => (typeof ref === "string" ? (resolveSheetRef(ref, heroes, byId)?.id ?? []) : [])));
}

// A summoned creature stays by its caster and rolls for itself when the GM
// asks it to: the group is the heroes. One who is dead, or lies senseless, is
// carried or left behind and hides nobody: Vesper, dead at the inn, was a
// failure against the three who crept past the guard (live table of
// 2027-01-01).
export function sneakingGroup(campaign: Campaign, turn: DmTurn, roller: CharacterSheet, sheets: CharacterSheet[], reason: string): { group: CharacterSheet[]; beside: CharacterSheet[] } {
  const heroes = sceneSheets(campaign.id, sheets).filter((sheet) => !sheet.summon && canAct({ sheet, encounter: null, kind: "action" }).ok);
  const rolling = rollingStealth(turn, heroes);
  const together = sneaksTogether({
    roller,
    heroes,
    rolling,
    reason,
    words: linesThisTurn(campaign.id, roller.id, turn.createdAt).map((line) => line.content).join("\n"),
    english: (campaign.gameSettings.tableLanguage ?? "english") === "english",
  });
  const ids = new Set(together.map((hero) => hero.id));
  return { group: heroes.filter((sheet) => ids.has(sheet.id)), beside: heroes.filter((sheet) => !ids.has(sheet.id) && !rolling.has(sheet.id)) };
}
