import type { AbilityScores, CharacterSheet } from "@/lib/schemas/sheet";
import type { StoryArc } from "@/lib/dm/arc-logic";
import type { CreatureType } from "@/lib/bestiary/creature-type";
import { textKey } from "@/lib/language/text-logic";
import { isArmorProficient, matchArmor } from "@/lib/srd/armor";
import { magicItemBonus } from "@/lib/srd/item-row";
import { isMagicItem, magicItemNamed, mayAttune } from "@/lib/srd/magic-items";
import type { PricedRarity } from "@/lib/srd/magic-item-value";
import { hoardItemCount, treasureGoldRoll, treasureTierForCr, type TreasureTier } from "@/lib/srd/treasure";
import { isWeaponProficient, matchWeapon } from "@/lib/srd/weapons";

// What the server leaves for a party to find: which magic items, and for
// whom. Pure, so scripts/test-enforce-treasure.mjs tries it without a database.
//
// Sixteen chapters and two bosses left four heroes of level 10 with a hundred
// gold each and not one magic item (arc run 2026-12-28, #39): roll_treasure
// was the storyteller's to call, and it never was. So the server leaves it, by
// the tiers roll_treasure pays (src/lib/srd/treasure.ts), and the storyteller
// tells it: pocket coin on the foes of a won fight, and one hoard an act, by
// its boss or, failing one, as the act closes.

// ---- the magic items ----

// Who an item is for. "any" suits everybody; the others are read off the
// sheet (suits). Whether its text lets the hero attune is asked beside it.
type For = "any" | "caster" | "fighter" | "archer" | "unarmored" | "weak" | "dim" | "frail" | "stealthy";
type Wonder = { name: string; rarity: PricedRarity; for: For };

// Lasting items of SRD 5.1 the engine runs by name (src/lib/srd/magic-items.ts),
// each useful to whoever it is for at any table: none cursed, none a wish, no
// deck, and no legendary one, which is the story's own to place.
export const WONDERS: readonly Wonder[] = [
  { name: "Cloak of Protection", rarity: "uncommon", for: "any" },
  { name: "Boots of Striding and Springing", rarity: "uncommon", for: "any" },
  { name: "Winged Boots", rarity: "uncommon", for: "any" },
  { name: "Slippers of Spider Climbing", rarity: "uncommon", for: "any" },
  { name: "Stone of Good Luck (Luckstone)", rarity: "uncommon", for: "any" },
  { name: "Eyes of the Eagle", rarity: "uncommon", for: "any" },
  { name: "Brooch of Shielding", rarity: "uncommon", for: "any" },
  { name: "Periapt of Wound Closure", rarity: "uncommon", for: "frail" },
  { name: "Boots of Elvenkind", rarity: "uncommon", for: "stealthy" },
  { name: "Cloak of Elvenkind", rarity: "uncommon", for: "stealthy" },
  { name: "Gauntlets of Ogre Power", rarity: "uncommon", for: "weak" },
  { name: "Headband of Intellect", rarity: "uncommon", for: "dim" },
  { name: "Bracers of Archery", rarity: "uncommon", for: "archer" },
  { name: "Gloves of Missile Snaring", rarity: "uncommon", for: "fighter" },
  { name: "Pearl of Power", rarity: "uncommon", for: "caster" },
  { name: "Wand of Magic Missiles", rarity: "uncommon", for: "caster" },
  { name: "Wand of Web", rarity: "uncommon", for: "caster" },
  { name: "Wand of the War Mage +1", rarity: "uncommon", for: "caster" },
  { name: "Ring of Protection", rarity: "rare", for: "any" },
  { name: "Cloak of Displacement", rarity: "rare", for: "any" },
  { name: "Boots of Speed", rarity: "rare", for: "any" },
  { name: "Ring of Evasion", rarity: "rare", for: "any" },
  { name: "Ring of Free Action", rarity: "rare", for: "any" },
  { name: "Cape of the Mountebank", rarity: "rare", for: "any" },
  { name: "Wings of Flying", rarity: "rare", for: "any" },
  { name: "Amulet of Health", rarity: "rare", for: "frail" },
  { name: "Belt of Dwarvenkind", rarity: "rare", for: "fighter" },
  { name: "Bracers of Defense", rarity: "rare", for: "unarmored" },
  { name: "Mantle of Spell Resistance", rarity: "rare", for: "any" },
  { name: "Necklace of Prayer Beads", rarity: "rare", for: "caster" },
  { name: "Ring of Spell Storing", rarity: "rare", for: "caster" },
  { name: "Staff of Healing", rarity: "rare", for: "caster" },
  { name: "Staff of the Woodlands", rarity: "rare", for: "caster" },
  { name: "Wand of Fireballs", rarity: "rare", for: "caster" },
  { name: "Wand of Lightning Bolts", rarity: "rare", for: "caster" },
  { name: "Wand of the War Mage +2", rarity: "rare", for: "caster" },
  { name: "Cloak of Arachnida", rarity: "very rare", for: "any" },
  { name: "Ring of Regeneration", rarity: "very rare", for: "any" },
  { name: "Robe of Stars", rarity: "very rare", for: "caster" },
  { name: "Staff of Fire", rarity: "very rare", for: "caster" },
  { name: "Staff of Frost", rarity: "very rare", for: "caster" },
  { name: "Staff of Power", rarity: "very rare", for: "caster" },
  { name: "Wand of the War Mage +3", rarity: "very rare", for: "caster" },
];

