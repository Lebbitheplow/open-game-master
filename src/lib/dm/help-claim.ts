// Who can help with a check right now, read from the table's state, and the
// ruling request_roll gives a claim of help (help-claim-logic.ts has the
// rule and why). The database and the fight live here; the logic beside it
// stays pure.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, saveEncounter, type Encounter } from "@/lib/db/encounters";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { getSheetById } from "@/lib/db/sheets";
import { canAct, canEnemyAct, enemyActedThisRound, markEnemyActed } from "@/lib/dm/can-act";
import { standingOn } from "@/lib/dm/combatant";
import { helpLine, helpRuling, type HelpCandidate, type HelpRuling } from "@/lib/dm/help-claim-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { elsewhereBySheet } from "@/lib/dm/party-split";
import { toolProficiencyBonus } from "@/lib/dm/roll-riders";
import { publishWithSeq } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// What each character's player wrote since the GM last spoke, oldest first.
function linesSinceGm(campaignId: string): Array<{ characterId: string; content: string }> {
  const recent = listRecentMessages(campaignId, 40);
  const from = recent.findLastIndex((message) => message.authorType === "dm") + 1;
  return recent
    .slice(from)
    .flatMap((message) => (message.authorType === "player" && message.characterId ? [{ characterId: message.characterId, content: message.content }] : []));
}

// Everyone who could help this roller: the other party characters, those
// tracked as travelling with the party, and in a fight the creatures
// standing on the party's side with no sheet.
function helpCandidates(campaign: Campaign, roller: CharacterSheet, sheets: readonly CharacterSheet[], encounter: Encounter | null): HelpCandidate[] {
  const away = elsewhereBySheet(campaign.id, sheets);
  const rollerPlace = away.get(roller.id) ?? null;
  const heroes: HelpCandidate[] = sheets
    .filter((sheet) => sheet.id !== roller.id)
    .map((stale) => {
      const sheet = getSheetById(stale.id) ?? stale;
      const place = away.get(sheet.id) ?? null;
      const able = canAct({ sheet, encounter: null, kind: "action" });
      return {
        id: sheet.id,
        name: sheet.name,
        kind: "hero" as const,
        cannot: place !== rollerPlace ? `is not with ${roller.name}${place ? `: they are at ${place}` : ""}` : able.ok ? null : able.reason === "dead" ? "is dead" : able.reason === "down" ? "is at 0 hit points" : "cannot act",
        trainedWith: (tool: string) => toolProficiencyBonus(sheet, tool, 0) !== null,
      };
    });
  const taken = new Set(heroes.map((hero) => textKey(hero.name)));
  // A creature of the fight on the party's side that is no character: an NPC
  // who travels with the party fights as one of these, with a turn of its own.
  const allies: HelpCandidate[] = encounter
    ? standingOn(campaign.id, encounter, "party").flatMap((combatant) => {
        if (combatant.kind !== "enemy" || taken.has(textKey(combatant.name))) {
          return [];
        }
        const able = canEnemyAct({ enemy: combatant.enemy, encounter, kind: "action" });
        return [
          {
            id: combatant.id,
            name: combatant.name,
            kind: "combatant" as const,
            cannot: enemyActedThisRound(encounter, combatant.id) ? "has already taken its action this round, and Help is an action" : able.ok ? null : "cannot act",
            // A stat block lists no tools: an ally is taken as able with the
            // tools of a task it joins, as the GM would rule it.
            trainedWith: () => true,
          },
        ];
      })
    : [];
  for (const ally of allies) {
    taken.add(textKey(ally.name));
  }
  const followers: HelpCandidate[] = listNpcs(campaign.id)
    .filter((npc) => npc.state.withParty && !npc.archived && !taken.has(textKey(npc.name)))
    .map((npc) => ({
      id: npc.id,
      name: npc.name,
      kind: "npc" as const,
      cannot: encounter
        ? "is not in this fight"
        : npc.state.condition === "dead"
          ? "is dead"
          : npc.state.condition === "unconscious"
            ? "is unconscious"
            : npc.state.custody === "captive"
              ? "is a prisoner and helps nobody"
              : npc.state.restraint !== "none"
                ? "is bound"
                : null,
      trainedWith: () => true,
    }));
  return [...heroes, ...allies, ...followers];
}

// The ruling on help for one check, or null when nobody claimed any.
export function rulingOnHelp(
  campaign: Campaign,
  roller: CharacterSheet,
  sheets: readonly CharacterSheet[],
  call: { claimed: boolean; claimReason?: string; reason?: string; tool?: string },
): HelpRuling | null {
  const encounter = getActiveEncounter(campaign.id);
  const lines = linesSinceGm(campaign.id);
  const others = new Map<string, string[]>();
  for (const line of lines) {
    if (line.characterId !== roller.id) {
      others.set(line.characterId, [...(others.get(line.characterId) ?? []), line.content]);
    }
  }
  return helpRuling({
    roller: { id: roller.id, name: roller.name },
    claimed: call.claimed,
    claimReason: call.claimReason ?? "",
    reason: call.reason ?? "",
    rollerLines: lines.filter((line) => line.characterId === roller.id).map((line) => line.content),
    otherLines: [...others].map(([characterId, said]) => ({ characterId, lines: said })),
    candidates: helpCandidates(campaign, roller, sheets, encounter),
    inFight: Boolean(encounter),
    ...(call.tool ? { tool: call.tool } : {}),
  });
}

// Help given: an allied creature of the fight has spent its action on it,
// and the table reads who helped. Called once the roll is sure to be made.
export function giveHelp(campaign: Campaign, helper: HelpCandidate, roller: CharacterSheet, check: string) {
  const encounter = helper.kind === "combatant" ? getActiveEncounter(campaign.id) : null;
  if (encounter) {
    markEnemyActed(encounter, helper.id);
    saveEncounter(encounter);
  }
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "die-d20",
    content: helpLine(helper.name, roller.name, check),
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}
