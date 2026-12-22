import { getCampaignById, setStoryArc, type Campaign } from "@/lib/db/campaigns";
import { deleteEffect, insertEffect, listEffects } from "@/lib/db/active-effects";
import { getFaction, listFactions } from "@/lib/db/factions";
import { insertItemProposal } from "@/lib/db/item-proposals";
import { getParty, setParty } from "@/lib/db/party";
import { upsertPrepCards } from "@/lib/db/prep-cards";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { allocateSeq } from "@/lib/db/campaigns";
import { nowIso } from "@/lib/db/core";
import { addPlannedEvents } from "@/lib/dm/arc-logic";
import { tableNote } from "@/lib/dm/between-io";
import { privateNote } from "@/lib/dm/private-note";
import { publishEffects } from "@/lib/dm/effect-tools";
import type { Faction } from "@/lib/dm/faction-logic";
import {
  favourOf,
  giftKey,
  rankChange,
  rankNote,
  rankPerks,
  wantedRankEffects,
  withFavour,
  type FactionRank,
  type RankItem,
} from "@/lib/dm/faction-ranks-logic";
import { applyDmMutation } from "@/lib/dm/mutations";
import { currentTurnId } from "@/lib/dm/job-control";
import { shouldProposeItemChange } from "@/lib/dm/proposal-logic";
import { publicItemProposal } from "@/lib/dm/proposal-view";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { standingWith } from "@/lib/dm/faction-standing";

// Ranks and gods at the table (src/lib/dm/faction-ranks-logic.ts is the pure
// half): the one place standing and favour move, so every way they move (the
// storyteller's adjust_reputation, a deed, the GM's ladder) lands a rank the
// same way. A rank reached writes the table's line, gives its gift once (as
// an offer when the table approves its items), lays its blessing or curse
// through the effect engine, and turns its hook into prep the storyteller
// reads; a rank lost takes its perks back and keeps the gift. Shop prices and
// rank goods are read at the counter from where the party stands now, so
// they need no bookkeeping of their own.
//
// A god's side of it is between the worshipper and whoever runs the story:
// the line goes to them as a private note (private-note.ts), the gift is an
// offer only they see, the blessing is on their own list of effects alone.
// Whom they worship is all the rest of the table is ever told.

export const RANK_CARD_PREFIX = "rank:";

// Who holds a faction's ranks: every player character for a faction, the one
// worshipper for a god. Companions travel with the party but are not its
// members.
function holders(campaignId: string, faction: Faction, sheetId?: string): CharacterSheet[] {
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.isCompanion);
  return faction.kind === "deity" ? sheets.filter((sheet) => sheet.id === sheetId) : sheets;
}

// Every blessing and curse ranks lay, against what is held now: a missing
// one is laid, one whose rank is gone (or whose faction, sheet or rank was
// taken out) is lifted. Idempotent, so every move can simply call it.
export function reconcileRankEffects(campaignId: string): boolean {
  const party = getParty(campaignId);
  // Nothing is laid by one the party has not heard of (settleRanks).
  const factions = listFactions(campaignId).filter((faction) => !faction.hidden && faction.ranks.some((rank) => rank.blessing));
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.isCompanion);
  const holdings = factions.flatMap((faction) =>
    sheets.map((sheet) => ({
      sheetId: sheet.id,
      factionId: faction.id,
      ranks: faction.ranks,
      standing: faction.kind === "deity" ? favourOf(party.favour, sheet.id, faction.id) : party.reputation[faction.id] ?? 0,
    })),
  );
  const wanted = wantedRankEffects(holdings);
  const key = (sheetId: string, factionId: string, rankId: string) => `${sheetId}|${factionId}|${rankId}`;
  const wantedKeys = new Set(wanted.map((entry) => key(entry.sheetId, entry.factionId, entry.rank.id)));
  let changed = false;
  const live = new Set<string>();
  for (const sheet of sheets) {
    for (const effect of listEffects(campaignId, { kind: "character", id: sheet.id })) live.add(effect.id);
  }
  const kept = party.rankEffects.filter((entry) => {
    if (!live.has(entry.effectId)) {
      // Lifted by hand (clear_effect) or with its sheet: nothing to keep.
      changed = true;
      return false;
    }
    if (wantedKeys.has(key(entry.sheetId, entry.factionId, entry.rankId))) {
      return true;
    }
    deleteEffect(campaignId, entry.effectId);
    changed = true;
    return false;
  });
  const have = new Set(kept.map((entry) => key(entry.sheetId, entry.factionId, entry.rankId)));
  const factionName = new Map(factions.map((faction) => [faction.id, faction]));
  for (const entry of wanted) {
    if (have.has(key(entry.sheetId, entry.factionId, entry.rank.id))) continue;
    const faction = factionName.get(entry.factionId)!;
    const effect = insertEffect({
      campaignId,
      targetKind: "character",
      targetId: entry.sheetId,
      name: entry.rank.blessing!.name,
      source: faction.kind === "deity" ? `favour of ${faction.name}`.slice(0, 60) : `${entry.rank.name}, ${faction.name}`.slice(0, 60),
      modifiers: entry.rank.blessing!.modifiers,
      duration: "manual",
      remaining: 0,
      saveAbility: "",
      saveDc: 0,
      visible: faction.kind !== "deity",
      ownerOnly: faction.kind === "deity",
    });
    kept.push({ effectId: effect.id, sheetId: entry.sheetId, factionId: entry.factionId, rankId: entry.rank.id });
    changed = true;
  }
  if (changed) {
    setParty(campaignId, { ...getParty(campaignId), rankEffects: kept });
    publishEffects(campaignId);
  }
  return changed;
}

