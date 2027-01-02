// Spell and class-feature cards for the Hand (docs/visual-overhaul-plan.md
// 5.2): what a prepared spell or a limited-use feature costs, rolls and
// spends, read from the same tables the cast and use_resource tools read.
import { paidMoveAim } from "@/lib/battlemap/hand-paid-move";
import { counterPaidMove } from "@/lib/srd/paid-move-rows";
import { nameTables } from "@/lib/i18n/fr-tables";
import { cardMetamagic } from "@/lib/dm/mt-srd-metamagic-logic";
import { takesTheDead } from "@/lib/srd/dead-targets";
import { asTakenWillingly, unwillingChoiceFor, unwillingSaveFor } from "@/lib/srd/unwilling-saves";
import { BEST_EFFORT_NOTE, BEST_EFFORT_SHORT } from "@/lib/content/reading-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { signatureCounter } from "@/lib/dm/slotless-casts-logic";
import { pointsForCard } from "@/lib/dm/ar-ws-points-offer";
import { holdsCantripAttack } from "@/lib/dm/ar-ws-cantrip-attack";
import { deflectionCastProblem } from "@/lib/dm/ar-ws-deflection-mark";
import { translate, type Locale } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);
import { targetUnits } from "@/lib/dm/cast-materials";
import { bonusCastOf, castComponents, casterStateProblem, grantCastsFree, grantedCastOf, materialPlan, silenceRefusal, slotPlan, turnCharge } from "@/lib/dm/cast-rules";
import { castingAbilityMod, healAdditions, healModifier } from "@/lib/dm/heal-bonus";
import { spellAttackLines } from "@/lib/battlemap/hand-attack-lines";
import { freeCastResourceId, freeCastRestOf, heldFreeCastId, isFreeCastResource } from "@/lib/srd/feat-spells";
import { RACIAL_COUNTER_PREFIX } from "@/lib/srd/racial-grants";
import { breathChoices } from "@/lib/battlemap/mt-mr-hand";
import { grantUses, INVOCATION_COUNTER_PREFIX } from "@/lib/srd/granted-casts";
import { computeSheetDerived, spellAttackFor, spellSaveDcFor } from "@/lib/srd";
import { formulaMods } from "@/lib/srd/proficiency";
import { counterSpendCards, pickOption, playedAsSpendCard } from "@/lib/battlemap/hand-subclass";
import { authoredSpendFor, gateHolds } from "@/lib/srd/authored-effects";
import { nameChoice } from "@/lib/srd/feature-names";
import { affinityCastType } from "@/lib/srd/dragon-ancestor";
import { heldAtWill, rechargeOf, resourceLevel, type ResourceDef, resourceName, sheetResourceDef } from "@/lib/srd/class-resources";
import { resourceDisplayName, resourceGuidance } from "@/lib/srd/class-resources-fr";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { psionicOptions } from "@/lib/dm/option-costs";
import { ACTION_SURGED, WEAPON_HIT } from "@/lib/dm/action-budget";
import { AFTER_ROLL_COUNTERS } from "@/lib/dm/after-roll-logic";
import { BONUS_ATTACK_COUNTERS } from "@/lib/dm/feature-bonus-attacks";
import { HIT_ANSWER_COUNTERS } from "@/lib/dm/reaction-kinds";
import { reactionSpending, TRIGGERED_COUNTERS } from "@/lib/srd/trigger-table";
import { waitsForTrigger } from "@/lib/battlemap/hand-react-triggers";
import { isMeleeSpellAttack } from "@/lib/srd/melee-spell";
import { weaponSpellExtra } from "@/lib/srd/weapon-spell";
import { bundledSpellFacts, bundledSpellSchool, castingTimeFrom, rangeFrom, spellNamesOf, type CastingTime, type SpellRange } from "@/lib/srd/spell-facts";
import { aoeSpendFor } from "@/lib/srd/aoe-spend";
import { counterCost, counterGate, counterSaveDc, otherPrice } from "@/lib/srd/counter-rules";
import { inFightOf, polymorphChoice, wildShapeChoice } from "@/lib/battlemap/hand-counters";
import type { CombatRiders } from "@/lib/srd/feature-effects";
import { authoredSpellRow, castShares, parseSpellMech, spellMechFor, type SpellMech } from "@/lib/srd/spell-mechanics";
import { baseHealingDice, scaledSpellDice } from "@/lib/srd/spell-scaling";
import { mechSpellDamage } from "@/lib/srd/spell-dice";
import { bakedSpellDuration, bakedSpellMech } from "@/lib/content/baked-spells";
import { spellNames } from "@/lib/battlemap/hand-spell-names";
import { areaFor, blastAreaFor } from "@/lib/battlemap/hand-area";
import { spellGlyph, spellTargetWords, type SpellGlyph } from "@/lib/battlemap/spell-glyph-logic";
import { summonPick } from "@/lib/battlemap/hand-summon";
import {
  SAVE_LABEL,
  addFlat,
  budgetOf,
  costGate,
  feet,
  gated,
  lowestSlot,
  primaryClass,
  slotLine,
  standingGate,
  type Gate,
  type HandCard,
  type HandChoice,
  type HandCardType,
  type HandCost,
  type HandOptions,
  type HandShares,
  type HandTarget,
  type HandTurn,
  type SpellFact,
  failedSaveGate,
  rerollGate,
  type HandBoardFacts,
} from "@/lib/battlemap/hand-core";
import { splitDamageExpression } from "@/lib/dm/aoe-parts";
import { spellDamageRiders, type SpellDamageRiders } from "@/lib/srd/spell-damage-riders";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { StoredSpell } from "@/lib/srd/spell-storing";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { featureSpellReachFeet } from "@/lib/dm/ar-wbf-bard-casting-logic";
import { forPlayers, withoutFieldNotes } from "@/lib/language/player-text";
import { INFUSE_COUNTER, infusionPicks } from "@/lib/srd/infusion-picks";
import { countersSpentByActions } from "@/lib/srd/action-cost";
import { heldFeatureActions } from "@/lib/srd/workshop-actions";
import { conditionCantripsOnly, conditionMarksCreature } from "@/lib/srd/condition-effect-queries";

// ---- spells ----

// What a character can cast, by name; its own module so the board's token
// menu (hand-hud.ts) asks it without loading the card builders here.
export { spellNames };

export const ringCardName = (spell: string) => `Ring: ${spell}`;

// The bundled facts in the words a pack's row uses, so a table without the
// pack deals the same card the pack would (and the cast guard, which reads
// these facts, would accept).
function castingText(time: CastingTime): string {
  if (typeof time === "number") return `${time} minute${time === 1 ? "" : "s"}`;
  return time === "bonus" ? "1 bonus action" : time === "reaction" ? "1 reaction" : "1 action";
}

function rangeText(range: SpellRange): string {
  if (range.kind === "feet") return `${range.feet} feet`;
  if (range.kind === "self") return "Self";
  return range.kind === "unknown" ? "" : range.kind.replace(/^./, (c) => c.toUpperCase());
}

export function factFor(name: string, options: HandOptions): SpellFact | null {
  const fetched = options.spells?.[textKey(name)];
  if (fetched) return fetched;
  // No pack: the authored rows' prose, and the bundled facts' casting time,
  // range and concentration. Every spell used to read as one action here,
  // so Shield and Counterspell were dealt as actions and Misty Step's cost
  // rested on the cast guard alone.
  const row = authoredSpellRow(name);
  const facts = bundledSpellFacts(name);
  if (!row && !facts) return null;
  return {
    level: facts?.level ?? row?.level ?? 0,
    school: "",
    castingTime: facts ? castingText(facts.castingTime) : "1 action",
    range: facts ? rangeText(facts.range) : "",
    desc: row?.desc ?? "",
    higherLevel: row?.higher_level ?? "",
    concentration: facts?.concentration ?? Boolean(row?.concentration),
  };
}

