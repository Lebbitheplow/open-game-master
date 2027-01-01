import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { campaignSeats, getCampaignById, type Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { getParty, setParty } from "@/lib/db/party";
import { currentAct, foeIsBoss, romanNumeral, sagaIndexOf } from "@/lib/dm/arc-logic";
import { tableNote } from "@/lib/dm/between-io";
import { partyPrevailed } from "@/lib/dm/cast-foes-logic";
import { actBossFell, actHoardKey, carriesCoin, hoardGold, hoardItems, partyTier } from "@/lib/dm/hoard-logic";
import type { ItemCall } from "@/lib/dm/item-claims-logic";
import { pocketsEmptied, purseAlreadyTaken, PURSE_REASON } from "@/lib/dm/fight-purse";
import { isKnockedOut } from "@/lib/dm/knockout";
import { tableT } from "@/lib/dm/lend-character";
import { payees } from "@/lib/dm/quest-reward";
import { giveFromServer } from "@/lib/dm/server-gift";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { ledgerTakenBack, turnLedger, writeTurnLedger } from "@/lib/dm/turn-marks";
import { hasHumanDm } from "@/lib/dm/viewer";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { COPPER_PER_GOLD, formatPrice } from "@/lib/srd/currency";
import { treasureTierForCr } from "@/lib/srd/treasure";

// The treasure the server leaves (hoard-logic.ts says why and how much),
// where it meets the sheets. The storyteller's tables only: a person running
// the game hands out what they like, with roll_treasure and grant_item.

type Found = { coin: string; each: string; items: Array<{ item: string; name: string; characterId: string }>; offered: boolean };

const FIGHT = "treasure:fight";
const HOARD = "treasure:hoard";
const ASKED = "treasure:asked";

// The coin split evenly and each item to whom it was picked for, through the
// one door for what the server gives (server-gift.ts), and the line the table
// reads.
function hand(campaign: Campaign, turnId: string, heroes: readonly CharacterSheet[], gold: number, finds: ReturnType<typeof hoardItems>, reason: string, say: (finds: string) => string): Found {
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
  const share = Math.floor((gold * COPPER_PER_GOLD) / heroes.length);
  const names = new Map(heroes.map((sheet) => [sheet.id, sheet]));
  let offered = false;
  const give = (sheet: CharacterSheet, gift: Parameters<typeof giveFromServer>[2]) => {
    const outcome = giveFromServer(campaign, sheet, gift, { turnId });
    offered ||= outcome === "offered";
    if (typeof outcome !== "string") {
      console.warn(`[treasure] ${sheet.name}'s share did not reach them: ${outcome.error}`);
    }
    return typeof outcome === "string";
  };
  for (const sheet of share > 0 ? heroes : []) {
    const coins = `+${formatPrice(share)}`;
    give(sheet, { toolName: "modify_gold", args: { coins }, summary: `${coins} for ${sheet.name}`, reason });
  }
  const items = finds.flatMap(({ characterId, item }) => {
    const sheet = names.get(characterId);
    return sheet && give(sheet, { toolName: "grant_item", args: { item, qty: 1 }, summary: `Give ${item} to ${sheet.name}`, reason }) ? [{ item, name: sheet.name, characterId }] : [];
  });
  const t = tableT(campaign);
  const coin = formatPrice(share * heroes.length, " ", locale);
  const each = formatPrice(share, " ", locale);
  const parts = [...(share > 0 ? [heroes.length > 1 ? t("{coin}, {each} each", { coin, each }) : coin] : []), ...items.map(({ item, name }) => t("{item} for {name}", { item, name }))];
  if (parts.length) {
    tableNote(campaign, `${say(parts.join("; "))}${offered ? ` ${t("Each player takes their share on their own screen.")}` : ""}`, "cue-coin");
  }
  return { coin: share > 0 ? coin : "", each, items, offered };
}

// What the storyteller is told of it: what is there to tell, and that it is
// already where it belongs.
function toldAs(found: Found): string {
  const things = [...(found.coin ? [`${found.coin} (${found.each} each)`] : []), ...found.items.map(({ item, name }) => `${item}, for ${name}`)];
  return `${things.join("; ")}. The server ${found.offered ? "has offered it to the players" : "has put it on their sheets"}: do not grant, pay or roll any of it again. Tell the party finding it, by these names.`;
}

function note(campaign: Campaign, turnId: string, key: string, found: Found) {
  writeTurnLedger(campaign.id, turnId, key, { treasure: toldAs(found), items: found.items });
}

// A won fight against foes with pockets leaves one purse, by the strongest of
// them, shared by whoever was in it.
export function leavePockets(campaign: Campaign, turn: DmTurn, outcome: string, beaten: readonly EncounterEnemy[], heroes: readonly CharacterSheet[], encounter?: Encounter): string | null {
  const sharing = heroes.filter((sheet) => !sheet.summon && !sheet.isCompanion);
  const foes = beaten.filter((enemy) => enemy.xp > 0 && carriesCoin(creatureTypeOf(enemy.stats)));
  if (!partyPrevailed(outcome) || !foes.length || !sharing.length || hasHumanDm(campaignSeats(campaign))) {
    return null;
  }
  if (encounter && purseAlreadyTaken(campaign, encounter, foes.map((enemy) => enemy.displayName))) {
    return "the coin on the fallen was paid out while the fight was on: there is no more of it, so pay, grant and roll nothing for them.";
  }
  const tier = treasureTierForCr(Math.max(...foes.map((enemy) => enemy.cr)));
  const found = hand(campaign, turn.id, sharing, hoardGold(tier, true), [], PURSE_REASON, (finds) => tableT(campaign)("Found on the fallen: {finds}.", { finds }));
  note(campaign, turn.id, FIGHT, found);
  return toldAs(found);
}

// The act's one hoard, or null when it was already left, no hero is there to
// find it, or a person runs the game.
export function leaveActHoard(campaignId: string, turnId: string, act?: number, sagaIndex?: number): string | null {
  const campaign = getCampaignById(campaignId);
  const arc = campaign?.storyArc;
  const heroes = payees(campaignId);
  if (!campaign || !arc || !heroes.length || hasHumanDm(campaignSeats(campaign))) {
    return null;
  }
  const at = act ?? currentAct(arc);
  const key = actHoardKey(sagaIndex ?? sagaIndexOf(arc), at);
  const party = getParty(campaignId);
  if (party.hoards.some((entry) => entry.key === key && !(entry.turnId && ledgerTakenBack(campaignId, entry.turnId, HOARD)))) {
    return null;
  }
  setParty(campaignId, { ...party, hoards: [...party.hoards.filter((entry) => entry.key !== key), { key, turnId }] });
  const tier = partyTier(heroes);
  const found = hand(campaign, turnId, heroes, hoardGold(tier, false), hoardItems(heroes, tier), `Treasure of act ${at}`, (finds) => tableT(campaign)("Treasure of Act {act}: {finds}.", { act: romanNumeral(at), finds }));
  if (turnId) {
    note(campaign, turnId, HOARD, found);
  }
  return toldAs(found);
}

// What a fight's end leaves: the foes' purse, and the act's hoard where the
// act's boss was among them.
export function leaveSpoils(campaign: Campaign, turn: DmTurn, encounter: Encounter, outcome: string, enemies: readonly EncounterEnemy[], heroes: readonly CharacterSheet[]): string | null {
  if (encounter.kind !== "fight" || !partyPrevailed(outcome)) {
    return null;
  }
  const beaten = enemies.filter((enemy) => enemy.status === "dead" || isKnockedOut(enemy));
  const arc = getCampaignById(campaign.id)?.storyArc;
  const boss = arc && actBossFell(arc, currentAct(arc), beaten.map((enemy) => enemy.displayName), foeIsBoss);
  // One or the other: a boss's hoard is what was on them too.
  return (boss ? leaveActHoard(campaign.id, turn.id) : null) ?? leavePockets(campaign, turn, outcome, beaten, heroes, encounter);
}

// The storyteller's own roll_treasure. A foe's purse the fight already left is
// not rolled twice in a turn, and a hoard is the act's, magic items and all,
// while the act still has one to find.
export function treasureCall(campaign: Campaign, turn: DmTurn, args: Record<string, unknown>): ToolResult | null {
  const already = turnLedger(campaign.id, turn.id, args.individual ? FIGHT : HOARD) ?? (args.individual ? turnLedger(campaign.id, turn.id, HOARD) : null);
  if (already) {
    return { ok: true, repeat: true, treasure: String(already.treasure), note: "This turn's treasure was already found; nothing more was rolled." };
  }
  // A turn or two after the fight, the fallen have nothing left on them: said
  // once, and another's purse is rolled when the call comes again.
  const emptied = args.individual && !turnLedger(campaign.id, turn.id, ASKED) ? pocketsEmptied(campaign) : null;
  if (emptied) {
    writeTurnLedger(campaign.id, turn.id, ASKED, {});
    return { error: `${emptied.treasure}: nothing was rolled. Tell them pocketing it. Only for the purse of somebody else, send this again.`, retry: true };
  }
  const found = args.individual ? null : leaveActHoard(campaign.id, turn.id);
  return found ? { ok: true, treasure: found } : null;
}

// What the server left on this turn as the calls that would have moved it, so
// the read of the narration does not take its telling for a find nobody
// recorded (item-claims.ts).
export function treasureCalls(campaign: Campaign, turnId: string): ItemCall[] {
  const left = [FIGHT, HOARD].map((key) => turnLedger(campaign.id, turnId, key)).filter((entry) => entry !== null);
  return left.flatMap((entry) => [
    { name: "roll_treasure", args: {}, result: { ok: true } },
    ...(entry.items as Found["items"]).map(({ item, characterId }) => ({ name: "grant_item", args: { characterId, item }, result: { ok: true } })),
  ]);
}
