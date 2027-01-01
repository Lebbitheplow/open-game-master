import { matchGear } from "@/lib/srd/adventuring-gear";
import { textKey } from "@/lib/language/text-logic";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { matchArmor } from "@/lib/srd/armor";
import { matchWeapon } from "@/lib/srd/weapons";
import { ITEM_EN_BY_FR } from "@/lib/srd/item-names-fr";
import type { ToolError } from "@/lib/dm/tool-errors";
import { healsByEntry, healsOf, itemRow, itemTags, type TaggedItem } from "@/lib/srd/item-tags";
import { magicItemNamed, matchMagicItem } from "@/lib/srd/magic-items";
import { lineNamed, linesNamed, magicItemBonus, rowName, usedAsName, type RowItem } from "@/lib/srd/item-row";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { compositeGearNamed } from "@/lib/srd/magic-gear";
import { gearWeaponFor } from "@/lib/srd/gear-weapons";
import { isKeepsake } from "@/lib/srd/keepsakes";
import { misfitTags } from "@/lib/srd/item-tag-fit";

// Pure consumable knowledge for the use_item tool: healing potion tiers,
// generic consumable detection, and ammunition lookup. Database-free so
// scripts/test-item-logic.mjs imports it directly.

export type ConsumableEffect =
  | { kind: "healing"; expression: string }
  | { kind: "generic" };

// What using this item does. A workshop item heals what its entry says
// (a baker's loaf's 5); a healing potion gets the dice the SRD's Potions of
// Healing table gives its kind (src/lib/srd/item-tags.ts healsOf), a plain
// Potion of Healing's when it names none; everything else is a generic
// consumable (decrement only, model narrates the effect).
export function consumableEffect(item: TaggedItem): ConsumableEffect {
  const heals = healsOf(item);
  return heals ? { kind: "healing", expression: heals } : { kind: "generic" };
}

// The carried item a tool's name picks out (src/lib/srd/item-row.ts
// lineNamed): "Potion of Healing" finds the "Pozione di guarigione" the DM
// named by it, and "healing potion" finds neither.
export function findCarriedItem(equipment: EquipmentItem[], term: string): EquipmentItem | null {
  return equipment[lineNamed(equipment, term)] ?? null;
}

// Every carried item a use_item name picks out. More than one means the
// name is ambiguous (src/lib/dm/item-use.ts refuses to spend a charged item
// on a guess): two lines answer to "Potion of Healing" when both are one
// under names of their own.
export function carriedItemsMatching(equipment: EquipmentItem[], term: string): EquipmentItem[] {
  return linesNamed(equipment, term);
}

// Why use_item would not use this item up, or null when it is a
// consumable, by what the item is (src/lib/srd/item-tags.ts). Weapons are
// wielded through pc_attack, armor is worn, and a durable magic item keeps
// its place in the pack; ammunition and thrown weapons are spent by the
// attacks that use them, never here. So does every magic item the table
// holds that its tags do not call consumable: a Prayer Mat or an Ioun Stone
// has no durable word in its name, and use_item took one out of the pack as
// if drunk (its charges and its spells are item-use.ts's, asked before this).
//
// A workshop item is what its own entry's blocks say (its gear snapshot,
// src/lib/homebrew/item-data.ts): no SRD table names a "Moonsilver Dagger",
// so asked only by the tables, use_item threw a homebrew sword, suit or
// wand away as if drunk.
const USED_UP: readonly ItemTag[] = ["potion", "healing_potion", "scroll"];

