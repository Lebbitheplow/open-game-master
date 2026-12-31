import { normalizeReputation } from "@/lib/dm/faction-logic";
import { normalizeFavour, normalizePatrons, normalizeRankEffects, type FavourBook, type RankEffect } from "@/lib/dm/faction-ranks-logic";
import { describeFormation, normalizeFormationChange, type FormationChange } from "@/lib/dm/formation-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { listedItemTags } from "@/lib/schemas/item-tags";
import { equipmentItemSchema, type EquipmentItem } from "@/lib/schemas/sheet";
import { addRowMath } from "@/lib/dm/mutation-math";
import { PARTY_BACKSTORY_MAX } from "@/lib/dm/party-story";
import { normalizeAway, normalizeCame, normalizeCut, normalizeParting, type PartyCame, type PartyCut, type PartyGroup, type PartyParting } from "@/lib/dm/party-split-logic";

// The party as a thing in its own right.
//
// Party gold, the shared pack, the party's XP and where the party IS were all
// smeared across N character sheets: "the party has 340 gold" meant adding up
// five purses, "the rope is in the party's kit" meant picking a character to
// hold it, and splitting a hoard meant N writes that could half-fail. This is
// the one record those facts live on instead.
//
// Modelled on dnd5e's data/actor/group.mjs: a party is a container with its
// own currency and inventory, not a sixth character. It has no hit points, no
// abilities and no sheet, and nothing here can be attacked or healed.
//
// Pure by design: no I/O, so scripts/test-party.mjs can load it. The client
// takes the types alone.

// What a carried row says about how its holder wears it, and what is read
// again from the workshop entry on every sheet read. None of it is the item's.
const WORN_FIELDS = ["equipped", "heldGuess", "layered", "attuned", "attuning", "curseLifted", "ablaze", "gear", "enhanced"] as const;

// A line of the shared pack is the carried row without how it was worn: a
// wand keeps its charges, an infused shield its infusion, a workshop sword the
// entry its mechanics are read from (issue #1593). It used to keep eight
// fields, and the rest were gone when the thing was taken back out. Its weight
// is per unit: the pack still has to be carried by someone.
export type PartyItem = Omit<EquipmentItem, (typeof WORN_FIELDS)[number]>;

export type PartyState = {
  // Standing with each faction by id, minus five to five
  // (src/lib/dm/faction-logic.ts). Absent ids read as zero.
  reputation: Record<string, number>;
  // When each faction's standing last moved (an ISO instant), so the GM's
  // block can say which factions the party has dealt with since (issue 870).
  reputationMovedAt: Record<string, string>;
  // The factions a closed chapter dealt with whose standing did not move,
  // for the next GM turn to settle once; `at` is when the chapter closed.
  factionReview: { ids: string[]; at: string } | null;
  // Each character's favour with each god (a faction of kind deity), minus
  // five to five, and the god each names as patron (faction-ranks-logic.ts).
  // A god's favour is a worshipper's own, never the party's.
  favour: FavourBook;
  patrons: Record<string, string>;
  // The rank gifts already given (giftKey), so a rank lost and won back
  // gives nothing twice.
  rankGifts: string[];
  // The hoards the server has left the party, by act (hoard-logic.ts
  // actHoardKey), each with the turn it was found on, so an act pays once and
  // a turn taken back gives its hoard back to the act.
  hoards: Array<{ key: string; turnId: string }>;
  // The blessings and curses ranks laid, so each is lifted with its rank.
  rankEffects: RankEffect[];
  // The common purse, in copper (src/lib/srd/currency.ts). Separate from
  // every character's own money: what the party banked together is not
  // anyone's to spend alone.
  copper: number;
  // The shared pack: rope, rations, the lantern nobody wants to carry.
  inventory: PartyItem[];
  // XP the party has earned as a group but not yet handed out. Awards still
  // land on sheets; this is the pool between "they earned it" and "everyone
  // takes their share", which is what makes a session's XP dividable.
  bankedXp: number;
  // Where the party is, as one fact rather than five. Free text, because a
  // location in ODM is a name and a description, not a coordinate.
  location: string;
  // The marching order, as character ids. Front of the list walks first,
  // which is what a trap, an ambush and a narrow corridor all want to know.
  // The travel formation in force (issue 230, formation-logic.ts).
  marchingOrder: string[];
  // The last change to it and the answers of the players it moved: a
  // proposal waiting on them, or a change already in force.
  formationChange: FormationChange | null;
  // What the party is doing between scenes: "resting", "on the road to
  // Dunmar", "searching the archive". One line, shown to the table.
  activity: string;
  // Optional: the table's shared account of who these characters are to
  // each other, written in the lobby (src/lib/dm/party-story.ts). Any seated
  // player, the lead or a DM may rewrite it and the latest save wins, so the
  // record keeps who saved it last and when. "" is no backstory.
  backstory: string;
  backstoryBy: string;
  backstoryAt: string;
  // The party split up (issue 951, party-split-logic.ts): the groups that are
  // not in the scene, each at its own place, and the last time the scene took
  // someone in from elsewhere. Empty and null while the party is together.
  away: PartyGroup[];
  cut: PartyCut | null;
  came: PartyCame | null;
  parting: PartyParting | null;
  // The places, by id, that a move made while the party was split: where
  // only some of them ever went. Taken off the map again when the split is
  // undone as a mistake (party-split.ts settlePartyMove), and forgotten when
  // the party comes together any other way.
  made: string[];
  // The places only the lead's correction has put anybody at, and that no
  // reply has been told at yet (place-correction.ts): new to the map (`made`)
  // or known and never stood in. `at` is the newest line of the transcript
  // then. A wrong pick put right by the next correction is taken back.
  corrected: PartyCorrected[];
};

