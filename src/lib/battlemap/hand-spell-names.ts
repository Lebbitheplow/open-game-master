// The spells a character can cast, by name: its class lists, a multiclass's
// other casters, and every spell its race or a feature casts for it
// (granted-casts.ts, which the cast guard reads): an invocation's, a subclass
// counter's, a monk's paid in ki. Apart from hand-spells.ts, which re-exports it, so the board's token
// menu (hand-hud.ts) asks "does this hero hold a spell" without loading every
// spell card builder: the table display page draws the board and deals no
// hand (scripts/test-hand-engine.mjs holds hand-spells.ts out of it).
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { grantedCastsOf } from "@/lib/srd/granted-casts";
import { allSpellNames } from "@/lib/srd/spell-lists";
import { textKey } from "@/lib/language/text-logic";
import { stolenSpellsOf } from "@/lib/srd/stolen-spells";

export function spellNames(sheet: CharacterSheet): string[] {
  const casting = sheet.spellcasting;
  // The spells the race and its chosen option give (issue #833), a tiefling
  // fighter's hellish rebuke, and those a feature casts: they sit on no class
  // list, and a character with no Spellcasting casts them too. An
  // invocation's were missing, so a warlock had no card for the mage armor
  // Armor of Shadows casts at will. One cast as a ritual only has no card: a
  // card casts it now.
  const granted = grantedCastsOf(sheet).filter((grant) => !grant.ritualOnly).map((grant) => grant.spell);
  const all = [
    ...(casting ? allSpellNames(casting) : []),
    ...(casting?.casters ?? []).flatMap((caster) => allSpellNames(caster)),
    ...granted,
    // A spell stolen with Spell Thief, while its mark lasts (stolen-spells.ts).
    ...(casting ? stolenSpellsOf(sheet.conditions) : []),
  ];
  const seen = new Set<string>();
  return all.filter((name) => {
    const key = textKey(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
