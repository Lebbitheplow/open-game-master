// The use_item cases the gear engine owns: an item with charges (a wand, a
// staff, a once-a-day power), which spends charges and stays in the pack.
// mutations.ts asks here first; null means "an ordinary consumable", and
// use_item goes on as before (src/lib/dm/resource-tools.ts computeUseItem).
//
// SRD 5.1: activating a magic item is an action in a fight ("Activating an
// Item": most items that need an action, and the wands and staffs all say
// "you can use an action"), an item that asks for attunement works only for
// someone attuned to it, and a creature at 0 hit points uses nothing. An
// item with no charges that casts a spell at will (a Hat of Disguise) is
// owned here too: its cast spends nothing but the action.

import { recordRoll } from "@/lib/dm/roll-record";
import { checkParts, checkSaid, dieParts, dieSaid, itemUsed, saidCheckParts, saveSaid, sheetTarget, type CheckSaid, type RollDie } from "@/lib/roll-parts";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { spellFactsFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { beginHeldCasting } from "@/lib/dm/long-casting";
import { castingRoundsOf, completedCastingOf } from "@/lib/dm/long-casting-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { spendAction } from "@/lib/dm/action-budget";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { carriedItemsMatching } from "@/lib/dm/item-logic";
import { resolveRollExpression, type RollArgs } from "@/lib/dm/rolls";
import { itemSpellCast, itemSpellsOfRow, type ItemSpellCast } from "@/lib/srd/item-spells";
import { itemBarrier } from "@/lib/srd/item-barrier";
import { commandWordProblem } from "@/lib/dm/command-word";
import { kindleUse } from "@/lib/dm/kindle-item";
import { silenceAround } from "@/lib/dm/zone-rules";
import { userSpellNumbers } from "@/lib/srd/item-user-numbers";
// The credits live in the database on the server (src/lib/db/item-cast-credits.ts).
import "@/lib/db/item-cast-credits";
import { dropItemCast, recordItemCast, spellDrawnMark, takeItemCast, type ItemCast } from "@/lib/srd/item-cast-credit";
import {
  chargeMax,
  chargeRuleOf,
  chargesLeft,
  equipmentAfterSpend,
  spendChargesMath,
  writeCharges,
} from "@/lib/dm/item-charges";
import { chargeNoun, chargesShort, itemPowersOf, powerNamed, regainWhen } from "@/lib/srd/item-charge-rules";
import { itemPowerUse, powerShort, withPowerSpent } from "@/lib/dm/item-powers";
import { magicItemNamed, matchMagicItem } from "@/lib/srd/magic-items";
import { gearDefOfRow, type ChargeRule } from "@/lib/srd/magic-gear";
import { characterSave } from "@/lib/dm/between-io";
import { raiseExhaustion } from "@/lib/dm/set-condition";
import { studyBook } from "@/lib/dm/book-study";
import { itemRunsAs, linesNamed } from "@/lib/srd/item-row";
import { beadForSpell, beadRefusal, beadsOf } from "@/lib/srd/prayer-beads";
import { getSheetById } from "@/lib/db/sheets";
import { getClock } from "@/lib/db/clock";
import { textKey } from "@/lib/language/text-logic";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import type { RollResult } from "@/lib/dice";
import { toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { recoverSlot, refuelLevel } from "@/lib/dm/infusion-charges";
import { itemSpellTurnProblem, markItemSpellOnTurn } from "@/lib/dm/item-casts";
import { casterStateProblem } from "@/lib/dm/cast-rules";
import { infusionOf } from "@/lib/srd/infusions";

// A die an item's own rule throws, on a card the table sees. `said`: what it
// says of itself, in fields (issue #1064, src/lib/roll-parts.ts dieSaid).
function publishRoll(campaign: Campaign, sheet: CharacterSheet, said: RollDie, result: RollResult) {
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "custom",
    parts: dieParts(said),
    result,
    // Thrown by the server (item-charges.ts spendChargesMath).
    landing: null,
  });
}

