"use client";

import { hasContext } from "@/lib/i18n/translate";
import { InfoButton } from "@/components/ui/InfoDialog";
import { glossaryText, type GlossaryEntry } from "@/lib/help/terms";
import { useT } from "@/lib/locale";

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
  const words = hasContext(t.locale, "workshop.option") ? entries.map(entry => ({ ...entry, name: t(entry.name, { context: "workshop.option" }), blurb: t(entry.blurb) })) : entries;
  return <InfoButton label={title} text={glossaryText(words)} className={className} />;
}
