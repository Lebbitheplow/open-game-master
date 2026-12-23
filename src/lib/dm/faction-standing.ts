import { getFaction } from "@/lib/db/factions";
import { getNpcById } from "@/lib/db/npcs";
import { getParty } from "@/lib/db/party";
import type { Faction } from "@/lib/dm/faction-logic";
import { favourOf, priceShiftFor, rankShelf, shiftedPrice } from "@/lib/dm/faction-ranks-logic";
import type { Shop, StockLine } from "@/lib/dm/shop-logic";
import { textKey } from "@/lib/language/text-logic";
import { getPlaceRecord } from "@/lib/db/place-states";
import { getLocationByName } from "@/lib/db/locations";
import { placeStateForSeat } from "@/lib/world/place-state-logic";

// Where a character stands with a faction, and what that does at a member's
// counter (src/lib/dm/faction-ranks-logic.ts). Read-only, with no engine
// imports, so the shop tools and the prompt can ask it freely.

// A character's standing with a faction: the party's for a faction, their
// own favour for a god.
export function standingWith(campaignId: string, faction: Faction, sheetId?: string | null): number {
  const party = getParty(campaignId);
  if (faction.kind === "deity") {
    return sheetId ? favourOf(party.favour, sheetId, faction.id) : 0;
  }
  return party.reputation[faction.id] ?? 0;
}

// ---- at the counter ----

export type ShopPerks = {
  // Percent on the shop's prices for this buyer (minus is off).
  shift: number;
  // Where it comes from, for the Market and the storyteller.
  rankName: string;
  factionName: string;
  // Goods the buyer's rank opens here, as shelf lines.
  lines: Array<StockLine & { forRank: string }>;
};

const touchesCounter = (faction: Faction | null, campaignId: string): faction is Faction =>
  Boolean(faction && faction.campaignId === campaignId && faction.ranks.some((rank) => rank.priceShift || rank.stock.length));

// The faction holding the shop's place, or the bigger place it is part of
// (src/lib/world/place-state-logic.ts), as the party has heard it: a town a
// faction holds trades on its masters' terms, and a holding the party has not
// heard of must not show itself in a price.
function holderOfShopPlace(campaignId: string, shop: Pick<Shop, "locationId">): string | null {
  const record = shop.locationId ? getPlaceRecord(campaignId, shop.locationId) : null;
  if (!record) return null;
  const held = (place: typeof record | null) => {
    const state = place ? placeStateForSeat(place.state, place.history, false).state : null;
    return state?.kind === "held" && state.factionId ? state.factionId : null;
  };
  const parent = record.parentName ? getLocationByName(campaignId, record.parentName) : null;
  return held(record) ?? (parent ? held(getPlaceRecord(campaignId, parent.id)) : null);
}

// What standing does at a shop whose keeper belongs to a faction, or that
// stands in a place a faction holds: its price change and the goods only a
// rank is sold, for the buyer (a god's favour is theirs) or the party. The
// keeper's own faction comes first. null when neither has a rank that
// touches a counter.
export function shopPerks(campaignId: string, shop: Pick<Shop, "keeperNpcId" | "locationId">, buyerId?: string | null): ShopPerks | null {
  const keeper = shop.keeperNpcId ? getNpcById(shop.keeperNpcId) : null;
  const own = keeper?.factionId ? getFaction(keeper.factionId) : null;
  const holder = touchesCounter(own, campaignId) ? null : holderOfShopPlace(campaignId, shop);
  const faction = touchesCounter(own, campaignId) ? own : holder ? getFaction(holder) : null;
  // One the party has not heard of must not show itself in a price, or by
  // name beside it.
  if (!touchesCounter(faction, campaignId) || faction.hidden) {
    return null;
  }
  const standing = standingWith(campaignId, faction, buyerId);
  const price = priceShiftFor(faction.ranks, standing);
  const lines = rankShelf(faction.ranks, standing).map((item) => ({
    itemName: item.name,
    // A rank's goods are the faction's own supply: its members always have
    // them for a holder of the rank.
    qty: 99,
    priceCp: item.priceCp,
    note: "",
    ...(item.srdName ? { srdName: item.srdName } : {}),
    forRank: `${item.rank.name} of ${faction.name}`,
  }));
  if (!price.shift && !lines.length) {
    return null;
  }
  return { shift: price.shift, rankName: price.rank?.name ?? "", factionName: faction.name, lines };
}

// The shelf a buyer sees: the shop's own lines, then the goods their rank
// opens that the shop does not already carry.
export function shelfWithRanks(shop: Shop, perks: ShopPerks | null): Array<StockLine & { forRank?: string }> {
  if (!perks?.lines.length) {
    return shop.stock;
  }
  const own = new Set(shop.stock.map((line) => textKey(line.itemName)));
  return [...shop.stock, ...perks.lines.filter((line) => !own.has(textKey(line.itemName)))];
}

export function perkPrice(priceCp: number, perks: ShopPerks | null): number {
  return shiftedPrice(priceCp, perks?.shift ?? 0);
}
