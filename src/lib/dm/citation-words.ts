// Where an answer's line came from, in words a reader knows. The model cites
// the labels the server put on the record ("chapter:1", "scene:ch2@812",
// "fact:9f3c21aa"), and a panel that printed them as they came said
// "CHAPTER CHAPTER:1" (docs: src/lib/dm/ask.ts, lore-check.ts, ask-plan.ts).

import { textKey } from "@/lib/language/text-logic";

type Words = (text: string, vars?: Record<string, string | number>) => string;

// A label's type, and whether what follows it is a name worth reading. The
// rest are followed by an id or a message number, which says nothing to anyone.
const NAMED: Record<string, boolean> = {
  fact: false,
  chapter: false,
  scene: false,
  summary: false,
  npc: true,
  place: true,
  rule: true,
  sheet: true,
  vitals: false,
  roll: false,
  recent: false,
  premise: false,
  lore: true,
  beat: false,
  plan: false,
  secret: false,
  faction: true,
  outline: false,
};

const NPC_FACT = "npc-";

// The model copies a label with or without its brackets and its type, so a
// ref is read both ways and its kind settles what the ref does not say.
function readLabel(kind: string, ref: string): { type: string; rest: string } {
  const label = ref.trim().replace("[", "").replace("]", "");
  const colon = label.indexOf(":");
  const before = textKey(label.slice(0, Math.max(colon, 0)).trim());
  if (before in NAMED) {
    return { type: before, rest: label.slice(colon + 1).trim() };
  }
  const whole = textKey(label);
  return whole in NAMED ? { type: whole, rest: "" } : { type: textKey(kind.trim()), rest: label };
}

// The first number in a ref: the chapter of "ch2@812", the beat of "4".
function firstNumber(text: string): number | null {
  const found = Number.parseInt(text.slice(Math.max(text.search(/\d/), 0)), 10);
  return Number.isFinite(found) ? found : null;
}

export function citationLabel(t: Words, citation: { kind: string; ref: string }): string {
  let { type, rest } = readLabel(citation.kind, citation.ref);
  // The lore check files what it knows of a person as a fact about them.
  if (type === "fact" && rest.startsWith(NPC_FACT)) {
    type = "npc";
    rest = rest.slice(NPC_FACT.length);
  }
  const number = firstNumber(rest);
  if (type === "chapter") {
    return number === null ? t("The story so far") : t("Chapter {n}", { n: number });
  }
  if (type === "scene") {
    return number === null ? t("Scene") : `${t("Scene")}, ${t("Chapter {n}", { n: number })}`;
  }
  if ((type === "beat" || type === "plan") && number !== null) {
    return t("Beat {n}", { n: number });
  }
  const word = sourceWord(t, type);
  return NAMED[type] && rest ? `${word}: ${rest}` : word;
}

function sourceWord(t: Words, type: string): string {
  switch (type) {
    case "summary":
      return t("The story so far");
    case "npc":
      return t("Character");
    case "place":
      return t("Place");
    case "rule":
      return t("Rules");
    case "sheet":
      return t("Character sheet");
    case "vitals":
      return t("Hit points");
    case "roll":
      return t("Dice");
    case "recent":
      return t("Recent scene");
    case "premise":
      return t("Background");
    case "lore":
      return t("Lore");
    case "beat":
    case "plan":
      return t("Plan");
    case "secret":
      return t("Secret");
    case "faction":
      return t("Faction");
    case "outline":
      return t("Outline");
    default:
      return t("Fact");
  }
}
