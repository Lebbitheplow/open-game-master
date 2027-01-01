import type { Encounter, OrderEntry } from "@/lib/db/encounters";
import type { KeptRow, Row } from "@/lib/db/turn-rows";
import type { DeclaredIntent } from "@/lib/db/encounter-intents";
import type { CombatSide } from "@/lib/dm/combat-sides-logic";
import type { LegendaryState } from "@/lib/dm/legendary-logic";
import { textKey } from "@/lib/language/text-logic";
import { spliceIntoOrder, unnumbered } from "@/lib/dm/encounter-logic";
import { turnColumns } from "@/lib/dm/turn-rows-logic";

// "Take out of the fight", the pure half (src/lib/dm/fight-removal.ts writes
// it): a creature that should not be in a fight leaves it as if it had never
// been fielded, and can be put back for as long as the fight runs.
//
// A creature leaves its id all over a fight's own records: the order, the
// sides, who is surprised, the reactions and actions spent, the pools of a
// legendary creature, the turns a pass still owes, the marks an area keeps of
// whom it struck, what the storyteller declared for it and against it.
// withoutCombatant takes every one of them out and says what was there;
// seatBack puts back the ones that still mean something.

// What the fight's records held of one creature. Lists keyed to a round keep
// their round, so what was spent in an earlier one is not spent again.
export type FightTraces = {
  // Its place in the order, with everyone who came after it, nearest first.
  slot?: { entry: OrderEntry; after: string[] };
  side?: CombatSide;
  surprised?: true;
  // The reactionsUsed entries that name it.
  reactions?: string[];
  pool?: LegendaryState["pools"][string];
  abilities?: NonNullable<LegendaryState["abilities"]>[string];
  acted?: { round: number; took: boolean; owed: boolean };
  bonus?: number;
  turn?: { round: number; entry: NonNullable<LegendaryState["turns"]>["byId"][string] };
  // It was still owed its turn before the player the pointer rests on: who
  // was owed theirs after it, nearest first.
  due?: string[];
  // The pointer had walked past it to that player: who it walked past after
  // it, and what the creature still saves against as the pointer moves on.
  walked?: { after: string[]; holds: string[] };
  lostSaid?: true;
  aside?: true;
  helpless?: true;
  // The round it lost its turn in, with the line that says so still owed.
  lost?: number;
  intent?: { round: number; intent: DeclaredIntent };
};

type Fight = Pick<Encounter, "round" | "turnIndex" | "orderReady" | "order" | "surprisedIds" | "reactionsUsed" | "targets" | "intents" | "sides" | "legendary" | "turnBudget">;

const idOf = (entry: OrderEntry) => (entry.kind === "pc" ? entry.characterId : entry.kind === "enemy" ? entry.enemyId : entry.npcId);

// Whether a stored key names the creature: bare, or as one part of a longer
// key ("<spell>|<caster>|<creature>", "vigilant:<id>:<use>", "<round>:<id>").
const names = (key: string, id: string) => key.split(/[|:]/).includes(id);

const withoutIds = (list: readonly string[] | undefined, id: string) => (list ?? []).filter((entry) => !names(entry, id));

const withoutKeys = <T>(record: Record<string, T> | undefined, id: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record ?? {}).filter(([key]) => !names(key, id)));

// A list field of the fight's state, gone when nothing is left in it.
function listField<K extends string>(key: K, list: readonly string[] | undefined, id: string): Partial<Record<K, string[]>> {
  const kept = withoutIds(list, id);
  return kept.length ? ({ [key]: kept } as Record<K, string[]>) : {};
}

function legendaryWithout(state: LegendaryState, id: string): LegendaryState {
  const next: LegendaryState = { ...state, pools: withoutKeys(state.pools, id) };
  for (const key of ["strikes", "due", "lost", "lostSaid", "aside", "helpless", "walked"] as const) {
    delete next[key];
    Object.assign(next, listField(key, state[key], id));
  }
  if (state.walkedHolds) {
    next.walkedHolds = withoutIds(state.walkedHolds, id);
  }
  if (state.acted) {
    next.acted = { round: state.acted.round, ids: withoutIds(state.acted.ids, id), ...listField("owed", state.acted.owed, id) };
  }
  if (state.areaStruck) {
    next.areaStruck = withoutKeys(state.areaStruck, id);
  }
  if (state.abilities) {
    next.abilities = withoutKeys(state.abilities, id);
  }
  if (state.purchases) {
    next.purchases = withoutKeys(state.purchases, id);
  }
  if (state.handoff) {
    next.handoff = { ...state.handoff, enemyIds: withoutIds(state.handoff.enemyIds, id) };
  }
  if (state.bonus) {
    next.bonus = { ...state.bonus, ids: withoutIds(state.bonus.ids, id) };
  }
  if (state.turns) {
    next.turns = { ...state.turns, byId: withoutKeys(state.turns.byId, id) };
  }
  if (state.opportunities) {
    next.opportunities = { ...state.opportunities, ids: withoutIds(state.opportunities.ids, id) };
  }
  // A save it failed, or one it forced: nobody answers for either now.
  if (state.failedSave && (state.failedSave.enemyId === id || state.failedSave.source === id)) {
    delete next.failedSave;
  }
  return next;
}