const title = (word: string) => word.replace(/^./, (c) => c.toUpperCase());

// Bestow Curse's nine curses, in the words a player picks from. The values
// sent stay the engine's own ids; the labels are keyed.
const CURSE_KEYS: Record<string, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
  attacks: "Its attacks on you",
  will: "Its will",
  necrotic: "Necrotic wounds",
};

// A published spell's glyph by its name, for the cards built without a
// fact (a reaction spell, an attack a spell grants): the engine's own row,
// or the one baked from the SRD for a server with no pack.
export function namedSpellGlyph(name: string): SpellGlyph {
  return spellGlyph({ name, otherNames: spellNamesOf(name), mech: spellMechFor([name]) ?? bakedSpellMech(name) });
}

// The one pick a spell's row asks the caster to make, as the engine names it
// (src/lib/srd/spell-mech-types.ts): a condition's variants (Blindness/
// Deafness, Eyebite, Bestow Curse), a word's choices (Command), Heat Metal
// on worn armor, the condition a restoration ends, a buff's form
// (Enlarge/Reduce). The value is what cast_at_enemy's `condition` or
// cast_buff's `variant` reads (src/lib/dm/spell-riders.ts chosenCondition).
export function spellChoice(mech: SpellMech, t: T = enT): HandChoice | undefined {
  const condition = mech.condition;
  if (condition?.variants && condition.variants.length > 1) {
    return {
      arg: "condition",
      label: t("Choose"),
      options: condition.variants.map((variant) => {
        const inner = /\(([^)]+)\)$/.exec(variant)?.[1];
        return inner
          ? { value: inner, label: (CURSE_KEYS[inner] ? t(CURSE_KEYS[inner]) : title(inner)) }
          : { value: variant, label: title(variant) };
      }),
    };
  }
  if (condition?.choices && Object.keys(condition.choices).length) {
    return {
      arg: "condition",
      label: t("The word"),
      options: Object.entries(condition.choices).map(([word, adds]) => ({ value: word, label: title(word), note: adds.join(", ") })),
    };
  }
  if (mech.riders?.gripSave) {
    return {
      arg: "condition",
      label: t("The metal"),
      options: [
        { value: "", label: t("A held object") },
        { value: "armor", label: t("Worn armor") },
      ],
      fallback: "",
    };
  }
  if (mech.cures && !mech.cures.all && mech.cures.conditions.length > 1) {
    return {
      arg: "variant",
      label: t("Ends"),
      options: mech.cures.conditions.map((entry) => ({ value: entry, label: entry === "cursed" ? t("A curse") : title(entry) })),
    };
  }
  if (mech.buff?.variants && mech.buff.variants.length > 1) {
    return { arg: "variant", label: t("Choose"), options: mech.buff.variants.map((variant) => ({ value: variant, label: title(variant) })) };
  }
  return undefined;
}

// The cast guard's own reading of the casting time (spell-facts.ts
// castingTimeFrom): a homebrew spell whose time reads "Action" or "an action"
// was castable and had no card. Minutes and hours do not fit in a turn, so
// such a spell stays off the hand.
export function castingCost(castingTime: string): HandCost | null {
  const time = castingTimeFrom(castingTime);
  return typeof time === "number" ? null : time;
}

// How many darts, rays, beams or creatures one casting holds at this slot
// and caster level, when more than one (castShares, the count the cast
// tools hold the casting to).
export function spellShares(mech: SpellMech, spellLevel: number, slotLevel: number | null, casterLevel: number): HandShares | null {
  if (!mech.darts && !mech.attacks && !mech.targets) return null;
  const count = castShares(mech, { spellLevel, slotLevel, casterLevel });
  if (count < 2) return null;
  if (mech.darts) return { count, unit: "dart", stack: true };
  if (mech.attacks) return { count, unit: mech.attacks.byCasterLevel ? "beam" : "ray", stack: true };
  return { count, unit: "creature", stack: false };
}

// A spell cast out of a Ring of Spell Storing (hand-ring.ts): its own level and
// numbers, and the ring's gates in place of the caster's. `holds`: played now it
// only begins a casting held across turns, so it aims at nothing yet. `free`: that
// casting is done, and this card resolves it. `item`: any other item's card
// (hand-items.ts), which says what it spends, and costs what use_item charges
// whatever the spell's casting time.
export type StoredCard = {
  ring: string;
  entry: Pick<StoredSpell, "spell" | "level" | "saveDc" | "attackBonus" | "abilityMod">;
  holds: boolean;
  free: boolean;
  gates: Gate[];
  item?: { id: string; name: string; cost: HandCost; resource: string; note: string; selfOnly?: boolean };
  fromItem: NonNullable<HandCard["fromItem"]>;
};

// The dice a card shows, with what they deal. A spell of two damage types
// (Ice Storm: 2d8 bludgeoning and 4d6 cold) names each beside its own dice,
// split as the engine splits them (aoe-parts.ts): the whole sum used to read
// as its first type, so Ice Storm's card never said cold. Dice the engine
// would not split (a flat bonus on the end) name both types after the sum.
// The caster's own additions sit beside the type they deal (Elemental
// Affinity's Charisma beside Ice Storm's cold), as the cast tools land them.
// The type words are the reader's (damageTypeWord), the join the table's.
type CardBonus = Pick<SpellDamageRiders, "flat" | "flatSecond" | "dice" | "diceSecond">;
function typedDice(dice: string, mech: SpellMech, bonus: CardBonus | null | undefined, t: T, locale: Locale): string {
  const plus = (part: string, extra: string[], flat: number) => addFlat([part, ...extra].join("+"), flat);
  const word = (type: string) => damageTypeWord(type, locale);
  if (!mech.damageType) return dice;
  const second = mech.secondType;
  const parts = second ? splitDamageExpression(dice, second) : null;
  if (!parts || !second) {
    const all = plus(dice, [...(bonus?.dice ?? []), ...(bonus?.diceSecond ?? [])], (bonus?.flat ?? 0) + (bonus?.flatSecond ?? 0));
    return second ? `${all} ${word(mech.damageType)}${t(" and ", { context: "table.hand.join.and" })}${word(second)}` : `${all} ${word(mech.damageType)}`;
  }
  const [firstDice, secondDice] = parts;
  return `${plus(firstDice, bonus?.dice ?? [], bonus?.flat ?? 0)} ${word(mech.damageType)} + ${plus(secondDice, bonus?.diceSecond ?? [], bonus?.flatSecond ?? 0)} ${word(second)}`;
}