export type HoardHero = Pick<CharacterSheet, "id" | "name" | "level" | "abilities" | "equipment" | "proficiencies" | "spellcasting" | "class" | "classes" | "race" | "alignment" | "features">;

const best = (abilities: AbilityScores) => Math.max(abilities.str, abilities.dex);

// A hero whose spells are their strongest hand: the wand before the sword.
function castsFirst(hero: HoardHero): boolean {
  return Boolean(hero.spellcasting) && hero.abilities[hero.spellcasting!.ability] > best(hero.abilities);
}

// What Bracers of Archery help with (SRD 5.1): the two bows, no crossbow.
const BOWS: readonly string[] = ["Shortbow", "Longbow"];

function suits(who: For, hero: HoardHero): boolean {
  const gear = hero.equipment;
  switch (who) {
    case "any":
      return true;
    case "caster":
      return Boolean(hero.spellcasting);
    case "fighter":
      return !castsFirst(hero);
    case "archer":
      return gear.some((item) => BOWS.includes(matchWeapon(item)?.name ?? ""));
    case "unarmored":
      return !gear.some((item) => matchArmor(item) !== null);
    // An item that sets a score is for a hero who fights with it and has less.
    case "weak":
      return !castsFirst(hero) && hero.abilities.str >= 13 && hero.abilities.str < 19 && hero.abilities.str >= hero.abilities.dex;
    case "dim":
      return hero.spellcasting?.ability === "int" && hero.abilities.int < 19;
    case "frail":
      return hero.abilities.con <= 14;
    case "stealthy":
      return hero.proficiencies.skills.some((skill) => textKey(skill) === "stealth");
  }
}

// The hero's own arms and armor, made better: the weapon they fight with and
// the suit and shield they wear, one bonus up from what they carry. A bonus is
// a rarity (SRD 5.1): +1 to +3 on a weapon or shield is uncommon, rare and
// very rare; on armor +1 is rare and +2 very rare.
const STEP: Record<PricedRarity, number> = { common: 0, uncommon: 1, rare: 2, "very rare": 3 };

function betterArms(hero: HoardHero, rarity: PricedRarity): string[] {
  const held = hero.equipment.map((item) => ({ item, weapon: matchWeapon(item), armor: matchArmor(item) }));
  const plusOf = (name: string) => Math.max(0, ...held.filter(({ weapon, armor }) => (weapon ?? armor)?.name === name).map(({ item }) => magicItemBonus(item.name)));
  const names: string[] = [];
  const add = (name: string, plus: number) => {
    if (plus >= 1 && plus <= 3 && plusOf(name) < plus) {
      names.push(`${name} +${plus}`);
    }
  };
  if (!castsFirst(hero)) {
    // What is in hand first, else the first of their own weapons.
    const theirs = held.filter(({ weapon }) => weapon && isWeaponProficient(hero.proficiencies.weapons ?? [], weapon));
    const main = theirs.find(({ item }) => item.equipped) ?? theirs[0];
    if (main?.weapon) {
      add(main.weapon.name, STEP[rarity]);
    }
  }
  for (const { item, armor } of held) {
    if (armor && item.equipped !== false && isArmorProficient(hero.proficiencies.armor ?? [], armor)) {
      add(armor.name, armor.category === "shield" ? STEP[rarity] : STEP[rarity] - 1);
    }
  }
  return [...new Set(names)];
}