export function tracesOf(fight: Fight, id: string): FightTraces {
  const { legendary } = fight;
  const at = fight.order.findIndex((entry) => idOf(entry) === id);
  const reactions = fight.reactionsUsed.filter((entry) => names(entry, id));
  const took = legendary.acted?.ids.includes(id) ?? false;
  const owed = legendary.acted?.owed?.includes(id) ?? false;
  const turn = legendary.turns?.byId[id];
  const intent = fight.intents.byActor[id];
  return {
    ...(at >= 0 ? { slot: { entry: fight.order[at], after: fight.order.slice(at + 1).map(idOf) } } : {}),
    ...(fight.sides[id] ? { side: fight.sides[id] } : {}),
    ...(fight.surprisedIds.includes(id) ? { surprised: true as const } : {}),
    ...(reactions.length ? { reactions } : {}),
    ...(legendary.pools[id] ? { pool: legendary.pools[id] } : {}),
    ...(legendary.abilities?.[id] ? { abilities: legendary.abilities[id] } : {}),
    ...(legendary.acted && (took || owed) ? { acted: { round: legendary.acted.round, took, owed } } : {}),
    ...(legendary.bonus?.ids.includes(id) ? { bonus: legendary.bonus.round } : {}),
    ...(legendary.turns && turn ? { turn: { round: legendary.turns.round, entry: turn } } : {}),
    ...(legendary.due?.includes(id) ? { due: legendary.due.slice(legendary.due.indexOf(id) + 1) } : {}),
    ...(legendary.walked?.includes(id)
      ? { walked: { after: legendary.walked.slice(legendary.walked.indexOf(id) + 1), holds: (legendary.walkedHolds ?? []).filter((key) => names(key, id)) } }
      : {}),
    ...(legendary.lostSaid?.includes(id) ? { lostSaid: true as const } : {}),
    ...(legendary.aside?.includes(id) ? { aside: true as const } : {}),
    ...(legendary.helpless?.includes(id) ? { helpless: true as const } : {}),
    ...(legendary.lost?.includes(id) ? { lost: fight.round } : {}),
    ...(intent ? { intent: { round: fight.intents.round, intent } } : {}),
  };
}

// The fight with no word of the creature in it. The pointer stays with whoever
// holds it; when that is the creature itself, on the slot before, from which
// the turn engine walks on (encounter-tools.ts settleTurn).
export function withoutCombatant<T extends Fight>(fight: T, id: string): T {
  const at = fight.order.findIndex((entry) => idOf(entry) === id);
  const targets = Object.fromEntries(
    Object.entries(withoutKeys(fight.targets.pairs, id)).flatMap(([actor, hit]) => {
      const kept = withoutIds(hit, id);
      return kept.length ? [[actor, kept]] : [];
    }),
  );
  const byActor = Object.fromEntries(
    Object.entries(fight.intents.byActor).filter(([actor, intent]) => actor !== id && intent.targetRef !== id),
  );
  return {
    ...fight,
    order: fight.order.filter((entry) => idOf(entry) !== id),
    turnIndex: at >= 0 && at <= fight.turnIndex ? Math.max(0, fight.turnIndex - 1) : fight.turnIndex,
    surprisedIds: withoutIds(fight.surprisedIds, id),
    reactionsUsed: withoutIds(fight.reactionsUsed, id),
    targets: { ...fight.targets, pairs: targets },
    intents: { ...fight.intents, byActor },
    sides: withoutKeys(fight.sides, id),
    legendary: legendaryWithout(fight.legendary, id),
    turnBudget: fight.turnBudget?.ownerId === id ? null : fight.turnBudget,
  };
}

// Whether any part of the fight's records still names the creature.
export function namedInFight(fight: Fight, id: string): boolean {
  const { order, surprisedIds, reactionsUsed, targets, intents, sides, legendary, turnBudget } = fight;
  return JSON.stringify({ order, surprisedIds, reactionsUsed, targets, intents, sides, legendary, turnBudget }).includes(id);
}