export function spellCard(sheet: CharacterSheet, turn: HandTurn, riders: CombatRiders, name: string, fact: SpellFact, options: HandOptions = {}, stored?: StoredCard, t: T = enT, locale: Locale = "en"): HandCard | null {
  const blasts = options.blasts !== false;
  const cost = stored?.item?.cost ?? castingCost(fact.castingTime) ?? (stored ? "action" : null);
  if (!cost) return null;
  // The mechanics row the engine reads; the prose is parsed only for what the
  // card shows when no row exists (its target, its save). With no pack there
  // is no prose, and the engine reads the answers baked from the SRD rows, so
  // the card does too (Shocking Grasp stays a melee spell attack).
  // A workshop spell's own block first, then the published row of the name
  // or of the spell it runs as: the order the cast tools read them in.
  const engine = fact.runsAs ?? name;
  const row = fact.mech ?? spellMechFor([name, ...(fact.runsAs ? [fact.runsAs] : [])]);
  const printed: SpellMech =
    row ??
    (fact.desc ? parseSpellMech({ desc: fact.desc, higherLevel: fact.higherLevel }) : bakedSpellMech(name)) ??
    { resolution: "utility" };
  // Levitate and Resilient Sphere, whose row is the save of the unwilling,
  // are drawn as a willing creature takes them, which makes none; aimed at a
  // foe the card shows the save (eitherSide below).
  const mech = asTakenWillingly(engine, printed) ?? printed;
  // Witch Bolt's beam while it holds: the card is its strike, with no slot and
  // no roll. Aimed anywhere else it is a new casting (src/lib/dm/intent-logic.ts).
  // A ring's card of that spell is always a new casting.
  const beam = !stored && mech.repeatDice && sheet.concentratingOn && textKey(sheet.concentratingOn) === textKey(name) ? mech.repeatDice : null;
  // Hunter's Mark or Hex once its creature has fallen: the card moves the mark,
  // the same casting still (src/lib/dm/mark-move.ts).
  const moving = !stored && Boolean(options.board?.markMoves?.includes(textKey(name)));
  // A spell the race gives, or a feat's free cast, is cast without a slot
  // while a use is left, as the cast guard spends it (issue #833): the card
  // shows those uses rather than a slot it would not spend. A ring's spell
  // spends neither.
  const free = stored || beam || moving || fact.level === 0 ? null : freeUseOf(sheet, name, fact.facts ?? bundledSpellFacts(name), t);
  const slot = !stored && fact.level > 0 && !beam && !moving && !free?.free ? lowestSlot(sheet, fact.level) : null;
  const slotLevel = stored?.entry.level ?? slot?.level;
  // The level the dice are rolled at: the ring's, the slot's, or the free
  // cast's own (Infernal Legacy's hellish rebuke at 2nd, 3d10).
  const castLevel = slotLevel ?? (free?.free ? free.castAt : undefined);
  const derived = computeSheetDerived(sheet);
  const scaled = scaledSpellDice({
    spellLevel: fact.level,
    desc: fact.desc,
    higherLevel: fact.higherLevel,
    casterLevel: sheet.level,
    slotLevel: castLevel,
  });
  // The dice the engine rolls (spellDamageFor reads the same rule): Web,
  // Entangle and Hypnotic Pattern deal none whatever their prose mentions.
  const rolled = mechSpellDamage({
    spell: name,
    mech: row,
    spellLevel: fact.level,
    casterLevel: sheet.level,
    slotLevel: castLevel,
    desc: fact.desc,
    higherLevel: fact.higherLevel,
  });
  let damage: string | null = beam ?? (mech.resolution === "heal" || mech.resolution === "buff" ? null : rolled?.dice ?? null);
  let heals = false;
  if (mech.resolution === "heal" && mech.healing) {
    // Healing that is a number (Heal's 70, +10 a slot level above), landed
    // as it stands, with no modifier and nothing a feature adds, as the heal
    // tool lands it (heal-spell.ts). The card read dice from the words only,
    // and showed none for a spell the DM gave a number.
    heals = true;
    damage = String(mech.healing.flat + (mech.healing.perSlotLevel ?? 0) * Math.max(0, (castLevel ?? fact.level) - fact.level));
  } else if (mech.resolution === "heal") {
    // upcastDamage reads a healing step too, so a higher slot heals more.
    const healing = scaled?.dice ?? baseHealingDice(fact.desc);
    heals = true;
    // The modifier and what the caster's features add, as the heal tool
    // rolls them (heal-bonus.ts): an item's spell heals with the modifier its
    // own DC implies, a ring's with its first caster's.
    const added = healAdditions(sheet, castLevel ?? fact.level, formulaMods(derived));
    const modifier = healModifier({
      dc: stored ? stored.entry.saveDc ?? null : spellSaveDcFor(sheet, name),
      proficiencyBonus: derived.proficiencyBonus,
      noModifier: mech.healNoModifier,
      abilityMod: stored ? (!stored.item ? stored.entry.abilityMod ?? 0 : undefined) : castingAbilityMod(sheet, name, derived.abilityMods),
    });
    damage = healing ? addFlat([healing, ...added.dice].join("+"), modifier + added.flat) : null;
  }
  // Agonizing Blast and its kin ride one named cantrip.
  const rider = riders.cantripAbilityRiders.find((entry) => textKey(entry.spell) === textKey(name));
  if (rider && damage) {
    damage = addFlat(damage, derived.abilityMods[rider.ability as keyof typeof derived.abilityMods] ?? 0);
  }
  const toHit = mech.resolution === "attack" && !beam ? (stored ? stored.entry.attackBonus ?? null : spellAttackFor(sheet, name)) : null;
  // The engine's own facts (casting time, components, material cost, range)
  // for the engine's own gates below.
  const facts = fact.facts ?? bundledSpellFacts(name);
  // A workshop spell's range when no bundled row gives one: its own words, so
  // "melee (touch)" on a 30-foot spell reads as a reach, as pc_attack reads it.
  const spellReach = facts?.range ?? rangeFrom(fact.range ?? "");
  const dc = mech.resolution === "save" && mech.save ? (stored ? stored.entry.saveDc ?? null : spellSaveDcFor(sheet, name)) : null;
  const save = dc !== null && mech.save ? { ability: SAVE_LABEL[mech.save] ?? mech.save.toUpperCase(), dc } : null;
  const type: HandCardType =
    mech.resolution === "heal" ? "mend" : mech.resolution === "buff" ? "ward" : mech.condition ? "control" : "spell";
  // A grant cast on its holder alone (Armor of Shadows, a duergar's
  // Enlarge/Reduce and Invisibility) offers no other target: cast_buff
  // refuses one (cast-buff.ts selfOnly).
  const grant = stored ? null : grantedCastOf(sheet, name, facts);
  // So does an item that casts on its wearer (Boots of Levitation).
  const selfOnly = grant?.selfOnly === true || stored?.item?.selfOnly === true;
  // An invocation's spell cast from a warlock slot once a long rest (Thief of
  // Five Fates' bane): the slot pays, and the card says the one use as well.
  const once = grant?.slot === "slot" ? grantUses(sheet.resources, grant) : null;
  const target: HandTarget =
    mech.resolution === "heal"
      ? "ally"
      : mech.resolution === "buff"
        ? // A mark (Hunter's Mark, Hex) is a condition its caster holds about
          // one enemy: "self" in the row says who carries it, not whom the
          // spell is cast on, and the card named the caster with no way to
          // pick the creature.
          conditionMarksCreature(mech.buff?.condition) ? "enemy" : mech.buff?.target === "self" || selfOnly ? "self" : "ally"
        : mech.resolution === "attack" || mech.resolution === "save" || mech.resolution === "auto"
          ? "enemy"
          : "none";
  // Empowered Evocation, Elemental Affinity, a subclass die: what the cast
  // tools add to the spell's damage (spell-damage-riders.ts), so the card says
  // what lands. It said only the spell's own dice.
  const bonus = damage && !heals && !beam && mech.damageType
    ? spellDamageRiders(sheet, { school: fact.school || bundledSpellSchool(name), damageType: mech.damageType, secondType: mech.secondType, level: fact.level, classes: facts?.classes?.map((entry) => textKey(entry)) })
    : null;
  // Rays each roll their own damage, and the bonus is one roll's
  // (cast-bonus.ts): the card shows a ray's dice and says the bonus beside them.
  const onOneRay = bonus && mech.attacks ? addFlat([...bonus.dice, ...bonus.diceSecond].join("+"), bonus.flat + bonus.flatSecond).replace(/^\+/, "") : "";
  const typed = damage ? typedDice(damage, mech, onOneRay ? null : bonus, t, locale) : "";
  if (damage && bonus && !onOneRay) {
    damage = addFlat([damage, ...bonus.dice, ...bonus.diceSecond].join("+"), bonus.flat + bonus.flatSecond);
  }
  // A spell attack carries what pc_attack adds to any attack its caster
  // makes (hand-attack-lines.ts): Bless's die on the roll, Hex's on the hit.
  const struck = toHit !== null ? spellAttackLines(sheet, toHit, isMeleeSpellAttack(engine, spellReach.kind, fact.mech?.attack, spellReach.kind === "feet" ? spellReach.feet : undefined), options.board?.attackAura, sheet.spellcasting?.ability) : null;
  if (struck?.onHit && damage) damage = `${damage}${struck.onHit}`;
  const dice = heals
    ? damage ? t("heals {dice}", { dice: damage }) : t("heals")
    : save
      ? typed ? t("{dice}, {ability} save", { dice: typed, ability: save.ability }) : t("{ability} save DC {dc}", { ability: save.ability, dc: save.dc, context: "table.hand.spell.saveDc" })
      : (typed && struck?.onHit ? t("{dice} {onHit}", { dice: typed, onHit: struck.onHit.replace(/^\+/, "+ ") }) : typed) ||
        (mech.buff
          ? // A buff with an aura that hurts (Spirit Guardians) names the
            // engine's dice beside it; the card itself aims at no enemy. The
            // effect reads in the reader's word, as a feature card's does.
            `${conditionWord(mech.buff.condition, t, locale, name)}${mech.resolution === "buff" && rolled ? `, ${typedDice(rolled.dice, mech, null, t, locale)}` : ""}`
          : "");
  const roll =
    struck
      ? t("{bonus} to hit", { bonus: `${(struck.toHit ?? 0) >= 0 ? "+" : ""}${struck.toHit ?? 0}${struck.toHitDice ?? ""}` })
      : save
        ? typed ? t("DC {dc}{tail}", { dc: save.dc, tail: mech.halfOnSave ? t(", half on a save") : "" }) : t("no attack")
        : t("no roll", { context: "table.hand.roll.none" });
  const notes: string[] = [...(struck?.notes ?? [])];
  if (beam) {
    notes.push(t("Beam connected: free at its target. Others: new casting, beam ends."));
  }
  if (moving) {
    notes.push(t("The marked creature is down: the mark moves to another for a bonus action."));
  }
  if (fact.concentration && sheet.concentratingOn && textKey(sheet.concentratingOn) !== textKey(name)) {
    notes.push(t("Ends your concentration on {spell}.", { spell: sheet.concentratingOn }));
  }
  // A note the model reads too: its tool directions are not the player's
  // (src/lib/language/player-text.ts). The player's part goes through t() so
  // a catalog can carry it; none does yet, so it reads in English until a
  // translation pass covers the spell notes (issue #1499).
  // A die that follows the target (Toll the Dead, issue 1539): the card is
  // drawn before a target is picked, so it shows the plain dice and says
  // what a hurt creature takes; the engine rolls the right one. So with the
  // dice it adds against some creatures (Rive, Divine Retribution).
  if (rolled?.wounded && damage && !beam) {
    notes.push(
      rolled.woundedAt === "half"
        ? t("{dice} against a creature below half its hit points.", { dice: rolled.wounded })
        : t("{dice} against a creature missing hit points.", { dice: rolled.wounded }),
    );
  }
  if (rolled?.bonus && damage && !beam) {
    const more = `${rolled.bonus.dice}${rolled.bonus.type ? ` ${damageTypeWord(rolled.bonus.type, locale)}` : ""}`;
    const kinds = [...rolled.bonus.types.map((type) => t(type.charAt(0).toUpperCase() + type.slice(1))), ...(rolled.bonus.water ? [t("creatures made mostly of water")] : [])];
    notes.push(rolled.bonus.foreign ? t("+{dice} against a creature not native to this plane.", { dice: more }) : t("+{dice} against: {kinds}.", { dice: more, kinds: kinds.join(", ") }));
  }
  if (mech.stormDice && damage) {
    notes.push(t("+{dice} when cast outdoors in a storm.", { dice: mech.stormDice }));
  }
  // A mark's note tells the storyteller to name the creature, which the card
  // has a chip for.
  const note = mech.note && !conditionMarksCreature(mech.buff?.condition) ? t(forPlayers(mech.note)) : "";
  if (note) notes.push(note);
  if (slot && slot.level > fact.level) notes.push(t("Cast with a level {level} slot.", { level: slot.level }));
  if (free?.free && free.note) notes.push(free.note);
  // Mechanics the app read from the spell's text that nobody checked
  // (issue #570): the card's details say so. Keyed words, the English ones
  // byte-identical to reading-logic's constants (test-best-effort.mjs pins
  // the English line; the equality anchor below maps the short form to the
  // whole note in either language).
  if (fact.bestEffort) notes.push(t("Best effort: read from its text, not yet checked."));
  // Every refusal below is the cast guard's own (src/lib/dm/cast-rules.ts),
  // asked of the same sheet: raging, a beast form without Beast Spells,
  // untrained armor, a verbal component while silenced, no free hand, a
  // costly material neither carried nor affordable, no slot, and the
  // bonus-action spell rule.
  const problem = (refusal: ToolError | null, spent = false): Gate => (refusal ? { reason: refusal.error, spent } : null);
  // Both hands full shuts the card only when no weapon can be put away for
  // it: on the player's own turn with the object interaction unspent, the
  // server stows one and casts (cast-guard.ts), so the card stays open.
  const components = castComponents(sheet, facts, grantedCastOf(sheet, name, facts), undefined, { handsFree: turn.myTurn === true && !turn.interactionUsed && fact.castingTime !== "reaction" });
  // The material as this caster needs it, too: none for a feature that casts
  // without it, whatever the spell prints.
  // A component priced by the target's Hit Dice is asked for one here, before
  // anyone is aimed at; the cast counts them.
  const material = materialPlan(sheet, components.facts, { inFight: true, slotLevel: slotLevel ?? fact.level, ...targetUnits(components.facts, 1) });
  const slotRefusal =
    !stored && fact.level > 0 && !slot && !free?.free
      ? free?.spent
        ? { error: free.spent }
        : slotPlan(sheet, name, facts, fact.level)
      : null;
  const asAttack = !stored && !beam && holdsCantripAttack(sheet);
  if (asAttack && fact.level === 0 && cost === "action") notes.push(t("Extra Attack: this cantrip can take the place of one attack of your Attack action."));
  const charge = turnCharge({
    who: sheet.name,
    // Not a casting: charged as cast-repeat.ts charges it.
    facts: (beam || moving) && facts ? { ...facts, level: 0 } : facts,
    spell: name,
    slotLevel: slotLevel ?? null,
    inFight: true,
    // A Bladesinger's cantrip is one attack of the Attack action, counted
    // against the attacks it grants (src/lib/dm/ar-ws-cantrip-attack.ts).
    budget: turn.myTurn ? budgetOf(turn, sheet, asAttack ? Math.max(1 + riders.extraAttacks, turn.attacksAllowed ?? 0) : 1) : null,
    reactionSpent: turn.reactionUsed,
    // Mantle of Majesty, Elder Champion (the school is the pack's, so
    // Embodiment of the Law is the engine's to decide).
    bonusCast: bonusCastOf(sheet, facts, null),
    attackCantrip: asAttack,
  });
  const chargeGate: Gate = "error" in charge ? { reason: charge.error, spent: charge.error.includes("already used") } : null;
  // Sorcery points in place of the slot (Psionic Sorcery, Eyes of the Dark),
  // as the cast guard pays them: a psionic spell is cast bare when a component
  // cannot be made, and the points pay when no slot can
  // (src/lib/dm/ar-ws-points-offer.ts).
  const hushed = Boolean(options.board?.silence && components.facts?.verbal);
  const byPoints = stored || beam || moving ? null : pointsForCard(sheet, engine, facts, slotLevel, { components: Boolean(components.problem) || hushed || "error" in material, slot: Boolean(slotRefusal && "error" in slotRefusal) });
  const bare = Boolean(byPoints?.bare);
  const melee = mech.resolution === "attack" && isMeleeSpellAttack(engine, spellReach.kind, fact.mech?.attack, spellReach.kind === "feet" ? spellReach.feet : undefined);
  const metamagic = stored
    ? null
    : cardMetamagic(sheet, facts, {
        shares: castShares(mech, { spellLevel: fact.level, slotLevel: slotLevel ?? null, casterLevel: sheet.level }),
        slotLevel: slotLevel ?? null,
        rolls: Boolean(damage) && !heals,
        saves: Boolean(save) && Boolean(mech.area || mech.areaFeet),
        forcesSave: Boolean(save) || printed.resolution === "save",
        type: mech.damageType,
        rounds: () => mech.buff?.rounds ?? mech.condition?.rounds ?? bakedSpellDuration(name),
      });
  if (onOneRay) notes.unshift(t("The first ray that hits deals +{bonus} damage.", { bonus: onOneRay }));
  if (melee && !metamagic?.range) notes.unshift(t("Melee spell attack: a creature beside you."));
  if (metamagic?.notes.length) notes.unshift(...metamagic.notes);
  if (stored) {
    notes.unshift(stored.item?.note ?? (stored.holds ? t("Out of {ring}, with no slot. It takes turns to cast: this begins it and holds your action each turn.", { ring: stored.ring }) : t("Out of {ring}, with no slot.", { ring: stored.ring })));
  }
  // A feature that moves the spell to the bonus action shows it there.
  const shownCost: HandCost = stored?.free ? "free" : !stored && !("error" in charge) && charge.kind === "budget" && charge.cost === "bonus action" ? "bonus" : cost;
  const fromRing = stored ? { item: stored.ring } : {};
  const featureReach = featureSpellReachFeet(sheet, { name, runsAs: fact.runsAs });
  const shownRange = (() => {
    if (metamagic?.range) return feet(rangeText(metamagic.range), t);
    if (featureReach) return feet(`${featureReach} feet`, t);
    if (facts?.range.kind === "self") return t("Self", { context: "table.hand.range.self" });
    if (facts?.range.kind === "touch") return t("Touch");
    if (facts?.range.kind === "feet") return t("{feet} ft", { feet: facts.range.feet });
    return feet(fact.range, t);
  })();
  const unwilling = unwillingSaveFor(engine);
  // What the unwilling get of a spell with two ways: Reduce, which takes from
  // a weapon's damage the die Enlarge adds.
  const foeChoice = unwilling ? unwillingChoiceFor(engine) : null;
  const card: HandCard = {
    id: stored?.item?.id ?? (stored ? `spell:ring:${textKey(stored.ring)}:${textKey(name)}` : `spell:${textKey(name)}`),
    type,
    name: stored?.item?.name ?? (stored ? ringCardName(name) : name),
    cost: shownCost,
    range: shownRange,
    dice,
    roll,
    rules: notes.slice(0, 2).join(" "),
    description: [fact.desc, fact.higherLevel ? t("At higher levels: {text}", { text: fact.higherLevel }) : "", ...notes.map((note) => (note === BEST_EFFORT_SHORT ? t(BEST_EFFORT_NOTE) : note))].filter(Boolean).join("\n\n"),
    resource: beam || moving ? t("No slot") : (stored?.item?.resource ?? (stored ? t("Level {level}", { level: stored.entry.level }) : fact.level === 0 ? t("Cantrip", { context: "table.hand.spell.cantrip" }) : free?.free ? free.line : byPoints ? t("Sorcery points {points}", { points: byPoints.points }) : slot ? [slotLine(slot, t), ...(once ? [t("Uses {left}/{max}", { left: once.left, max: once.max })] : [])].join(" · ") : t("Level {level} · no slots", { level: fact.level }))),
    ...(stored ? { fromItem: stored.fromItem } : {}),
    condition: beam ? "" : mech.condition?.name ?? (fact.concentration ? t("Concentration") : ""),
    icon: { kind: "spell", key: name, family: fact.school ? `spell-${fact.school.toLowerCase()}` : null },
    // What the spell mainly does, drawn in the card's art well (issue 845).
    // A ring's card wears it too: it is the spell.
    glyph: spellGlyph({ name, otherNames: spellNamesOf(name), runsAs: fact.runsAs, ownBlock: Boolean(fact.mech), mech, published: fact.runsAs ? spellMechFor([fact.runsAs]) ?? bakedSpellMech(fact.runsAs) : null }),
    target,
    // Revivify and the rest return the dead: their card is aimed at them.
    ...(takesTheDead({ revives: mech.revive }) ? { takesTheDead: true } : {}),
    ...(target === "ally" && unwilling ? { eitherSide: { save: { ability: SAVE_LABEL[unwilling] ?? unwilling.toUpperCase(), dc: stored?.entry.saveDc ?? spellSaveDcFor(sheet, name) ?? 0 }, choice: foeChoice, ...(foeChoice ? { effect: `${conditionWord(foeChoice, t, locale, name)}${rolled ? `, -${rolled.dice}` : ""}` } : {}) } } : {}),
    toHit: struck ? struck.toHit : toHit,
    ...(struck?.toHitDice ? { toHitDice: struck.toHitDice } : {}),
    ...(struck?.rollAdvantage ? { rollAdvantage: struck.rollAdvantage } : {}),
    damage,
    damageType: heals ? "healing" : mech.damageType ?? "",
    ...(!heals && mech.damageType && mech.secondType ? { secondType: mech.secondType } : {}),
    heals,
    save,
    // A touch spell is a melee spell attack with touch reach (the engine's
    // isMeleeSpellAttack): it previews and aims like a swing.
    // Distant Spell paid for it: aimed as far as it now reaches.
    melee: melee && !metamagic?.range,
    ...(melee && !metamagic?.range ? { range: t("Touch") } : {}),
    disabled: null,
    spent: false,
    compose: false,
    level: fact.level,
    ...(fact.concentration ? { concentration: true } : {}),
    ...(asAttack && fact.level === 0 && cost === "action" ? { attackCantrip: true } : {}),
    // Cast through a weapon: deriveHand gives it that weapon's swing
    // (hand-weapon-spell.ts), as pc_attack swings it.
    ...(mech.weapon ? { castThrough: { reach: mech.weapon.reach, extra: weaponSpellExtra(mech.weapon, sheet.level), range: facts?.range ?? null } } : {}),
    // A reaction spell (Shield, Hellish Rebuke) is played as a reaction:
    // use_reaction resolves it, off the caster's turn too.
    intent:
      cost === "reaction"
        ? { card: "reaction", feature: name, spell: name, slotLevel: slotLevel ?? null, ...fromRing }
        : { card: "spell", spell: name, slotLevel: slotLevel ?? null, ...fromRing },
  };
  // The beam asks only what its cost does: no slot, components or material.
  if (beam) {
    return gated(card, standingGate(sheet, turn, "action", t), chargeGate);
  }
  // Nor does a mark that moves: it is the casting already paid for.
  if (moving) {
    return gated(card, standingGate(sheet, turn, "bonus", t), chargeGate);
  }
  // Nothing to pick for a reaction, or for a casting that is only begun.
  const plain = cost === "reaction" || stored?.holds === true;
  if (stored?.holds) card.target = "none";
  const choice = plain ? undefined : spellChoice(mech, t);
  if (choice) card.choice = choice;
  // Polymorph's beast, which cast_buff and cast_at_enemy read from variant
  // (enemy-polymorph.ts): the card sent none and was sent back every time.
  if (!plain && textKey(fact.runsAs ?? name) === "polymorph") card.choice = polymorphChoice(t);
  // A summoning spell that calls more than one creature from this slot asks
  // which, and how many where the spell lets its caster choose (issue 685).
  const summoning = plain ? null : summonPick(options.summons?.[textKey(name)], slotLevel ?? fact.level, t);
  if (summoning) {
    card.choice = summoning.choice;
    card.summon = summoning.summon;
  }
  // Web, Moonbeam, a wall: the square it is laid on is picked on the board.
  // So is an instant blast's (Fireball, Burning Hands), whose squares the
  // engine then catches everyone on (issue 570); a blast around the caster
  // needs no pick and aims at nobody.
  const zone = plain ? null : areaFor({ spell: name, runsAs: fact.runsAs }, slotLevel ?? (fact.level || null));
  // Its printed area decides, not the parsed row's flag, which a line "100
  // feet long" or a "10-foot-radius sphere" can slip past (Lightning Bolt,
  // Shatter).
  const blast =
    plain || zone || !blasts || (mech.resolution !== "save" && mech.resolution !== "auto")
      ? null
      : blastAreaFor({ spell: name, runsAs: fact.runsAs }, { desc: fact.desc, range: fact.range }, slotLevel ?? (fact.level || null), mech.damageType ?? "", fact.mech);
  const area = zone ?? blast;
  if (area) card.area = area;
  if (blast?.pick === "none") card.target = "none";
  // Magic Missile's darts, Scorching Ray's rays, Eldritch Blast's beams, the
  // creatures Bless or an upcast Hold Person takes: how they are shared out
  // is asked in the Hand, not left to the model (issue 570).
  const shared = plain || area ? null : spellShares(mech, fact.level, slotLevel ?? null, sheet.level);
  if (shared) card.shares = shared;
  // Whom or what this casting takes, beside the card's glyph (issue 845).
  const words = spellTargetWords(card, t);
  if (words) card.targetWords = words;
  // No components, no slot and no room in the turn's spell rule: the ring asks
  // what use_item asks (src/lib/dm/spell-storing.ts).
  // A reaction spell is cast when its trigger comes, and the reaction strip
  // deals it then (hand-react.ts), in this card's place (withReactions): open
  // here it was refused in every state, out of a fight too. A ring's own gates
  // already say so (hand-ring.ts waitsForTrigger).
  const waits: Gate = cost === "reaction" ? waitsForTrigger(name, false, t, fact.runsAs) : null;
  if (stored) return gated(card, ...stored.gates);
  return gated(
    card,
    standingGate(sheet, turn, cost === "reaction" ? "reaction" : "cast", t),
    problem(casterStateProblem(sheet)),
    // Strife 6 leaves a caster their cantrips (cast-guard.ts asks the same).
    fact.level > 0 && conditionCantripsOnly(sheet.conditions) ? { reason: t("Strife this deep leaves {name} only cantrips.", { name: sheet.name }), spent: false } : null,
    // Arcane Deflection's price, as the cast door asks it (ar-ws-deflection-mark.ts).
    problem(deflectionCastProblem(sheet, facts?.name ?? name, fact.level)),
    // The components as this caster makes them (an Archdruid's druid spells
    // need neither voice nor hands), and the Silence the board says they
    // stand in, as the cast guard asks them (cast-rules.ts castComponents).
    bare ? null : problem(components.problem ?? (hushed ? silenceRefusal(sheet.name, options.board!.silence!.by || null, components.facts!.name) : null)),
    // A reaction spell needs a reaction to spend (slowed takes it away).
    cost === "reaction" ? costGate("reaction", turn, sheet, name, t) : null,
    !bare && "error" in material ? { reason: material.error, spent: false } : null,
    once && once.left <= 0 ? { reason: t("{name} is spent until a {recharge} rest.", { name, recharge: t(grant?.rest === "short" ? "short" : "long") }), spent: true } : null,
    !byPoints && slotRefusal && "error" in slotRefusal ? { reason: slotRefusal.error, spent: true } : null,
    chargeGate,
    // Last: what else would shut it says more (slowed, no slot).
    waits,
  );
}

