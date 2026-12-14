import { contentName, type NamedRow } from "@/lib/content/names";
import { translate, type Locale } from "@/lib/i18n/translate";
import type { FilledPick } from "./quickBuild";

// Readback metadata belongs to the UI, never the character or the spell
// command. Keeping the list structured also preserves names with commas.
export type SpellReadback = { names: string[]; prepared?: number; owner?: NamedRow };

export function filledPickValue(pick: FilledPick, locale: Locale): string {
  if (!pick.spells) return pick.value;
  const { names, prepared, owner } = pick.spells;
  const words = names.length
    ? names.map((name) => contentName("spells", name, locale)).join(", ")
    : translate(locale, "{count} prepared from the spellbook", { count: prepared ?? 0 });
  return owner ? `${contentName("classes", owner, locale)}: ${words}` : words;
}
