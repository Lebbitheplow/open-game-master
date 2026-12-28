"use client";

import { useT } from "@/lib/locale";
import { abilityName } from "./lineage";

// A card's words with each ability code ("CON +2", "INT caster") printed as
// it is and spoken as the ability's name (backlog F11): the code is hidden
// from a screen reader and the name sits beside it for one only, so "CON +2"
// is heard as "Constitution +2". The name reads in the reader's language
// (sheet.ability.*); the abbreviation's title shows it to a pointer that
// rests on it.
const CODE = /\b(STR|DEX|CON|INT|WIS|CHA)\b/;
const ABILITY_KEYS: Record<string, string> = {
  STR: "Strength",
  DEX: "Dexterity",
  CON: "Constitution",
  INT: "Intelligence",
  WIS: "Wisdom",
  CHA: "Charisma",
};

export function AbilityText({ text }: { text: string }) {
  const t = useT();
  const parts = text.split(CODE);
  if (parts.length === 1) {
    return text === "All" && t.locale === "zh" ? t("All") : text;
  }
  return parts.map((part, index) => {
    if (index % 2 === 0) {
      return part;
    }
    const name = ABILITY_KEYS[part] ? t(ABILITY_KEYS[part]) : abilityName(part.toLowerCase());
    if (t.locale === "zh") return name;
    return (
      <abbr key={index} title={name} className="no-underline">
        <span aria-hidden="true">{part}</span>
        <span className="sr-only">{name}</span>
      </abbr>
    );
  });
}