// The free use a spell has this turn: a Signature Spell's, a race's grant (its
// counter, or at will) or a feat's free cast, while one is left, with the level it is cast
// at; `spent` says why a grant no slot can cast is out of uses. The Hand's
// spell cards and its reaction cards (hand-react.ts) both read it, as the
// cast guard spends it.
export type FreeUse = { free: boolean; line: string; note?: string; spent?: string; castAt?: number };
export function freeUseOf(sheet: CharacterSheet, name: string, facts: ReturnType<typeof bundledSpellFacts>, t: T = enT): FreeUse | null {
  // A wizard's Signature Spell first, as the cast guard spends it: once until
  // a short rest, at 3rd level.
  if (signatureCounter(sheet, facts, undefined)) {
    return { free: true, castAt: 3, line: t("Free {left}/{max}", { left: 1, max: 1 }), note: t("No slot: {left} of {max} free uses left until a {rest} rest.", { left: 1, max: 1, rest: t("short") }) };
  }
  const grant = grantedCastOf(sheet, name, facts);
  if (grant?.slot === "free") {
    if (grantCastsFree(sheet, grant, facts, undefined)) {
      // A counter the sheet does not carry yet reads at the grant's own
      // size, never as at will (granted-casts.ts grantUses).
      const uses = grantUses(sheet.resources, grant);
      const castAt = grant.castAt ?? facts?.level;
      // A cast priced in a shared pool (a monk's ki) says its price.
      if (uses && grant.cost && grant.counter) {
        const pool = resourceDisplayName(grant.counter, (t as { locale?: Locale }).locale ?? "en") ?? resourceName(grant.counter);
        return { free: true, castAt, line: `${grant.cost} ${pool}`, note: t(grant.rest === "short" ? "No slot: {cost} {resource} a cast, {left} more until a short rest." : "No slot: {cost} {resource} a cast, {left} more until a long rest.", { cost: grant.cost, resource: pool, left: uses.left }) };
      }
      return uses
        ? { free: true, castAt, line: t("Free {left}/{max}", { left: uses.left, max: uses.max }), note: t("No slot: {left} of {max} free uses left until a {rest} rest.", { left: uses.left, max: uses.max, rest: t(grant.rest === "short" ? "short" : "long") }) }
        : { free: true, castAt, line: t("Free · at will") };
    }
    return grant.slotsToo
      ? { free: false, line: "" }
      : { free: false, line: "", spent: t("{name} is spent until a {recharge} rest.", { name, recharge: t(grant.rest === "short" ? "short" : "long") }) };
  }
  // A feat's free cast: at will (no counter), or a short or long rest's.
  const held = heldFreeCastId(sheet.features, facts?.name ?? name);
  if (held && freeCastRestOf(held) === "at will") {
    return { free: true, castAt: facts?.level, line: t("Free · at will") };
  }
  const id = held ?? freeCastResourceId(facts?.name ?? name);
  const state = sheet.resources?.[id];
  return state && state.used < state.max
    ? { free: true, castAt: facts?.level, line: t("Free {left}/{max}", { left: state.max - state.used, max: state.max }), note: t("No slot: {left} of {max} free uses left until a {rest} rest.", { left: state.max - state.used, max: state.max, rest: t(freeCastRestOf(id)) }) }
    : null;
}

