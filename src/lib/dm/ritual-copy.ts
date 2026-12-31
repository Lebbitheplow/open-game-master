// Writing a ritual in a ritual book (learn_spell, src/lib/dm/mutations.ts):
// the Ritual Caster feat's, or the Book of Shadows of a warlock with Book of
// Ancient Secrets (src/lib/srd/ritual-book.ts). Before this, learn_spell
// read only the class's own list, so a warlock was refused Find Familiar and
// no tool could put it in the book (issue #1769).
//
// SRD 5.1, Book of Ancient Secrets: a ritual found is transcribed "if the
// spell's level is equal to or less than half your warlock level (rounded
// up)", at 2 hours and 50 gp a level, and never counts against the spells
// known. The two the invocation gives are free, and one still unchosen is
// taken first.

import { advanceClock } from "@/lib/db/clock";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { copyCost, learnProblem, scrollCopyDc, scrollHolding, viewsWithSpell, withoutOneScroll } from "@/lib/dm/learn-rules";
import { rollScrollCopy } from "@/lib/dm/scroll-copy";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { featChoice, type CharacterSheet, type FullPatchSheetInput } from "@/lib/schemas/sheet";
import { COPPER_PER_GOLD, formatPurse, fromCopper, purseCopper } from "@/lib/srd/currency";
import { withFeatSpells } from "@/lib/srd/feat-spells";
import { applyOwedPicks, type OwedContext } from "@/lib/srd/owed-picks-logic";
import { ANCIENT_SECRETS, ancientSecretsSpells, holdsAncientSecrets, ritualBooksOf, ritualCopyProblem, writtenRituals } from "@/lib/srd/ritual-book";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import { casterViewsOf } from "@/lib/srd/spell-prep";
import { allSpellNames } from "@/lib/srd/spell-lists";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";

type Source = "scroll" | "book" | "own" | undefined;

// The rituals the invocation still gives free.
function freePicksOwed(sheet: CharacterSheet): number {
  const chosen = (featChoice(sheet.featChoices, ANCIENT_SECRETS)?.spells ?? []).filter(Boolean).length;
  return holdsAncientSecrets(sheet) ? Math.max(0, ancientSecretsSpells().spells - chosen) : 0;
}

// Whether learning this spell means writing it in the character's ritual
// book: a ritual, for someone with such a book, that a wizard's own book does
// not take, and that is copied (`from`), owed free, or off the class's list.
// "own" is a wizard copying their own spellbook; from someone who keeps none,
// with a ritual still owed, it is the Book of Shadows they mean, and the
// ritual is one the invocation gives (a live model asked for both that way).
export function goesInRitualBook(sheet: CharacterSheet, facts: SpellFacts | null, asked: Source, extras?: SubclassExtras): facts is SpellFacts {
  if (!facts?.ritual || facts.level < 1 || !ritualBooksOf(sheet).length) {
    return false;
  }
  const meansTheirs = asked === "own" && facts.level === 1 && freePicksOwed(sheet) > 0 && !casterViewsOf(sheet).some((view) => view.style === "spellbook");
  const from = meansTheirs ? undefined : asked;
  if (from === "own") {
    return false;
  }
  // One they know already is said to be known, unless a copy is asked for.
  if (!from && allSpellNames(sheet.spellcasting).some((name) => textKey(name) === textKey(facts.name))) {
    return false;
  }
  if (viewsWithSpell(sheet, facts, extras).some((view) => view.style === "spellbook")) {
    return false;
  }
  return Boolean(from) || (facts.level === 1 && freePicksOwed(sheet) > 0) || !sheet.spellcasting || learnProblem(sheet, facts.name, facts, extras) !== null;
}

