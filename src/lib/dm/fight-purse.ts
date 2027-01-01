// The coin on a fight's fallen is paid once, whoever pays it. The server
// shares out one purse as a fight ends (hoard.ts leavePockets) and tells the
// storyteller so in that call's answer; a turn later, answering "I pocket my
// share", it paid 3 gp each a second time under a reason of its own, two words
// of it shared with the server's (arc run 2027-01-01, the guard on the same
// find needs three: ai-gate.ts samePurseTwice). And coin it took off them
// before the fight was closed left the server's purse to come on top.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getLatestEndedEncounter, listEnemies, type Encounter } from "@/lib/db/encounters";
import { listAuditSince, type SheetAuditEntry } from "@/lib/db/sheet-audit";
import { foeNamedIn } from "@/lib/dm/story-xp-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { stems } from "@/lib/language/language";
import { translate } from "@/lib/messages-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { formatPrice } from "@/lib/srd/currency";

// The reason the server's own shares are written under.
export const PURSE_REASON = "Found on the fallen";
// The same sum again counts as the same purse while the find is fresh.
const SAME_SUM_MS = 30 * 60 * 1000;

const gains = (campaignId: string, since: string): SheetAuditEntry[] =>
  listAuditSince(campaignId, since).filter((entry) => entry.kind === "modify_gold" && !entry.revertedAt && Number(entry.delta.copper ?? 0) > 0);

// Whether a payment's words are about the coin on the fallen: they name one of
// the foes, speak of the fallen, or hold every telling word of the server's
// own line as the table's language writes it.
function tellsOfTheFallen(campaign: Campaign, reason: string, foes: readonly string[]): boolean {
  const language = campaign.gameSettings.tableLanguage;
  const said = new Set(stems(reason, language));
  const english = new Set(stems(reason, "english"));
  const all = (line: string, by: Campaign["gameSettings"]["tableLanguage"], words: ReadonlySet<string>) => {
    const own = stems(line, by);
    return own.length > 0 && own.every((stem) => words.has(stem));
  };
  return (
    foeNamedIn(reason, foes) !== null ||
    all("fallen", "english", english) ||
    all(translate(localeOfTableLanguage(language), "Found on the fallen: {finds}.", { finds: "" }), language, said)
  );
}

// Coin the storyteller already took off this fight's foes while it was on.
export function purseAlreadyTaken(campaign: Campaign, encounter: Encounter, foes: readonly string[]): boolean {
  return gains(campaign.id, encounter.createdAt).some((entry) => entry.reason !== PURSE_REASON && tellsOfTheFallen(campaign, entry.reason, foes));
}

// The refusal of a hero's second share of the last fight's purse, or null. A
// payment that is something else goes through modify_gold with `additional`,
// that tool's own field, so one that only looks alike costs one more call.
// `split`: the sum is a party_award's share, sent with the rest of that call.
export function fightPurseTwice(campaign: Campaign, sheet: CharacterSheet, copper: number, reason: string, split = false): ToolError | null {
  const fight = getActiveEncounter(campaign.id) ? null : getLatestEndedEncounter(campaign.id);
  const paid = fight ? gains(campaign.id, fight.createdAt).findLast((entry) => entry.characterId === sheet.id && entry.reason === PURSE_REASON) : undefined;
  if (!fight || !paid) {
    return null;
  }
  const share = Number(paid.delta.copper ?? 0);
  const sameSum = copper === share && Date.now() - Date.parse(paid.createdAt) < SAME_SUM_MS;
  if (!sameSum && !tellsOfTheFallen(campaign, reason, listEnemies(fight.id).filter((enemy) => enemy.xp > 0).map((enemy) => enemy.displayName))) {
    return null;
  }
  return {
    error: `The coin on the fallen was paid as the fight ended: ${sheet.name} has their ${formatPrice(share)} of it already, and nothing changed. Tell them pocketing it and pay nothing more. ${split ? "Send party_award again without gold for the rest of it. Only another sum from another source is paid, by modify_gold with additional true" : "Only for another sum from another source, send it again with additional true"}.`,
    retry: true,
  };
}

// roll_treasure for one foe's pockets, once the fight's purse is paid.
export function pocketsEmptied(campaign: Campaign): { treasure: string } | null {
  const fight = getActiveEncounter(campaign.id) ? null : getLatestEndedEncounter(campaign.id);
  const shares = fight ? gains(campaign.id, fight.createdAt).filter((entry) => entry.reason === PURSE_REASON) : [];
  const fresh = shares.filter((entry) => Date.now() - Date.parse(entry.createdAt) < SAME_SUM_MS);
  return fresh.length ? { treasure: `${formatPrice(fresh.reduce((sum, entry) => sum + Number(entry.delta.copper ?? 0), 0))} was found on the fallen and is on the party's sheets already` } : null;
}