export function itemUseProblem(item: TaggedItem & { attuned?: boolean }): ToolError | null {
  const tags = itemTags(item);
  const own = item.identified === false ? undefined : item.gear;
  // A background's keepsake (the Entertainer's favor of an admirer) is in no
  // table, and a name no table knows was spent like a potion: it is kept
  // (src/lib/srd/keepsakes.ts, issue 1480). Only here: a lucky charm bought
  // at a market is still goods no list has, and the purchase asks what it is.
  if (!tags.length && isKeepsake(item.name)) {
    return { error: "it is a keepsake, kept and never used up, with no rules of its own. Narrate it without use_item.", retry: true };
  }
  if (tags.includes("kept")) {
    return { error: tags.includes("water")
      ? "a waterskin is drunk from and refilled, never used up; narrate the drink without use_item."
      // Said of every kept item (a Necklace of Adaptation as well as Prayer
      // Beads), so it names no one item's rule.
      : "it is kept, not consumed: it works while it is worn or carried, and a power it has comes back with time rather than being used up. Narrate its use without use_item.", retry: true };
  }
  // A dagger or a javelin is a weapon first: thrown, it is spent by the
  // attack; used here it would vanish for nothing. A potion or an oil the
  // weapon tables also name is the potion.
  if ((matchWeapon(item) || own?.weapon) && !tags.includes("potion") && !tags.includes("scroll")) {
    return { error: tags.includes("consumable")
      ? "it is a weapon; attacks with it go through pc_attack, which tracks thrown and ammunition use."
      : "it is a weapon; attacks with it go through pc_attack.", retry: true };
  }
  // A workshop item that heals, or does something else when used, is used
  // up by it: a loaf the author filed as food or as a magic item is still
  // eaten, a homebrew draught still drunk.
  // A potion is drunk and a scroll read whatever else the item is: every
  // workshop magic item carries a magic block, which alone reads as kept
  // below, so a homebrew magic potion or scroll was refused as a wand.
  if (tags.includes("consumable") || healsByEntry(item) || own?.whenUsed || USED_UP.some((tag) => tags.includes(tag))) {
    return null;
  }
  if (matchArmor(item) || own?.armor) {
    return { error: "it is armor, worn rather than used up.", retry: true };
  }
  const magic = item.identified === false ? null : (matchMagicItem(item) ?? (own?.magic as { requiresAttunement?: boolean } | undefined) ?? null);
  // SRD 5.1, Attunement: without it a creature gains only an item's
  // nonmagical benefits.
  if (magic?.requiresAttunement && !item.attuned) {
    return { error: "it is kept, not consumed, and its magic works only for someone attuned to it, which takes a short rest with the item. Narrate the attempt without use_item.", refused: "rules" };
  }
  if (tags.includes("durable") || magic) {
    return { error: "it is kept, not consumed: a wand or staff spends charges on a cast, and worn items work while worn. Narrate its use without use_item.", retry: true };
  }
  return null;
}

// Plain gear that is used and stays what it was: a rope tied, a crowbar leant
// on, a drink from a waterskin, a keepsake shown. Nothing of the sheet changes
// by it, so there is nothing to refuse the storyteller either. A weapon, armor
// and a thing with magic in it have a tool or a rule of their own to be told.
export function usedAndKept(item: TaggedItem & { attuned?: boolean }): boolean {
  // A crowbar is a tool on the gear list as well as a club.
  const gear = matchGear(rowName(item));
  if (!itemUseProblem(item) || (matchWeapon(item) && !gear) || matchArmor(item) || matchMagicItem(item) || item.gear?.weapon || item.gear?.armor || item.gear?.magic) {
    return false;
  }
  const tags = itemTags(item);
  return Boolean(gear) || tags.includes("durable") || tags.includes("water") || isKeepsake(item.name);
}

// A flask thrown or splashed at a creature in a fight is an attack (SRD 5.1
// Adventuring Gear: "Make a ranged attack against a creature or object"),
// which pc_attack rolls, spending the flask whatever the roll and landing
// what the hit leaves (src/lib/srd/gear-weapons.ts). Sent to use_item, the
// flask and the action were spent and no attack was made, and the attack
// could not then be made: the action was gone (play-test 2026-11-07,
// alchemist's fire). use_item cannot tell a creature from anything else, so
// in a fight every flask goes to the tool that knows its target: pc_attack
// for a creature, take_action use_object for an object or oil poured on the
// ground (object-actions.ts objectAction spends it). Out of a fight there is
// no attack to roll, and use_item spends it as before.
// A workshop copy is thrown as the flask it runs as (item-row.ts usedAsName).
export function thrownFlaskProblem(user: string, carried: RowItem, inFight: boolean): ToolError | null {
  const item = carried.name;
  if (!inFight || !gearWeaponFor(usedAsName(carried))?.thrown) {
    return null;
  }
  return {
    error: `${item} thrown at a creature is an attack: call pc_attack with weapon "${item}" for ${user}, which rolls it and spends the flask. At an object, or oil poured on the ground: take_action use_object with item "${item}". use_item spent nothing.`,
    retry: true,
  };
}

// What a tool that puts an item in a pack tells the model, as a hit says it
// applied its damage: a model that grants it again leaves two, and one told
// only of the coin hands the item over or trades something in besides.
export function alreadyInPack(who: string, paid: boolean): string {
  return paid
    ? `The trade is done: the server put it in ${who}'s pack and took the coin, and nothing else changed hands. Do NOT call grant_item, modify_gold or handle_item for this trade.`
    : `The server already put it in ${who}'s pack. Do NOT call grant_item for it.`;
}

// An item a character does not carry. A name the table's rules know (isTableGearName)
// is the game saying no; a name nobody knows is the call's to fix, from what
// they do carry.
export function notCarried(who: string, carried: string[], name: string, known: boolean): ToolError {
  return known
    ? { error: `${who} does not carry "${name}".`, refused: "rules" }
    : {
        error: `${who} carries nothing called "${name}", and no item by that name is known. ${
          carried.length ? `They carry: ${carried.join(", ")}.` : "They carry nothing."
        } Send the one meant, by the name on the sheet.`,
        retry: true,
      };
}

