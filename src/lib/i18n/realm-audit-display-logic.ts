import { knowsSigil, sanctuaryOf } from "@/lib/realms/passage-logic";
import { formatPrice, parseCoins } from "@/lib/srd/currency";
import { translate, type Locale } from "./translate";

type Audit = { kind: string; reason: string; delta: Record<string, unknown>; characterName?: string };
// Match both the event's type and its structured change. A free-form audit
// reason, a similarly named user item or a mismatched amount stays literal.
export function realmAuditReasonDisplay(entry: Audit, characterName: string, locale: Locale): string | null {
  if (locale !== "ru") return null;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, { ...vars, context: "realm.audit" });
  if (entry.kind === "modify_gold" && typeof entry.delta.delta === "number" && entry.delta.delta < 0) {
    const fare = /^((?:\d+ (?:gp|sp|cp))(?: \d+ (?:gp|sp|cp))*) for passage to ([\s\S]+)$/.exec(entry.reason);
    if (fare) {
      const copper = parseCoins(fare[1]);
      if (copper !== null && copper === Math.round(-entry.delta.delta * 100)) return t("{price} for passage to {place}", { price: formatPrice(copper, " ", locale), place: fare[2] });
    }
  }
  const features = Array.isArray(entry.delta.features) ? entry.delta.features : [];
  const names = features.flatMap(feature => feature && typeof feature === "object" && typeof feature.name === "string" ? [feature.name] : []);
  if (entry.kind === "learn_sigil") {
    const studied = /^studied the teleportation circle at ([\s\S]+)$/.exec(entry.reason);
    if (studied && knowsSigil(names, studied[1])) return t("studied the teleportation circle at {place}", { place: studied[1] });
  }
  if (entry.kind === "word_of_recall") {
    const place = sanctuaryOf(names), name = entry.characterName ?? characterName;
    if (place && entry.reason === `${place} is ${name}'s sanctuary`) return t("{place} is {name}'s sanctuary", { place, name });
  }
  if (entry.kind === "gear" && Array.isArray(entry.delta.equipment)) {
    const rod = /^the rod is attuned to the ([\s\S]+) by its first Plane Shift$/.exec(entry.reason);
    if (rod && entry.delta.equipment.some(item => item && typeof item === "object" && typeof item.name === "string" && item.name.endsWith(` (attuned to the ${rod[1]})`))) return t("the rod is attuned to the {plane} by its first Plane Shift", { plane: rod[1] });
  }
  return null;
}
