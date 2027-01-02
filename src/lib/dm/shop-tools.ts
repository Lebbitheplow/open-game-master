import { recordRoll } from "@/lib/dm/roll-record";
import { playMoment } from "@/lib/dm/table-sounds";
import { checkParts, checkSaid, namedUsed, saidCheckParts, sheetTarget } from "@/lib/roll-parts";
import { z } from "zod";
import { sellsAtFullValue } from "@/lib/dm/genre-cc-a-fixer";
import type { Campaign } from "@/lib/db/campaigns";
import { allocateSeq } from "@/lib/db/campaigns";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { getClock } from "@/lib/db/clock";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { getHeroPlace } from "@/lib/db/hero-place";
import { getNpcById, getNpcByName } from "@/lib/db/npcs";
import { perkPrice, shelfWithRanks, shopPerks } from "@/lib/dm/faction-standing";
import { insertSheetAudit, listAuditSince } from "@/lib/db/sheet-audit";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { findShopNear, getShop, insertShop, listShops, listShopsAt, shopAtHand, updateShop } from "@/lib/db/shops";
import { stillToBuy } from "@/lib/dm/purchase-count";
import { madeHere, tradeOf } from "@/lib/dm/shop-trade-logic";
import { sameTownShop } from "@/lib/dm/shop-place";
import { searchItems } from "@/lib/content";
import { SRD_GEAR, SRD_GOODS } from "@/lib/srd/adventuring-gear";
import { SRD_ARMOR } from "@/lib/srd/armor";
import { bundledPriceCopper } from "@/lib/srd/starting-wealth";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { grantItemMath, removeItemMath } from "@/lib/dm/mutation-math";
import { resolvedAdvantage, resolveRollExpression, resolveSheetRef, type RollArgs, unknownSheetRef } from "@/lib/dm/rolls";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { npcCreature } from "@/lib/dm/npc-creature";
import { sheetsAgainstParty } from "@/lib/dm/combat-sides";
import { canAct } from "@/lib/dm/can-act";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { turncoatsAtTable } from "@/lib/dm/turncoat";
import { keepsFullValue, listPriceCp, magicValueOf, soldToShops, tradeTotalCp } from "@/lib/dm/trade-value";
import { cursedHold } from "@/lib/srd/cursed-items";
import { capacityProblem } from "@/lib/dm/load-rules";
import {
  addStock,
  askingPriceCp,
  findStockLine,
  BAD_FAILURE_MARGIN,
  dealFor,
  dealInWords,
  haggleDc,
  haggleSteps,
  KIND_POOL,
  markupFor,
  normalizeHaggleSkill,
  normalizeShopKind,
  normalizeShopSize,
  offerPriceCp,
  refillStock,
  renderShopsForPrompt,
  restockDue,
  shiftMarkup,
  SIZE_MARKUP,
  stepMoves,
  stockFromPool,
  takeStock,
  type Shop,
} from "@/lib/dm/shop-logic";
import { magicItemValue } from "@/lib/srd/magic-item-value";
import { MINUTES_PER_DAY } from "@/lib/dm/calendar";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { addCopper, formatCopper, formatPrice } from "@/lib/srd/currency";
import { argumentsRefusal, noneNamed, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { alreadyInPack, notCarried } from "@/lib/dm/item-logic";
import { isTableGearName } from "@/lib/db/homebrew";
import { containsPhrase, textKey, words } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";
import { lineNamed } from "@/lib/srd/item-row";
import type { EngineCall, ToolArgs } from "@/lib/dm/tool-merge-logic";

// The shop tools (docs/vtt-parity-implementation-plan.md 11.1). The server
// prices everything: the model names the item, the shelf says what it
// costs, the purse says whether it can be had. Every purchase and sale
// writes the same audit row purchase does, so the ledger reads as one.
//
// The model buys and sells through purchase alone (issue #471): a purchase
// where a shop stands that trades the item reaches buy_item or sell_item
// below (tradeCall), so a trade at a shop never skips its shelf. Both stay
// engine actions under their own names, for the Market and for callers that
// still send them.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const SHOP_TOOL_NAMES = ["open_shop", "buy_item", "sell_item", "haggle"] as const;

export const shopTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "open_shop",
      description:
        "Open the shop where the party stands. Its keeper, when named, is an NPC from GAME STATE. The server stocks its shelves from the content pack at the settlement size's markup. Call it once when the party first walks in; the shop and its prices then appear in GAME STATE. A shop already standing here (one in SHOPS HERE) is reopened as it is: its shelf, prices and haggles stay, and it restocks only when its restock day has come.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "The shop's name ('The Gilded Anvil'); one here by that name reopens." },
          kind: { type: "string", enum: ["general", "smith", "apothecary", "outfitter", "curiosities"] },
          size: { type: "string", enum: ["hamlet", "village", "town", "city"], description: "Default: village." },
          keeper: { type: "string", description: "The keeper: an NPC's exact name from GAME STATE. Omit for none." },
        },
        required: ["name", "kind"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "haggle",
      description:
        "A haggling check at a shop: success lowers prices a step, and failing the DC by 5 or more raises them a step. The server rolls it against the settlement's DC (city 12, town 13, village 15, hamlet 17) with Persuasion, or with skill intimidation (a bad failure raises prices two steps) or deception (a keeper falls for it once: one Deception try per shop). The result and the used try belong to the haggler and the characters in presentCharacterIds; anyone else pays the shop's normal price and keeps their own try. One try per character per shop until it restocks. Narrate the outcome the reply gives.",
      parameters: {
        type: "object",
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          shop: { type: "string", description: "The shop in SHOPS HERE, by name or id." },
          skill: { type: "string", enum: ["persuasion", "intimidation", "deception"] },
          presentCharacterIds: { type: "array", items: { type: "string" }, description: "Others at the counter now, who share the result: exact characterIds from GAME STATE." },
        },
        required: ["characterId", "shop"],
      },
    },
  },
];

function parse<T extends z.ZodTypeAny>(schema: T, raw: string): z.infer<T> | null {
  try {
    return schema.parse(JSON.parse(raw || "{}"));
  } catch {
    return null;
  }
}

