import { scrapOnAnyRest } from "@/lib/dm/genre-gb-ruins";
import { packProvides } from "@/lib/srd/genre-b-post-apocalyptic";
import { easeOrdeal } from "@/lib/dm/ordeal";
import { PORTENT, rollForetold } from "@/lib/dm/foretold-logic";
import { COSMIC_OMEN, omenOfFace, OMEN_SIDES } from "@/lib/dm/before-roll-logic";
import { rollExpression } from "@/lib/dice";
import { effectiveMaxHp, maxHpRiders, pruneMeta, removeConditionInstances, removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import type { RollResult } from "@/lib/dice";
import { RAGING, recoveringPrefix, resourceDef } from "@/lib/srd/class-resources";
import { TENDED } from "@/lib/dm/stabilize";
import { RALLIED } from "@/lib/dm/ar-wbf-feat-rally";
import { sessionForgotten } from "@/lib/dm/ar-wbf-bard-session-logic";
import { refillResources } from "@/lib/srd/resource-refills";
import { findClass, spellSlotsFor } from "@/lib/srd";
import { isMulticlass, slotTableFor } from "@/lib/srd/multiclass";
import { settlePreparation } from "@/lib/srd/spell-prep";
import { restVanished } from "@/lib/srd/ar-ws-spellbook";
import { withoutConjuredAtLongRest } from "@/lib/srd/ar-ws-conjured";
import { attunementProblem } from "@/lib/srd/magic-items";
import { rechargeAtLongRest } from "@/lib/srd/item-charge-rules";
import type { CharacterSheet, FullPatchSheetInput, HitDicePool } from "@/lib/schemas/sheet";
import { tracksEased } from "@/lib/srd/level-up-logic";
import { hitDiceLeft } from "@/lib/srd/hit-dice-left";

// Pure 5e rest math, database-free so scripts/test-rest-logic.mjs can
// exercise it directly.

// Recover `count` spent dice into per-class pools, biggest die first (the
// kindest deterministic order). Returns fresh pool objects.
function recoverPools(pools: HitDicePool[], count: number): HitDicePool[] {
  const next = pools.map((pool) => ({ ...pool }));
  const byDie = [...next].sort((a, b) => Number(b.die.slice(1)) - Number(a.die.slice(1)));
  let remaining = count;
  while (remaining > 0) {
    const pool = byDie.find((candidate) => candidate.spent > 0);
    if (!pool) {
      break;
    }
    pool.spent -= 1;
    remaining -= 1;
  }
  return next;
}

// Long rest: full HP, temp HP gone, dying cleared, all spell
// slots back to the class table, spells chosen for preparation now prepared,
// half the total hit dice (minimum 1) recovered, and one level of exhaustion
// removed. Who may take one (alive, at least 1 hit point, none in the last
// 24 hours) is the caller's to decide (rest-tools.ts).
// `keepExhaustion`: a character going without food or water under the
// supplies variant sleeps without losing a level (src/lib/dm/supplies.ts).
// The marks that last "until it finishes a rest", short or long: a Healer's
// kit may tend a creature again (stabilize.ts), and an Inspiring Leader rally
// it again (ar-wbf-feat-rally.ts). Both rest patches call this; the short
// rest once cleared neither, so a kit never tended twice in a day of short
// rests. Empty when the sheet carries no such mark.
// Read when a rest runs, never at load: stabilize.ts reaches this module
// again through the genre packmaster's rules (genre-b-post-apocalyptic.ts),
// and a list built at load found TENDED not yet set.
const restMarks = () => [TENDED, RALLIED];
function restMarksCleared(
  conditions: string[],
  meta: CharacterSheet["conditionMeta"],
): Pick<FullPatchSheetInput, "conditions" | "conditionMeta"> {
  if (!conditions.some((condition) => restMarks().includes(condition.toLowerCase()))) {
    return {};
  }
  const cleared = removeConditions(conditions, meta, restMarks());
  return { conditions: cleared.conditions, conditionMeta: cleared.meta };
}

export function longRestPatch(
  sheet: CharacterSheet,
  options: { keepExhaustion?: boolean } = {},
): FullPatchSheetInput {
  const recovered = Math.max(1, Math.floor(sheet.hitDice.total / 2));
  // 5e: a long rest reduces exhaustion by ONE level, not to zero. Legacy
  // string entries convert into the leveled field on the way through. The
  // level the character wakes with decides the maximum they wake at: level
  // 4 still halves it, level 3 no longer does.
  const legacyExhaustion = sheet.conditions.some((condition) =>
    condition.startsWith("exhaustion"),
  );
  const effectiveExhaustion = Math.max(sheet.exhaustion ?? 0, legacyExhaustion ? 1 : 0);
  const exhaustionAfter = options.keepExhaustion
    ? effectiveExhaustion
    : Math.max(0, effectiveExhaustion - 1);
  const patch: FullPatchSheetInput = {
    currentHp: effectiveMaxHp({ ...sheet, exhaustion: exhaustionAfter }),
    tempHp: 0,
    deathSaves: null,
    // Concentration is not cleared here: sleep ends it, and the spell with
    // it, through concentration.ts breakConcentration before this patch
    // (rest-tools.ts). Set to null here alone, the spell's effects ran on
    // with nobody holding them (LC-CONC-02).
    // Nobody sleeps through a night still shaped or still raging.
    wildShape: null,
    // Every limited-use class resource refills on a long rest.
    resources: refillResources(sheet.resources, "long", sheet),
    // Portent: "When you finish a long rest, roll two d20s", and last night's
    // numbers are gone.
    ...(sheet.resources?.[PORTENT] ? { foretold: rollForetold(Math.min(3, sheet.resources[PORTENT].max)) } : {}),
    // Cosmic Omen: a die is rolled as the rest ends, even for Weal and odd
    // for Woe, and the omen holds until the next long rest. The druid gets
    // no pick: the die decides (issue #908).
    ...(sheet.resources?.[COSMIC_OMEN] ? { omen: omenOfFace(rollExpression(`1d${OMEN_SIDES}`).total) } : {}),
  };
  // Multiclass sheets recover into their per-class pools (patchSheet keeps
  // the summed hitDice mirror in sync); single-class sheets patch the
  // single field exactly as before.
  if (sheet.hitDicePools?.length) {
    patch.hitDicePools = recoverPools(sheet.hitDicePools, recovered);
  } else {
    patch.hitDice = {
      ...sheet.hitDice,
      spent: Math.max(0, sheet.hitDice.spent - recovered),
    };
  }
  // A Master Scrivener's scroll "vanishes ... when you finish a long rest",
  // and no Arcane Abeyance bead outlasts the night (src/lib/srd/ar-ws-conjured.ts).
  const lasting = withoutConjuredAtLongRest(sheet.equipment);
  if (lasting) {
    patch.equipment = lasting;
  }
  // What an item gives back "when you finish a long rest" (SRD 5.1, Boots of
  // Speed's ten minutes), in the rest's own audited patch.
  const recharged = rechargeAtLongRest(patch.equipment ?? sheet.equipment);
  if (recharged) {
    patch.equipment = recharged;
  }
  // Bound creatures rest with their owner: a night restores a downed
  // companion or drake to full (a vanished familiar is already gone), and
  // ends what lasts until it finishes a long rest, as below for the owner
  // (a block's poison with no count, pet-condition-lay.ts).
  const restedPets = (sheet.pets ?? []).map((pet) => {
    let conditions = pet.conditions ?? [];
    let meta = (pet.conditionMeta ?? {}) as ConditionMetaMap;
    for (const name of conditions) {
      ({ conditions, meta } = removeConditionInstances(conditions, meta, name, (instance) => instance.untilLongRest === true || instance.untilRestEnds === true));
    }
    const ended = conditions.length !== (pet.conditions ?? []).length || JSON.stringify(meta) !== JSON.stringify(pet.conditionMeta ?? {});
    return pet.hp < pet.maxHp || ended ? { ...pet, hp: pet.maxHp, ...(ended ? { conditions, conditionMeta: meta } : {}) } : pet;
  });
  if (restedPets.some((pet, index) => pet !== sheet.pets[index])) {
    patch.pets = restedPets;
  }
  if (sheet.spellcasting) {
    // Slots created by Font of Magic vanish at the end of a long rest: for
    // classes with a known slot table, any max above the table's value (or a
    // whole level the table lacks) is a created slot and is clawed back.
    // Classes without a table (custom casters) keep their maxes untouched.
    // Multiclass sheets clamp against the SHARED multiclass table instead.
    const table = isMulticlass(sheet)
      ? slotTableFor(sheet)
      : spellSlotsFor(sheet.class, sheet.level, sheet.subclass, sheet.spellcasting?.progression);
    const hasTable = Object.keys(table).length > 0;
    // With a table the character wakes with exactly its slots: a sheet that
    // arrived short (an older client, a level-up that sent none) is made
    // whole, and a slot the table does not give is taken back.
    const rested = hasTable
      ? Object.entries(table).map(([level, max]): [string, { max: number; used: number }] => [
          level,
          { max, used: 0 },
        ])
      : Object.entries(sheet.spellcasting.slots).map(
          ([level, slot]): [string, { max: number; used: number }] => [
            level,
            { max: slot.max, used: 0 },
          ],
        );
    // The night is also when a prepared caster's new choices take hold:
    // spells waiting in `pending` become prepared (spell-prep.ts).
    patch.spellcasting = {
      // One with the Word: a spell gone from the book waits one rest fewer,
      // and comes back after its last (src/lib/srd/ar-ws-spellbook.ts).
      ...restVanished(settlePreparation(sheet.spellcasting)),
      slots: Object.fromEntries(rested.filter(([, slot]) => slot.max > 0)),
      // Pact Magic comes back with the night too.
      ...(sheet.spellcasting.pact
        ? { pact: { ...sheet.spellcasting.pact, used: 0 } }
        : {}),
    };
  }
  if (effectiveExhaustion > 0 || legacyExhaustion) {
    patch.exhaustion = exhaustionAfter;
    if (legacyExhaustion) {
      patch.conditions = sheet.conditions.filter(
        (condition) => !condition.startsWith("exhaustion"),
      );
      patch.conditionMeta = pruneMeta(patch.conditions, sheet.conditionMeta);
    }
  }
  Object.assign(patch, restMarksCleared(patch.conditions ?? sheet.conditions, patch.conditionMeta ?? sheet.conditionMeta));
  // A rage never survives the night, whatever its remaining rounds said.
  const conditions = patch.conditions ?? sheet.conditions;
  if (conditions.some((condition) => condition.toLowerCase() === RAGING)) {
    const cleared = removeConditions(conditions, patch.conditionMeta ?? sheet.conditionMeta, [
      RAGING,
    ]);
    patch.conditions = cleared.conditions;
    patch.conditionMeta = cleared.meta;
  }
  // A Spirit Session's spell goes with the long rest (ar-wbf-bard-session-logic.ts).
  Object.assign(patch, sessionForgotten(sheet, patch));
  // What lasts "until the target finishes a long rest" ends with it: a
  // wight's Life Drain, a succubus's kiss (condition-logic.ts untilLongRest).
  {
    let restedConditions = patch.conditions ?? sheet.conditions;
    let restedMeta = patch.conditionMeta ?? sheet.conditionMeta;
    let changed = false;
    for (const name of restedConditions) {
      const result = removeConditionInstances(restedConditions, restedMeta, name, (instance) => instance.untilLongRest === true || instance.untilRestEnds === true);
      if (result.removed) {
        changed = true;
        restedConditions = result.conditions;
        restedMeta = result.meta;
      }
    }
    if (changed) {
      patch.conditions = restedConditions;
      patch.conditionMeta = restedMeta;
    }
  }
  // Level Up's fatigue and strife ease a level each beside exhaustion, on the
  // same terms: its own rule wants a haven and Supply, which a 5.1 table does
  // not track, and needs neither for the first level.
  const tracks = options.keepExhaustion ? null : tracksEased(patch.conditions ?? sheet.conditions);
  if (tracks) {
    patch.conditions = tracks.conditions;
    patch.conditionMeta = pruneMeta(tracks.conditions, patch.conditionMeta ?? sheet.conditionMeta);
  }
  // Coming back from the dead eases by one a night (src/lib/dm/ordeal.ts).
  const eased = easeOrdeal(patch.conditions ?? sheet.conditions);
  if (eased.join("|") !== (patch.conditions ?? sheet.conditions).join("|")) {
    patch.conditions = eased;
    patch.conditionMeta = pruneMeta(eased, patch.conditionMeta ?? sheet.conditionMeta);
  }
  // A use that comes back after several long rests (Necrotic Husk and
  // Limited Wish: 1d4, src/lib/dm/reaction-counters.ts and resource-tools.ts):
  // its marker counts the nights, and the counter stays spent until the last
  // of them.
  for (const waiting of (patch.conditions ?? sheet.conditions).filter((name) => RECOVERING.test(name))) {
    const nights = Number(/\((\d+)\)/.exec(waiting)?.[1] ?? "1");
    const prefix = waiting.replace(/\s*\(\d+\)\s*$/, "").toLowerCase();
    const rest = (patch.conditions ?? sheet.conditions).filter((name) => name !== waiting);
    patch.conditions = nights > 1 ? [...rest, `${prefix} (${nights - 1})`] : rest;
    patch.conditionMeta = pruneMeta(patch.conditions, patch.conditionMeta ?? sheet.conditionMeta);
    const id = Object.keys(sheet.resources ?? {}).find((key) => {
      const def = resourceDef(key);
      return def ? recoveringPrefix(def.displayName) === prefix : false;
    });
    const held = id ? sheet.resources?.[id] : undefined;
    if (id && nights > 1 && held && patch.resources?.[id]) {
      patch.resources = { ...patch.resources, [id]: { ...held } };
    }
  }
  // "Regains all lost hit points" up to the maximum the rest itself leaves: a
  // Life Drain that ends with this rest gives its points back to the maximum
  // (patchSheet moves maxHp with the rider), and the current hit points come
  // up with it. Read from the maximum as the hero lay down, a drained hero
  // woke short by exactly what the drain had taken.
  const ridersBefore = maxHpRiders(sheet.conditions, sheet.conditionMeta as ConditionMetaMap);
  const ridersAfter = maxHpRiders(patch.conditions ?? sheet.conditions, (patch.conditionMeta ?? sheet.conditionMeta) as ConditionMetaMap);
  const restedMax = sheet.maxHp + (ridersAfter.bonus - ridersBefore.bonus) - (ridersAfter.drain - ridersBefore.drain);
  patch.currentHp = effectiveMaxHp({ ...sheet, maxHp: restedMax, exhaustion: exhaustionAfter });
  return patch;
}

// A counter waiting out its long rests: "necrotic husk recovering (2)".
const RECOVERING = / recovering \(\d+\)\s*$/i;

// Whether this character's spell slots come back on a SHORT rest. Warlock
// Pact Magic does; every other caster waits for the night. Missing this is
// why a warlock played at roughly half their intended power: longRestPatch
// refilled their slots and nothing else ever did.
// A single-class warlock stores pact slots in `slots`, so the whole field
// refills; a multiclass sheet tracks pact apart (spellcasting.pact) and
// only that refills, never the shared pool.
export function slotsRefillOnShortRest(
  sheet: Pick<CharacterSheet, "class"> & { classes?: CharacterSheet["classes"] },
): boolean {
  if (sheet.classes && sheet.classes.length > 1) {
    return false;
  }
  return findClass(sheet.class)?.casterType === "pact";
}

// Short rest: short-recharge resources (Ki, Second Wind, Action Surge,
// Channel Divinity, Wild Shape...) refill, and a pact caster's slots come
// back with them. Returns null when nothing changes so callers can skip the
// write.
export function shortRestResourcePatch(sheet: CharacterSheet): FullPatchSheetInput | null {
  // With the sheet, a counter's refill reads its level (Font of Inspiration).
  // The Pack Provides gives a spent Call the Wild back once a day
  // (src/lib/srd/genre-b-post-apocalyptic.ts).
  const refilled = refillResources(sheet.resources, "short", sheet);
  const provided = packProvides(sheet, refilled) ?? refilled;
  // One With the Ruins: Scrap Sense recharges on any rest (genre-gb-ruins.ts).
  const next = scrapOnAnyRest(sheet, provided) ?? provided;
  const changed = Object.entries(next).some(
    ([id, state]) => state.used !== sheet.resources?.[id]?.used,
  );
  const patch: FullPatchSheetInput = {};
  if (changed) {
    patch.resources = next;
  }
  // What lasts "until the rest ends" (Hearth of Moonlight and Shadow) ends
  // with a short rest as with a long one: it outlasted the rest before.
  let restedConditions = sheet.conditions;
  let restedMeta = sheet.conditionMeta;
  for (const name of sheet.conditions) {
    const result = removeConditionInstances(restedConditions, restedMeta, name, (instance) => instance.untilRestEnds === true);
    if (result.removed) {
      restedConditions = result.conditions;
      restedMeta = result.meta;
      patch.conditions = restedConditions;
      patch.conditionMeta = restedMeta;
    }
  }
  if (sheet.spellcasting?.pact && sheet.spellcasting.pact.used > 0) {
    // Multiclass warlock: the pact slots refill, the shared pool does not.
    patch.spellcasting = {
      ...sheet.spellcasting,
      pact: { ...sheet.spellcasting.pact, used: 0 },
    };
  } else if (sheet.spellcasting && slotsRefillOnShortRest(sheet)) {
    const slots = Object.fromEntries(
      Object.entries(sheet.spellcasting.slots).map(([level, slot]) => [
        level,
        { max: slot.max, used: 0 },
      ]),
    );
    const slotsChanged = Object.entries(sheet.spellcasting.slots).some(
      ([, slot]) => slot.used > 0,
    );
    if (slotsChanged) {
      patch.spellcasting = { ...sheet.spellcasting, slots };
    }
  }
  Object.assign(patch, restMarksCleared(sheet.conditions, sheet.conditionMeta));
  return Object.keys(patch).length ? patch : null;
}

// How many hit dice a short rest should spend for a character when the
// model does not specify: enough (by average die + CON) to climb above
// half HP, bounded by what they have left.
export function defaultShortRestDice(sheet: CharacterSheet, conMod: number): number {
  const available = hitDiceLeft(sheet);
  const ceiling = effectiveMaxHp(sheet);
  if (!available || sheet.currentHp <= 0 || sheet.currentHp >= Math.ceil(ceiling / 2)) {
    return 0;
  }
  const dieAverage = (Number(sheet.hitDice.die.slice(1)) + 1) / 2;
  const perDie = Math.max(1, dieAverage + conMod);
  const missing = Math.ceil(ceiling / 2) - sheet.currentHp;
  return Math.min(available, Math.max(1, Math.ceil(missing / perDie)));
}

// Dice expression for spending n hit dice: each die adds the CON modifier.
export function hitDiceExpression(die: string, count: number, conMod: number): string {
  const flat = conMod * count;
  const dice = `${count}${die}`;
  if (flat > 0) {
    return `${dice}+${flat}`;
  }
  if (flat < 0) {
    return `${dice}-${Math.abs(flat)}`;
  }
  return dice;
}

// Which dice a short-rest spend actually draws: biggest die first from the
// per-class pools on a multiclass sheet (matching how patchSheet reconciles
// the spent counter), the single die type otherwise.
export function shortRestDicePlan(
  sheet: Pick<CharacterSheet, "hitDice"> & { hitDicePools?: CharacterSheet["hitDicePools"] },
  count: number,
): Array<{ die: string; count: number }> {
  if (count < 1) {
    return [];
  }
  if (!sheet.hitDicePools?.length) {
    return [{ die: sheet.hitDice.die, count }];
  }
  const byDie = [...sheet.hitDicePools].sort(
    (a, b) => Number(b.die.slice(1)) - Number(a.die.slice(1)),
  );
  const plan: Array<{ die: string; count: number }> = [];
  let remaining = count;
  for (const pool of byDie) {
    const take = Math.min(Math.max(0, pool.total - pool.spent), remaining);
    if (take > 0) {
      const existing = plan.find((entry) => entry.die === pool.die);
      if (existing) {
        existing.count += take;
      } else {
        plan.push({ die: pool.die, count: take });
      }
      remaining -= take;
    }
    if (!remaining) {
      break;
    }
  }
  return plan;
}

// Dice expression for a mixed-die plan: every die still adds the CON mod.
export function hitDicePlanExpression(
  plan: Array<{ die: string; count: number }>,
  conMod: number,
): string {
  const dice = plan.map((entry) => `${entry.count}${entry.die}`).join("+");
  const total = plan.reduce((sum, entry) => sum + entry.count, 0);
  const flat = conMod * total;
  if (flat > 0) {
    return `${dice}+${flat}`;
  }
  if (flat < 0) {
    return `${dice}-${Math.abs(flat)}`;
  }
  return dice;
}

// What a rolled short rest heals. Each hit die heals its face plus the
// Constitution modifier, and never less than 0 for that die (SRD 5.1, Short
// Rest), so a low die cannot eat into a high one. The Song of Rest die, when
// the roll carries one, is the last dice term and lands whole: it adds no
// Constitution and nothing is taken from it.
export function hitDiceHealing(
  outcome: Pick<RollResult, "terms">,
  conMod: number,
  // How many extra dice ride at the end of the expression, outside the
  // Constitution modifier: Song of Rest's, Chef's.
  extraDice: boolean | number,
  // What a feat does to each hit die (src/lib/srd/feat-combat.ts
  // hitDieHealingFloor): Durable's least a die heals, Stalwart's addition.
  // Each die is held to them alone: Durable once floored the dice together,
  // so a 1 and a 10 healed 17 where the rule's floor on the 1 heals 19.
  // `times`: a Periapt of Wound Closure doubles what each die restores.
  // `highest`: each die counts its top face (a Potion of Vitality's day).
  perDie: { floor?: number; add?: number; times?: number; highest?: boolean } = {},
): number {
  const diceTerms = outcome.terms.filter((term) => term.kind === "dice");
  const count = typeof extraDice === "number" ? extraDice : extraDice ? 1 : 0;
  let extra = 0;
  for (let index = 0; index < count; index += 1) {
    const term = diceTerms.pop();
    extra += term && term.kind === "dice" ? term.subtotal : 0;
  }
  const fromDice = diceTerms
    .flatMap((term) => (term.kind === "dice" ? term.dice.map((die) => ({ ...die, top: term.sides })) : []))
    .filter((die) => die.kept)
    .reduce((sum, die) => sum + (Math.max(perDie.floor ?? 0, (perDie.highest ? die.top : die.value) + conMod) + (perDie.add ?? 0)) * (perDie.times ?? 1), 0);
  return fromDice + extra;
}

// Attuning takes "a short rest focused on only that item" (SRD 5.1,
// Attunement), so a rest turns the first item waiting as `attuning` into an
// attuned one, in pack order, and the others wait for a rest of their own.
// One the rules no longer allow (three at most, one copy, who the item names)
// simply stops waiting and takes no rest. Null when nothing waits.
export function settleAttuning(sheet: CharacterSheet): FullPatchSheetInput | null {
  if (!sheet.equipment.some((item) => item.attuning)) {
    return null;
  }
  let pack = sheet.equipment.map((item) => ({ ...item }));
  for (let index = 0; index < pack.length; index += 1) {
    const item = pack[index];
    if (!item.attuning) {
      continue;
    }
    const others = pack.map((entry, at) => (at === index ? entry : { ...entry, attuning: false }));
    const allowed = attunementProblem(item, others.filter((entry) => entry.attuned || entry === item), sheet) === null;
    const { attuning: _pending, ...rest } = item;
    void _pending;
    pack = pack.map((entry, at) => (at === index ? (allowed ? { ...rest, attuned: true } : rest) : entry));
    if (allowed) {
      break;
    }
  }
  return { equipment: pack };
}

// Which spent slots Arcane Recovery or Natural Recovery gives back: a total
// of at most `budget` slot levels, none 6th or higher (SRD 5.1). The choice
// is the player's; made for them, it is the most value: the most slot levels
// the budget holds, and among plans worth the same, the higher slots. It
// once went lowest first, so a 5th-level wizard with a 1st, a 2nd and a 3rd
// spent always got the 1st and the 2nd back and never the 3rd. Levels in the
// order they come back (highest first); empty when nothing fits, and then
// the use is kept for a rest that can spend it.
export function slotRecoveryPlan(slots: Record<string, { max: number; used: number }>, budget: number): number[] {
  const spent = [1, 2, 3, 4, 5].map((level) => Math.max(0, slots[String(level)]?.used ?? 0));
  let best: number[] = [];
  const score = (plan: number[]) => plan.reduce((sum, level) => sum + level, 0);
  const better = (plan: number[]) => {
    const [a, b] = [score(plan), score(best)];
    if (a !== b) {
      return a > b;
    }
    // Same levels: the higher slots, compared highest first.
    for (let index = 0; index < Math.max(plan.length, best.length); index += 1) {
      if ((plan[index] ?? 0) !== (best[index] ?? 0)) {
        return (plan[index] ?? 0) > (best[index] ?? 0);
      }
    }
    return false;
  };
  // Every count of each level that fits, from the 5th down: a handful of
  // slots against a budget of at most 10, so the search stays tiny.
  const walk = (level: number, left: number, plan: number[]) => {
    if (level < 1) {
      if (better(plan)) {
        best = plan;
      }
      return;
    }
    const most = Math.min(spent[level - 1], Math.floor(left / level));
    for (let count = most; count >= 0; count -= 1) {
      walk(level - 1, left - count * level, [...plan, ...new Array(count).fill(level)]);
    }
  };
  walk(5, Math.max(0, budget), []);
  return best;
}
