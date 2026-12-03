// What a workshop item is when it is used up: its tags, the spell a scroll
// holds, the published item a copy runs as, what it heals and what it does
// when used ("When used"). Checked when an entry is saved (item-data.ts
// normalizeItemData) and laid on the snapshot a sheet's line carries
// (item-data.ts gearFromHomebrewData), kept apart so that module stays
// within its size as the uses grew. Pure: no DB and no I/O.
import { isValidExpression } from "@/lib/dice";
import { text, type Raw } from "@/lib/homebrew/coerce";
import { normalizeWhenUsed, type WhenUsed } from "@/lib/homebrew/when-used";
import { listedItemTags, type ItemTag } from "@/lib/schemas/item-tags";
import { HOMEBREW_NAME_MAX } from "@/lib/schemas/homebrew";
import { itemTags } from "@/lib/srd/item-tags";

// The most an eaten or drunk item heals on its best roll: the SRD's Potion
// of Supreme Healing (10d4+20) rolls 60, and a homebrew loaf may match it
// with room to spare.
export const HEALS_ROLL_MAX = 100;

// What dice roll at best, and the largest die among them: "2d6+3" is 15 with
// a d6. Read by a weapon's damage and an item's heal alike.
export function bestRoll(dice: string): { best: number; sides: number } {
  let best = 0;
  let sides = 0;
  for (const term of dice.matchAll(/(\d*)d(\d+)/gi)) {
    const die = Number(term[2]);
    best += (term[1] ? Number(term[1]) : 1) * die;
    sides = Math.max(sides, die);
  }
  for (const flat of dice.replace(/\d*d\d+/gi, "").matchAll(/[+-]?\d+/g)) {
    best += Number(flat[0]);
  }
  return { best, sides };
}

// Why what an item heals when it is used up is not something the table can
// roll, or null. A number ("5") or dice ("2d4+2"); at least 1 on its best
// roll and no more than HEALS_ROLL_MAX.
function healsProblem(dice: string): string | null {
  if (!isValidExpression(dice)) {
    return `"${dice}" is not a number or dice the table can roll (5, or 2d4+2).`;
  }
  const { best } = bestRoll(dice);
  if (best < 1) {
    return `"${dice}" never heals anything.`;
  }
  return best > HEALS_ROLL_MAX ? `an item heals ${HEALS_ROLL_MAX} at most on its best roll, and "${dice}" can roll ${best}.` : null;
}

export type ItemUses = { tags?: ItemTag[]; scrollSpell?: string; runsAs?: string; heals?: string; whenUsed?: WhenUsed };

// The uses an entry's form sent, checked for saving. `heldOrWorn`: a weapon
// or a suit is wielded or worn, never eaten or drunk, so no heal and no
// "When used" rides one.
export function normalizeItemUses(source: Raw, heldOrWorn: boolean): { data: ItemUses } | { error: string } {
  const data: ItemUses = {};
  const tags = listedItemTags(source.tags);
  if (tags.length) {
    data.tags = tags;
  }
  // Only a scroll holds a spell to read.
  const scrollSpell = tags.includes("scroll") ? text(source.scrollSpell, HOMEBREW_NAME_MAX) : "";
  if (scrollSpell) {
    data.scrollSpell = scrollSpell;
  }
  // Kept empty when its author cleared it, so a copy's source no longer
  // stands in for it (gearUses).
  if (typeof source.runsAs === "string") {
    data.runsAs = text(source.runsAs, HOMEBREW_NAME_MAX);
  }
  const heals = heldOrWorn ? "" : text(source.heals, 20);
  if (heals) {
    const problem = healsProblem(heals);
    if (problem) {
      return { error: `Heals: ${problem}` };
    }
    data.heals = heals;
  }
  const whenUsed = heldOrWorn ? null : normalizeWhenUsed(source.whenUsed);
  if (whenUsed) {
    data.whenUsed = whenUsed;
  }
  return { data };
}

// The uses a sheet's line carries of a stored entry. Its tags are its
// author's, else those of the SRD item it was copied from.
export function gearUses(source: Raw, heldOrWorn: boolean): ItemUses {
  const uses: ItemUses = {};
  const authored = listedItemTags(source.tags);
  const copied = (source.copiedFrom as { name?: unknown } | undefined)?.name;
  // A copy saved with its Runs as has a Heals field that says what it heals,
  // so its source's healing_potion is not copied: a Potion of Healing copy
  // whose author cleared Heals heals nothing.
  const copiedTags = typeof copied === "string" ? itemTags({ name: copied }).filter((tag) => tag !== "healing_potion" || typeof source.runsAs !== "string") : [];
  const tags = authored.length ? authored : copiedTags;
  if (tags.length) {
    uses.tags = tags;
  }
  const scrollSpell = tags.includes("scroll") ? text(source.scrollSpell, HOMEBREW_NAME_MAX) : "";
  if (scrollSpell) {
    uses.scrollSpell = scrollSpell;
  }
  // The published item it runs as: its own, else, for a copy saved before
  // the field, the one it was copied from (an empty one is cleared).
  const runsAs = typeof source.runsAs === "string" ? text(source.runsAs, HOMEBREW_NAME_MAX) : typeof copied === "string" ? text(copied, HOMEBREW_NAME_MAX) : "";
  if (runsAs) {
    uses.runsAs = runsAs;
  }
  // Dice nothing could roll (a row stored before the check) heal nothing.
  const heals = heldOrWorn ? "" : text(source.heals, 20);
  if (heals && !healsProblem(heals)) {
    uses.heals = heals;
  }
  const whenUsed = heldOrWorn ? null : normalizeWhenUsed(source.whenUsed);
  if (whenUsed) {
    uses.whenUsed = whenUsed;
  }
  return uses;
}
