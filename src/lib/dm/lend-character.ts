// Handing a player's character to another player for a while, and giving it
// back (issue 997). The rule is src/lib/lent-character-logic.ts; this is the
// part that writes: the sheet's playedBy, and everything that was waiting on
// whoever played the character until now, so nothing is left with a player
// who is away. The turn in a fight, a spotlight and the rolls already asked
// for all follow the character to the hands that hold it.
//
// Must not import turn.ts, loop.ts or encounter-tools.ts.

import { allocateSeq, getFloor, listMembers, setFloor, type Campaign, type Floor } from "@/lib/db/campaigns";
import { getPendingRoll, publicPendingRoll, readdressPendingRolls } from "@/lib/db/dm-turns";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getActiveEncounter } from "@/lib/db/encounters";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getSheetById, listSheets, returnBorrowed, setSheetBorrower } from "@/lib/db/sheets";
import { setInitiativeFloor } from "@/lib/dm/initiative-floor";
import { spotlightRehanded } from "@/lib/dm/spotlight-logic";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { playerIdOf } from "@/lib/lent-character-logic";
import { translate } from "@/lib/messages-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The table's line is a stored message, so it is written in the campaign's
// own language, as the session lines are (src/lib/dm/session-hold.ts).
export function tableT(campaign: Campaign): (key: string, vars?: Record<string, string | number>) => string {
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage ?? "english");
  return (key, vars) => translate(locale, key, vars);
}

export function tableLine(campaign: Campaign, content: string) {
  const seq = allocateSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "system-party", content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// Everything that waited on `before` for this character now waits on
// whoever plays it.
function follow(campaign: Campaign, sheet: CharacterSheet, before: string) {
  const now = playerIdOf(sheet);
  if (now === before) {
    return;
  }
  const encounter = getActiveEncounter(campaign.id);
  const current = encounter?.orderReady ? encounter.order[encounter.turnIndex] : undefined;
  if (encounter && current?.kind === "pc" && current.characterId === sheet.id) {
    // Their turn right now: the floor moves with them at once.
    setInitiativeFloor(campaign, encounter);
    publishPersisted(campaign.id, "encounter_updated", { encounter: activePublicEncounter(campaign.id) });
  } else {
    const floor = getFloor(campaign.id);
    const sheets = listSheets(campaign.id);
    const next: Floor | null =
      floor.mode === "spotlight"
        ? spotlightRehanded(floor, sheet, before, sheets)
        : floor.mode === "hold" && floor.next?.mode === "spotlight"
          ? { ...floor, next: spotlightRehanded(floor.next, sheet, before, sheets) }
          : null;
    if (next && JSON.stringify(next) !== JSON.stringify(floor)) {
      setFloor(campaign.id, next);
      publishPersisted(campaign.id, "floor_changed", { floor: next });
    }
  }
  for (const id of readdressPendingRolls(campaign.id, sheet.id, now)) {
    const pending = getPendingRoll(id);
    if (pending) {
      publishPersisted(campaign.id, "roll_pending", { pendingRoll: publicPendingRoll(pending) });
    }
  }
}

// Hands the character to `next`, or back to its own player with null. The
// caller has already asked lendRefusal. Returns the sheet as it stands, or
// null when it is not a player's character at this table.
export function lendCharacter(campaign: Campaign, sheetId: string, next: string | null): CharacterSheet | null {
  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.campaignId !== campaign.id || sheet.isCompanion) {
    return null;
  }
  const before = playerIdOf(sheet);
  const updated = setSheetBorrower(sheet.id, next);
  if (!updated) {
    return null;
  }
  publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  follow(campaign, updated, before);
  if (playerIdOf(updated) !== before) {
    const t = tableT(campaign);
    const names = new Map(listMembers(campaign.id).map((member) => [member.userId, member.username]));
    const owner = names.get(updated.userId) ?? t("their player");
    tableLine(
      campaign,
      next
        ? t("{who} plays {name} for now, in {owner}'s place.", { who: names.get(next) ?? t("Another player"), name: updated.name, owner })
        : t("{name} is back in {owner}'s hands.", { name: updated.name, owner }),
    );
  }
  return updated;
}

// End session gives every character back to its own player, so somebody
// standing in tonight is not still doing it next week. One line says so
// when anything changed.
export function returnLentCharacters(campaign: Campaign): number {
  const lent = listSheets(campaign.id).filter((sheet) => playerIdOf(sheet) !== sheet.userId);
  const ids = new Set(returnBorrowed(campaign.id));
  if (!ids.size) {
    return 0;
  }
  const back: string[] = [];
  for (const was of lent) {
    const sheet = getSheetById(was.id);
    if (!sheet || !ids.has(sheet.id)) {
      continue;
    }
    publishPersisted(campaign.id, "sheet_updated", { sheet });
    follow(campaign, sheet, playerIdOf(was));
    back.push(sheet.name);
  }
  if (back.length) {
    const t = tableT(campaign);
    tableLine(campaign, t("The session is over: {names} back in their own players' hands.", { names: back.join(", ") }));
  }
  return back.length;
}
