// Faction ranks and gods (the living world build-out, Dec 2026): the pure
// half. A faction may carry an ordered list of ranks, each at a standing on
// the existing minus five to five ladder, and each pays in pieces the engine
// already resolves: a price change at shops its members keep, goods sold only
// to holders of the rank, a gift given once, a quest hook the storyteller
// reads as prep, a title, and a lasting effect (a blessing or a curse) the
// effect engine applies to every roll it names. A deity is a faction of kind
// "deity" whose standing is held per character (favour) instead of by the
// party. Nothing here decides a number the model sends: ranks are authored,
// and standing moves by the tool's step, a deed's weight or the GM's hand.
//
// Pure, with relative imports only, so scripts/test-faction-ranks.mjs loads
// it directly.

import { DEED_KINDS, isKindDeed, type DeedKind, type DeedSeverity } from "./companion-values-logic.ts";
import { EFFECT_FIELDS, EFFECT_NAME_MAX, FIELD_MODES, MAX_EFFECT_VALUE, type EffectField, type EffectMode, type EffectModifier } from "./effects-logic.ts";
import { textKey } from "../language/text-logic.ts";

export const FACTION_KINDS = ["faction", "deity"] as const;
export type FactionKind = (typeof FACTION_KINDS)[number];

export function normalizeFactionKind(raw: unknown): FactionKind {
  return raw === "deity" ? "deity" : "faction";
}

// An item a rank sells or gives, as the catalog picker or the author's own
// words name it. srdName keeps the row a catalog pick is, so what is bought
// or granted is that row (as a shop line does).
export type RankItem = { name: string; srdName?: string; priceCp: number };

// A lasting effect a rank lays on whoever holds it: a blessing on a rank of
// regard, a curse on a rank of grievance. Its modifiers are the effect
// engine's own (effects-logic.ts), so it can only change numbers the engine
// reads.
export type RankBlessing = { name: string; modifiers: EffectModifier[] };

export type FactionRank = {
  id: string;
  // Where on the ladder it starts: +3 holds at +3 and above, -3 at -3 and
  // below. Never 0, which is where nobody knows the party.
  at: number;
  name: string;
  // What the holder may call themselves ("Sworn Blade"). Empty for none.
  title: string;
  // Percent on prices at shops the faction's members keep: minus for a
  // discount, plus for a surcharge. 0 for none.
  priceShift: number;
  // Goods the faction's members sell only to holders of this rank.
  stock: RankItem[];
  // Given once, the first time the rank is reached, and kept if it is lost.
  gift: RankItem | null;
  // A job or a door the rank opens, for the storyteller to bring in.
  hook: string;
  blessing: RankBlessing | null;
};

// What a faction or a god holds dear and abhors, as deeds: a deed of one of
// these kinds moves standing when the faction's people see it (a member
// witnessed it) or, for a god, when one of its worshippers did it.
export type FactionValues = { honours: DeedKind[]; abhors: DeedKind[] };

export const REPUTATION_LOW = -5;
export const REPUTATION_HIGH = 5;
export const MAX_RANKS = 8;
export const MAX_RANK_STOCK = 6;
export const RANK_NAME_MAX = 40;
export const RANK_TITLE_MAX = 40;
export const RANK_HOOK_MAX = 300;
export const RANK_ITEM_NAME_MAX = 80;
export const MAX_BLESSING_MODIFIERS = 4;
// A discount stops at half off; a surcharge at double.
export const PRICE_SHIFT_MIN = -50;
export const PRICE_SHIFT_MAX = 100;
// The few picks the editor offers; any whole percent in range is taken.
export const DISCOUNT_PICKS = [0, -10, -20, -30] as const;
export const SURCHARGE_PICKS = [0, 25, 50, 100] as const;
// The dearest a rank's goods or gift may be priced (a million gold), the
// shop shelf's own ceiling.
const MAX_RANK_PRICE_CP = 100_000_000;

const clampStep = (value: number) => Math.max(REPUTATION_LOW, Math.min(REPUTATION_HIGH, Math.round(value) || 0));

function normalizeItem(raw: unknown): RankItem | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const name = String(record.name ?? "").trim().slice(0, RANK_ITEM_NAME_MAX);
  if (!name) {
    return null;
  }
  const srdName = typeof record.srdName === "string" ? record.srdName.trim().slice(0, RANK_ITEM_NAME_MAX) : "";
  const priceCp = Math.min(MAX_RANK_PRICE_CP, Math.max(1, Math.round(Number(record.priceCp) || 100)));
  return { name, ...(srdName ? { srdName } : {}), priceCp };
}

