// Pure clamp math for DM-driven sheet mutations. No imports so the node
// test runner (scripts/test-mutations.mjs) can import it directly as TS.

import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "../language/text-logic.ts";
import { lineNamed } from "../srd/item-row.ts";
import { bundlesAsRounds, carriedAsRounds } from "../srd/ammo-bundles.ts";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { fitItemName } from "@/lib/schemas/sheet";
import { itemRow } from "@/lib/srd/item-tags";

export type SlotState = { max: number; used: number };
export type EquipmentRow = {
  name: string;
  qty: number;
  slug?: string;
  // False while the party does not know what this is. Absent reads as true,
  // so every row written before the flag existed stays identified.
  identified?: boolean;
  // A spell scroll's spell: two scrolls of different spells never merge.
  spell?: string;
  // The row it is, when its name is the table's: two potions of different
  // rows never merge.
  srdName?: string;
};

// Absent means known: an unidentified item is the exception, and the default
// has to be the ordinary case or every old sheet turns mysterious at once.
export function isIdentified(item: { identified?: boolean }): boolean {
  return item.identified !== false;
}

// Server-side ceiling on DM sheet edits so no amount of prompting (public, or
// on the private whisper line) can talk the DM into a cheat: an extra level, a
// huge HP or gold jump, an ability past 20, hand-set XP. Legitimate modest
// story changes (a rename, a curse, a single lead-directed level) still pass;
// real advancement happens through the player's own level-up flow in the app.
// xpTargetLevel is levelForXp(patch.xp), computed by the caller so this module
// stays import-free; leave it undefined when the patch does not set xp.
export function sheetBuffViolation(
  sheet: { name: string; level: number; maxHp: number; gold: number; abilities?: Record<string, number> },
  patch: { level?: number; maxHp?: number; gold?: number; abilities?: Record<string, number> },
  xpTargetLevel?: number,
): ToolError | null {
  if (typeof patch.level === "number" && patch.level > sheet.level + 1) {
    return { error: `A character gains at most one level at a time, and a level-up is applied through the player's own choices in the app. ${sheet.name} stays at level ${sheet.level}.`, retry: true };
  }
  if (typeof xpTargetLevel === "number" && xpTargetLevel > sheet.level + 1) {
    return { error: `Experience is earned through play with party_award, not set by hand; ${sheet.name}'s XP is unchanged.`, retry: true };
  }
  if (typeof patch.maxHp === "number" && patch.maxHp > sheet.maxHp + 12 * Math.max(1, sheet.level)) {
    return { error: `${sheet.name}'s maximum HP cannot jump that far from a single change; larger gains come from leveling up in the app.`, retry: true };
  }
  if (typeof patch.gold === "number" && patch.gold - sheet.gold > 1000) {
    return { error: `Coin moves through purchases, loot, and roll_treasure, not a direct sheet edit; ${sheet.name}'s gold is unchanged.`, retry: true };
  }
  // Past 20 a score rises only by a manual or tome read (use_item,
  // src/lib/srd/studied-books.ts) or Primal Champion; one already past it
  // keeps its number.
  if (patch.abilities) {
    for (const [ability, score] of Object.entries(patch.abilities)) {
      const cap = Math.max(20, sheet.abilities?.[ability] ?? 0);
      if (typeof score === "number" && score > cap) {
        return {
          error: `Ability scores cap at ${cap} here; leave ${sheet.name}'s ${ability.toUpperCase()} at ${cap} or lower. A manual or tome the character reads raises a score past 20 through use_item.`,
          retry: true,
        };
      }
    }
  }
  return null;
}

// Damage soaks temp HP first; HP floors at 0. Returns the new pools plus
// how much was absorbed and whether the character dropped.
export function applyDamageMath(currentHp: number, tempHp: number, amount: number) {
  const damage = Math.max(0, Math.floor(amount));
  const absorbed = Math.min(tempHp, damage);
  const remaining = damage - absorbed;
  const newHp = Math.max(0, currentHp - remaining);
  return {
    currentHp: newHp,
    tempHp: tempHp - absorbed,
    absorbed,
    dropped: newHp === 0 && currentHp > 0 && damage > 0,
    // Damage beyond what reached 0 HP; the massive-damage instant-death
    // rule compares this against max HP.
    overkill: Math.max(0, remaining - currentHp),
  };
}

// Damage taken while Wild Shaped: temp HP soaks first, then the beast
// form's own pool, and only what is left over reaches the druid's real hit
// points, reverting them mid-blow.
export function wildShapeDamageMath(beastHp: number, tempHp: number, amount: number) {
  const damage = Math.max(0, Math.floor(amount));
  const absorbed = Math.min(tempHp, damage);
  const remaining = damage - absorbed;
  const toBeast = Math.min(beastHp, remaining);
  const left = beastHp - toBeast;
  return {
    beastHp: left,
    tempHp: tempHp - absorbed,
    absorbed,
    // What spills into the druid's own hit points once the form drops.
    carryover: remaining - toBeast,
    reverted: left <= 0 && damage > 0,
  };
}