// Its place in the order again: before whoever came after it and is still
// there, so a mob that shares one count keeps the sequence it had and an
// order the GM arranged by hand is not sorted. The pointer keeps its holder,
// and a creature seated above it acts when its count comes round next.
function seatInOrder(fight: Fight, entry: OrderEntry, after: readonly string[]) {
  const next = after.map((id) => fight.order.findIndex((other) => idOf(other) === id)).find((index) => index >= 0);
  if (next === undefined && after.length) {
    return spliceIntoOrder(fight.order, fight.turnIndex, [entry]);
  }
  const at = next ?? fight.order.length;
  return {
    order: [...fight.order.slice(0, at), entry, ...fight.order.slice(at)],
    turnIndex: at <= fight.turnIndex && fight.order.length ? fight.turnIndex + 1 : fight.turnIndex,
  };
}

// The turns owed, with the creature's own before whoever was owed one after it.
export function owedInTurn(due: readonly string[], id: string, after: readonly string[]): string[] {
  const others = due.filter((other) => other !== id);
  const at = others.findIndex((other) => after.includes(other));
  return at < 0 ? [...others, id] : [...others.slice(0, at), id, ...others.slice(at)];
}

// The creature's records back in the fight as it stands now. `entry` is its
// place in the order, or null for one with none (a mount its rider steers, or
// a fight still collecting initiative, whose order is built from the rows).
export function seatBack<T extends Fight>(fight: T, id: string, traces: FightTraces, entry: OrderEntry | null): T {
  const seated =
    entry && fight.orderReady && !fight.order.some((other) => idOf(other) === id)
      ? traces.slot
        ? seatInOrder(fight, entry, traces.slot.after)
        : spliceIntoOrder(fight.order, fight.turnIndex, [entry])
      : { order: fight.order, turnIndex: fight.turnIndex };
  const now = fight.legendary;
  const legendary: LegendaryState = { ...now, pools: { ...now.pools, ...(traces.pool ? { [id]: traces.pool } : {}) } };
  if (traces.abilities) {
    legendary.abilities = { ...now.abilities, [id]: traces.abilities };
  }
  // What it had spent is spent only while its round still runs.
  if (traces.acted?.round === fight.round) {
    const ledger = now.acted?.round === fight.round ? now.acted : { round: fight.round, ids: [] };
    legendary.acted = {
      ...ledger,
      ids: traces.acted.took ? [...ledger.ids, id] : ledger.ids,
      ...(traces.acted.owed ? { owed: [...(ledger.owed ?? []), id] } : {}),
    };
  }
  if (traces.bonus === fight.round) {
    legendary.bonus = { round: fight.round, ids: [...(now.bonus?.round === fight.round ? now.bonus.ids : []), id] };
  }
  if (traces.turn?.round === fight.round) {
    legendary.turns = { round: fight.round, byId: { ...(now.turns?.round === fight.round ? now.turns.byId : {}), [id]: traces.turn.entry } };
  }
  if (traces.walked) {
    legendary.walked = owedInTurn(now.walked ?? [], id, traces.walked.after);
    legendary.walkedHolds = [...(now.walkedHolds ?? []), ...traces.walked.holds];
  }
  if (traces.lostSaid) {
    legendary.lostSaid = [...(now.lostSaid ?? []), id];
  }
  if (traces.aside) {
    legendary.aside = [...(now.aside ?? []), id];
  }
  if (traces.helpless) {
    legendary.helpless = [...(now.helpless ?? []), id];
  }
  if (traces.lost === fight.round) {
    legendary.lost = [...(now.lost ?? []), id];
  }
  const sameRound = traces.intent?.round === fight.round && fight.intents.round === fight.round;
  return {
    ...fight,
    ...seated,
    surprisedIds: traces.surprised && fight.round === 1 ? [...fight.surprisedIds, id] : fight.surprisedIds,
    reactionsUsed: [...new Set([...fight.reactionsUsed, ...(traces.reactions ?? [])])],
    sides: traces.side ? { ...fight.sides, [id]: traces.side } : fight.sides,
    intents: sameRound && traces.intent ? { ...fight.intents, byActor: { ...fight.intents.byActor, [id]: traces.intent.intent } } : fight.intents,
    legendary,
  };
}

// ---- the rows ----

const text = (value: unknown) => (typeof value === "string" ? value : "");

// Whether a kept row is the creature's own: its record, its token, an effect
// on it. These come back with it whenever it is put back.
export function ownRow(row: KeptRow, id: string): boolean {
  const seen = row.before ?? row.after ?? {};
  return (
    (row.table === "encounter_enemies" && row.rowId === id) ||
    (row.table === "battle_tokens" && text(seen.ref_id) === id) ||
    (row.table === "active_effects" && seen.target_kind === "enemy" && text(seen.target_id) === id)
  );
}

// The rows of a removal worth keeping: the creature's own and the ones it held
// something on. The fight's own row is not one of them (FightTraces is what
// the creature was in it), nor what else a write brought with it.
export function removalRows(rows: readonly KeptRow[], id: string): KeptRow[] {
  return rows.filter((row) => ownRow(row, id) || HELD_TABLES.includes(row.table));
}