export function spellCards(sheet: CharacterSheet, turn: HandTurn, riders: CombatRiders, options: HandOptions, t: T = enT, locale: Locale = "en"): HandCard[] {
  const rows: Array<{ level: number; card: HandCard }> = [];
  const names = spellNames(sheet);
  // A beam held from a scroll or an item, its spell on no list of theirs.
  const held = sheet.concentratingOn;
  if (held && spellMechFor([held])?.repeatDice && !names.some((name) => textKey(name) === textKey(held))) {
    names.push(held);
  }
  for (const name of names) {
    const fact = factFor(name, options);
    if (!fact) continue;
    const card = spellCard(sheet, turn, riders, name, fact, options, undefined, t, locale);
    if (card) rows.push({ level: fact.level, card });
  }
  // Attacks first inside a level, so the cantrip that hurts leads the hand.
  const weight = (card: HandCard) => (card.target === "enemy" ? 0 : card.heals ? 1 : 2);
  rows.sort((a, b) => a.level - b.level || weight(a.card) - weight(b.card) || compareNames(a.card.name, b.card.name));
  return rows.map((row) => row.card);
}

// ---- class features and resources ----

// What the feature costs to use: the counter's own ResourceDef.action, the
// field use_resource charges from (src/lib/srd/counter-rules.ts counterCost),
// so the pill cannot say one cost while the engine charges another. Read out
// of the guidance's words here, the card said action for about forty counters
// the engine charged nothing for. The staples below are the pools whose card
// stands for a use priced by what it buys.
const FEATURE_COST: Record<string, HandCost> = {
  rage: "bonus",
  second_wind: "bonus",
  bardic_inspiration: "bonus",
  action_surge: "free",
  ki: "free",
  sorcery_points: "free",
};

