// Copying a spell out of a wizard's own book (learn_spell with from "own",
// src/lib/dm/mutations.ts).
//
// SRD 5.1, wizard, "Your Spellbook", Replacing the Book: "You can copy a spell
// from your own spellbook into another book ... This is just like copying a
// new spell into your spellbook, but faster and easier, since you understand
// your own notation and already know how to cast the spell. You need spend
// only 1 hour and 10 gp for each level of the copied spell. If you lose your
// spellbook, you can use the same procedure to transcribe the spells that you
// have prepared into a new spellbook."
//
// The copies are written on the spare book's own row (copiedSpells), so they
// go where the book goes. A spell that has left the wizard's own book (one they
// still have prepared has not: spell-prep.ts spellbookOf) is written back at
// the same price from a spare that holds it.

import { advanceClock } from "@/lib/db/clock";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { copyCost } from "@/lib/dm/learn-rules";
import type { ToolError } from "@/lib/dm/tool-errors";
import { COPPER_PER_GOLD, formatPurse, fromCopper, purseCopper } from "@/lib/srd/currency";
import type { CharacterSheet, EquipmentItem, FullPatchSheetInput } from "@/lib/schemas/sheet";
import { linesNamed } from "@/lib/srd/item-row";
import { ritualBooksOf } from "@/lib/srd/ritual-book";
import { casterViewsOf, spellbookOf, withCasterViews } from "@/lib/srd/spell-prep";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import { textKey } from "@/lib/language/text-logic";

const written = (list: readonly string[], spell: string) => list.find((entry) => textKey(entry) === textKey(spell));
const isSpellbook = (item: EquipmentItem) => linesNamed([item], "Spellbook").length > 0;

// The spare that takes the copy: one already begun, else a second book beside
// the one the wizard prepares from.
function spareRow(equipment: readonly EquipmentItem[]): EquipmentItem | null {
  const books = equipment.filter((item) => item.qty > 0 && isSpellbook(item));
  const blank = books.filter((item) => !item.copiedSpells?.length);
  return books.find((item) => item.copiedSpells?.length) ?? (blank.reduce((sum, item) => sum + item.qty, 0) > 1 ? (blank.at(-1) ?? null) : null);
}

// The pack with the spell written in that spare, one book of a stack split off.
function withCopy(equipment: readonly EquipmentItem[], spare: EquipmentItem, spell: string): EquipmentItem[] {
  return equipment.flatMap((item) => {
    if (item !== spare) return [item];
    const copied = { ...item, qty: 1, copiedSpells: [...(item.copiedSpells ?? []), spell] };
    return item.qty > 1 ? [{ ...item, qty: item.qty - 1 }, copied] : [copied];
  });
}

export function copyFromOwnBook(
  campaign: Campaign,
  sheet: CharacterSheet,
  spell: string,
  table: { facts: SpellFacts | null; school: string | null },
  write: (patch: FullPatchSheetInput, detail: Record<string, unknown>) => void,
): Record<string, unknown> | ToolError {
  const casting = sheet.spellcasting;
  const views = casterViewsOf(sheet);
  const bookView = views.find((view) => view.style === "spellbook");
  if (!casting || !bookView) {
    if (table.facts?.ritual && ritualBooksOf(sheet).length) {
      return { error: `"own" is a wizard copying their own spellbook. ${table.facts.name} goes in ${sheet.name}'s ritual book with from "scroll" for a scroll they carry, or from "book" for another's book or a teacher. Nothing changed.`, retry: true };
    }
    return { error: `Only a wizard copies spells from their own spellbook, and ${sheet.name} keeps none. Nothing changed.`, refused: "rules" };
  }
  const { facts } = table;
  if (!facts || facts.level === 0) {
    return { error: `${spell} is not a spell of 1st level or higher this table knows, so it is not copied from a book. Nothing changed.`, retry: true };
  }
  const inBook = written(spellbookOf(bookView), facts.name);
  if (!inBook && !sheet.equipment.some((item) => isSpellbook(item) && written(item.copiedSpells ?? [], facts.name))) {
    return { error: `${facts.name} is in no book of ${sheet.name}'s, so there is nothing of their own to copy. From another's book or a teacher, use from "book". Nothing changed.`, refused: "rules" };
  }
  const spare = inBook ? spareRow(sheet.equipment) : null;
  if (inBook && !spare) {
    return { error: `${sheet.name} needs a second Spellbook to copy ${facts.name} into; they carry only their own. A blank one is 50 gp where books are sold. Nothing changed.`, refused: "rules" };
  }
  if (inBook && spare && written(spare.copiedSpells ?? [], facts.name)) {
    return { ok: true, note: `${sheet.name}'s spare book already holds ${facts.name}.` };
  }
  const full = copyCost(facts, { features: sheet.features, school: table.school });
  // A fifth of the gold and half the hours of a spell new to them.
  const cost = { gold: full.gold / 5, minutes: full.hours * 30 };
  const hours = cost.minutes / 60;
  const time = `${hours} hour${hours === 1 ? "" : "s"}`;
  const live = getActiveEncounter(campaign.id);
  if (live && live.status === "active" && (live.kind ?? "fight") === "fight") {
    return { error: `Copying ${facts.name} takes ${time}; it cannot be done in the middle of a fight. Nothing changed.`, refused: "rules" };
  }
  const held = { gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 };
  const left = purseCopper(held) - cost.gold * COPPER_PER_GOLD;
  if (left < 0) {
    return { error: `Copying ${facts.name} from ${sheet.name}'s own notation costs ${cost.gold} gp in inks, and they have ${formatPurse(held)}. Nothing was written.`, refused: "rules" };
  }
  const purse = fromCopper(left);
  write(
    {
      gold: purse.gold,
      copper: purse.copper,
      ...(inBook && spare
        ? { equipment: withCopy(sheet.equipment, spare, facts.name) }
        : { spellcasting: withCasterViews(casting, views.map((view) => (view === bookView ? { ...view, spellbook: [...spellbookOf(view), facts.name] } : view))) }),
    },
    { from: "own", cost: { gold: cost.gold, hours } },
  );
  advanceClock(campaign.id, cost.minutes, "minutes");
  return {
    ok: true,
    copied: facts.name,
    note: `${facts.name} is written in ${inBook ? `${sheet.name}'s spare book` : `${sheet.name}'s spellbook again`}, for ${cost.gold} gp and ${time} of work.`,
  };
}