type PartyCorrected = { id: string; made: boolean; at: number };

function normalizeCorrected(raw: unknown): PartyCorrected[] {
  return (Array.isArray(raw) ? raw : [])
    .flatMap((entry: unknown) => {
      const { id, made, at } = (entry ?? {}) as Record<string, unknown>;
      return typeof id === "string" && id ? [{ id, made: made === true, at: Math.max(0, Math.round(Number(at) || 0)) }] : [];
    })
    .slice(-12);
}

export const PARTY_ITEM_NAME_MAX = 80;
export const PARTY_ACTIVITY_MAX = 120;
export const PARTY_LOCATION_MAX = 120;
export const MAX_PARTY_ITEMS = 120;
export const PARTY_ITEM_QTY_MAX = 9999;

export function emptyParty(): PartyState {
  return {
    reputation: {},
    reputationMovedAt: {},
    factionReview: null,
    favour: {},
    patrons: {},
    rankGifts: [],
    hoards: [],
    rankEffects: [],
    copper: 0,
    inventory: [],
    bankedXp: 0,
    location: "",
    marchingOrder: [],
    formationChange: null,
    activity: "",
    backstory: "",
    backstoryBy: "",
    backstoryAt: "",
    away: [],
    cut: null,
    came: null,
    parting: null,
    made: [],
    corrected: [],
  };
}

// The party as the whole table may read it. Whom each character worships is
// open; how a god regards them, the gifts and blessings a rank laid and when
// a standing last moved are not: favour is told through the factions route,
// which knows whose character the reader plays (faction-view.ts). The books
// go out empty rather than missing, so an app that reads them finds none.
// `hidden`: the factions the party has not heard of (db/factions.ts), whose
// standing would say that something is there.
export function publicParty(party: PartyState, hidden: ReadonlySet<string>): PartyState {
  const reputation = Object.fromEntries(Object.entries(party.reputation ?? {}).filter(([id]) => !hidden.has(id)));
  return { ...party, reputation, favour: {}, rankGifts: [], hoards: [], rankEffects: [], reputationMovedAt: {}, factionReview: null };
}