// Healing caps at max HP; a character at 0 stabilizes and rises.
export function healMath(currentHp: number, maxHp: number, amount: number) {
  const healing = Math.max(0, Math.floor(amount));
  return { currentHp: Math.min(maxHp, currentHp + healing) };
}

// Gold floors at 0; returns the actual applied delta.
export function goldMath(gold: number, delta: number) {
  const next = Math.max(0, gold + Math.trunc(delta));
  return { gold: next, applied: next - gold };
}

// Spending a slot needs a free one; returns null when none remain.
export function spendSlotMath(slot: SlotState | undefined | null): SlotState | null {
  if (!slot || slot.used >= slot.max) {
    return null;
  }
  return { max: slot.max, used: slot.used + 1 };
}

// What an item IS travels with it when it changes hands or lies on the
// ground: what the party knows of it, the entry its mechanics are read
// through, a scroll's spell, a wand's charges, its tags, worth and weight.
// How it was worn does not: the new holder has neither put it on nor
// attuned to it. A homebrew block is read again from the entry when the
// sheet is (hydrateHomebrewGear), so it does not travel either. Trades used
// to keep the name alone, so a traded scroll lost its spell and a renamed
// sword its weapon (issue #424, found beside it). A bundle of ammunition
// travels as its rounds (src/lib/srd/ammo-bundles.ts): one "Arrows (20)"
// handed to a friend who had one merged into a line of two arrows.
//
// The attunement stays with whoever holds it, not with the row: SRD 5.1,
// Attunement, ends it only "if the item has been more than 100 feet away for
// at least 24 hours, if the creature dies, or if another creature attunes to
// the item", so a cloak lent for a moment came back needing a short rest.
// `move` names who it leaves (`from`) and who takes it (`to`): the row keeps
// its lender in attunedBy, and is attuned again when it reaches them.
export function handedOverRow<Row extends EquipmentRow>(row: Row, qty: number, move: { from?: string; to?: string } = {}): Row {
  const {
    equipped: _equipped,
    attuned,
    attuning: _attuning,
    attunedBy,
    curseLifted: _lifted,
    ablaze: _ablaze,
    layered: _layered,
    gear: _gear,
    ...kept
  } = row as Row & { equipped?: boolean; attuned?: boolean; attuning?: boolean; attunedBy?: string; curseLifted?: true; ablaze?: true; layered?: boolean; gear?: unknown };
  void _lifted;
  void _ablaze;
  void _equipped;
  void _attuning;
  void _layered;
  void _gear;
  // A row that names its own holder is one whose attunement their death ended
  // (src/lib/srd/death-attunement.ts): it leaves them as nobody's.
  const lender = attuned ? move.from : attunedBy === move.from ? undefined : attunedBy;
  const bond = lender && lender === move.to ? { attuned: true } : lender ? { attunedBy: lender } : {};
  // A stacked row's charges are the one in use's, the rest whole
  // (stabilize.ts kitAfterUse, item-charges.ts): some of a stack handed on
  // are whole ones, and the one in use stays. Copied onto both, one kit of
  // two came over as 3 uses where 10 were.
  const { charges, ...rest } = kept as Row & { charges?: number };
  const whole = charges === undefined || Math.floor(qty) < row.qty ? {} : { charges };
  return carriedAsRounds({ ...(rest as Row), ...whole, ...bond }, qty);
}

// What makes one row its own thing beside another of the same name: an
// infusion laid in it, the spells a ring holds, whose pact or attunement it
// is, how far it has grown. Joined by name alone, an infused longsword handed
// to someone carrying a plain one became two plain longswords (issue #1593).
const OWN_MARKS = ["infusion", "storedSpells", "copiedSpells", "conjured", "pact", "attuned", "attunedBy", "transmuted", "enhancements", "growth", "beadsSpent", "powerCharges"] as const;

function sameMarks(a: EquipmentRow, b: EquipmentRow): boolean {
  const mark = (row: EquipmentRow, field: string) => JSON.stringify((row as Record<string, unknown>)[field] || null);
  return OWN_MARKS.every((field) => mark(a, field) === mark(b, field));
}

// Whether two rows are the same thing, the rule grantItemMath merges by:
// one name, known or unknown alike, one spell, one entry and the same marks.
export function sameItemRow(a: EquipmentRow, b: EquipmentRow): boolean {
  return (
    sameMarks(a, b) &&
    textKey(a.name) === textKey(b.name) &&
    isIdentified(a) === isIdentified(b) &&
    (a.slug ?? "") === (b.slug ?? "") &&
    a.spell === b.spell &&
    sameEntry(a, b)
  );
}

