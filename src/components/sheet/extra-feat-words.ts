// How an extra feat reads wherever one is shown (issue 1542): on the feat's
// chip, in the editors and beside the hero who brings it.
import { contentName } from "@/lib/content/names";
import type { Locale } from "@/lib/i18n/translate";
import type { ExtraFeat } from "@/lib/schemas/sheet";

type T = (key: string, vars?: Record<string, string | number>) => string;

// The feat by the name the reader knows it, and which one it is where a hero
// can have two (Elemental Adept).
export function extraFeatLabel(entry: ExtraFeat, locale: Locale): string {
  const name = contentName("feats", entry.feat, locale);
  return entry.picks?.damageType ? `${name} (${entry.picks.damageType})` : name;
}

// Who it is from. One with a table on it is that GM's gift; one without was
// given by the hero's own player, in their library.
export function giftWords(entry: ExtraFeat, t: T): string {
  if (!entry.by) {
    return t("Gift from the GM");
  }
  return entry.campaignId ? t("Gift from {name}", { name: entry.by }) : t("Extra feat from {name}", { name: entry.by });
}
