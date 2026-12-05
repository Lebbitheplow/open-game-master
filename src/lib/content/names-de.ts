// Display names for common German core options. A missing entry falls
// through to the source name; pack and homebrew identities are not keys here.
import type { FrNamesTable } from "./names";

export const DE_CORE_NAMES: Partial<Record<FrNamesTable, ReadonlyMap<string, string>>> = {
  classes: new Map(Object.entries({
    "barbarian": "Barbar",
    "bard": "Barde",
    "cleric": "Kleriker",
    "druid": "Druide",
    "fighter": "Kämpfer",
    "monk": "Mönch",
    "paladin": "Paladin",
    "ranger": "Waldläufer",
    "rogue": "Schurke",
    "sorcerer": "Zauberer",
    "warlock": "Hexenmeister",
    "wizard": "Magier"
  })),
  species: new Map(Object.entries({
    "dragonborn": "Drachenblütiger",
    "half-elf": "Halbelf",
    "half-orc": "Halbork",
    "elf-high": "Hochelf",
    "high-elf": "Hochelf",
    "elf-wood": "Waldelf",
    "wood-elf": "Waldelf",
    "dwarf-hill": "Hügelzwerg",
    "hill-dwarf": "Hügelzwerg",
    "dwarf-mountain": "Gebirgszwerg",
    "mountain-dwarf": "Gebirgszwerg",
    "human": "Mensch",
    "halfling-lightfoot": "Leichtfuß-Halbling",
    "lightfoot-halfling": "Leichtfuß-Halbling",
    "gnome-rock": "Felsengnom",
    "rock-gnome": "Felsengnom"
  })),
  backgrounds: new Map(Object.entries({
    "acolyte": "Akolyth"
  })),
  spells: new Map(Object.entries({
    "detect-magic": "Magie entdecken",
    "magic-missile": "Magisches Geschoss",
    "shield": "Schild",
    "sleep": "Schlaf",
    "burning-hands": "Brennende Hände",
    "mage-armor": "Magierrüstung",
    "alarm": "Alarm",
    "ray-of-frost": "Kältestrahl",
    "light": "Licht",
    "mage-hand": "Magierhand"
  })),
  gear: new Map(Object.entries({
    "spellbook": "Zauberbuch",
    "holy symbol": "Heiliges Symbol",
    "vestments": "Priestergewand",
    "clothes common": "Einfache Kleidung",
    "5 sticks of incense": "5 Räucherstäbchen",
    "component pouch": "Materialkomponentenbeutel",
    "backpack": "Rucksack"
  })),
};
