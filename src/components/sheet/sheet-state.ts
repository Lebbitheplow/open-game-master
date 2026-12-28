// What a character sheet shows about the character's state, computed by the
// engine's own functions so the sheet dialog, the party panel and the party
// rail say what the rules engine holds:
//   - hit points against effectiveMaxHp (exhaustion 4 halves the maximum, an
//     Amulet of Health raises it), not the stored maxHp;
//   - speed as the move route counts it: armor and gear (speedFor), then the
//     conditions (effectiveSpeed), then exhaustion (exhaustionSpeed);
//   - the combat state kept beside the conditions: exhaustion with what each
//     level does, concentration, the death track, a readied action and its
//     trigger, Inspiration;
//   - every hit die pool of a multiclass character;
//   - resistances and immunities (pcResistances, pcImmunities);
//   - a magic item's charges, a pending attunement, a curse.
// Pure (no React, no database): scripts/test-hand-engine.mjs drives it.
import { cannotDoff } from "@/lib/srd/cursed-items";
import {
  describeExhaustion,
  effectiveMaxHp,
  effectiveSpeed,
  exhaustionSpeed,
  incapacitatedBy,
  pcImmunities,
  pcResistances,
} from "@/lib/dm/condition-logic";
import { attunementRefusal } from "@/lib/dm/usage-rules";
import type { HandsFull } from "@/lib/dm/gear-hands";
import type { CharacterSheet, EquipmentItem, SheetPet } from "@/lib/schemas/sheet";
import { effectiveAcFor, speedFor } from "@/lib/srd";
import { UNLIMITED_USES, resourceDef } from "@/lib/srd/class-resources";
import { resourceGuidance } from "@/lib/srd/class-resources-fr";
import { translate, type Locale } from "@/lib/messages-logic";
import { chargeMax, chargeRuleOf, chargesLeft } from "@/lib/srd/item-charge-rules";
import { gearDefFor, gearDefOfRow } from "@/lib/srd/magic-gear";
import { matchMagicItem } from "@/lib/srd/magic-items";
import { oneOfKind, wearSlotOf, wornButIdle } from "@/lib/srd/wear-slots";
import { isWorn, matchArmor, wearingIsExplicit } from "@/lib/srd/armor";
import { isTack, rowIsOn } from "@/lib/srd/tack";
import { conditionNote, conditionNoteLine } from "@/lib/battlemap/condition-notes";
import { matchWeapon } from "@/lib/srd/weapons";
import { checkRidersOf } from "@/lib/srd/item-check-riders";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { magicItemBonus } from "@/lib/srd/item-row";
import { isSpellStorer, storedSpellsSummary } from "@/lib/srd/spell-storing";
import { pluralOf } from "@/lib/messages-logic";
import { hitDiceLeft, hitDicePoolsLeft } from "@/lib/srd/hit-dice-left";

// The caller's translator (home/types.ts agoLabel pattern): the sentences
// these views build follow the reader's language.
type Translator = (key: string, vars?: Record<string, string | number>) => string;

// ---- hit points ----

// The sentences these views build follow the reader's language: the caller's
// translator comes first (home/types.ts agoLabel pattern), so a test passes
// translate("en", ...) and the sheet passes its own useT().
export function maxHpView(t: Translator, sheet: CharacterSheet): { max: number; stored: number; note: string | null } {
  const max = effectiveMaxHp(sheet);
  const exhaustion = sheet.exhaustion ?? 0;
  const note =
    max === sheet.maxHp
      ? null
      : exhaustion >= 4 && max < sheet.maxHp
        ? t("Hit point maximum halved by exhaustion {level} ({stored} without it).", { level: exhaustion, stored: sheet.maxHp })
        : max > sheet.maxHp
          ? t("Raised by worn, attuned gear that sets Constitution ({stored} without it).", { stored: sheet.maxHp })
          : t("The rules put the maximum at {max} right now ({stored} on the sheet).", { max, stored: sheet.maxHp });
  return { max, stored: sheet.maxHp, note };
}

// ---- armor class ----

