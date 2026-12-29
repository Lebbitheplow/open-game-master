import { addStashRow, MAX_PARTY_ITEMS, PARTY_ITEM_QTY_MAX, type PartyItem } from "@/lib/dm/party-logic";
import { addRowMath, COPPER_PURSE_MAX, grantProblem, handedOverRow } from "@/lib/dm/mutation-math";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { addCopper, formatCopper, formatPrice, purseCopper } from "@/lib/srd/currency";
import { cursedHold } from "@/lib/srd/cursed-items";
import { lineNamed } from "@/lib/srd/item-row";

// Moving things between one character and the party stash (the shared pack
// and the common purse), the pure half: what both sides hold afterwards, or
// the reason nothing moves. The storyteller's party_stash tool and the
// player's own window (POST /party/stash) both come through here, so a thing
// put away keeps what it is whichever of them moved it.

// `row`: the line's place in the list it leaves, when the asker saw the list.
// Two lines can share a name (a plain longsword beside an infused one), and
// the name alone would always take the first.
export type StashLine = { name: string; qty: number; row?: number };

export type StashMove = { put: StashLine[]; putCp: number; take: StashLine[]; takeCp: number };

export const NO_STASH_MOVE: StashMove = { put: [], putCp: 0, take: [], takeCp: 0 };

// A refusal said twice: `key` for the player, a catalog line the route reads
// in their language (`cp` fills {amount}), and `tool` for the storyteller.
export type StashRefusal = { key: string; vars: Record<string, string>; cp?: number; tool: ToolError };

export type StashOutcome = {
  sheet: { equipment: EquipmentItem[]; gold: number; copper: number };
  inventory: PartyItem[];
  copper: number;
  put: StashLine[];
  took: StashLine[];
};

type Holder = Pick<CharacterSheet, "id" | "name" | "equipment" | "gold" | "copper">;

// The place a line means: the one it was picked at while that still holds the
// thing named, else the one the name finds.
function placeOf(items: readonly { name: string }[], line: StashLine): number {
  const at = line.row;
  return at !== undefined && items[at] && lineNamed([items[at]], line.name) === 0 ? at : lineNamed(items, line.name);
}

// How many leave each place. Lines naming one place twice add up, so the pair
// cannot take more than is there.
function leaving(items: readonly { name: string; qty: number }[], lines: readonly StashLine[]): Map<number, number> | StashLine {
  const out = new Map<number, number>();
  for (const line of lines) {
    const at = placeOf(items, line);
    const qty = (out.get(at) ?? 0) + line.qty;
    if (at < 0 || line.qty < 1 || qty > items[at].qty) {
      return line;
    }
    out.set(at, qty);
  }
  return out;
}

const without = <Row extends { qty: number }>(items: readonly Row[], gone: Map<number, number>): Row[] =>
  items.flatMap((item, at) => {
    const left = item.qty - (gone.get(at) ?? 0);
    return left > 0 ? [left === item.qty ? item : { ...item, qty: left }] : [];
  });