// Whether two rows are read through one entry: its srdName, else its own name
// (src/lib/srd/item-row.ts). A line saved with no srdName and one sent with
// its own name as srdName are one entry, so one stack: they used to stay two
// lines of "Rations (1 day)" on one sheet (issue 1165's screenshots).
function sameEntry(a: Pick<EquipmentRow, "name" | "srdName">, b: Pick<EquipmentRow, "name" | "srdName">): boolean {
  return a.srdName === b.srdName || textKey(a.srdName || a.name) === textKey(b.srdName || b.name);
}

// A row added to a pack, merged into the same thing when it is there. A
// stack holds one count of charges, the one in use's (handedOverRow): an
// opened kit joins a whole one with its count, and two opened ones stay two
// lines. Merged as whole, an opened kit's 3 uses became 10.
export function addRowMath<Row extends EquipmentRow>(equipment: Row[], row: Row): Row[] {
  const used = (item: Row) => (item as Row & { charges?: number }).charges;
  const index = equipment.findIndex((item) => sameItemRow(item, row) && (used(item) === undefined || used(row) === undefined));
  if (index < 0) {
    return [...equipment, row];
  }
  const next = [...equipment];
  const charges = used(next[index]) ?? used(row);
  next[index] = { ...next[index], qty: next[index].qty + row.qty, ...(charges === undefined ? {} : { charges }) };
  return next;
}

// Remove qty of an item; partial removal adjusts, zero removes the row.
// Returns null when the item is absent. The row is the one the name picks
// out (src/lib/srd/item-row.ts lineNamed): its own name, else its
// srdNameWithBonus.
export function removeItemMath<Row extends EquipmentRow>(equipment: Row[], name: string, qty: number) {
  const index = lineNamed(equipment, name);
  if (index < 0) {
    return null;
  }
  const item = equipment[index];
  const removed = Math.min(item.qty, Math.max(1, Math.floor(qty)));
  const next = [...equipment];
  if (item.qty - removed <= 0) {
    next.splice(index, 1);
  } else {
    next[index] = { ...item, qty: item.qty - removed };
  }
  return { equipment: next, removed, item };
}

// What a tool says an item is, beyond its name: its tags, its worth, a
// scroll's spell, and its own weight (a row the party's pack kept: taken
// out without it, an item no table weighs weighed nothing).
export type ItemFacts = { srdName?: string; tags?: ItemTag[]; worth?: number; spell?: string; weight?: number; detail?: string };

function itemFacts(facts: ItemFacts): ItemFacts {
  return {
    ...(facts.srdName ? { srdName: facts.srdName } : {}),
    ...(facts.tags?.length ? { tags: facts.tags } : {}),
    ...(facts.worth ? { worth: facts.worth } : {}),
    ...(facts.spell ? { spell: facts.spell } : {}),
    ...(facts.weight ? { weight: facts.weight } : {}),
    ...(facts.detail ? { detail: facts.detail } : {}),
  };
}

// Add qty of an item, merging with an existing row by name.
//
// An unidentified item never merges with an identified one, even under the
// same name. They are not the same thing to the table: merging would let a
// second "plain iron ring" quietly join the one they already know is plain,
// and revealing one would reveal both.
export function grantItemMath(
  equipment: EquipmentRow[],
  name: string,
  qty: number,
  // What the item is, when no English row says it (src/lib/srd/item-tags.ts),
  // what one is worth, when the pack does not price it, and a scroll's
  // spell; never written on an unidentified one, whose secret stays off the
  // sheet.
  options: { identified?: boolean } & ItemFacts = {},
) {
  // A bundle of ammunition is its rounds, as a pack counts them (SRD 5.1,
  // Adventuring Gear, "Arrows (20)"; src/lib/srd/ammo-bundles.ts): bought
  // twice, "Arrows (20)" x2 was counted as two arrows.
  const known = options.identified !== false;
  const asRounds = bundlesAsRounds({ name, qty, ...(known && options.srdName ? { srdName: options.srdName } : {}) }, qty);
  const named = asRounds.name;
  const amount = Math.max(1, Math.floor(asRounds.qty));
  const facts = known ? itemFacts({ ...options, srdName: asRounds.srdName }) : {};
  // Two scrolls of different spells, or two potions of different rows, are
  // two things, whatever they are called.
  const index = equipment.findIndex(
    (item) => textKey(item.name) === textKey(named) && isIdentified(item) === known && item.spell === facts.spell && sameEntry(item, { name: named, srdName: facts.srdName }),
  );
  if (index < 0) {
    return {
      equipment: [
        ...equipment,
        known ? { name: named, qty: amount, ...facts } : { name: named, qty: amount, identified: false },
      ],
    };
  }
  const next = [...equipment];
  next[index] = { ...next[index], qty: next[index].qty + amount };
  return { equipment: next };
}