function normalizeModifier(raw: unknown): EffectModifier | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const field = String(record.field ?? "") as EffectField;
  if (!EFFECT_FIELDS.includes(field)) {
    return null;
  }
  const mode = (String(record.mode ?? "add") || "add") as EffectMode;
  if (!FIELD_MODES[field].includes(mode)) {
    return null;
  }
  if (mode === "advantage" || mode === "disadvantage") {
    return { field, mode, value: 0 };
  }
  const value = Math.max(-MAX_EFFECT_VALUE, Math.min(MAX_EFFECT_VALUE, Math.round(Number(record.value) || 0)));
  return value ? { field, mode, value } : null;
}

export function normalizeBlessing(raw: unknown): RankBlessing | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const name = String(record.name ?? "").trim().slice(0, EFFECT_NAME_MAX);
  const modifiers = (Array.isArray(record.modifiers) ? record.modifiers : [])
    .map(normalizeModifier)
    .filter((modifier): modifier is EffectModifier => modifier !== null)
    .slice(0, MAX_BLESSING_MODIFIERS);
  return name && modifiers.length ? { name, modifiers } : null;
}

export function normalizeRank(raw: unknown): FactionRank | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const at = clampStep(Number(record.at));
  const name = String(record.name ?? "").trim().slice(0, RANK_NAME_MAX);
  if (!at || !name) {
    return null;
  }
  const id = String(record.id ?? "").trim().slice(0, 40) || `rank${at < 0 ? "-" : "+"}${Math.abs(at)}`;
  const shift = Math.round(Number(record.priceShift) || 0);
  const stock = (Array.isArray(record.stock) ? record.stock : []).map(normalizeItem).filter((item): item is RankItem => item !== null);
  return {
    id,
    at,
    name,
    title: String(record.title ?? "").trim().slice(0, RANK_TITLE_MAX),
    priceShift: Math.max(PRICE_SHIFT_MIN, Math.min(PRICE_SHIFT_MAX, shift)),
    stock: stock.filter((item, index) => stock.findIndex((other) => textKey(other.name) === textKey(item.name)) === index).slice(0, MAX_RANK_STOCK),
    gift: normalizeItem(record.gift),
    hook: String(record.hook ?? "").trim().slice(0, RANK_HOOK_MAX),
    blessing: normalizeBlessing(record.blessing),
  };
}

// The ranks as stored: ordered from the lowest step to the highest, one rank
// to a step (a second at the same step could never be told apart), ids
// unique.
export function normalizeRanks(raw: unknown): FactionRank[] {
  const ranks = (Array.isArray(raw) ? raw : []).map(normalizeRank).filter((rank): rank is FactionRank => rank !== null);
  const out: FactionRank[] = [];
  for (const rank of ranks) {
    if (out.some((kept) => kept.at === rank.at)) {
      continue;
    }
    const id = out.some((kept) => kept.id === rank.id) ? `rank${rank.at < 0 ? "-" : "+"}${Math.abs(rank.at)}` : rank.id;
    out.push({ ...rank, id });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_RANKS);
}

export function normalizeValues(raw: unknown): FactionValues {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = (value: unknown) =>
    [...new Set((Array.isArray(value) ? value : []).filter((kind): kind is DeedKind => (DEED_KINDS as readonly string[]).includes(String(kind))))];
  const honours = list(record.honours);
  // A deed cannot be held dear and abhorred at once: honouring wins.
  const abhors = list(record.abhors).filter((kind) => !honours.includes(kind));
  return { honours, abhors };
}

// ---- which ranks a standing holds ----

// Every rank a standing holds: on the side of regard, each rank at or below
// it; on the side of grievance, each rank at or above it. Ranks build on one
// another, so a party at +4 keeps what +2 gave it.
export function heldRanks(ranks: readonly FactionRank[], standing: number): FactionRank[] {
  const step = clampStep(standing);
  return ranks.filter((rank) => (rank.at > 0 ? step >= rank.at : step <= rank.at));
}

// The rank that names where they stand: the furthest one held.
export function topRank(ranks: readonly FactionRank[], standing: number): FactionRank | null {
  const held = heldRanks(ranks, standing);
  if (!held.length) {
    return null;
  }
  return held.reduce((best, rank) => (Math.abs(rank.at) > Math.abs(best.at) ? rank : best));
}

// The next rank up the ladder from here, for "next: Sworn Blade at +3".
export function nextRank(ranks: readonly FactionRank[], standing: number): FactionRank | null {
  const step = clampStep(standing);
  return ranks.find((rank) => rank.at > step && rank.at > 0) ?? null;
}

// What a move from one standing to another gains and loses.
export function rankChange(ranks: readonly FactionRank[], before: number, after: number): { gained: FactionRank[]; lost: FactionRank[] } {
  const was = new Set(heldRanks(ranks, before).map((rank) => rank.id));
  const now = new Set(heldRanks(ranks, after).map((rank) => rank.id));
  return {
    gained: ranks.filter((rank) => now.has(rank.id) && !was.has(rank.id)),
    lost: ranks.filter((rank) => was.has(rank.id) && !now.has(rank.id)),
  };
}