function resolveSheet(campaign: Campaign, ref: string): CharacterSheet | null {
  const sheets = listSheets(campaign.id);
  const stale = resolveSheetRef(ref, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return stale ? getSheetById(stale.id) ?? stale : null;
}

// A shop no name found, refused with the shops the campaign has.
function noShop(campaign: Campaign, ref: string): ToolError {
  const refusal = noneNamed("There is no shop called", ref, listShops(campaign.id).map((shop) => shop.name));
  return { ...refusal, error: `${refusal.error} A new one opens with open_shop.` };
}

// By id, or by name at the party's place before anywhere else. Anywhere on
// purpose: this is the DM's hand (the console and the storyteller), which
// settles a sale at a shop the party has left, or at one opened before the
// table had a place. The Market's counter asks where the shop stands itself
// (shopElsewhere), before anything moves.
function resolveShop(campaign: Campaign, ref: string, sheetId?: string): Shop | null {
  const byId = getShop(ref);
  return byId && byId.campaignId === campaign.id ? byId : findShopNear(campaign.id, getHeroPlace(campaign.id, sheetId), ref);
}

function publishShops(campaignId: string) {
  publishEphemeral(campaignId, "shops_updated", { at: Date.now() });
}

// One line in the chat when a shop opens or reopens where the party stands:
// "<shop> is open", which the chat draws with a Browse wares button onto
// the Market (MessageItem.tsx). Once per opening: a second open_shop in the
// same breath, with nothing said since, adds no second line.
export function announceShop(campaignId: string, shop: Pick<Shop, "id" | "name">) {
  const [latest] = listRecentMessages(campaignId, 1);
  if (latest?.authorType === "system" && latest.shopId === shop.id) {
    return;
  }
  const seq = allocateSeq(campaignId);
  const message = insertCampaignMessage({ campaignId, seq, authorType: "system", glyph: "cue-coin", shopId: shop.id, content: `${shop.name} is open.` });
  publishWithSeq(campaignId, seq, "message_added", { message });
}

function publishSheet(campaign: Campaign, sheetId: string) {
  const updated = patchSheet(sheetId, {});
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// The pool a shop of this kind stocks from: the pack's items of the right
// kinds, filtered by the kind's words when it has any. Once per name: the
// pack files some items under two documents, and a shelf with two "Barrel"
// lines sells one of them and strands the other. The first item each of the
// kind's staples names is marked, and always goes on the shelf. The pack
// prices no magic item, so each is priced by its rarity under the 2014 rules
// (src/lib/srd/magic-item-value.ts) and carries that rarity for the shelf to
// choose by: commons only (SHELF_RARITIES).
// A name that says a trade ("The Glasswright's Stall") stocks that trade, each
// of its goods a line the shop always has (shop-trade-logic.ts). A general
// store keeps its own shelf beside them; the wonders of a curiosities shop
// give way to them, since that is the kind a craft with none of its own is
// opened as.
export function stockPool(kind: string, levelUp = false, name = ""): Array<{ name: string; cost: string; staple?: boolean; rarity?: string }> {
  const trade = tradeOf(name, normalizeShopKind(kind));
  const goods = trade ? poolOf({ kinds: [...trade.kinds], match: trade.sells, skip: ["trade good", "waterborne vehicle", "land vehicle"] }, levelUp) : [];
  const own = goods.length && normalizeShopKind(kind) === "curiosities" ? [] : poolOf(KIND_POOL[normalizeShopKind(kind)], levelUp);
  const always = new Set(goods.map((item) => textKey(item.name)));
  return [...goods.map((item) => ({ ...item, staple: true })), ...own.filter((item) => !always.has(textKey(item.name)))];
}

function poolOf(spec: (typeof KIND_POOL)[keyof typeof KIND_POOL], levelUp: boolean): Array<{ name: string; cost: string; staple?: boolean; rarity?: string }> {
  const pool: Array<{ name: string; cost: string; staple?: boolean; rarity?: string }> = [];
  const seen = new Set<string>();
  const stapled = new Set<string>();
  for (const itemKind of spec.kinds) {
    for (const item of packItemsOfKind(itemKind, levelUp)) {
      const magic = item.kind === "magic_item" ? magicItemValue(item) : undefined;
      const cost = magic === undefined ? item.cost : magic === null ? "" : `${magic.cp} cp`;
      if (!cost || (spec.match && !spec.match.test(item.name)) || (spec.skip?.includes(item.category) && !spec.keep?.test(item.name)) || seen.has(textKey(item.name))) {
        continue;
      }
      seen.add(textKey(item.name));
      const staple = spec.staples?.exec(item.name)?.[1];
      const first = staple !== undefined && !stapled.has(textKey(staple));
      if (first) {
        stapled.add(textKey(staple));
      }
      const rarity = magic ? magic.rarity : null;
      pool.push({ name: item.name, cost, ...(first ? { staple: true } : {}), ...(rarity ? { rarity } : {}) });
    }
  }
  return pool.length ? pool : bundledPool(spec);
}

// With no content pack installed (or none with this kind's goods), the
// bundled SRD 5.1 tables the builder prices from: weapons, armor,
// adventuring gear, packs and tack at list price, and mounts where the
// kind's skip list does not leave them out. The setting's firearms and genre armor
// and every magic item stay off the shelf, as they do at creation
// (src/lib/srd/starting-wealth.ts), so a curiosities shop stays bare.
// The weapon table prints the SRD's own rows first; the setting's firearms,
// exotics and simple genre weapons (a machete, a hurled vial) follow from
// the first firearm on, and carry no genre mark of their own.
const SRD_TABLE_WEAPONS = SRD_WEAPONS.slice(0, SRD_WEAPONS.findIndex((weapon) => weapon.category === "firearm"));

function bundledPool(spec: (typeof KIND_POOL)[keyof typeof KIND_POOL]): Array<{ name: string; cost: string }> {
  const rows: Array<{ name: string; cp: number | null }> = [
    ...(spec.kinds.includes("weapon") ? SRD_TABLE_WEAPONS.map((weapon) => ({ name: weapon.name, cp: bundledPriceCopper(weapon.name) })) : []),
    ...(spec.kinds.includes("armor") ? SRD_ARMOR.filter((armor) => !armor.genres).map((armor) => ({ name: armor.name, cp: bundledPriceCopper(armor.name) })) : []),
    ...(spec.kinds.includes("gear") ? SRD_GEAR.map((gear) => ({ name: gear.name, cp: gear.costCp })) : []),
    ...(spec.kinds.includes("gear")
      ? SRD_GOODS.filter((goods) => !spec.skip?.includes(goods.category)).map((goods) => ({ name: goods.name, cp: goods.costCp }))
      : []),
  ];
  return rows
    .filter((row): row is { name: string; cp: number } => row.cp !== null && row.cp > 0 && (!spec.match || spec.match.test(row.name)))
    .map((row) => ({ name: row.name, cost: `${row.cp} cp` }));
}

// Every pack item of one kind. The search hands back at most 200 rows a call,
// sorted by name, so one call stocked a general store from the gear before
// "M" (no torch, rope or rations, ever): every page is read until the rows
// run out.
const PAGE = 200;
function packItemsOfKind(kind: "weapon" | "armor" | "gear" | "magic_item", levelUp: boolean): ReturnType<typeof searchItems> {
  const found: ReturnType<typeof searchItems> = [];
  for (let offset = 0; offset < PAGE * 20; offset += PAGE) {
    const page = searchItems({ kind, limit: PAGE, offset, levelUp });
    found.push(...page);
    if (page.length < PAGE) {
      break;
    }
  }
  return found;
}

// A restock: a prepared shelf is refilled to what its author wrote; a shop
// the pack stocks rerolls from the pack, and keeps its shelf when the pack
// has nothing to give (no pack installed, or no item of its kind). Either
// way it is a new visit, so everybody may haggle again.
export function restockShop(shop: Shop, instant: number, levelUp: boolean, random: () => number = Math.random): Shop {
  const pooled = shop.preparedStock ? [] : stockFromPool(stockPool(shop.kind, levelUp, shop.name), shop.size, random);
  const stock = shop.preparedStock ? refillStock(shop.stock, shop.preparedStock) : pooled.length ? pooled : shop.stock;
  return updateShop(shop.id, { stock, restockedAt: instant, haggles: [] }) ?? shop;
}

const openSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.string().default("general"),
  size: z.string().default("village"),
  keeper: z.string().trim().max(80).default(""),
});

