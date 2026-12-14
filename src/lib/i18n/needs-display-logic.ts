import { needsLabel, needsNote, UNPLAYED_NEEDS } from "@/lib/content/levelup-logic";
import type { Need } from "@/lib/content/needs-logic";
import { translate, type Locale } from "./translate";

// Presentation only. The original English helpers still supply model source
// material; availability and canonical need values do not depend on locale.
export function needDisplayName(need: Need, locale: Locale): string {
  return translate(locale, need, { context: "content.need" });
}

export function needsDisplayLabel(needs: readonly Need[], locale: Locale): string | null {
  if (locale !== "ru") return needsLabel(needs);
  if (!needs.length) return null;
  return translate(locale, "Uses {list}", { list: needs.map(need => needDisplayName(need, locale)).join(", ") });
}

export function needsDisplayNote(needs: readonly Need[], locale: Locale): string | null {
  if (locale !== "ru") return needsNote(needs);
  if (!needs.length) return null;
  const levelUp = needs.filter(need => need !== "ley lines");
  const parts: string[] = [];
  if (levelUp.length) parts.push(translate(locale, "These Level Up Advanced 5e rules are not implemented here: {list}.", {
    list: levelUp.map(need => needDisplayName(need, locale)).join(", "),
  }));
  if (needs.includes("ley lines")) parts.push(translate(locale, "Ley lines are from Deep Magic: the GM decides where they run."));
  parts.push(translate(locale, needs.some(need => UNPLAYED_NEEDS.has(need))
    ? "It is not offered for play here; the GM can still read it, or copy it into the workshop and change it."
    : "The GM plays that part."));
  return parts.join(" ");
}