export function computeStashMove(holder: Holder, stash: { inventory: PartyItem[]; copper: number }, move: StashMove): StashOutcome | StashRefusal {
  const { name } = holder;
  const purse = { gold: holder.gold, copper: holder.copper };

  const putting = leaving(holder.equipment, move.put);
  if (!(putting instanceof Map)) {
    return {
      key: "{name} no longer carries that much of {item}.",
      vars: { name, item: putting.name },
      tool: { error: `${name} does not carry ${putting.qty > 1 ? `${putting.qty} ` : ""}${putting.name}. Nothing changed.`, refused: "rules" },
    };
  }
  const taking = leaving(stash.inventory, move.take);
  if (!(taking instanceof Map)) {
    return {
      key: "The shared pack no longer holds that much of {item}.",
      vars: { item: taking.name },
      tool: { error: `The pack does not hold ${taking.qty > 1 ? `${taking.qty} ` : ""}${taking.name}. Nothing changed.`, refused: "rules" },
    };
  }
  // An attuned cursed item stays with its bearer (src/lib/srd/cursed-items.ts),
  // as it does in a trade: the shared pack was a way round the curse.
  for (const at of putting.keys()) {
    const cursed = cursedHold(holder, holder.equipment[at]);
    if (cursed) {
      return {
        key: "{item} is cursed, and {name} will not part with it until the curse is broken.",
        vars: { name, item: holder.equipment[at].name },
        tool: { error: cursed, refused: "rules" },
      };
    }
  }
  if (purseCopper(purse) < move.putCp) {
    return {
      key: "{name} only has {amount}.",
      vars: { name },
      cp: purseCopper(purse),
      tool: { error: `${name} only has ${formatCopper(purseCopper(purse))}.`, refused: "rules" },
    };
  }
  if (stash.copper < move.takeCp) {
    return {
      key: "The common purse only holds {amount}.",
      vars: {},
      cp: stash.copper,
      tool: { error: `The common purse holds ${formatCopper(stash.copper)}.`, refused: "rules" },
    };
  }

  // Both lists give before either receives, so a swap needs no free line.
  let equipment = without(holder.equipment, putting);
  let inventory = without(stash.inventory, taking);
  for (const [at, qty] of putting) {
    inventory = addStashRow(inventory, handedOverRow(holder.equipment[at], qty, { from: holder.id }));
  }
  for (const [at, qty] of taking) {
    equipment = addRowMath(equipment, handedOverRow(stash.inventory[at] as EquipmentItem, qty, { to: holder.id }));
  }

  if (inventory.length > Math.max(MAX_PARTY_ITEMS, stash.inventory.length)) {
    return {
      key: "The shared pack is full. Take something out first.",
      vars: {},
      tool: { error: `The pack holds ${MAX_PARTY_ITEMS} kinds of thing; something is handed out first. Ask the party what.`, retry: true },
    };
  }
  const heaped = putting.size ? inventory.find((item) => item.qty > PARTY_ITEM_QTY_MAX) : undefined;
  if (heaped) {
    return {
      key: "The shared pack cannot hold any more of {item}.",
      vars: { item: heaped.name },
      tool: { error: `The pack holds at most ${PARTY_ITEM_QTY_MAX} of ${heaped.name}; stow fewer. Nothing changed.`, retry: true },
    };
  }
  const first = move.take[0]?.name ?? "";
  const crowded = taking.size ? grantProblem(name, holder.equipment, equipment, first) : null;
  if (crowded) {
    return { key: "{name}'s pack is full. Put something away first.", vars: { name }, tool: crowded };
  }
  const after = purseCopper(purse) - move.putCp + move.takeCp;
  if (move.takeCp > move.putCp && after > COPPER_PURSE_MAX) {
    return {
      key: "{name} cannot carry that many coins.",
      vars: { name },
      tool: { error: `${name}'s purse holds at most ${formatPrice(COPPER_PURSE_MAX)}. Nothing changed.`, refused: "limit" },
    };
  }
  const coins = addCopper(purse, move.takeCp - move.putCp).purse;

  return {
    sheet: { equipment, gold: coins.gold, copper: coins.copper },
    inventory,
    copper: stash.copper + move.putCp - move.takeCp,
    put: [...putting].map(([at, qty]) => ({ name: holder.equipment[at].name, qty })),
    took: [...taking].map(([at, qty]) => ({ name: stash.inventory[at].name, qty })),
  };
}

// "Rope x2, Torch, 5 gp"
export function stashThings(lines: readonly StashLine[], cp: number): string {
  return [...lines.map((line) => (line.qty > 1 ? `${line.name} x${line.qty}` : line.name)), ...(cp > 0 ? [formatPrice(cp)] : [])].join(", ");
}

// The one line the table reads for a move, however much moved. Screens put it
// into their own language by its shape (MessageParts.tsx translateSystemNote), so the shapes agree.
export function stashNote(name: string, put: string, took: string): string {
  if (put && took) {
    return `${name} puts ${put} in the party stash and takes ${took}.`;
  }
  return put ? `${name} puts ${put} in the party stash.` : `${name} takes ${took} from the party stash.`;
}
