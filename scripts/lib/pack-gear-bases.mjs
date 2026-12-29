// The weapon or suit each magic item of another document than the SRD is built
// on, by the pack row's slug, where its name does not say ("Agile Armor",
// "Blade of Petals"; scripts/lib/name-base.mjs reads the ones that do). The
// pack's rows have a bare "weapon" or "armor" for a category, so worn or
// wielded such an item was nothing: Agile Armor gave no Armor Class at all, and
// a third of these weapons could not be swung (issue 1668).
//
// Vault of Magic's bases are the ones the publisher lists for each item, as
// Open5e's own version 2 data carries them; the Adventurer's Guide's are what
// each item's text calls it. The first is the one an item is built on when
// nothing says which, as the SRD's families have it (magic-item-riders.mjs
// WEAPON_DEFAULTS and ARMOR_DEFAULTS); an item with several may be named with any of them
// ("Agile Half Plate").
//
// Left out, because no base of ours is what its text describes: Ghost Barding
// (its Armor Class counts only against undead), the Cipher Sword (2d8), the
// Witch's Circle (a throwing ring), the Whirlwind Bolas, the Hidden Armament
// (any weapon), a straight razor, a broom, and the "+1, +2 or +3" families.
const SWORDS = ["Longsword", "Greatsword", "Rapier", "Scimitar", "Shortsword"];
const AXES = ["Battleaxe", "Greataxe", "Handaxe"];
const ANY_WEAPON = [
  "Longsword", "Battleaxe", "Blowgun", "Dagger", "Dart", "Glaive", "Greataxe", "Greatsword", "Halberd", "Hand Crossbow", "Handaxe", "Heavy Crossbow", "Javelin",
  "Lance", "Light Crossbow", "Longbow", "Morningstar", "Pike", "Rapier", "Scimitar", "Shortbow", "Shortsword", "Sickle", "Spear", "Trident", "War Pick", "Whip",
];
const MEDIUM = ["Chain Shirt", "Scale Mail", "Breastplate", "Half Plate"];
const HEAVY = ["Chain Mail", "Ring Mail", "Splint", "Plate"];
const METAL = [...HEAVY, ...MEDIUM];
const ANY_SUIT = ["Leather", "Padded", "Studded Leather", "Hide", ...MEDIUM, ...HEAVY];

