// What a spell of finding tells its caster, said with the cast. Pure.
//
// The cast answer of Detect Magic said only that the spell was cast, and a
// campaign's GM answered "what school is it?" with no school three times
// running, once by casting the spell again (arc run 2026-12-26, F12, F58).
// The magic a story puts in a place is the GM's own and is on no record, so
// the server cannot name its school; it can say what the spell gives, list
// what it does know to be magical with the school it has for each, and ask
// for the rest by name (SRD 5.1: Detect Magic, Identify, Detect Evil and
// Good, Detect Poison and Disease).

import { textKey } from "@/lib/language/text-logic";

export const SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"] as const;

type Finding = {
  // What the caster learns, and what the narration owes them.
  learns: string;
  // Whether the server lists the magic it knows of (Detect Magic).
  auras?: true;
  // Whether it lists the beings it knows of (Detect Evil and Good).
  beings?: true;
};

const FINDINGS: Record<string, Finding> = {
  "detect magic": {
    learns: `For as long as it lasts the caster senses magic within 30 feet, and with an action sees a faint aura around each creature or object in sight that bears magic and learns its school. Name the school of everything you tell as magical, in the narration: ${SCHOOLS.join(", ")}. A thing with no magic shows no aura; never leave an aura's school unsaid.`,
    auras: true,
  },
  identify: {
    learns:
      "The caster learns what one object touched does and how to use it, whether it needs attunement and how many charges it has, and which spells lie on it; of a creature touched, which spells affect it. Tell each of those plainly; reveal_item shows a carried item's true nature on its sheet.",
  },
  "detect evil and good": {
    learns:
      "For as long as it lasts the caster knows whether an aberration, celestial, elemental, fey, fiend or undead is within 30 feet, and where, and whether a place or object there is consecrated or desecrated. Say which kind each one is, or that there is none.",
    beings: true,
  },
  "detect poison and disease": {
    learns:
      "For as long as it lasts the caster senses poisons, poisonous creatures and diseases within 30 feet, where each is, and which kind of poison, creature or disease it is. Name the kind of each, or say that there is none.",
  },
};

export function findingOf(spell: string): Finding | null {
  return FINDINGS[textKey(spell)] ?? null;
}

// One thing the server knows to be magical, as the answer lists it.
export type KnownAura = { what: string; on: string; school: string | null };

export const AURAS_LISTED = 8;

export function auraLine(aura: KnownAura): string {
  return `${aura.what} (${aura.on}): ${aura.school ?? "no school on record, name one if it has any"}`;
}