// Anything unreadable reads as an empty party rather than throwing: a corrupt
// pack should cost the party its rope, not the session.
export function normalizeParty(raw: unknown): PartyState {
  if (!raw || typeof raw !== "object") {
    return emptyParty();
  }
  const record = raw as Record<string, unknown>;
  return {
    reputation: normalizeReputation(record.reputation),
    reputationMovedAt: normalizeMovedAt(record.reputationMovedAt),
    factionReview: normalizeFactionReview(record.factionReview),
    favour: normalizeFavour(record.favour),
    patrons: normalizePatrons(record.patrons),
    rankGifts: Array.isArray(record.rankGifts) ? [...new Set(record.rankGifts.filter((key): key is string => typeof key === "string" && key.length <= 260))].slice(-400) : [],
    hoards: Array.isArray(record.hoards)
      ? record.hoards.flatMap((entry: unknown) => {
          const { key, turnId } = (entry ?? {}) as Record<string, unknown>;
          return typeof key === "string" && key ? [{ key: key.slice(0, 80), turnId: typeof turnId === "string" ? turnId : "" }] : [];
        }).slice(-200)
      : [],
    rankEffects: normalizeRankEffects(record.rankEffects),
    copper: Math.max(0, Math.round(Number(record.copper) || 0)),
    inventory: Array.isArray(record.inventory)
      ? (record.inventory as Array<Record<string, unknown>>)
          .map((item) => normalizeItem(item))
          .filter((item): item is PartyItem => item !== null)
          .slice(0, MAX_PARTY_ITEMS)
      : [],
    bankedXp: Math.max(0, Math.round(Number(record.bankedXp) || 0)),
    location: String(record.location ?? "").slice(0, PARTY_LOCATION_MAX),
    marchingOrder: Array.isArray(record.marchingOrder)
      ? (record.marchingOrder as unknown[]).slice(0, 12).map((id) => String(id))
      : [],
    formationChange: normalizeFormationChange(record.formationChange),
    activity: String(record.activity ?? "").slice(0, PARTY_ACTIVITY_MAX),
    backstory: String(record.backstory ?? "").slice(0, PARTY_BACKSTORY_MAX),
    backstoryBy: String(record.backstoryBy ?? "").slice(0, 80),
    backstoryAt: String(record.backstoryAt ?? "").slice(0, 40),
    away: normalizeAway(record.away),
    cut: normalizeCut(record.cut),
    came: normalizeCame(record.came),
    parting: normalizeParting(record.parting),
    made: Array.isArray(record.made) ? [...new Set((record.made as unknown[]).map((id) => String(id)).filter(Boolean))].slice(0, 12) : [],
    corrected: normalizeCorrected(record.corrected),
  };
}

// The fields read below in the pack's own way, and those a row never keeps here.
const READ_APART: ReadonlySet<string> = new Set(["name", "qty", "weight", "identified", "srdName", "tags", "worth", "spell", ...WORN_FIELDS]);
const KEPT_FIELDS = Object.entries(equipmentItemSchema.shape).filter(([field]) => !READ_APART.has(field));

// Each field is checked by the sheet's own rule for it, and one that does not
// read is left out alone: a bad charge count costs the count, not the wand.
function normalizeItem(raw: Record<string, unknown>): PartyItem | null {
  const name = String(raw?.name ?? "").trim().slice(0, PARTY_ITEM_NAME_MAX);
  if (!name) {
    return null;
  }
  const qty = Math.min(PARTY_ITEM_QTY_MAX, Math.max(1, Math.round(Number(raw?.qty) || 1)));
  const weight = Number(raw?.weight);
  const worth = Number(raw?.worth);
  const tags = Array.isArray(raw?.tags) ? listedItemTags(raw.tags) : [];
  const kept: Record<string, unknown> = {};
  for (const [field, rule] of KEPT_FIELDS) {
    const read = raw[field] === undefined ? null : rule.safeParse(raw[field]);
    if (read?.success && read.data !== undefined) {
      kept[field] = read.data;
    }
  }
  return {
    ...(kept as Partial<PartyItem>),
    name,
    qty,
    ...(Number.isFinite(weight) && weight > 0 ? { weight } : {}),
    ...(raw?.identified === false ? { identified: false } : {}),
    ...(typeof raw?.srdName === "string" && raw.srdName.trim() ? { srdName: raw.srdName.trim() } : {}),
    ...(tags.length ? { tags } : {}),
    ...(Number.isFinite(worth) && worth > 0 ? { worth } : {}),
    ...(typeof raw?.spell === "string" && raw.spell.trim() ? { spell: raw.spell.trim() } : {}),
  };
}

// ---- the shared pack ----

// A row a character hands over, laid in the pack as it is and merged into the
// same thing there, by the rule a sheet merges by (mutation-math.ts
// addRowMath): two lines of "Rope (50 ft.)" is a bookkeeping bug, not two
// kinds of rope.
export function addStashRow(inventory: PartyItem[], row: EquipmentItem): PartyItem[] {
  const kept: Partial<EquipmentItem> = { ...row };
  for (const field of WORN_FIELDS) {
    delete kept[field];
  }
  return addRowMath(inventory, kept as PartyItem);
}

