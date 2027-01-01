// The shapes of the SRD data tables (skills, classes, races, backgrounds) the
// srd module loads from its JSON. Split from src/lib/srd/index.ts, which
// re-exports them; type-only, so any module may import them.

import type { Ability } from "@/lib/schemas/sheet";
import type { SpeciesVariantGroup } from "@/lib/content/species-variants";

export type SrdSkill = { id: string; name: string; description: string; fr?: string; ability: Ability };
export type SrdClass = {
  id: string;
  name: string;
  hitDie: 6 | 8 | 10 | 12;
  saves: Ability[];
  // "artificer" is a half caster that rounds up, so it needs its own table.
  casterType: "none" | "full" | "half" | "pact" | "artificer";
  spellAbility: "int" | "wis" | "cha" | null;
  armor: string[];
  weapons: string[];
  // Tool/kit proficiencies the class grants (thieves' tools, instruments).
  tools: string[];
  // Languages the class itself teaches: a druid learns Druidic, a rogue
  // Thieves' Cant. These are granted on top of the race's languages.
  languages?: string[];
  skillChoices: { count: number; from: string[] };
  // One line for the class picker, so a new player can tell a warlock from
  // a wizard before opening the full write-up.
  blurb?: string;
  // The class's job in a fight, in words a gamer knows (src/lib/srd/class-roles.ts),
  // and which of the core four it plays like ("Fighter + Cleric").
  roles?: string[];
  playsLike?: string;
};
export type SrdRace = {
  id: string;
  name: string;
  speed: number;
  size: string;
  asi: Partial<Record<Ability, number>>;
  // `amounts`: each pick's own amount, in order (a fairy's +2 then +1:
  // src/lib/srd/race-asi.ts).
  asiChoice?: { count: number; amount: number; amounts?: number[] };
  // The creature type, when it is not humanoid (a satyr's fey).
  type?: string;
  traits: string[];
  languages: string[];
  // Extra languages of the player's choice (SRD: human, half-elf, high elf).
  bonusLanguages?: number;
  // Structured grants behind the trait prose, so the builder can put them on
  // the sheet instead of leaving them as flavor text.
  skills?: string[];
  // The skills it picks among (the Orc's Primal Intuition); unset, any skill.
  skillChoice?: { count: number; from?: string[] };
  cantripChoice?: { list: string; count: number };
  tools?: string[];
  toolChoice?: { count: number; from: string[] };
  // Race-taught combat training on top of the class lists (mountain dwarf
  // armor, drow and wood elf weapons).
  armor?: string[];
  weapons?: string[];
  // Weapons the player names (a hobgoblin's two martial weapons), from the list.
  weaponChoice?: { count: number; from: string[] };
  // Skills or tools in any mix, of the player's choice (a gearforged human
  // chassis's Adaptable Acumen), and expertise in one skill held.
  trainingChoice?: { count: number };
  expertiseChoice?: number;
  // A pick among packages, each writing its own lines on the sheet (a
  // shifter's subtype: src/lib/content/species-variants.ts).
  variants?: SpeciesVariantGroup;
};
export type SrdBackground = {
  id: string;
  name: string;
  skills: string[];
  feature: string;
  tools?: string[];
  languages?: number;
  equipment?: string[];
  // One line for the picker, and what the named feature does.
  blurb?: string;
  featureDesc?: string;
};