export const PACK_BASES = {
  // ---- armor and shields ----
  "aegis-of-the-eternal-moon-a5e": ["Shield"],
  "agile-armor": [...METAL, "Hide"],
  "armor-of-cushioning": ["Padded"],
  "armor-of-spite": METAL,
  "armor-of-the-leaf": ["Leather", "Hide", "Padded", "Studded Leather"],
  "armor-of-the-ngobou": ["Hide"],
  "armor-of-warding": ANY_SUIT,
  "armored-corset-a5e": ["Breastplate"],
  "bloodprice-armor": ANY_SUIT,
  "brawn-armor": ["Hide"],
  "brazen-bulwark": ["Shield"],
  "celestial-aegis-a5e": ["Plate"],
  "chillblain-armor": METAL,
  "coat-of-padarn-beisrudd-a5e": ["Chain Shirt"],
  "crocodile-armor": ["Leather", "Hide"],
  "encouraging-armor": ANY_SUIT,
  "fellforged-armor": ["Plate"],
  fountmail: ["Plate"],
  "gorgon-scale": ["Scale Mail"],
  "grave-ward-armor": ANY_SUIT,
  "grim-escutcheon": ["Shield"],
  "hellfire-armor": METAL,
  "infernal-carapace-a5e": ["Plate"],
  larkmail: ["Chain Mail"],
  "living-juggernaut": ["Plate"],
  "mail-of-the-sword-master": ["Half Plate"],
  "mirrored-armor": ["Breastplate", "Half Plate", "Plate"],
  "molten-hellfire-armor": METAL,
  "muffled-armor": ["Chain Mail", "Padded", "Scale Mail", "Half Plate", "Ring Mail", "Splint", "Plate"],
  "primordial-scale": ["Scale Mail"],
  "retribution-armor": ["Breastplate"],
  "rust-monster-shell": ["Breastplate"],
  "sand-suit": ["Leather"],
  "serpents-scales": ["Scale Mail"],
  "sharkskin-vest": ["Leather"],
  "slick-cuirass": ["Leather"],
  spearbiter: ["Shield"],
  "swarmfoe-suit": ["Leather", "Hide"],
  "tailored-suit-of-armor-a5e": ["Leather"],
  "tarian-graddfeydd-ddraig": ["Shield"],
  "troll-skin-armor": ["Hide", "Leather"],
  "verses-of-vengeance": ["Shield"],
  "vestments-of-the-bleak-shinobi": ["Padded"],
  "void-touched-buckler": ["Shield"],
  "warlocks-aegis": ["Leather"],
  "white-ape-hide": ["Hide", "Leather"],
  "witch-hunters-armor": ANY_SUIT,

  // ---- weapons ----
  "akaasit-blade": ["Dagger"],
  "anchor-of-striking": ["War Pick"],
  "angurvadal-the-stream-of-anguish-a5e": ["Longsword"],
  "asi-a5e": ["Longsword"],
  "asps-kiss": ["Dagger"],
  "axe-of-chilling-fear-a5e": AXES,
  "axe-of-many-strikes": AXES,
  "axe-of-the-ancients": ["Handaxe"],
  "blackguards-blade": ["Shortsword", "Dagger"],
  "blade-of-petals": ["Shortsword"],
  "blade-of-the-dervish": ["Scimitar"],
  "blade-of-the-temple-guardian": ["Shortsword"],
  bloodbow: ["Longbow"],
  "bloodfuel-weapon": ANY_WEAPON,
  "bloodthirsty-weapon": ANY_WEAPON,
  "bludgeon-of-nightmares": ["Mace"],
  "bow-of-accuracy": ["Longbow", "Shortbow"],
  "bow-of-the-viper-a5e": ["Longbow", "Shortbow"],
  "buzzing-blade": [...SWORDS, ...AXES],
  "candied-axe": ["Battleaxe"],
  "chainbreaker-blade": SWORDS,
  "chieftains-axe": ["Battleaxe"],
  "consuming-rod": ["Mace"],
  "dawn-shard": [...SWORDS, "Dagger"],
  dirgeblade: ["Rapier"],
  "dirk-of-daring": ["Dagger"],
  "doorbreaker-a5e": ["Maul"],
  "dragonstooth-blade": ["Longsword"],
  "echo-force-a5e": ["Shortsword"],
  "emperors-blade-a5e": ["Longsword"],
  "entrenching-mattock": ["War Pick"],
  "excalibur-a5e": SWORDS,
  "exsanguinating-blade": ["Dagger"],
  "forgefire-hammer": ["Warhammer", "Maul"],
  "ghost-metal-axe-a5e": AXES,
  "glazed-blade": [...SWORDS, ...AXES],
  "golden-bolt": ["Heavy Crossbow"],
  "gram-the-sword-of-grief-a5e": ["Longsword"],
  "hammer-of-throwing": ["Light Hammer"],
  "harvest-a5e": ["Sickle"],
  "hexen-blade": ["Shortsword"],
  "humble-cudgel-of-temperance": ["Club"],
  iceblink: SWORDS,
  "impaling-weapon": ["Morningstar", "Lance", "Pike", "Rapier", "War Pick"],
  "knockabout-billet": ["Club"],
  "kyshaarths-fang": ["Dagger"],
  "labyrs-of-the-raging-bull": ["Battleaxe", "Greataxe"],
  "leaf-bladed-sword": SWORDS,
  lockbreaker: ["Dagger"],
  "long-fang-of-the-moon-a5e": ["Longsword"],
  "manticores-tail": ["Pike"],
  "masher-basher": ["Greatclub"],
  "mindblade-a5e": ["Dagger"],
  "mindrazor-a5e": ["Dagger"],
  "mjolnir-a5e": ["Warhammer"],
  momentblade: [...SWORDS, ...AXES],
  "moonsteel-weapon": ["Dagger", "Rapier"],
  "mordant-blade": ["Longsword", "Battleaxe", "Glaive", "Greataxe", "Greatsword", "Halberd", "Scimitar", "Shortsword", "Sickle", "Whip"],
  "mountain-hewer": ["Greataxe"],
  "mountaineers-crossbow": ["Light Crossbow", "Hand Crossbow", "Heavy Crossbow"],
  "mutineers-blade": ["Scimitar"],
  "ninefold-swarmdagger": ["Dagger"],
  "obsidian-butterfly-knife-a5e": ["Dagger"],
  "parasol-of-the-blade-a5e": ["Rapier"],
  "phidjetz-spinner": ["Dart"],
  "pick-of-ice-breaking": ["War Pick"],
  "pistol-of-the-umbral-court": ["Hand Crossbow"],
  "poison-strand": ["Whip"],
  "prospectors-pick-a5e": ["War Pick"],
  "rain-of-chaos": ["Longbow"],
  "ravagers-axe": ["Greataxe"],
  "reef-splitter": ["Warhammer"],
  "riverine-blade": ["Longsword"],
  "ruby-crusher": ["Greatclub"],
  "ruyi-jingu-bang-a5e": ["Quarterstaff"],
  "sacrificial-knife": ["Dagger"],
  "scourge-of-devotion": ["Flail"],
  "sea-witchs-blade": ["Shortsword"],
  "serpents-tooth": ["Spear"],
  "skofnung-a5e": ["Greatsword"],
  "skrivena-moc-whispering-blade-a5e": ["Longsword"],
  slimeblade: SWORDS,
  "slipshod-hammer": ["Light Hammer"],
  "sonic-staff-a5e": ["Quarterstaff"],
  "spectral-blade": ["Shortsword"],
  "standard-of-divinity": ["Halberd", "Glaive", "Lance", "Pike"],
  stinger: ["Dagger"],
  "stormheart-bow": ["Longbow", "Shortbow"],
  "survival-knife": ["Dagger"],
  "sweet-nature": ["Battleaxe"],
  "sword-of-fallen-saints": SWORDS,
  "sword-of-the-serpent-a5e": SWORDS,
  "sword-of-volsung": ["Longsword", "Greatsword"],
  "thirsting-scalpel": ["Dagger"],
  "thirsting-thorn": ["Shortsword"],
  tipstaff: ["Club"],
  "tyrfing-the-thrice-cursed-sword-of-tragedy-a5e": SWORDS,
  "umbral-chopper": ["Greataxe"],
  "valkyries-bite": ["Scimitar"],
  "vekeshi-blade-a5e": ["Longsword"],
  "vile-razor": ["Dagger"],
  "warpblade-a5e": ["Dagger"],
  "wolf-brush": ["Pike"],
};