// The price change at a member's shop: the deepest discount among the ranks
// held on the side of regard, the steepest surcharge on the side of
// grievance. 0 when no rank held changes prices.
export function priceShiftFor(ranks: readonly FactionRank[], standing: number): { shift: number; rank: FactionRank | null } {
  let best: FactionRank | null = null;
  for (const rank of heldRanks(ranks, standing)) {
    if (!rank.priceShift) continue;
    if (!best || Math.abs(rank.priceShift) > Math.abs(best.priceShift)) best = rank;
  }
  return { shift: best?.priceShift ?? 0, rank: best };
}

export function shiftedPrice(priceCp: number, shift: number): number {
  if (!shift) {
    return priceCp;
  }
  return Math.max(1, Math.round((priceCp * (100 + shift)) / 100));
}

// The goods held ranks open at a member's counter, each once, with the rank
// that opens it.
export function rankShelf(ranks: readonly FactionRank[], standing: number): Array<RankItem & { rank: FactionRank }> {
  const out: Array<RankItem & { rank: FactionRank }> = [];
  for (const rank of heldRanks(ranks, standing)) {
    for (const item of rank.stock) {
      if (!out.some((kept) => textKey(kept.name) === textKey(item.name))) {
        out.push({ ...item, rank });
      }
    }
  }
  return out;
}

// ---- deeds ----

// How a deed done to a faction's own people lands on its regard: sparing,
// freeing or burying them earns it; anything else done to them costs it.
// Handing one of them to the law is a grievance to the faction, whatever the
// law thinks.
const DONE_TO_FACTION: Record<DeedKind, 1 | -1> = {
  mercy: 1,
  freed_captives: 1,
  laid_to_rest: 1,
  cruelty: -1,
  betrayal: -1,
  broke_word: -1,
  murder_helpless: -1,
  torture: -1,
  theft_from_poor: -1,
  necromancy: -1,
  desecration: -1,
  slaving: -1,
  upheld_law: -1,
};

// A deed's weight on a faction's ladder: a step, two for an atrocity. A
// kindness is never an atrocity (companion-values-logic.ts deedSeverity), so
// it is always one step.
function deedSteps(beat: DeedKind, severity: DeedSeverity): number {
  return severity === "atrocity" && !isKindDeed(beat) ? 2 : 1;
}

export type DeedReach = {
  // The deed was done to the faction's people: a victim was a member.
  doneTo: boolean;
  // The call named the faction as the one whose people it was done to or
  // for: a kindness is done for them, a harm to them.
  named: boolean;
  // The faction's people saw it or, for a god, its worshipper did it: what
  // it holds dear or abhors weighs.
  seen: boolean;
};

// How far one deed moves a faction's standing, by code: what was done to or
// for its people, then what it values, at most two steps either way. 0 when
// the deed is nothing to them.
export function deedStandingDelta(beat: DeedKind, severity: DeedSeverity, values: FactionValues, reach: DeedReach): number {
  const steps = deedSteps(beat, severity);
  let delta = 0;
  if (reach.named) {
    // Handing a wrongdoer to a faction's law is done for that faction.
    delta += (isKindDeed(beat) ? 1 : -1) * steps;
  } else if (reach.doneTo) {
    delta += DONE_TO_FACTION[beat] * steps;
  }
  if (reach.doneTo || reach.named || reach.seen) {
    if (values.honours.includes(beat)) delta += steps;
    if (values.abhors.includes(beat)) delta -= steps;
  }
  return Math.max(-2, Math.min(2, delta));
}

// The picker's words for each deed, in the order the editor lists them.
export const DEED_WORDS: Record<DeedKind, string> = {
  mercy: "Mercy shown",
  laid_to_rest: "The dead laid to rest",
  freed_captives: "Captives set free",
  upheld_law: "A wrongdoer handed to the law",
  cruelty: "Cruelty",
  betrayal: "Betrayal",
  broke_word: "A broken word",
  murder_helpless: "Killing the helpless",
  torture: "Torture",
  theft_from_poor: "Robbing people with little",
  necromancy: "Necromancy",
  desecration: "Desecration",
  slaving: "Slaving",
};

// ---- words ----

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