export function writeRitual(
  campaign: Campaign,
  sheet: CharacterSheet,
  facts: SpellFacts,
  from: Source,
  context: OwedContext & { turn?: DmTurn | null },
  write: (patch: FullPatchSheetInput, detail: Record<string, unknown>, learned: boolean) => void,
): Record<string, unknown> | ToolError {
  const books = ritualBooksOf(sheet);
  if (writtenRituals(sheet).some((name) => textKey(name) === textKey(facts.name))) {
    return { ok: true, note: `${facts.name} is already written in ${sheet.name}'s ritual book.` };
  }
  const castNote = `${sheet.name} casts it as a ritual only (ritual true): ten minutes longer, no slot, and it is not one of their spells known.`;
  const owed = facts.level === 1 ? freePicksOwed(sheet) : 0;
  if (owed) {
    const chosen = (featChoice(sheet.featChoices, ANCIENT_SECRETS)?.spells ?? []).filter(Boolean);
    const applied = applyOwedPicks(sheet, { featChoices: { [ANCIENT_SECRETS]: { spells: [...chosen, facts.name] } } }, context);
    if (!applied.ok) {
      return { error: `${applied.error} Nothing was written.`, refused: "rules" };
    }
    write(
      { ...(applied.featChoices ? { featChoices: applied.featChoices } : {}), ...(applied.spellcasting ? { spellcasting: applied.spellcasting } : {}) },
      { ritualBook: true, chosen: ANCIENT_SECRETS },
      true,
    );
    const left = owed - 1;
    return {
      ok: true,
      learned: facts.name,
      ritualBook: true,
      note: `${facts.name} is one of the two rituals ${sheet.name}'s ${ANCIENT_SECRETS} gives, at no cost. ${castNote}${left ? ` ${left === 1 ? "One 1st-level ritual is" : `${left} 1st-level rituals are`} still theirs to choose.` : ""}`,
    };
  }
  const barred = ritualCopyProblem(sheet.name, books, facts);
  if (barred) {
    return { error: `${barred} Nothing was written.`, refused: "rules" };
  }
  const scrollRow = scrollHolding(sheet.equipment, facts.name);
  if (from === "scroll" && !scrollRow) {
    return { error: `${sheet.name} carries no Spell Scroll of ${facts.name} to copy from. Give them the scroll first, or name from "book" for a copy from another book or a teacher. Nothing changed.`, retry: true };
  }
  if (from !== "scroll" && from !== "book" && scrollRow) {
    return { error: `${sheet.name} carries a scroll of ${facts.name}. Copied from the scroll, call learn_spell again with from "scroll": the server rolls their Intelligence (Arcana) check against DC ${scrollCopyDc(facts.level)}, and the scroll is used up whatever the roll. From another book or a teacher, from "book". Nothing changed.`, retry: true };
  }
  const cost = copyCost(facts);
  const live = getActiveEncounter(campaign.id);
  if (live && live.status === "active" && (live.kind ?? "fight") === "fight") {
    return { error: `Copying ${facts.name} into the ritual book takes ${cost.hours} hours; it cannot be done in the middle of a fight. Nothing changed.`, refused: "rules" };
  }
  const held = { gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 };
  const left = purseCopper(held) - cost.gold * COPPER_PER_GOLD;
  if (left < 0) {
    return { error: `Copying ${facts.name} into the ritual book costs ${cost.gold} gp in inks, and ${sheet.name} has ${formatPurse(held)}. Nothing was written.`, refused: "rules" };
  }
  // Rolled before anything is written: a call held for real dice runs again
  // when the die lands (scroll-copy.ts).
  const scroll = from === "scroll" ? scrollRow : null;
  const check = scroll ? rollScrollCopy(campaign, sheet, facts.name, facts.level, context.turn) : null;
  if (check && "error" in check) {
    return check;
  }
  const copied = !check || check.passed;
  const purse = fromCopper(left);
  write(
    {
      gold: purse.gold,
      copper: purse.copper,
      ...(copied
        ? { spellcasting: withFeatSpells(sheet.spellcasting ?? null, [{ feat: books[0].source, cantrips: [], spells: [], rituals: [facts.name], freeCasts: [], list: books[0].list, ability: null }]) }
        : {}),
      ...(scroll ? { equipment: withoutOneScroll(sheet.equipment, scroll) } : {}),
    },
    { ritualBook: true, cost, ...(check ? { from: "scroll", check } : {}) },
    copied,
  );
  advanceClock(campaign.id, cost.hours, "hours");
  if (check && !check.passed) {
    return {
      ok: true,
      copied: false,
      rolled: check.rolled,
      dc: check.dc,
      note: `${sheet.name}'s Arcana check (${check.rolled}) misses DC ${check.dc}: ${facts.name} is not written, and the scroll is destroyed in the attempt, with the ${cost.gold} gp and ${cost.hours} hours of work spent.`,
    };
  }
  return {
    ok: true,
    learned: facts.name,
    ritualBook: true,
    ...(check ? { rolled: check.rolled, dc: check.dc } : {}),
    note: `${check ? `${sheet.name}'s Arcana check (${check.rolled}) meets DC ${check.dc}, and the scroll is used up. ` : ""}${facts.name} is written in ${sheet.name}'s ritual book, for ${cost.gold} gp and ${cost.hours} hours of work. ${castNote}`,
  };
}
