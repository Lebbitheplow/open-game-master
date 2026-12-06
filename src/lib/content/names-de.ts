// German names for the core options a first character meets (the twelve
// classes, the common peoples, a first wizard's spells and gear), by the key
// contentName tries for each table (names.ts). A German speaker's own
// choice of which names to carry: an entry it does not have reads as its
// English row, and pack and homebrew rows are never looked up here. It is
// installed with the German catalog (src/lib/i18n/de-catalog.ts and
// catalog-loader.ts), so no other language's pages carry it.
export const DE_NAMES_BY_TABLE: Record<string, Record<string, string>> = {
  classes: {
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
    "wizard": "Magier",
  },
  // A subrace is keyed both ways round: a row's slug says "elf-high", its
  // name "High Elf".
  species: {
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
    "rock-gnome": "Felsengnom",
  },
  backgrounds: {
    "acolyte": "Akolyth",
  },
  spells: {
    "detect-magic": "Magie entdecken",
    "magic-missile": "Magisches Geschoss",
    "shield": "Schild",
    "sleep": "Schlaf",
    "burning-hands": "Brennende Hände",
    "mage-armor": "Magierrüstung",
    "alarm": "Alarm",
    "ray-of-frost": "Kältestrahl",
    "light": "Licht",
    "mage-hand": "Magierhand",
  },
  gear: {
    "spellbook": "Zauberbuch",
    "holy symbol": "Heiliges Symbol",
    "vestments": "Priestergewand",
    "clothes common": "Einfache Kleidung",
    "5 sticks of incense": "5 Räucherstäbchen",
    "component pouch": "Materialkomponentenbeutel",
    "backpack": "Rucksack",
  },
  // The eighteen skills by their id, as the German print names them
  // (skillLabel in src/lib/srd/index.ts reads this table).
  skills: {
    "acrobatics": "Akrobatik",
    "animal_handling": "Mit Tieren umgehen",
    "arcana": "Arkane Kunde",
    "athletics": "Athletik",
    "deception": "Täuschen",
    "history": "Geschichte",
    "insight": "Motiv erkennen",
    "intimidation": "Einschüchtern",
    "investigation": "Nachforschungen",
    "medicine": "Heilkunde",
    "nature": "Naturkunde",
    "perception": "Wahrnehmung",
    "performance": "Auftreten",
    "persuasion": "Überzeugen",
    "religion": "Religion",
    "sleight_of_hand": "Fingerfertigkeit",
    "stealth": "Heimlichkeit",
    "survival": "Überlebenskunst",
  },
};
