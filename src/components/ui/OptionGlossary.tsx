"use client";

import { InfoButton } from "@/components/ui/InfoDialog";
import { glossaryText, SPELL_SCHOOL_BLURBS, WEAPON_PROPERTY_BLURBS, type GlossaryEntry } from "@/lib/help/terms";
import { useT } from "@/lib/locale";
import { displaySpellSchool, displayText } from "@/lib/i18n/display";

// The ⓘ beside a pick list whose options are single words a new DM may not
// know (conditions, schools, weapon properties, damage types). Opens the
// whole list with a sentence per option, because a native <option> cannot
// carry one and a chip row has no room for them.
export function OptionGlossary({
  title,
  entries,
  className,
}: {
  title: string;
  entries: readonly GlossaryEntry[];
  className?: string;
}) {
  const t = useT();
  if (!entries.length) return null;
  const localized = t.locale === "ru" ? entries.map(entry => {
    const key = entry.name.toLowerCase();
    const name = Object.hasOwn(SPELL_SCHOOL_BLURBS, key) ? displaySpellSchool(t.locale, key)
      : Object.hasOwn(WEAPON_PROPERTY_BLURBS, key) ? t(key, { context: "weapon.property" })
      : displayText(t.locale, entry.name[0].toUpperCase() + entry.name.slice(1));
    return { name, blurb: displayText(t.locale, entry.blurb) };
  }) : entries;
  return <InfoButton label={title} text={glossaryText(localized)} className={className} />;
}