// Why a name finds nothing in the pack. `known`: the table's rules know an
// item by that name (isTableGearName), so one the pack lacks is the game
// saying no rather than a name to fix.
export function notInPack(inventory: PartyItem[], name: string, known: boolean): ToolError {
  return known
    ? { error: `The pack does not hold "${name}".`, refused: "rules" }
    : {
        error: `The pack holds nothing called "${name}", and no item by that name is known. ${
          inventory.length ? `It holds: ${inventory.map((row) => row.name).join(", ")}.` : "It is empty."
        } Send the one meant, by the name in the pack.`,
        retry: true,
      };
}

// What the shared pack weighs. Reported rather than enforced: the encumbrance
// engine weighs what each character carries, and who is carrying the party's
// rope is a question only the table can answer.
export function partyWeight(inventory: PartyItem[]): number {
  return inventory.reduce((total, item) => total + (item.weight ?? 0) * item.qty, 0);
}

// ---- the marching order ----

// Rebuilt against the party that actually exists: characters who left are
// dropped and characters who joined are appended, so the order never names
// someone who is not here and never silently omits someone who is.
export function reconcileMarchingOrder(order: string[], characterIds: string[]): string[] {
  const present = new Set(characterIds);
  const kept = order.filter((id) => present.has(id));
  const seen = new Set(kept);
  return [...kept, ...characterIds.filter((id) => !seen.has(id))];
}

export function moveInMarchingOrder(
  order: string[],
  characterId: string,
  direction: "up" | "down",
): string[] {
  const index = order.indexOf(characterId);
  if (index < 0) {
    return order;
  }
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= order.length) {
    return order;
  }
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// ---- banked experience ----

// Handing out what the party banked. Splits evenly with the remainder going
// to the first share, matching how party_award already splits gold and how a
// table actually divides an odd number.
export function splitBankedXp(
  banked: number,
  shares: number,
): { each: number[]; spent: number } {
  const count = Math.max(1, Math.floor(shares));
  const pool = Math.max(0, Math.round(banked));
  const each = Math.floor(pool / count);
  const remainder = pool - each * count;
  return {
    each: Array.from({ length: count }, (_, index) => (index === 0 ? each + remainder : each)),
    spent: pool,
  };
}

// ---- the prompt line ----

// One block for the DM prompt and the party panel. Empty when the party has
// nothing to say about itself, so an untouched campaign's prompt does not
// carry a paragraph of zeroes.
export function describeParty(
  party: PartyState,
  formatMoney: (copper: number) => string,
  nameOf: (characterId: string) => string,
  // The characters in the party now. Given, the travel formation is read
  // against them (who is placed, who is not yet); absent, the stored order
  // is named as it stands.
  partyIds?: string[],
): string {
  const lines: string[] = [];
  if (party.location) {
    lines.push(`Where they are: ${party.location}`);
  }
  if (party.activity) {
    lines.push(`What they are doing: ${party.activity}`);
  }
  if (party.copper > 0) {
    lines.push(`Common purse: ${formatMoney(party.copper)}`);
  }
  if (party.bankedXp > 0) {
    lines.push(`Unspent party XP: ${party.bankedXp}`);
  }
  if (party.inventory.length) {
    lines.push(
      `Shared pack: ${party.inventory
        .map((item) => `${item.name}${item.qty > 1 ? ` x${item.qty}` : ""}`)
        .join(", ")}`,
    );
  }
  if (partyIds) {
    const formation = describeFormation(party, partyIds, nameOf);
    if (formation) {
      lines.push(formation);
    }
  } else if (party.marchingOrder.length > 1) {
    lines.push(`Marching order (front first): ${party.marchingOrder.map(nameOf).join(", ")}`);
  }
  return lines.length ? `The party as a whole:\n${lines.join("\n")}` : "";
}

function normalizeMovedAt(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>)
      .filter(([id, at]) => id.length <= 80 && typeof at === "string" && at.length <= 40)
      .slice(0, 200)
      .map(([id, at]) => [id, at as string]),
  );
}

function normalizeFactionReview(raw: unknown): PartyState["factionReview"] {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const ids = Array.isArray(record.ids) ? record.ids.filter((id): id is string => typeof id === "string" && id.length <= 80).slice(0, 6) : [];
  const at = typeof record.at === "string" ? record.at.slice(0, 40) : "";
  return ids.length && at ? { ids, at } : null;
}
