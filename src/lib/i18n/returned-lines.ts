// Why a played card went back to its player (src/lib/dm/intent-logic.ts
// returnReason: the first sentence of the engine's refusal), in the reader's
// language. CardReturnedNote.tsx shows it under the card's line. The squares a
// card that moves somebody is refused for are map-tools.ts
// teleportSquareRefusal's and feature-move.ts's; who a fight goes on without
// is fight-away-logic.ts's. A reason this file does not know stays as written.
import { chipName } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import { compileLine, readLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

type T = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

export const RETURNED_LINES: readonly EngineLine[] = [
  "Nothing the GM did this turn carried it out.",
  "({x},{y}) is outside the {width}x{height} map.",
  "({x},{y}) is open air over the drop; a teleport needs ground to stand on (or a flyer to hover there).",
  "({x},{y}) is a wall; a teleport needs open floor.",
  "({x},{y}) is a wall; {feature} needs open floor.",
  "({x},{y}) is occupied by another combatant.",
  "({x},{y}) is {distance} ft away, past the {range} ft range.",
  { says: "({x},{y}) is {distance} feet from where they stand; {feature} goes {range} feet.", shows: "({x},{y}) is {distance} ft away, past the {range} ft range." },
  // zone-rules.ts
  { says: "({x},{y}) is inside {caster}'s {spell}, and no teleport works into it or out of it.", shows: "({x},{y}) is inside {spell}: no teleport works into it or out of it." },
  { says: "({x},{y}) is inside {spell}, and no teleport works into it or out of it.", shows: "({x},{y}) is inside {spell}: no teleport works into it or out of it." },
  // genre-a-horror-wards.ts, ar-ws-shadow-light.ts, ar-ws-shadow-walk.ts
  { says: "({x},{y}) is not a space {name} can see from where they stand, and Walk Between goes only to one they can.", shows: "{name} cannot see ({x},{y}) from where they stand." },
  "({x},{y}) is in bright light, and {feature} arrives in dim light or darkness.",
  { says: "{feature} moves {name} on the battle map, and they have no token on one: spend it with no square.", shows: "{feature} moves {name} on the battle map, and they have no token there." },
  { says: "{feature} moves {name} on the battle map, and they have no token on one: spend it without x and y.", shows: "{feature} moves {name} on the battle map, and they have no token there." },
];

const SHAPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["x", "y", "width", "height", "distance", "range"].map((slot) => [slot, "-?\\d+"])),
  spell: "[A-Z][A-Za-z ]+",
};

let compiled: CompiledLine[] | null = null;

// fight-away-logic.ts beyondReachWords: one sentence for each of them, in the
// words the chat already has for it, since "is" and "are" agree in no two
// languages alike.
const BEYOND = /^(.+?) (?:is|are) (still behind a shut door|not at this fight), so (?:this cannot reach (?:it|them)|no blow reaches them)\.$/u;

export function returnedLine(t: T, raw: string): string | null {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return null;
  const beyond = BEYOND.exec(raw);
  if (beyond) {
    const key = beyond[2] === "not at this fight" ? "{name} is not at this fight." : "{name} is behind a shut door and comes in on their own turn.";
    return beyond[1].split(" and ").map((name) => t(key, { name })).join(" ");
  }
  compiled ??= RETURNED_LINES.map((line) => compileLine(line, SHAPES));
  return readLine(compiled, raw, t, (slot, value) => (slot === "spell" ? contentName("spells", value, locale) : slot === "feature" ? (t(value) === value ? chipName(value, locale) : t(value)) : value));
}
