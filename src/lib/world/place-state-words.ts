import type { TranslateVars } from "@/lib/i18n/translate";
import type { PlaceState } from "@/lib/world/place-state-logic";

type T = (english: string, vars?: TranslateVars) => string;

// What has happened to a place, in the reader's language.
export function placeStateLabel(t: T, state: Pick<PlaceState, "kind" | "factionName">): string {
  const faction = state.factionName;
  switch (state.kind) {
    case "held":
      return faction ? t("Held by {faction}", { faction }) : t("Held by a faction");
    case "besieged":
      return faction ? t("Besieged by {faction}", { faction }) : t("Besieged");
    case "razed":
      return faction ? t("Razed by {faction}", { faction }) : t("Razed");
    case "ruined":
      return t("In ruins");
    case "plagued":
      return t("Stricken by plague");
    case "abandoned":
      return t("Abandoned");
  }
}
