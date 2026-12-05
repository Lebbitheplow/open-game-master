// What a spell scroll holds and who can read it: the pure half of the rules in
// src/lib/dm/consumables.ts, so a scroll's card greys in the browser with the
// words use_item refuses with (src/lib/battlemap/hand-items.ts).
//
// SRD 5.1, Spell Scroll: a spell on your class's list can be read; one of a
// higher level than you can cast needs an ability check with your spellcasting
// ability, DC 10 + the spell's level, and a failure wastes the scroll; a spell
// off your list is unintelligible.
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { checklistSpell } from "@/lib/srd/spell-lists";

type ScrollRow = { identified?: boolean; spell?: string; gear?: { [field: string]: unknown } | null };

// What a reading needs of the scroll's spell: its level and the class lists
// it is on. The bundled checklist knows every official spell; a table's
// workshop spell is the server's to look up (src/lib/dm/consumables.ts
// scrollSpellFacts), and the Hand knows its level from the facts it
// fetched. Classes left out are a list nobody here can judge.
export type ScrollSpellFacts = { name: string; level: number; classes?: string[] };
export type ScrollFactsOf = (spell: string) => ScrollSpellFacts | null;

// The spell a scroll holds: the one the tool that gave it named, else the
// one a workshop scroll's entry holds ("The spell it holds"), never a spell
// read in its name.
export function scrollSpell(item: ScrollRow): string | null {
  if (item.identified === false) {
    return null;
  }
  const own = item.gear?.scrollSpell;
  return item.spell ?? (typeof own === "string" && own ? own : null);
}

// SRD 5.1 Spell Scroll table: the save DC and attack bonus by spell level.
export function scrollNumbers(level: number): { saveDc: number; attackBonus: number } {
  if (level <= 2) return { saveDc: 13, attackBonus: 5 };
  if (level <= 4) return { saveDc: 15, attackBonus: 7 };
  if (level <= 6) return { saveDc: 17, attackBonus: 9 };
  if (level <= 8) return { saveDc: 18, attackBonus: 10 };
  return { saveDc: 19, attackBonus: 11 };
}

// Class ids as both a sheet and a spell's class lists may write them.
function classSlugs(ids: string[]): string[] {
  return ids.map((id) => id.trim().toLowerCase());
}

const sheetClasses = (sheet: CharacterSheet) => classSlugs(sheet.classes?.length ? sheet.classes.map((entry) => entry.id) : [sheet.class]);

// The highest spell level this character can cast with a slot.
export function highestSlotLevel(sheet: CharacterSheet): number {
  const slots = sheet.spellcasting?.slots ?? {};
  const fromSlots = Object.entries(slots)
    .filter(([, slot]) => slot.max > 0)
    .map(([level]) => Number(level));
  const pact = (sheet.spellcasting as { pact?: { level?: number } } | null)?.pact?.level ?? 0;
  return Math.max(0, pact, ...fromSlots);
}

// Why this reader cannot read this scroll at all, or null.
// A workshop spell on no class's list is on nobody's to refuse it by.
export function scrollUnreadable(sheet: CharacterSheet, item: ScrollRow, factsOf: ScrollFactsOf = checklistSpell): string | null {
  const spell = scrollSpell(item);
  const known = spell ? factsOf(spell) : null;
  const lists = classSlugs(known?.classes ?? []);
  if (!known || !lists.length || (sheet.spellcasting && lists.some((slug) => sheetClasses(sheet).includes(slug)))) {
    return null;
  }
  return `${known.name} is not on ${sheet.name}'s class spell list, so the scroll is unintelligible to them; it stays in the pack for someone who can read it.`;
}

// The check the reading waits on, or null: the DC, for a spell above what they
// can cast.
export function scrollCheckDc(sheet: CharacterSheet, item: ScrollRow, factsOf: ScrollFactsOf = checklistSpell): number | null {
  const spell = scrollSpell(item);
  const known = spell ? factsOf(spell) : null;
  return known && sheet.spellcasting && known.level > highestSlotLevel(sheet) ? 10 + known.level : null;
}
