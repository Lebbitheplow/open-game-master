// What drinking a potion or reading a scroll does, beyond a healing potion's
// dice (src/lib/dm/item-logic.ts): the SRD potions mapped onto the engines
// that already hold the effect, and the spell scroll's rules. use_item asks
// consumableRefusal before anything is spent and applyConsumable once the
// item is used up (src/lib/dm/mutations.ts).
//
// SRD 5.1, Potions: Heroism, 10 temporary hit points and the bless spell for
// an hour; Giant Strength, the Strength score of the giant for an hour;
// Invisibility, invisible for an hour; Resistance, resistance to one damage
// type for an hour; Speed, the haste spell for a minute; Growth and
// Diminution, enlarge or reduce for 1d4 hours; Vitality, all exhaustion gone
// and cured of disease and poison; Poison, 3d6 poison and a DC 13
// Constitution save against being poisoned for an hour.
// SRD 5.1, Elixir of Health: cures any disease and removes the blinded,
// deafened, paralyzed and poisoned conditions.
// Spell Scroll: a spell on your class's list can be read; one of a higher
// level than you can cast needs an ability check with your spellcasting
// ability, DC 10 + the spell's level, and a failure wastes the scroll; a
// spell off your list is unintelligible.

import { recordRoll } from "@/lib/dm/roll-record";
import { usedAsName } from "@/lib/srd/item-row";
import { normalizeWhenUsed, type WhenUsed } from "@/lib/homebrew/when-used";
import { checkParts, checkSaid, dieParts, dieSaid, forcedSaveParts, itemUsed, saidCheckParts, saveParts, saveSaid, sheetTarget, thrownSaid, type SaveSaid } from "@/lib/roll-parts";
import { coatWithPoison, poisonCoatRefusal } from "@/lib/dm/attack-onhit";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { removeConditions, withTempHpClaim, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { VITAL_HIT_DICE } from "@/lib/dm/hit-dice";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { resolveRollExpression, type RollArgs } from "@/lib/dm/rolls";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { checklistSpell } from "@/lib/srd/spell-lists";
import { highestSlotLevel, scrollCheckDc, scrollNumbers, scrollSpell, scrollUnreadable, type ScrollFactsOf } from "@/lib/srd/scrolls";
// The credits live in the database on the server (src/lib/db/item-cast-credits.ts).
import "@/lib/db/item-cast-credits";
import { recordItemCast } from "@/lib/srd/item-cast-credit";
import { markItemSpellOnTurn } from "@/lib/dm/item-casts";
import { casterStateProblem } from "@/lib/dm/cast-rules";
import { afflictCondition, afflictionConditionsFor } from "@/lib/dm/afflictions";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { sourceDamage, wordedCard } from "@/lib/dm/roll-card";
import { itemSource } from "@/lib/roll-sources";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { hasItemTag, usedAsRow, type TaggedItem } from "@/lib/srd/item-tags";
import { findSpellByName } from "@/lib/content";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { scrollCastLevel } from "@/lib/srd/ar-ws-conjured";
import { sheetSpellAuthors, spellAuthorsFor } from "@/lib/dm/spell-authors";

// A carried scroll and the spell it holds (the inventory entry's `spell`).
type ScrollItem = TaggedItem & { spell?: string; conjured?: EquipmentItem["conjured"] };

// The SRD's antitoxin row, every spelling of it (src/lib/srd/adventuring-gear.ts).
const ANTITOXIN = matchGear("Antitoxin (vial)");

// Sight rot's cure, by the names the SRD gives it (Diseases, Sight Rot).
const EYEBRIGHT = new Set(["eyebright", "eyebright ointment"]);

type PotionPlan =
  | { kind: "vitality" }
  | { kind: "health" }
  | { kind: "heroism" }
  | { kind: "giant"; score: number }
  // `hoursDice`: the duration is rolled when the potion is drunk, as a card.
  | { kind: "condition"; condition: string; minutes: number; hoursDice?: string }
  | { kind: "poison" }
  // A flying speed equal to the drinker's walking speed (Potion of Flying).
  | { kind: "flying"; minutes: number }
  | { kind: "narrated" };

// The SRD potions the engines hold the effect of, by the row's name; the
// kinds with a table (a giant's Strength, a resistance) are read from the
// row (src/lib/srd/item-tags.ts).
const POTION_PLANS: Record<string, PotionPlan> = {
  "potion of vitality": { kind: "vitality" },
  "elixir of health": { kind: "health" },
  "potion of heroism": { kind: "heroism" },
  "potion of invisibility": { kind: "condition", condition: "invisible", minutes: 60 },
  "potion of speed": { kind: "condition", condition: "hasted", minutes: 1 },
  "potion of growth": { kind: "condition", condition: "enlarged", minutes: 0, hoursDice: "1d4" },
  "potion of diminution": { kind: "condition", condition: "reduced", minutes: 0, hoursDice: "1d4" },
  "potion of poison": { kind: "poison" },
  // SRD 5.1: Climbing, "a climbing speed equal to your walking speed for 1
  // hour"; Water Breathing, "breathe underwater for 1 hour"; Gaseous Form,
  // "the effect of the gaseous form spell for 1 hour (no concentration
  // required)"; Flying, "a flying speed equal to your walking speed for 1
  // hour and can hover"; Oil of Slipperiness, "as if under the effect of a
  // freedom of movement spell for 8 hours". Narrated before, so the board
  // charged the climber double, the drowning hazard drowned the drinker and
  // flight never left the ground.
  "potion of climbing": { kind: "condition", condition: "climbing speed", minutes: 60 },
  "potion of water breathing": { kind: "condition", condition: "water breathing", minutes: 60 },
  "potion of gaseous form": { kind: "condition", condition: "gaseous form", minutes: 60 },
  "potion of flying": { kind: "flying", minutes: 60 },
  "oil of slipperiness": { kind: "condition", condition: "freedom of movement", minutes: 480 },
};

// What a potion does, from the row it names, or null for anything that is
// not a potion (a healing potion keeps its own path). A potion whose effect
// the engines do not hold is narrated.
//
// A workshop item's own "When used" comes first (src/lib/homebrew/
// when-used.ts): its author said what it does, whatever row it runs as.
export function potionPlan(item: TaggedItem): PotionPlan | null {
  const own = item.identified === false ? null : normalizeWhenUsed(item.gear?.whenUsed);
  if (own) {
    return planOf(own);
  }
  const row = usedAsRow(item);
  if (row?.potion?.strength) {
    return { kind: "giant", score: row.potion.strength };
  }
  if (row?.potion?.resists) {
    // The engine's timed resistance to one type (paramResistance).
    return { kind: "condition", condition: `protection from energy (${row.potion.resists})`, minutes: 60 };
  }
  const plan = row ? POTION_PLANS[textKey(row.name)] : undefined;
  return plan ?? (hasItemTag(item, "potion") ? { kind: "narrated" } : null);
}

// A "When used" in the plan the potions are run by. An antitoxin's
// advantage is the mark every save against poison reads (trait-rules.ts).
function planOf(own: WhenUsed): PotionPlan {
  switch (own.kind) {
    case "condition":
      return { kind: "condition", condition: own.condition, minutes: own.minutes };
    case "resistance":
      return { kind: "condition", condition: `protection from energy (${own.type})`, minutes: own.minutes };
    case "antitoxin":
      return { kind: "condition", condition: "antitoxin", minutes: 60 };
    case "flying":
      return { kind: "flying", minutes: own.minutes };
    case "giant":
      return { kind: "giant", score: own.score };
    default:
      return { kind: own.kind };
  }
}

export { scrollNumbers, scrollSpell };

// The spell a tool gives a scroll, as the spell lists name it, or why it
// cannot: only a scroll holds one, and only a spell the table knows (the
// pack's or the table's homebrew, else the bundled checklist of every official
// spell, which an install without the pack still has).
export function scrollSpellFor(
  campaign: Campaign,
  item: TaggedItem,
  spell: string | undefined,
  what: string,
): { spell?: string } | ToolError {
  if (!spell?.trim()) {
    return {};
  }
  if (!hasItemTag(item, "scroll")) {
    return { error: `${what}: spell is for a spell scroll; give "${item.name}" the tag scroll, or leave spell out. Nothing changed.`, retry: true };
  }
  const known = findSpellByName(spell, spellAuthorsFor(campaign)) ?? checklistSpell(spell);
  // A spell is read as making the item a scroll (sentItemTags), so loot a
  // model misfiled there ("art_object" on a gilded figurine, play-test
  // 2026-12-19) lands here: the refusal names the way out as well, or the
  // model gives up and the item paid for never reaches the sheet.
  if (!known) {
    return {
      error: `${what}: no spell called "${spell}" is known; name it as the spell lists do. spell is only for a spell scroll: if "${item.name}" is none, leave spell out and send tags naming what it is (tags [] when none fits). Nothing changed.`,
      retry: true,
    };
  }
  return { spell: known.name };
}

// The spell a scroll holds as its reader's table knows it: the pack's or the
// table's workshop spell, else the bundled checklist. Read by the checklist
// alone, a scroll of a homebrew 5th-level spell was read by anyone as a
// 1st-level one, with no check and on no class's list.
export function scrollSpellFacts(authors: string[]): ScrollFactsOf {
  return (spell) => findSpellByName(spell, authors) ?? checklistSpell(spell);
}

// A refusal that must come before the item is spent: a scroll whose spell
// is not on the reader's class list cannot be read, and stays in the pack.
export function consumableRefusal(sheet: CharacterSheet, item: ScrollItem): ToolError | null {
  const factsOf = scrollSpellFacts(sheetSpellAuthors(sheet));
  // A vial of basic poison needs a weapon to coat (src/lib/dm/attack-onhit.ts).
  const coat = poisonCoatRefusal(sheet, item);
  if (coat) {
    return coat;
  }
  const unreadable = scrollUnreadable(sheet, item, factsOf);
  if (unreadable) {
    return { error: unreadable, refused: "rules" };
  }
  // Reading a scroll casts its spell, which a raging barbarian or a druid in a
  // beast form cannot do (cast-rules.ts casterStateProblem): asked before the
  // scroll is spent, as a wand's charge is (item-use.ts).
  const unable = scrollSpell(item) ? casterStateProblem(sheet) : null;
  if (unable) {
    return { ...unable, error: `${unable.error} The scroll stays in the pack.` };
  }
  // A scroll above what they can cast needs a spellcasting ability check.
  // One that cannot be made at all (no spellcasting ability on the sheet)
  // leaves the scroll unread and whole, rather than spent on a check of 0.
  const dc = scrollCheckDc(sheet, item, factsOf);
  if (dc !== null && sheet.spellcasting) {
    const resolved = resolveRollExpression({ kind: "ability_check", ability: sheet.spellcasting.ability, dc } as unknown as RollArgs, sheet);
    if ("error" in resolved) {
      const name = factsOf(scrollSpell(item) ?? "")?.name ?? scrollSpell(item);
      return { error: `${sheet.name} cannot make the spellcasting ability check a scroll of ${name} needs (${resolved.error}); the scroll stays in the pack.`, refused: "rules" };
    }
  }
  return null;
}

const HEROISM_TEMP_HP = 10;

function condition(campaign: Campaign, turnId: string, target: CharacterSheet, name: string, minutes: number, reason: string) {
  const fresh = getSheetById(target.id) ?? target;
  return handleSetCondition(campaign, turnId, fresh, { condition: name, minutes: Math.min(1440, minutes) }, reason, {
    spellEffect: { source: "item" },
  });
}

function write(campaign: Campaign, sheet: CharacterSheet, patch: Parameters<typeof patchSheet>[1]) {
  const updated = patchSheet(sheet.id, patch);
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// The effect of a potion or scroll just used up, applied to its target.
// Returns what to add to use_item's result, or null when the engine holds
// nothing beyond the item being spent.
export function applyConsumable(
  campaign: Campaign,
  turnId: string,
  user: CharacterSheet,
  target: CharacterSheet,
  item: ScrollItem,
): Record<string, unknown> | null {
  const itemName = item.name;
  const reason = itemName;
  const spell = scrollSpell(item);
  if (spell) {
    return readScroll(campaign, turnId, user, spell, item);
  }
  const coated = coatWithPoison(campaign, user, item);
  if (coated) {
    return coated;
  }
  // Eyebright ointment on the eyes before a long rest keeps sight rot from
  // worsening; three doses cure it (src/lib/dm/afflictions.ts).
  // A workshop copy is used up as the row it runs as (src/lib/srd/item-row.ts usedAsName).
  const row = usedAsName(item);
  if (EYEBRIGHT.has(textKey(row))) {
    afflictCondition(campaign, turnId, target.id, "eyebright ointment", { source: "Eyebright ointment" });
    return { effect: `${target.name}'s eyes are dressed with Eyebright: their sight rot does not worsen after the next long rest.` };
  }
  // Antitoxin: advantage on saves against poison for an hour, read by every
  // save against poison (src/lib/srd/trait-rules.ts). "It confers no
  // benefit to undead or constructs": a character sheet is neither.
  // A workshop draught whose "When used" is an antitoxin's reads the same.
  if ((ANTITOXIN && matchGear(row) === ANTITOXIN) || (item.identified !== false && normalizeWhenUsed(item.gear?.whenUsed)?.kind === "antitoxin")) {
    const drunk = condition(campaign, turnId, target, "antitoxin", 60, reason);
    return "error" in drunk
      ? { effect: `No effect: ${String(drunk.error)}` }
      : { effect: `${target.name} has advantage on saving throws against poison for an hour.` };
  }
  const plan = potionPlan(item);
  if (!plan) {
    return null;
  }
  const sheet = getSheetById(target.id) ?? target;
  // Every disease the engine holds (src/lib/dm/afflictions.ts).
  const diseases = ["diseased", "disease", ...afflictionConditionsFor(campaign.id, sheet, "disease")];
  switch (plan.kind) {
    case "vitality": {
      const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, ["poisoned", ...diseases]);
      write(campaign, sheet, { exhaustion: 0, conditions: cleared.conditions, conditionMeta: cleared.meta });
      // "For the next 24 hours, you regain the maximum number of hit points
      // for any Hit Die you spend": a day's mark the hit dice read
      // (src/lib/dm/hit-dice.ts). Without it the potion's second half was lost.
      condition(campaign, turnId, sheet, VITAL_HIT_DICE, 24 * 60, reason);
      return { effect: `${sheet.name}'s exhaustion is gone, and any poison or disease with it. For 24 hours every Hit Die they spend heals its maximum.` };
    }
    case "health": {
      const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, ["blinded", "deafened", "paralyzed", "poisoned", ...diseases]);
      write(campaign, sheet, { conditions: cleared.conditions, conditionMeta: cleared.meta });
      return { effect: `${sheet.name} is cured of any disease, and no longer blinded, deafened, paralyzed or poisoned.` };
    }
    case "heroism": {
      const pool = sheet.tempHp ?? 0;
      write(campaign, sheet, { tempHp: Math.max(pool, HEROISM_TEMP_HP) });
      condition(campaign, turnId, sheet, "blessed", 60, reason);
      // "10 temporary hit points that last for 1 hour" (SRD 5.1): the potion's
      // bless claims the pool it gave, so the two end together
      // (src/lib/db/sheets.ts). Unclaimed, they lasted until a long rest.
      const blessed = getSheetById(sheet.id);
      const laid = blessed?.conditions.find((name) => isConditionNamed(name, "blessed"));
      if (pool < HEROISM_TEMP_HP && blessed && laid && blessed.tempHp === HEROISM_TEMP_HP) {
        write(campaign, blessed, { conditionMeta: withTempHpClaim(blessed.conditionMeta as ConditionMetaMap, laid, { spell: "", source: "item" }, HEROISM_TEMP_HP) });
      }
      return { effect: `${sheet.name} gains 10 temporary hit points and is blessed for an hour.` };
    }
    case "giant": {
      condition(campaign, turnId, sheet, `giant strength (${plan.score})`, 60, reason);
      return { effect: `${sheet.name}'s Strength is ${plan.score} for an hour (if it was lower).` };
    }
    case "condition": {
      const minutes = plan.hoursDice ? 60 * wordedCard(campaign, null, sheet.id, "custom", dieParts(dieSaid("hours_lasts", { from: itemUsed(item) })), plan.hoursDice, null).total : plan.minutes;
      const applied = condition(campaign, turnId, sheet, plan.condition, minutes, reason);
      return "error" in applied
        ? { effect: `No effect: ${String(applied.error)}` }
        : { effect: `${sheet.name} is ${plan.condition} for ${minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minute${minutes === 1 ? "" : "s"}`}.` };
    }
    case "flying": {
      // "flying (N ft)" flies that far (src/lib/battlemap/types.ts
      // flyingSpeedOf), and magic holds it up (flight-logic.ts aloftByMagic).
      const feet = Math.max(5, sheet.speed ?? 30);
      const applied = condition(campaign, turnId, sheet, `flying (${feet} ft)`, plan.minutes, reason);
      return "error" in applied ? { effect: `No effect: ${String(applied.error)}` } : { effect: `${sheet.name} can fly at ${feet} feet, and hover, for an hour; if the hour ends aloft they fall.` };
    }
    case "poison": {
      // Nobody rolled it: the roll is the draught's, and the drinker its target.
      const damage = sourceDamage(campaign, null, itemSource(itemName), { characterId: sheet.id, targets: [sheetTarget(sheet)] }, thrownSaid("plain", "3d6", { type: "poison" }));
      const hurt = applyPcDamage(campaign, turnId, sheet, { amount: damage.total, type: "poison", reason });
      const save = rollSave(campaign, getSheetById(sheet.id) ?? sheet, 13, saveSaid("vs", itemUsed(item), { named: true }));
      if (save.success) {
        return { effect: `It was poison: ${damage.total} poison damage.`, ...hurt };
      }
      const course = poisonCourse(campaign, turnId, sheet.id, item);
      if (course.rounds > 0) {
        handleSetCondition(campaign, turnId, getSheetById(sheet.id) ?? sheet, { condition: "poisoned", rounds: course.rounds }, reason, { spellEffect: { source: "item" } });
      }
      return { effect: `It was poison: ${damage.total} poison damage, then ${course.line}`, ...hurt };
    }
    default:
      return null;
  }
}

// SRD 5.1, Potion of Poison, after a failed save: "At the start of each of
// your turns while you are poisoned in this way, you take 3d6 poison damage.
// At the end of each of your turns, you can repeat the saving throw. On a
// successful save, the poison damage you take on your subsequent turns
// decreases by 1d6. The poison ends when the damage decreases to 0." The
// engine once left the drinker poisoned for an hour after the first 3d6 and
// dealt nothing more. Rolled through at once, as Burnt Othur Fumes' turns
// are (affliction-poisons.ts); a drinker who drops to 0 stops it there.
// Returns the turns it lasted and the line for the result.
function poisonCourse(campaign: Campaign, turnId: string, sheetId: string, item: ScrollItem): { rounds: number; line: string } {
  const itemName = item.name;
  let dice = 3;
  let rounds = 0;
  let dealt = 0;
  while (dice > 0 && rounds < 30) {
    const before = getSheetById(sheetId);
    if (!before || before.deathSaves?.dead || before.currentHp <= 0) {
      break;
    }
    rounds += 1;
    const hit = sourceDamage(campaign, null, itemSource(itemName), { characterId: before.id, targets: [sheetTarget(before)] }, thrownSaid("at_turn", `${dice}d6`, { type: "poison", at: rounds }));
    dealt += hit.total;
    applyPcDamage(campaign, turnId, before, { amount: hit.total, type: "poison", reason: itemName });
    const after = getSheetById(sheetId);
    if (!after || after.deathSaves?.dead || after.currentHp <= 0) {
      break;
    }
    if (rollSave(campaign, after, 13, saveSaid("at_turn", itemUsed(item), { named: true, at: rounds })).success) {
      dice -= 1;
    }
  }
  const end = dice === 0 ? ", until it ran out" : (getSheetById(sheetId)?.currentHp ?? 0) <= 0 ? ", until they fell" : "";
  return {
    rounds,
    line: `${dealt} more over ${rounds} turn${rounds === 1 ? "" : "s"} (3d6 at the start of each, 1d6 less after each DC 13 Constitution save made)${end}; poisoned for those turns. Rolled and applied by the server.`,
  };
}

// `said`: the save's words, in fields (issue #1064, src/lib/roll-parts.ts
// saveSaid).
function rollSave(campaign: Campaign, sheet: CharacterSheet, dc: number, said: SaveSaid): { success: boolean } {
  const resolved = resolveRollExpression(
    { kind: "saving_throw", ability: "con", dc } as unknown as RollArgs,
    sheet,
    { ...rollExtrasFor(campaign, sheet, "saving_throw"), keepHeldDie: heldDieWaits(sheet, dc) },
  );
  if ("error" in resolved || "autoFail" in resolved) {
    return { success: false };
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // The drinker's own save (src/lib/dm/character-roll.ts).
  const parts = forcedSaveParts(resolved.parts ?? saveParts("con"), said, said.named ? sheetTarget(sheet) : null);
  const outcome = rollCharacterD20(campaign, sheet, { kind: "saving_throw", expression: resolved.expression, parts, dc, settleHeldDie: heldDieWaits(sheet, dc) });
  recordRoll({ campaignId: campaign.id, characterId: sheet.id, requestedBy: "dm", kind: "saving_throw", parts, dc, result: outcome });
  return { success: outcome.total >= dc };
}

// Reading a scroll the reader's class can cast from: a spell above what they
// can cast needs a check against DC 10 + its level first.
function readScroll(campaign: Campaign, turnId: string, reader: CharacterSheet, spell: string, scroll: ScrollItem): Record<string, unknown> {
  const known = scrollSpellFacts(spellAuthorsFor(campaign))(spell);
  const own = known?.level ?? 1;
  // A Master Scrivener's scroll is cast one level higher, with the table's
  // numbers for that level (src/lib/srd/ar-ws-conjured.ts).
  const level = scrollCastLevel(scroll, own);
  const numbers = scrollNumbers(level);
  const name = known?.name ?? spell;
  if (own > highestSlotLevel(reader) && reader.spellcasting) {
    const dc = 10 + own;
    const resolved = resolveRollExpression(
      { kind: "ability_check", ability: reader.spellcasting.ability, dc } as unknown as RollArgs,
      reader,
      { ...rollExtrasFor(campaign, reader, "ability_check"), keepHeldDie: heldDieWaits(reader, dc) },
    );
    let total = 0;
    if (!("error" in resolved) && !("autoFail" in resolved)) {
      spendRollCarriers(campaign.id, reader.id, resolved.spendInspiration);
      // The reader's own check (src/lib/dm/character-roll.ts).
      // Its words, in fields (issue #1064): the scroll's spell is said as a
      // cast is, so a French table reads its name in French.
      const parts = saidCheckParts(resolved.parts ?? checkParts({ ability: reader.spellcasting.ability }), checkSaid("read_scroll", { from: name }), sheetTarget(reader));
      const outcome = rollCharacterD20(campaign, reader, { kind: "ability_check", expression: resolved.expression, parts, dc, settleHeldDie: heldDieWaits(reader, dc) });
      total = outcome.total;
      recordRoll({ campaignId: campaign.id, characterId: reader.id, requestedBy: "dm", kind: "ability_check", parts, dc, result: outcome });
    }
    if (total < dc) {
      return {
        spellCast: false,
        effect: `${reader.name} fails to read the scroll of ${name} (check ${total} against DC ${dc}); the magic is lost and the scroll crumbles.`,
      };
    }
  }
  // The spell is cast from the scroll: the tool that resolves it next spends
  // no slot and uses the scroll's numbers (src/lib/srd/item-cast-credit.ts).
  recordItemCast(reader.id, { spell: name, level, item: `Spell Scroll (${name})`, saveDc: numbers.saveDc, attackBonus: numbers.attackBonus, paid: { row: scroll as EquipmentItem }, turnId });
  // A spell cast, for the bonus-action spell rule (item-casts.ts); a failed
  // check above cast nothing and marks nothing.
  markItemSpellOnTurn(campaign.id, reader, own, "action");
  return {
    spellCast: name,
    spellLevel: level,
    saveDc: numbers.saveDc,
    attackBonus: numbers.attackBonus,
    effect: `${reader.name} casts ${name} from the scroll: no spell slot and no material component. Resolve it now with the spell's own tool (aoe_damage, cast_at_enemy, heal, cast_buff) naming ${name}: that cast spends no slot and uses the scroll's save DC ${numbers.saveDc} and attack bonus +${numbers.attackBonus}.`,
  };
}
