// The published spell a name in another table language is: "Soins" is Cure
// Wounds, "Magie entdecken" Detect Magic. A French or German table reads the
// catalog's own names on its sheets (names-fr.ts is the official French SRD
// 5.1, names-de.ts the German core names), and its GM sends a spell by the
// word the table uses. The lookup knew English only, so heal with "Soins"
// was refused as no spell and then healed from dice with no slot spent
// (audit of 2026-12-06, C1). Spanish has no spell table yet, so a Spanish
// name is still a name nobody knows, refused with the caster's list.
//
// Read on a miss alone (src/lib/content/index.ts findSpellByName), so a spell
// or a table's homebrew that is itself called by such a word stays itself.
import { DE_NAMES_BY_TABLE } from "@/lib/content/names-de";
import { SPELL_NAMES_FR } from "@/lib/content/names-fr";
import { textKey } from "@/lib/language/text-logic";

let slugsByName: Map<string, string> | null = null;

// The SRD row's slug ("cure-wounds") for a catalog name, or null.
export function spellSlugNamed(name: string): string | null {
  slugsByName ??= new Map(
    [SPELL_NAMES_FR, DE_NAMES_BY_TABLE.spells ?? {}].flatMap((names) => Object.entries(names).map(([slug, written]) => [textKey(written), slug] as const)),
  );
  return slugsByName.get(textKey(name)) ?? null;
}
