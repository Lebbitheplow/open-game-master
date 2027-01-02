import type {
  AbilityScores,
  CharacterSheet,
  ClassEntry,
  CreateSheetInput,
  EquipmentItem,
  HitDice,
  HitDicePool,
  Persona,
  Proficiencies,
  SheetAttachment,
  SheetFeature,
  Spellcasting,
} from "@/lib/schemas/sheet";
import { XP_THRESHOLDS } from "@/lib/srd";
import { personaLine } from "@/lib/backgrounds/persona-logic";

// What the printed sheet reads of a character. The runtime CharacterSheet is
// structurally assignable to this, so the in-session dialog passes its `sheet`
// straight through; library characters go through libraryToPdfCharacter first.
// The player's private fields (hopes, openToAdvances and the like) are left
// out on purpose: a printed sheet goes round the table.
export type PdfCharacter = {
  name: string;
  race: string;
  raceLabel?: string;
  class: string;
  subclass: string;
  background: string;
  backgroundLabel?: string;
  alignment: string;
  level: number;
  xp: number;
  abilities: AbilityScores;
  maxHp: number;
  currentHp: number;
  tempHp: number;
  ac: number;
  speed: number;
  hitDice: HitDice;
  hitDicePools?: HitDicePool[] | null;
  classes: ClassEntry[];
  proficiencies: Proficiencies;
  equipment: EquipmentItem[];
  gold: number;
  // The coin under a gold piece; a sheet saved before it was kept has none.
  copper?: number;
  feats: string[];
  features: SheetFeature[];
  spellcasting: Spellcasting;
  portrait: SheetAttachment | null;
  notes: string;
  backstory: string;
  appearance?: string;
  persona?: Persona;
  // Trait, ideal, bond and flaw as one line ("" when none), or a companion's
  // own brief.
  personality: string;
  // What play has done to them. A character fresh from the library has none.
  campaignId?: string;
  conditions?: string[];
  exhaustion?: number;
  deathSaves?: CharacterSheet["deathSaves"];
  resources?: CharacterSheet["resources"];
  pets?: CharacterSheet["pets"];
};

// Library characters store a CreateSheetInput (no runtime currentHp/xp) plus a
// scalar level; fold those into the shape the builder expects.
export function libraryToPdfCharacter(character: {
  name: string;
  race: string;
  raceLabel?: string;
  class: string;
  subclass: string;
  background: string;
  backgroundLabel?: string;
  level: number;
  xp?: number;
  sheet: CreateSheetInput;
}): PdfCharacter {
  const s = character.sheet;
  const level = Math.max(1, Math.min(20, character.level));
  return {
    name: s.name || character.name,
    race: s.race || character.race,
    raceLabel: character.raceLabel,
    class: s.class || character.class,
    subclass: s.subclass || character.subclass,
    background: s.background || character.background,
    backgroundLabel: character.backgroundLabel,
    alignment: s.alignment,
    level,
    xp: character.xp ?? XP_THRESHOLDS[level - 1] ?? 0,
    abilities: s.abilities,
    maxHp: s.maxHp,
    currentHp: s.maxHp,
    tempHp: 0,
    ac: s.ac,
    speed: s.speed,
    hitDice: s.hitDice,
    hitDicePools: s.hitDicePools,
    classes: s.classes ?? [],
    proficiencies: s.proficiencies,
    equipment: s.equipment,
    gold: s.gold,
    copper: s.copper ?? 0,
    feats: s.feats,
    features: s.features,
    spellcasting: s.spellcasting,
    portrait: s.portrait,
    // A sheet saved before either was kept has neither.
    notes: s.notes ?? "",
    backstory: s.backstory ?? "",
    appearance: s.appearance,
    persona: s.persona,
    personality: personaLine(s.persona),
  };
}