export function handleOpenShop(campaign: Campaign, rawArguments: string, random: () => number = Math.random): ToolResult {
  const args = parse(openSchema, rawArguments);
  if (!args) {
    return argumentsRefusal("Invalid arguments: open_shop needs a name and a kind.", openSchema, rawArguments);
  }
  const location = getCurrentLocation(campaign.id);
  const size = normalizeShopSize(args.size);
  const kind = normalizeShopKind(args.kind);
  const instant = getClock(campaign.id).instant;
  const keeper = args.keeper ? getNpcByName(campaign.id, args.keeper) : null;
  // A keeper no NPC answers to is left off the shop, and the model is told.
  const unknownKeeper = args.keeper && !keeper ? { keeperUnknown: `${args.keeper} is not a tracked NPC, so the shop has no keeper: register them with set_npc, then open_shop again by this shop's name.` } : {};
  // The town's own shop of that name, wherever in it the party now stands
  // (shop-place.ts): it is where the story says it is, with its shelf.
  const known = findShopNear(campaign.id, location, args.name);
  const inTown = known && location && known.locationId === location.id ? null : sameTownShop(campaign.id, location, args.name);
  const found = inTown && location ? updateShop(inTown.id, { locationId: location.id, locationName: location.name }) : known;
  // A shop already standing here, or one with no place yet that is not
  // remembered as standing somewhere else.
  const existing =
    found &&
    (!location ||
      found.locationId === location.id ||
      (!found.locationId && (!found.locationName || textKey(found.locationName) === textKey(location.name))))
      ? found
      : null;
  if (existing) {
    // Reopened as it stands (#171): a prepared or played shelf, its prices
    // and who already haggled all stay, and its keeper is only filled in
    // when it had none. It restocks only when its restock day has come.
    const due = restockDue(existing, instant, MINUTES_PER_DAY);
    const placed = updateShop(existing.id, {
      keeperNpcId: existing.keeperNpcId || keeper?.id || "",
      ...(location && !existing.locationId ? { locationId: location.id, locationName: location.name } : {}),
    })!;
    const shop = due ? restockShop(placed, instant, campaign.gameSettings.levelUp, random) : placed;
    publishShops(campaign.id);
    announceShop(campaign.id, shop);
    return { ok: true, shop: shop.name, reopened: true, restocked: due, lines: shop.stock.length, shelf: shelfLines(shop), ...unknownKeeper };
  }
  // A name that holds a shop standing here, or that one's name holds
  // ("Marla" for "Bottega di Marla"), is asked again rather than opened as a
  // second shop beside it, whose shelf and haggling would start over: a shop
  // is reopened by its whole name.
  const here = location ? listShopsAt(campaign.id, location.id, location.name) : listShops(campaign.id).filter((shop) => !shop.locationId && !shop.locationName);
  const overlapping = here.filter((shop) => containsPhrase(shop.name, args.name) || containsPhrase(args.name, shop.name));
  if (overlapping.length) {
    return {
      error: `open_shop: ${overlapping.map((shop) => `"${shop.name}"`).join(", ")} ${overlapping.length > 1 ? "stand" : "stands"} here. Send its name as it is to reopen it, or give a new shop a name of its own. Nothing was opened.`,
      retry: true,
    };
  }
  const theirs = keptUnderAnotherName(campaign.id, args.name, kind, keeper, location);
  if (theirs) {
    return {
      error: `open_shop: ${theirs.keeper} already keeps "${theirs.shop.name}" (${kind})${theirs.shop.locationName ? ` at ${theirs.shop.locationName}` : ""}, in this same town. That is their shop: the party trades there (move_party to it, then open_shop "${theirs.shop.name}"), or this one gets a keeper and a name of its own. Nothing was opened.`,
      retry: true,
    };
  }
  const shop = insertShop(campaign.id, {
    name: args.name,
    kind,
    size,
    locationId: location?.id ?? "",
    locationName: location?.name ?? "",
    keeperNpcId: keeper?.id ?? "",
    stock: stockFromPool(stockPool(kind, campaign.gameSettings.levelUp, args.name), size, random),
    markup: SIZE_MARKUP[size],
    restockedAt: instant,
  });
  publishShops(campaign.id);
  announceShop(campaign.id, shop);
  return { ok: true, shop: shop.name, reopened: false, restocked: false, lines: shop.stock.length, shelf: shelfLines(shop), note: NEW_SHELF_NOTE, ...unknownKeeper };
}

