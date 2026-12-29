import type { HomebrewKind } from "@/lib/schemas/homebrew";

// What the homebrew panel shows of an entry, and the words it uses for the
// kinds. Monsters are a kind too, but they have the bestiary; this system
// is the other seven.

export type HomebrewEntryView = {
  id: string;
  kind: HomebrewKind;
  name: string;
  data: Record<string, unknown>;
  updatedAt: string;
  // Who saved it last, in a shared workshop (src/lib/db/workshop-coauthors.ts).
  updatedBy?: string;
  updatedByName?: string;
};

export const HOMEBREW_EDITOR_KINDS = [
  "item",
  "spell",
  "feat",
  "background",
  "race",
  "class",
  "archetype",
  "hazard",
  "option_pool",
  "enhancement",
  "language",
] as const satisfies ReadonlyArray<HomebrewKind>;

export type EditorKind = (typeof HOMEBREW_EDITOR_KINDS)[number];

export const KIND_LABELS: Record<EditorKind, string> = {
  item: "Items",
  spell: "Spells",
  feat: "Feats",
  background: "Backgrounds",
  race: "Species",
  class: "Classes",
  archetype: "Subclasses",
  hazard: "Hazards",
  option_pool: "Option pools",
  enhancement: "Enhancements",
  language: "Languages",
};

export const KIND_SINGULAR: Record<EditorKind, string> = {
  item: "item",
  spell: "spell",
  feat: "feat",
  background: "background",
  race: "species",
  class: "class",
  archetype: "subclass",
  hazard: "hazard",
  option_pool: "option pool",
  enhancement: "enhancement",
  language: "language",
};

// One sentence per kind for the empty state, saying what the engine does
// with the thing rather than what the form asks for.
// The one-liner in the reader's language (homebrew.kind.*).
export function kindBlurbT(
  t: (key: string, vars?: Record<string, string | number>) => string,
  kind: EditorKind,
): string {
  return ({ "item": t("Weapons the attack roll reads, armour the AC engine wears, magic items whose effects apply while attuned."), "spell": t("Spells the cast tools resolve: the save, the damage and the condition come from the block, not from memory."), "feat": t("Feats the character builder offers beside the SRD ones."), "background": t("Backgrounds the builder offers, with the skills it grants."), "race": t("Species the builder offers, with their speed and ability bonuses."), "class": t("Classes the builder offers beside the SRD's: the hit die, saves, training and spellcasting the engines read, and features by level."), "archetype": t("Subclasses the builder offers under a class, with their features by level."), "hazard": t("Traps, poisons and diseases the hazard and afflict tools run by name: the save, the damage and what lingers come from the block."), "option_pool": t("Lists of options a class or subclass teaches a number of, as the warlock learns invocations: each option's uses and effects play at the table, and its prerequisites lock it until met."), "enhancement": t("Runes, enchantments, tattoos: laid on an item a character owns, or on the character, by downtime or by the GM, adding effects, weapon magic and actions."), "language": t("Languages of your own world: offered wherever a language is picked, and told to the GM in a line when one comes up at the table.") } as Record<string, string>)[kind] ?? String(kind);
}

// The SRD class ids a subclass can sit under, so the picker is a list rather
// than a text box that has to be spelled the way features.ts spells it.
export const CLASS_IDS = [
  "barbarian",
  "bard",
  "cleric",
  "druid",
  "fighter",
  "monk",
  "paladin",
  "ranger",
  "rogue",
  "sorcerer",
  "warlock",
  "wizard",
] as const;

export const SPELL_SCHOOLS = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
] as const;

export const DAMAGE_TYPES = [
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
] as const;
