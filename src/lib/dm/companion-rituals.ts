import { spellFactsFor } from "@/lib/content";
import { ritualProblem, spellHeldProblem } from "@/lib/dm/cast-rules";
import { castingTimeWords } from "@/lib/dm/long-casting-logic";
import { describeCastingTime } from "@/lib/srd/spell-facts";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type Extras = NonNullable<Parameters<typeof spellHeldProblem>[3]>["extras"];

// Give the narrator verified choices from this companion's actual lists,
// rather than letting it infer ritual access from a spell name or class
// alone. Components, available slots and the scene still constrain a cast.
export function companionRitualOptions(sheet: CharacterSheet, authors: string[] | undefined, extras: Extras): string[] {
  const casting = sheet.spellcasting;
  if (!sheet.isCompanion || sheet.summon || !casting) {
    return [];
  }
  const options = new Map<string, string>();
  for (const list of [casting, ...(casting.casters ?? [])]) {
    for (const spell of [...list.known, ...list.prepared, ...(list.spellbook ?? [])]) {
      const facts = spellFactsFor(spell, authors);
      if (!facts?.ritual || ritualProblem(sheet, spell, facts) || spellHeldProblem(sheet, spell, facts, { ritual: true, extras })) {
        continue;
      }
      const normal = spellHeldProblem(sheet, spell, facts, { extras })
        ? "ritual only until prepared"
        : `normal casting: ${describeCastingTime(facts.castingTime)}`;
      options.set(textKey(facts.name), `${spell} (${castingTimeWords(facts, true)}; ${normal})`);
    }
  }
  return [...options.values()];
}