// The shop of this kind that the new shop's keeper already keeps in the same
// town: the keeper the call names, or the tracked person a word of the new
// shop's name is a word of ("Hesta's Store" for Hesta Ashcombe, who keeps
// The Last Provisions two streets away). Opened all the same, it was a
// second store for one keeper, with a shelf and prices of its own (arc run
// 2026-12-26, cap 1292). A town is a place of its own and all its parts; a
// keeper may still keep a shop in another, and one of another kind anywhere.
function keptUnderAnotherName(campaignId: string, name: string, kind: string, keeper: { id: string } | null, location: CampaignLocation | null): { shop: Shop; keeper: string } | null {
  const tree = placeTree(listLocations(campaignId));
  const townOf = (id: string) => (id ? tree.topOf(id) : "");
  const here = townOf(location?.id ?? "");
  // A name's words, cut at an apostrophe so a possessive or a particle
  // leaves the name it stands on ("Hesta's", "dell'Oracolo").
  const named = new Set(
    words(name)
      .flatMap((word) => word.split("'"))
      .filter((piece) => piece.length >= 3 && /^\p{Lu}/u.test(piece))
      .map(textKey),
  );
  for (const shop of listShops(campaignId)) {
    if (shop.kind !== kind || !shop.keeperNpcId || townOf(shop.locationId) !== here) {
      continue;
    }
    const npc = getNpcById(shop.keeperNpcId);
    if (npc && (keeper?.id === npc.id || words(npc.name).some((word) => word.length >= 3 && named.has(textKey(word))))) {
      return { shop, keeper: npc.name };
    }
  }
  return null;
}

// The whole shelf: the answer to open_shop is where the GM reads it in
// full (GAME STATE shows the first lines and counts the rest).
function shelfLines(shop: Shop): string[] {
  return shop.stock.map((line) => `${line.itemName} x${line.qty} at ${formatPrice(askingPriceCp(line.priceCp, shop.markup))}`);
}

// Said once, when a shop first opens: the shelf is rolled then, and what the
// GM told of its wares before the call ("two vials of healing draught", for
// a shelf that rolled one) is not on it.
const NEW_SHELF_NOTE = "This is the whole shelf, stocked just now: wares told before the shop opened are not on it unless listed here. Tell the shelf as it is.";

const buySchema = z.object({
  characterId: z.string().trim().min(1),
  shop: z.string().trim().min(1),
  item: z.string().trim().min(1).max(80),
  qty: z.coerce.number().int().min(1).max(99).default(1),
});

function ledger(campaign: Campaign, sheet: CharacterSheet, kind: string, delta: Record<string, unknown>, reason: string, patch: Record<string, unknown>, summary: string) {
  insertSheetAudit({ campaignId: campaign.id, characterId: sheet.id, turnId: null, kind, delta, reason, seq: allocateSeq(campaign.id), before: sheet, patch });
  insertCharacterEvent({
    libraryCharacterId: sheet.libraryCharacterId,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind: "item",
    summary,
  });
}

// Why a character cannot stand at a counter, or null when they can. The
// engine's own answer to "can this character do anything at all"
// (src/lib/dm/can-act.ts), asked outside the turn order since a counter keeps
// none: not the dead; not anyone at 0 HP, dying or stable, who is
// unconscious (SRD 5.1, Dropping to 0 Hit Points); not anyone incapacitated,
// paralyzed, stunned, unconscious or petrified, who can take no action and
// mostly can neither move nor speak (SRD 5.1, Conditions). And not a
// companion set against the party (issue 503: turned where it stood, or
// fielded against it), whose sheet the server keeps while the party decides
// what becomes of them (src/lib/dm/turncoat.ts). The turn is checked before
// the hit points, so a turncoat lying at the party's mercy is named as one.
// It used to stop only the dead and the turned, and only at a haggle: a
// dead character could still buy and sell (table audit 2026-10-26, T06).
export function awayFromCounter(campaign: Campaign, sheet: CharacterSheet): string | null {
  const able = canAct({ sheet, encounter: null, kind: "free" });
  if (!able.ok && able.reason === "dead") {
    return `${sheet.name} is dead`;
  }
  const encounter = getActiveEncounter(campaign.id);
  const against = encounter ? sheetsAgainstParty(encounter) : turncoatsAtTable(campaign.id).map((other) => other.id);
  if (against.includes(sheet.id)) {
    return `${sheet.name} has turned against the party`;
  }
  if (able.ok) {
    return null;
  }
  return able.reason === "down" ? `${sheet.name} is at 0 HP` : `${sheet.name} is ${incapacitatedBy(sheet.conditions) ?? "incapacitated"}`;
}

// Where a trade is asked from. The Market's counter (the trade route) is a
// character standing at a shop: the shop has to be where the party is now,
// and the trader able to stand there (table audit 2026-10-26, T06 and T07).
// The DM's own adjudications (buy_item, sell_item, haggle, a purchase, from
// the console or the storyteller) send no option: they settle a sale for
// anyone, at any shop, which is how a fallen friend's goods or an errand to
// the last town are settled.
export type TradeAt = { atCounter?: boolean };