// The AC attacks meet, as the attack engine reads it (effectiveAcFor): a beast
// form's own AC with Barkskin's floor, Shield of Faith and Haste on it, and
// those riders on a pinned AC. The panel and the sheet showed the wolf's bare
// 13 under a Barkskin that held it at 16. (A curse laid with set_effect is
// the server's alone and shows in GAME STATE.)
export function acView(
  sheet: CharacterSheet,
  t: Translator = (key, vars) => translate("en", key, vars),
): { ac: number; note: string | null } {
  const ac = effectiveAcFor(sheet);
  const note = sheet.wildShape
    ? ac !== sheet.wildShape.beastAc
      ? t("The {form}'s armor class, {beastAc} before the spells on it; {name}'s own is {ac}.", { form: sheet.wildShape.form, beastAc: sheet.wildShape.beastAc, name: sheet.name, ac: sheet.ac })
      : t("The {form}'s armor class; {name}'s own is {ac}.", { form: sheet.wildShape.form, name: sheet.name, ac: sheet.ac })
    : ac !== sheet.ac
      ? t("Spells on them change it from {ac}.", { ac: sheet.ac })
      : null;
  return { ac, note };
}

// ---- speed ----

const ZEROING = ["grappled", "restrained", "incapacitated", "paralyzed", "stunned", "unconscious", "petrified"];

export function speedView(
  t: Translator,
  sheet: CharacterSheet,
  options: { encumbrance?: boolean } = {},
): { speed: number; base: number; notes: string[] } {
  const worn = speedFor(sheet, { encumbrance: options.encumbrance ?? false });
  const conditioned = effectiveSpeed(sheet.conditions, worn);
  const exhaustion = sheet.exhaustion ?? 0;
  const speed = exhaustionSpeed(exhaustion, conditioned);
  const notes: string[] = [];
  if (worn !== sheet.speed) {
    notes.push(t("Base {base} ft, {worn} ft with what they wear and carry.", { base: sheet.speed, worn }));
  }
  if (conditioned !== worn) {
    const zeroing = sheet.conditions.find((entry) => ZEROING.includes(entry.trim().toLowerCase()));
    notes.push(zeroing ? t("{condition}: speed 0.", { condition: zeroing }) : t("Effects on them change it to {speed} ft.", { speed: conditioned }));
  }
  if (speed !== conditioned) {
    notes.push(exhaustion >= 5 ? t("Exhaustion {level}: speed 0.", { level: exhaustion }) : t("Exhaustion {level}: speed halved.", { level: exhaustion }));
  }
  return { speed, base: sheet.speed, notes };
}

// ---- the state beside the conditions ----

export type StateTag = {
  id: "exhaustion" | "concentration" | "dying" | "stable" | "dead" | "readied" | "inspiration" | "incapacitated";
  label: string;
  tone: "harm" | "ward" | "bless" | "neutral";
  note: string;
};

export function stateTags(t: Translator, sheet: CharacterSheet): StateTag[] {
  const tp = pluralOf(t);
  const tags: StateTag[] = [];
  const saves = sheet.deathSaves;
  if (saves?.dead) {
    tags.push({ id: "dead", label: t("Dead"), tone: "harm", note: t("Only magic that raises the dead brings them back.") });
  } else if (saves && sheet.currentHp <= 0) {
    tags.push(
      saves.stable
        ? { id: "stable", label: t("Stable", { context: "sheet.state.stable" }), tone: "neutral", note: t("Unconscious at 0 hit points, no longer rolling death saves.") }
        : {
            id: "dying",
            label: t("Dying {successes}/{failures}", { successes: saves.successes, failures: saves.failures, context: "sheet.state.dying" }),
            tone: "harm",
            note: t("Death saves: {successes}, {failures}. Three successes stabilize, three failures kill.", {
              successes: tp("{count} success", "{count} successes", { count: saves.successes }),
              failures: tp("{count} failure", "{count} failures", { count: saves.failures }),
            }),
          },
    );
  }
  const stopped = incapacitatedBy(sheet.conditions);
  if (stopped && sheet.currentHp > 0) {
    tags.push({
      id: "incapacitated",
      label: t("Cannot act ({what})", { what: stopped }),
      tone: "harm",
      note: t("{name} can take no actions or reactions while this lasts.", { name: sheet.name }),
    });
  }
  const exhaustion = sheet.exhaustion ?? 0;
  if (exhaustion > 0) {
    tags.push({
      id: "exhaustion",
      label: t("Exhaustion {level}", { level: exhaustion }),
      tone: "harm",
      note: t("{summary}. A long rest lowers it by one.", { summary: describeExhaustion(exhaustion) }),
    });
  }
  if (sheet.concentratingOn) {
    tags.push({
      id: "concentration",
      label: t("Concentrating: {spell}", { spell: sheet.concentratingOn }),
      tone: "bless",
      note: t("Damage calls for a CON save (DC 10 or half the damage); another concentration spell, or falling unconscious, ends it."),
    });
  }
  const readied = sheet.conditions.find((entry) => entry.trim().toLowerCase() === "readied");
  if (readied) {
    const trigger = sheet.conditionMeta?.[readied]?.source;
    tags.push({
      id: "readied",
      label: t("Readied", { context: "sheet.state.readied" }),
      tone: "ward",
      note: trigger
        ? t("When {trigger}: the readied attack, with the reaction. It lapses when their next turn starts.", { trigger })
        : t("An action held for its trigger; it lapses when their next turn starts."),
    });
  }
  const inspiration = sheet.resources?.inspiration;
  if (inspiration && inspiration.used < inspiration.max) {
    tags.push({ id: "inspiration", label: t("Inspiration"), tone: "bless", note: t("Spend it for advantage on one attack, save or check.") });
  }
  return tags;
}

