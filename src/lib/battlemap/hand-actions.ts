// The Hand's cards for a workshop feature's actions (src/lib/srd/
// feature-actions.ts): one card each, played as a spell card is, through the
// tool its block names (intent-logic.ts directCardCall), with the holder's
// own numbers, the turn its activation takes and what it costs. A reaction's
// card is dealt when its trigger comes (hand-react-triggers.ts), never on the
// holder's own turn with nothing to answer.
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { translate, type Locale } from "@/lib/messages-logic";
import { heldFeatureActions, type HeldAction } from "@/lib/srd/workshop-actions";
import { actionLevel, actionMech, actionStrike, rangeWords, type FeatureAction } from "@/lib/srd/feature-actions";
import { weaponSpellExtra } from "@/lib/srd/weapon-spell";
import { describeAction } from "@/lib/srd/feature-action-words";
import { actionPrice, actionPriceShort, type ActionPrice } from "@/lib/srd/action-cost";
import { heldActionNumbers } from "@/lib/srd";
import { textKey } from "@/lib/language/text-logic";
import { spellAttackLines } from "@/lib/battlemap/hand-attack-lines";
import { blastAreaFor } from "@/lib/battlemap/hand-area";
import { actionGlyph } from "@/lib/battlemap/ability-glyphs";
import { spellTargetWords } from "@/lib/battlemap/spell-glyph-logic";
import { spellShares } from "@/lib/battlemap/hand-spells";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { inFightOf } from "@/lib/battlemap/hand-counters";
import { SAVE_LABEL, costGate, gated, lowestSlot, primaryClass, slotLine, standingGate, type Gate, type HandCard, type HandCardType, type HandCost, type HandOptions, type HandTarget, type HandTurn } from "@/lib/battlemap/hand-core";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export const ACTION_CARD_PREFIX = "action:";

export function actionCost(action: FeatureAction): HandCost {
  return action.activation === "bonus" ? "bonus" : action.activation === "reaction" ? "reaction" : action.activation === "special" ? "free" : "action";
}

const withBonus = (dice: string, bonus: number | undefined) => (bonus ? `${dice}${bonus > 0 ? "+" : ""}${bonus}` : dice);

// What the card's foot says it spends, and the group it sits in: a feature's
// actions that share its uses share its group.
function priceLine(sheet: CharacterSheet, price: ActionPrice | { error: string }, t: T): { resource: string; pool?: string } {
  if ("error" in price) return { resource: "" };
  switch (price.kind) {
    case "none":
      return { resource: t("At will") };
    case "counter":
      return { resource: price.need > 1 ? t("{name} {left}/{max} · {need} a use", { name: price.name, left: price.left, max: price.max, need: price.need }) : t("Uses {left}/{max}", { left: price.left, max: price.max }), pool: price.id };
    case "charges":
      return { resource: price.max !== null ? t("Charges {left}/{max}", { left: price.left, max: price.max }) : t("Charges {left}", { left: price.left }) };
    case "slot": {
      const slot = lowestSlot(sheet, price.level);
      return { resource: slot ? slotLine(slot, t) : t("Level {level} · no slots", { level: price.level }) };
    }
  }
}