// The shop is not where the party stands now, by the rule the Market lists
// by, so a stale panel or a kept shop id cannot skip the travel there.
// away marks it for the trade route, which tells the panel.
function shopElsewhere(campaign: Campaign, shop: Shop, nothing: string, sheet: CharacterSheet): (ToolError & { away: true }) | null {
  const here = getHeroPlace(campaign.id, sheet.id);
  if (shopAtHand(campaign.id, shop, here)) {
    return null;
  }
  const stands = shop.locationName.trim() ? ` It stands at ${shop.locationName.trim()}.` : "";
  return {
    error: here
      ? `${shop.name} is not at ${here.name}, where ${here.id === getCurrentLocation(campaign.id)?.id ? "the party" : sheet.name} is now, so its counter is out of reach.${stands} ${nothing}`
      : `${shop.name} is not where the party is now, so its counter is out of reach.${stands} ${nothing}`,
    refused: "rules",
    away: true,
  };
}

// Why the Market's counter turns a purchase or a sale away, or null. Asked
// before the shelf, the purse or the pack is read.
function counterRefusal(campaign: Campaign, sheet: CharacterSheet, shop: Shop, verb: "buy" | "sell"): ToolError | null {
  const nothing = "Nothing changed hands.";
  const elsewhere = shopElsewhere(campaign, shop, nothing, sheet);
  if (elsewhere) {
    return elsewhere;
  }
  const away = awayFromCounter(campaign, sheet);
  return away ? { error: `${away} and cannot ${verb}. ${nothing}`, refused: "rules" } : null;
}

export function handleBuyItem(campaign: Campaign, rawArguments: string, at: TradeAt = {}): ToolResult {
  const args = parse(buySchema, rawArguments);
  if (!args) {
    return argumentsRefusal("Invalid arguments: a purchase at a shop needs characterId, shop and item.", buySchema, rawArguments);
  }
  const sheet = resolveSheet(campaign, args.characterId);
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, listSheets(campaign.id));
  }
  const shop = resolveShop(campaign, args.shop, sheet.id);
  if (!shop) {
    return noShop(campaign, args.shop);
  }
  // At the Market's counter: before the shelf, the purse or the pack is read.
  const refused = at.atCounter ? counterRefusal(campaign, sheet, shop, "buy") : null;
  if (refused) {
    return refused;
  }
  // What the buyer's standing with the keeper's faction does here: a price
  // change, and goods only a rank is sold (src/lib/dm/faction-standing.ts).
  const perks = shopPerks(campaign.id, shop, sheet.id);
  const line = findStockLine(shelfWithRanks(shop, perks), args.item);
  if (!line) {
    // Sold a moment ago, to someone of the party: the trade is done, and
    // said so. The players buy at the Market's counter while the GM writes;
    // told "does not stock", a GM narrated two purchases as failed that
    // were paid for and in the packs (arc run 2026-12-26, F37).
    const done = at.atCounter ? null : boughtJustNow(campaign, shop, args.item);
    if (done) {
      return done;
    }
    // The GM's call is told where else the goods come from (issue 1317): a
    // peddler's wares were sent at the one shop standing here, refused, and
    // paid for with modify_gold alone. The Market's counter sells its shelf.
    const elsewhere = at.atCounter ? "" : " Goods a seller who is no shop here sells are bought with purchase, no shop named, and price for goods no list has. Nothing was bought.";
    return { error: `${shop.name} does not stock "${args.item}". On the shelf: ${shop.stock.map((entry) => entry.itemName).join(", ") || "nothing"}.${elsewhere}`, refused: "rules" };
  }
  if (line.qty < args.qty) {
    return { error: `${shop.name} has only ${line.qty} of ${line.itemName}.`, retry: true };
  }
  // The buyer's own price: the shop's, moved by a haggle they were at the
  // counter for.
  const each = perkPrice(askingPriceCp(line.priceCp, markupFor(shop, sheet.id)), perks);
  const total = each * args.qty;
  const purse = { gold: sheet.gold, copper: sheet.copper };
  if (purse.gold * 100 + purse.copper < total) {
    return { error: `${line.itemName} x${args.qty} costs ${formatPrice(total)}; ${sheet.name} carries ${formatCopper(purse.gold * 100 + purse.copper)}. They cannot afford it.`, refused: "rules" };
  }
  const paid = addCopper(purse, -total);
  const items = grantItemMath(sheet.equipment, line.itemName, args.qty, line.srdName ? { srdName: line.srdName } : {});
  // Strength x 15 pounds is all a character can carry (src/lib/dm/load-rules.ts).
  const tooHeavy = capacityProblem(sheet, items.equipment, line.itemName, paid.purse);
  if (tooHeavy) {
    return { ...tooHeavy, error: `${tooHeavy.error} Nothing was bought.` };
  }
  const patch = { gold: paid.purse.gold, copper: paid.purse.copper, equipment: items.equipment };
  patchSheet(sheet.id, patch);
  // A rank's goods are the faction's own supply, never the shop's shelf.
  if (!("forRank" in line)) {
    updateShop(shop.id, { stock: takeStock(shop.stock, line.itemName, args.qty) ?? shop.stock });
  }
  ledger(campaign, sheet, "purchase", { item: line.itemName, qty: args.qty, action: "buy", priceCp: each, shop: shop.name }, `Bought at ${shop.name}`, patch, `Bought ${line.itemName}${args.qty > 1 ? ` x${args.qty}` : ""} for ${formatPrice(total)} at ${shop.name}.`);
  publishSheet(campaign, sheet.id);
  publishShops(campaign.id);
  publishEphemeral(campaign.id, "coins", { characterId: sheet.id, direction: "out", amountCp: total, at: Date.now() });
  playMoment(campaign, "coin");
  if (at.atCounter) {
    announceTrade(campaign, `${sheet.name} buys ${line.itemName}${args.qty > 1 ? ` x${args.qty}` : ""} at ${shop.name} for ${formatPrice(total)}.`);
  }
  return { ok: true, bought: line.itemName, qty: args.qty, paid: formatPrice(total), purse: formatCopper(paid.purse.gold * 100 + paid.purse.copper), ...stillToBuy(campaign, sheet, line.itemName), note: alreadyInPack(sheet.name, true) };
}

// The purchase of this item at this shop that somebody of the party made in
// the last half hour, as the answer to buying it again once the shelf has
// run out of it: nothing moves, and the answer is the trade that was made.
const JUST_NOW_MS = 30 * 60 * 1000;