const enStateT = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);

// A condition's chip tail from its metadata: "until Kael's turn", "save
// ends (WIS 13)", "from Goblin 2", "3 rounds".
export function conditionDetail(
  sheet: CharacterSheet,
  condition: string,
  nameOf: (id: string) => string | null,
  t: (key: string, vars?: Record<string, string | number>) => string = enStateT,
): string {
  return conditionNoteLine(conditionNote(condition, sheet.conditionMeta?.[condition], nameOf, sheet.id, t));
}

// A familiar tucked into its pocket dimension (pet-pocket.ts) is out of reach
// of everything until summon_pet calls it back. The party panel listed it with
// its hit points like one at its owner's side, so the player reached for it.
export function petAwayNote(pet: Pick<SheetPet, "pocketed">): string | null {
  return pet.pocketed === true ? "In its pocket dimension" : null;
}

// The same for a pet's condition: its turn is its owner's (pet-conditions.ts).
export function petConditionDetail(owner: CharacterSheet, pet: SheetPet, condition: string, nameOf: (id: string) => string | null, t: typeof enStateT = enStateT): string {
  return conditionNoteLine(conditionNote(condition, pet.conditionMeta?.[condition], nameOf, owner.id, t));
}

// ---- hit dice ----

export type HitDiceRow = { label: string; die: string; left: number; total: number };

export function hitDiceRows(sheet: CharacterSheet): HitDiceRow[] {
  return (
    hitDicePoolsLeft(sheet)?.map(({ classId, die, left, total }) => ({ label: classId, die, left, total })) ?? [
      { label: sheet.class, die: sheet.hitDice.die, left: hitDiceLeft(sheet), total: sheet.hitDice.total },
    ]
  );
}

// "2/3d10 + 1/2d8" for a vital tile.
export function hitDiceLine(sheet: CharacterSheet): string {
  return hitDiceRows(sheet)
    .map((row) => `${row.left}/${row.total}${row.die}`)
    .join(" + ");
}

// ---- defenses ----

export function defensesView(sheet: CharacterSheet): { resist: string; immune: string } {
  return { resist: pcResistances(sheet), immune: pcImmunities(sheet) };
}

// ---- gear ----

export type ItemStatus = {
  // "4/7 charges", or null for an item with none.
  charges: string | null;
  // What a Ring of Spell Storing holds, in a line under its row.
  stored: string | null;
  // Asked to attune; the next short or long rest completes it.
  attuning: boolean;
  // Another item is ahead of it: attuning takes a short rest focused on one
  // item (src/lib/dm/rest-logic.ts settleAttuning).
  attunesLater: boolean;
  // A worn cursed suit that will not come off (src/lib/srd/cursed-items.ts).
  stuckOn: boolean;
  // Attuned and cursed: the wearer cannot end it.
  cursed: boolean;
  // The engine's refusal for pressing the attune toggle now, or null.
  attuneRefusal: string | null;
};

export function itemStatus(t: Translator, sheet: CharacterSheet, item: EquipmentItem): ItemStatus {
  const rule = chargeRuleOf(item);
  const charges = rule ? t("{left}/{max} charges", { left: chargesLeft(item, rule), max: chargeMax(rule) }) : null;
  // A workshop item's curse is its own block's (gearDefOfRow), never a
  // table row's: read by the table alone, a cursed homebrew ring had no badge.
  const stuckOn = cannotDoff(item, sheet.equipment);
  const cursed = stuckOn || Boolean(item.attuned && gearDefOfRow(item)?.cursed);
  const attunesLater = Boolean(item.attuning) && sheet.equipment.find((entry) => entry.attuning)?.name !== item.name;
  const refusal = attunementRefusal(sheet, { [item.name]: { attuned: !(item.attuned || item.attuning) } });
  const stored = isSpellStorer(item) ? storedSpellsSummary(item) : item.copiedSpells?.length ? t("Copies of {spells}", { spells: item.copiedSpells.join(", ") }) : null;
  return { charges, stored, attuning: Boolean(item.attuning), attunesLater, stuckOn, cursed, attuneRefusal: refusal };
}