// One line of what a rank pays, for the storyteller's block and the tool's
// reply (English by protocol).
export function rankPerks(rank: FactionRank): string {
  const parts: string[] = [];
  if (rank.title) parts.push(`title "${rank.title}"`);
  if (rank.priceShift) parts.push(`${rank.priceShift < 0 ? `${-rank.priceShift}% off` : `${rank.priceShift}% more`} at members' shops`);
  if (rank.stock.length) parts.push(`members sell ${rank.stock.map((item) => item.name).join(", ")}`);
  if (rank.blessing) parts.push(`${rank.at > 0 ? "blessing" : "curse"} ${rank.blessing.name}`);
  return parts.join("; ");
}

// The rank part of a faction's line in GAME STATE: where they stand and what
// is next. Empty for a faction with no ranks, so a table without them pays
// nothing.
export function rankForPrompt(ranks: readonly FactionRank[], standing: number): string {
  if (!ranks.length) {
    return "";
  }
  const top = topRank(ranks, standing);
  const next = nextRank(ranks, standing);
  const held = top ? `rank ${top.name}${rankPerks(top) ? ` (${rankPerks(top)})` : ""}` : "no rank";
  return `${held}${next ? `; next ${next.name} at ${signed(next.at)}` : ""}`;
}

export type RankEvent = { faction: string; deity: boolean; who: string; rank: FactionRank; gained: boolean };

// The table's line when a rank is reached or lost: "The party is now Sworn
// Blade of the Reed Court." For a god, the worshipper's name stands in.
export function rankNote(event: RankEvent): string {
  const who = event.who;
  if (event.deity) {
    return event.gained
      ? `${who} now stands as ${event.rank.name} in the favour of ${event.faction}.`
      : `${who} no longer stands as ${event.rank.name} in the favour of ${event.faction}.`;
  }
  return event.gained ? `${who} is now ${event.rank.name} of ${event.faction}.` : `${who} is no longer ${event.rank.name} of ${event.faction}.`;
}

// The keys a gift is remembered by, so it is given once per holder.
export function giftKey(factionId: string, rankId: string, holder: string): string {
  return `${factionId}:${rankId}:${holder}`;
}

// ---- favour (gods) ----

// Each character's favour with each god, minus five to five. Absent reads
// as zero.
export type FavourBook = Record<string, Record<string, number>>;

export function normalizeFavour(raw: unknown): FavourBook {
  const out: FavourBook = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return out;
  }
  for (const [sheetId, gods] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    if (!sheetId || sheetId.length > 80 || !gods || typeof gods !== "object") continue;
    const book: Record<string, number> = {};
    for (const [godId, value] of Object.entries(gods as Record<string, unknown>).slice(0, 20)) {
      const step = clampStep(Number(value));
      if (godId && godId.length <= 80 && step) book[godId] = step;
    }
    if (Object.keys(book).length) out[sheetId] = book;
  }
  return out;
}

export function favourOf(book: FavourBook, sheetId: string, godId: string): number {
  return book[sheetId]?.[godId] ?? 0;
}

export function withFavour(book: FavourBook, sheetId: string, godId: string, value: number): FavourBook {
  const step = clampStep(value);
  const gods = { ...(book[sheetId] ?? {}) };
  if (step) gods[godId] = step;
  else delete gods[godId];
  const out = { ...book };
  if (Object.keys(gods).length) out[sheetId] = gods;
  else delete out[sheetId];
  return out;
}

// Which god each character names as their patron, by the god's id.
export function normalizePatrons(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>)
      .filter(([sheetId, godId]) => sheetId.length <= 80 && typeof godId === "string" && godId.length > 0 && godId.length <= 80)
      .slice(0, 40) as Array<[string, string]>,
  );
}

// The effects a rank laid, kept so they are lifted when the rank is lost.
export type RankEffect = { effectId: string; sheetId: string; factionId: string; rankId: string };

export function normalizeRankEffects(raw: unknown): RankEffect[] {
  return (Array.isArray(raw) ? raw : [])
    .map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {}))
    .filter((entry) => ["effectId", "sheetId", "factionId", "rankId"].every((key) => typeof entry[key] === "string" && (entry[key] as string).length <= 80 && (entry[key] as string).length > 0))
    .map((entry) => ({ effectId: String(entry.effectId), sheetId: String(entry.sheetId), factionId: String(entry.factionId), rankId: String(entry.rankId) }))
    .slice(0, 400);
}

// Which (sheet, rank) pairs should carry a rank's effect now, given who holds
// what: the work list the server reconciles the effect table against.
export function wantedRankEffects(
  holdings: ReadonlyArray<{ sheetId: string; factionId: string; ranks: readonly FactionRank[]; standing: number }>,
): Array<{ sheetId: string; factionId: string; rank: FactionRank }> {
  return holdings.flatMap((holding) =>
    heldRanks(holding.ranks, holding.standing)
      .filter((rank) => rank.blessing)
      .map((rank) => ({ sheetId: holding.sheetId, factionId: holding.factionId, rank })),
  );
}