function boughtJustNow(campaign: Campaign, shop: Shop, item: string): ToolResult | null {
  const since = new Date(Date.now() - JUST_NOW_MS).toISOString();
  const sale = listAuditSince(campaign.id, since).findLast(
    (entry) =>
      entry.kind === "purchase" &&
      !entry.revertedAt &&
      entry.delta.action === "buy" &&
      entry.delta.shop === shop.name &&
      lineNamed([{ name: String(entry.delta.item ?? "") }], item) >= 0,
  );
  const buyer = sale ? getSheetById(sale.characterId) : null;
  if (!sale || !buyer) {
    return null;
  }
  const qty = Number(sale.delta.qty ?? 1);
  const paid = formatPrice(Number(sale.delta.priceCp ?? 0) * qty);
  return {
    ok: true,
    bought: String(sale.delta.item),
    qty,
    paid,
    already: true,
    note: `${buyer.name} already bought this at ${shop.name} a moment ago, at its counter, for ${paid}: it is in their pack and paid for, and the shelf has no more. Nothing changed hands now. Tell that purchase as made, and do NOT call grant_item, modify_gold or handle_item for it.`,
  };
}

// A trade made at the Market's counter leaves a line in the chat, as a move
// to or from the party's stash does (party-stash.ts): the rest of the table
// sees it, and so does the GM, in the place it reads what the players did.
// Stored in English like the stash's line; the chat words a system line in
// the reader's language where it knows the line.
function announceTrade(campaign: Campaign, content: string) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-coin", content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// A price the table cannot check is still held to the ceiling purchase keeps
// (100,000 gp a unit), so a model's number cannot mint a fortune.
const MAX_UNPRICED_CP = 10_000_000;
const sellSchema = buySchema.extend({ priceCp: z.coerce.number().int().min(1).max(MAX_UNPRICED_CP).optional() });

export function handleSellItem(campaign: Campaign, rawArguments: string, at: TradeAt = {}): ToolResult {
  const args = parse(sellSchema, rawArguments);
  if (!args) {
    return argumentsRefusal("Invalid arguments: a sale at a shop needs characterId, shop and item, and a price of at most 100,000 gp each when one is given.", sellSchema, rawArguments);
  }
  const sheet = resolveSheet(campaign, args.characterId);
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, listSheets(campaign.id));
  }
  const shop = resolveShop(campaign, args.shop, sheet.id);
  if (!shop) {
    return noShop(campaign, args.shop);
  }
  // At the Market's counter: before the shelf, the purse or the pack is read.
  const refused = at.atCounter ? counterRefusal(campaign, sheet, shop, "sell") : null;
  if (refused) {
    return refused;
  }
  if (!shop.buys) {
    return { error: `${shop.name} does not buy.${at.atCounter ? "" : " A buyer the story provides is settled with purchase, no shop named. Nothing was sold."}`, refused: "rules" };
  }
  const removal = removeItemMath(sheet.equipment, args.item, args.qty);
  if (!removal) {
    return notCarried(sheet.name, sheet.equipment.map((item) => item.name), args.item, isTableGearName(campaign.id, args.item));
  }
  const line = removal.item;
  const carried = line.name;
  // An attuned cursed item is not sold away (src/lib/srd/cursed-items.ts).
  const cursed = cursedHold(sheet, line);
  if (cursed) {
    return { error: cursed, refused: "rules" };
  }
  // SRD 5.1, Selling Treasure: "Finding someone to buy a potion or a scroll
  // isn't too hard, but other items are out of the realm of most but the
  // wealthiest nobles." A shop buys potions and scrolls; any other magic item
  // needs a buyer the story provides, settled with purchase and no shop.
  const magic = magicValueOf(line);
  if (magic && !soldToShops(line)) {
    return { error: `${shop.name} does not buy ${carried}: no shop buys a magic item other than a potion or a scroll, only one of the wealthiest nobles. A buyer the story provides is settled with purchase, no shop named. Nothing was sold.`, refused: "rules" };
  }
  // Gems, jewelry, art and trade goods keep their full value (SRD 5.1,
  // Selling Treasure), priced by the worth they were given; a name is never
  // read for a price (src/lib/dm/trade-value.ts).
  const listCp = listPriceCp(line);
  const full = keepsFullValue(line) || sellsAtFullValue(sheet);
  const each = listCp !== null ? (full ? listCp : offerPriceCp(listCp)) : args.priceCp ?? null;
  if (each === null) {
    // `unpriced`: the Market has no price to send, so it hands the sale to
    // whoever runs the story to name one (MarketPanel.tsx).
    return { error: `The pack has no price for "${carried}"; send price, the gold the keeper pays for each.`, retry: true, unpriced: true };
  }
  // Ammunition is priced by the round and its total rounded once (trade-value.ts).
  const total = listCp !== null ? (full ? tradeTotalCp(line, listCp, removal.removed, "full") : tradeTotalCp(line, listCp, removal.removed, "sell")) : each * removal.removed;
  const paid = addCopper({ gold: sheet.gold, copper: sheet.copper }, total);
  const patch = { gold: paid.purse.gold, copper: paid.purse.copper, equipment: removal.equipment };
  patchSheet(sheet.id, patch);
  updateShop(shop.id, { stock: addStock(shop.stock, carried, removal.removed, listCp ?? each * 2, line.srdName) });
  ledger(campaign, sheet, "purchase", { item: carried, qty: removal.removed, action: "sell", priceCp: each, shop: shop.name }, `Sold at ${shop.name}`, patch, `Sold ${carried}${removal.removed > 1 ? ` x${removal.removed}` : ""} for ${formatPrice(total)} at ${shop.name}.`);
  publishSheet(campaign, sheet.id);
  publishShops(campaign.id);
  publishEphemeral(campaign.id, "coins", { characterId: sheet.id, direction: "in", amountCp: total, at: Date.now() });
  playMoment(campaign, "coin");
  if (at.atCounter) {
    announceTrade(campaign, `${sheet.name} sells ${carried}${removal.removed > 1 ? ` x${removal.removed}` : ""} at ${shop.name} for ${formatPrice(total)}.`);
  }
  return { ok: true, sold: carried, qty: removal.removed, received: formatPrice(total), purse: formatCopper(paid.purse.gold * 100 + paid.purse.copper) };
}