// ---- counters ----

// How a counter reads on the sheet, by the engine's own table
// (src/lib/srd/class-resources.ts). A counter with no cap (Overchannel)
// counts uses since its rest; a passive one (Signature Spells, Overchannel)
// is spent by the cast itself, so the sheet offers no minus for it.
export type CounterView = { line: string; spendable: boolean; note: string | null };

export function counterView(t: Translator, id: string, pool: { max: number; used: number }, locale: Locale = "en"): CounterView {
  const tp = pluralOf(t);
  const def = resourceDef(id);
  const rest = def?.recharge === "short" ? t("a short or long rest") : t("a long rest");
  // The hover note reads the reader's words where the map carries them
  // (class-resources-fr.ts); the stored English def stays the engine's.
  const note = resourceGuidance(id, locale) ?? def?.guidance ?? null;
  if (pool.max >= UNLIMITED_USES) {
    return {
      line: pool.used ? tp("used {count} time since {rest}", "used {count} times since {rest}", { count: pool.used, rest }) : t("unused since {rest}", { rest }),
      spendable: false,
      note,
    };
  }
  return {
    line: `${pool.max - pool.used}/${pool.max}`,
    spendable: !def?.passive,
    note: def?.passive ? t("Spent by the server when it is used; back after {rest}.", { rest }) : null,
  };
}

// Flying, swimming and climbing speeds beside the walking one
// (SheetDerived.speeds: Stormborn, Wind Soul, a raging eagle, Avenging
// Angel, Winged Boots, Slippers of Spider Climbing...).
export function otherSpeedsLine(t: Translator, speeds: { fly?: number; swim?: number; climb?: number } | undefined): string[] {
  const out: string[] = [];
  if (speeds?.fly) out.push(t("Fly {n} ft", { n: speeds.fly }));
  if (speeds?.swim) out.push(t("Swim {n} ft", { n: speeds.swim }));
  if (speeds?.climb) out.push(t("Climb {n} ft", { n: speeds.climb }));
  return out;
}

// ---- worn or carried ----

// Whether a gear row offers the wear toggle: only where wearing or holding
// it is something the engines read (a place on the body in
// src/lib/srd/wear-slots.ts, issue 412; isWorn in src/lib/srd/armor.ts; the
// hands in src/lib/dm/cast-rules.ts). Armor or a shield, a weapon, a magic
// item whose effect or check rider works only while worn, and a staff, rod
// or wand held as a focus, known by the rows the sheet already loads (under
// the item's SRD name when it has one) and its stored tags, never by the
// words of its name; a rope, an arrow or a key has nowhere to be worn. The
// item tag table stays on the server: it would double the sheet's share of
// the table page's first load for this one question.
const HELD_FOCI: readonly ItemTag[] = ["staff", "rod", "wand"];

export function isWornGear(item: Pick<EquipmentItem, "name" | "slug" | "srdName" | "tags" | "gear" | "identified">): boolean {
  // A saddle is put on too, on the mount (src/lib/srd/tack.ts).
  if (wearSlotOf(item) !== null || isTack(item)) {
    return true;
  }
  if (item.gear?.armor || item.gear?.weapon || matchArmor(item) || matchWeapon(item) || gearDefFor(item)?.base) {
    return true;
  }
  const listed = item.gear?.magic ? null : matchMagicItem(item);
  const magic = item.gear?.magic ?? listed;
  const riders = item.gear?.checks ? { carried: item.gear.magic?.carried === true } : checkRidersOf(item);
  if ((magic && !magic.carried && !listed?.noWear) || (riders && !riders.carried)) {
    return true;
  }
  const tags = item.identified === false ? [] : (item.tags ?? item.gear?.tags ?? []);
  return tags.some((tag) => HELD_FOCI.includes(tag));
}

// Whether a row offers the attune toggle. Only an item that asks for
// attunement does; plain armor and "+1" gear work without one, and the
// server refuses the rest (srd/magic-items.ts attunementProblem). One
// already attuned keeps the control so it can end.
export function isAttunable(item: Pick<EquipmentItem, "name" | "slug" | "srdName" | "attuned" | "gear">): boolean {
  return Boolean(item.attuned) || Boolean(item.gear?.magic?.requiresAttunement) || Boolean(matchMagicItem(item)?.requiresAttunement);
}

// Where a weapon is, in the words the Hand's cards, its More sheet, its
// weapon picker and the sheet's own toggle all use (HandCard.wield).
export const WIELD_LABEL: Record<"in-hand" | "stowed", string> = { "in-hand": "In hand", stowed: "Packed" };