// A rank's gift to one holder, once ever: an offer the player answers when
// the table approves its items, straight into the pack otherwise.
function giveGift(campaign: Campaign, faction: Faction, rank: FactionRank, sheet: CharacterSheet, gift: RankItem): string | null {
  const key = giftKey(faction.id, rank.id, sheet.id);
  const party = getParty(campaign.id);
  if (party.rankGifts.includes(key)) {
    return null;
  }
  setParty(campaign.id, { ...party, rankGifts: [...party.rankGifts, key] });
  // The reason lands in the sheet's public history, so a god's says nothing
  // of the god: the item is in the pack for all to see, where it came from is
  // not.
  const deity = faction.kind === "deity";
  const reason = deity ? "A gift" : `${faction.name}: ${rank.name}`;
  const args = { characterId: sheet.id, item: gift.name, qty: 1, ...(gift.srdName ? { srdName: gift.srdName } : {}), reason };
  const turnId = currentTurnId();
  if (shouldProposeItemChange(campaign.gameSettings.inventoryApprovals, "grant_item", sheet)) {
    const proposal = insertItemProposal({
      campaignId: campaign.id,
      turnId,
      characterId: sheet.id,
      userId: sheet.userId,
      toolName: "grant_item",
      argsJson: JSON.stringify(args),
      summary: `Give ${gift.name} to ${sheet.name}`,
      reason,
      seq: allocateSeq(campaign.id),
      ownerOnly: deity,
    });
    publishPersisted(campaign.id, "item_proposal_added", { proposal: publicItemProposal(proposal) });
    return `${gift.name} is offered to ${sheet.name} as ${rank.name}'s gift; their player accepts it on their screen.`;
  }
  const sheets = listSheets(campaign.id);
  const { result } = applyDmMutation(campaign, turnId ?? "", "grant_item", JSON.stringify(args), sheets, new Map(sheets.map((entry) => [entry.id, entry])));
  if ("error" in result) {
    // Given back to the book so the GM may grant it by hand once the pack has
    // room: an item a full pack refused was never given.
    const fresh = getParty(campaign.id);
    setParty(campaign.id, { ...fresh, rankGifts: fresh.rankGifts.filter((entry) => entry !== key) });
    return `${gift.name}, ${rank.name}'s gift, could not go to ${sheet.name}: ${String(result.error)}`;
  }
  return `${sheet.name} receives ${gift.name} as ${rank.name}'s gift.`;
}

// A rank's hook becomes prep the storyteller already reads: a card read_card
// opens and, on a table with an arc, a planned moment. Nothing is added to
// every turn's prompt for it.
function raiseHook(campaign: Campaign, faction: Faction, rank: FactionRank, who: string) {
  const cardId = `${RANK_CARD_PREFIX}${faction.id}:${rank.id}`;
  upsertPrepCards(campaign.id, [
    {
      cardId,
      sourceId: "",
      sourceTitle: "",
      kind: "event",
      title: `${faction.name}: ${rank.name}`.slice(0, 120),
      body: `${who} reached ${rank.name} with ${faction.name}. What it opens: ${rank.hook}`,
      cues: "",
      trigger: "When the party next deals with them: bring it in.",
      role: "moment",
    },
  ]);
  const fresh = getCampaignById(campaign.id);
  if (fresh?.storyArc) {
    const joined = addPlannedEvents(fresh.storyArc, [
      { kind: "ally", name: `${faction.name}: ${rank.name}`, detail: rank.hook, trigger: "When the party next deals with them.", actHint: null, cardId },
    ]);
    if (joined.added) {
      setStoryArc(campaign.id, joined.arc);
      publishEphemeral(campaign.id, "arc_updated", {});
    }
  }
}

export type StandingMoved = { faction: Faction; before: number; after: number; who: string; gained: FactionRank[]; lost: FactionRank[]; notes: string[] };