// The ability check a cast waits on (Amulet of the Planes), rolled as
// request_roll rolls one, on a card the table sees. True on a success.
// `said`: the check's words, in fields (issue #1064, src/lib/roll-parts.ts
// checkSaid).
function rollCastCheck(campaign: Campaign, sheet: CharacterSheet, check: NonNullable<ItemSpellCast["check"]>, said: CheckSaid): { total: number; success: boolean } {
  const waits = heldDieWaits(sheet, check.dc);
  const resolved = resolveRollExpression({ kind: "ability_check", ability: check.ability, dc: check.dc } as unknown as RollArgs, sheet, { ...rollExtrasFor(campaign, sheet, "ability_check"), keepHeldDie: waits });
  if ("error" in resolved || "autoFail" in resolved) {
    return { total: 0, success: false };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // The player's own check (src/lib/dm/character-roll.ts).
  const parts = saidCheckParts(resolved.parts ?? checkParts({ ability: check.ability }), said, said.named ? sheetTarget(sheet) : null);
  const outcome = rollCharacterD20(campaign, sheet, { kind: "ability_check", expression: resolved.expression, parts, dc: check.dc, settleHeldDie: waits });
  recordRoll({ campaignId: campaign.id, characterId: sheet.id, requestedBy: "dm", kind: "ability_check", parts, dc: check.dc, result: outcome });
  return { total: outcome.total, success: outcome.total >= check.dc };
}

const ABILITY_WORD = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" } as const;

// SRD 5.1, Ring of X-ray Vision: "Whenever you use the ring again before
// taking a long rest, you must succeed on a DC 15 Constitution saving throw
// or gain one level of exhaustion." The wearer's own save (between-io.ts
// characterSave), and the level through the exhaustion door. Before, the
// ring had no count and every use was free.
function overuseStrain(campaign: Campaign, turnId: string, sheetId: string, carried: EquipmentItem, save: NonNullable<ChargeRule["overuseSave"]>): string {
  const item = carried.name;
  const sheet = getSheetById(sheetId);
  if (!sheet) {
    return "";
  }
  const word = ABILITY_WORD[save.ability];
  const outcome = characterSave(campaign, sheet, { ability: save.ability, dc: save.dc, said: saveSaid("used_again", itemUsed(carried), { named: true }) });
  if (outcome.success) {
    return `${item} has no use left before a long rest, so it asks a DC ${save.dc} ${word} save: ${outcome.total}, a success. It works.`;
  }
  const raised = raiseExhaustion(campaign, turnId, sheet, `${item} used again before a long rest: failed the DC ${save.dc} ${word} save`);
  const level = typeof raised.condition === "string" ? ` (${raised.condition})` : raised.dead ? " and dies of it" : "";
  return `${item} has no use left before a long rest, so it asks a DC ${save.dc} ${word} save: ${outcome.autoFailed ? "it fails" : `${outcome.total}, a failure`}. It works, and ${sheet.name} gains a level of exhaustion${level}.`;
}

// A cast of this spell from this item that this same turn has already paid for and
// not yet resolved: the model told by the correction to call use_item and the spell's
// tool again, after the tool sent the card's cast back. A wand spends its charge at
// use_item, not when the spell is cast, so that charged it twice. Only the same turn:
// a model that narrates a wand's spell with no tool still pays for each use, and a
// card that goes back has its payment returned (takeBackItemCast) and pays afresh.
export function paidItemCast(sheet: CharacterSheet, itemName: string, spell: string | undefined, turnId: string): ToolResult | null {
  const named = spell?.trim();
  const credit = named && turnId ? takeItemCast(sheet.id, named, { dryRun: true }) : null;
  if (!credit || credit.storedIn || credit.turnId !== turnId || !linesNamed([credit.paid?.row ?? { name: credit.item }], itemName).length) {
    return null;
  }
  return {
    ok: true,
    used: credit.paid?.row.name ?? credit.item,
    spellCast: credit.spell,
    spellLevel: credit.level,
    ...(credit.saveDc ? { saveDc: credit.saveDc } : {}),
    ...(credit.attackBonus ? { attackBonus: credit.attackBonus } : {}),
    note: `${credit.spell} from ${credit.item} is paid for already, and nothing more is spent. Resolve it now with the spell's own tool (aoe_damage, cast_at_enemy, heal, cast_buff) naming the spell: that cast spends no slot and uses the item's numbers.`,
  };
}

// The row put back as it stood, or its charges returned: the cast they paid for
// did not happen.
function equipmentWithPaymentBack(equipment: readonly EquipmentItem[], paid: NonNullable<ItemCast["paid"]>): EquipmentItem[] {
  const { row, charges } = paid;
  // Two scrolls under one name are told apart by what they hold.
  const line = linesNamed(equipment, row.name).find((entry) => textKey(entry.spell ?? "") === textKey(row.spell ?? ""));
  if (!line) {
    return [...equipment, row];
  }
  return equipment.map((item) => {
    if (item !== line) return item;
    if (charges === undefined) {
      return { ...item, qty: item.qty + 1 };
    }
    // A prayer bead the cast never used is unused again, an item that had
    // emptied holds a charge again, so no wait runs (ChargeRule.regainDays),
    // and a property the cast spent (a Luck Blade's Wish) is unspent.
    const { beadsSpent: _spent, emptiedAt: _emptied, powerCharges: _powers, powersEmptiedAt: _waits, ...rest } = item;
    void _spent;
    void _emptied;
    void _powers;
    void _waits;
    return {
      ...rest,
      charges: (item.charges ?? 0) + charges,
      ...(row.beadsSpent ? { beadsSpent: row.beadsSpent } : {}),
      ...(row.powerCharges ? { powerCharges: row.powerCharges } : {}),
    };
  });
}

// A cast from an item that is still waiting when its card has been settled: the
// spell's tool refused, or never came. What use_item spent comes back and the
// credit goes, so the next play pays afresh. The action stays spent on this spell
// for the turn, as a ring's does (spellDrawnMark), so a replay costs no second one.
// Nothing happens for a cast that went off, whose credit is taken, or for a spell in
// a ring, which spends nothing until it is cast. A typed use is the GM's to settle
// and does not come here.
export function takeBackItemCast(campaign: Campaign, characterId: string, spell: string): boolean {
  const credit = takeItemCast(characterId, spell, { dryRun: true });
  const sheet = getSheetById(characterId);
  if (!credit?.paid || !sheet) {
    return false;
  }
  dropItemCast(characterId, spell);
  writeCharges(campaign.id, sheet, equipmentWithPaymentBack(sheet.equipment, credit.paid), "use_item", `${credit.paid.row.name}: ${credit.spell} was not cast, so what it spent comes back`);
  const encounter = getActiveEncounter(campaign.id);
  const budget = encounter ? budgetFor(encounter, characterId, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions)) : null;
  if (encounter && budget && (budget.actionUsed || budget.bonusUsed)) {
    storeBudget(encounter, { ...budget, oncePerTurn: [...budget.oncePerTurn, spellDrawnMark(credit.spell)] });
  }
  return true;
}