// What their texts change of the base, where it is a number the engines read
// and the generator's own words do not find it.
export const PACK_RIDERS = {
  // "While wearing a suit of medium agile armor, the maximum Dexterity modifier
  // you can add to determine your Armor Class is 3, instead of 2. While wearing
  // a suit of heavy agile armor, the maximum ... is 1, instead of 0."
  "agile-armor": { armor: { dexCap: { medium: 3, heavy: 1 } } },
  // "the maximum Dexterity modifier you can add ... is 4, instead of 2"
  "mail-of-the-sword-master": { armor: { dexCap: { medium: 4 } } },
  // "you don't have disadvantage on Dexterity (Stealth) checks as a result of
  // wearing the armor"
  "muffled-armor": { armor: { noStealthPenalty: true } },
  // "considered light armor for the purposes of proficiency and imposes no
  // maximum Dexterity modifier"; its disadvantage is on Acrobatics, not Stealth.
  "armored-corset-a5e": { armor: { asLight: true } },
  // "While attuned to and wearing this armor ... Your AC increases by 2."
  "celestial-aegis-a5e": { armor: { bonus: 2 } },
  "infernal-carapace-a5e": { armor: { bonus: 2 } },
  // "your armor class equals 17 + Dexterity modifier (maximum 2)": a chain
  // shirt's 13 and 4 more.
  "coat-of-padarn-beisrudd-a5e": { armor: { bonus: 4 } },
  // "deals psychic damage instead of piercing damage", "a rapier that deals
  // radiant damage instead of piercing", "slashing damage instead of bludgeoning"
  "mindblade-a5e": { weapon: { damageType: "psychic" } },
  "parasol-of-the-blade-a5e": { weapon: { damageType: "radiant" } },
  "scourge-of-devotion": { weapon: { damageType: "slashing" } },
  // "This crossbow doesn't have the loading property"
  "golden-bolt": { weapon: { dropProperties: ["loading"] } },
  // "_+1 longsword_"
  "emperors-blade-a5e": { weapon: { bonus: 1 } },
};