const haggleSchema = z.object({
  characterId: z.string().trim().min(1),
  shop: z.string().trim().min(1),
  skill: z.string().trim().max(40).optional(),
  presentCharacterIds: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
});

// A haggle (Albert's rules, 2026-10-23, after #456): a win lowers the price
// a step, a failure holds it, a failure by BAD_FAILURE_MARGIN or more raises
// it (two steps for Intimidation). The new price and the used try belong to
// the haggler and the characters the call names as present at the counter;
// the party keeps no record of who stands where, so nobody else is assumed
// there. Anyone else pays the shop's own price and keeps their try.
export function handleHaggle(campaign: Campaign, rawArguments: string, at: TradeAt = {}): ToolResult {
  const args = parse(haggleSchema, rawArguments);
  if (!args) {
    return argumentsRefusal("Invalid arguments: haggle needs characterId and shop, a skill of persuasion, intimidation or deception, and presentCharacterIds as a list of characters.", haggleSchema, rawArguments);
  }
  const skill = args.skill ? normalizeHaggleSkill(args.skill) : "persuasion";
  if (!skill) {
    return { error: `A haggle is made with persuasion, intimidation or deception, not "${args.skill}".`, retry: true };
  }
  const sheet = resolveSheet(campaign, args.characterId);
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, listSheets(campaign.id));
  }
  const away = awayFromCounter(campaign, sheet);
  if (away) {
    return { error: `${away} and cannot haggle. Nothing was rolled.`, refused: "rules" };
  }
  const company: CharacterSheet[] = [];
  for (const ref of args.presentCharacterIds) {
    const other = resolveSheet(campaign, ref);
    if (!other) {
      return unknownSheetRef("presentCharacterIds", ref, listSheets(campaign.id));
    }
    if (other.id !== sheet.id && !company.some((known) => known.id === other.id)) {
      company.push(other);
    }
  }
  const shop = resolveShop(campaign, args.shop, sheet.id);
  if (!shop) {
    return noShop(campaign, args.shop);
  }
  // At the Market's counter the shop has to be where the party stands,
  // before anything is rolled or a try is used.
  const elsewhere = at.atCounter ? shopElsewhere(campaign, shop, "Nothing was rolled.", sheet) : null;
  if (elsewhere) {
    return elsewhere;
  }
  if (dealFor(shop, sheet.id)) {
    return { error: `${sheet.name} already tried their luck with ${shop.name}'s keeper.`, refused: "rules" };
  }
  if (skill === "deception" && shop.haggles.some((deal) => deal.skill === "deception")) {
    return { error: `${shop.name}'s keeper has been lied to once already and will not fall for it again. Persuasion or intimidation may still be tried.`, refused: "rules" };
  }
  // Someone named at the counter who cannot be there is the call's to fix:
  // the haggle goes ahead without them once they are left out.
  for (const other of company) {
    const absent = awayFromCounter(campaign, other);
    if (absent) {
      return { error: `${absent}, so not at the counter: send presentCharacterIds without them. Nothing was rolled.`, retry: true };
    }
  }
  // Held carriers and lasting effects ride the haggling check, and the
  // carrier is spent by it. The check is made with the keeper, so what rides
  // a check with them does too (a Glazed Blade's Persuasion with humanoids,
  // issue #1416).
  const dc = haggleDc(shop.size);
  const waits = heldDieWaits(sheet, dc);
  const keeper = shop.keeperNpcId ? getNpcById(shop.keeperNpcId) : null;
  const resolved = resolveRollExpression(
    { kind: "skill_check", skill, creature: npcCreature(campaign, keeper) } as unknown as RollArgs,
    sheet,
    { ...rollExtrasFor(campaign, sheet, "skill_check"), keepHeldDie: waits },
  );
  if ("error" in resolved || "autoFail" in resolved) {
    return "error" in resolved ? resolved : { error: `${sheet.name} cannot make that check.`, refused: "rules" };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // The player's own d20 (src/lib/dm/character-roll.ts): on physical dice
  // they roll it, and the price moves once it lands.
  // Its words, in fields (issue #1064): the shop is said by the name its
  // table gave it, and the skill by the name a sheet shows it under.
  const parts = saidCheckParts(resolved.parts ?? checkParts({ skill }), checkSaid("haggle", { from: namedUsed(shop.name) }), sheetTarget(sheet));
  // On record with the advantage the d20 was rolled with (issue #1416).
  const advantage = resolvedAdvantage(resolved);
  const rolled = rollCharacterD20(campaign, sheet, { kind: "skill_check", expression: resolved.expression, advantage, parts, dc, settleHeldDie: waits });
  recordRoll({ campaignId: campaign.id, characterId: sheet.id, requestedBy: "dm", kind: "skill_check", advantage, parts, dc, result: rolled });
  const steps = haggleSteps(skill, rolled.total, dc);
  // A companion who already haggled here keeps the price they got.
  const joining = company.filter((other) => !dealFor(shop, other.id));
  const kept = company.filter((other) => dealFor(shop, other.id));
  updateShop(shop.id, { haggles: [...shop.haggles, { ids: [sheet.id, ...joining.map((other) => other.id)], steps, skill }] });
  publishShops(campaign.id);
  const names = [sheet, ...joining].map((who) => who.name).join(" and ");
  // At an end of the ladder the step has nowhere to go, and the outcome says
  // so rather than claim a step the price never took.
  const prices = dealInWords(shop.markup, steps);
  const moved = stepMoves(shop.markup, steps);
  const outcome =
    steps < 0
      ? moved
        ? `${names} talked the keeper down: their prices here are ${prices}.`
        : `${names} talked the keeper down, but their prices here are already at their lowest: they stay where they were.`
      : steps === 0
        ? `The keeper holds firm: prices stay where they were for ${names}.`
        : moved
          ? `A bad failure (missed the DC by ${BAD_FAILURE_MARGIN} or more): the keeper raises prices for ${names}, ${prices}.`
          : `A bad failure (missed the DC by ${BAD_FAILURE_MARGIN} or more), but prices for ${names} are already at their highest: they stay where they were.`;
  return {
    ok: true,
    success: steps < 0,
    skill,
    rolled: rolled.total,
    dc,
    prices,
    steps,
    markup: shiftMarkup(shop.markup, steps),
    for: [sheet, ...joining].map((who) => who.name),
    outcome: `${outcome} Anyone else pays the shop's normal price and may still haggle once.`,
    ...(kept.length ? { keptTheirOwn: kept.map((who) => `${who.name} already haggled here and keeps that price`) } : {}),
  };
}