// A grant whose item is only money: the purse holds coin, never the pack.
// Qwen3.6-35B, sent back for "Vex gains Gold coins", granted
// {"item":"3 Goldmünzen","srdName":"Goldmünze"} (play-test 2026-12-19), and
// the refusal named only the srdName, so a retry without it would have put
// "3 Goldmünzen" in the pack and none in the purse. A name that is only a
// count and coin in English, German, French or Spanish is refused toward
// modify_gold. A coin with a name of its own ("Lucky Coin", "Ancient gold
// coin (keepsake)") is a thing and stays one: only counting words, and the
// plain words money is found under ("ein paar alte Münzen", play-test
// 2026-12-19), may stand before the coin.
const COUNTING = String.raw`\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|some|several|few|handful|of|ein|eine|einen|einige|paar|handvoll|zwei|drei|vier|fünf|zehn|zwanzig|un|une|deux|trois|quatre|cinq|dix|vingt|quelques|des|poignée|uno|una|unos|unas|dos|tres|cuatro|cinco|diez|veinte|algunas|algunos|puñado|de`;
const AGED = String.raw`old|ancient|tarnished|loose|scattered|alte|alten|alter|altes|antike|antiken|lose|losen|verstreute|verstreuten|vieilles|anciennes|viejas|antiguas|sueltas`;
const CODES = "pp|gp|ep|sp|cp";
const ENGLISH = "gold|silver|copper|electrum|platinum";
const GERMAN = "gold|silber|kupfer|elektrum|platin";
const FRENCH = String.raw`(?:d['’]|de\s+)(?:or|argent|cuivre|[ée]lectrum|platine)`;
const SPANISH = String.raw`de\s+(?:oro|plata|cobre|electro|platino)`;
// The ways a name is money and nothing else. The first is the play-test's
// own; the other two are how a model writes an amount without a coin word,
// which were granted as things: "50 gold" and "15 Silber", "20gp" and
// "12 gp 30 sp".
const MONEY_NAMES = [
  new RegExp(
    String.raw`^(?:(?:${COUNTING}|${AGED})\s+){0,4}(?:(?:(?:${ENGLISH})\s+)?coins?|(?:${ENGLISH})\s+pieces?|${CODES}|(?:${GERMAN})stücke?n?|(?:${GERMAN})?münzen?|pièces?(?:\s+${FRENCH})?|pieces?\s+${FRENCH}|monedas?(?:\s+${SPANISH})?|piezas?\s+${SPANISH})$`,
    "iu",
  ),
  new RegExp(String.raw`^\d+\s*(?:${ENGLISH}|${GERMAN}|${SPANISH})$`, "iu"),
  // Two metals counted together: "copper and two silver pieces", "a handful of
  // copper and two silver" (arc run 2026-12-28, #65: granted as a thing).
  new RegExp(String.raw`^(?:(?:${COUNTING}|${AGED})\s+){0,4}(?:${ENGLISH})(?:\s+(?:coins?|pieces?))?(?:\s*(?:,|&|and)\s*(?:(?:${COUNTING}|${AGED})\s+){1,4}(?:${ENGLISH})(?:\s+(?:coins?|pieces?))?)+$`, "iu"),
  new RegExp(String.raw`^(?:\d+\s*(?:${CODES})(?:\s*(?:,|\+|&|and|und|et|y)\s*|\s+|$))+$`, "iu"),
];
// One coin under such a word, with no count, is a thing somebody found:
// "Ancient Coin", "Alte Münze", "Tarnished coin". Refused as money, a
// keepsake cost the turn a call to name again. Many of them are money
// still ("old coins", "alte Münzen").
const AGED_NAME = new RegExp(String.raw`^(?:(?:a|an|ein|eine|une|una)\s+)?(?:${AGED})\s`, "iu");
const MANY_COINS = /\d|(?:coins|pieces|stücken?|münzen|pièces|monedas|piezas)(?![\p{L}])/iu;

function isMoneyName(text: string): boolean {
  const name = text.trim();
  return MONEY_NAMES.some((money) => money.test(name)) && !(AGED_NAME.test(name) && !MANY_COINS.test(name));
}

export function coinGrantProblem(name: string, srdName: string | undefined, what: string): ToolError | null {
  const coin = [name, srdName ?? ""].find(isMoneyName);
  if (!coin) {
    return null;
  }
  return {
    error: `${what}: "${coin.trim()}" is money, which is kept in the purse, not the pack. Move it with modify_gold (delta in gp, or coins such as "+3 gp" or "+12 sp"), and send any other items in a grant_item of their own. If it is a keepsake rather than money, name what it is ("Ancient coin (keepsake)"). Nothing changed.`,
    retry: true,
  };
}

