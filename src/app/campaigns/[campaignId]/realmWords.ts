import type { CrossingKind, RealmKind } from "@/lib/realms/realm-logic";
import type { RealmExit } from "@/lib/realms/realm-screen-logic";
import type { SelectOption } from "@/components/ui/Select";
import { translatePlural, type Locale, type TranslateVars } from "@/lib/i18n/translate";

// The words the realm screens put on realms, crossings and climates (issue
// 1352), written once so the switcher, the area list, the arrival card and
// the DM's settings all say the same thing. Every string is a literal t()
// call so the catalogs find it.

type T = (key: string, vars?: TranslateVars) => string;

// The home realm has no name until someone gives it one: it reads as the
// table's home, never as a blank.
export function realmLabel(t: T, realm: { id: string; name: string } | null | undefined): string {
  if (!realm) return t("Elsewhere");
  return realm.name || (realm.id === "" ? t("Home", { context: "realm.home" }) : t("A nameless land"));
}

// Display only: the crossing's stored distance and fare stay in miles.
export function crossingMiles(t: T, locale: Locale, miles: number): string {
  return locale === "ru"
    ? translatePlural(locale, "{miles} mile", "{miles} miles", { miles, count: miles })
    : t("{miles} miles", { miles });
}

export function realmKindOptions(t: T): SelectOption<RealmKind>[] {
  return [
    { value: "continent", label: t("A continent"), hint: t("A great land across the sea from the others") },
    { value: "island", label: t("An island"), hint: t("A smaller land, reached by boat") },
    { value: "realm", label: t("A land"), hint: t("Any other land with a map of its own") },
    { value: "world", label: t("A world"), hint: t("A whole world, holding lands of its own") },
    { value: "plane", label: t("A plane"), hint: t("Another plane of existence: no ship sails there") },
    { value: "demiplane", label: t("A demiplane"), hint: t("A small plane of its own, reached by magic") },
  ];
}

export function crossingKindOptions(t: T): SelectOption<CrossingKind>[] {
  return [
    { value: "sea", label: t("Sea route"), hint: t("A ship between two ports, 1 sp a mile a head") },
    { value: "road", label: t("Overland pass"), hint: t("A road over to another land of the same world") },
    { value: "portal", label: t("Portal"), hint: t("A fixed door between two places, anywhere") },
    { value: "circle", label: t("Teleportation circle"), hint: t("A permanent circle, on the same plane") },
  ];
}

// "Ship to the Ashlands": what a way off the map is called on the map and
// in its list.
export function exitLabel(t: T, exit: Pick<RealmExit, "kind" | "toRealm" | "toRealmName">): string {
  const realm = realmLabel(t, { id: exit.toRealm, name: exit.toRealmName });
  switch (exit.kind) {
    case "sea":
      return t("Ship to {realm}", { realm });
    case "road":
      return t("Road to {realm}", { realm });
    case "portal":
      return t("Portal to {realm}", { realm });
    default:
      return t("Circle to {realm}", { realm });
  }
}

export function crossingGlyph(kind: CrossingKind): string {
  return kind === "sea" ? "cue-ship" : kind === "road" ? "cue-travel" : "system-world";
}

// src/lib/srd/weather.ts CLIMATES, and "" for the campaign's own.
export function climateOptions(t: T): SelectOption<string>[] {
  return [
    { value: "", label: t("Same as the campaign") },
    { value: "temperate", label: t("Temperate"), hint: t("Four seasons, rain and snow") },
    { value: "arid", label: t("Arid"), hint: t("Desert: clear skies, wind and dust") },
    { value: "boreal", label: t("Boreal"), hint: t("Cold north: long winters, snow") },
    { value: "tropical", label: t("Tropical"), hint: t("Hot and wet: rain and storms") },
    { value: "blighted", label: t("Blighted"), hint: t("A sick land under a strange sky") },
  ];
}
