import type { Campaign } from "@/lib/db/campaigns";
import { realmTagFor } from "@/lib/realms/realm-here";
import { getClock } from "@/lib/db/clock";
import { listLocations, setLocationLayout, type CampaignLocation } from "@/lib/db/locations";
import { insertLoreEntry } from "@/lib/db/lore";
import { createNpcFromDraft, getNpcByName, listNpcs, type Npc } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { placeTree } from "@/lib/overworld/places";
import { insertRollTable } from "@/lib/db/roll-tables";
import { insertShop, listShops } from "@/lib/db/shops";
import { SIZE_MARKUP, stockFromPool } from "@/lib/dm/shop-logic";
import { stockPool } from "@/lib/dm/shop-tools";
import { generateSettlement, seedFromText, settlementSeat, SETTLEMENT_ROLES, type Settlement } from "@/lib/overworld/settlement";
import { publishEphemeral } from "@/lib/events";
import type { ToolError } from "@/lib/dm/tool-errors";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

// Writing a generated settlement into a campaign (docs/vtt-parity-implementation-plan.md
// 12.1): the people join the cast of the settlement, the shops open there
// with stock from the pack, the rumours become a roll table and the hook a
// lore entry only the DM reads. A place already peopled is left alone.
//
// The settlement is the bigger place the spot is part of, never the spot
// (src/lib/overworld/settlement.ts settlementSeat): asked for the town's
// shops in a widow's house, the server made a town of the house.

export type PopulateOutcome = { ok: true; settlement: Settlement; place: CampaignLocation; npcs: number; shops: number } | ToolError;

type Seat = { seat: CampaignLocation; tree: CampaignLocation[] } | { building: string };

function seatOf(campaignId: string, location: CampaignLocation): Seat {
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const found = settlementSeat(
    location.id,
    places.map((place) => ({ id: place.id, kind: (place.id === location.id ? location.ambience?.bed : place.ambience?.bed) || null, parentId: tree.parentOf.get(place.id) ?? null })),
  );
  if ("building" in found) {
    return found;
  }
  const seat = places.find((place) => place.id === found.seatId) ?? location;
  const ids = new Set([seat.id, ...tree.descendantsOf(seat.id)]);
  return { seat, tree: places.filter((place) => ids.has(place.id)) };
}

// Where an NPC is found, read against a settlement's places: "The Last
// Physic, Harrowmere market row" is in Harrowmere.
function livesIn(npc: Npc, tree: readonly CampaignLocation[]): boolean {
  return Boolean(npc.location.trim()) && tree.some((place) => containsPhrase(npc.location, place.name));
}

function written(campaign: Campaign, seat: CampaignLocation, tree: readonly CampaignLocation[]): boolean {
  const here = textKey(seat.name);
  const names = new Set(tree.map((place) => textKey(place.name)));
  return (
    listNpcs(campaign.id).some((npc) => textKey(npc.location) === here) ||
    listShops(campaign.id).some((shop) => (shop.locationId ? tree.some((place) => place.id === shop.locationId) : Boolean(textKey(shop.locationName)) && names.has(textKey(shop.locationName))))
  );
}

// Whether the settlement a place belongs to has its people already: someone
// lives in the settlement itself, or a shop stands anywhere in it. People of
// the story found in one of its houses do not make the town written.
export function placeIsWritten(campaign: Campaign, location: CampaignLocation): boolean {
  const seat = seatOf(campaign.id, location);
  return "building" in seat ? written(campaign, location, [location]) : written(campaign, seat.seat, seat.tree);
}

// The words for "generic townsfolk role X is taken": someone of the cast
// found in the settlement whose role or name says it.
function filledRoles(campaign: Campaign, tree: readonly CampaignLocation[]): Array<{ role: string; name: string }> {
  const people = listNpcs(campaign.id).filter((npc) => !npc.archived && livesIn(npc, tree));
  return SETTLEMENT_ROLES.flatMap((role) => {
    const holder = people.find((npc) => containsPhrase(`${npc.role} ${npc.name}`, role));
    return holder ? [{ role, name: holder.name }] : [];
  });
}

export function populateSettlement(campaign: Campaign, location: CampaignLocation, options: { size?: unknown; terrain?: unknown; seed?: number; force?: boolean } = {}): PopulateOutcome {
  const found = seatOf(campaign.id, location);
  if ("building" in found) {
    return {
      error: `${location.name} is one building (${found.building.replace(/_/g, " ")}), and a settlement is a whole village or town. Say which town it stands in first (move_party with the same name and partOf, or "Part of" in the places list), then populate again: the town gets the people and the shops.`,
      refused: "rules",
    };
  }
  const { seat, tree } = found;
  if (!options.force && written(campaign, seat, tree)) {
    return { error: `${seat.name} already has people in it: GAME STATE lists them and its shops. Narrate from those.`, refused: "rules" };
  }
  const settlement = generateSettlement({
    name: seat.name,
    size: options.size,
    terrain: options.terrain,
    genre: campaign.gameSettings.genre,
    seed: options.seed ?? seedFromText(`${campaign.id}|${seat.name}`),
    // Nobody new takes a name the table already has: a hero's, anyone's on
    // the cast, or one the story plans.
    heroes: listSheets(campaign.id).map((sheet) => sheet.name),
    taken: [
      ...listNpcs(campaign.id).flatMap((npc) => [npc.name, ...npc.aliases]),
      ...(campaign.storyArc?.cast ?? []).map((entry) => entry.name),
    ],
    filled: filledRoles(campaign, tree),
  });
  let npcs = 0;
  for (const draft of settlement.npcs) {
    if (getNpcByName(campaign.id, draft.name)) {
      continue;
    }
    createNpcFromDraft(campaign.id, draft);
    npcs += 1;
  }
  const instant = getClock(campaign.id).instant;
  let shops = 0;
  for (const shop of settlement.shops) {
    const keeper = getNpcByName(campaign.id, shop.keeper);
    insertShop(campaign.id, {
      name: shop.name,
      kind: shop.kind,
      size: shop.size,
      locationId: seat.id,
      locationName: seat.name,
      keeperNpcId: keeper?.id ?? "",
      stock: stockFromPool(stockPool(shop.kind, campaign.gameSettings.levelUp, shop.name), shop.size),
      markup: SIZE_MARKUP[shop.size],
      restockedAt: instant,
    });
    shops += 1;
  }
  insertRollTable({
    campaignId: campaign.id,
    name: `Rumours in ${settlement.name}`,
    entries: settlement.rumours,
    createdByUserId: campaign.ownerUserId,
  });
  insertLoreEntry({
    campaignId: campaign.id,
    category: "history",
    title: settlement.hook.title,
    body: settlement.hook.body,
    tags: ["hook", settlement.name],
    visibility: "dm",
    // A town founded in a realm away from home keeps its hook there (issue
    // 1352): the GM reads it while the party is in that realm.
    realmId: realmTagFor(campaign.id, seat.name),
  });
  if (!seat.layoutDescription.trim()) {
    setLocationLayout(seat.id, settlement.layoutDescription);
  }
  publishEphemeral(campaign.id, "npc_updated", { at: Date.now() });
  publishEphemeral(campaign.id, "shops_updated", { at: Date.now() });
  publishEphemeral(campaign.id, "lore_updated", { at: Date.now() });
  return { ok: true, settlement, place: seat, npcs, shops };
}
