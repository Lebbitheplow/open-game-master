import { textKey } from "../language/text-logic.ts";

// The SRD 5.1's own classes, subclasses, species and backgrounds, by the
// names other tools' files print them under, so an import can set a file's
// entry beside the one the builder already offers. A compendium file often
// carries the whole SRD beside its homebrew: those entries start unticked,
// so nothing is doubled unless the GM wants a copy of their own. Feats are
// matched by the engines' own feat names (review.ts). Pure.

type Kind = "class" | "archetype" | "race" | "background";

// The builder's name for each, then the other spellings files use.
const SRD_51: Record<Kind, Array<[string, ...string[]]>> = {
  class: [["Barbarian"], ["Bard"], ["Cleric"], ["Druid"], ["Fighter"], ["Monk"], ["Paladin"], ["Ranger"], ["Rogue"], ["Sorcerer"], ["Warlock"], ["Wizard"]],
  archetype: [
    ["Path of the Berserker", "Berserker"],
    ["College of Lore", "Lore"],
    ["Life Domain", "Life"],
    ["Circle of the Land", "Land"],
    ["Champion"],
    ["Way of the Open Hand", "Open Hand"],
    ["Oath of Devotion", "Devotion"],
    ["Hunter"],
    ["Thief"],
    ["Draconic Bloodline", "Draconic"],
    ["The Fiend", "Fiend"],
    ["School of Evocation", "Evocation", "Evoker"],
  ],
  race: [
    ["Dwarf (Hill)", "Hill Dwarf", "Dwarf, Hill", "Dwarf"],
    ["Elf (High)", "High Elf", "Elf, High", "Elf"],
    ["Halfling (Lightfoot)", "Lightfoot Halfling", "Halfling, Lightfoot", "Halfling"],
    ["Human"],
    ["Dragonborn"],
    ["Gnome (Rock)", "Rock Gnome", "Gnome, Rock", "Gnome"],
    ["Half-Elf", "Half Elf"],
    ["Half-Orc", "Half Orc"],
    ["Tiefling"],
  ],
  background: [["Acolyte"]],
};

const INDEX = new Map<string, string>(
  (Object.entries(SRD_51) as Array<[Kind, Array<[string, ...string[]]>]>).flatMap(([kind, rows]) => rows.flatMap((names) => names.map((name) => [`${kind}|${textKey(name)}`, names[0]] as [string, string]))),
);

// The builder's name for the SRD 5.1 entry a file's entry reprints, or null.
export function srdOptionNamed(kind: string, name: string): string | null {
  return INDEX.get(`${kind}|${textKey(name)}`) ?? null;
}