// Spends charges from a carried charged item, or casts the at-will spell of
// one with none. Null for an item that is neither, so use_item treats it as
// it always has. With `spell`, the item casts that spell
// (src/lib/srd/item-spells.ts): the table sets the cost and the level, and
// the tool that resolves the spell next spends no slot for it
// (src/lib/srd/item-cast-credit.ts). A dry run asks every refusal and writes
// nothing, for a card asked before it is posted (intent-check.ts).
export function chargedItemUse(
  campaign: Campaign,
  turnId: string,
  sheet: CharacterSheet,
  itemName: string,
  charges: number | undefined,
  spell?: string,
  // `finishing`: a casting of a minute or more begun from this item has run its
  // rounds (long-casting.ts): its turns paid the action, and what it spends is
  // spent now.
  { dryRun = false, finishing = false }: { dryRun?: boolean; finishing?: boolean } = {},
): ToolResult | null {
  // A name that fits a charged or spell-casting item and something else as
  // well is a guess: "healing" with a Staff of Healing and a potion in the
  // pack. Nothing is spent on a guess.
  const matching = carriedItemsMatching(sheet.equipment, itemName);
  const magicMatches = matching.filter((item) => chargeRuleOf(item) || itemSpellsOfRow(item).length || itemPowersOf(item) || gearDefOfRow(item)?.weapon?.kindles);
  if (magicMatches.length && matching.length > 1) {
    return {
      error: `"${itemName}" could mean ${matching.map((item) => item.name).join(" or ")}; name the item exactly. Nothing was spent.`,
      retry: true,
    };
  }
  const carried = magicMatches[0] ?? null;
  if (!carried) {
    return null;
  }
  const rule = chargeRuleOf(carried);
  // A Flame Tongue is lit and put out (kindle-item.ts). A workshop blade that
  // burns and also has charges, spells or a power is lit when none is named.
  const more = Boolean(rule || itemSpellsOfRow(carried).length || itemPowersOf(carried));
  if (gearDefOfRow(carried)?.weapon?.kindles && !(more && (spell?.trim() || charges !== undefined))) {
    return kindleUse(campaign, turnId, sheet, carried, dryRun);
  }
  // An item with no charges casts at will: the spell named, or the one spell
  // it has (an Elemental Gem's conjure elemental, a Hat of Disguise's
  // disguise self). One that casts several is asked which.
  const atWill = rule ? [] : itemSpellsOfRow(carried);
  // A property with a count of its own, named in `spell` (Staff of Thunder
  // and Lightning: Thunderclap), or the item's only one when it has nothing
  // else to use (item-powers.ts). One named for a spell the item casts (a
  // Luck Blade's Wish) is that cast, and its count gates it below.
  const powers = Object.keys(itemPowersOf(carried) ?? {});
  let power = powerNamed(carried, spell);
  if (!power && powers.length && !rule && !atWill.length && !spell?.trim()) {
    if (powers.length > 1) {
      return { error: `${carried.name}: name the property used in spell (${powers.join(", ")}). Nothing was spent.`, retry: true };
    }
    power = powerNamed(carried, powers[0]);
  }
  const gatesCast = power ? itemSpellsOfRow(carried).some((entry) => textKey(entry.spell) === textKey(power.name)) : false;
  if (power && !gatesCast) {
    return itemPowerUse(campaign, turnId, sheet, carried, power, charges, { dryRun });
  }
  const named = spell?.trim() || (atWill.length === 1 ? atWill[0].spell : "");
  if (!rule && !named) {
    return {
      error: `${carried.name} casts ${atWill.map((entry) => entry.spell).join(", ")} at will${powers.length ? `, and has ${powers.join(", ")}` : ""}; name the one used in spell. Nothing was spent.`,
      retry: true,
    };
  }
  const cast = named ? itemSpellCast(carried, named, charges) : null;
  if (cast && "error" in cast) {
    return { ...toolError(cast), error: `${cast.error} Nothing was spent.` };
  }
  if (!rule && cast && cast.charges > 0) {
    return { error: `${carried.name} holds no charges, and ${cast.spell} from it costs ${cast.charges}. Nothing was spent.`, refused: "rules" };
  }
  const count = cast ? cast.charges : Math.max(1, Math.round(charges ?? 1));
  if (sheet.deathSaves?.dead || sheet.currentHp <= 0) {
    return {
      error: `${sheet.name} is ${sheet.deathSaves?.dead ? "dead" : "unconscious at 0 hit points"} and cannot use ${carried.name}.`,
      refused: "rules",
    };
  }
  const barrier = itemBarrier(sheet, carried) ?? commandWordProblem(sheet, carried, silenceAround(campaign.id, sheet.id));
  if (barrier) {
    return { error: barrier, refused: "rules" };
  }
  // The item's spell is cast by its user (SRD 5.1, Magic Items, Spells), and
  // a raging barbarian or a druid in a beast form casts nothing (Rage; Wild
  // Shape): the cast tools refused both, while a wand's charge was spent
  // here and the GM sent on to deal its missiles. An item whose every use is
  // one of its spells (a Wand of Magic Missiles) casts with no spell named.
  const castsOnly = !power && !powers.length && itemSpellsOfRow(carried).length > 0;
  const unable = (cast || castsOnly) && !finishing ? casterStateProblem(sheet) : null;
  if (unable) {
    return { ...unable, error: `${unable.error} Nothing was spent.` };
  }
  // SRD 5.1, the manuals and tomes: "If you spend 48 hours over a period of
  // 6 days or fewer studying the book's contents" (book-study.ts): never a
  // fight's action.
  const reading = gearDefOfRow(carried)?.reading;
  if (reading && getActiveEncounter(campaign.id)) {
    return { error: `Reading ${carried.name} is 48 hours of study over 6 days or fewer, not something done in a fight. Nothing was spent.`, refused: "rules" };
  }
  // A prayer bead the necklace does not hold, or one used since dawn.
  const beadless = cast ? beadRefusal(carried, cast.spell) : null;
  if (beadless) {
    return { error: beadless, refused: "rules" };
  }
  // SRD 5.1, Luck Blade: "expend 1 charge and cast the wish spell from it.
  // This property can't be used again until the next dawn."
  const gate = power && gatesCast ? powerShort(carried, power) : null;
  if (gate) {
    return { error: `${gate} Nothing was spent.`, refused: "rules" };
  }
  // In a fight, activating the item is the character's action, or the bonus
  // action its text names (Ring of Jumping, a prayer bead).
  // An item whose charges its text spends with a bonus action (Boots of
  // Speed) or with none takes that, not the action.
  const kind = cast?.bonusAction || (!cast && rule?.activation === "bonus") ? "bonus" : "action";
  const free = !cast && rule?.activation === "free";
  const encounter = getActiveEncounter(campaign.id);
  let budget: ReturnType<typeof budgetFor> = null;
  // A casting of a minute or more held from this item to its end: what it cost
  // was spent as it finished, and the spell's tool casts it now.
  const finished = cast && !finishing && completedCastingOf(sheet, cast.spell) ? takeItemCast(sheet.id, cast.spell, { dryRun: true }) : null;
  if (cast && finished) {
    return { ok: true, used: carried.name, spellCast: finished.spell, spellLevel: finished.level, ...(finished.saveDc ? { saveDc: finished.saveDc } : {}), ...(finished.attackBonus ? { attackBonus: finished.attackBonus } : {}), note: `The casting of ${finished.spell} from ${carried.name} is complete and paid for. Resolve it now with the spell's own tool naming the spell: that cast spends no slot.` };
  }
  // Off their turn, the use of an item they readied: their reaction, and
  // nothing of the acting combatant's turn (readied-release.ts).
  const readied = finishing ? null : readiedReleaseFor(sheet, encounter, "item");
  if (readied && "error" in readied) {
    return toolError(readied);
  }
  // SRD 5.1, Magic Items, Spells: "The spell uses its normal casting time". In a
  // fight one of a minute or more is held across the caster's turns, as a
  // ring's is, unless the item's text makes it an action or a bonus action.
  const facts = cast && encounter && !readied && !finishing && !cast.bonusAction && !cast.asAction ? spellFactsFor(cast.spell, spellAuthorsFor(campaign)) : null;
  const rounds = facts ? castingRoundsOf(facts, false) : null;
  if (encounter && !readied && !finishing && !free) {
    const able = canAct({ sheet, encounter, kind });
    if (!able.ok) {
      return toolError(able);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
    budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
    // The item's spell is a spell cast: the bonus-action spell rule counts it
    // (item-casts.ts), before a charge is spent.
    const ruled = cast ? itemSpellTurnProblem(budget, sheet.name, cast.spell, cast.level, kind) : null;
    if (ruled) {
      return ruled;
    }
    // The action was paid for this spell this turn, and what the item spent came
    // back when the cast did not happen (takeBackItemCast): this play is on it.
    const mark = cast ? spellDrawnMark(cast.spell) : "";
    if (budget?.oncePerTurn.includes(mark)) {
      budget = { ...budget, oncePerTurn: budget.oncePerTurn.filter((entry) => entry !== mark) };
    } else if (budget) {
      const spent = spendAction(budget, kind, `using ${carried.name}`, sheet.name);
      if (!spent.ok) {
        return toolError(spent);
      }
      budget = spent.budget;
    }
  }
  if (dryRun || (cast && rounds !== null)) {
    const short = rule ? chargesShort(carried, rule, count) : null;
    if (short) {
      return { error: `${short} Nothing was spent.`, refused: "rules" };
    }
  }
  if (dryRun) {
    return { ok: true, dryRun: true, used: carried.name };
  }
  // Begun now, paid when done: a casting whose concentration breaks spends
  // nothing of the item, as one from a slot spends no slot.
  if (cast && encounter && rounds !== null) {
    const begun = beginHeldCasting(campaign, turnId, sheet, encounter, budget ? { budget } : null, { name: cast.spell, facts, slotLevel: null, ritual: false, rounds, fromRing: carried.name });
    return { ...begun, used: carried.name, note: `${cast.spell} takes effect when this casting is complete, and ${carried.name} spends what it costs then.` };
  }
  // An item with no charges spends none: it is only gone when the cast uses
  // it up.
  // An artificer's Spell-Refueling Ring recovers a spent slot of 3rd level
  // or lower (src/lib/dm/infusion-charges.ts): with none spent it is not used.
  // SRD 5.1, Pearl of Power: "regain one expended spell slot. If the
  // expended slot was of 4th level or higher, the new slot is 3rd level":
  // read as the ring reads it, the highest spent slot of 3rd level or lower.
  // A workshop copy of the pearl is the row it runs as (item-row.ts itemRunsAs).
  const refuelling = infusionOf(carried)?.def.name === "Spell-Refueling Ring" || (matchMagicItem(carried) ?? magicItemNamed(itemRunsAs(carried) ?? ""))?.name === "Pearl of Power";
  const refuel = refuelling ? refuelLevel(sheet) : null;
  if (refuelling && !refuel) {
    return { error: `${sheet.name} has no spent spell slot of 3rd level or lower for ${carried.name} to recover. Nothing was spent.`, refused: "rules" };
  }
  const math = rule ? spendChargesMath(carried, rule, count) : { charges: 0, destroyed: Boolean(cast?.usesUp), notes: [] as string[] };
  if ("error" in math) {
    return { ...toolError(math), error: `${math.error} Nothing was spent.` };
  }
  if (encounter && budget) {
    storeBudget(encounter, budget);
  }
  readied?.release();
  if ("initial" in math && math.initial) {
    publishRoll(campaign, sheet, dieSaid("charges_held", { from: itemUsed(carried) }), math.initial);
  }
  if ("d20" in math && math.d20) {
    publishRoll(campaign, sheet, dieSaid("last_charge", { from: itemUsed(carried) }), math.d20);
  }
  if ("regained" in math && math.regained) {
    publishRoll(campaign, sheet, dieSaid("regained_on_20", { from: itemUsed(carried) }), math.regained);
  }
  if ("overuse" in math && math.overuse) {
    publishRoll(campaign, sheet, dieSaid("used_before_dawn", { from: itemUsed(carried) }), math.overuse);
  }
  const destroyed = math.destroyed || Boolean(cast?.usesUp);
  const becomes = "becomes" in math ? math.becomes : undefined;
  if (rule || destroyed) {
    const spent = equipmentAfterSpend(sheet.equipment, carried, math.charges, destroyed, becomes);
    const bead = cast && beadsOf(carried.name) ? beadForSpell(cast.spell) : null;
    const at = sheet.equipment.indexOf(carried);
    // SRD 5.1, Horn of Valhalla: "Once you use the horn, it can't be used
    // again until 7 days have passed": the wait runs from the minute it
    // emptied (item-charges.ts daysWaitOver).
    // Frost Brand's hour and a djinni's 24 the same way (ChargeRule.regainHours).
    const waits = (rule?.regainDays || rule?.regainHours) && !destroyed && !becomes && math.charges === 0 ? getClock(campaign.id).instant : null;
    const equipment = spent.map((item, index) => {
      if (index !== at) return item;
      const beaded = bead && !destroyed && !becomes ? { ...item, beadsSpent: [...(item.beadsSpent ?? []), bead] } : item;
      const powered = power && gatesCast && !destroyed && !becomes ? withPowerSpent(beaded, power) : beaded;
      return waits !== null ? { ...powered, emptiedAt: waits } : powered;
    });
    writeCharges(campaign.id, sheet, equipment, "use_item", rule ? `${carried.name}: ${chargeNoun(rule, count)}` : `${carried.name}: used up`, turnId);
  }
  if (refuel) {
    recoverSlot(campaign, sheet.id, refuel);
  }
  // A use past the last one paid with the user's own saving throw (Ring of
  // X-ray Vision: DC 15 Constitution or a level of exhaustion).
  const strain = "overuseSave" in math && math.overuseSave ? overuseStrain(campaign, turnId, sheet.id, carried, math.overuseSave) : null;
  // The score and its maximum rise together (book-study.ts).
  const studied = reading && !destroyed ? studyBook(campaign, sheet.id, carried.name, reading, turnId) : null;
  // The check the cast waits on (Amulet of the Planes); a failure casts
  // nothing, and the item's text says what happens instead.
  const check = cast?.check && !("failed" in math && math.failed) ? rollCastCheck(campaign, sheet, cast.check, checkSaid("item_check", { from: itemUsed(carried), named: true })) : null;
  const casts = cast && !("failed" in math && math.failed) && (!check || check.success) ? cast : null;
  // An item with no save DC or attack bonus of its own uses its wielder's.
  const own = casts && !casts.dc && !casts.attackBonus ? userSpellNumbers(sheet) : null;
  if (casts) {
    // What comes back if the cast never happens. A last charge's die that took the
    // item has fallen for the table to see, and is not taken back.
    const fellToDie = "d20" in math && math.d20 && (math.destroyed || becomes);
    const given = rule && !("regained" in math && math.regained) ? chargesLeft(carried, rule, "initial" in math ? math.initial?.total : undefined) - math.charges : 0;
    recordItemCast(sheet.id, {
      spell: casts.spell,
      level: casts.level,
      item: carried.name,
      ...own,
      ...(casts.dc ? { saveDc: casts.dc } : {}),
      ...(casts.attackBonus ? { attackBonus: casts.attackBonus } : {}),
      ...(casts.selfOnly ? { selfOnly: true } : {}),
      ...(fellToDie || !(given > 0 || destroyed) ? {} : { paid: { row: carried, ...(destroyed ? {} : { charges: given }) } }),
      turnId,
    });
    if (encounter && !readied && !finishing) {
      markItemSpellOnTurn(campaign.id, sheet, casts.level, kind);
    }
  }
  const most = rule ? chargeMax(rule) : 0;
  const saveDc = casts ? (casts.dc ?? own?.saveDc) : undefined;
  const attackBonus = casts ? (casts.attackBonus ?? own?.attackBonus) : undefined;
  const numbers = () => [saveDc ? `save DC ${saveDc}` : "", attackBonus ? `spell attack +${attackBonus}` : ""].filter(Boolean).join(", ");
  return {
    ok: true,
    used: carried.name,
    ...(rule
      ? {
          chargesSpent: count,
          chargesLeft: destroyed || becomes ? 0 : math.charges,
          ...(most ? { chargesMax: most } : {}),
        }
      : {}),
    ...(destroyed ? { destroyed: true } : {}),
    ...(becomes ? { becomes } : {}),
    ...(rule?.daily ? { power: rule.daily } : {}),
    ...(refuel ? { recovered: `one spent level ${refuel} spell slot` } : {}),
    ...(casts
      ? { spellCast: casts.spell, spellLevel: casts.level, ...(saveDc ? { saveDc } : {}), ...(attackBonus ? { attackBonus } : {}) }
      : cast
        ? { spellCast: false }
        : {}),
    note: [
      // A spell the item casts at will (Staff of the Woodlands' pass
      // without trace, a Hat of Disguise) spends no charge.
      !rule
        ? destroyed
          ? `${carried.name} is used up.`
          : `No charge is spent: ${carried.name} casts it at will.`
        : strain
          ? strain
          : count === 0
          ? `No charge is spent; ${math.charges} left.`
          : `${chargeNoun(rule, count)} spent; ${destroyed ? "the item is gone" : becomes ? `the item is a ${becomes} now` : `${math.charges} left`}${
              !destroyed && !becomes && regainWhen(rule) ? `, ${rule.regain && rule.regain !== "all" ? rule.regain : "all"} back ${regainWhen(rule)}` : ""
            }.`,
      ...math.notes,
      check && cast?.check
        ? `${ABILITY_WORD[cast.check.ability]} check ${check.total} against DC ${cast.check.dc}: ${check.success ? "a success" : `a failure, and ${cast.spell} is not cast. Narrate what the item's text says a failure does`}.`
        : "",
      casts
        ? `${sheet.name} casts ${casts.spell} at level ${casts.level} from ${carried.name}${numbers() ? ` (${numbers()})` : ""}. Resolve it now with the spell's own tool (aoe_damage, cast_at_enemy, heal, cast_buff) naming the spell: that cast spends no slot and uses the item's numbers.`
        : cast
          ? ""
          : studied ?? "No spell slot is spent. Resolve what the item does with the tool for it (aoe_damage, apply_damage, set_condition, heal) and narrate it.",
    ].filter(Boolean).join(" "),
  };
}

// The casting from an item held to its end (long-casting.ts finishCasting):
// what the item costs is spent now, and its credit waits for the spell's tool.
// Registered on globalThis: long-casting.ts cannot import this module.
globalThis.__odmItemCastingDone = (campaign, sheet, itemName, spell) => {
  const out = chargedItemUse(campaign, "", sheet, itemName, undefined, spell, { finishing: true });
  if (!out) {
    return `${sheet.name} no longer carries ${itemName}`;
  }
  return typeof out.error === "string" ? out.error : out.spellCast === false ? `${itemName} failed to cast it` : null;
};