// The DM naming a mystery. Finds the unidentified row, flips the flag, and
// renames it to what it actually is in the same step, because the mystery
// name IS the stored name until now and leaving it would keep the secret in
// the one place the party can read.
//
// Returns null when nothing on the sheet matches, so the caller can say so
// rather than silently doing nothing.
// The unidentified line reveal_item names, by the description it carries as
// its name, or -1. The tool's gate (ai-gate.ts) reads the same line.
// Whether a carried line is a plain story thing: identified, on no list,
// with no row named for it and no tag or workshop entry saying what it is.
export function isPlainStoryItem(item: EquipmentRow & { tags?: readonly ItemTag[]; gear?: unknown }): boolean {
  return isIdentified(item) && !item.srdName && !item.gear && !item.tags?.length && !itemRow(item);
}

// A plain story item (one no list knows, with no row and no tag said) is
// revealed the same way: a thing granted with nothing said of what it is can
// still turn out to be a potion or a focus (item-logic.ts PLAIN_ITEM_NOTE).
// An unidentified line of the name comes first.
export function unrevealedLine(equipment: readonly EquipmentRow[], name: string): number {
  const named = (item: EquipmentRow) => textKey(item.name) === textKey(name);
  const hidden = equipment.findIndex((item) => named(item) && !isIdentified(item));
  return hidden >= 0 ? hidden : equipment.findIndex((item) => named(item) && isPlainStoryItem(item));
}

export function revealItemMath(
  equipment: EquipmentRow[],
  name: string,
  revealedName?: string,
  facts: ItemFacts = {},
): { equipment: EquipmentRow[]; from: string; to: string } | null {
  const index = unrevealedLine(equipment, name);
  if (index < 0) {
    return null;
  }
  const from = equipment[index].name;
  const to = fitItemName(revealedName ?? "") || from;
  // Only a mystery is renamed. A story item nothing was said of may be said
  // to be what it is (its row or its tags), under the name it has: a pebble
  // is never revealed into a Staff of Power.
  if (isIdentified(equipment[index]) && to !== from) {
    return null;
  }
  const next = [...equipment];
  // The flag is dropped rather than set to true: absent already means known,
  // and one representation for "identified" is one fewer thing to disagree.
  // Renamed, the line is what its new name or the row sent with it says: a
  // row it carried while it was a description is no longer read.
  const rest = { ...next[index] };
  delete rest.identified;
  if (to !== from) {
    delete rest.srdName;
  }
  next[index] = { ...rest, name: to, ...itemFacts(facts) };
  return { equipment: next, from, to };
}

// The bounds the item and gold tools declare to the model, held for
// everybody who calls them. A quantity is 1 to 99 a call, one row holds at
// most 999 of a thing and a pack at most 60 rows (the sheet's own caps), and
// one call moves at most 100,000 gp into a purse that holds 1,000,000.
export const ITEM_QTY_PER_CALL = 99;
export const ITEM_ROW_MAX = 999;
export const EQUIPMENT_ROWS_MAX = 60;
export const GOLD_PER_CALL = 100000;
export const GOLD_PURSE_MAX = 1000000;
export const COPPER_PURSE_MAX = GOLD_PURSE_MAX * 100;

// Why a quantity cannot be used, or null when it can. Absent means one.
export function quantityProblem(qty: number | undefined, what: string): ToolError | null {
  if (qty === undefined) {
    return null;
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > ITEM_QTY_PER_CALL) {
    return { error: `${what} takes a quantity from 1 to ${ITEM_QTY_PER_CALL}; ${qty} is outside it. Nothing changed.`, retry: true };
  }
  return null;
}

// Why an item cannot be added to a pack, or null when it can.
export function grantProblem(
  owner: string,
  before: EquipmentRow[],
  after: EquipmentRow[],
  name: string,
): ToolError | null {
  if (after.length > before.length && after.length > EQUIPMENT_ROWS_MAX) {
    return { error: `${owner}'s pack already holds ${EQUIPMENT_ROWS_MAX} different items, the most a sheet keeps; something goes first, then grant ${name}. Ask the player what.`, retry: true };
  }
  const over = after.find((item) => item.qty > ITEM_ROW_MAX);
  if (over) {
    return { error: `${owner} cannot hold more than ${ITEM_ROW_MAX} of ${over.name}; grant fewer.`, retry: true };
  }
  return null;
}

// Why a sum of gold cannot move in one call, or null when it can.
export function goldProblem(gold: number, what: string): ToolError | null {
  if (!Number.isFinite(gold) || Math.abs(gold) > GOLD_PER_CALL) {
    return { error: `${what} moves at most ${GOLD_PER_CALL} gp in one call; ${gold} gp is more than that. Nothing changed.`, retry: true };
  }
  return null;
}