export function actionCard(sheet: CharacterSheet, turn: HandTurn, held: HeldAction, options: HandOptions = {}, t: T = enT, locale: Locale = "en"): HandCard {
  const { action } = held;
  const mech = actionMech(action);
  const numbers = heldActionNumbers(sheet, action.name) ?? {};
  const cost = actionCost(action);
  const level = actionLevel(action);
  const price = actionPrice(sheet, held);
  const slot = "kind" in price && price.kind === "slot" ? lowestSlot(sheet, price.level) : null;
  const heals = mech.resolution === "heal";
  const base = mech.dice?.base ?? null;
  const damage = base ? withBonus(base, heals ? numbers.healBonus : numbers.damageBonus) : null;
  const melee = mech.resolution === "attack" && mech.attack === "melee";
  const struck = mech.resolution === "attack" && numbers.attackBonus !== undefined ? spellAttackLines(sheet, numbers.attackBonus, melee, options.board?.attackAura, sheet.spellcasting?.ability) : null;
  const save = mech.resolution === "save" && mech.save && numbers.saveDc !== undefined ? { ability: SAVE_LABEL[mech.save] ?? mech.save.toUpperCase(), dc: numbers.saveDc } : null;
  const type: HandCardType = heals ? "mend" : mech.resolution === "buff" ? "ward" : mech.condition ? "control" : mech.resolution === "summon" || mech.resolution === "utility" ? "feature" : "spell";
  const target: HandTarget =
    heals || mech.resolution === "buff" || mech.resolution === "utility"
      ? action.target.kind === "self"
        ? "self"
        : "ally"
      : mech.resolution === "attack" || mech.resolution === "save" || mech.resolution === "auto"
        ? "enemy"
        : "none";
  const typed = damage && !heals && mech.damageType ? `${damage} ${damageTypeWord(mech.damageType, locale)}` : damage;
  const dice = heals
    ? damage ? t("heals {dice}", { dice: damage }) : t("heals")
    : save
      ? typed ? t("{dice}, {ability} save", { dice: typed, ability: save.ability }) : t("{ability} save DC {dc}", { ability: save.ability, dc: save.dc, context: "table.hand.spell.saveDc" })
      : typed ?? (mech.buff ? (mech.buff.tempHp?.dice ? t("{dice} temp hp", { dice: mech.buff.tempHp.dice }) : conditionWord(mech.buff.condition, t, locale)) : "");
  const roll = struck
    ? t("{bonus} to hit", { bonus: `${(struck.toHit ?? 0) >= 0 ? "+" : ""}${struck.toHit ?? 0}${struck.toHitDice ?? ""}` })
    : save
      ? t("DC {dc}{tail}", { dc: save.dc, tail: mech.halfOnSave ? t(", half on a save") : "" })
      : t("no roll", { context: "table.hand.roll.none" });
  const lines = describeAction(action, { numbers, t });
  const { resource, pool } = priceLine(sheet, price, t);
  const card: HandCard = {
    id: `${ACTION_CARD_PREFIX}${textKey(action.name).replace(/\s+/g, "-")}`,
    type,
    name: action.name,
    cost,
    range: action.range.kind === "self" ? t("Self", { context: "table.hand.range.self" }) : action.range.kind === "touch" ? t("Touch") : t("{feet} ft", { feet: action.range.feet }),
    dice,
    roll,
    rules: t("{feature}: {line}", { feature: held.source, line: lines.slice(3).join("; ") }),
    description: [...lines, t("From {feature}, a workshop creation.", { feature: held.source })].join("\n"),
    resource,
    ...(pool ? { pool } : {}),
    condition: mech.condition?.name ?? "",
    icon: { kind: "feature", key: held.source, family: `class-${primaryClass(sheet)}` },
    glyph: actionGlyph(action.steps),
    target,
    toHit: struck ? struck.toHit : null,
    ...(struck?.toHitDice ? { toHitDice: struck.toHitDice } : {}),
    ...(struck?.rollAdvantage ? { rollAdvantage: struck.rollAdvantage } : {}),
    damage: damage && struck?.onHit ? `${damage}${struck.onHit}` : damage,
    damageType: heals ? "healing" : mech.damageType ?? "",
    heals,
    save,
    melee,
    disabled: null,
    spent: false,
    compose: false,
    ...(level ? { level } : {}),
    intent:
      cost === "reaction"
        ? { card: "reaction", feature: action.name, spell: action.name, slotLevel: slot?.level ?? null }
        : { card: "spell", spell: action.name, slotLevel: slot?.level ?? null },
  };
  // Struck with the weapon in hand: deriveHand gives the card that weapon's
  // swing (hand-weapon-spell.ts), as pc_attack swings it.
  if (mech.weapon) card.castThrough = { reach: mech.weapon.reach, extra: weaponSpellExtra(mech.weapon, sheet.level), range: null };
  const strike = actionStrike(action);
  if (strike === "wielded" || strike === "natural") card.ridden = true;
  // An area laid on the board, as a spell's blast is (hand-area.ts).
  const area = blastAreaFor(action.name, { range: rangeWords(action.range) }, slot?.level ?? null, mech.damageType ?? "", mech);
  if (area) card.area = area;
  if (area?.pick === "none") card.target = "none";
  // Two or more creatures from one use, shared out in the Hand.
  const shared = area ? null : spellShares(mech, level, slot?.level ?? null, sheet.level);
  if (shared) card.shares = shared;
  const words = spellTargetWords(card, t);
  if (words) card.targetWords = words;
  const inFight = inFightOf(turn);
  const priceGate: Gate =
    "error" in price
      ? { reason: price.error, spent: true }
      : price.kind === "slot" && !slot
        ? { reason: t("{name} spends a spell slot of level {level} or higher, and none is left.", { name: action.name, level: price.level }), spent: true }
        : actionPriceShort(sheet, held, price)
          ? { reason: actionPriceShort(sheet, held, price)!.replace(/ Nothing was spent\.$/, ""), spent: true }
          : null;
  return gated(
    card,
    standingGate(sheet, turn, cost === "reaction" ? "reaction" : cost === "bonus" ? "bonus" : cost === "free" ? "free" : "action", t),
    priceGate,
    inFight && (action.activation === "minute" || action.activation === "hour") ? { reason: t("{name} takes longer than a turn: use it once the fight is over.", { name: action.name }), spent: false } : null,
    costGate(cost, turn, sheet, action.name, t),
  );
}

// Every action the character holds, but the reactions, which wait for their
// trigger (hand-react-triggers.ts actionReactionCards).
export function actionCards(sheet: CharacterSheet, turn: HandTurn, options: HandOptions = {}, t: T = enT, locale: Locale = "en"): HandCard[] {
  return heldFeatureActions(sheet)
    .filter((held) => held.action.activation !== "reaction")
    .map((held) => actionCard(sheet, turn, held, options, t, locale));
}
