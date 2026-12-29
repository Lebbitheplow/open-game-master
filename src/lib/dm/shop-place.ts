// Which shop a name means, and where it stands (arc run 2026-12-28, #10).

import type { Campaign } from "@/lib/db/campaigns";
import { getDmTurn } from "@/lib/db/dm-turns";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listAuditSince } from "@/lib/db/sheet-audit";
import { listShops, updateShop } from "@/lib/db/shops";
import { currentTurnId } from "@/lib/dm/job-control";
import { samePlaceBare } from "@/lib/dm/same-site-logic";
import type { Shop } from "@/lib/dm/shop-logic";
import { publishEphemeral } from "@/lib/events";
import { containsPhrase } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";

// A shop of this name in the same town, at another spot of it: "Salt-Market
// Apothecary" opened in a temple is "The Salt-Market Apothecary" the party
// has known since the first act, whose shelf and haggling it keeps. A town is
// a place of its own and all its parts. Two towns can each have a General
// Store, so another town's is never it.
export function sameTownShop(campaignId: string, location: CampaignLocation | null, name: string): Shop | null {
  if (!location) {
    return null;
  }
  const tree = placeTree(listLocations(campaignId));
  const town = tree.topOf(location.id);
  return listShops(campaignId).find((shop) => shop.locationId && samePlaceBare(shop.name, name) && tree.topOf(shop.locationId) === town) ?? null;
}

// The scene moves on in the turn that opened a shop: the storyteller names
// the shop first and walks the party to it second, and the shop stayed behind
// at the place they left. One opened this turn, where nobody has traded yet,
// comes along when the place is the shop's own ("The Salt-Market
// Apothecary"), or when the move is what the shop was opened for: a walk
// within the same town.
export function shopsFollowMove(campaign: Campaign, fromId: string, to: CampaignLocation): void {
  const turnId = currentTurnId();
  const turn = turnId ? getDmTurn(turnId) : null;
  if (!turn || fromId === to.id) {
    return;
  }
  const tree = placeTree(listLocations(campaign.id));
  const sameTown = tree.topOf(fromId) === tree.topOf(to.id);
  const traded = new Set(listAuditSince(campaign.id, turn.createdAt).filter((entry) => entry.kind === "purchase").map((entry) => String(entry.delta.shop ?? "")));
  const moved = listShops(campaign.id).filter(
    (shop) =>
      shop.locationId === fromId &&
      shop.createdAt >= turn.createdAt &&
      !traded.has(shop.name) &&
      !shop.haggles.length &&
      (sameTown || containsPhrase(to.name, shop.name) || containsPhrase(shop.name, to.name)),
  );
  for (const shop of moved) {
    updateShop(shop.id, { locationId: to.id, locationName: to.name });
  }
  if (moved.length) {
    publishEphemeral(campaign.id, "shops_updated", { at: Date.now() });
  }
}