// The usage route's answer for full hands (src/lib/dm/gear-hands.ts
// HandsFull), read off a response: null for an older server's answer, which
// carries none, and for anything that is not its shape.
export function handsFullOf(value: unknown): HandsFull | null {
  const told = value as Partial<HandsFull> | null | undefined;
  const names = (list: unknown): list is string[] => Array.isArray(list) && list.every((name) => typeof name === "string");
  if (!told || typeof told.item !== "string" || !names(told.holding) || !Array.isArray(told.swaps) || !told.swaps.every(names)) {
    return null;
  }
  return { item: told.item, holding: told.holding, swaps: told.swaps };
}

// A fight's full-hands refusal in the reader's language. The Hand's card
// already said it so (src/lib/battlemap/hand-gear.ts handsFullReason) while
// the sheet showed the route's English to a French reader. Matched exactly,
// as there: a sentence this has not met keeps the engine's words.
export function handsFullWords(t: Translator, said: string, who: string, hands: Pick<HandsFull, "item" | "holding">): string {
  const items = hands.holding.join(" and ");
  const what = hands.item;
  if (said === `${who}'s hands are full (${items}), so ${what} cannot be drawn yet. Dropping one is free; putting one away takes your object interaction this turn.`) {
    return t("{name}'s hands are full ({items}), so {what} cannot be drawn yet. Dropping one is free; putting one away takes your object interaction this turn.", { name: who, items, what });
  }
  return said;
}

// Whether a row is a weapon the hands hold, by the same table the attack
// reads (a homebrew block, the SRD by name).
export function isWeaponRow(item: EquipmentItem): boolean {
  return Boolean(item.gear?.weapon) || matchWeapon(item) !== null;
}

// Why a fight will not let a row go on or come off right now, or null while
// it may: body armor takes minutes, a shield the action on the character's
// own turn, a weapon and anything else worn the free object interaction on
// that turn (issue #424). The row's button and a drag onto the paperdoll ask
// the same question, so neither offers what the route refuses.
export type WearLock = "armor" | "shield" | "weapon" | "worn";

export function wearLock(item: EquipmentItem, when: { inCombat: boolean; myTurn: boolean }): WearLock | null {
  if (!when.inCombat) {
    return null;
  }
  const armor = matchArmor(item);
  if (armor && armor.category !== "shield") {
    return "armor";
  }
  if (when.myTurn) {
    return null;
  }
  return armor ? "shield" : isWeaponRow(item) ? "weapon" : "worn";
}

// The rows the sheet offers the wear toggle on: armor and shields, gear whose
// name declares a magic bonus, the magic items, anything with a place on the
// body (a Cloak of Elvenkind only the check riders know, a workshop cloak),
// so an item's place decides it as much as its magic does, and every weapon,
// so a player can say which is in hand before a fight (held-default.ts).
export function wearableGear(equipment: EquipmentItem[]): EquipmentItem[] {
  return equipment.filter(
    (item) =>
      isWeaponRow(item) ||
      matchArmor(item) !== null ||
      magicItemBonus(item.name) > 0 ||
      matchMagicItem(item) !== null ||
      Boolean(item.gear?.magic) ||
      wearSlotOf(item) !== null ||
      isTack(item),
  );
}

// A gear row as the sheet shows it: worn the armor engine's way, and, when
// it is worn but its place is full, the kind that is "one at a time". The
// suit and the shield that count are the ones the armor class counted.
export function gearWornState(
  item: EquipmentItem,
  equipment: EquipmentItem[],
  armor: { armorName: string | null; shieldName: string | null },
): { worn: boolean; idle: string | null } {
  const worn = rowIsOn(item, equipment);
  const slot = wearSlotOf(item);
  if (!worn || !slot) {
    return { worn, idle: null };
  }
  if (slot === "armor" || slot === "shield") {
    const counted = slot === "armor" ? armor.armorName : armor.shieldName;
    return { worn, idle: counted !== null && counted !== item.name ? oneOfKind(slot) : null };
  }
  const idle = wornButIdle(item, equipment);
  return { worn, idle: idle ? oneOfKind(idle) : null };
}

// Whether a change puts the row on: a wear press, or attuning on a sheet that
// says what it wears (the route wears an item it attunes there).
export function changeWears(item: EquipmentItem, equipment: EquipmentItem[], change: { equipped?: boolean; attuned?: boolean }): boolean {
  if (change.equipped !== undefined) {
    return change.equipped && !rowIsOn(item, equipment);
  }
  return change.attuned === true && wearingIsExplicit(equipment) && !isWorn(item, equipment);
}