// The rarity a hoard of this tier holds: one in three is a step better than
// the tier's own.
const RARITIES: Record<TreasureTier, readonly [PricedRarity, PricedRarity]> = {
  1: ["uncommon", "uncommon"],
  2: ["uncommon", "rare"],
  3: ["rare", "very rare"],
  4: ["very rare", "very rare"],
};

export type Find = { characterId: string; item: string };

// The magic items one hoard holds, each for a hero it fits: whoever has the
// fewest comes first, nobody gets a second thing while another has none of the
// hoard, and nothing the party already carries turns up again.
export function hoardItems(heroes: readonly HoardHero[], tier: TreasureTier, random: () => number = Math.random): Find[] {
  if (!heroes.length) {
    return [];
  }
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const owned = new Set(heroes.flatMap((hero) => hero.equipment.map((item) => textKey(item.name))));
  const count = new Map(heroes.map((hero) => [hero.id, hero.equipment.filter((item) => isMagicItem(item) || magicItemBonus(item.name) > 0).length]));
  const waiting = heroes.map((hero) => ({ hero, order: random() })).sort((a, b) => count.get(a.hero.id)! - count.get(b.hero.id)! || a.order - b.order).map(({ hero }) => hero);
  // Half the party finds something, or as many as the tier's own table says.
  const wanted = Math.min(heroes.length, Math.max(hoardItemCount(tier), Math.ceil(heroes.length / 2)));
  const finds: Find[] = [];
  for (const hero of waiting) {
    if (finds.length >= wanted) {
      break;
    }
    const [usual, better] = RARITIES[tier];
    const first = random() < 1 / 3 ? better : usual;
    for (const rarity of new Set([first, usual, better])) {
      const arms = betterArms(hero, rarity);
      const wonders = WONDERS.filter((wonder) => {
        const def = magicItemNamed(wonder.name);
        return wonder.rarity === rarity && suits(wonder.for, hero) && def !== null && mayAttune(def, hero) && !owned.has(textKey(wonder.name));
      });
      // An item made for the hero's kind is twice as likely as one for anybody.
      const item = pick([...arms, ...arms, ...wonders.flatMap((wonder) => (wonder.for === "any" ? [wonder.name] : [wonder.name, wonder.name]))]);
      if (item) {
        owned.add(textKey(item));
        finds.push({ characterId: hero.id, item });
        break;
      }
    }
  }
  return finds;
}

// ---- the coin ----

// The tier the party's hoards are of, by its heroes' level: the same four
// bands the challenge ratings have.
export function partyTier(heroes: ReadonlyArray<{ level: number }>): TreasureTier {
  const level = heroes.reduce((sum, hero) => sum + hero.level, 0) / Math.max(1, heroes.length);
  return treasureTierForCr(Math.round(level));
}

// The gold in it, by the dice roll_treasure rolls. Thrown apart from the
// table's own dice: nobody at the table rolls for what lies in a chest, and a
// die a Game Master has set for the next roll is not spent on it.
export function hoardGold(tier: TreasureTier, individual: boolean, random: () => number = Math.random): number {
  const { dice, mult } = treasureGoldRoll(tier, individual);
  const [count, faces] = dice.split("d").map(Number);
  let total = 0;
  for (let die = 0; die < count; die += 1) {
    total += 1 + Math.floor(random() * faces);
  }
  return Math.round(total * mult);
}

// Creatures that carry a purse. A wolf, an ooze or a walking suit of armor
// has nothing in its pockets.
const HAS_POCKETS: ReadonlySet<CreatureType> = new Set(["humanoid", "giant", "dragon", "fiend", "fey", "undead"]);

export function carriesCoin(type: CreatureType): boolean {
  return HAS_POCKETS.has(type);
}

// ---- which hoard ----

export const actHoardKey = (sagaIndex: number, act: number) => `act:${sagaIndex}:${act}`;

// Whether one of these beaten foes is the boss the act in play builds toward,
// or the saga's last one in its last act. `isBoss` is the arc's own reading of
// a foe's name against a boss's (arc-logic.ts foeIsBoss).
export function actBossFell(arc: StoryArc, act: number, beaten: readonly string[], isBoss: (foe: string, boss: string) => boolean): boolean {
  const saga = arc.saga;
  if (!saga) {
    return false;
  }
  const last = Math.max(0, ...saga.sketches.map((sketch) => sketch.act)) === act;
  const names = [saga.sketches.find((sketch) => sketch.act === act)?.boss?.name, last ? saga.finaleBoss?.name : undefined].filter((name): name is string => Boolean(name));
  return names.some((boss) => beaten.some((foe) => isBoss(foe, boss)));
}