// The tables whose rows a creature's going may change on others: whom it held,
// swallowed or charmed, the mount it rode, the ground its spells lay on, what
// it had taken from somebody.
const HELD_TABLES = ["character_sheets", "encounter_enemies", "battle_tokens", "battle_maps", "active_effects", "dropped_items"];

export type HeldPlan = {
  updates: Array<{ table: string; rowId: string; values: Row }>;
  inserts: Array<{ table: string; row: Row }>;
  deletes: Array<{ table: string; rowId: string }>;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// What it held on others, given back: only the columns its going changed, and
// only on a row where none of them has been written since. A hero it grappled
// who has since been grappled by something else keeps the grapple they have.
export function heldRowsBack(rows: readonly KeptRow[], id: string, nowOf: (table: string, rowId: string) => Row | null): HeldPlan {
  const plan: HeldPlan = { updates: [], inserts: [], deletes: [] };
  for (const row of rows) {
    if (!HELD_TABLES.includes(row.table) || ownRow(row, id)) {
      continue;
    }
    const now = nowOf(row.table, row.rowId);
    if (row.before && row.after) {
      const after = row.after;
      const columns = turnColumns(row.table, row.before, after);
      if (now && columns.length && columns.every((column) => same(now[column], after[column]))) {
        plan.updates.push({ table: row.table, rowId: row.rowId, values: Object.fromEntries(columns.map((column) => [column, row.before?.[column] ?? null])) });
      }
    } else if (row.before && !now && row.table !== "character_sheets") {
      plan.inserts.push({ table: row.table, row: row.before });
    } else if (!row.before && row.after && now && row.table === "battle_tokens" && !turnColumns(row.table, row.after, now).length) {
      plan.deletes.push({ table: row.table, rowId: row.rowId });
    }
  }
  return plan;
}

// The kept rows of a reverted turn that belong to a creature taken out since:
// they are not written back to a fight it is no longer in, but to what its
// Undo would put back.
export function patchKeptRows(kept: readonly KeptRow[], reverted: readonly KeptRow[]): KeptRow[] {
  return kept.map((row) => {
    const turn = reverted.find((entry) => entry.table === row.table && entry.rowId === row.rowId);
    if (!turn?.before || !turn.after || !row.before) {
      return row;
    }
    const before = turn.before;
    return { ...row, before: { ...row.before, ...Object.fromEntries(turnColumns(row.table, before, turn.after).map((column) => [column, before[column] ?? null])) } };
  });
}

// A name the fight has given to somebody else since: the next number free.
export function freeName(name: string, taken: readonly string[]): string {
  // The weapon a copy shows is no part of what tells it apart ("Raider 2,
  // spear" and "Raider 2, club" are both Raider 2), and stays on its name.
  const bare = (each: string) => {
    const { base, number } = unnumbered(each);
    return textKey(number === null ? base : `${base} ${number}`);
  };
  const used = new Set(taken.map(bare));
  if (!used.has(bare(name))) {
    return name;
  }
  const { base, kit } = unnumbered(name);
  for (let number = 2; ; number += 1) {
    if (!used.has(textKey(`${base} ${number}`))) {
      return `${base} ${number}${kit ? `, ${kit}` : ""}`;
    }
  }
}

// ---- a card out on the table ----

type Card = {
  targetEnemyId: string | null;
  attack: { targetEnemyId: string } | null;
  carry: { call?: { rawArguments: string }; ask?: { walkerId: string; rider?: { id: string } } } | null;
  watch: { calls: ReadonlyArray<{ rawArguments: string }> } | null;
};

// Whether a call's arguments are about the creature and nobody else: it is
// the one named (enemyId, targetEnemyId, casterEnemyId), or a list's only
// entry. A fireball that also caught two others still has them to land on.
function callIsAbout(rawArguments: string, id: string, name: string): boolean {
  let args: unknown;
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch {
    return false;
  }
  const wanted = textKey(name);
  const isIt = (value: unknown) => typeof value === "string" && (value === id || textKey(value) === wanted);
  return Object.values((args && typeof args === "object" ? args : {}) as Record<string, unknown>).some(
    (value) => isIt(value) || (Array.isArray(value) && value.length > 0 && value.every(isIt)),
  );
}

export function cardIsAbout(card: Card, id: string, name: string): boolean {
  const ask = card.carry?.ask;
  const calls = [...(card.carry?.call ? [card.carry.call] : []), ...(card.watch?.calls ?? [])];
  return (
    card.targetEnemyId === id ||
    card.attack?.targetEnemyId === id ||
    ask?.walkerId === id ||
    ask?.rider?.id === id ||
    calls.some((call) => callIsAbout(call.rawArguments, id, name))
  );
}