// The row a tool names an item by (srdName), as the lists spell it, or why
// it cannot. Only a whole name a list or table holds is taken (the row
// src/lib/srd/item-tags.ts itemRow finds, a magic item's own name, or a
// magic weapon or armor with its base as src/lib/srd/magic-gear.ts composes
// them), so a weapon goes by its table's name too ("Light Crossbow" as well
// as the book's "Crossbow, light", the setting gear's "Revolver"): a name no
// list holds ("Sword" is no Greatsword, "Weapon" no weapon) is asked again
// rather than stored to mean something else. A
// bonus is asked for in the item's name, the one place the engines read it
// (src/lib/srd/item-row.ts magicItemBonus): the row stored for "Longsword
// +1" would be the Longsword, and the +1 lost. A row the lists name with a
// bonus ("Weapon +1", which a bare "Weapon" finds) is a family of items,
// not one.
// `itemName`: the item's own name in the same call. A small model fills the
// field with it ("item":"Rusted Key","srdName":"Rusted Key", live table of
// 2026-12-12): where no list holds that name the field says nothing, and the
// item is the thing its name says, as if srdName had been left out. Refused,
// the key a hero had just been handed never reached their sheet.
export function srdNameFor(srdName: string | undefined, what: string, itemName?: string): { srdName?: string } | ToolError {
  const listed = srdName?.trim();
  if (!listed) {
    return {};
  }
  const bonus = magicItemBonus(listed);
  if (bonus) {
    return { error: `${what}: srdName "${listed}" carries a bonus, which belongs in name. Keep "+${bonus}" in name and send srdName as the item without it ("Longsword" for a +1 longsword). Nothing changed.`, retry: true };
  }
  const canonical = ITEM_EN_BY_FR[textKey(listed)] ?? listed;
  const row = compositeGearNamed(canonical)?.name ?? magicItemNamed(canonical)?.name ?? itemRow({ name: canonical })?.name;
  if (!row) {
    if (itemName && textKey(itemName) === textKey(listed)) {
      return {};
    }
    return { error: `${what}: no SRD or pack item is called "${listed}". Send srdName exactly as the item lists name it in English, or leave it out and name what it is in tags. Nothing changed.`, retry: true };
  }
  if (magicItemBonus(row)) {
    return { error: `${what}: srdName "${listed}" is the lists' "${row}", a family of +1 to +3 items rather than one item. Send srdName as the item it is ("Longsword" for a +1 longsword) with the bonus in name, or leave it out and name what it is in tags. Nothing changed.`, retry: true };
  }
  return { srdName: row };
}

// What a tool says a granted item is: the tags it sent, else a spell scroll
// when it names a spell for a thing no row knows.
export function sentItemTags(item: Pick<TaggedItem, "name" | "srdName">, tags: ItemTag[] | undefined, spell: string | undefined): ItemTag[] | undefined {
  return tags ?? (spell?.trim() && !itemRow(item) ? ["consumable", "scroll"] : undefined);
}

// The tags an item is stored with, of those the model sent, and the ones left
// off because they do not fit the thing its name says it is
// (src/lib/srd/item-tag-fit.ts): a coil of tarred rope sent as a "rod", the
// listed tag nearest the word the model could not write. The AI's calls
// only: a person at the console picks a tag from the list on purpose.
export function fittingTags(item: Pick<TaggedItem, "name" | "srdName">, tags: ItemTag[] | undefined, ai: boolean): { tags: ItemTag[] | undefined; leftOff: ItemTag[] } {
  const leftOff = ai && tags?.length ? misfitTags(item.srdName ? [item.name, item.srdName] : [item.name], tags) : [];
  return leftOff.length ? { tags: tags?.filter((tag) => !leftOff.includes(tag)), leftOff } : { tags, leftOff };
}

// What the tool's answer says of tags left off, so the model knows what the
// item was stored as and how to say it is that kind after all.
export function leftOffNote(name: string, leftOff: readonly ItemTag[]): string {
  const tags = leftOff.map((tag) => `"${tag}"`).join(", ");
  return `Stored without the tag ${tags}: nothing called "${name}" is one in any item list. If it truly is, say so in its name.`;
}

// What a grant's answer says of an item taken as a plain story thing because
// the call said nothing of what it is. It used to be refused until the call
// came again with srdName or tags, and a small model sent the same call back
// each time: a signet ring, a journal, a letter and the brass anchor a whole
// act turned on were each told as found and reached no pack (arc run
// 2026-12-26, F53, F114, F119, F170).
export const PLAIN_ITEM_NOTE =
  "Kept as a story item with no rules of its own. If it is more (a potion, a scroll, a light, food, ammunition, a focus), say which with reveal_item: srdName or tags.";