// What a move from `before` to `after` does with the ranks: the table's line
// for each rank reached or lost, the gifts, hooks and effects. Returns the
// storyteller's words for it. With a faction or god the party has not heard
// of, the number alone moves: a rank named, a gift or a blessing would tell
// them of it, so what it earns waits until they hear (settleShown).
export function settleRanks(campaign: Campaign, faction: Faction, before: number, after: number, sheetId?: string): { gained: FactionRank[]; lost: FactionRank[]; notes: string[] } {
  const { gained, lost } = rankChange(faction.ranks, before, after);
  if (!gained.length && !lost.length) {
    return { gained, lost, notes: [] };
  }
  if (faction.hidden) {
    return { gained: [], lost: [], notes: [`The party has not heard of ${faction.name}, so nobody is told: what the standing earns comes once they have.`] };
  }
  const deity = faction.kind === "deity";
  const takers = holders(campaign.id, faction, sheetId);
  const who = deity ? takers[0]?.name ?? "A worshipper" : "The party";
  const notes: string[] = [];
  // Whom a line is for: the table, or the one worshipper and the GM.
  const tell = (line: string) => {
    if (!deity) tableNote(campaign, line, "system-party");
    else if (takers[0]) privateNote(campaign, takers[0], line);
  };
  for (const rank of lost) {
    const line = rankNote({ faction: faction.name, deity, who, rank, gained: false });
    tell(line);
    notes.push(line);
  }
  for (const rank of gained) {
    const line = rankNote({ faction: faction.name, deity, who, rank, gained: true });
    const said = `${line}${rankPerks(rank) ? ` It brings: ${rankPerks(rank)}.` : ""}`;
    tell(said);
    notes.push(said);
    if (rank.gift && campaign.kind !== "workshop") {
      for (const sheet of takers) {
        const given = giveGift(campaign, faction, rank, sheet, rank.gift);
        if (given) {
          notes.push(given);
          if (deity) tell(given);
        }
      }
    }
    if (rank.hook) {
      raiseHook(campaign, faction, rank, who);
      notes.push(`A hook opens (a prep card): ${rank.hook}`);
    }
  }
  if (deity) {
    notes.push(`Only ${who}'s player and the GM are told this: say nothing of it where the others can hear.`);
  }
  reconcileRankEffects(campaign.id);
  if ([...gained, ...lost].some((rank) => rank.priceShift || rank.stock.length)) {
    publishEphemeral(campaign.id, "shops_updated", { at: Date.now() });
  }
  return { gained, lost, notes };
}

// Moves standing (or one worshipper's favour) to `value`, and settles the
// ranks that moves. The single writer of standing.
export function setStanding(campaign: Campaign, faction: Faction, value: number, sheetId?: string): StandingMoved {
  const party = getParty(campaign.id);
  const deity = faction.kind === "deity";
  const before = standingWith(campaign.id, faction, sheetId);
  const after = Math.max(-5, Math.min(5, Math.round(value) || 0));
  setParty(campaign.id, {
    ...party,
    ...(deity && sheetId ? { favour: withFavour(party.favour, sheetId, faction.id, after) } : { reputation: { ...party.reputation, [faction.id]: after } }),
    reputationMovedAt: { ...party.reputationMovedAt, [faction.id]: nowIso() },
    factionReview: party.factionReview ? reviewWithout(party.factionReview, faction.id) : null,
  });
  const settled = before === after ? { gained: [], lost: [], notes: [] } : settleRanks(campaign, faction, before, after, sheetId);
  publishEphemeral(campaign.id, "factions_updated", {
    at: Date.now(),
    // Every seat hears this ping, so it names a faction's rank and never a
    // god's.
    ...(!deity && (settled.gained.length || settled.lost.length) ? { rank: { factionId: faction.id, gained: settled.gained.map((rank) => rank.id), lost: settled.lost.map((rank) => rank.id) } } : {}),
  });
  const who = deity ? (sheetId ? getSheetById(sheetId)?.name ?? "A worshipper" : "A worshipper") : "The party";
  return { faction, before, after, who, ...settled };
}

// The table has just heard of these (src/lib/dm/factions-heard.ts): what the
// party's standing, or each character's favour, had already earned with them.
export function settleShown(campaignId: string, factionIds: readonly string[]): void {
  const campaign = getCampaignById(campaignId);
  if (!campaign || campaign.kind === "workshop") return;
  for (const id of factionIds) {
    const faction = getFaction(id);
    if (!faction || faction.hidden) continue;
    const holding = faction.kind === "deity" ? listSheets(campaignId).filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.id) : [undefined];
    for (const sheetId of holding) {
      settleRanks(campaign, faction, 0, standingWith(campaignId, faction, sheetId), sheetId);
    }
  }
}

function reviewWithout(review: { ids: string[]; at: string }, factionId: string): { ids: string[]; at: string } | null {
  const ids = review.ids.filter((id) => id !== factionId);
  return ids.length ? { ...review, ids } : null;
}

// A god's worshippers: the characters who name it as their patron.
export function worshippersOf(campaignId: string, deityId: string): CharacterSheet[] {
  const patrons = getParty(campaignId).patrons;
  return listSheets(campaignId).filter((sheet) => !sheet.isCompanion && patrons[sheet.id] === deityId);
}