// A rule's sentence as a shut card's reason.
const gateOf = (reason: string | null) => (reason ? { reason, spent: false } : null);

function featureCost(def: ResourceDef, sheet: CharacterSheet): HandCost {
  const named = FEATURE_COST[def.id];
  if (named) return named;
  const action = counterCost(def, sheet);
  return !action || action === "none" ? "free" : action;
}

function counterPick(def: ResourceDef, sheet: CharacterSheet, t: T = enT): HandChoice | null {
  // Infuse Item offers the infusions the artificer knows (infuse-item.ts).
  if (def.id === INFUSE_COUNTER) {
    return { arg: "variant", label: t("Infusion"), options: infusionPicks(sheet).map((value) => ({ value, label: value })) };
  }
  const found = authoredSpendFor(sheet, def.displayName);
  const does = found?.spend.does;
  if (!does || does.kind !== "choose" || found?.spend.pool?.id !== def.id) return null;
  return { arg: "variant", label: t("Choose"), options: does.options.map((value) => pickOption(value, t)) };
}

export function featureCards(sheet: CharacterSheet, turn: HandTurn, t: T = enT, locale: Locale = "en", board?: HandBoardFacts): HandCard[] {
  const derived = computeSheetDerived(sheet);
  // The card's dice read the character's proficiency bonus as the spend
  // does (resource-tools.ts): Healing Hands' d4s, a Chef's treat.
  const fxMods = formulaMods(derived);
  const cards: HandCard[] = [];
  // A workshop feature's uses its actions spend are dealt on the action cards
  // (hand-actions.ts), each saying what it does.
  const spentByActions = countersSpentByActions(sheet, heldFeatureActions(sheet));
  // An at-will feature (One with Shadows) has no counter on the sheet: its
  // card comes from the feature held, and reads no uses.
  for (const [id, state] of [...Object.entries(sheet.resources), ...heldAtWill(sheet)]) {
    // A workshop feature's counter under the feature's own name.
    const def = sheetResourceDef(id, sheet);
    // A spell's own uses (a race's, a feat's free cast, an invocation's once a
    // rest) ride the spell's card, which spends them (spellCard).
    if (id.startsWith(RACIAL_COUNTER_PREFIX) || id.startsWith(INVOCATION_COUNTER_PREFIX) || isFreeCastResource(id) || spentByActions.has(id)) continue;
    // Superiority dice ride attacks (riderCards); recoveries belong to a rest.
    // Ki is spent through its techniques, each a card of its own (hand-class.ts
    // Flurry of Blows, and the bonus-action moves in hand.ts).
    // A feat's pour-in (Inner Resilience's ki) lives under the class counter's id, never its own card.
    // Channel Divinity and Psionic Energy are one card per option, each at its
    // own cost (hand-options.ts).
    if (!def || def.passive || def.into || id === "sub_superiority_dice" || id === "ki" || (def.effect.kind === "recover_slots" && !def.effect.now)) continue;
    if (id === "channel_divinity" || (id === "sub_psionic_energy" && psionicOptions(sheet).length)) continue;
    // Spent by the bonus attack itself (hand-class.ts bonusStrikeCards).
    if (BONUS_ATTACK_COUNTERS.includes(id)) continue;
    // Spent on the card a missed roll waits on (after-roll-logic.ts).
    if (AFTER_ROLL_COUNTERS.includes(id)) continue;
    // A spend the server resolves is its own card, dealt here in its
    // counter's place (hand-subclass.ts counterSpendCards).
    if (playedAsSpendCard(sheet, def.displayName)) {
      cards.push(...counterSpendCards(sheet, turn, def.displayName, t, board));
      continue;
    }
    // A spend of the counter's own name whose option is not chosen (an
    // Infiltrator's Defensive Field, held by every Armorer): no card, as
    // use_resource refuses it.
    const gatedSpend = authoredSpendFor(sheet, def.displayName);
    if (gatedSpend && !gateHolds(gatedSpend.spend.gate, sheet, gatedSpend.held)) continue;
    // Dealt when the hit that calls for it comes (hand-react.ts), when its
    // trigger does (hand-react-triggers.ts), or as the authored reaction that
    // spends it: never on the holder's turn with nothing to answer.
    if (HIT_ANSWER_COUNTERS.some((counter) => counter.id === id && !counter.anyDamage)) continue;
    if (TRIGGERED_COUNTERS.includes(id) || reactionSpending(id)) continue;
    const level = resourceLevel(def, sheet);
    const effect = def.effect;
    const left = state.max - state.used;
    const cost = featureCost(def, sheet);
    let type: HandCardType = "feature";
    let dice = "";
    let damage: string | null = null;
    let target: HandTarget = "none";
    let heals = false;
    let save: HandCard["save"] = null;
    let compose = false;
    let condition = "";
    let damageType = "";
    if (effect.kind === "heal_self" || effect.kind === "heal_target") {
      damage = effect.dice(level, fxMods);
      dice = t("heals {dice}", { dice: damage });
      type = "mend";
      heals = true;
      target = effect.kind === "heal_self" ? "self" : "ally";
    } else if (effect.kind === "heal_pool" || effect.kind === "heal_dice_pool") {
      dice = effect.kind === "heal_pool" ? t("heals up to {count}", { count: left }) : t("heals {die} a die", { die: effect.die });
      type = "mend";
      heals = true;
      target = "ally";
      // How much of the pool to spend is the player's call, so they finish the line.
      compose = true;
    } else if (effect.kind === "temp_hp") {
      damage = effect.dice(level, fxMods);
      dice = t("{dice} temp hp", { dice: damage });
      type = "ward";
      target = "self";
    } else if (effect.kind === "condition" || effect.kind === "buff") {
      // A feature with variants names none on its face: the player picks.
      const variants = effect.kind === "buff" && Boolean(effect.variants?.length);
      // The condition rides the dice line too (the Rage card's "raging"), so
      // it reads the reader's word there the way the card's condition slot
      // does at render; the card's own field stays the engine word.
      dice = variants ? "" : conditionWord(effect.condition, t, locale);
      condition = variants ? "" : effect.condition;
      type = "ward";
      target = effect.kind === "buff" && effect.target === "ally" ? "ally" : "self";
    } else if (effect.kind === "inspire") {
      dice = t("+1{die} to a roll", { die: effect.die(level) });
      type = "ward";
      target = "ally";
    } else if (effect.kind === "aoe") {
      // A dragonborn's breath takes its ancestry's save and damage type; the
      // DC is the one the spend rolls against (aoe-spend.ts).
      const spend = aoeSpendFor(def, sheet, level, derived)!;
      damage = spend.dice;
      damageType = spend.damageType ?? effect.typeFromVariant?.[0] ?? "";
      save = { ability: SAVE_LABEL[spend.saveAbility] ?? spend.saveAbility, dc: spend.dc };
      dice = t("{dice}, {ability} save", { dice: `${damage}${damageType ? ` ${damageType}` : ""}`, ability: save.ability });
      type = "spell";
      target = "enemy";
    } else if (effect.kind === "enemy_save") {
      damage = effect.dice ? effect.dice(level, fxMods) : null;
      damageType = effect.type ?? "";
      save = { ability: SAVE_LABEL[effect.save] ?? effect.save, dc: counterSaveDc(effect.dcAbility, derived, Math.max(...Object.values(derived.abilityMods))) };
      dice = damage ? t("{dice}, {ability} save", { dice: `${damage}${damageType ? ` ${damageType}` : ""}`, ability: save.ability }) : t("{ability} save", { ability: save.ability, context: "table.hand.spell.saveOnly" });
      condition = effect.condition ?? "";
      type = condition ? "control" : "spell";
      target = "enemy";
    } else if (effect.kind === "teleport") {
      dice = t("{feet} ft", { feet: effect.feet });
    } else if (effect.kind === "hit_damage") {
      // Fury of the Small: onto the creature the hit landed on.
      damage = effect.dice(level, fxMods);
      dice = `+${damage}`;
      target = "enemy";
    }
    const guidance = withoutFieldNotes(resourceGuidance(id, locale) ?? def.guidance);
    const name = resourceDisplayName(id, locale) ?? def.displayName;
    const picked = counterPick(def, sheet, t);
    const card: HandCard = {
      id: `feature:${id}`,
      type,
      name,
      ...(nameTables(locale)?.classResourceNames?.[id] && name !== def.displayName ? { engineName: def.displayName } : {}),
      cost,
      // The reach the spend holds a save to (counter-saves.ts), printed so
      // the card says how near a creature must be.
      range: (effect.kind === "aoe" || effect.kind === "enemy_save") && effect.rangeFt ? t("{feet} ft", { feet: effect.rangeFt }) : target === "self" || target === "none" ? t("Self", { context: "table.hand.range.self" }) : "",
      dice,
      roll: save ? t("no attack") : t("no roll", { context: "table.hand.roll.none" }),
      rules: guidance.split(". ")[0].replace(/\.?$/, "."),
      description: guidance,
      resource: def.atWill ? "" : t("Uses {left}/{max}", { left, max: state.max }),
      condition,
      icon: { kind: "feature", key: def.displayName, family: `class-${primaryClass(sheet)}` },
      target,
      toHit: null,
      damage,
      damageType: heals ? "healing" : damageType,
      heals,
      // The DC the spend rolls against, from the same rule (counter-rules.ts).
      save,
      melee: false,
      disabled: null,
      spent: false,
      compose,
      pool: id,
      // The engine refuses these without a variant, so a card with none sent the
      // GM a sentence that named no choice while its face showed the first one.
      ...(effect.kind === "buff" && effect.variants?.length
        ? {
            choice: {
              arg: "variant",
              label: t("Choose"),
              options: effect.variants.map((value) => ({ ...pickOption(nameChoice(value) ?? value, t), value })),
            },
          }
        : {}),
      // A damage type the holder picks (Drake's Breath), and the beast a Wild
      // Shape becomes, sent as use_resource reads them.
      ...((effect.kind === "aoe" || effect.kind === "enemy_save") && effect.typeFromVariant?.length
        ? { choice: { arg: "variant" as const, label: t("Type", { context: "table.hand.preview.type" }), options: breathChoices(sheet, def.id, effect.typeFromVariant).map((value) => pickOption(value, t)) } }
        : {}),
      ...(effect.kind === "wild_shape" && !sheet.wildShape ? { choice: wildShapeChoice(sheet, t) } : {}),
      ...(picked ? { choice: picked } : {}),
      // "one creature other than yourself" (Bardic Inspiration): no "(you)" chip.
      ...(effect.kind === "inspire" && effect.othersOnly ? { othersOnly: true } : {}),
      // Hand of Ultimate Mercy returns the dead (src/lib/srd/dead-targets.ts).
      ...(takesTheDead({ counterId: id }) ? { takesTheDead: true } : {}),
      // Terror of the Trade Winds: the spend refuses a creature that cannot
      // see the holder (counter-saves.ts), so the chips leave it out.
      ...((effect.kind === "aoe" || effect.kind === "enemy_save") && effect.seesHolder ? { sight: "seesHolder" as const } : {}),
      intent:
        cost === "reaction"
          ? { card: "reaction", feature: def.displayName }
          : { card: "feature", resourceId: id },
    };
    // A counter that moves a creature picks it and its square on a live board
    // (hand-paid-move.ts).
    if (cost !== "reaction") {
      Object.assign(card, paidMoveAim(counterPaidMove(def, derived.proficiencyBonus), { name: def.displayName }, board, t));
    }
    cards.push(
      gated(
        card,
        // A use that replaces one attack is open while a swing of the Attack
        // action is (class-resources.ts replacesAttack).
        id === "indomitable" ? rerollGate(sheet, turn, t) : standingGate(sheet, turn, cost === "reaction" ? "reaction" : cost === "bonus" ? "bonus" : cost === "free" ? "free" : def.replacesAttack ? "attack" : "action", t),
        // With no use left, the other price its text names still pays
        // (counter-rules.ts otherPrice): sorcery points, or a spell slot.
        left > 0 || otherPrice(def, sheet) ? null : { reason: t("{name} is spent until a {recharge} rest.", { name, recharge: t(rechargeOf(def, sheet) === "long" ? "long" : "short") }), spent: true },
        // SRD 5.1 fighter, Action Surge: "only once on the same turn".
        id === "action_surge" && (turn.marks ?? []).includes(ACTION_SURGED)
          ? { reason: t("Action Surge is used once a turn; the other use waits for a later turn."), spent: true }
          : null,
        costGate(cost, turn, sheet, name, t),
        id === "indomitable" ? failedSaveGate(def.displayName, turn, t) : null,
        // What the counter's own row asks first (counter-rules.ts): Rage while
        // raging, Unearthly Recovery above half, a minute's work in a fight.
        gateOf(counterGate(def, sheet, inFightOf(turn))),
        // A counter that rides a weapon hit waits for one this turn.
        effect.kind === "hit_damage" && turn.myTurn && !(turn.marks ?? []).some((mark) => mark.startsWith(WEAPON_HIT))
          ? { reason: t("{name} rides a weapon hit: land one this turn first.", { name }), spent: false }
          : null,
        // SRD 5.1: Elemental Affinity's resistance comes with a spell of the
        // dragon's damage type, as it is cast (src/lib/dm/affinity-cast.ts).
        id === "elemental_affinity" && !affinityCastType(sheet)
          ? { reason: t("Elemental Affinity's resistance comes with a spell of your dragon's damage type: cast one first."), spent: false }
          : null,
      ),
    );
  }
  return cards;
}