// The prompt's shops block for the party's place, keepers named.
export function shopsBlock(campaign: Campaign): string {
  const location = getCurrentLocation(campaign.id);
  if (!location) {
    return "";
  }
  const instant = getClock(campaign.id).instant;
  let restocked = false;
  const shops = listShopsAt(campaign.id, location.id, location.name).map((shop) => {
    // A shop past its restock day fills its shelves again as the party
    // walks in, at the same prices it opened with.
    const due = restockDue(shop, instant, MINUTES_PER_DAY);
    restocked ||= due;
    const fresh = due ? restockShop(shop, instant, campaign.gameSettings.levelUp) : shop;
    // The party's standing with the keeper's faction, as the storyteller
    // reads the shelf: its goods and its prices (a god's favour is each
    // worshipper's, so a temple's counter is read at the market's own price).
    const perks = shopPerks(campaign.id, fresh);
    return {
      ...fresh,
      stock: shelfWithRanks(fresh, perks).map((line) => ({ ...line, priceCp: perkPrice(line.priceCp, perks) })),
      keeperName: fresh.keeperNpcId ? getNpcById(fresh.keeperNpcId)?.name ?? "" : "",
      ...(perks?.shift ? { standing: `${perks.shift < 0 ? `${-perks.shift}% off` : `${perks.shift}% more`} for the party (${perks.rankName}, ${perks.factionName})` } : {}),
    };
  });
  // An open Market shows the full shelf, not the one the party emptied.
  if (restocked) {
    publishShops(campaign.id);
  }
  const names = new Map(listSheets(campaign.id).map((sheet) => [sheet.id, sheet.name]));
  return renderShopsForPrompt(shops, (id) => names.get(id) ?? "someone no longer here");
}

// The handler a purchase reaches (src/lib/dm/tool-merge.ts). A shop named in
// the call trades whatever it is asked, and refuses what it does not stock
// or buy as it always has. With none named, a shop standing where the party
// is trades the item when it stocks it (a purchase) or would buy it (a
// sale): one that already shelves it first, then the general store, then
// any other. Anything else changes hands at list price, outside a shop.
export function tradeCall(campaign: Campaign, args: ToolArgs): EngineCall {
  const action = args.action === "buy" || args.action === "sell" ? args.action : null;
  const item = String(args.item ?? "").trim();
  const named = typeof args.shop === "string" ? args.shop.trim() : "";
  const listPrice = { name: "purchase", args: Object.fromEntries(Object.entries(args).filter(([key]) => key !== "shop" && key !== "priceCp")) };
  if (!action || !item) {
    return listPrice;
  }
  const atShop = (shop: string, shelfName: string = item): EngineCall => {
    const common = { characterId: args.characterId, shop, item: shelfName, ...(args.qty !== undefined ? { qty: args.qty } : {}) };
    if (action === "buy") {
      return { name: "buy_item", args: { ...common, ...(args.waypoint !== undefined ? { waypoint: args.waypoint } : {}) } };
    }
    const priceCp = args.priceCp ?? (Number.isFinite(Number(args.price)) && Number(args.price) > 0 ? Math.round(Number(args.price) * 100) : undefined);
    return { name: "sell_item", args: { ...common, ...(priceCp !== undefined ? { priceCp } : {}) } };
  };
  const srdName = typeof args.srdName === "string" ? args.srdName.trim() : "";
  const sheetRef = typeof args.characterId === "string" ? args.characterId : null;
  const shelfOf = (shop: Shop) => shelfWithRanks(shop, shopPerks(campaign.id, shop, sheetRef ? resolveSheet(campaign, sheetRef)?.id : null));
  const shelved = (shop: Shop) => findStockLine(shelfOf(shop), item) ?? (srdName ? findStockLine(shelfOf(shop), srdName) : null);
  // Where the one who trades stands, which in a split party is not always
  // where the scene is.
  const trader = sheetRef ? resolveSheet(campaign, sheetRef)?.id : undefined;
  if (named) {
    // The shelf's own name, by the item or its English name, as below: an
    // item in the table's language was refused at a shop the call named.
    const shop = action === "buy" ? resolveShop(campaign, named, trader) : null;
    // A jar at a glasswright's is no line of any list: it is sold there all
    // the same, at the price the story agrees (shop-trade-logic.ts).
    if (shop && !shelved(shop) && madeHere(shop.name, shop.kind, item) && listPriceCp({ name: item, ...(srdName ? { srdName } : {}) }) === null) {
      return listPrice;
    }
    return atShop(named, (shop && shelved(shop)?.itemName) || item);
  }
  const location = getHeroPlace(campaign.id, trader);
  const here = location ? listShopsAt(campaign.id, location.id, location.name) : [];
  if (!here.length) {
    return listPrice;
  }
  if (action === "buy") {
    for (const shop of here) {
      const line = shelved(shop);
      if (line) {
        return atShop(shop.name, line.itemName);
      }
    }
    return listPrice;
  }
  // A shop buys a potion or a scroll and no other magic item (handleSellItem).
  const sheet = typeof args.characterId === "string" ? resolveSheet(campaign, args.characterId) : null;
  const carried = sheet ? sheet.equipment[lineNamed(sheet.equipment, item)] : undefined;
  const magic = carried ? magicValueOf(carried) : null;
  const buyers = here.filter((shop) => shop.buys && (!magic || (carried !== undefined && soldToShops(carried))));
  const buyer = buyers.find((shop) => shelved(shop)) ?? buyers.find((shop) => shop.kind === "general") ?? buyers[0];
  return buyer ? atShop(buyer.name) : listPrice;
}
